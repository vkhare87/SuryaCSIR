-- Phase 3 D1: constitute, reconstitute, change and dissolve a committee — Director / admin only.
-- Members are a jsonb array of {staff_id | external_member_id, seat}. Each step writes committee_events.

-- Internal helper (EXECUTE revoked): adds seats to a term and mirrors staff seats into the
-- legacy committee_members list the app still reads.
CREATE OR REPLACE FUNCTION public.committee_add_seats(p_committee_id uuid, p_term_id uuid, p_members jsonb, p_from_on date)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    m jsonb;
BEGIN
    FOR m IN SELECT * FROM jsonb_array_elements(COALESCE(p_members, '[]'::jsonb)) LOOP
        INSERT INTO public.committee_memberships (committee_id, term_id, staff_id, external_member_id, seat, from_on)
        VALUES (p_committee_id, p_term_id, nullif(m->>'staff_id', ''), nullif(m->>'external_member_id', '')::uuid,
                m->>'seat', p_from_on);
    END LOOP;

    DELETE FROM public.committee_members WHERE committee_id = p_committee_id;
    INSERT INTO public.committee_members (committee_id, staff_id, role)
    SELECT DISTINCT ON (cm.staff_id) p_committee_id, cm.staff_id,
           CASE cm.seat WHEN 'INVITEE' THEN 'Invitee' WHEN 'EXTERNAL_EXPERT' THEN 'ExternalExpert' ELSE 'Member' END
      FROM public.committee_memberships cm
     WHERE cm.term_id = p_term_id AND cm.staff_id IS NOT NULL AND cm.to_on IS NULL
       AND cm.seat NOT IN ('CHAIRPERSON', 'MEMBER_SECRETARY');
END;
$$;

-- Internal helper (EXECUTE revoked): exactly one chair and one member secretary.
CREATE OR REPLACE FUNCTION public.committee_check_leads(p_members jsonb)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF (SELECT count(*) FROM jsonb_array_elements(COALESCE(p_members, '[]'::jsonb)) e WHERE e->>'seat' = 'CHAIRPERSON') <> 1
       OR (SELECT count(*) FROM jsonb_array_elements(COALESCE(p_members, '[]'::jsonb)) e WHERE e->>'seat' = 'MEMBER_SECRETARY') <> 1 THEN
        RAISE EXCEPTION 'A committee needs exactly one chairperson and one member secretary';
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.committee_constitute(
    p_name text,
    p_type text,
    p_confidentiality text,
    p_sign_policy text,
    p_from_on date,
    p_to_on date,
    p_order_ref text,
    p_terms_of_reference text,
    p_quorum_min integer,
    p_quorum_needs_chair boolean,
    p_cadence_months integer,
    p_members jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_id uuid;
    v_term uuid;
BEGIN
    IF NOT COALESCE(public.caller_is_committee_authority(), false) THEN
        RAISE EXCEPTION 'Only the Director or an administrator can constitute a committee';
    END IF;
    IF p_from_on IS NULL OR p_from_on > public.ist_today() THEN
        RAISE EXCEPTION 'A term cannot start in the future';
    END IF;
    PERFORM public.committee_check_leads(p_members);

    INSERT INTO public.committees (name, committee_type, mandate, chairperson_id, secretary_id, status, formed_date,
                                   confidentiality, sign_policy)
    VALUES (btrim(p_name), p_type, COALESCE(p_terms_of_reference, ''), '', '', 'Active', p_from_on,
            COALESCE(p_confidentiality, 'institute'), COALESCE(p_sign_policy, 'CHAIR_SECRETARY'))
    RETURNING id INTO v_id;

    INSERT INTO public.committee_terms (committee_id, term_no, from_on, to_on, order_ref, terms_of_reference,
                                        quorum_min, quorum_needs_chair, cadence_months, status)
    VALUES (v_id, 1, p_from_on, p_to_on, COALESCE(p_order_ref, ''), COALESCE(p_terms_of_reference, ''),
            COALESCE(p_quorum_min, 1), COALESCE(p_quorum_needs_chair, false), p_cadence_months, 'ACTIVE')
    RETURNING id INTO v_term;

    PERFORM public.committee_add_seats(v_id, v_term, p_members, p_from_on);

    INSERT INTO public.committee_events (committee_id, term_id, actor_id, event_type, summary, details)
    VALUES (v_id, v_term, auth.uid(), 'CONSTITUTED', COALESCE(p_order_ref, ''), jsonb_build_object('members', p_members));
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.committee_reconstitute(
    p_committee_id uuid,
    p_from_on date,
    p_to_on date,
    p_order_ref text,
    p_terms_of_reference text,
    p_quorum_min integer,
    p_quorum_needs_chair boolean,
    p_cadence_months integer,
    p_members jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_old public.committee_terms%ROWTYPE;
    v_term uuid;
BEGIN
    IF NOT COALESCE(public.caller_is_committee_authority(), false) THEN
        RAISE EXCEPTION 'Only the Director or an administrator can reconstitute a committee';
    END IF;
    IF p_from_on IS NULL OR p_from_on > public.ist_today() THEN
        RAISE EXCEPTION 'A term cannot start in the future';
    END IF;
    PERFORM public.committee_check_leads(p_members);

    SELECT * INTO v_old FROM public.committee_terms
     WHERE committee_id = p_committee_id AND status = 'ACTIVE' ORDER BY term_no DESC LIMIT 1 FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Committee has no active term';
    END IF;
    IF p_from_on <= v_old.from_on THEN
        RAISE EXCEPTION 'The new term must start after the current term began';
    END IF;

    UPDATE public.committee_terms SET status = 'SUPERSEDED', to_on = p_from_on - 1 WHERE id = v_old.id;
    UPDATE public.committee_memberships
       SET to_on = GREATEST(from_on, p_from_on - 1), ended_reason = 'Reconstituted'
     WHERE term_id = v_old.id AND to_on IS NULL;

    INSERT INTO public.committee_terms (committee_id, term_no, from_on, to_on, order_ref, terms_of_reference,
                                        quorum_min, quorum_needs_chair, cadence_months, status)
    VALUES (p_committee_id, v_old.term_no + 1, p_from_on, p_to_on, COALESCE(p_order_ref, ''),
            COALESCE(p_terms_of_reference, v_old.terms_of_reference), COALESCE(p_quorum_min, v_old.quorum_min),
            COALESCE(p_quorum_needs_chair, v_old.quorum_needs_chair), COALESCE(p_cadence_months, v_old.cadence_months), 'ACTIVE')
    RETURNING id INTO v_term;

    PERFORM public.committee_add_seats(p_committee_id, v_term, p_members, p_from_on);

    INSERT INTO public.committee_events (committee_id, term_id, actor_id, event_type, summary, details)
    VALUES (p_committee_id, v_term, auth.uid(), 'RECONSTITUTED', COALESCE(p_order_ref, ''),
            jsonb_build_object('term_no', v_old.term_no + 1, 'members', p_members));
    RETURN v_term;
END;
$$;

CREATE OR REPLACE FUNCTION public.committee_member_change(
    p_committee_id uuid,
    p_add jsonb,
    p_end_membership_ids uuid[],
    p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_term uuid;
BEGIN
    IF NOT COALESCE(public.caller_is_committee_authority(), false) THEN
        RAISE EXCEPTION 'Only the Director or an administrator can change members';
    END IF;
    IF length(btrim(COALESCE(p_reason, ''))) = 0 THEN
        RAISE EXCEPTION 'Give the reason for the change';
    END IF;
    SELECT id INTO v_term FROM public.committee_terms
     WHERE committee_id = p_committee_id AND status = 'ACTIVE' ORDER BY term_no DESC LIMIT 1 FOR UPDATE;
    IF v_term IS NULL THEN
        RAISE EXCEPTION 'Committee has no active term';
    END IF;

    -- to_on is inclusive, so a seat ends yesterday; a seat that began today is removed outright.
    DELETE FROM public.committee_memberships
     WHERE term_id = v_term AND to_on IS NULL AND from_on >= public.ist_today()
       AND id = ANY (COALESCE(p_end_membership_ids, ARRAY[]::uuid[]));
    UPDATE public.committee_memberships
       SET to_on = public.ist_today() - 1, ended_reason = btrim(p_reason)
     WHERE term_id = v_term AND to_on IS NULL
       AND id = ANY (COALESCE(p_end_membership_ids, ARRAY[]::uuid[]));

    PERFORM public.committee_add_seats(p_committee_id, v_term, p_add, public.ist_today());

    IF (SELECT count(*) FROM public.committee_memberships WHERE term_id = v_term AND to_on IS NULL AND seat = 'CHAIRPERSON') <> 1
       OR (SELECT count(*) FROM public.committee_memberships WHERE term_id = v_term AND to_on IS NULL AND seat = 'MEMBER_SECRETARY') <> 1 THEN
        RAISE EXCEPTION 'A committee needs exactly one chairperson and one member secretary';
    END IF;

    INSERT INTO public.committee_events (committee_id, term_id, actor_id, event_type, summary, details)
    VALUES (p_committee_id, v_term, auth.uid(), 'MEMBERS_CHANGED', btrim(p_reason),
            jsonb_build_object('added', p_add, 'ended', to_jsonb(p_end_membership_ids)));
END;
$$;

CREATE OR REPLACE FUNCTION public.committee_dissolve(p_committee_id uuid, p_order_ref text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT COALESCE(public.caller_is_committee_authority(), false) THEN
        RAISE EXCEPTION 'Only the Director or an administrator can dissolve a committee';
    END IF;
    UPDATE public.committees
       SET status = 'Inactive', dissolved_on = public.ist_today(), dissolution_ref = COALESCE(p_order_ref, '')
     WHERE id = p_committee_id AND status = 'Active';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Committee not found or already dissolved';
    END IF;
    UPDATE public.committee_terms
       SET status = 'EXPIRED', to_on = GREATEST(from_on, public.ist_today())
     WHERE committee_id = p_committee_id AND status = 'ACTIVE';
    UPDATE public.committee_memberships
       SET to_on = GREATEST(from_on, public.ist_today()), ended_reason = 'Dissolved'
     WHERE committee_id = p_committee_id AND to_on IS NULL;
    INSERT INTO public.committee_events (committee_id, actor_id, event_type, summary)
    VALUES (p_committee_id, auth.uid(), 'DISSOLVED', COALESCE(p_order_ref, ''));
END;
$$;

CREATE OR REPLACE FUNCTION public.external_member_upsert(
    p_id uuid,
    p_name text,
    p_organisation text,
    p_designation text,
    p_email text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_id uuid;
BEGIN
    IF NOT COALESCE(public.caller_is_committee_authority(), false) THEN
        RAISE EXCEPTION 'Only the Director or an administrator can manage external members';
    END IF;
    IF p_id IS NULL THEN
        INSERT INTO public.external_members (name, organisation, designation, email)
        VALUES (btrim(p_name), COALESCE(btrim(p_organisation), ''), COALESCE(btrim(p_designation), ''), nullif(btrim(p_email), ''))
        RETURNING id INTO v_id;
    ELSE
        UPDATE public.external_members
           SET name = btrim(p_name), organisation = COALESCE(btrim(p_organisation), ''),
               designation = COALESCE(btrim(p_designation), ''), email = nullif(btrim(p_email), '')
         WHERE id = p_id
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN
            RAISE EXCEPTION 'External member not found';
        END IF;
    END IF;
    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION
    public.committee_add_seats(uuid, uuid, jsonb, date),
    public.committee_check_leads(jsonb)
FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION
    public.committee_constitute(text, text, text, text, date, date, text, text, integer, boolean, integer, jsonb),
    public.committee_reconstitute(uuid, date, date, text, text, integer, boolean, integer, jsonb),
    public.committee_member_change(uuid, jsonb, uuid[], text),
    public.committee_dissolve(uuid, text),
    public.external_member_upsert(uuid, text, text, text, text)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
    public.committee_constitute(text, text, text, text, date, date, text, text, integer, boolean, integer, jsonb),
    public.committee_reconstitute(uuid, date, date, text, text, integer, boolean, integer, jsonb),
    public.committee_member_change(uuid, jsonb, uuid[], text),
    public.committee_dissolve(uuid, text),
    public.external_member_upsert(uuid, text, text, text, text)
TO authenticated, service_role;
