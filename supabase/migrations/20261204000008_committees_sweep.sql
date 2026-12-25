-- Phase 3 E3: daily reminders — overdue committee actions (1, 7, 14 days) to the assignee, and
-- minutes not yet signed within the rule's days of the meeting to the member secretary.
-- dedupe_key carries the date, so a second run on the same day adds nothing.

CREATE OR REPLACE FUNCTION public.committees_sweep()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_today date := public.ist_today();
    v_n integer := 0;
    v_rows integer;
BEGIN
    -- Cron runs as postgres with no auth.uid(); a signed-in caller must be the committee authority.
    IF auth.uid() IS NOT NULL AND NOT COALESCE(public.caller_is_committee_authority(), false) THEN
        RAISE EXCEPTION 'Not authorized to run the committees sweep';
    END IF;

    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT s.user_id, 'committee-action-overdue',
           CASE WHEN v_today - a.deadline >= 14 THEN 'critical' ELSE 'warning' END,
           'Action overdue by ' || (v_today - a.deadline) || ' day(s)',
           a.task, '/committees/tasks', 'rule',
           'action-overdue:' || a.id || ':' || v_today
      FROM public.action_items a
      JOIN public.staff s ON s."ID" = a.assigned_staff_id AND s.user_id IS NOT NULL
     WHERE a.status IN ('Pending', 'InProgress', 'Blocked')
       AND v_today - a.deadline IN (1, 7, 14)
    ON CONFLICT (user_id, dedupe_key) DO NOTHING;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_n := v_n + v_rows;

    -- ponytail: committees without a TFM / LSG rule get 15 days; add a per-committee rule if CSIR sets one.
    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT s.user_id, 'committee-minutes-late', 'warning',
           'Minutes not yet signed: ' || m.title,
           c.name || ' met on ' || to_char(m.meeting_date, 'DD Mon YYYY') || '.',
           '/committees/' || c.id || '/meetings/' || m.id, 'rule',
           'minutes-late:' || m.id || ':' || v_today
      FROM public.meetings m
      JOIN public.committees c ON c.id = m.committee_id AND c.status = 'Active'
      JOIN public.staff s ON s."ID" = c.secretary_id AND s.user_id IS NOT NULL
     WHERE m.stage IN ('HELD', 'MINUTES_DRAFT', 'MINUTES_CIRCULATED')
       AND v_today - m.meeting_date > CASE WHEN c.rule_key IN ('TFM', 'LSG')
                                           THEN public.committee_minutes_days(c.rule_key) ELSE 15 END
    ON CONFLICT (user_id, dedupe_key) DO NOTHING;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    RETURN v_n + v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.committees_sweep() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.committees_sweep() TO authenticated, service_role;

SELECT cron.schedule('committees-sweep', '0 2 * * *', 'select public.committees_sweep()');
