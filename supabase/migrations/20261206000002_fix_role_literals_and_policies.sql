-- 20261206000002_fix_role_literals_and_policies.sql
-- Fix invalid role literals ('HoD', 'Admin', 'Finance') in Stage 3-6 functions and RLS policies
-- so HOD, HRAdmin, FinanceAdmin, and EmpoweredCommittee are not silently excluded.

-- 1. notice_matches_caller: use caller_is_verified() instead of an incomplete hardcoded role list
CREATE OR REPLACE FUNCTION public.notice_matches_caller(p_audience jsonb)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_scope text := COALESCE(p_audience->>'scope', 'ALL');
    v_staff_div text;
    v_div_codes text[];
BEGIN
    IF v_caller IS NULL THEN
        RETURN false;
    END IF;

    IF v_scope = 'PUBLIC' THEN
        RETURN true;
    END IF;

    IF NOT public.caller_is_verified() THEN
        RETURN false;
    END IF;

    IF v_scope = 'ALL' THEN
        RETURN true;
    END IF;

    IF v_scope = 'DIVISIONS' THEN
        SELECT s."Division"
          INTO v_staff_div
          FROM public.staff s
         WHERE s.user_id = v_caller
         LIMIT 1;

        v_div_codes := public.caller_division_codes();

        RETURN EXISTS (
            SELECT 1
              FROM jsonb_array_elements_text(COALESCE(p_audience->'divisions', '[]'::jsonb)) elem
             WHERE elem = v_staff_div
                OR elem = ANY(v_div_codes)
        );
    END IF;

    IF v_scope = 'ROLES' THEN
        RETURN EXISTS (
            SELECT 1
              FROM jsonb_array_elements_text(COALESCE(p_audience->'roles', '[]'::jsonb)) elem
             WHERE public.caller_has_role(elem)
        );
    END IF;

    IF v_scope = 'USERS' THEN
        RETURN EXISTS (
            SELECT 1
              FROM jsonb_array_elements_text(COALESCE(p_audience->'user_ids', '[]'::jsonb)) elem
             WHERE elem = v_caller::text
        );
    END IF;

    RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.notice_matches_caller(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notice_matches_caller(jsonb) TO authenticated;

-- 2. notice_issue: use valid role names ('HOD', 'HRAdmin')
CREATE OR REPLACE FUNCTION public.notice_issue(
    p_notice_no text,
    p_kind text,
    p_title text,
    p_body text,
    p_audience jsonb DEFAULT '{"scope":"ALL"}'::jsonb,
    p_must_ack boolean DEFAULT false,
    p_ack_by date DEFAULT NULL,
    p_valid_to date DEFAULT NULL,
    p_supersedes uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_scope text := COALESCE(p_audience->>'scope', 'ALL');
    v_id uuid;
    v_is_hod boolean;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;

    v_is_hod := public.has_any_role(ARRAY['HOD', 'DivisionHead']);

    IF NOT public.has_any_role(ARRAY['Director', 'MasterAdmin', 'SystemAdmin', 'HRAdmin', 'PME']) THEN
        IF v_is_hod AND v_scope = 'DIVISIONS' THEN
            IF EXISTS (
                SELECT 1
                  FROM jsonb_array_elements_text(COALESCE(p_audience->'divisions', '[]'::jsonb)) elem
                 WHERE NOT (elem = ANY(public.caller_division_codes()))
            ) THEN
                RAISE EXCEPTION 'HOD may only issue notices to their own division';
            END IF;
        ELSE
            RAISE EXCEPTION 'Not authorized to issue this notice';
        END IF;
    END IF;

    INSERT INTO public.notices (
        notice_no, kind, title, body, issued_by, audience, must_ack, ack_by, valid_to, supersedes
    ) VALUES (
        btrim(p_notice_no), p_kind, btrim(p_title), COALESCE(p_body, ''), v_caller,
        COALESCE(p_audience, '{"scope":"ALL"}'::jsonb), COALESCE(p_must_ack, false), p_ack_by, p_valid_to, p_supersedes
    )
    RETURNING id INTO v_id;

    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.notice_issue(text, text, text, text, jsonb, boolean, date, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notice_issue(text, text, text, text, jsonb, boolean, date, date, uuid) TO authenticated;

-- 3. general_meeting_schedule: replace 'Admin' with 'HRAdmin'
CREATE OR REPLACE FUNCTION public.general_meeting_schedule(
    p_title text,
    p_meeting_date date,
    p_venue text DEFAULT '',
    p_agenda_summary text DEFAULT '',
    p_audience jsonb DEFAULT '{"scope":"ALL"}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_id uuid;
BEGIN
    IF v_caller IS NULL OR NOT public.has_any_role(ARRAY['Director', 'MasterAdmin', 'SystemAdmin', 'HRAdmin', 'HOD', 'DivisionHead']) THEN
        RAISE EXCEPTION 'Not authorized to schedule general institute meetings';
    END IF;

    INSERT INTO public.general_meetings (title, meeting_date, venue, agenda_summary, audience, created_by)
    VALUES (btrim(p_title), p_meeting_date, COALESCE(p_venue, ''), COALESCE(p_agenda_summary, ''), COALESCE(p_audience, '{"scope":"ALL"}'::jsonb), v_caller)
    RETURNING id INTO v_id;

    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.general_meeting_schedule(text, date, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.general_meeting_schedule(text, date, text, text, jsonb) TO authenticated;

-- 4. dak_letter_update_status: replace 'Admin' with 'HRAdmin'
CREATE OR REPLACE FUNCTION public.dak_letter_update_status(
    p_id uuid,
    p_status text
)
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

    UPDATE public.dak_letters
       SET status = p_status
     WHERE id = p_id
       AND (
           assigned_to = v_caller
           OR created_by = v_caller
           OR public.has_any_role(ARRAY['Director', 'MasterAdmin', 'SystemAdmin', 'HRAdmin', 'PME'])
       );
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Dak entry not found or not editable';
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.dak_letter_update_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dak_letter_update_status(uuid, text) TO authenticated;

-- 5. RLS policies: replace 'Admin' with 'HRAdmin' on safety_incidents_read and campus_requests_read
DROP POLICY IF EXISTS safety_incidents_read ON public.safety_incidents;
CREATE POLICY safety_incidents_read ON public.safety_incidents
    FOR SELECT TO authenticated
    USING (
        reported_by = (SELECT auth.uid())
        OR public.has_any_role(ARRAY['Director', 'MasterAdmin', 'SystemAdmin', 'HRAdmin', 'HOD', 'DivisionHead', 'Technician'])
    );

DROP POLICY IF EXISTS campus_requests_read ON public.campus_requests;
CREATE POLICY campus_requests_read ON public.campus_requests
    FOR SELECT TO authenticated
    USING (
        requested_by = (SELECT auth.uid())
        OR public.has_any_role(ARRAY['Director', 'MasterAdmin', 'SystemAdmin', 'HRAdmin', 'HOD', 'DivisionHead'])
    );
