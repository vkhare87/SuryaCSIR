-- 20261206000001_security_audit_fixes.sql
-- Security audit remediation:
--   1. Authorize public.signature_attest (verified caller + committee_can_run & APPROVED check for minutes_version)
--   2. Enable security_invoker = true on public.project_lessons view
--   3. Fix non-existent role names ('Finance' -> 'FinanceAdmin', 'Admin' -> 'HRAdmin') in public.my_decisions()
--   4. Constrain access_requests_insert_own to status = 'PENDING' with null reviewer fields
--   5. Gate operational/partner SELECT policies with public.caller_is_verified()
--   6. Gate unverified SECURITY DEFINER RPCs with public.caller_is_verified()
--   7. Explicitly revoke PUBLIC/anon execute on patched functions and handle_new_auth_user()

-- ── 1. Authorize public.signature_attest ──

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
    v_caller uuid := auth.uid();
    v_signer_name text;
    v_prev_hash text;
    v_chain_hash text;
    v_code text;
    v_sig_id uuid;
    v_committee_id uuid;
    v_mv_status text;
BEGIN
    IF v_caller IS NULL OR NOT public.caller_is_verified() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    IF length(btrim(COALESCE(p_payload_hash, ''))) < 8 THEN
        RAISE EXCEPTION 'Valid payload hash is required';
    END IF;

    IF p_subject_type = 'minutes_version' THEN
        SELECT m.committee_id, mv.status
          INTO v_committee_id, v_mv_status
          FROM public.minutes_versions mv
          JOIN public.meetings m ON m.id = mv.meeting_id
         WHERE mv.id = p_subject_id::uuid;

        IF v_committee_id IS NULL THEN
            RAISE EXCEPTION 'Minutes version not found';
        END IF;

        IF NOT public.committee_can_run(v_committee_id) THEN
            RAISE EXCEPTION 'Not authorized to sign minutes for this committee';
        END IF;

        IF v_mv_status <> 'APPROVED' THEN
            RAISE EXCEPTION 'Minutes must be APPROVED before signing';
        END IF;
    END IF;

    -- Serialize hash-chain appends within the transaction
    PERFORM pg_advisory_xact_lock(hashtext('public.signatures'));

    SELECT COALESCE(s."Name", u.email, 'Member')
      INTO v_signer_name
      FROM auth.users u
      LEFT JOIN public.staff s ON s.user_id = u.id
     WHERE u.id = v_caller
     LIMIT 1;

    SELECT COALESCE(chain_hash, 'GENESIS')
      INTO v_prev_hash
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
        id, subject_type, subject_id, signer_user_id, signer_name, level, payload_hash, prev_hash, chain_hash, verification_code
    ) VALUES (
        v_sig_id, p_subject_type, p_subject_id, v_caller, v_signer_name, COALESCE(p_level, 'ATTEST'),
        p_payload_hash, v_prev_hash, v_chain_hash, v_code
    );

    IF p_subject_type = 'minutes_version' THEN
        UPDATE public.minutes_versions
           SET status = 'SIGNED',
               pdf_hash = p_payload_hash,
               verification_code = v_code,
               signed_at = now()
         WHERE id = p_subject_id::uuid;

        UPDATE public.meetings m
           SET stage = 'MINUTES_SIGNED'
          FROM public.minutes_versions mv
         WHERE mv.id = p_subject_id::uuid
           AND m.id = mv.meeting_id;
    END IF;

    RETURN v_code;
END;
$$;

REVOKE ALL ON FUNCTION public.signature_attest(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.signature_attest(text, text, text, text) TO authenticated;

-- ── 2. Enforce RLS on public.project_lessons view ──

ALTER VIEW public."project_lessons" SET (security_invoker = true);

-- ── 3. Fix non-existent role names in public.my_decisions() ──

CREATE OR REPLACE FUNCTION public.my_decisions()
RETURNS TABLE(
    kind text,
    subject_type text,
    subject_id text,
    title text,
    requester_user_id uuid,
    waiting_since timestamptz,
    quick boolean,
    link text,
    days_waiting integer,
    open_question boolean
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
    WITH div_codes AS (
        SELECT unnest(public.caller_division_codes()) AS code
    ),
    raw_items AS (
        -- 1. Proposal review steps
        SELECT
            prs.kind,
            'proposal'::text AS subject_type,
            prs.proposal_id::text AS subject_id,
            COALESCE(pr.title, 'Proposal review') AS title,
            pr.created_by AS requester_user_id,
            prs.created_at AS waiting_since,
            false AS quick,
            '/proposals/' || prs.proposal_id::text AS link
          FROM public.proposal_review_steps prs
          JOIN public.proposals pr ON pr.id = prs.proposal_id
         WHERE prs.status = 'PENDING'
           AND (
               (prs.kind IN ('DIRECTOR_APPROVAL', 'DIRECTOR_FORWARD') AND public.has_any_role(ARRAY['Director', 'MasterAdmin']))
               OR (prs.kind = 'PME_VETTING' AND public.has_any_role(ARRAY['PME', 'MasterAdmin']))
               OR (prs.kind = 'FINANCE' AND public.has_any_role(ARRAY['FinanceAdmin', 'MasterAdmin']))
           )

        UNION ALL

        -- 2. Project progress reports awaiting division / PME review
        SELECT
            'PROGRESS_REPORT'::text AS kind,
            'project_report'::text AS subject_type,
            rep.id::text AS subject_id,
            'Progress report: ' || rep.project_no || ' (' || rep.period_label || ')' AS title,
            rep.submitted_by AS requester_user_id,
            COALESCE(rep.submitted_at, rep.created_at) AS waiting_since,
            false AS quick,
            '/reports/' || rep.id::text || '/edit' AS link
          FROM public.project_reports rep
         WHERE rep.status IN ('SUBMITTED', 'UNDER_REVIEW')
           AND (
               public.has_any_role(ARRAY['PME', 'Director', 'MasterAdmin'])
               OR (rep.division_code IS NOT NULL AND EXISTS (SELECT 1 FROM div_codes d WHERE d.code = rep.division_code))
           )

        UNION ALL

        -- 3. Project change steps
        SELECT
            pcs.kind,
            'project_change'::text AS subject_type,
            pcs.change_id::text AS subject_id,
            'Project change (' || pcr.kind || ')' AS title,
            pcr.created_by AS requester_user_id,
            pcs.created_at AS waiting_since,
            false AS quick,
            '/projects/' || pcr.project_id AS link
          FROM public.project_change_steps pcs
          JOIN public.project_change_requests pcr ON pcr.id = pcs.change_id
         WHERE pcs.status = 'PENDING'
           AND (
               (pcs.kind IN ('DIRECTOR_APPROVAL', 'DIRECTOR_FORWARD') AND public.has_any_role(ARRAY['Director', 'MasterAdmin']))
               OR (pcs.kind = 'PME_VETTING' AND public.has_any_role(ARRAY['PME', 'MasterAdmin']))
               OR (pcs.kind = 'FINANCE' AND public.has_any_role(ARRAY['FinanceAdmin', 'MasterAdmin']))
           )

        UNION ALL

        -- 4. Project completion steps
        SELECT
            pcomp.kind,
            'project_completion'::text AS subject_type,
            pcomp.report_id::text AS subject_id,
            'Project completion report' AS title,
            pcr.created_by AS requester_user_id,
            pcomp.created_at AS waiting_since,
            false AS quick,
            '/projects/' || pcr.project_id AS link
          FROM public.project_completion_steps pcomp
          JOIN public.project_completion_reports pcr ON pcr.id = pcomp.report_id
         WHERE pcomp.status = 'PENDING'
           AND (
               (pcomp.kind = 'DIRECTOR_APPROVAL' AND public.has_any_role(ARRAY['Director', 'MasterAdmin']))
               OR (pcomp.kind = 'PME_VETTING' AND public.has_any_role(ARRAY['PME', 'MasterAdmin']))
               OR (pcomp.kind = 'FINANCE' AND public.has_any_role(ARRAY['FinanceAdmin', 'MasterAdmin']))
           )

        UNION ALL

        -- 5. Room bookings waiting on desk / authority
        SELECT
            'ROOM_BOOKING'::text AS kind,
            'room_booking'::text AS subject_type,
            rb.id::text AS subject_id,
            'Room booking: ' || COALESCE(r.name, 'Room') || ' — ' || rb.purpose AS title,
            rb.booked_by AS requester_user_id,
            rb.created_at AS waiting_since,
            true AS quick,
            '/rooms'::text AS link
          FROM public.room_bookings rb
          JOIN public.rooms r ON r.id = rb.room_id
         WHERE rb.status = 'REQUESTED'
           AND (
               public.caller_is_committee_authority()
               OR public.has_any_role(ARRAY['HRAdmin', 'MasterAdmin', 'SystemAdmin'])
               OR EXISTS (SELECT 1 FROM public.module_desks md WHERE md.desk = 'rooms' AND md.user_id = (SELECT auth.uid()))
           )

        UNION ALL

        -- 6. Hospitality requests waiting on desk / authority
        SELECT
            'HOSPITALITY'::text AS kind,
            'hospitality_request'::text AS subject_type,
            hr.id::text AS subject_id,
            'Refreshments (' || hr.headcount::text || '): ' || hr.items AS title,
            hr.requested_by AS requester_user_id,
            hr.created_at AS waiting_since,
            true AS quick,
            '/rooms'::text AS link
          FROM public.hospitality_requests hr
         WHERE hr.status = 'REQUESTED'
           AND (
               public.caller_is_committee_authority()
               OR public.has_any_role(ARRAY['HRAdmin', 'MasterAdmin', 'SystemAdmin'])
               OR EXISTS (SELECT 1 FROM public.module_desks md WHERE md.desk = 'hospitality' AND md.user_id = (SELECT auth.uid()))
           )
    )
    SELECT
        ri.kind,
        ri.subject_type,
        ri.subject_id,
        ri.title,
        ri.requester_user_id,
        ri.waiting_since,
        ri.quick,
        ri.link,
        GREATEST(0, (public.ist_today() - ri.waiting_since::date))::integer AS days_waiting,
        EXISTS (
            SELECT 1
              FROM public.decision_questions dq
             WHERE dq.subject_type = ri.subject_type
               AND dq.subject_id = ri.subject_id
               AND dq.answered_at IS NULL
        ) AS open_question
      FROM raw_items ri
     ORDER BY ri.waiting_since ASC;
$$;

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

DROP POLICY IF EXISTS outside_contacts_read ON public.outside_contacts;
CREATE POLICY outside_contacts_read ON public.outside_contacts
    FOR SELECT TO authenticated USING (public.caller_is_verified());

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
    FOR SELECT TO authenticated USING (public.caller_is_verified());

DROP POLICY IF EXISTS action_items_select ON public.action_items;
CREATE POLICY action_items_select ON public.action_items
    FOR SELECT TO authenticated USING (public.caller_is_verified());

DROP POLICY IF EXISTS agenda_items_select ON public.agenda_items;
CREATE POLICY agenda_items_select ON public.agenda_items
    FOR SELECT TO authenticated USING (public.caller_is_verified());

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
    v_id uuid;
BEGIN
    IF v_caller IS NULL OR NOT public.caller_is_verified() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;
    INSERT INTO public.supervisor_meetings (student_user_id, met_on, notes, next_goal)
    VALUES (v_caller, COALESCE(p_met_on, public.ist_today()), btrim(p_notes), COALESCE(btrim(p_next_goal), ''))
    RETURNING id INTO v_id;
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
BEGIN
    IF v_caller IS NULL OR NOT public.caller_is_verified() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;
    INSERT INTO public.equipment_faults (equipment_id, reported_by, fault_summary, severity)
    VALUES (p_equipment_id, v_caller, btrim(p_summary), COALESCE(p_severity, 'DOWN'))
    RETURNING id INTO v_id;
    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.equipment_fault_report(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.equipment_fault_report(text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.no_dues_request()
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
    INSERT INTO public.no_dues_clearances (applicant_user_id) VALUES (v_caller) RETURNING id INTO v_id;
    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.no_dues_request() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.no_dues_request() TO authenticated;

CREATE OR REPLACE FUNCTION public.campus_request_create(
    p_kind text,
    p_needed_on date,
    p_details text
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
    INSERT INTO public.campus_requests (kind, requested_by, needed_on, details)
    VALUES (p_kind, v_caller, p_needed_on, btrim(p_details))
    RETURNING id INTO v_id;
    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.campus_request_create(text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.campus_request_create(text, date, text) TO authenticated;

-- ── 7. Revoke direct execute on auth trigger function ──

REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;
