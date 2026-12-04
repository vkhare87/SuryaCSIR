-- Phase 4 B2 (CD9) versioned forms, B3 (CD10) general meeting replies and room, B4 (CD16) safety close-out.

-- ── B2: forms repository ────────────────────────────────────────────────────
ALTER TABLE public.forms_shelf
    ADD COLUMN IF NOT EXISTS document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS owner_desk text,
    ADD COLUMN IF NOT EXISTS valid_from date,
    ADD COLUMN IF NOT EXISTS superseded_by text REFERENCES public.forms_shelf(key) ON DELETE SET NULL;

-- Publish a form, or a new version of one. The old version stays as '<key>@v<n>', inactive.
CREATE OR REPLACE FUNCTION public.form_publish(
    p_key text,
    p_title text,
    p_category text,
    p_description text,
    p_document_id uuid,
    p_owner_desk text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_old public.forms_shelf%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    SELECT * INTO v_old FROM public.forms_shelf WHERE key = btrim(p_key) FOR UPDATE;
    IF NOT COALESCE(public.caller_is_admin()
                    OR (FOUND AND v_old.owner_desk IS NOT NULL AND public.caller_is_desk_officer(v_old.owner_desk)), false) THEN
        RAISE EXCEPTION 'Only an admin or the form''s desk can publish it';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.documents WHERE id = p_document_id) THEN
        RAISE EXCEPTION 'Upload the form file first';
    END IF;

    IF v_old.key IS NULL THEN
        INSERT INTO public.forms_shelf (key, title, category, description, link, document_id, owner_desk, valid_from)
        VALUES (btrim(p_key), btrim(p_title), btrim(p_category), COALESCE(p_description, ''), '/desk',
                p_document_id, p_owner_desk, public.ist_today());
        RETURN;
    END IF;

    INSERT INTO public.forms_shelf (key, title, category, description, link, active, document_id, version, owner_desk, valid_from, superseded_by)
    VALUES (v_old.key || '@v' || v_old.version, v_old.title, v_old.category, v_old.description, v_old.link, false,
            v_old.document_id, v_old.version, v_old.owner_desk, v_old.valid_from, v_old.key);
    UPDATE public.forms_shelf
       SET title = btrim(p_title), category = btrim(p_category), description = COALESCE(p_description, ''),
           document_id = p_document_id, version = v_old.version + 1, valid_from = public.ist_today(),
           owner_desk = COALESCE(p_owner_desk, v_old.owner_desk), active = true
     WHERE key = v_old.key;
END;
$$;
REVOKE ALL ON FUNCTION public.form_publish(text, text, text, text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.form_publish(text, text, text, text, uuid, text) TO authenticated, service_role;

-- ── B3: general meetings ────────────────────────────────────────────────────
ALTER TABLE public.general_meetings
    ADD COLUMN IF NOT EXISTS room_booking_id uuid REFERENCES public.room_bookings(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.general_meeting_rsvps (
    meeting_id uuid NOT NULL REFERENCES public.general_meetings(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    reply text NOT NULL CHECK (reply IN ('YES', 'NO', 'MAYBE')),
    at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (meeting_id, user_id)
);
ALTER TABLE public.general_meeting_rsvps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.general_meeting_rsvps FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.general_meeting_rsvps TO authenticated;
GRANT ALL ON TABLE public.general_meeting_rsvps TO service_role;
DROP POLICY IF EXISTS general_meeting_rsvps_read ON public.general_meeting_rsvps;
CREATE POLICY general_meeting_rsvps_read ON public.general_meeting_rsvps
    FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid())
           OR EXISTS (SELECT 1 FROM public.general_meetings gm
                       WHERE gm.id = general_meeting_rsvps.meeting_id AND gm.created_by = (SELECT auth.uid()))
           OR public.has_any_role(ARRAY['Director', 'MasterAdmin', 'SystemAdmin']));

DROP FUNCTION IF EXISTS public.general_meeting_schedule(text, date, text, text, jsonb);

CREATE FUNCTION public.general_meeting_schedule(
    p_title text,
    p_meeting_date date,
    p_venue text DEFAULT '',
    p_agenda_summary text DEFAULT '',
    p_audience jsonb DEFAULT '{"scope":"ALL"}'::jsonb,
    p_starts_at timestamptz DEFAULT NULL,
    p_ends_at timestamptz DEFAULT NULL,
    p_room_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_id uuid;
    v_booking uuid;
BEGIN
    IF v_caller IS NULL OR NOT public.has_any_role(ARRAY['Director', 'MasterAdmin', 'SystemAdmin', 'Admin', 'HOD', 'DivisionHead']) THEN
        RAISE EXCEPTION 'Not authorized to schedule general institute meetings';
    END IF;
    IF p_meeting_date < public.ist_today() THEN
        RAISE EXCEPTION 'The meeting date is in the past';
    END IF;
    IF p_room_id IS NOT NULL THEN
        IF p_starts_at IS NULL OR p_ends_at IS NULL THEN
            RAISE EXCEPTION 'A room needs a start and end time';
        END IF;
        v_booking := public.room_book(p_room_id, p_starts_at, p_ends_at, btrim(p_title), NULL);
    END IF;

    INSERT INTO public.general_meetings (title, meeting_date, starts_at, venue, agenda_summary, audience, created_by, room_booking_id)
    VALUES (btrim(p_title), p_meeting_date, p_starts_at,
            COALESCE(NULLIF(btrim(p_venue), ''), (SELECT name FROM public.rooms WHERE id = p_room_id), ''),
            COALESCE(p_agenda_summary, ''), COALESCE(p_audience, '{"scope":"ALL"}'::jsonb), v_caller, v_booking)
    RETURNING id INTO v_id;

    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT u, 'general-meeting', 'info', 'Meeting: ' || btrim(p_title),
           to_char(p_meeting_date, 'DD Mon YYYY') || '. Please reply.', '/meetings', 'rule', 'gmeeting:' || v_id
      FROM public.notice_audience_users(COALESCE(p_audience, '{"scope":"ALL"}'::jsonb)) u
     WHERE u <> v_caller
    ON CONFLICT (user_id, dedupe_key) DO NOTHING;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.general_meeting_rsvp(p_meeting_id uuid, p_reply text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_gm public.general_meetings%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    SELECT * INTO v_gm FROM public.general_meetings WHERE id = p_meeting_id;
    IF NOT FOUND OR NOT COALESCE(public.notice_matches_caller(v_gm.audience), false) THEN
        RAISE EXCEPTION 'You are not invited to this meeting';
    END IF;
    IF v_gm.status <> 'SCHEDULED' THEN
        RAISE EXCEPTION 'This meeting is no longer open for replies';
    END IF;
    INSERT INTO public.general_meeting_rsvps (meeting_id, user_id, reply)
    VALUES (p_meeting_id, auth.uid(), p_reply)
    ON CONFLICT (meeting_id, user_id) DO UPDATE SET reply = EXCLUDED.reply, at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.general_meeting_cancel(p_meeting_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_gm public.general_meetings%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    SELECT * INTO v_gm FROM public.general_meetings WHERE id = p_meeting_id FOR UPDATE;
    IF NOT FOUND OR NOT COALESCE(v_gm.created_by = auth.uid() OR public.has_any_role(ARRAY['Director', 'MasterAdmin', 'SystemAdmin']), false) THEN
        RAISE EXCEPTION 'Only the organiser can cancel this meeting';
    END IF;
    UPDATE public.general_meetings SET status = 'CANCELLED' WHERE id = p_meeting_id;
    UPDATE public.room_bookings SET status = 'CANCELLED' WHERE id = v_gm.room_booking_id;
END;
$$;

REVOKE ALL ON FUNCTION public.general_meeting_schedule(text, date, text, text, jsonb, timestamptz, timestamptz, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.general_meeting_schedule(text, date, text, text, jsonb, timestamptz, timestamptz, uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.general_meeting_rsvp(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.general_meeting_rsvp(uuid, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.general_meeting_cancel(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.general_meeting_cancel(uuid) TO authenticated, service_role;

-- ── B4: safety close-out ────────────────────────────────────────────────────
ALTER TABLE public.safety_incidents
    ADD COLUMN IF NOT EXISTS photo_document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS equipment_id text,
    ADD COLUMN IF NOT EXISTS mitigation text,
    ADD COLUMN IF NOT EXISTS closed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS closed_at timestamptz;

DROP POLICY IF EXISTS safety_incidents_read ON public.safety_incidents;
CREATE POLICY safety_incidents_read ON public.safety_incidents
    FOR SELECT TO authenticated
    USING (
        reported_by = (SELECT auth.uid())
        OR public.has_any_role(ARRAY['Director', 'MasterAdmin', 'SystemAdmin', 'Admin', 'HOD', 'DivisionHead', 'Technician'])
        OR EXISTS (SELECT 1 FROM public.module_desks md WHERE md.desk = 'safety' AND md.user_id = (SELECT auth.uid()))
    );

DROP FUNCTION IF EXISTS public.safety_incident_report(text, text, text, text);

CREATE FUNCTION public.safety_incident_report(
    p_location text,
    p_severity text,
    p_description text,
    p_division_code text DEFAULT NULL,
    p_photo_document_id uuid DEFAULT NULL,
    p_equipment_id text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_id uuid;
    v_div text;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    IF p_photo_document_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.documents d WHERE d.id = p_photo_document_id AND d.owner_id = v_caller) THEN
        RAISE EXCEPTION 'The photo must be a file you uploaded';
    END IF;
    v_div := COALESCE(p_division_code, (SELECT s."Division" FROM public.staff s WHERE s.user_id = v_caller LIMIT 1));

    INSERT INTO public.safety_incidents (division_code, location, severity, description, reported_by, photo_document_id, equipment_id)
    VALUES (v_div, btrim(p_location), p_severity, btrim(p_description), v_caller, p_photo_document_id, NULLIF(btrim(p_equipment_id), ''))
    RETURNING id INTO v_id;

    IF NULLIF(btrim(p_equipment_id), '') IS NOT NULL THEN
        INSERT INTO public.equipment_faults (equipment_id, reported_by, fault_summary, severity)
        VALUES (btrim(p_equipment_id), v_caller, 'Safety incident: ' || left(btrim(p_description), 200), 'MINOR');
    END IF;

    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT DISTINCT x.uid, 'safety-incident', CASE WHEN p_severity = 'MAJOR' THEN 'critical' ELSE 'warning' END,
           'Safety ' || lower(replace(p_severity, '_', ' ')) || ' at ' || btrim(p_location),
           left(btrim(p_description), 200), '/desk', 'rule', 'safety:' || v_id
      FROM (SELECT md.user_id AS uid FROM public.module_desks md WHERE md.desk = 'safety'
            UNION
            SELECT h.user_id FROM public.divisions d
              JOIN public.staff h ON h."ID" = d."divHoDID"
             WHERE d."divCode" = v_div) x
     WHERE x.uid IS NOT NULL AND x.uid <> v_caller
    ON CONFLICT (user_id, dedupe_key) DO NOTHING;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.safety_incident_update(p_id uuid, p_status text, p_mitigation text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    IF NOT COALESCE(public.caller_is_desk_officer('safety'), false) THEN
        RAISE EXCEPTION 'Only the safety officer can update incidents';
    END IF;
    IF EXISTS (SELECT 1 FROM public.safety_incidents WHERE id = p_id AND reported_by = auth.uid())
       AND NOT COALESCE(public.caller_is_admin(), false) THEN
        RAISE EXCEPTION 'You cannot close an incident you reported';
    END IF;
    IF p_status NOT IN ('MITIGATED', 'CLOSED') THEN
        RAISE EXCEPTION 'Status must be MITIGATED or CLOSED';
    END IF;
    IF p_status = 'CLOSED' AND length(btrim(COALESCE(p_mitigation, ''))) = 0
       AND NOT EXISTS (SELECT 1 FROM public.safety_incidents WHERE id = p_id AND length(btrim(COALESCE(mitigation, ''))) > 0) THEN
        RAISE EXCEPTION 'Say what was done before closing';
    END IF;
    UPDATE public.safety_incidents
       SET status = p_status,
           mitigation = COALESCE(NULLIF(btrim(p_mitigation), ''), mitigation),
           closed_by = CASE WHEN p_status = 'CLOSED' THEN auth.uid() ELSE closed_by END,
           closed_at = CASE WHEN p_status = 'CLOSED' THEN now() ELSE closed_at END
     WHERE id = p_id AND status <> 'CLOSED';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Open incident not found';
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.safety_incident_report(text, text, text, text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.safety_incident_report(text, text, text, text, uuid, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.safety_incident_update(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.safety_incident_update(uuid, text, text) TO authenticated, service_role;
