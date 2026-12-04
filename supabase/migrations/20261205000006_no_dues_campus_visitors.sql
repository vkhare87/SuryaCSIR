-- Phase 4 C2 (CD12) six-desk no-dues, C3 (CD15) campus request decisions, C4 (CD17) visitors.

-- ── C2: no-dues ─────────────────────────────────────────────────────────────
ALTER TABLE public.no_dues_clearances
    ADD COLUMN IF NOT EXISTS hostel_ok boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS division_ok boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'EXIT' CHECK (purpose IN ('EXIT')),
    ADD COLUMN IF NOT EXISTS cleared_at timestamptz,
    ADD COLUMN IF NOT EXISTS certificate_code text;

-- Desk officers see the clearances they must sign.
DROP POLICY IF EXISTS no_dues_read ON public.no_dues_clearances;
CREATE POLICY no_dues_read ON public.no_dues_clearances
    FOR SELECT TO authenticated
    USING (
        applicant_user_id = (SELECT auth.uid())
        OR public.has_any_role(ARRAY['Director', 'MasterAdmin', 'SystemAdmin', 'Admin', 'HRAdmin', 'FinanceAdmin', 'HOD', 'DivisionHead'])
        OR (status = 'IN_PROGRESS' AND EXISTS (SELECT 1 FROM public.module_desks md
                    WHERE md.user_id = (SELECT auth.uid()) AND md.desk IN ('library', 'stores', 'accounts', 'it', 'hostel')))
    );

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
    IF v_caller IS NULL OR NOT COALESCE(public.caller_is_verified(), false) THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext('no_dues:' || v_caller::text));
    IF EXISTS (SELECT 1 FROM public.no_dues_clearances WHERE applicant_user_id = v_caller AND status = 'IN_PROGRESS') THEN
        RAISE EXCEPTION 'You already have a no-dues clearance in progress';
    END IF;
    INSERT INTO public.no_dues_clearances (applicant_user_id) VALUES (v_caller) RETURNING id INTO v_id;
    RETURN v_id;
END;
$$;

-- Each desk signs only through its own officer; the division desk through the applicant's HoD.
-- Every sign-off is a hash-chained signatures row; the last one's code is the certificate code.
CREATE OR REPLACE FUNCTION public.no_dues_signoff(p_clearance_id uuid, p_desk text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_desk text := upper(btrim(COALESCE(p_desk, '')));
    v_row public.no_dues_clearances%ROWTYPE;
    v_already boolean;
    v_prev text;
    v_sig uuid := gen_random_uuid();
    v_code text;
    v_name text;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    IF v_desk NOT IN ('LIBRARY', 'STORES', 'ACCOUNTS', 'IT', 'HOSTEL', 'DIVISION') THEN
        RAISE EXCEPTION 'Unknown desk';
    END IF;
    SELECT * INTO v_row FROM public.no_dues_clearances WHERE id = p_clearance_id FOR UPDATE;
    IF NOT FOUND OR v_row.status <> 'IN_PROGRESS' THEN
        RAISE EXCEPTION 'Open clearance not found';
    END IF;
    IF v_desk = 'DIVISION' THEN
        IF NOT COALESCE(EXISTS (
            SELECT 1 FROM public.staff ap
              JOIN public.divisions d ON d."divCode" = ap."Division"
              JOIN public.staff h ON h."ID" = d."divHoDID"
             WHERE ap.user_id = v_row.applicant_user_id AND h.user_id = v_caller), false) THEN
            RAISE EXCEPTION 'Only the applicant''s division head can sign the division desk';
        END IF;
    -- No admin bypass: each desk is signed by its own officer, so one person cannot clear everything.
    ELSIF NOT EXISTS (SELECT 1 FROM public.module_desks md WHERE md.desk = lower(v_desk) AND md.user_id = v_caller) THEN
        RAISE EXCEPTION 'Only the % desk officer can sign this desk', lower(v_desk);
    END IF;
    IF v_row.applicant_user_id = v_caller THEN
        RAISE EXCEPTION 'You cannot clear your own no-dues';
    END IF;

    v_already := CASE v_desk WHEN 'LIBRARY' THEN v_row.library_ok WHEN 'STORES' THEN v_row.stores_ok
                             WHEN 'ACCOUNTS' THEN v_row.accounts_ok WHEN 'IT' THEN v_row.it_ok
                             WHEN 'HOSTEL' THEN v_row.hostel_ok ELSE v_row.division_ok END;
    IF v_already THEN
        RAISE EXCEPTION 'This desk has already signed';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext('signatures_chain'));
    SELECT chain_hash INTO v_prev FROM public.signatures ORDER BY signed_at DESC, id DESC LIMIT 1;
    v_prev := COALESCE(v_prev, 'GENESIS');
    v_code := 'SURYA-' || upper(substr(replace(v_sig::text, '-', ''), 1, 10));
    SELECT COALESCE(s."Name", u.email, 'Officer') INTO v_name
      FROM auth.users u LEFT JOIN public.staff s ON s.user_id = u.id WHERE u.id = v_caller LIMIT 1;
    INSERT INTO public.signatures (id, subject_type, subject_id, signer_user_id, signer_name, level, payload_hash,
                                   prev_hash, chain_hash, verification_code, seat)
    VALUES (v_sig, 'no_dues', p_clearance_id::text, v_caller, v_name, 'ATTEST', md5(p_clearance_id::text || v_desk),
            v_prev,
            encode(sha256((v_prev || '|no_dues|' || p_clearance_id::text || '|' || md5(p_clearance_id::text || v_desk) || '|' || v_caller::text)::bytea), 'hex'),
            v_code, v_desk);

    UPDATE public.no_dues_clearances
       SET library_ok = library_ok OR v_desk = 'LIBRARY',
           stores_ok = stores_ok OR v_desk = 'STORES',
           accounts_ok = accounts_ok OR v_desk = 'ACCOUNTS',
           it_ok = it_ok OR v_desk = 'IT',
           hostel_ok = hostel_ok OR v_desk = 'HOSTEL',
           division_ok = division_ok OR v_desk = 'DIVISION'
     WHERE id = p_clearance_id
    RETURNING * INTO v_row;

    IF v_row.library_ok AND v_row.stores_ok AND v_row.accounts_ok AND v_row.it_ok AND v_row.hostel_ok AND v_row.division_ok THEN
        UPDATE public.no_dues_clearances
           SET status = 'CLEARED', cleared_at = now(), certificate_code = v_code
         WHERE id = p_clearance_id;
        INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
        VALUES (v_row.applicant_user_id, 'no-dues-cleared', 'info', 'No-dues cleared',
                'All six desks have signed. Download your certificate.', '/desk?tab=services', 'rule', 'no-dues:' || p_clearance_id)
        ON CONFLICT (user_id, dedupe_key) DO NOTHING;
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.no_dues_signoff(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.no_dues_signoff(uuid, text) TO authenticated, service_role;

-- ── C3: campus requests ─────────────────────────────────────────────────────
ALTER TABLE public.campus_requests
    ADD COLUMN IF NOT EXISTS decided_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS decided_at timestamptz,
    ADD COLUMN IF NOT EXISTS decision_note text NOT NULL DEFAULT '';

DROP POLICY IF EXISTS campus_requests_read ON public.campus_requests;
CREATE POLICY campus_requests_read ON public.campus_requests
    FOR SELECT TO authenticated
    USING (
        requested_by = (SELECT auth.uid())
        OR public.has_any_role(ARRAY['Director', 'MasterAdmin', 'SystemAdmin', 'Admin', 'HOD', 'DivisionHead'])
        OR EXISTS (SELECT 1 FROM public.module_desks md WHERE md.desk = 'campus' AND md.user_id = (SELECT auth.uid()))
    );

CREATE OR REPLACE FUNCTION public.campus_request_create(p_kind text, p_needed_on date, p_details text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_id uuid;
BEGIN
    IF v_caller IS NULL OR NOT COALESCE(public.caller_is_verified(), false) THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;
    IF p_needed_on < public.ist_today() THEN
        RAISE EXCEPTION 'The date is in the past';
    END IF;
    INSERT INTO public.campus_requests (kind, requested_by, needed_on, details)
    VALUES (p_kind, v_caller, p_needed_on, btrim(p_details))
    RETURNING id INTO v_id;
    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT md.user_id, 'campus-request', 'info', 'Campus request: ' || initcap(replace(p_kind, '_', ' ')),
           to_char(p_needed_on, 'DD Mon YYYY') || ' · ' || left(btrim(p_details), 120), '/desk', 'rule', 'campus:' || v_id
      FROM public.module_desks md WHERE md.desk = 'campus' AND md.user_id <> v_caller
    ON CONFLICT (user_id, dedupe_key) DO NOTHING;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.campus_request_decide(p_id uuid, p_status text, p_note text DEFAULT '')
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_row public.campus_requests%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    IF NOT COALESCE(public.caller_is_desk_officer('campus'), false) THEN
        RAISE EXCEPTION 'Only the campus desk can decide requests';
    END IF;
    IF p_status NOT IN ('APPROVED', 'REJECTED') THEN
        RAISE EXCEPTION 'Status must be APPROVED or REJECTED';
    END IF;
    SELECT * INTO v_row FROM public.campus_requests WHERE id = p_id FOR UPDATE;
    IF NOT FOUND OR v_row.status <> 'PENDING' THEN
        RAISE EXCEPTION 'Pending request not found';
    END IF;
    IF v_row.requested_by = auth.uid() THEN
        RAISE EXCEPTION 'You cannot decide your own request';
    END IF;
    UPDATE public.campus_requests
       SET status = p_status, decided_by = auth.uid(), decided_at = now(), decision_note = COALESCE(btrim(p_note), '')
     WHERE id = p_id;
    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    VALUES (v_row.requested_by, 'campus-request', 'info',
            'Campus request ' || lower(p_status) || ': ' || initcap(replace(v_row.kind, '_', ' ')),
            COALESCE(btrim(p_note), ''), '/desk', 'rule', 'campus-decided:' || p_id)
    ON CONFLICT (user_id, dedupe_key) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public.campus_request_create(text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.campus_request_create(text, date, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.campus_request_decide(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.campus_request_decide(uuid, text, text) TO authenticated, service_role;

-- ── C4: visitors ────────────────────────────────────────────────────────────
-- No phone or ID number is stored: the gate checks ID on paper.
CREATE TABLE IF NOT EXISTS public.visitors (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    host_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name text NOT NULL CHECK (length(btrim(name)) > 0),
    organisation text NOT NULL DEFAULT '',
    purpose text NOT NULL DEFAULT '',
    expected_on date NOT NULL,
    status text NOT NULL DEFAULT 'EXPECTED' CHECK (status IN ('EXPECTED', 'IN', 'OUT', 'CANCELLED')),
    checked_in_at timestamptz,
    checked_out_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS visitors_day_idx ON public.visitors (expected_on, status);
ALTER TABLE public.visitors ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.visitors FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.visitors TO authenticated;
GRANT ALL ON TABLE public.visitors TO service_role;
DROP POLICY IF EXISTS visitors_read ON public.visitors;
CREATE POLICY visitors_read ON public.visitors
    FOR SELECT TO authenticated
    USING (
        host_user_id = (SELECT auth.uid())
        OR public.caller_is_admin()
        OR EXISTS (SELECT 1 FROM public.module_desks md WHERE md.desk = 'gate' AND md.user_id = (SELECT auth.uid()))
    );

CREATE OR REPLACE FUNCTION public.visitor_register(p_name text, p_org text, p_purpose text, p_expected_on date)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_id uuid;
BEGIN
    IF auth.uid() IS NULL OR NOT COALESCE(public.caller_is_verified(), false) THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;
    IF p_expected_on < public.ist_today() THEN
        RAISE EXCEPTION 'The date is in the past';
    END IF;
    INSERT INTO public.visitors (host_user_id, name, organisation, purpose, expected_on)
    VALUES (auth.uid(), btrim(p_name), COALESCE(btrim(p_org), ''), COALESCE(btrim(p_purpose), ''), p_expected_on)
    RETURNING id INTO v_id;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.visitor_move(p_id uuid, p_to text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_row public.visitors%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    SELECT * INTO v_row FROM public.visitors WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Visitor not found';
    END IF;
    IF p_to = 'CANCELLED' THEN
        IF v_row.host_user_id <> auth.uid() THEN
            RAISE EXCEPTION 'Only the host can cancel a visit';
        END IF;
        IF v_row.status <> 'EXPECTED' THEN
            RAISE EXCEPTION 'The visitor has already arrived';
        END IF;
        UPDATE public.visitors SET status = 'CANCELLED' WHERE id = p_id;
        RETURN;
    END IF;
    IF NOT COALESCE(public.caller_is_desk_officer('gate'), false) THEN
        RAISE EXCEPTION 'Only the gate desk can check visitors in or out';
    END IF;
    IF p_to = 'IN' AND v_row.status = 'EXPECTED' THEN
        UPDATE public.visitors SET status = 'IN', checked_in_at = now() WHERE id = p_id;
        INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
        VALUES (v_row.host_user_id, 'visitor-arrived', 'info', 'Your visitor has arrived: ' || v_row.name,
                COALESCE(NULLIF(v_row.organisation, ''), ''), '/desk', 'rule', 'visitor:' || p_id)
        ON CONFLICT (user_id, dedupe_key) DO NOTHING;
    ELSIF p_to = 'OUT' AND v_row.status = 'IN' THEN
        UPDATE public.visitors SET status = 'OUT', checked_out_at = now() WHERE id = p_id;
    ELSE
        RAISE EXCEPTION 'Cannot move a visitor from % to %', v_row.status, p_to;
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.visitor_register(text, text, text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.visitor_register(text, text, text, date) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.visitor_move(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.visitor_move(uuid, text) TO authenticated, service_role;

-- Shelf entries so the services are found from the forms shelf.
INSERT INTO public.forms_shelf (key, title, category, description, link) VALUES
    ('CAMPUS_REQ', 'Vehicle / Guest House / Campus Service', 'Administration', 'Ask the campus desk for a vehicle, a guest room or a utility job', '/desk'),
    ('VISITOR', 'Expect a Visitor', 'Administration', 'Tell the gate who is coming and when', '/desk'),
    ('NO_DUES', 'No-Dues Clearance', 'HR & Leave', 'Start your clearance before you leave; six desks sign off', '/desk')
ON CONFLICT (key) DO NOTHING;
