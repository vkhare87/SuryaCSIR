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

-- Is the caller the person this confidential ticket is about? Definer so it
-- can see a ticket that tickets_select hides from that very caller.
CREATE FUNCTION public.ticket_caller_is_subject(p_ticket_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path = ''
AS $$
    SELECT COALESCE((
        SELECT t.is_confidential AND t.against_user_id = auth.uid()
          FROM public.tickets t WHERE t.id = p_ticket_id
    ), false);
$$;
REVOKE ALL ON FUNCTION public.ticket_caller_is_subject(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ticket_caller_is_subject(uuid) TO authenticated, service_role;

-- helpdesk_update_status / _assign_ticket / _add_response are definer and
-- skip RLS. These triggers stop all three (and any later path) for the
-- person the ticket is about, with the same message as a missing ticket.
CREATE FUNCTION public.tickets_block_subject()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path = ''
AS $$
DECLARE
    v_ticket uuid;
BEGIN
    IF TG_TABLE_NAME = 'tickets' THEN
        v_ticket := OLD.id;
    ELSE
        v_ticket := NEW.ticket_id;
    END IF;
    IF public.ticket_caller_is_subject(v_ticket) THEN
        RAISE EXCEPTION 'Ticket not found';
    END IF;
    -- Reassignment must not hand the ticket to the person it is about.
    -- (Nested: NEW has these fields only on tickets.)
    IF TG_TABLE_NAME = 'tickets' THEN
        IF NEW.is_confidential AND NEW.assigned_to = NEW.against_user_id THEN
            RAISE EXCEPTION 'A confidential ticket cannot be assigned to the person it is about';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tickets_block_subject() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER tickets_block_subject_update BEFORE UPDATE ON public.tickets
    FOR EACH ROW EXECUTE FUNCTION public.tickets_block_subject();
CREATE TRIGGER ticket_responses_block_subject BEFORE INSERT ON public.ticket_responses
    FOR EACH ROW EXECUTE FUNCTION public.tickets_block_subject();

-- audit_log copies whole ticket rows; hide them from the subject too.
-- A ticket row carries its own subject (top level on insert/delete, under
-- new on update), so this holds even if the ticket is later deleted. A
-- response row carries only ticket_id, so it is looked up.
DROP POLICY IF EXISTS "audit_log_select" ON public.audit_log;
CREATE POLICY "audit_log_select" ON public.audit_log FOR SELECT TO authenticated USING (
    (public.caller_is_admin() OR public.caller_has_role('Director'))
    AND NOT CASE entity_type
        WHEN 'ticket' THEN COALESCE(
            COALESCE(changes ->> 'is_confidential', changes -> 'new' ->> 'is_confidential') = 'true'
            AND COALESCE(changes ->> 'against_user_id', changes -> 'new' ->> 'against_user_id') = (SELECT auth.uid())::text,
            false)
        WHEN 'ticket_response' THEN public.ticket_caller_is_subject(COALESCE(
            changes ->> 'ticket_id', changes -> 'new' ->> 'ticket_id', changes -> 'old' ->> 'ticket_id')::uuid)
        ELSE false
    END
);
