-- Phase 6 Part D (DH8, DH9, DH13): Director briefing, 12-month look-ahead with succession notes,
-- and unpinning watch items. All reads are Director / admin only.

CREATE OR REPLACE FUNCTION public.director_watch_unpin(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF auth.uid() IS NULL OR NOT COALESCE(public.caller_has_role('Director') OR public.caller_has_role('MasterAdmin'), false) THEN
        RAISE EXCEPTION 'Only Director or MasterAdmin may unpin watch items';
    END IF;
    UPDATE public.director_watch_items SET active = false WHERE id = p_id AND active;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active watch item not found';
    END IF;
END;
$$;

-- What changed since a date: HQ letters, projects past their end date, safety incidents, grievances (count only).
CREATE OR REPLACE FUNCTION public.director_briefing(p_since date)
RETURNS TABLE(kind text, title text, at timestamptz, link text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF auth.uid() IS NULL OR NOT COALESCE(public.caller_has_role('Director') OR public.caller_is_admin(), false) THEN
        RAISE EXCEPTION 'Only the Director can read the briefing';
    END IF;
    RETURN QUERY
    SELECT 'HQ_LETTER'::text, 'From ' || d.from_or_to || ': ' || d.subject, d.created_at, '/desk?tab=dak'::text
      FROM public.dak_letters d
     WHERE d.is_hq AND d.direction = 'INWARD' AND d.created_at >= p_since
    UNION ALL
    SELECT 'PROJECT_OVERDUE', COALESCE(p."ProjectName", p."ProjectID") || ' passed its end date', p.end_date::timestamptz,
           '/projects/' || p."ProjectID"
      FROM public.projects p
     WHERE p."ProjectStatus" = 'Active' AND p.end_date >= p_since AND p.end_date < public.ist_today()
    UNION ALL
    SELECT 'SAFETY', initcap(lower(replace(s.severity, '_', ' '))) || ' incident at ' || s.location, s.reported_at, '/desk?tab=safety'
      FROM public.safety_incidents s
     WHERE s.reported_at >= p_since
    UNION ALL
    SELECT 'GRIEVANCE', count(*) || ' new private grievance(s)', max(g.created_at), '/desk?tab=services'
      FROM public.private_grievances g
     WHERE g.created_at >= p_since AND g.against_user_id IS DISTINCT FROM auth.uid()
    HAVING count(*) > 0
    ORDER BY 3 DESC;
END;
$$;

CREATE TABLE IF NOT EXISTS public.succession_notes (
    staff_id text PRIMARY KEY REFERENCES public.staff("ID") ON DELETE CASCADE,
    successor_staff_id text REFERENCES public.staff("ID") ON DELETE SET NULL,
    note text NOT NULL DEFAULT '',
    updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (successor_staff_id IS DISTINCT FROM staff_id)
);
ALTER TABLE public.succession_notes ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.succession_notes TO authenticated;
DROP POLICY IF EXISTS succession_notes_read ON public.succession_notes;
CREATE POLICY succession_notes_read ON public.succession_notes FOR SELECT TO authenticated
    USING (public.has_any_role(ARRAY['Director', 'HRAdmin', 'MasterAdmin', 'SystemAdmin']));

CREATE OR REPLACE FUNCTION public.succession_note_set(p_staff_id text, p_successor_staff_id text, p_note text DEFAULT '')
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF auth.uid() IS NULL OR NOT COALESCE(public.has_any_role(ARRAY['Director', 'HRAdmin', 'MasterAdmin', 'SystemAdmin']), false) THEN
        RAISE EXCEPTION 'Only the Director or HR can record a successor';
    END IF;
    INSERT INTO public.succession_notes (staff_id, successor_staff_id, note, updated_by)
    VALUES (p_staff_id, NULLIF(btrim(p_successor_staff_id), ''), COALESCE(btrim(p_note), ''), auth.uid())
    ON CONFLICT (staff_id) DO UPDATE
       SET successor_staff_id = EXCLUDED.successor_staff_id, note = EXCLUDED.note,
           updated_by = EXCLUDED.updated_by, updated_at = now();
END;
$$;

-- The next p_months: project closures, scheduled committee meetings, retirements (DOB + 60, as workforce_outlook)
-- with flags SOLE_EXPERT (no one else in the core area stays) and NO_SUCCESSOR (no successor noted).
CREATE OR REPLACE FUNCTION public.director_look_ahead(p_months integer DEFAULT 12)
RETURNS TABLE(kind text, on_date date, title text, ref text, link text, flags text[])
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_to date := (public.ist_today() + make_interval(months => LEAST(GREATEST(COALESCE(p_months, 12), 1), 36)))::date;
BEGIN
    IF auth.uid() IS NULL OR NOT COALESCE(public.caller_has_role('Director') OR public.caller_is_admin(), false) THEN
        RAISE EXCEPTION 'Only the Director can read the look-ahead';
    END IF;
    RETURN QUERY
    SELECT 'PROJECT_CLOSE'::text, p.end_date, COALESCE(p."ProjectName", p."ProjectID") || ' closes', p."ProjectID",
           '/projects/' || p."ProjectID", ARRAY[]::text[]
      FROM public.projects p
     WHERE p."ProjectStatus" = 'Active' AND p.end_date BETWEEN public.ist_today() AND v_to
    UNION ALL
    SELECT 'MEETING', m.meeting_date, m.title, m.id::text, '/committees', ARRAY[]::text[]
      FROM public.meetings m
     WHERE m.status = 'Scheduled' AND m.meeting_date BETWEEN public.ist_today() AND v_to
    UNION ALL
    SELECT 'RETIREMENT', r.on_date, r."Name" || COALESCE(' · ' || NULLIF(r."Designation", ''), '') || ' retires', r."ID",
           '/staff/' || r."ID",
           array_remove(ARRAY[
               CASE WHEN r.area IS NOT NULL AND NOT EXISTS (
                   SELECT 1 FROM public.staff o
                    WHERE o."ID" <> r."ID" AND lower(btrim(o."CoreArea")) = lower(r.area)
                      AND (o.dob_date IS NULL OR (o.dob_date + interval '60 years')::date > r.on_date))
                    THEN 'SOLE_EXPERT' END,
               CASE WHEN NOT EXISTS (SELECT 1 FROM public.succession_notes n
                                      WHERE n.staff_id = r."ID" AND n.successor_staff_id IS NOT NULL)
                    THEN 'NO_SUCCESSOR' END], NULL)
      FROM (SELECT s."ID", s."Name", s."Designation", NULLIF(btrim(s."CoreArea"), '') AS area,
                   (s.dob_date + interval '60 years')::date AS on_date
              FROM public.staff s WHERE s.dob_date IS NOT NULL) r
     WHERE r.on_date BETWEEN public.ist_today() AND v_to
    ORDER BY 2, 1;
END;
$$;

REVOKE ALL ON FUNCTION
    public.director_watch_unpin(uuid),
    public.director_briefing(date),
    public.succession_note_set(text, text, text),
    public.director_look_ahead(integer)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
    public.director_watch_unpin(uuid),
    public.director_briefing(date),
    public.succession_note_set(text, text, text),
    public.director_look_ahead(integer)
TO authenticated;
