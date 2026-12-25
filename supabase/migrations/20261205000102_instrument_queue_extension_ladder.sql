-- Phase 5 Parts C and D.
-- D (TS1-TS3): the instrument in-charge runs the booking queue; "Done" logs usage once; calibration due dates;
--   a DOWN fault tells people with upcoming bookings.
-- C (PJ4): the PI (or HoD) answers "extend or end" before a project-staff engagement ends; a daily sweep asks
--   at 90, 60 and 30 days left, and brings in the HoD at 30.

-- Internal helper: does the caller run this instrument? In-charge now, scientist-in-charge, Director or admin.
CREATE OR REPLACE FUNCTION public.caller_runs_instrument(p_equipment_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    SELECT COALESCE(public.caller_is_admin(), false)
        OR COALESCE(public.caller_has_role('Director'), false)
        OR EXISTS (SELECT 1 FROM public.equipment e WHERE e."UInsID" = p_equipment_id AND e.owner_user_id = auth.uid())
        OR EXISTS (SELECT 1 FROM public.equipment_in_charge c
                    WHERE c.equipment_id = p_equipment_id AND c.staff_id = public.caller_staff_id()
                      AND c.from_on <= public.ist_today() AND (c.to_on IS NULL OR c.to_on >= public.ist_today()));
$$;
REVOKE ALL ON FUNCTION public.caller_runs_instrument(text) FROM PUBLIC, anon, authenticated;

-- Was: any Technician or HoD could decide any booking, to any status.
CREATE OR REPLACE FUNCTION public.instrument_booking_decide(
    p_booking_id uuid,
    p_status text,
    p_notes text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_row public.instrument_bookings%ROWTYPE;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    IF p_status NOT IN ('APPROVED', 'REJECTED') THEN
        RAISE EXCEPTION 'Status must be APPROVED or REJECTED';
    END IF;
    SELECT * INTO v_row FROM public.instrument_bookings WHERE id = p_booking_id FOR UPDATE;
    IF NOT FOUND OR v_row.status <> 'PENDING' THEN
        RAISE EXCEPTION 'Pending booking not found';
    END IF;
    IF NOT COALESCE(public.caller_runs_instrument(v_row.equipment_id), false) THEN
        RAISE EXCEPTION 'Only the instrument in-charge can decide this booking';
    END IF;
    IF v_row.requested_by = v_caller AND NOT COALESCE(public.caller_is_admin(), false) THEN
        RAISE EXCEPTION 'You cannot decide your own booking';
    END IF;

    UPDATE public.instrument_bookings
       SET status = p_status, notes = COALESCE(NULLIF(btrim(p_notes), ''), notes), decided_by = v_caller, decided_at = now()
     WHERE id = p_booking_id;

    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    VALUES (v_row.requested_by, 'booking-decided', 'info', 'Instrument booking ' || lower(p_status),
            v_row.equipment_id || ' on ' || to_char(v_row.starts_at AT TIME ZONE 'Asia/Kolkata', 'DD Mon HH24:MI'),
            '/desk?tab=instruments', 'rule', 'booking:' || p_booking_id)
    ON CONFLICT (user_id, dedupe_key) DO NOTHING;
END;
$$;

CREATE OR REPLACE FUNCTION public.instrument_booking_complete(p_booking_id uuid, p_hours numeric DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_row public.instrument_bookings%ROWTYPE;
    v_hours numeric;
    v_id uuid;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    SELECT * INTO v_row FROM public.instrument_bookings WHERE id = p_booking_id FOR UPDATE;
    IF NOT FOUND OR v_row.status <> 'APPROVED' THEN
        RAISE EXCEPTION 'Approved booking not found';
    END IF;
    IF NOT COALESCE(public.caller_runs_instrument(v_row.equipment_id), false) THEN
        RAISE EXCEPTION 'Only the instrument in-charge can close this booking';
    END IF;
    v_hours := COALESCE(p_hours, round(extract(epoch FROM v_row.ends_at - v_row.starts_at) / 3600.0, 2));
    IF v_hours <= 0 OR v_hours > 24 THEN
        RAISE EXCEPTION 'Hours must be above 0 and at most 24';
    END IF;

    INSERT INTO public.equipment_usage_log (equipment_id, used_on, hours, user_staff_id, project_id, purpose, logged_by)
    VALUES (v_row.equipment_id, (v_row.starts_at AT TIME ZONE 'Asia/Kolkata')::date, v_hours,
            (SELECT s."ID" FROM public.staff s WHERE s.user_id = v_row.requested_by),
            (SELECT p."ProjectID" FROM public.projects p WHERE p."ProjectID" = v_row.project_id),
            v_row.purpose, v_caller)
    RETURNING id INTO v_id;
    UPDATE public.instrument_bookings SET status = 'COMPLETED' WHERE id = p_booking_id;
    RETURN v_id;
END;
$$;

-- ── Calibration ──
CREATE TABLE IF NOT EXISTS public.equipment_calibration (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    equipment_id text NOT NULL REFERENCES public.equipment("UInsID") ON DELETE CASCADE,
    done_on date NOT NULL DEFAULT public.ist_today(),
    due_on date NOT NULL,
    done_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (due_on > done_on)
);
CREATE INDEX IF NOT EXISTS equipment_calibration_equip_idx ON public.equipment_calibration (equipment_id, done_on DESC);
ALTER TABLE public.equipment_calibration ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.equipment_calibration TO authenticated;
DROP POLICY IF EXISTS equipment_calibration_read ON public.equipment_calibration;
-- Same scope as equipment_usage_log: whoever can see the instrument sees its calibration dates.
CREATE POLICY equipment_calibration_read ON public.equipment_calibration FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM public.equipment e WHERE e."UInsID" = equipment_calibration.equipment_id));

CREATE OR REPLACE FUNCTION public.calibration_record(p_equipment_id text, p_next_due date)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_id uuid;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    IF NOT COALESCE(public.caller_runs_instrument(p_equipment_id), false) THEN
        RAISE EXCEPTION 'Only the instrument in-charge can record a calibration';
    END IF;
    IF p_next_due IS NULL OR p_next_due <= public.ist_today() THEN
        RAISE EXCEPTION 'The next due date must be after today';
    END IF;
    INSERT INTO public.equipment_calibration (equipment_id, due_on, done_by)
    VALUES (p_equipment_id, p_next_due, auth.uid())
    RETURNING id INTO v_id;
    UPDATE public.equipment_faults SET status = 'RESOLVED', resolved_at = now()
     WHERE equipment_id = p_equipment_id AND severity = 'CALIBRATION_DUE' AND status <> 'RESOLVED';
    RETURN v_id;
END;
$$;

-- Anyone may report a fault. A DOWN fault from the instrument in-charge tells everyone with a booking
-- in the next 14 days, with a fixed message (the reporter's text is not sent to other users).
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
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    IF length(btrim(COALESCE(p_summary, ''))) = 0 THEN
        RAISE EXCEPTION 'Say what is wrong';
    END IF;
    INSERT INTO public.equipment_faults (equipment_id, reported_by, fault_summary, severity)
    VALUES (p_equipment_id, v_caller, btrim(p_summary), COALESCE(p_severity, 'DOWN'))
    RETURNING id INTO v_id;

    IF COALESCE(p_severity, 'DOWN') = 'DOWN' AND COALESCE(public.caller_runs_instrument(p_equipment_id), false) THEN
        INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
        SELECT DISTINCT b.requested_by, 'instrument-down', 'warning', p_equipment_id || ' is down',
               'Your booking may not go ahead. Check with the instrument in-charge.', '/desk?tab=instruments', 'rule', 'fault:' || v_id
          FROM public.instrument_bookings b
         WHERE b.equipment_id = p_equipment_id
           AND b.status IN ('PENDING', 'APPROVED')
           AND b.starts_at BETWEEN now() AND now() + interval '14 days'
           AND b.requested_by <> v_caller
        ON CONFLICT (user_id, dedupe_key) DO NOTHING;
    END IF;
    RETURN v_id;
END;
$$;

-- ── Extension ladder (PJ4) ──
CREATE TABLE IF NOT EXISTS public.extension_answers (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    engagement_id uuid NOT NULL REFERENCES public.project_engagements(id) ON DELETE CASCADE,
    for_to_on date NOT NULL,
    answer text NOT NULL CHECK (answer IN ('EXTEND', 'END')),
    note text NOT NULL DEFAULT '',
    answered_by uuid NOT NULL REFERENCES auth.users(id),
    answered_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (engagement_id, for_to_on)
);
ALTER TABLE public.extension_answers ENABLE ROW LEVEL SECURITY;

-- Caller-scoped, per engagement: the PI or division head of THIS engagement's project, Director, HR, admin;
-- never the person engaged.
CREATE OR REPLACE FUNCTION public.extension_caller_decides(p_engagement_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
          FROM public.project_engagements e
          JOIN public.project_staff_persons ps ON ps.id = e.person_id
          JOIN public.projects pr ON pr."ProjectID" = e.project_id
         WHERE e.id = p_engagement_id
           AND ps.user_id IS DISTINCT FROM auth.uid()
           AND (public.caller_has_role('Director') OR public.caller_has_role('HRAdmin') OR public.caller_is_admin()
                OR pr.pi_staff_id = public.caller_staff_id()
                OR EXISTS (SELECT 1 FROM public.divisions d JOIN public.staff h ON h."ID" = d."divHoDID"
                            WHERE d."divCode" = pr."DivisionCode" AND h.user_id = auth.uid())));
$$;
REVOKE ALL ON FUNCTION public.extension_caller_decides(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.extension_caller_decides(uuid) TO authenticated;
GRANT SELECT ON public.extension_answers TO authenticated;
DROP POLICY IF EXISTS extension_answers_read ON public.extension_answers;
CREATE POLICY extension_answers_read ON public.extension_answers FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.project_engagements e JOIN public.project_staff_persons ps ON ps.id = e.person_id
             WHERE e.id = extension_answers.engagement_id
               AND (ps.user_id = (SELECT auth.uid()) OR public.extension_caller_decides(e.id))));

-- The PI or HoD of this engagement's project (or Director, HR, admin) answers; never the person.
CREATE OR REPLACE FUNCTION public.extension_answer(p_engagement_id uuid, p_answer text, p_note text DEFAULT '')
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_e public.project_engagements%ROWTYPE;
    v_person public.project_staff_persons%ROWTYPE;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    IF p_answer NOT IN ('EXTEND', 'END') THEN
        RAISE EXCEPTION 'Answer must be EXTEND or END';
    END IF;
    SELECT * INTO v_e FROM public.project_engagements WHERE id = p_engagement_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Engagement not found';
    END IF;
    SELECT * INTO v_person FROM public.project_staff_persons WHERE id = v_e.person_id;
    IF NOT COALESCE(public.extension_caller_decides(p_engagement_id), false) THEN
        RAISE EXCEPTION 'Only the project PI or the division head can answer';
    END IF;

    INSERT INTO public.extension_answers (engagement_id, for_to_on, answer, note, answered_by)
    VALUES (p_engagement_id, v_e.to_on, p_answer, COALESCE(btrim(p_note), ''), v_caller)
    ON CONFLICT (engagement_id, for_to_on)
    DO UPDATE SET answer = EXCLUDED.answer, note = EXCLUDED.note, answered_by = EXCLUDED.answered_by, answered_at = now();

    IF v_person.user_id IS NOT NULL THEN
        INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
        VALUES (v_person.user_id, 'extension-answer', 'info',
                CASE p_answer WHEN 'EXTEND' THEN 'Your engagement will be extended' ELSE 'Your engagement will end on ' || v_e.to_on END,
                COALESCE(NULLIF(btrim(p_note), ''), 'Your PI has answered.'), '/', 'rule',
                'ext-answer:' || p_engagement_id || ':' || v_e.to_on || ':' || p_answer)
        ON CONFLICT (user_id, dedupe_key) DO NOTHING;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.extension_sweep()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_n integer;
BEGIN
    -- Cron runs with no auth.uid(); a signed-in caller must be an admin.
    IF auth.uid() IS NOT NULL AND NOT COALESCE(public.caller_is_admin(), false) THEN
        RAISE EXCEPTION 'Not authorized to run the extension sweep';
    END IF;

    WITH due AS (
        SELECT e.id, e.to_on, ps.name, pr."ProjectID" AS project_id, pr.pi_staff_id, pr."DivisionCode" AS div,
               CASE WHEN e.to_on - public.ist_today() <= 30 THEN 30
                    WHEN e.to_on - public.ist_today() <= 60 THEN 60 ELSE 90 END AS band
          FROM public.project_engagements e
          JOIN public.project_staff_persons ps ON ps.id = e.person_id
          JOIN public.projects pr ON pr."ProjectID" = e.project_id
         WHERE e.to_on BETWEEN public.ist_today() AND public.ist_today() + 90
           AND NOT EXISTS (SELECT 1 FROM public.extension_answers a WHERE a.engagement_id = e.id AND a.for_to_on = e.to_on)
    ), targets AS (
        SELECT d.*, s.user_id FROM due d JOIN public.staff s ON s."ID" = d.pi_staff_id WHERE s.user_id IS NOT NULL
        UNION
        SELECT d.*, h.user_id FROM due d
          JOIN public.divisions dv ON dv."divCode" = d.div
          JOIN public.staff h ON h."ID" = dv."divHoDID"
         WHERE d.band = 30 AND h.user_id IS NOT NULL
    )
    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT t.user_id, 'extension-due', CASE WHEN t.band = 30 THEN 'warning' ELSE 'info' END,
           'Extend or end: ' || t.name,
           t.name || ' (' || t.project_id || ') ends on ' || to_char(t.to_on, 'DD Mon YYYY') || '. Please answer.',
           '/', 'rule', 'ext:' || t.id || ':' || t.to_on || ':' || t.band
      FROM targets t
    ON CONFLICT (user_id, dedupe_key) DO NOTHING;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RETURN v_n;
END;
$$;

REVOKE ALL ON FUNCTION
    public.instrument_booking_complete(uuid, numeric),
    public.calibration_record(text, date),
    public.extension_answer(uuid, text, text),
    public.extension_sweep()
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
    public.instrument_booking_complete(uuid, numeric),
    public.calibration_record(text, date),
    public.extension_answer(uuid, text, text),
    public.extension_sweep()
TO authenticated, service_role;

SELECT cron.schedule('extension-sweep', '20 2 * * *', 'select public.extension_sweep()');
