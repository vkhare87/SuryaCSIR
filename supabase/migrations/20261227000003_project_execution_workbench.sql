-- 20261227000003_project_execution_workbench.sql
-- Wave 3 — Per-Project Management Workbench:
--   1. Living project team roster (`project_team_members`) + `project_caller_is_party()` integration
--   2. WBS work packages, tasks & deliverables (`project_work_packages`, `project_tasks`, `project_deliverables`)
--   3. Risks & issues register (`project_risks`)
--   4. Financial commitments / procurement encumbrances (`project_commitments`)
--   5. Utilization certificates (GFR 12A/12C) & Statement of Expenditure (`project_uc_se`)

-- ── 1. Living Project Team Roster ───────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.project_team_members (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    project_id text NOT NULL REFERENCES public.projects("ProjectID") ON DELETE CASCADE,
    staff_id text NOT NULL REFERENCES public.staff("ID") ON DELETE CASCADE,
    role_in_project text NOT NULL CHECK (role_in_project = ANY (ARRAY[
        'PI'::text, 'CO_PI'::text, 'INVESTIGATOR'::text,
        'TECHNICAL_LEAD'::text, 'PROJECT_MANAGER'::text, 'BD_COORDINATOR'::text
    ])),
    effort_pct smallint NOT NULL DEFAULT 10 CHECK (effort_pct BETWEEN 0 AND 100),
    from_on date,
    to_on date,
    active boolean NOT NULL DEFAULT true,
    added_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT project_team_members_dates_check CHECK (from_on IS NULL OR to_on IS NULL OR to_on >= from_on),
    CONSTRAINT project_team_members_unique UNIQUE (project_id, staff_id, role_in_project)
);

CREATE INDEX IF NOT EXISTS project_team_members_project_idx ON public.project_team_members (project_id);
CREATE INDEX IF NOT EXISTS project_team_members_staff_active_idx ON public.project_team_members (staff_id) WHERE active;

ALTER TABLE public.project_team_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.project_team_members FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.project_team_members TO authenticated;
GRANT ALL ON TABLE public.project_team_members TO service_role;

DROP POLICY IF EXISTS project_team_members_select ON public.project_team_members;
CREATE POLICY project_team_members_select ON public.project_team_members
    FOR SELECT TO authenticated
    USING (
        public.caller_is_verified()
        AND EXISTS (SELECT 1 FROM public.projects p WHERE p."ProjectID" = project_team_members.project_id)
    );

DROP TRIGGER IF EXISTS trg_project_team_members_updated_at ON public.project_team_members;
CREATE TRIGGER trg_project_team_members_updated_at
    BEFORE UPDATE ON public.project_team_members
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Backfill existing PIs and proposal Co-PIs where staff rows exist.
INSERT INTO public.project_team_members (project_id, staff_id, role_in_project, effort_pct, active)
SELECT p."ProjectID", p.pi_staff_id, 'PI', 25, true
  FROM public.projects p
  JOIN public.staff s ON s."ID" = p.pi_staff_id
 WHERE p.pi_staff_id IS NOT NULL
ON CONFLICT (project_id, staff_id, role_in_project) DO NOTHING;

INSERT INTO public.project_team_members (project_id, staff_id, role_in_project, effort_pct, active)
SELECT p."ProjectID", c.staff_id, 'CO_PI', 15, true
  FROM public.projects p
  JOIN public.proposal_copis c ON c.proposal_id = p.proposal_id
  JOIN public.staff s ON s."ID" = c.staff_id
 WHERE p.proposal_id IS NOT NULL
ON CONFLICT (project_id, staff_id, role_in_project) DO NOTHING;

-- Extend project_caller_is_party() to include active project_team_members rows.
CREATE OR REPLACE FUNCTION public.project_caller_is_party(p_project_id text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
    SELECT EXISTS (
        SELECT 1
          FROM public.projects pr
          LEFT JOIN public.proposals p ON p.id = pr.proposal_id
         WHERE pr."ProjectID" = p_project_id
           AND (
               (pr.pi_staff_id IS NOT NULL AND pr.pi_staff_id = public.caller_staff_id())
               OR p.pi_user_id = (SELECT auth.uid())
               OR p.created_by = (SELECT auth.uid())
               OR (p.id IS NOT NULL AND EXISTS (
                   SELECT 1 FROM public.proposal_copis c
                    WHERE c.proposal_id = p.id AND c.staff_id = public.caller_staff_id()))
               OR EXISTS (
                   SELECT 1 FROM public.project_team_members tm
                    WHERE tm.project_id = pr."ProjectID"
                      AND tm.active
                      AND tm.staff_id = public.caller_staff_id())
           )
    );
$$;

CREATE OR REPLACE FUNCTION public.project_team_member_save(
    p_project_id text,
    p_staff_id text,
    p_role text,
    p_effort_pct integer DEFAULT 10,
    p_from_on date DEFAULT NULL,
    p_to_on date DEFAULT NULL,
    p_active boolean DEFAULT true
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_id uuid;
    v_name text;
BEGIN
    IF v_caller IS NULL OR NOT (
        public.project_caller_is_office(p_project_id)
        OR public.project_caller_is_pi(p_project_id)
        OR public.caller_is_bd()
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Only PME, PI, BD, or MasterAdmin may manage project team members';
    END IF;
    SELECT "Name" INTO v_name FROM public.staff WHERE "ID" = p_staff_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Staff ID % not found', p_staff_id;
    END IF;
    IF p_role NOT IN ('PI', 'CO_PI', 'INVESTIGATOR', 'TECHNICAL_LEAD', 'PROJECT_MANAGER', 'BD_COORDINATOR') THEN
        RAISE EXCEPTION 'Invalid role in project: %', p_role;
    END IF;
    IF p_effort_pct IS NULL OR p_effort_pct < 0 OR p_effort_pct > 100 THEN
        RAISE EXCEPTION 'Effort percent must be between 0 and 100';
    END IF;
    IF p_from_on IS NOT NULL AND p_to_on IS NOT NULL AND p_to_on < p_from_on THEN
        RAISE EXCEPTION 'to_on cannot be before from_on';
    END IF;

    INSERT INTO public.project_team_members (
        project_id, staff_id, role_in_project, effort_pct, from_on, to_on, active, added_by
    ) VALUES (
        p_project_id, p_staff_id, p_role, p_effort_pct::smallint, p_from_on, p_to_on, coalesce(p_active, true), v_caller
    )
    ON CONFLICT (project_id, staff_id, role_in_project) DO UPDATE
       SET effort_pct = EXCLUDED.effort_pct,
           from_on = EXCLUDED.from_on,
           to_on = EXCLUDED.to_on,
           active = EXCLUDED.active,
           updated_at = now()
    RETURNING id INTO v_id;

    INSERT INTO public.project_events (project_id, actor, kind, summary, ref_id)
    VALUES (p_project_id, v_caller, 'TEAM_UPDATED', format('%s (%s, %s%%)', v_name, p_role, p_effort_pct), v_id::text);

    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.project_team_member_remove(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_pid text;
    v_sid text;
BEGIN
    SELECT project_id, staff_id INTO v_pid, v_sid FROM public.project_team_members WHERE id = p_id;
    IF v_pid IS NULL THEN
        RAISE EXCEPTION 'Team member record not found';
    END IF;
    IF v_caller IS NULL OR NOT (
        public.project_caller_is_office(v_pid)
        OR public.project_caller_is_pi(v_pid)
        OR public.caller_is_bd()
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Not authorized to remove team member';
    END IF;
    DELETE FROM public.project_team_members WHERE id = p_id;
    INSERT INTO public.project_events (project_id, actor, kind, summary, ref_id)
    VALUES (v_pid, v_caller, 'TEAM_REMOVED', format('Removed staff %s from project team', v_sid), p_id::text);
END;
$$;

REVOKE ALL ON FUNCTION public.project_team_member_save(text, text, text, integer, date, date, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_team_member_save(text, text, text, integer, date, date, boolean) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_team_member_remove(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_team_member_remove(uuid) TO authenticated, service_role;

-- ── 2. WBS Work Packages, Tasks & Deliverables ──────────────────────────────

CREATE TABLE IF NOT EXISTS public.project_work_packages (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    project_id text NOT NULL REFERENCES public.projects("ProjectID") ON DELETE CASCADE,
    wp_code text NOT NULL CHECK (length(btrim(wp_code)) > 0),
    title text NOT NULL CHECK (length(btrim(title)) > 0),
    lead_staff_id text REFERENCES public.staff("ID") ON DELETE SET NULL,
    start_date date,
    end_date date,
    weight_pct smallint NOT NULL DEFAULT 0 CHECK (weight_pct BETWEEN 0 AND 100),
    status text NOT NULL DEFAULT 'PLANNED' CHECK (status = ANY (ARRAY['PLANNED'::text, 'ACTIVE'::text, 'COMPLETED'::text, 'ON_HOLD'::text])),
    created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT project_wp_dates_check CHECK (start_date IS NULL OR end_date IS NULL OR end_date >= start_date),
    CONSTRAINT project_wp_unique UNIQUE (project_id, wp_code)
);

CREATE TABLE IF NOT EXISTS public.project_tasks (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    project_id text NOT NULL REFERENCES public.projects("ProjectID") ON DELETE CASCADE,
    work_package_id uuid REFERENCES public.project_work_packages(id) ON DELETE SET NULL,
    milestone_id uuid REFERENCES public.project_milestones(id) ON DELETE SET NULL,
    title text NOT NULL CHECK (length(btrim(title)) > 0),
    assignee_staff_id text REFERENCES public.staff("ID") ON DELETE SET NULL,
    assignee_person_id uuid REFERENCES public.project_staff_persons(id) ON DELETE SET NULL,
    priority text NOT NULL DEFAULT 'MEDIUM' CHECK (priority = ANY (ARRAY['LOW'::text, 'MEDIUM'::text, 'HIGH'::text, 'CRITICAL'::text])),
    status text NOT NULL DEFAULT 'TODO' CHECK (status = ANY (ARRAY['TODO'::text, 'IN_PROGRESS'::text, 'BLOCKED'::text, 'REVIEW'::text, 'DONE'::text])),
    progress_pct smallint NOT NULL DEFAULT 0 CHECK (progress_pct BETWEEN 0 AND 100),
    start_date date,
    due_date date,
    notes text NOT NULL DEFAULT '',
    created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT project_tasks_dates_check CHECK (start_date IS NULL OR due_date IS NULL OR due_date >= start_date)
);

CREATE TABLE IF NOT EXISTS public.project_deliverables (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    project_id text NOT NULL REFERENCES public.projects("ProjectID") ON DELETE CASCADE,
    milestone_id uuid REFERENCES public.project_milestones(id) ON DELETE SET NULL,
    title text NOT NULL CHECK (length(btrim(title)) > 0),
    deliverable_type text NOT NULL DEFAULT 'REPORT' CHECK (deliverable_type = ANY (ARRAY[
        'REPORT'::text, 'PROTOTYPE'::text, 'SOFTWARE'::text, 'DATASET'::text,
        'SAMPLE'::text, 'TEST_REPORT'::text, 'PATENT_DRAFT'::text, 'TRAINING'::text
    ])),
    due_date date,
    status text NOT NULL DEFAULT 'PLANNED' CHECK (status = ANY (ARRAY[
        'PLANNED'::text, 'DRAFT'::text, 'SUBMITTED'::text, 'CLIENT_ACCEPTED'::text, 'REJECTED'::text
    ])),
    document_id uuid REFERENCES public.project_documents(id) ON DELETE SET NULL,
    signoff_ref text,
    signed_off_on date,
    remarks text NOT NULL DEFAULT '',
    created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS project_wp_project_idx ON public.project_work_packages (project_id);
CREATE INDEX IF NOT EXISTS project_tasks_project_idx ON public.project_tasks (project_id);
CREATE INDEX IF NOT EXISTS project_deliverables_project_idx ON public.project_deliverables (project_id);

ALTER TABLE public.project_work_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_deliverables ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.project_work_packages, public.project_tasks, public.project_deliverables FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.project_work_packages, public.project_tasks, public.project_deliverables TO authenticated;
GRANT ALL ON TABLE public.project_work_packages, public.project_tasks, public.project_deliverables TO service_role;

DROP POLICY IF EXISTS project_wp_select ON public.project_work_packages;
CREATE POLICY project_wp_select ON public.project_work_packages FOR SELECT TO authenticated
    USING (public.caller_is_verified() AND EXISTS (SELECT 1 FROM public.projects p WHERE p."ProjectID" = project_work_packages.project_id));

DROP POLICY IF EXISTS project_tasks_select ON public.project_tasks;
CREATE POLICY project_tasks_select ON public.project_tasks FOR SELECT TO authenticated
    USING (public.caller_is_verified() AND EXISTS (SELECT 1 FROM public.projects p WHERE p."ProjectID" = project_tasks.project_id));

DROP POLICY IF EXISTS project_deliverables_select ON public.project_deliverables;
CREATE POLICY project_deliverables_select ON public.project_deliverables FOR SELECT TO authenticated
    USING (public.caller_is_verified() AND EXISTS (SELECT 1 FROM public.projects p WHERE p."ProjectID" = project_deliverables.project_id));

DROP TRIGGER IF EXISTS trg_project_wp_updated_at ON public.project_work_packages;
CREATE TRIGGER trg_project_wp_updated_at BEFORE UPDATE ON public.project_work_packages FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_project_tasks_updated_at ON public.project_tasks;
CREATE TRIGGER trg_project_tasks_updated_at BEFORE UPDATE ON public.project_tasks FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_project_deliverables_updated_at ON public.project_deliverables;
CREATE TRIGGER trg_project_deliverables_updated_at BEFORE UPDATE ON public.project_deliverables FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.project_wp_save(
    p_id uuid,
    p_project_id text,
    p_wp_code text,
    p_title text,
    p_lead_staff_id text DEFAULT NULL,
    p_start_date date DEFAULT NULL,
    p_end_date date DEFAULT NULL,
    p_weight_pct integer DEFAULT 0,
    p_status text DEFAULT 'PLANNED'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_id uuid;
BEGIN
    IF v_caller IS NULL OR NOT (
        public.project_caller_is_party(p_project_id)
        OR public.project_caller_is_office(p_project_id)
        OR public.caller_is_bd()
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Not authorized to manage work packages';
    END IF;
    IF p_start_date IS NOT NULL AND p_end_date IS NOT NULL AND p_end_date < p_start_date THEN
        RAISE EXCEPTION 'end_date cannot be before start_date';
    END IF;
    IF p_id IS NULL THEN
        INSERT INTO public.project_work_packages (
            project_id, wp_code, title, lead_staff_id, start_date, end_date, weight_pct, status, created_by
        ) VALUES (
            p_project_id, upper(btrim(p_wp_code)), btrim(p_title), NULLIF(btrim(coalesce(p_lead_staff_id, '')), ''),
            p_start_date, p_end_date, coalesce(p_weight_pct, 0)::smallint, coalesce(p_status, 'PLANNED'), v_caller
        )
        RETURNING id INTO v_id;
    ELSE
        UPDATE public.project_work_packages
           SET wp_code = upper(btrim(p_wp_code)),
               title = btrim(p_title),
               lead_staff_id = NULLIF(btrim(coalesce(p_lead_staff_id, '')), ''),
               start_date = p_start_date,
               end_date = p_end_date,
               weight_pct = coalesce(p_weight_pct, 0)::smallint,
               status = coalesce(p_status, status),
               updated_at = now()
         WHERE id = p_id AND project_id = p_project_id
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN RAISE EXCEPTION 'Work package not found'; END IF;
    END IF;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.project_task_save(
    p_id uuid,
    p_project_id text,
    p_title text,
    p_work_package_id uuid DEFAULT NULL,
    p_milestone_id uuid DEFAULT NULL,
    p_assignee_staff_id text DEFAULT NULL,
    p_assignee_person_id uuid DEFAULT NULL,
    p_priority text DEFAULT 'MEDIUM',
    p_status text DEFAULT 'TODO',
    p_progress_pct integer DEFAULT 0,
    p_start_date date DEFAULT NULL,
    p_due_date date DEFAULT NULL,
    p_notes text DEFAULT ''
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_id uuid;
BEGIN
    IF v_caller IS NULL OR NOT (
        public.project_caller_is_party(p_project_id)
        OR public.project_caller_is_office(p_project_id)
        OR public.caller_is_bd()
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Not authorized to manage project tasks';
    END IF;
    IF p_progress_pct < 0 OR p_progress_pct > 100 THEN
        RAISE EXCEPTION 'Progress percent must be between 0 and 100';
    END IF;
    IF p_start_date IS NOT NULL AND p_due_date IS NOT NULL AND p_due_date < p_start_date THEN
        RAISE EXCEPTION 'due_date cannot be before start_date';
    END IF;
    IF p_id IS NULL THEN
        INSERT INTO public.project_tasks (
            project_id, work_package_id, milestone_id, title, assignee_staff_id, assignee_person_id,
            priority, status, progress_pct, start_date, due_date, notes, created_by
        ) VALUES (
            p_project_id, p_work_package_id, p_milestone_id, btrim(p_title),
            NULLIF(btrim(coalesce(p_assignee_staff_id, '')), ''), p_assignee_person_id,
            coalesce(p_priority, 'MEDIUM'), coalesce(p_status, 'TODO'), coalesce(p_progress_pct, 0)::smallint,
            p_start_date, p_due_date, coalesce(btrim(p_notes), ''), v_caller
        )
        RETURNING id INTO v_id;
    ELSE
        UPDATE public.project_tasks
           SET work_package_id = p_work_package_id,
               milestone_id = p_milestone_id,
               title = btrim(p_title),
               assignee_staff_id = NULLIF(btrim(coalesce(p_assignee_staff_id, '')), ''),
               assignee_person_id = p_assignee_person_id,
               priority = coalesce(p_priority, priority),
               status = coalesce(p_status, status),
               progress_pct = coalesce(p_progress_pct, progress_pct)::smallint,
               start_date = p_start_date,
               due_date = p_due_date,
               notes = coalesce(btrim(p_notes), notes),
               updated_at = now()
         WHERE id = p_id AND project_id = p_project_id
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN RAISE EXCEPTION 'Task not found'; END IF;
    END IF;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.project_task_set_progress(
    p_task_id uuid,
    p_status text,
    p_progress_pct integer,
    p_notes text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_pid text;
BEGIN
    SELECT project_id INTO v_pid FROM public.project_tasks WHERE id = p_task_id;
    IF v_pid IS NULL THEN RAISE EXCEPTION 'Task not found'; END IF;
    IF v_caller IS NULL OR NOT (
        public.project_caller_is_party(v_pid)
        OR public.project_caller_is_office(v_pid)
        OR public.caller_is_bd()
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Not authorized to update task';
    END IF;
    IF p_progress_pct < 0 OR p_progress_pct > 100 THEN
        RAISE EXCEPTION 'Progress percent must be between 0 and 100';
    END IF;
    UPDATE public.project_tasks
       SET status = p_status,
           progress_pct = p_progress_pct::smallint,
           notes = coalesce(p_notes, notes),
           updated_at = now()
     WHERE id = p_task_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.project_deliverable_save(
    p_id uuid,
    p_project_id text,
    p_title text,
    p_deliverable_type text DEFAULT 'REPORT',
    p_milestone_id uuid DEFAULT NULL,
    p_due_date date DEFAULT NULL,
    p_status text DEFAULT 'PLANNED',
    p_remarks text DEFAULT ''
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_id uuid;
BEGIN
    IF v_caller IS NULL OR NOT (
        public.project_caller_is_party(p_project_id)
        OR public.project_caller_is_office(p_project_id)
        OR public.caller_is_bd()
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Not authorized to manage deliverables';
    END IF;
    IF p_status IN ('CLIENT_ACCEPTED', 'REJECTED') THEN
        RAISE EXCEPTION 'Use project_deliverable_decide() for acceptance or rejection';
    END IF;
    IF p_id IS NULL THEN
        INSERT INTO public.project_deliverables (
            project_id, milestone_id, title, deliverable_type, due_date, status, remarks, created_by
        ) VALUES (
            p_project_id, p_milestone_id, btrim(p_title), coalesce(p_deliverable_type, 'REPORT'),
            p_due_date, coalesce(p_status, 'PLANNED'), coalesce(btrim(p_remarks), ''), v_caller
        )
        RETURNING id INTO v_id;
    ELSE
        UPDATE public.project_deliverables
           SET milestone_id = p_milestone_id,
               title = btrim(p_title),
               deliverable_type = coalesce(p_deliverable_type, deliverable_type),
               due_date = p_due_date,
               status = coalesce(p_status, status),
               remarks = coalesce(btrim(p_remarks), remarks),
               updated_at = now()
         WHERE id = p_id AND project_id = p_project_id
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN RAISE EXCEPTION 'Deliverable not found'; END IF;
    END IF;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.project_deliverable_decide(
    p_id uuid,
    p_status text,
    p_signoff_ref text DEFAULT NULL,
    p_signed_off_on date DEFAULT NULL,
    p_remarks text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_pid text;
BEGIN
    SELECT project_id INTO v_pid FROM public.project_deliverables WHERE id = p_id;
    IF v_pid IS NULL THEN RAISE EXCEPTION 'Deliverable not found'; END IF;
    IF v_caller IS NULL OR NOT (
        public.project_caller_is_office(v_pid)
        OR public.caller_is_bd()
        OR public.caller_has_role('Director')
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Only PME, BD, Director, or MasterAdmin may accept or reject deliverables';
    END IF;
    IF p_status NOT IN ('CLIENT_ACCEPTED', 'REJECTED') THEN
        RAISE EXCEPTION 'Decision must be CLIENT_ACCEPTED or REJECTED';
    END IF;
    UPDATE public.project_deliverables
       SET status = p_status,
           signoff_ref = NULLIF(btrim(coalesce(p_signoff_ref, '')), ''),
           signed_off_on = coalesce(p_signed_off_on, public.ist_today()),
           remarks = coalesce(btrim(p_remarks), remarks),
           updated_at = now()
     WHERE id = p_id;
    INSERT INTO public.project_events (project_id, actor, kind, summary, ref_id)
    VALUES (v_pid, v_caller, 'DELIVERABLE_' || p_status, coalesce(NULLIF(btrim(coalesce(p_signoff_ref, '')), ''), p_status), p_id::text);
END;
$$;

REVOKE ALL ON FUNCTION public.project_wp_save(uuid, text, text, text, text, date, date, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_wp_save(uuid, text, text, text, text, date, date, integer, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_task_save(uuid, text, text, uuid, uuid, text, uuid, text, text, integer, date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_task_save(uuid, text, text, uuid, uuid, text, uuid, text, text, integer, date, date, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_task_set_progress(uuid, text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_task_set_progress(uuid, text, integer, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_deliverable_save(uuid, text, text, text, uuid, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_deliverable_save(uuid, text, text, text, uuid, date, text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_deliverable_decide(uuid, text, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_deliverable_decide(uuid, text, text, date, text) TO authenticated, service_role;

-- ── 3. Risks & Issues Register ──────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.project_risks (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    project_id text NOT NULL REFERENCES public.projects("ProjectID") ON DELETE CASCADE,
    kind text NOT NULL DEFAULT 'RISK' CHECK (kind = ANY (ARRAY['RISK'::text, 'ISSUE'::text])),
    title text NOT NULL CHECK (length(btrim(title)) > 0),
    category text NOT NULL DEFAULT 'TECHNICAL' CHECK (category = ANY (ARRAY[
        'TECHNICAL'::text, 'FINANCIAL'::text, 'PROCUREMENT'::text,
        'MANPOWER'::text, 'REGULATORY'::text, 'CLIENT'::text
    ])),
    likelihood smallint NOT NULL DEFAULT 3 CHECK (likelihood BETWEEN 1 AND 5),
    impact smallint NOT NULL DEFAULT 3 CHECK (impact BETWEEN 1 AND 5),
    mitigation_plan text NOT NULL DEFAULT '',
    owner_staff_id text REFERENCES public.staff("ID") ON DELETE SET NULL,
    status text NOT NULL DEFAULT 'OPEN' CHECK (status = ANY (ARRAY['OPEN'::text, 'MITIGATING'::text, 'ESCALATED'::text, 'CLOSED'::text])),
    due_on date,
    created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS project_risks_project_idx ON public.project_risks (project_id);

ALTER TABLE public.project_risks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.project_risks FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.project_risks TO authenticated;
GRANT ALL ON TABLE public.project_risks TO service_role;

DROP POLICY IF EXISTS project_risks_select ON public.project_risks;
CREATE POLICY project_risks_select ON public.project_risks FOR SELECT TO authenticated
    USING (public.caller_is_verified() AND EXISTS (SELECT 1 FROM public.projects p WHERE p."ProjectID" = project_risks.project_id));

DROP TRIGGER IF EXISTS trg_project_risks_updated_at ON public.project_risks;
CREATE TRIGGER trg_project_risks_updated_at BEFORE UPDATE ON public.project_risks FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.project_risk_save(
    p_id uuid,
    p_project_id text,
    p_kind text,
    p_title text,
    p_category text,
    p_likelihood integer,
    p_impact integer,
    p_mitigation_plan text DEFAULT '',
    p_owner_staff_id text DEFAULT NULL,
    p_due_on date DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_id uuid;
BEGIN
    IF v_caller IS NULL OR NOT (
        public.project_caller_is_party(p_project_id)
        OR public.project_caller_is_office(p_project_id)
        OR public.caller_is_bd()
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Not authorized to manage project risks';
    END IF;
    IF p_id IS NULL THEN
        INSERT INTO public.project_risks (
            project_id, kind, title, category, likelihood, impact, mitigation_plan, owner_staff_id, due_on, created_by
        ) VALUES (
            p_project_id, coalesce(p_kind, 'RISK'), btrim(p_title), coalesce(p_category, 'TECHNICAL'),
            p_likelihood::smallint, p_impact::smallint, coalesce(btrim(p_mitigation_plan), ''),
            NULLIF(btrim(coalesce(p_owner_staff_id, '')), ''), p_due_on, v_caller
        )
        RETURNING id INTO v_id;
    ELSE
        UPDATE public.project_risks
           SET kind = coalesce(p_kind, kind),
               title = btrim(p_title),
               category = coalesce(p_category, category),
               likelihood = p_likelihood::smallint,
               impact = p_impact::smallint,
               mitigation_plan = coalesce(btrim(p_mitigation_plan), mitigation_plan),
               owner_staff_id = NULLIF(btrim(coalesce(p_owner_staff_id, '')), ''),
               due_on = p_due_on,
               updated_at = now()
         WHERE id = p_id AND project_id = p_project_id
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN RAISE EXCEPTION 'Risk record not found'; END IF;
    END IF;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.project_risk_set_status(
    p_id uuid,
    p_status text,
    p_mitigation_plan text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_pid text;
BEGIN
    SELECT project_id INTO v_pid FROM public.project_risks WHERE id = p_id;
    IF v_pid IS NULL THEN RAISE EXCEPTION 'Risk record not found'; END IF;
    IF v_caller IS NULL OR NOT (
        public.project_caller_is_party(v_pid)
        OR public.project_caller_is_office(v_pid)
        OR public.caller_is_bd()
        OR public.caller_has_role('Director')
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Not authorized to update risk status';
    END IF;
    UPDATE public.project_risks
       SET status = p_status,
           mitigation_plan = coalesce(p_mitigation_plan, mitigation_plan),
           updated_at = now()
     WHERE id = p_id;
END;
$$;

REVOKE ALL ON FUNCTION public.project_risk_save(uuid, text, text, text, text, integer, integer, text, text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_risk_save(uuid, text, text, text, text, integer, integer, text, text, date) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_risk_set_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_risk_set_status(uuid, text, text) TO authenticated, service_role;

-- ── 4. Financial Commitments / Procurement Encumbrances ─────────────────────

CREATE TABLE IF NOT EXISTS public.project_commitments (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    project_id text NOT NULL REFERENCES public.projects("ProjectID") ON DELETE CASCADE,
    fiscal_year text NOT NULL CHECK (fiscal_year ~ '^\d{4}-\d{2}$'::text),
    head text NOT NULL CHECK (head = ANY (ARRAY[
        'EQUIPMENT'::text, 'WORKS'::text, 'MANPOWER'::text, 'CONSUMABLES'::text,
        'TA_INDIA'::text, 'TA_ABROAD'::text, 'CONTINGENCY'::text, 'OUTSOURCING'::text,
        'OVERHEAD'::text, 'GST_TAXES'::text, 'OTHER'::text
    ])),
    indent_or_po_no text NOT NULL CHECK (length(btrim(indent_or_po_no)) > 0),
    vendor_name text NOT NULL DEFAULT '',
    description text NOT NULL DEFAULT '',
    committed_amount numeric(14,2) NOT NULL CHECK (committed_amount > 0),
    settled_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (settled_amount >= 0 AND settled_amount <= committed_amount),
    status text NOT NULL DEFAULT 'INDENTED' CHECK (status = ANY (ARRAY[
        'INDENTED'::text, 'PO_ISSUED'::text, 'PARTIALLY_PAID'::text, 'SETTLED'::text, 'CANCELLED'::text
    ])),
    linked_equipment_id text REFERENCES public.equipment("UInsID") ON DELETE SET NULL,
    created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS project_commitments_project_idx ON public.project_commitments (project_id, fiscal_year);

ALTER TABLE public.project_commitments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.project_commitments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.project_commitments TO authenticated;
GRANT ALL ON TABLE public.project_commitments TO service_role;

DROP POLICY IF EXISTS project_commitments_select ON public.project_commitments;
CREATE POLICY project_commitments_select ON public.project_commitments FOR SELECT TO authenticated
    USING (public.caller_is_verified() AND EXISTS (SELECT 1 FROM public.projects p WHERE p."ProjectID" = project_commitments.project_id));

DROP TRIGGER IF EXISTS trg_project_commitments_updated_at ON public.project_commitments;
CREATE TRIGGER trg_project_commitments_updated_at BEFORE UPDATE ON public.project_commitments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.project_commitment_save(
    p_id uuid,
    p_project_id text,
    p_fiscal_year text,
    p_head text,
    p_indent_or_po_no text,
    p_vendor_name text,
    p_description text,
    p_committed_amount numeric,
    p_status text DEFAULT 'INDENTED',
    p_linked_equipment_id text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_id uuid;
BEGIN
    IF v_caller IS NULL OR NOT (
        public.project_caller_is_office(p_project_id)
        OR public.project_caller_is_pi(p_project_id)
        OR public.caller_has_role('FinanceAdmin')
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Only PME, PI, Finance, or MasterAdmin may record commitments';
    END IF;
    IF p_status IN ('PARTIALLY_PAID', 'SETTLED', 'CANCELLED') THEN
        RAISE EXCEPTION 'Use settle/cancel RPCs for payment or cancellation transitions';
    END IF;
    IF p_id IS NULL THEN
        INSERT INTO public.project_commitments (
            project_id, fiscal_year, head, indent_or_po_no, vendor_name, description,
            committed_amount, status, linked_equipment_id, created_by
        ) VALUES (
            p_project_id, btrim(p_fiscal_year), upper(btrim(p_head)), btrim(p_indent_or_po_no),
            coalesce(btrim(p_vendor_name), ''), coalesce(btrim(p_description), ''),
            p_committed_amount, coalesce(p_status, 'INDENTED'),
            NULLIF(btrim(coalesce(p_linked_equipment_id, '')), ''), v_caller
        )
        RETURNING id INTO v_id;
    ELSE
        UPDATE public.project_commitments
           SET fiscal_year = btrim(p_fiscal_year),
               head = upper(btrim(p_head)),
               indent_or_po_no = btrim(p_indent_or_po_no),
               vendor_name = coalesce(btrim(p_vendor_name), ''),
               description = coalesce(btrim(p_description), ''),
               committed_amount = p_committed_amount,
               status = coalesce(p_status, status),
               linked_equipment_id = NULLIF(btrim(coalesce(p_linked_equipment_id, '')), ''),
               updated_at = now()
         WHERE id = p_id AND project_id = p_project_id AND status IN ('INDENTED', 'PO_ISSUED')
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN RAISE EXCEPTION 'Commitment not found or already settled/cancelled'; END IF;
    END IF;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.project_commitment_settle(
    p_id uuid,
    p_additional_settled numeric
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_c public.project_commitments%ROWTYPE;
    v_new_settled numeric(14,2);
BEGIN
    SELECT * INTO v_c FROM public.project_commitments WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Commitment not found'; END IF;
    IF v_caller IS NULL OR NOT (
        public.project_caller_is_office(v_c.project_id)
        OR public.caller_has_role('FinanceAdmin')
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Only PME, Finance, or MasterAdmin may settle commitments';
    END IF;
    IF v_c.status IN ('CANCELLED', 'SETTLED') THEN
        RAISE EXCEPTION 'Cannot settle a % commitment', v_c.status;
    END IF;
    IF p_additional_settled IS NULL OR p_additional_settled <= 0 THEN
        RAISE EXCEPTION 'Settlement amount must be positive';
    END IF;
    v_new_settled := v_c.settled_amount + p_additional_settled;
    IF v_new_settled > v_c.committed_amount THEN
        RAISE EXCEPTION 'Settlement (%) exceeds committed amount (%)', v_new_settled, v_c.committed_amount;
    END IF;

    UPDATE public.project_commitments
       SET settled_amount = v_new_settled,
           status = CASE WHEN v_new_settled = v_c.committed_amount THEN 'SETTLED' ELSE 'PARTIALLY_PAID' END,
           updated_at = now()
     WHERE id = p_id;

    INSERT INTO public.project_events (project_id, actor, kind, summary, ref_id)
    VALUES (v_c.project_id, v_caller, 'COMMITMENT_SETTLED', format('%s: settled +%s (total %s/%s)', v_c.indent_or_po_no, p_additional_settled, v_new_settled, v_c.committed_amount), p_id::text);
END;
$$;

CREATE OR REPLACE FUNCTION public.project_commitment_cancel(
    p_id uuid,
    p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_c public.project_commitments%ROWTYPE;
BEGIN
    SELECT * INTO v_c FROM public.project_commitments WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Commitment not found'; END IF;
    IF v_caller IS NULL OR NOT (
        public.project_caller_is_office(v_c.project_id)
        OR public.caller_has_role('FinanceAdmin')
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Only PME, Finance, or MasterAdmin may cancel commitments';
    END IF;
    IF v_c.settled_amount > 0 THEN
        RAISE EXCEPTION 'Cannot cancel a commitment that has partial or full payments recorded';
    END IF;
    IF length(btrim(coalesce(p_reason, ''))) < 5 THEN
        RAISE EXCEPTION 'Provide a brief reason for cancellation';
    END IF;
    UPDATE public.project_commitments
       SET status = 'CANCELLED',
           updated_at = now()
     WHERE id = p_id;
    INSERT INTO public.project_events (project_id, actor, kind, summary, ref_id)
    VALUES (v_c.project_id, v_caller, 'COMMITMENT_CANCELLED', format('%s cancelled: %s', v_c.indent_or_po_no, btrim(p_reason)), p_id::text);
END;
$$;

REVOKE ALL ON FUNCTION public.project_commitment_save(uuid, text, text, text, text, text, text, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_commitment_save(uuid, text, text, text, text, text, text, numeric, text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_commitment_settle(uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_commitment_settle(uuid, numeric) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_commitment_cancel(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_commitment_cancel(uuid, text) TO authenticated, service_role;

-- ── 5. Utilization Certificates (GFR 12A/12C) & SE ──────────────────────────

CREATE TABLE IF NOT EXISTS public.project_uc_se (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    project_id text NOT NULL REFERENCES public.projects("ProjectID") ON DELETE CASCADE,
    fiscal_year text NOT NULL CHECK (fiscal_year ~ '^\d{4}-\d{2}$'::text),
    kind text NOT NULL CHECK (kind = ANY (ARRAY['GFR_12A'::text, 'GFR_12C'::text, 'SE_ANNUAL'::text, 'SE_FINAL'::text])),
    opening_balance numeric(14,2) NOT NULL DEFAULT 0,
    grants_received numeric(14,2) NOT NULL DEFAULT 0,
    interest_earned numeric(14,2) NOT NULL DEFAULT 0,
    total_available numeric(14,2) NOT NULL DEFAULT 0,
    expenditure numeric(14,2) NOT NULL DEFAULT 0,
    unspent_refunded numeric(14,2) NOT NULL DEFAULT 0,
    closing_balance numeric(14,2) NOT NULL DEFAULT 0,
    head_breakdown jsonb NOT NULL DEFAULT '[]'::jsonb,
    status text NOT NULL DEFAULT 'DRAFT' CHECK (status = ANY (ARRAY[
        'DRAFT'::text, 'PME_VERIFIED'::text, 'FINANCE_VERIFIED'::text,
        'DIRECTOR_SIGNED'::text, 'SENT_TO_SPONSOR'::text
    ])),
    verification_code text,
    notes text NOT NULL DEFAULT '',
    created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    pme_verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    pme_verified_at timestamptz,
    finance_verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    finance_verified_at timestamptz,
    director_signed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    director_signed_at timestamptz,
    sent_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT project_uc_se_unique UNIQUE (project_id, fiscal_year, kind)
);

CREATE INDEX IF NOT EXISTS project_uc_se_project_idx ON public.project_uc_se (project_id, fiscal_year);

ALTER TABLE public.project_uc_se ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.project_uc_se FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.project_uc_se TO authenticated;
GRANT ALL ON TABLE public.project_uc_se TO service_role;

DROP POLICY IF EXISTS project_uc_se_select ON public.project_uc_se;
CREATE POLICY project_uc_se_select ON public.project_uc_se FOR SELECT TO authenticated
    USING (public.caller_is_verified() AND EXISTS (SELECT 1 FROM public.projects p WHERE p."ProjectID" = project_uc_se.project_id));

DROP TRIGGER IF EXISTS trg_project_uc_se_updated_at ON public.project_uc_se;
CREATE TRIGGER trg_project_uc_se_updated_at BEFORE UPDATE ON public.project_uc_se FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.project_uc_generate(
    p_project_id text,
    p_fiscal_year text,
    p_kind text,
    p_interest_earned numeric DEFAULT 0,
    p_unspent_refunded numeric DEFAULT 0,
    p_notes text DEFAULT ''
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_prior_rec numeric(14,2);
    v_prior_exp numeric(14,2);
    v_opening numeric(14,2);
    v_grants numeric(14,2);
    v_exp numeric(14,2);
    v_interest numeric(14,2) := coalesce(p_interest_earned, 0);
    v_refund numeric(14,2) := coalesce(p_unspent_refunded, 0);
    v_avail numeric(14,2);
    v_closing numeric(14,2);
    v_heads jsonb;
    v_existing_status text;
    v_id uuid;
BEGIN
    IF v_caller IS NULL OR NOT (
        public.project_caller_is_office(p_project_id)
        OR public.project_caller_is_pi(p_project_id)
        OR public.caller_has_role('FinanceAdmin')
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Not authorized to generate UC/SE';
    END IF;
    IF p_kind NOT IN ('GFR_12A', 'GFR_12C', 'SE_ANNUAL', 'SE_FINAL') THEN
        RAISE EXCEPTION 'Invalid UC/SE kind: %', p_kind;
    END IF;

    SELECT status INTO v_existing_status
      FROM public.project_uc_se
     WHERE project_id = p_project_id AND fiscal_year = p_fiscal_year AND kind = p_kind;
    IF v_existing_status IS NOT NULL AND v_existing_status <> 'DRAFT' THEN
        RAISE EXCEPTION 'Cannot regenerate a % UC/SE; return it to DRAFT first', v_existing_status;
    END IF;

    SELECT coalesce(sum(amount), 0) INTO v_prior_rec
      FROM public.project_fund_receipts
     WHERE project_id = p_project_id AND fiscal_year < p_fiscal_year;

    SELECT coalesce(sum(amount), 0) INTO v_prior_exp
      FROM public.project_expenditure
     WHERE project_id = p_project_id AND fiscal_year < p_fiscal_year;

    SELECT coalesce(sum(amount), 0) INTO v_grants
      FROM public.project_fund_receipts
     WHERE project_id = p_project_id AND fiscal_year = p_fiscal_year;

    SELECT coalesce(sum(amount), 0) INTO v_exp
      FROM public.project_expenditure
     WHERE project_id = p_project_id AND fiscal_year = p_fiscal_year;

    v_opening := v_prior_rec - v_prior_exp;
    v_avail := v_opening + v_grants + v_interest;
    v_closing := v_avail - v_exp - v_refund;

    SELECT coalesce(jsonb_agg(jsonb_build_object('head', head, 'sanctioned', sanc, 'spent', sp) ORDER BY head), '[]'::jsonb)
      INTO v_heads
      FROM (
          SELECT coalesce(b.head, e.head) AS head,
                 coalesce(b.sanc, 0) AS sanc,
                 coalesce(e.sp, 0) AS sp
            FROM (
                SELECT head, sum(amount) AS sanc
                  FROM public.project_budget_lines
                 WHERE project_id = p_project_id AND fiscal_year = p_fiscal_year
                 GROUP BY head
            ) b
            FULL OUTER JOIN (
                SELECT head, sum(amount) AS sp
                  FROM public.project_expenditure
                 WHERE project_id = p_project_id AND fiscal_year = p_fiscal_year
                 GROUP BY head
            ) e ON e.head = b.head
      ) x;

    INSERT INTO public.project_uc_se (
        project_id, fiscal_year, kind, opening_balance, grants_received, interest_earned,
        total_available, expenditure, unspent_refunded, closing_balance, head_breakdown,
        status, notes, created_by
    ) VALUES (
        p_project_id, p_fiscal_year, p_kind, v_opening, v_grants, v_interest,
        v_avail, v_exp, v_refund, v_closing, v_heads,
        'DRAFT', coalesce(btrim(p_notes), ''), v_caller
    )
    ON CONFLICT (project_id, fiscal_year, kind) DO UPDATE
       SET opening_balance = EXCLUDED.opening_balance,
           grants_received = EXCLUDED.grants_received,
           interest_earned = EXCLUDED.interest_earned,
           total_available = EXCLUDED.total_available,
           expenditure = EXCLUDED.expenditure,
           unspent_refunded = EXCLUDED.unspent_refunded,
           closing_balance = EXCLUDED.closing_balance,
           head_breakdown = EXCLUDED.head_breakdown,
           notes = EXCLUDED.notes,
           updated_at = now()
    RETURNING id INTO v_id;

    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.project_uc_advance(
    p_id uuid,
    p_action text,
    p_notes text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_uc public.project_uc_se%ROWTYPE;
    v_act text := upper(btrim(coalesce(p_action, '')));
    v_code text;
BEGIN
    IF v_caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
    SELECT * INTO v_uc FROM public.project_uc_se WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'UC/SE record not found'; END IF;

    CASE v_act
        WHEN 'PME_VERIFY' THEN
            IF v_uc.status <> 'DRAFT' THEN RAISE EXCEPTION 'Only DRAFT UC/SE can be verified by PME'; END IF;
            IF NOT ((public.caller_is_pme() AND NOT public.project_caller_is_party(v_uc.project_id)) OR public.caller_has_role('MasterAdmin')) THEN
                RAISE EXCEPTION 'Only PME (non-party) or MasterAdmin may verify UC/SE';
            END IF;
            UPDATE public.project_uc_se
               SET status = 'PME_VERIFIED', pme_verified_by = v_caller, pme_verified_at = now(),
                   notes = coalesce(NULLIF(btrim(p_notes), ''), notes), updated_at = now()
             WHERE id = p_id;

        WHEN 'FINANCE_VERIFY' THEN
            IF v_uc.status <> 'PME_VERIFIED' THEN RAISE EXCEPTION 'UC/SE must be PME_VERIFIED before Finance verification'; END IF;
            IF NOT (public.caller_has_role('FinanceAdmin') OR public.caller_has_role('MasterAdmin')) THEN
                RAISE EXCEPTION 'Only FinanceAdmin or MasterAdmin may verify UC/SE';
            END IF;
            UPDATE public.project_uc_se
               SET status = 'FINANCE_VERIFIED', finance_verified_by = v_caller, finance_verified_at = now(),
                   notes = coalesce(NULLIF(btrim(p_notes), ''), notes), updated_at = now()
             WHERE id = p_id;

        WHEN 'DIRECTOR_SIGN' THEN
            IF v_uc.status <> 'FINANCE_VERIFIED' THEN RAISE EXCEPTION 'UC/SE must be FINANCE_VERIFIED before Director signature'; END IF;
            IF NOT (public.caller_has_role('Director') OR public.caller_has_role('MasterAdmin')) THEN
                RAISE EXCEPTION 'Only Director or MasterAdmin may sign UC/SE';
            END IF;
            v_code := 'UC-' || upper(substr(md5(p_id::text || clock_timestamp()::text), 1, 10));
            UPDATE public.project_uc_se
               SET status = 'DIRECTOR_SIGNED', director_signed_by = v_caller, director_signed_at = now(),
                   verification_code = v_code,
                   notes = coalesce(NULLIF(btrim(p_notes), ''), notes), updated_at = now()
             WHERE id = p_id;

        WHEN 'MARK_SENT' THEN
            IF v_uc.status <> 'DIRECTOR_SIGNED' THEN RAISE EXCEPTION 'UC/SE must be DIRECTOR_SIGNED before sending'; END IF;
            IF NOT (public.caller_is_pme() OR public.caller_is_bd() OR public.caller_has_role('MasterAdmin')) THEN
                RAISE EXCEPTION 'Only PME, BD, or MasterAdmin may mark UC/SE as sent';
            END IF;
            UPDATE public.project_uc_se
               SET status = 'SENT_TO_SPONSOR', sent_at = now(),
                   notes = coalesce(NULLIF(btrim(p_notes), ''), notes), updated_at = now()
             WHERE id = p_id;

        WHEN 'RETURN' THEN
            IF v_uc.status NOT IN ('PME_VERIFIED', 'FINANCE_VERIFIED') THEN
                RAISE EXCEPTION 'Only PME_VERIFIED or FINANCE_VERIFIED UC/SE can be returned to DRAFT';
            END IF;
            IF NOT (public.caller_is_pme() OR public.caller_has_role('FinanceAdmin') OR public.caller_has_role('Director') OR public.caller_has_role('MasterAdmin')) THEN
                RAISE EXCEPTION 'Not authorized to return UC/SE';
            END IF;
            IF length(btrim(coalesce(p_notes, ''))) = 0 THEN
                RAISE EXCEPTION 'Provide a reason when returning UC/SE';
            END IF;
            UPDATE public.project_uc_se
               SET status = 'DRAFT', pme_verified_by = NULL, pme_verified_at = NULL,
                   finance_verified_by = NULL, finance_verified_at = NULL,
                   notes = btrim(p_notes), updated_at = now()
             WHERE id = p_id;

        ELSE
            RAISE EXCEPTION 'Unknown UC/SE action: %', v_act;
    END CASE;

    INSERT INTO public.project_events (project_id, actor, kind, summary, ref_id)
    VALUES (v_uc.project_id, v_caller, 'UC_' || v_act, format('%s %s: %s', v_uc.fiscal_year, v_uc.kind, v_act), p_id::text);
END;
$$;

REVOKE ALL ON FUNCTION public.project_uc_generate(text, text, text, numeric, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_uc_generate(text, text, text, numeric, numeric, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_uc_advance(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_uc_advance(uuid, text, text) TO authenticated, service_role;
