-- Phase 4 A2 (CD2): every request the caller made, in one list, with Remind and Withdraw.
-- Also widens module_desks so desk officers (library, gate, safety, ...) are plain rows there.

ALTER TABLE public.module_desks DROP CONSTRAINT IF EXISTS module_desks_desk_check;
ALTER TABLE public.module_desks ADD CONSTRAINT module_desks_desk_check CHECK (desk IN (
    'rooms', 'hospitality', 'safety', 'library', 'stores', 'accounts', 'it', 'hostel', 'gate', 'campus'));

-- Internal helper: is the caller an officer of this desk (or an admin)? EXECUTE revoked from clients.
CREATE OR REPLACE FUNCTION public.caller_is_desk_officer(p_desk text)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    SELECT COALESCE(public.caller_is_admin(), false)
        OR EXISTS (SELECT 1 FROM public.module_desks md WHERE md.desk = p_desk AND md.user_id = auth.uid());
$$;
REVOKE ALL ON FUNCTION public.caller_is_desk_officer(text) FROM PUBLIC, anon, authenticated;

ALTER TABLE public.campus_requests DROP CONSTRAINT IF EXISTS campus_requests_status_check;
ALTER TABLE public.campus_requests ADD CONSTRAINT campus_requests_status_check
    CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'));

DROP FUNCTION IF EXISTS public.my_requests();

CREATE FUNCTION public.my_requests()
 RETURNS TABLE(
     kind text,
     title text,
     asked_at timestamptz,
     holder_label text,
     holder_since timestamptz,
     norm_days integer,
     state text,
     link text,
     subject_type text,
     subject_id uuid,
     can_withdraw boolean
 )
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $$
    WITH me AS (SELECT (SELECT auth.uid()) AS uid)
    SELECT coalesce(t.request_key, 'ticket'), t.subject, t.created_at,
           CASE WHEN t.assigned_to IS NOT NULL THEN 'Assigned officer' ELSE t.category || ' desk' END,
           t.updated_at,
           coalesce((SELECT rc.norm_days FROM public.request_catalog rc WHERE rc.key = t.request_key),
                    (SELECT rn.norm_days FROM public.request_norms rn WHERE rn.kind = 'ticket'), 3),
           t.status, '/helpdesk/' || t.id, 'ticket', t.id, false
      FROM me JOIN public.tickets t ON t.submitted_by = me.uid
     WHERE t.status <> 'Closed'
    UNION ALL
    SELECT 'proposal', p.title, p.created_at, p.status, p.updated_at,
           coalesce((SELECT rn.norm_days FROM public.request_norms rn WHERE rn.kind = 'proposal'), 14),
           p.status, '/proposals/' || p.id, 'proposal', p.id, false
      FROM me JOIN public.proposals p ON p.pi_user_id = me.uid
     WHERE p.status NOT IN ('DRAFT', 'SANCTIONED', 'REJECTED', 'WITHDRAWN')
    UNION ALL
    SELECT 'contribution', cr.title, cr.created_at, coalesce(cr.domain, 'Steward'), cr.updated_at,
           coalesce((SELECT rn.norm_days FROM public.request_norms rn WHERE rn.kind = 'contribution'), 5),
           cr.status, '/work?r=' || cr.id, 'contribution', cr.id, false
      FROM me JOIN public.contribution_requests cr ON cr.requested_by = me.uid
     WHERE cr.status NOT IN ('done', 'declined')
    UNION ALL
    SELECT 'leave', pl.leave_type || ' leave ' || pl.from_on || ' to ' || pl.to_on, pl.created_at,
           'Approver', pl.created_at, 3, pl.status, '/desk', 'project_leave', pl.id, pl.status = 'PENDING'
      FROM me JOIN public.project_leave_requests pl ON pl.user_id = me.uid
     WHERE pl.status = 'PENDING'
    UNION ALL
    SELECT 'letter', ol.subject, ol.created_at, 'Letters desk', ol.created_at, 5, ol.status, '/desk',
           'official_letter', ol.id, false
      FROM me JOIN public.official_letters ol ON ol.recipient_user_id = me.uid
     WHERE ol.status IN ('REQUESTED', 'DRAFTED')
    UNION ALL
    SELECT 'room', coalesce(nullif(rb.purpose, ''), 'Room booking'), rb.created_at, 'Rooms desk', rb.created_at,
           2, rb.status, '/rooms', 'room_booking', rb.id, rb.status = 'REQUESTED'
      FROM me JOIN public.room_bookings rb ON rb.booked_by = me.uid
     WHERE rb.status = 'REQUESTED'
    UNION ALL
    SELECT 'instrument', 'Instrument ' || ib.equipment_id, ib.created_at, 'Instrument in-charge', ib.created_at,
           2, ib.status, '/desk', 'instrument_booking', ib.id, ib.status = 'PENDING'
      FROM me JOIN public.instrument_bookings ib ON ib.requested_by = me.uid
     WHERE ib.status = 'PENDING'
    UNION ALL
    SELECT 'campus', initcap(replace(cq.kind, '_', ' ')) || ' on ' || cq.needed_on, cq.created_at, 'Campus desk',
           cq.created_at, 2, cq.status, '/desk', 'campus_request', cq.id, cq.status = 'PENDING'
      FROM me JOIN public.campus_requests cq ON cq.requested_by = me.uid
     WHERE cq.status = 'PENDING'
    UNION ALL
    SELECT 'no_dues', 'No-dues clearance', nd.created_at, 'Clearance desks', nd.created_at, 7, nd.status, '/depth',
           'no_dues', nd.id, false
      FROM me JOIN public.no_dues_clearances nd ON nd.applicant_user_id = me.uid
     WHERE nd.status = 'IN_PROGRESS'
    UNION ALL
    SELECT 'priority_pushed_back', wp.title, wp.created_at, 'You (pushed back)', wp.pushback_at, 2, 'PUSHED_BACK',
           wp.link, 'work_priority', wp.id, false
      FROM me JOIN public.work_priorities wp ON wp.asked_by = me.uid
     WHERE wp.status = 'OPEN' AND wp.pushback_at IS NOT NULL AND wp.pushback_answer IS NULL
    ORDER BY 3 DESC;
$$;

REVOKE ALL ON FUNCTION public.my_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_requests() TO authenticated, service_role;

-- Withdraw: only the person who asked, only while nobody has decided.
CREATE OR REPLACE FUNCTION public.request_withdraw(p_subject_type text, p_subject_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_owner uuid;
    v_status text;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    CASE p_subject_type
      WHEN 'project_leave' THEN
        SELECT user_id, status INTO v_owner, v_status FROM public.project_leave_requests WHERE id = p_subject_id FOR UPDATE;
      WHEN 'room_booking' THEN
        SELECT booked_by, CASE WHEN status = 'REQUESTED' THEN 'PENDING' ELSE status END INTO v_owner, v_status
          FROM public.room_bookings WHERE id = p_subject_id FOR UPDATE;
      WHEN 'instrument_booking' THEN
        SELECT requested_by, status INTO v_owner, v_status FROM public.instrument_bookings WHERE id = p_subject_id FOR UPDATE;
      WHEN 'campus_request' THEN
        SELECT requested_by, status INTO v_owner, v_status FROM public.campus_requests WHERE id = p_subject_id FOR UPDATE;
      ELSE
        RAISE EXCEPTION 'This request cannot be withdrawn here';
    END CASE;
    IF v_owner IS DISTINCT FROM v_caller THEN
        RAISE EXCEPTION 'Not your request';
    END IF;
    IF v_status <> 'PENDING' THEN
        RAISE EXCEPTION 'This request can no longer be withdrawn';
    END IF;
    CASE p_subject_type
      WHEN 'project_leave' THEN UPDATE public.project_leave_requests SET status = 'CANCELLED' WHERE id = p_subject_id;
      WHEN 'room_booking' THEN UPDATE public.room_bookings SET status = 'CANCELLED' WHERE id = p_subject_id;
      WHEN 'instrument_booking' THEN UPDATE public.instrument_bookings SET status = 'CANCELLED' WHERE id = p_subject_id;
      ELSE UPDATE public.campus_requests SET status = 'CANCELLED' WHERE id = p_subject_id;
    END CASE;
END;
$$;

-- Remind: one notice per request per day to whoever holds it. Returns false when no holder is known.
CREATE OR REPLACE FUNCTION public.request_remind(p_subject_type text, p_subject_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_owner uuid;
    v_title text;
    v_holders uuid[];
    v_sent int;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    CASE p_subject_type
      WHEN 'ticket' THEN
        SELECT submitted_by, subject, CASE WHEN assigned_to IS NULL THEN NULL ELSE ARRAY[assigned_to] END
          INTO v_owner, v_title, v_holders FROM public.tickets WHERE id = p_subject_id AND status <> 'Closed';
      WHEN 'room_booking' THEN
        SELECT booked_by, 'Room booking', (SELECT array_agg(user_id) FROM public.module_desks WHERE desk = 'rooms')
          INTO v_owner, v_title, v_holders FROM public.room_bookings WHERE id = p_subject_id AND status = 'REQUESTED';
      WHEN 'campus_request' THEN
        SELECT requested_by, 'Campus request', (SELECT array_agg(user_id) FROM public.module_desks WHERE desk = 'campus')
          INTO v_owner, v_title, v_holders FROM public.campus_requests WHERE id = p_subject_id AND status = 'PENDING';
      WHEN 'instrument_booking' THEN
        SELECT ib.requested_by, 'Instrument booking ' || ib.equipment_id,
               (SELECT array_agg(s.user_id) FROM public.equipment_in_charge eic
                  JOIN public.staff s ON s."ID" = eic.staff_id AND s.user_id IS NOT NULL
                 WHERE eic.equipment_id = ib.equipment_id AND (eic.to_on IS NULL OR eic.to_on >= public.ist_today()))
          INTO v_owner, v_title, v_holders FROM public.instrument_bookings ib WHERE ib.id = p_subject_id AND ib.status = 'PENDING';
      WHEN 'project_leave', 'official_letter' THEN
        -- The requester's division head holds leave and letter requests.
        SELECT r.uid, r.title,
               (SELECT array_agg(h.user_id) FROM public.staff me
                  JOIN public.divisions d ON d."divCode" = me."Division"
                  JOIN public.staff h ON h."ID" = d."divHoDID" AND h.user_id IS NOT NULL
                 WHERE me.user_id = r.uid)
          INTO v_owner, v_title, v_holders
          FROM (SELECT user_id AS uid, leave_type || ' leave' AS title FROM public.project_leave_requests
                 WHERE p_subject_type = 'project_leave' AND id = p_subject_id AND status = 'PENDING'
                UNION ALL
                SELECT recipient_user_id, subject FROM public.official_letters
                 WHERE p_subject_type = 'official_letter' AND id = p_subject_id AND status IN ('REQUESTED', 'DRAFTED')) r;
      ELSE
        RETURN false;
    END CASE;
    IF v_owner IS DISTINCT FROM v_caller THEN
        RAISE EXCEPTION 'Not your request';
    END IF;
    IF v_holders IS NULL OR cardinality(v_holders) = 0 THEN
        RETURN false;
    END IF;
    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT h, 'request-reminder', 'info', 'Reminder: ' || v_title, 'The requester is waiting for this.', '/desk', 'rule',
           'remind:' || p_subject_type || ':' || p_subject_id || ':' || public.ist_today()
      FROM unnest(v_holders) h
     WHERE h IS NOT NULL
    ON CONFLICT (user_id, dedupe_key) DO NOTHING;
    GET DIAGNOSTICS v_sent = ROW_COUNT;
    RETURN v_sent > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.request_withdraw(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_withdraw(text, uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.request_remind(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_remind(text, uuid) TO authenticated, service_role;
