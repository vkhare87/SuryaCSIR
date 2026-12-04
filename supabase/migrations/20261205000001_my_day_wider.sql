-- Phase 4 A1 (CD1): My day also shows general meetings, the caller's bookings, approved leave and
-- priorities wanted from them, with a start time when one is known.
-- SECURITY INVOKER: every branch is also limited by the table's own RLS.

DROP FUNCTION IF EXISTS public.my_day(date, date);

CREATE FUNCTION public.my_day(p_from date DEFAULT public.ist_today(), p_to date DEFAULT (public.ist_today() + 7))
 RETURNS TABLE(
     at date,
     until date,
     kind text,
     title text,
     place text,
     link text,
     subject_type text,
     subject_id text,
     starts_at timestamptz
 )
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $$
    SELECT ce.event_date, ce.event_date, 'EVENT'::text, ce.title,
           coalesce(nullif(ce.location, ''), ce.visibility), '/calendar'::text,
           'calendar_event'::text, ce.id::text, ce.starts_at
      FROM public.calendar_events ce
     WHERE ce.event_date BETWEEN p_from AND p_to
    UNION ALL
    SELECT h.holiday_date, h.holiday_date, 'HOLIDAY', h.name, h.holiday_type, '/calendar',
           'holiday', h.id::text, NULL
      FROM public.holidays h
     WHERE h.holiday_date BETWEEN p_from AND p_to
    UNION ALL
    SELECT m.meeting_date, m.meeting_date, 'MEETING', m.title, coalesce(nullif(m.venue, ''), m.mode),
           '/committees/' || m.committee_id || '/meetings/' || m.id, 'meeting', m.id::text, NULL
      FROM public.meetings m
     WHERE m.meeting_date BETWEEN p_from AND p_to
       AND m.stage NOT IN ('CANCELLED')
       AND public.committee_seat(m.committee_id) IS NOT NULL
    UNION ALL
    SELECT rt.due_date, rt.due_date, 'REPORT_DUE', rt.subject, rt.state, rt.link, rt.kind, rt.subject, NULL
      FROM public.my_report_timers() rt
     WHERE rt.due_date BETWEEN p_from AND p_to
    UNION ALL
    SELECT eng.to_on, eng.to_on, 'CONTRACT_END', 'Contract ends (' || eng.project_no || ')',
           eng.position_code, '/', 'engagement', eng.engagement_id::text, NULL
      FROM public.my_engagement() eng
     WHERE eng.to_on BETWEEN p_from AND p_to
    UNION ALL
    SELECT gm.meeting_date, gm.meeting_date, 'GENERAL_MEETING', gm.title, gm.venue, '/meetings',
           'general_meeting', gm.id::text, gm.starts_at
      FROM public.general_meetings gm
     WHERE gm.meeting_date BETWEEN p_from AND p_to
       AND gm.status = 'SCHEDULED'
    UNION ALL
    SELECT (ib.starts_at AT TIME ZONE 'Asia/Kolkata')::date, (ib.ends_at AT TIME ZONE 'Asia/Kolkata')::date,
           'INSTRUMENT', 'Instrument ' || ib.equipment_id, ib.purpose, '/desk',
           'instrument_booking', ib.id::text, ib.starts_at
      FROM public.instrument_bookings ib
     WHERE ib.requested_by = (SELECT auth.uid())
       AND ib.status = 'APPROVED'
       AND (ib.starts_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to
    UNION ALL
    SELECT (rb.starts_at AT TIME ZONE 'Asia/Kolkata')::date, (rb.ends_at AT TIME ZONE 'Asia/Kolkata')::date,
           'ROOM', coalesce(nullif(rb.purpose, ''), 'Room booking'), r.name, '/rooms',
           'room_booking', rb.id::text, rb.starts_at
      FROM public.room_bookings rb
      JOIN public.rooms r ON r.id = rb.room_id
     WHERE rb.booked_by = (SELECT auth.uid())
       AND rb.status <> 'CANCELLED'
       AND (rb.starts_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to
    UNION ALL
    SELECT pl.from_on, pl.to_on, 'LEAVE', pl.leave_type || ' leave', pl.reason, '/desk',
           'project_leave', pl.id::text, NULL
      FROM public.project_leave_requests pl
     WHERE pl.user_id = (SELECT auth.uid())
       AND pl.status = 'APPROVED'
       AND pl.from_on <= p_to AND pl.to_on >= p_from
    UNION ALL
    SELECT wp.wanted_by, wp.wanted_by, 'PRIORITY_DUE', wp.title, 'Wanted by', wp.link,
           'work_priority', wp.id::text, NULL
      FROM public.work_priorities wp
     WHERE wp.assignee_user_id = (SELECT auth.uid())
       AND wp.status = 'OPEN'
       AND wp.wanted_by BETWEEN p_from AND p_to
    ORDER BY 1 ASC, 4 ASC;
$$;

REVOKE ALL ON FUNCTION public.my_day(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_day(date, date) TO authenticated, service_role;
