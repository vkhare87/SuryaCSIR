-- Go-live gap closure, 2026-12-25.
-- 1. bookable_instruments(): equipment_select shows a Scientist, Student or
--    ProjectStaff no instruments at all, so the people who book slots had an
--    empty list on /desk. This returns the name card only (no cost, serial
--    number, owner or remarks) to any verified user.
-- 2. SECURITY DEFINER functions that still carried the default PUBLIC grant
--    were callable without signing in. Each checks its caller, but a signed-out
--    client has no use for any of them.
-- Parts 3-6 (agenda policies, committee names, action item links, appraisal
-- names) carry their own notes below.

CREATE OR REPLACE FUNCTION public.bookable_instruments()
RETURNS TABLE (id text, name text, division text, location text, working_status text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
    IF NOT coalesce(public.caller_is_verified(), false) THEN
        RAISE EXCEPTION 'not authorized';
    END IF;
    RETURN QUERY
        SELECT e."UInsID"::text, e."Name"::text, e."Division"::text, e."Location"::text, e."WorkingStatus"::text
          FROM public.equipment e
         ORDER BY e."Name", e."UInsID";
END;
$$;

REVOKE ALL ON FUNCTION public.bookable_instruments() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bookable_instruments() TO authenticated, service_role;

DO $$
DECLARE f record;
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure AS sig,
               has_function_privilege('authenticated', p.oid, 'EXECUTE') AS for_users
          FROM pg_proc p
         WHERE p.pronamespace = 'public'::regnamespace
           AND p.prosecdef
           AND has_function_privilege('anon', p.oid, 'EXECUTE')
    LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', f.sig);
        IF f.for_users THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.sig);
        END IF;
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    END LOOP;
END;
$$;

-- 3. agenda_items / action_items: writes were for the Director and admins only,
--    but the chairperson, secretary and convener are the ones who write the
--    agenda and give out actions (the meeting page offers them both). Same rule
--    as meeting_schedule() and meeting_proceeding_upsert(): committee_can_run().
--    The agenda is locked for everyone once the minutes are signed: deleting an
--    item also deletes its proceedings.

CREATE OR REPLACE FUNCTION public.agenda_can_edit(p_meeting_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
    SELECT auth.uid() IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.meetings m
         WHERE m.id = p_meeting_id AND public.committee_can_run(m.committee_id)
           AND NOT EXISTS (
               SELECT 1 FROM public.minutes_versions mv
                WHERE mv.meeting_id = m.id AND mv.status IN ('SIGNED', 'ISSUED', 'CONFIRMED')));
$$;

REVOKE ALL ON FUNCTION public.agenda_can_edit(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.agenda_can_edit(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "agenda_items_insert" ON public.agenda_items;
CREATE POLICY "agenda_items_insert" ON public.agenda_items FOR INSERT TO authenticated
    WITH CHECK (public.agenda_can_edit(meeting_id));
DROP POLICY IF EXISTS "agenda_items_update" ON public.agenda_items;
CREATE POLICY "agenda_items_update" ON public.agenda_items FOR UPDATE TO authenticated
    USING (public.agenda_can_edit(meeting_id)) WITH CHECK (public.agenda_can_edit(meeting_id));
DROP POLICY IF EXISTS "agenda_items_delete" ON public.agenda_items;
CREATE POLICY "agenda_items_delete" ON public.agenda_items FOR DELETE TO authenticated
    USING (public.agenda_can_edit(meeting_id));

DROP POLICY IF EXISTS "action_items_insert" ON public.action_items;
CREATE POLICY "action_items_insert" ON public.action_items FOR INSERT TO authenticated
    WITH CHECK (user_has_role('Director') OR user_has_role('SystemAdmin') OR user_has_role('MasterAdmin')
        OR EXISTS (SELECT 1 FROM public.meetings m WHERE m.id = meeting_id AND public.committee_can_run(m.committee_id)));
DROP POLICY IF EXISTS "action_items_update" ON public.action_items;
CREATE POLICY "action_items_update" ON public.action_items FOR UPDATE TO authenticated
    USING (user_has_role('Director') OR user_has_role('SystemAdmin') OR user_has_role('MasterAdmin')
        OR EXISTS (SELECT 1 FROM public.meetings m WHERE m.id = meeting_id AND public.committee_can_run(m.committee_id)))
    WITH CHECK (user_has_role('Director') OR user_has_role('SystemAdmin') OR user_has_role('MasterAdmin')
        OR EXISTS (SELECT 1 FROM public.meetings m WHERE m.id = meeting_id AND public.committee_can_run(m.committee_id)));

-- 4. committee_people(): staff_select shows most people only themselves, so a
--    member saw "Unknown" for everyone on their own committee and a secretary
--    had nobody to give an action to. Names and designations only, and only of
--    people seated on, or given an action by, a committee the caller may read.

CREATE OR REPLACE FUNCTION public.committee_people()
RETURNS TABLE ("ID" text, "Name" text, "Designation" text, "Division" text, user_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
    IF NOT coalesce(public.caller_is_verified(), false) THEN
        RAISE EXCEPTION 'not authorized';
    END IF;
    RETURN QUERY
        WITH readable AS (
            SELECT c.id, c.chairperson_id, c.secretary_id
              FROM public.committees c WHERE public.committee_can_read(c.id)
        ), people AS (
            SELECT chairperson_id::text AS sid FROM readable
            UNION SELECT secretary_id::text FROM readable
            UNION SELECT cm.staff_id FROM public.committee_members cm JOIN readable r ON r.id = cm.committee_id
            UNION SELECT ms.staff_id FROM public.committee_memberships ms JOIN readable r ON r.id = ms.committee_id
            UNION SELECT ai.assigned_staff_id FROM public.action_items ai
                    JOIN public.meetings m ON m.id = ai.meeting_id JOIN readable r ON r.id = m.committee_id
        )
        SELECT s."ID"::text, s."Name"::text, s."Designation"::text, s."Division"::text, s.user_id
          FROM public.staff s JOIN people p ON p.sid = s."ID"
         ORDER BY s."Name";
END;
$$;

REVOKE ALL ON FUNCTION public.committee_people() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.committee_people() TO authenticated, service_role;

-- 5. The action form stores a staff ID in assigned_to, but this trigger only
--    matched names. Every action made in the app stayed unlinked: it reached
--    nobody's home page or reminders, and its owner could not report progress.

CREATE OR REPLACE FUNCTION public.action_items_sync_staff_id()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
    IF TG_OP = 'UPDATE'
       AND NEW.assigned_to IS DISTINCT FROM OLD.assigned_to
       AND NEW.assigned_staff_id IS NOT DISTINCT FROM OLD.assigned_staff_id THEN
        NEW.assigned_staff_id := NULL;
    END IF;
    IF NEW.assigned_staff_id IS NULL AND length(btrim(coalesce(NEW.assigned_to, ''))) > 0 THEN
        SELECT s."ID" INTO NEW.assigned_staff_id
          FROM public.staff s
         WHERE s."ID" = btrim(NEW.assigned_to);
    END IF;
    IF NEW.assigned_staff_id IS NULL AND length(btrim(coalesce(NEW.assigned_to, ''))) > 0 THEN
        SELECT u.staff_id INTO NEW.assigned_staff_id
          FROM public.unique_staff_names u
         WHERE u.name = btrim(NEW.assigned_to);
    END IF;
    RETURN NEW;
END;
$$;

UPDATE public.action_items a SET assigned_staff_id = s."ID"
  FROM public.staff s
 WHERE a.assigned_staff_id IS NULL AND s."ID" = btrim(a.assigned_to);

-- 6. pms_people(): the appraisal queues showed the first 8 characters of a
--    login id, because evaluators and committee members may not read staff rows.
--    Names and designations only, of the appraisees whose report the caller may
--    read (same rule as reports_select) and, except on the caller's own report,
--    of its evaluators.

CREATE OR REPLACE FUNCTION public.pms_people()
RETURNS TABLE (user_id uuid, name text, designation text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
    v_uid uuid := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    RETURN QUERY
        WITH readable AS (
            SELECT r.id, r.scientist_id FROM public.pms_reports r
             WHERE r.scientist_id = v_uid
                OR public.pms_is_admin()
                OR EXISTS (SELECT 1 FROM public.pms_evaluations e WHERE e.report_id = r.id AND e.evaluator_id = v_uid)
                OR EXISTS (SELECT 1 FROM public.pms_empowered_committee_members m WHERE m.cycle_id = r.cycle_id AND m.user_id = v_uid)
                OR public.pms_is_grievance_member(r.cycle_id)
        ), people AS (
            SELECT scientist_id AS uid FROM readable
            UNION SELECT e.evaluator_id FROM public.pms_evaluations e
                    JOIN readable r ON r.id = e.report_id WHERE r.scientist_id <> v_uid
        )
        SELECT s.user_id, s."Name"::text, s."Designation"::text
          FROM public.staff s JOIN people p ON p.uid = s.user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.pms_people() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.pms_people() TO authenticated, service_role;
