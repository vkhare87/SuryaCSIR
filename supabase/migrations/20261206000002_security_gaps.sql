-- Phase 7: four security gaps found in earlier phases.

-- ── 1. Signature chain race ──────────────────────────────────────────────────
-- signature_attest and no_dues_signoff each read the newest chain_hash and then insert. Two signers at
-- the same moment read the same "newest" row and fork the chain. This trigger takes one lock for the
-- whole chain, then sets prev_hash, chain_hash and signed_at itself, with the same formula both
-- functions use (prev | subject_type | subject_id | payload_hash | signer).
CREATE OR REPLACE FUNCTION public.signatures_chain_link()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_prev text;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('surya:signatures_chain'));
    SELECT chain_hash INTO v_prev FROM public.signatures ORDER BY signed_at DESC, id DESC LIMIT 1;
    NEW.prev_hash := COALESCE(v_prev, 'GENESIS');
    NEW.chain_hash := encode(sha256((
        NEW.prev_hash || '|' || NEW.subject_type || '|' || NEW.subject_id || '|' || NEW.payload_hash || '|' || NEW.signer_user_id::text
    )::bytea), 'hex');
    -- now() is the transaction start; a signer that waited on the lock must still sort after the row it chained to.
    NEW.signed_at := clock_timestamp();
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.signatures_chain_link() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS signatures_chain_link ON public.signatures;
CREATE TRIGGER signatures_chain_link BEFORE INSERT ON public.signatures
    FOR EACH ROW EXECUTE FUNCTION public.signatures_chain_link();

-- ── 2. No-dues: a HoD reads only their own division's applicants ────────────
-- Definer so the staff join is not cut by the HoD's own staff read policy. Answers only "am I this
-- user's division head", keyed on auth.uid().
CREATE OR REPLACE FUNCTION public.caller_is_hod_of_user(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (SELECT 1 FROM public.staff ap
                     JOIN public.divisions d ON d."divCode" = ap."Division"
                     JOIN public.staff h ON h."ID" = d."divHoDID"
                    WHERE ap.user_id = p_user_id AND h.user_id = auth.uid());
$$;
REVOKE ALL ON FUNCTION public.caller_is_hod_of_user(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.caller_is_hod_of_user(uuid) TO authenticated;

DROP POLICY IF EXISTS no_dues_read ON public.no_dues_clearances;
CREATE POLICY no_dues_read ON public.no_dues_clearances
    FOR SELECT TO authenticated
    USING (
        applicant_user_id = (SELECT auth.uid())
        OR public.has_any_role(ARRAY['Director', 'MasterAdmin', 'SystemAdmin', 'Admin', 'HRAdmin', 'FinanceAdmin'])
        OR public.caller_is_hod_of_user(applicant_user_id)
        OR (status = 'IN_PROGRESS' AND EXISTS (SELECT 1 FROM public.module_desks md
                    WHERE md.user_id = (SELECT auth.uid()) AND md.desk IN ('library', 'stores', 'accounts', 'it', 'hostel')))
    );

-- ── 3. Safety photos: whoever may read the incident may read its photo ──────
-- The photo is an owner-tier document, so the safety desk and the HoD saw the incident but not the photo.
-- The incident's own read policy (safety_incidents_read) decides; these policies only follow it.
DROP POLICY IF EXISTS documents_safety_photo_read ON public.documents;
CREATE POLICY documents_safety_photo_read ON public.documents
    FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM public.safety_incidents si WHERE si.photo_document_id = documents.id));

DROP POLICY IF EXISTS safety_photo_storage_select ON storage.objects;
CREATE POLICY safety_photo_storage_select ON storage.objects
    FOR SELECT TO authenticated
    USING (bucket_id = 'documents' AND EXISTS (
        SELECT 1 FROM public.documents d JOIN public.safety_incidents si ON si.photo_document_id = d.id
         WHERE d.storage_bucket = 'documents' AND d.storage_path = objects.name));

-- ── 4. decision_ask: only ask the requester of an item you decide ────────────
-- Before, any signed-in user could send a "Clarification requested" notice to any user.
CREATE OR REPLACE FUNCTION public.decision_ask(
    p_subject_type text,
    p_subject_id text,
    p_asked_to uuid,
    p_question text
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
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    IF length(btrim(COALESCE(p_question, ''))) = 0 THEN
        RAISE EXCEPTION 'Question text is required';
    END IF;
    -- my_decisions() is caller-scoped: the rows this caller may decide, with each item's requester.
    IF NOT COALESCE(EXISTS (
        SELECT 1 FROM public.my_decisions() d
         WHERE d.subject_type = p_subject_type AND d.subject_id = p_subject_id AND d.requester_user_id = p_asked_to
    ), false) THEN
        RAISE EXCEPTION 'You can only ask the requester of an item waiting on your decision';
    END IF;

    INSERT INTO public.decision_questions (subject_type, subject_id, asked_by, asked_to, question)
    VALUES (p_subject_type, p_subject_id, v_caller, p_asked_to, btrim(p_question))
    RETURNING id INTO v_id;

    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, dedupe_key)
    VALUES (p_asked_to, 'DECISION_QUESTION', 'warning', 'Clarification requested', btrim(p_question), '/',
            'decision_question:' || v_id::text)
    ON CONFLICT (user_id, dedupe_key) DO NOTHING;

    RETURN v_id;
END;
$$;
