-- 20261225000101_security_audit_fixes.sql
-- Security audit remediation (reconciled with PRs #43-#47, re-sequenced after 20261225000004):
--   1. Authorize public.signature_attest (preserving 20261204000002 guards + verified caller + removing dead 'Admin')
--   2. Preserve public.project_lessons view (security_invoker=false + WHERE status='APPROVED' AND caller_is_verified())
--   3. Revoke PUBLIC/anon execute on public.my_decisions() (role fix already applied by 20261205000401)
--   4. Constrain access_requests_insert_own to status = 'PENDING' with null reviewer fields
--   5. Gate previously open operational/partner SELECT policies with public.caller_is_verified()
--      (preserving stricter committee_can_read on agenda_items and division-scoped outside_contacts_read,
--       and allowing stewards to read their own row on data_stewards for contribution_is_reviewer())
--   6. Gate unverified SECURITY DEFINER RPCs with public.caller_is_verified()
--      (preserving 20261205000101 supervisor_meeting_log & 20261206000003 equipment_fault_report bodies,
--       and keeping 20261205000006 no_dues_request / campus_request_create bodies intact)
--   7. Explicitly revoke PUBLIC/anon execute on patched functions and handle_new_auth_user()

-- ── 1. Authorize public.signature_attest (preserves 20261204000002 + triggers from 20261206000002) ──

CREATE OR REPLACE FUNCTION public.signature_attest(
    p_subject_type text,
    p_subject_id text,
    p_payload_hash text,
    p_level text DEFAULT 'ATTEST'
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller      uuid := auth.uid();
    v_signer_name text;
    v_prev_hash   text;
    v_chain_hash  text;
    v_code        text;
    v_sig_id      uuid;
    v_version     public.minutes_versions%ROWTYPE;
    v_committee   public.committees%ROWTYPE;
    v_seat        text;
    v_done        boolean := false;
BEGIN
    IF v_caller IS NULL OR NOT public.caller_is_verified() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;
    IF length(btrim(COALESCE(p_payload_hash, ''))) < 8 THEN
        RAISE EXCEPTION 'Valid payload hash is required';
    END IF;

    IF p_subject_type = 'minutes_version' THEN
        SELECT * INTO v_version FROM public.minutes_versions WHERE id = p_subject_id::uuid FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Minutes not found';
        END IF;
        SELECT c.* INTO v_committee
          FROM public.committees c JOIN public.meetings m ON m.committee_id = c.id
         WHERE m.id = v_version.meeting_id;
        IF v_version.status <> 'APPROVED' THEN
            RAISE EXCEPTION 'Only approved minutes can be signed';
        END IF;

        v_seat := public.committee_seat(v_committee.id);
        v_committee.sign_policy := COALESCE(v_version.sign_policy, v_committee.sign_policy);
        IF v_committee.sign_policy = 'ALL_PRESENT' THEN
            IF NOT COALESCE(EXISTS (
                SELECT 1 FROM public.meeting_attendance a
                 WHERE a.meeting_id = v_version.meeting_id
                   AND a.staff_id = public.caller_staff_id()
                   AND a.status IN ('PRESENT', 'ONLINE')
            ), false) THEN
                RAISE EXCEPTION 'Only members present at the meeting can sign these minutes';
            END IF;
        ELSIF NOT COALESCE(v_seat IN ('CHAIRPERSON', 'MEMBER_SECRETARY'), false) THEN
            RAISE EXCEPTION 'Only the chair and the member secretary can sign these minutes';
        END IF;

        IF EXISTS (SELECT 1 FROM public.signatures s
                    WHERE s.subject_type = p_subject_type AND s.subject_id = p_subject_id
                      AND s.signer_user_id = v_caller) THEN
            RAISE EXCEPTION 'You have already signed these minutes';
        END IF;
        IF EXISTS (SELECT 1 FROM public.signatures s
                    WHERE s.subject_type = p_subject_type AND s.subject_id = p_subject_id
                      AND s.payload_hash <> p_payload_hash) THEN
            RAISE EXCEPTION 'These minutes differ from the text already signed';
        END IF;
    ELSIF p_subject_type = 'official_letter' THEN
        IF NOT COALESCE(public.has_any_role(ARRAY['Director', 'HRAdmin', 'MasterAdmin', 'SystemAdmin', 'HOD', 'DivisionHead']), false) THEN
            RAISE EXCEPTION 'Not authorized to sign official letters';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM public.official_letters WHERE id = p_subject_id::uuid) THEN
            RAISE EXCEPTION 'Letter not found';
        END IF;
    ELSE
        RAISE EXCEPTION 'Unknown signature subject';
    END IF;

    SELECT COALESCE(s."Name", u.email, 'Member')
      INTO v_signer_name
      FROM auth.users u
      LEFT JOIN public.staff s ON s.user_id = u.id
     WHERE u.id = v_caller
     LIMIT 1;

    SELECT chain_hash INTO v_prev_hash
      FROM public.signatures
     ORDER BY signed_at DESC, id DESC
     LIMIT 1;
    v_prev_hash := COALESCE(v_prev_hash, 'GENESIS');

    v_sig_id := gen_random_uuid();
    v_chain_hash := encode(
        sha256((v_prev_hash || '|' || p_subject_type || '|' || p_subject_id || '|' || p_payload_hash || '|' || v_caller::text)::bytea),
        'hex'
    );
    v_code := 'SURYA-' || upper(substr(replace(v_sig_id::text, '-', ''), 1, 10));

    INSERT INTO public.signatures (
        id, subject_type, subject_id, signer_user_id, signer_name, level, payload_hash, prev_hash, chain_hash, verification_code, seat
    ) VALUES (
        v_sig_id, p_subject_type, p_subject_id, v_caller, v_signer_name, COALESCE(p_level, 'ATTEST'),
        p_payload_hash, v_prev_hash, v_chain_hash, v_code, v_seat
    );

    IF p_subject_type = 'minutes_version' THEN
        IF v_committee.sign_policy = 'ALL_PRESENT' THEN
            v_done := NOT EXISTS (
                SELECT 1 FROM public.meeting_attendance a
                  JOIN public.staff st ON st."ID" = a.staff_id AND st.user_id IS NOT NULL
                 WHERE a.meeting_id = v_version.meeting_id
                   AND a.status IN ('PRESENT', 'ONLINE')
                   AND NOT EXISTS (SELECT 1 FROM public.signatures s
                                    WHERE s.subject_type = p_subject_type AND s.subject_id = p_subject_id
                                      AND s.signer_user_id = st.user_id)
            );
        ELSE
            v_done := EXISTS (SELECT 1 FROM public.signatures s
                               WHERE s.subject_type = p_subject_type AND s.subject_id = p_subject_id AND s.seat = 'CHAIRPERSON')
                  AND EXISTS (SELECT 1 FROM public.signatures s
                               WHERE s.subject_type = p_subject_type AND s.subject_id = p_subject_id AND s.seat = 'MEMBER_SECRETARY');
        END IF;

        IF v_done THEN
            UPDATE public.minutes_versions
               SET status = 'SIGNED', pdf_hash = p_payload_hash, verification_code = v_code, signed_at = now()
             WHERE id = v_version.id;
            UPDATE public.meetings SET stage = 'MINUTES_SIGNED' WHERE id = v_version.meeting_id;
        END IF;
    END IF;

    RETURN v_code;
END;
$$;

REVOKE ALL ON FUNCTION public.signature_attest(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.signature_attest(text, text, text, text) TO authenticated;

-- ── 2. public.project_lessons view ──
-- Intentionally kept as security_invoker=false (20261121000008): its WHERE clause already enforces
-- r.status = 'APPROVED' AND public.caller_is_verified(), letting verified staff read institutional
-- lessons across divisions without exposing underlying private project/completion rows.

-- ── 3. Tighten grants on public.my_decisions() (body already updated in 20261205000401) ──

REVOKE ALL ON FUNCTION public.my_decisions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_decisions() TO authenticated;

-- ── 4. Tighten access_requests_insert_own ──

DROP POLICY IF EXISTS access_requests_insert_own ON public.access_requests;
CREATE POLICY access_requests_insert_own ON public.access_requests
    FOR INSERT TO authenticated
    WITH CHECK (
        (SELECT auth.uid()) = user_id
        AND status = 'PENDING'
        AND reviewed_by IS NULL
        AND reviewed_at IS NULL
    );

-- ── 5. Gate operational/partner SELECT policies with caller_is_verified() ──

DROP POLICY IF EXISTS signatures_read_all ON public.signatures;
CREATE POLICY signatures_read_all ON public.signatures
    FOR SELECT TO authenticated USING (public.caller_is_verified());

DROP POLICY IF EXISTS delegation_rules_read_all ON public.delegation_rules;
CREATE POLICY delegation_rules_read_all ON public.delegation_rules
    FOR SELECT TO authenticated USING (public.caller_is_verified());

DROP POLICY IF EXISTS instrument_bookings_read_all ON public.instrument_bookings;
CREATE POLICY instrument_bookings_read_all ON public.instrument_bookings
    FOR SELECT TO authenticated USING (public.caller_is_verified());

DROP POLICY IF EXISTS technologies_read ON public.technologies;
CREATE POLICY technologies_read ON public.technologies
    FOR SELECT TO authenticated USING (public.caller_is_verified());

DROP POLICY IF EXISTS technology_events_read ON public.technology_events;
CREATE POLICY technology_events_read ON public.technology_events
    FOR SELECT TO authenticated USING (public.caller_is_verified());

DROP POLICY IF EXISTS outside_threads_read ON public.outside_threads;
CREATE POLICY outside_threads_read ON public.outside_threads
    FOR SELECT TO authenticated USING (public.caller_is_verified());

-- outside_contacts_read is already division-scoped in 20261205000201_division_records.sql; do not widen it.

DROP POLICY IF EXISTS equipment_faults_read ON public.equipment_faults;
CREATE POLICY equipment_faults_read ON public.equipment_faults
    FOR SELECT TO authenticated USING (public.caller_is_verified());

DROP POLICY IF EXISTS ip_intelligence_select ON public.ip_intelligence;
CREATE POLICY ip_intelligence_select ON public.ip_intelligence
    FOR SELECT TO authenticated USING (public.caller_is_verified());

DROP POLICY IF EXISTS mous_select ON public.mous;
CREATE POLICY mous_select ON public.mous
    FOR SELECT TO authenticated USING (public.caller_is_verified());

DROP POLICY IF EXISTS tech_transfers_select ON public.tech_transfers;
CREATE POLICY tech_transfers_select ON public.tech_transfers
    FOR SELECT TO authenticated USING (public.caller_is_verified());

DROP POLICY IF EXISTS scientific_outputs_select ON public.scientific_outputs;
CREATE POLICY scientific_outputs_select ON public.scientific_outputs
    FOR SELECT TO authenticated USING (public.caller_is_verified());

DROP POLICY IF EXISTS staff_expertise_select ON public.staff_expertise;
CREATE POLICY staff_expertise_select ON public.staff_expertise
    FOR SELECT TO authenticated USING (public.caller_is_verified());

DROP POLICY IF EXISTS data_stewards_select ON public.data_stewards;
CREATE POLICY data_stewards_select ON public.data_stewards
    FOR SELECT TO authenticated USING (public.caller_is_verified() OR user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS action_items_select ON public.action_items;
CREATE POLICY action_items_select ON public.action_items
    FOR SELECT TO authenticated USING (public.caller_is_verified());

-- agenda_items_select is already committee-scoped via committee_can_read() in 20261121000010; do not widen it.

-- ── 6. Gate unverified SECURITY DEFINER RPCs ──

CREATE OR REPLACE FUNCTION public.acting_capacity(p_user uuid, p_on date)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT 'Acting ' || a.role || coalesce(' of ' || a.division_code, '') || ' (' || a.order_ref || ')'
    FROM public.acting_assignments a
   WHERE public.caller_is_verified()
     AND a.acting_user_id = p_user
     AND p_on BETWEEN a.from_on AND a.to_on
   ORDER BY a.from_on DESC
   LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.acting_capacity(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.acting_capacity(uuid, date) TO authenticated;

CREATE OR REPLACE FUNCTION public.letter_request(
    p_template_kind text,
    p_subject text,
    p_body_markdown text DEFAULT ''
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_name text;
    v_no text;
    v_id uuid;
BEGIN
    IF v_caller IS NULL OR NOT public.caller_is_verified() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    SELECT COALESCE(s."Name", psp.name, u.email, 'Member')
      INTO v_name
      FROM auth.users u
      LEFT JOIN public.staff s ON s.user_id = u.id
      LEFT JOIN public.project_staff_persons psp ON psp.user_id = u.id
     WHERE u.id = v_caller
     LIMIT 1;

    v_id := gen_random_uuid();
    v_no := 'LTR-' || to_char(now(), 'YYYY') || '-' || upper(substr(replace(v_id::text, '-', ''), 1, 6));

    INSERT INTO public.official_letters (
        id, letter_no, template_kind, recipient_user_id, recipient_name, subject, body_markdown, status, created_by
    ) VALUES (
        v_id, v_no, p_template_kind, v_caller, v_name, btrim(p_subject), COALESCE(p_body_markdown, ''), 'REQUESTED', v_caller
    );

    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.letter_request(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.letter_request(text, text, text) TO authenticated;

-- Preserves 20261205000101_role_homes_security.sql logic + verified caller check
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
    IF v_caller IS NULL OR NOT public.caller_is_verified() THEN
        RAISE EXCEPTION 'Not authorized';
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

REVOKE ALL ON FUNCTION public.supervisor_meeting_log(date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supervisor_meeting_log(date, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.private_grievance_submit(
    p_category text,
    p_summary text,
    p_against_user_id uuid DEFAULT NULL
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
    IF v_caller IS NULL OR NOT public.caller_is_verified() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;
    IF length(btrim(COALESCE(p_summary, ''))) < 10 THEN
        RAISE EXCEPTION 'Summary must be at least 10 characters';
    END IF;
    INSERT INTO public.private_grievances (reporter_user_id, against_user_id, category, summary)
    VALUES (v_caller, p_against_user_id, COALESCE(btrim(p_category), 'Academic'), btrim(p_summary))
    RETURNING id INTO v_id;
    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.private_grievance_submit(text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.private_grievance_submit(text, text, uuid) TO authenticated;

-- Preserves 20261206000003_fault_working_status.sql logic + verified caller check
CREATE OR REPLACE FUNCTION public.equipment_fault_report(
    p_equipment_id text,
    p_summary text,
    p_severity text DEFAULT 'DOWN'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_id uuid;
    v_runs boolean;
BEGIN
    IF v_caller IS NULL OR NOT public.caller_is_verified() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;
    IF length(btrim(COALESCE(p_summary, ''))) = 0 THEN
        RAISE EXCEPTION 'Say what is wrong';
    END IF;
    v_runs := COALESCE(public.caller_runs_instrument(p_equipment_id), false);
    INSERT INTO public.equipment_faults (equipment_id, reported_by, fault_summary, severity, prev_working_status)
    VALUES (p_equipment_id, v_caller, btrim(p_summary), COALESCE(p_severity, 'DOWN'),
            (SELECT e."WorkingStatus" FROM public.equipment e WHERE e."UInsID" = p_equipment_id))
    RETURNING id INTO v_id;

    IF COALESCE(p_severity, 'DOWN') = 'DOWN' AND v_runs THEN
        UPDATE public.equipment SET "WorkingStatus" = 'Not working (fault reported ' || public.ist_today()::text || ')'
         WHERE "UInsID" = p_equipment_id;
        INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
        SELECT DISTINCT b.requested_by, 'instrument-down', 'warning', p_equipment_id || ' is down',
               'Your booking may not go ahead. Check with the instrument in-charge.', '/desk?tab=instruments', 'rule', 'fault:' || v_id
          FROM public.instrument_bookings b
         WHERE b.equipment_id = p_equipment_id
           AND b.status IN ('PENDING', 'APPROVED')
           AND b.starts_at BETWEEN now() AND now() + interval '14 days'
           AND b.requested_by <> v_caller
        ON CONFLICT (user_id, dedupe_key) DO NOTHING;
    END IF;
    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.equipment_fault_report(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.equipment_fault_report(text, text, text) TO authenticated;

-- no_dues_request() and campus_request_create() bodies are already hardened in 20261205000006; tighten grants only
REVOKE ALL ON FUNCTION public.no_dues_request() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.no_dues_request() TO authenticated;

REVOKE ALL ON FUNCTION public.campus_request_create(text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.campus_request_create(text, date, text) TO authenticated;

-- ── 7. Revoke direct execute on auth trigger function ──

REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;
