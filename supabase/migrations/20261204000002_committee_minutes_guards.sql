-- Phase 3 Part A: close the committee-minutes holes.
-- 1. signature_attest: only known subjects; minutes need an APPROVED version and a signer the
--    committee's sign_policy allows; the version is SIGNED only once the policy is met.
-- 2. minutes_approve: chair (or Director) only.
-- 3. Readers without a seat see minutes (and comments) only once SIGNED.
-- 4. A SIGNED / ISSUED / CONFIRMED body can never change.

ALTER TABLE public.signatures ADD COLUMN IF NOT EXISTS seat text;
-- The sign policy is copied onto the version at approval, so a later committee edit cannot change it.
ALTER TABLE public.minutes_versions ADD COLUMN IF NOT EXISTS sign_policy text;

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
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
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
        IF NOT COALESCE(public.has_any_role(ARRAY['Director', 'HRAdmin', 'Admin', 'MasterAdmin', 'SystemAdmin', 'HOD', 'DivisionHead']), false) THEN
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

CREATE OR REPLACE FUNCTION public.minutes_approve(p_version_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_committee_id uuid;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;

    SELECT m.committee_id INTO v_committee_id
      FROM public.minutes_versions mv
      JOIN public.meetings m ON m.id = mv.meeting_id
     WHERE mv.id = p_version_id;

    IF v_committee_id IS NULL
       OR NOT COALESCE(public.committee_seat(v_committee_id) = 'CHAIRPERSON' OR public.caller_has_role('Director'), false) THEN
        RAISE EXCEPTION 'Only the chair can approve minutes';
    END IF;

    UPDATE public.minutes_versions
       SET status = 'APPROVED', approved_by = v_caller, approved_at = now(),
           sign_policy = (SELECT c.sign_policy FROM public.committees c WHERE c.id = v_committee_id)
     WHERE id = p_version_id AND status IN ('DRAFT', 'CIRCULATED');

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Minutes version is not in DRAFT or CIRCULATED state';
    END IF;
END;
$$;

DROP POLICY IF EXISTS minutes_versions_read ON public.minutes_versions;
CREATE POLICY minutes_versions_read ON public.minutes_versions
    FOR SELECT TO authenticated
    USING (EXISTS (
        SELECT 1 FROM public.meetings m
         WHERE m.id = minutes_versions.meeting_id
           AND public.committee_can_read(m.committee_id)
           AND (minutes_versions.status IN ('SIGNED', 'ISSUED', 'CONFIRMED')
                OR public.committee_seat(m.committee_id) IS NOT NULL
                OR public.caller_is_committee_authority())
    ));

DROP POLICY IF EXISTS minutes_comments_read ON public.minutes_comments;
CREATE POLICY minutes_comments_read ON public.minutes_comments
    FOR SELECT TO authenticated
    USING (EXISTS (
        SELECT 1
          FROM public.minutes_versions mv
          JOIN public.meetings m ON m.id = mv.meeting_id
         WHERE mv.id = minutes_comments.minutes_version_id
           AND public.committee_can_read(m.committee_id)
           AND (mv.status IN ('SIGNED', 'ISSUED', 'CONFIRMED')
                OR public.committee_seat(m.committee_id) IS NOT NULL
                OR public.caller_is_committee_authority())
    ));

-- Commenting is for seat holders (and authority) while the minutes are open.
CREATE OR REPLACE FUNCTION public.minutes_comment_add(
    p_version_id uuid,
    p_comment text,
    p_agenda_item_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_committee_id uuid;
    v_status text;
    v_id uuid;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;

    SELECT m.committee_id, mv.status INTO v_committee_id, v_status
      FROM public.minutes_versions mv
      JOIN public.meetings m ON m.id = mv.meeting_id
     WHERE mv.id = p_version_id;

    IF v_committee_id IS NULL
       OR NOT COALESCE(public.committee_seat(v_committee_id) IS NOT NULL OR public.caller_is_committee_authority(), false) THEN
        RAISE EXCEPTION 'Not authorized to comment on these minutes';
    END IF;
    IF v_status NOT IN ('DRAFT', 'CIRCULATED') THEN
        RAISE EXCEPTION 'Comments close once the minutes are approved';
    END IF;

    INSERT INTO public.minutes_comments (minutes_version_id, agenda_item_id, author_user_id, comment)
    VALUES (p_version_id, p_agenda_item_id, v_caller, btrim(p_comment))
    RETURNING id INTO v_id;

    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.minutes_versions_lock()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF OLD.status IN ('SIGNED', 'ISSUED', 'CONFIRMED') AND NEW.body_markdown IS DISTINCT FROM OLD.body_markdown THEN
        RAISE EXCEPTION 'Signed minutes cannot be changed; issue a corrigendum instead';
    END IF;
    RETURN NEW;
END;
$$;

-- Attendance decides who may sign (ALL_PRESENT). Freeze it once minutes are approved,
-- so the signer set cannot be changed under a version in signing.
CREATE OR REPLACE FUNCTION public.meeting_attendance_lock()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.minutes_versions mv
                WHERE mv.meeting_id = COALESCE(NEW.meeting_id, OLD.meeting_id)
                  AND mv.status IN ('APPROVED', 'SIGNED', 'ISSUED', 'CONFIRMED')) THEN
        RAISE EXCEPTION 'Attendance is locked once the minutes are approved';
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_meeting_attendance_lock ON public.meeting_attendance;
CREATE TRIGGER trg_meeting_attendance_lock
    BEFORE INSERT OR UPDATE OR DELETE ON public.meeting_attendance
    FOR EACH ROW EXECUTE FUNCTION public.meeting_attendance_lock();

DROP TRIGGER IF EXISTS trg_minutes_versions_lock ON public.minutes_versions;
CREATE TRIGGER trg_minutes_versions_lock
    BEFORE UPDATE ON public.minutes_versions
    FOR EACH ROW EXECUTE FUNCTION public.minutes_versions_lock();
