-- Earlier staff, 2026-12-25.
-- A person who leaves is marked, never deleted: the row stays with why and when
-- they left, so it can be traced (and put back) later. Applies to regular staff
-- and to project staff. exit_reason may stay NULL: HR fills it in afterwards.
-- Who may mark: the existing UPDATE policies on staff and project_staff.

ALTER TABLE public.staff
    ADD COLUMN IF NOT EXISTS archived_on date,
    ADD COLUMN IF NOT EXISTS exit_reason text,
    ADD COLUMN IF NOT EXISTS left_on date,
    ADD COLUMN IF NOT EXISTS exit_note text;
ALTER TABLE public.project_staff
    ADD COLUMN IF NOT EXISTS archived_on date,
    ADD COLUMN IF NOT EXISTS exit_reason text,
    ADD COLUMN IF NOT EXISTS left_on date,
    ADD COLUMN IF NOT EXISTS exit_note text;

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['staff', 'project_staff'] LOOP
        EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I', t, t || '_exit_check');
        EXECUTE format($c$ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (
            (exit_reason IS NULL OR exit_reason IN ('RESIGNED', 'TENURE_COMPLETED', 'TERMINATED', 'SUPERANNUATED', 'TRANSFERRED', 'OTHER'))
            AND (archived_on IS NOT NULL OR (exit_reason IS NULL AND left_on IS NULL AND exit_note IS NULL)))$c$, t, t || '_exit_check');
    END LOOP;
END $$;

-- The engagement brought in from a project_staff row ends when the person leaves;
-- otherwise contract notices and headcounts go on for somebody who is gone.
-- With no leaving date on record it ends on the day the row was archived.
CREATE OR REPLACE FUNCTION public.project_staff_exit_sync()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    UPDATE public.project_engagements e
       SET to_on = greatest(e.from_on, CASE
               WHEN NEW.archived_on IS NULL THEN coalesce(NEW.project_ends_on, e.to_on)
               ELSE coalesce(NEW.left_on, least(coalesce(NEW.project_ends_on, e.to_on), NEW.archived_on)) END)
     WHERE e.legacy_project_staff_id = NEW.id;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.project_staff_exit_sync() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_project_staff_exit_sync ON public.project_staff;
CREATE TRIGGER trg_project_staff_exit_sync AFTER UPDATE OF archived_on, left_on ON public.project_staff
    FOR EACH ROW WHEN (OLD.archived_on IS DISTINCT FROM NEW.archived_on OR OLD.left_on IS DISTINCT FROM NEW.left_on)
    EXECUTE FUNCTION public.project_staff_exit_sync();

-- Head counts and retirement lists: people in service only. Bodies are otherwise unchanged.
CREATE OR REPLACE FUNCTION public.metric_staff_headcount(p_scope jsonb)
 RETURNS numeric
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
    SELECT count(*) FROM public.staff s WHERE s.archived_on IS NULL AND (p_scope->>'division' IS NULL OR s."Division" = p_scope->>'division');
$function$;

CREATE OR REPLACE FUNCTION public.division_rollup()
 RETURNS TABLE(div_code text, div_name text, staff_count bigint, active_projects bigint, late_projects bigint, vacant_posts bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
    SELECT d."divCode",
           d."divName",
           (SELECT count(*) FROM public.staff s WHERE s."Division" = d."divCode" AND s.archived_on IS NULL) AS staff_count,
           (SELECT count(*) FROM public.projects p WHERE p."DivisionCode" = d."divCode" AND p."ProjectStatus" = 'Active') AS active_projects,
           (SELECT count(*) FROM public.projects p
             WHERE p."DivisionCode" = d."divCode"
               AND p."ProjectStatus" = 'Active'
               AND p.end_date IS NOT NULL
               AND p.end_date < public.ist_today()) AS late_projects,
           (SELECT count(*) FROM public.sanctioned_posts sp
             WHERE sp.division_code = d."divCode"
               AND sp.state IN ('VACANT', 'ADVERTISED')) AS vacant_posts
      FROM public.divisions d
     ORDER BY d."divCode";
$function$;

CREATE OR REPLACE FUNCTION public.institute_dashboard_summary()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
    SELECT jsonb_build_object(
        'staff_total', (SELECT count(*)::int FROM public.staff s WHERE s.archived_on IS NULL),
        'divisions_total', (SELECT count(*)::int FROM public.divisions),
        'projects_total', (SELECT count(*)::int FROM public.projects),
        'projects_active', (
            SELECT count(*)::int FROM public.projects p
             WHERE COALESCE(p.stage, '') IN ('SANCTIONED', 'ACTIVE', 'ON_HOLD', 'CLOSING')
                OR (p.stage IS NULL AND lower(COALESCE(p."ProjectStatus", '')) IN ('ongoing', 'active', 'running'))
        ),
        'sanctioned_cost_total', (SELECT COALESCE(sum(p.sanctioned_cost), 0) FROM public.projects p),
        'phd_total', (SELECT count(*)::int FROM public.phd_students),
        'equipment_total', (SELECT count(*)::int FROM public.equipment),
        'tickets_open', (SELECT count(*)::int FROM public.tickets t WHERE t.status NOT IN ('RESOLVED', 'CLOSED')),
        'engagements_expiring_90d', (
            SELECT count(*)::int FROM public.project_engagements e
             WHERE e.to_on BETWEEN public.ist_today() AND public.ist_today() + 90
        ),
        'work_reports_pending', (
            SELECT count(*)::int FROM public.project_staff_work_reports r
             WHERE r.status = 'SUBMITTED'
        )
    );
$function$;

CREATE OR REPLACE FUNCTION public.workforce_outlook(p_years integer DEFAULT 5)
 RETURNS TABLE(kind text, year integer, discipline text, division text, ref text, label text, single_holder boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
WITH retiring AS (
    SELECT s."ID", s."Name", s."Designation", s."Division", nullif(btrim(s."CoreArea"), '') AS area,
           (s.dob_date + interval '60 years')::date AS on_date
      FROM public.staff s
     WHERE s.dob_date IS NOT NULL AND s.archived_on IS NULL
       AND (s.dob_date + interval '60 years')::date BETWEEN public.ist_today()
           AND (public.ist_today() + make_interval(years => greatest(coalesce(p_years, 5), 1)))::date
)
SELECT 'RETIREMENT', extract(year FROM r.on_date)::int, r.area, r."Division", r."ID",
       r."Name" || coalesce(' · ' || nullif(r."Designation", ''), '') || ' · retires ' || to_char(r.on_date, 'DD Mon YYYY'),
       -- Only holder of the core area among those who stay past the horizon.
       r.area IS NOT NULL AND NOT EXISTS (
           SELECT 1 FROM public.staff o
            WHERE o."ID" <> r."ID" AND o.archived_on IS NULL AND lower(btrim(o."CoreArea")) = lower(r.area)
              AND (o.dob_date IS NULL OR (o.dob_date + interval '60 years')::date > r.on_date))
  FROM retiring r
UNION ALL
SELECT 'VACANCY', extract(year FROM coalesce(p.vacant_since, public.ist_today()))::int, p.discipline, p.division_code, p.post_code,
       p.designation || ' · ' || lower(p.state) || coalesce(' since ' || to_char(p.vacant_since, 'DD Mon YYYY'), ''), false
  FROM public.sanctioned_posts p
 WHERE p.state IN ('VACANT', 'ADVERTISED', 'ABEYANCE')
ORDER BY 2, 1, 3;
$function$;

CREATE OR REPLACE FUNCTION public.leaving_staff(p_months integer DEFAULT 12)
 RETURNS TABLE(staff_id text, name text, designation text, division text, leaving_on date, reason text, items integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
    WITH horizon AS (
        SELECT (public.ist_today() + make_interval(months => least(greatest(coalesce(p_months, 12), 1), 60)))::date AS until
    ), events AS (
        SELECT s."ID" AS sid, (s.dob_date + interval '60 years')::date AS on_date, 'Retirement' AS reason
          FROM public.staff s
         WHERE s.dob_date IS NOT NULL
        UNION ALL
        SELECT e.staff_id, e.effective_on, initcap(lower(e.kind))
          FROM public.staff_career_events e
         WHERE e.kind IN ('TRANSFER', 'DEPUTATION', 'RETIREMENT')
    ), first_out AS (
        SELECT DISTINCT ON (ev.sid) ev.sid, ev.on_date, ev.reason
          FROM events ev, horizon h
         WHERE ev.on_date BETWEEN public.ist_today() AND h.until
         ORDER BY ev.sid, ev.on_date
    )
    SELECT s."ID", s."Name", s."Designation", s."Division", f.on_date, f.reason,
           (SELECT count(*)::int FROM public.staff_handover(s."ID"))
      FROM first_out f JOIN public.staff s ON s."ID" = f.sid AND s.archived_on IS NULL
     ORDER BY f.on_date, s."Name";
$function$;

DROP MATERIALIZED VIEW IF EXISTS public.mv_division_metrics;
CREATE MATERIALIZED VIEW IF NOT EXISTS public.mv_division_metrics AS
SELECT
    d."divCode" AS div_code,
    d."divName" AS div_name,
    d.lab_code,
    (SELECT count(*)::int FROM public.staff s WHERE s."Division" = d."divCode" AND s.archived_on IS NULL) AS staff_count,
    (
        SELECT count(*)::int
          FROM public.projects p
         WHERE p."DivisionCode" = d."divCode"
           AND (
               COALESCE(p.stage, '') IN ('SANCTIONED', 'ACTIVE', 'ON_HOLD', 'CLOSING')
               OR (p.stage IS NULL AND lower(COALESCE(p."ProjectStatus", '')) IN ('ongoing', 'active', 'running'))
           )
    ) AS active_projects,
    (
        SELECT COALESCE(sum(p.sanctioned_cost), 0)
          FROM public.projects p
         WHERE p."DivisionCode" = d."divCode"
    ) AS sanctioned_cost_total,
    (SELECT count(*)::int FROM public.phd_students ph WHERE ph."DivisionCode" = d."divCode") AS phd_count,
    (SELECT count(*)::int FROM public.equipment eq WHERE eq."Division" = d."divCode") AS equipment_count
FROM public.divisions d;

CREATE UNIQUE INDEX IF NOT EXISTS mv_division_metrics_div_code_uidx
    ON public.mv_division_metrics (div_code);
REVOKE ALL ON public.mv_division_metrics FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mv_division_metrics TO service_role;
