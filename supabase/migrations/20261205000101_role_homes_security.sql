-- Phase 5 Part A: close the private records behind the role homes.
-- A1 (ST3) supervisor meetings readable only by the student and their supervisors; supervisor confirms.
-- A2 (PJ2) project-staff leave decided by the project PI or the division head, never any Scientist.
-- A3 (ST4) grievance review by a 'grievance' desk officer, never the person named.

-- ── A1: link PhD records to logins ──
ALTER TABLE public.phd_students ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS phd_students_user_id_key ON public.phd_students (user_id) WHERE user_id IS NOT NULL;

-- Backfill only where the name points at exactly one staff login and one PhD record.
UPDATE public.phd_students p
   SET user_id = s.user_id
  FROM public.staff s
 WHERE p.user_id IS NULL
   AND s.user_id IS NOT NULL
   AND public.person_name_key(s."Name") = public.person_name_key(p."StudentName")
   AND (SELECT count(*) FROM public.staff s2
         WHERE s2.user_id IS NOT NULL AND public.person_name_key(s2."Name") = public.person_name_key(p."StudentName")) = 1
   AND (SELECT count(*) FROM public.phd_students p2
         WHERE public.person_name_key(p2."StudentName") = public.person_name_key(p."StudentName")) = 1
   AND NOT EXISTS (SELECT 1 FROM public.phd_students p3 WHERE p3.user_id = s.user_id);

DROP POLICY IF EXISTS "phd_students_select" ON public."phd_students";
CREATE POLICY "phd_students_select" ON public."phd_students" FOR SELECT TO authenticated USING (
  public.caller_sees_all_personnel()
  OR public.caller_in_division("DivisionCode")
  OR (supervisor_staff_id IS NOT NULL AND supervisor_staff_id = public.caller_staff_id())
  OR (cosupervisor_staff_id IS NOT NULL AND cosupervisor_staff_id = public.caller_staff_id())
  OR user_id = (SELECT auth.uid())
  OR ("StudentName" = public.caller_staff_name())
);

ALTER TABLE public.supervisor_meetings
    ADD COLUMN IF NOT EXISTS enrollment_no text REFERENCES public.phd_students("EnrollmentNo") ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS confirmed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;

DROP POLICY IF EXISTS supervisor_meetings_read ON public.supervisor_meetings;
CREATE POLICY supervisor_meetings_read ON public.supervisor_meetings
    FOR SELECT TO authenticated
    USING (
        student_user_id = (SELECT auth.uid())
        OR EXISTS (
            SELECT 1 FROM public.phd_students p
             WHERE p."EnrollmentNo" = supervisor_meetings.enrollment_no
               AND public.caller_staff_id() IN (p.supervisor_staff_id, p.cosupervisor_staff_id))
        OR public.caller_has_role('Director')
        OR public.caller_is_admin()
    );

CREATE OR REPLACE FUNCTION public.supervisor_meeting_log(
    p_met_on date,
    p_notes text,
    p_next_goal text DEFAULT ''
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_phd public.phd_students%ROWTYPE;
    v_id uuid;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    SELECT * INTO v_phd FROM public.phd_students WHERE user_id = v_caller;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Your PhD record is not linked to your login. Ask HR to link it.';
    END IF;
    IF COALESCE(p_met_on, public.ist_today()) > public.ist_today() THEN
        RAISE EXCEPTION 'A meeting cannot be in the future';
    END IF;
    INSERT INTO public.supervisor_meetings (student_user_id, enrollment_no, supervisor_staff_id, met_on, notes, next_goal)
    VALUES (v_caller, v_phd."EnrollmentNo", v_phd.supervisor_staff_id, COALESCE(p_met_on, public.ist_today()),
            btrim(p_notes), COALESCE(btrim(p_next_goal), ''))
    RETURNING id INTO v_id;

    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT s.user_id, 'supervisor-meeting', 'info', 'Confirm a meeting',
           COALESCE(v_phd."StudentName", 'Your student') || ' logged a meeting. Please confirm it.', '/', 'rule',
           'supmeet:' || v_id
      FROM public.staff s
     WHERE s."ID" = v_phd.supervisor_staff_id AND s.user_id IS NOT NULL
    ON CONFLICT (user_id, dedupe_key) DO NOTHING;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.supervisor_meeting_confirm(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    UPDATE public.supervisor_meetings m
       SET confirmed_by = v_caller, confirmed_at = now()
      FROM public.phd_students p
     WHERE m.id = p_id
       AND m.confirmed_at IS NULL
       AND p."EnrollmentNo" = m.enrollment_no
       AND public.caller_staff_id() IN (p.supervisor_staff_id, p.cosupervisor_staff_id)
       AND m.student_user_id <> v_caller;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Only the supervisor can confirm an unconfirmed meeting';
    END IF;
END;
$$;

-- ── A2: project-staff leave ──
-- Caller-scoped: is the caller the PI of one of this person's projects, or that project's division head?
CREATE OR REPLACE FUNCTION public.project_leave_caller_decides(p_user_id uuid, p_person_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT p_user_id IS DISTINCT FROM auth.uid() AND (
        public.caller_has_role('Director') OR public.caller_has_role('HRAdmin') OR public.caller_is_admin()
        OR EXISTS (
            SELECT 1
              FROM public.project_engagements e
              JOIN public.project_staff_persons ps ON ps.id = e.person_id
              JOIN public.projects pr ON pr."ProjectID" = e.project_id
             WHERE (ps.id = p_person_id OR ps.user_id = p_user_id)
               AND (pr.pi_staff_id = public.caller_staff_id()
                    OR EXISTS (SELECT 1 FROM public.divisions d JOIN public.staff h ON h."ID" = d."divHoDID"
                                WHERE d."divCode" = pr."DivisionCode" AND h.user_id = auth.uid()))));
$$;
REVOKE ALL ON FUNCTION public.project_leave_caller_decides(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_leave_caller_decides(uuid, uuid) TO authenticated;

DROP POLICY IF EXISTS project_leave_requests_read ON public.project_leave_requests;
CREATE POLICY project_leave_requests_read ON public.project_leave_requests
    FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()) OR public.project_leave_caller_decides(user_id, person_id));

CREATE OR REPLACE FUNCTION public.project_leave_decide(
    p_leave_id uuid,
    p_status text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_row public.project_leave_requests%ROWTYPE;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    IF p_status NOT IN ('APPROVED', 'REJECTED') THEN
        RAISE EXCEPTION 'Status must be APPROVED or REJECTED';
    END IF;
    SELECT * INTO v_row FROM public.project_leave_requests WHERE id = p_leave_id AND status = 'PENDING' FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pending leave request not found';
    END IF;
    IF NOT COALESCE(public.project_leave_caller_decides(v_row.user_id, v_row.person_id), false) THEN
        RAISE EXCEPTION 'Only the project PI or the division head can decide this leave';
    END IF;

    UPDATE public.project_leave_requests
       SET status = p_status, decided_by = v_caller, decided_at = now()
     WHERE id = p_leave_id;

    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    VALUES (v_row.user_id, 'leave-decided', 'info', 'Leave ' || lower(p_status),
            'Your leave from ' || v_row.from_on || ' to ' || v_row.to_on || ' was ' || lower(p_status) || '.',
            '/', 'rule', 'pleave:' || p_leave_id)
    ON CONFLICT (user_id, dedupe_key) DO NOTHING;
END;
$$;

-- ── A3: grievance review ──
ALTER TABLE public.module_desks DROP CONSTRAINT IF EXISTS module_desks_desk_check;
ALTER TABLE public.module_desks ADD CONSTRAINT module_desks_desk_check CHECK (desk IN (
    'rooms', 'hospitality', 'safety', 'library', 'stores', 'accounts', 'it', 'hostel', 'gate', 'campus', 'grievance'));

-- ponytail: one resolution note, not a notes thread; add a notes table if reviewers need a history.
ALTER TABLE public.private_grievances
    ADD COLUMN IF NOT EXISTS resolution text,
    ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;

DROP POLICY IF EXISTS private_grievances_read ON public.private_grievances;
CREATE POLICY private_grievances_read ON public.private_grievances
    FOR SELECT TO authenticated
    USING (
        reporter_user_id = (SELECT auth.uid())
        OR (
            (against_user_id IS NULL OR against_user_id <> (SELECT auth.uid()))
            AND (public.has_any_role(ARRAY['Director', 'MasterAdmin', 'SystemAdmin'])
                 OR EXISTS (SELECT 1 FROM public.module_desks md WHERE md.desk = 'grievance' AND md.user_id = (SELECT auth.uid())))
        )
    );

CREATE OR REPLACE FUNCTION public.private_grievance_update(p_id uuid, p_status text, p_resolution text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_row public.private_grievances%ROWTYPE;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    IF NOT COALESCE(public.has_any_role(ARRAY['Director', 'MasterAdmin', 'SystemAdmin'])
            OR EXISTS (SELECT 1 FROM public.module_desks md WHERE md.desk = 'grievance' AND md.user_id = v_caller), false) THEN
        RAISE EXCEPTION 'Only the grievance desk can review grievances';
    END IF;
    IF p_status NOT IN ('IN_REVIEW', 'RESOLVED') THEN
        RAISE EXCEPTION 'Status must be IN_REVIEW or RESOLVED';
    END IF;
    IF p_status = 'RESOLVED' AND length(btrim(COALESCE(p_resolution, ''))) = 0 THEN
        RAISE EXCEPTION 'Say how it was resolved';
    END IF;
    SELECT * INTO v_row FROM public.private_grievances WHERE id = p_id FOR UPDATE;
    IF NOT FOUND OR v_row.status = 'RESOLVED' THEN
        RAISE EXCEPTION 'Open grievance not found';
    END IF;
    IF v_row.against_user_id = v_caller OR v_row.reporter_user_id = v_caller THEN
        RAISE EXCEPTION 'You cannot review a grievance you raised or that names you';
    END IF;

    UPDATE public.private_grievances
       SET status = p_status, resolution = NULLIF(btrim(p_resolution), ''), reviewed_by = v_caller, reviewed_at = now()
     WHERE id = p_id;

    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    VALUES (v_row.reporter_user_id, 'grievance-update', 'info', 'Your grievance: ' || lower(replace(p_status, '_', ' ')),
            COALESCE(NULLIF(btrim(p_resolution), ''), 'A reviewer has picked it up.'), '/', 'rule',
            'grievance:' || p_id || ':' || p_status)
    ON CONFLICT (user_id, dedupe_key) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION
    public.supervisor_meeting_confirm(uuid),
    public.private_grievance_update(uuid, text, text)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
    public.supervisor_meeting_confirm(uuid),
    public.private_grievance_update(uuid, text, text)
TO authenticated;
