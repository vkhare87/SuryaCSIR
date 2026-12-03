-- 20261203000002_helpdesk_one_door_payload
-- Phase 1 Part C (docs/roadmap/sources/MISSING-FEATURES-PHASE-1-PLAN.md, CD3).
--
-- tickets.request_key / is_confidential / against_user_id exist since
-- 20261121000011, but helpdesk_create_ticket never wrote them. It now does.
--
-- A confidential ticket about a person is hidden from that person, even when
-- they are an admin, the Director or the routed assignee. ticket_events and
-- ticket_responses read through tickets, so they are hidden too.
--
-- Body copied from 20261121000008 apart from the new fields and checks.
-- Tests: scripts/db/helpdeskOneDoor.db.test.ts.

DROP FUNCTION IF EXISTS public.helpdesk_create_ticket(text, text, text, text, uuid);

CREATE FUNCTION public.helpdesk_create_ticket(
    p_subject text,
    p_category text,
    p_urgency text,
    p_description text,
    p_submitted_by uuid,
    p_request_key text DEFAULT NULL,
    p_is_confidential boolean DEFAULT false,
    p_against_user_id uuid DEFAULT NULL
)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $$
DECLARE
    v_ticket_id uuid; v_token text; v_seq integer; v_assigned_to uuid;
    v_confidential boolean := COALESCE(p_is_confidential, false);
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
    IF p_submitted_by IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'submitter must be the authenticated user';
    END IF;
    IF p_against_user_id IS NOT NULL AND NOT v_confidential THEN
        RAISE EXCEPTION 'against_user_id needs a confidential ticket';
    END IF;
    IF p_against_user_id = auth.uid() THEN
        RAISE EXCEPTION 'a ticket cannot be against its submitter';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext('ticket_token_' || TO_CHAR(CURRENT_DATE, 'YYMMDD')));
    SELECT COALESCE(MAX(SUBSTRING(token FROM 'AMPRI-\d{6}-(\d+)$')::integer), 0) + 1
    INTO v_seq FROM public.tickets
    WHERE token LIKE 'AMPRI-' || TO_CHAR(CURRENT_DATE, 'YYMMDD') || '-%';

    v_token := 'AMPRI-' || TO_CHAR(CURRENT_DATE, 'YYMMDD') || '-' || LPAD(v_seq::text, GREATEST(3, length(v_seq::text)), '0');
    v_assigned_to := public.route_ticket(p_category, p_submitted_by);
    -- Never route a complaint to the person it is about.
    IF v_assigned_to = p_against_user_id THEN v_assigned_to := NULL; END IF;

    INSERT INTO public.tickets (token, subject, category, urgency, description,
                                submitted_by, assigned_to, status,
                                request_key, is_confidential, against_user_id)
    VALUES (v_token, p_subject, p_category, p_urgency, p_description,
            p_submitted_by, v_assigned_to, 'Open',
            p_request_key, v_confidential, p_against_user_id)
    RETURNING id INTO v_ticket_id;

    INSERT INTO public.ticket_events (ticket_id, event_type, actor_id, details)
    VALUES (v_ticket_id, 'Created', p_submitted_by,
            jsonb_build_object('token', v_token, 'category', p_category,
                               'assigned_to', v_assigned_to));

    IF v_assigned_to IS NOT NULL THEN
        INSERT INTO public.ticket_events (ticket_id, event_type, actor_id, details)
        VALUES (v_ticket_id, 'Assigned', NULL,
                jsonb_build_object('assigned_to', v_assigned_to, 'by', 'system'));
    END IF;

    RETURN v_ticket_id;
END;
$$;

REVOKE ALL ON FUNCTION public.helpdesk_create_ticket(text, text, text, text, uuid, text, boolean, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.helpdesk_create_ticket(text, text, text, text, uuid, text, boolean, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.helpdesk_create_ticket(text, text, text, text, uuid, text, boolean, uuid) TO service_role;

DROP POLICY IF EXISTS "tickets_select" ON public.tickets;
CREATE POLICY "tickets_select" ON public.tickets FOR SELECT TO authenticated USING (
    ((submitted_by = (SELECT auth.uid()))
     OR (assigned_to = (SELECT auth.uid()))
     OR public.caller_is_admin()
     OR public.caller_has_role('Director'))
    AND NOT (is_confidential AND against_user_id IS NOT DISTINCT FROM (SELECT auth.uid()))
);
