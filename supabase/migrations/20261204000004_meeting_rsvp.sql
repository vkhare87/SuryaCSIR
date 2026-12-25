-- Phase 3 B2/B4: members reply to a meeting notice; raw transcripts stay with seat holders.

CREATE TABLE IF NOT EXISTS public.meeting_rsvps (
    meeting_id uuid NOT NULL REFERENCES public.meetings(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    reply text NOT NULL CHECK (reply IN ('YES', 'NO', 'MAYBE')),
    note text NOT NULL DEFAULT '',
    replied_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (meeting_id, user_id)
);

ALTER TABLE public.meeting_rsvps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.meeting_rsvps FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.meeting_rsvps TO authenticated;
GRANT ALL ON TABLE public.meeting_rsvps TO service_role;

DROP POLICY IF EXISTS meeting_rsvps_read ON public.meeting_rsvps;
CREATE POLICY meeting_rsvps_read ON public.meeting_rsvps
    FOR SELECT TO authenticated
    USING (
        user_id = (SELECT auth.uid())
        OR EXISTS (SELECT 1 FROM public.meetings m
                    WHERE m.id = meeting_rsvps.meeting_id AND public.committee_can_run(m.committee_id))
    );

CREATE OR REPLACE FUNCTION public.meeting_rsvp(p_meeting_id uuid, p_reply text, p_note text DEFAULT '')
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_committee_id uuid;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    SELECT committee_id INTO v_committee_id FROM public.meetings WHERE id = p_meeting_id;
    IF v_committee_id IS NULL OR NOT COALESCE(public.committee_seat(v_committee_id) IS NOT NULL, false) THEN
        RAISE EXCEPTION 'Only committee members can reply to this meeting';
    END IF;
    INSERT INTO public.meeting_rsvps (meeting_id, user_id, reply, note)
    VALUES (p_meeting_id, v_caller, p_reply, COALESCE(btrim(p_note), ''))
    ON CONFLICT (meeting_id, user_id) DO UPDATE
       SET reply = EXCLUDED.reply, note = EXCLUDED.note, replied_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.meeting_rsvp(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.meeting_rsvp(uuid, text, text) TO authenticated, service_role;

DROP POLICY IF EXISTS meeting_transcripts_read ON public.meeting_transcripts;
CREATE POLICY meeting_transcripts_read ON public.meeting_transcripts
    FOR SELECT TO authenticated
    USING (EXISTS (
        SELECT 1 FROM public.meetings m
         WHERE m.id = meeting_transcripts.meeting_id
           AND (public.committee_seat(m.committee_id) IS NOT NULL OR public.caller_is_committee_authority())
    ));
