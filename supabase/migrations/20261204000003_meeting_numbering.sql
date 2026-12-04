-- Phase 3 B1: every committee meeting gets a serial number, and from meeting 2 on the
-- agenda opens with the two standing items CSIR practice requires.

-- Backfill numbers for meetings created before numbering, after any number already set.
WITH ranked AS (
    SELECT m.id,
           coalesce((SELECT max(x.meeting_no) FROM public.meetings x WHERE x.committee_id = m.committee_id), 0)
           + row_number() OVER (PARTITION BY m.committee_id ORDER BY m.meeting_date, m.created_at, m.id) AS no
      FROM public.meetings m
     WHERE m.meeting_no IS NULL
)
UPDATE public.meetings m SET meeting_no = r.no FROM ranked r WHERE r.id = m.id;

CREATE OR REPLACE FUNCTION public.meeting_schedule(
    p_committee_id uuid,
    p_title text,
    p_starts_at timestamptz,
    p_ends_at timestamptz,
    p_venue text DEFAULT '',
    p_mode text DEFAULT 'IN_PERSON',
    p_room_id uuid DEFAULT NULL,
    p_notice_days integer DEFAULT NULL
)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE
    v_uid       uuid := auth.uid();
    v_term_id   uuid;
    v_mtg_id    uuid;
    v_room_name text;
    v_no        integer;
BEGIN
    IF v_uid IS NULL OR NOT coalesce(public.committee_can_run(p_committee_id), false) THEN
        RAISE EXCEPTION 'not authorized';
    END IF;
    IF p_ends_at <= p_starts_at THEN
        RAISE EXCEPTION 'ends_at must be after starts_at';
    END IF;

    SELECT id INTO v_term_id
      FROM public.committee_terms
     WHERE committee_id = p_committee_id AND status = 'ACTIVE'
     ORDER BY term_no DESC LIMIT 1;
    IF v_term_id IS NULL THEN
        RAISE EXCEPTION 'Committee has no active term';
    END IF;

    IF p_room_id IS NOT NULL THEN
        SELECT name INTO v_room_name FROM public.rooms WHERE id = p_room_id AND active;
        IF NOT FOUND THEN RAISE EXCEPTION 'Room not found or inactive'; END IF;
    END IF;

    -- Serialise numbering per committee.
    PERFORM pg_advisory_xact_lock(hashtext('meeting_no:' || p_committee_id::text));
    SELECT coalesce(max(meeting_no), 0) + 1 INTO v_no FROM public.meetings WHERE committee_id = p_committee_id;

    INSERT INTO public.meetings (
        committee_id, term_id, meeting_date, starts_at, ends_at,
        venue, title, mode, stage, notice_days, meeting_no
    )
    VALUES (
        p_committee_id, v_term_id, (p_starts_at AT TIME ZONE 'Asia/Kolkata')::date,
        p_starts_at, p_ends_at,
        coalesce(nullif(btrim(p_venue), ''), v_room_name, ''),
        p_title, coalesce(p_mode, 'IN_PERSON'), 'PLANNED', p_notice_days, v_no
    )
    RETURNING id INTO v_mtg_id;

    IF v_no > 1 THEN
        INSERT INTO public.agenda_items (meeting_id, sequence, title, description, proposed_by, status) VALUES
            (v_mtg_id, 1, 'Confirmation of minutes',
             'Confirmation of the minutes of meeting no. ' || (v_no - 1), 'Standing item', 'Pending'),
            (v_mtg_id, 2, 'Action taken report',
             'Action taken on the decisions of meeting no. ' || (v_no - 1), 'Standing item', 'Pending');
    END IF;

    IF p_room_id IS NOT NULL THEN
        PERFORM public.room_book(p_room_id, p_starts_at, p_ends_at, p_title, v_mtg_id);
    END IF;

    INSERT INTO public.committee_events (committee_id, meeting_id, term_id, actor_id, event_type, summary)
    VALUES (p_committee_id, v_mtg_id, v_term_id, v_uid, 'MEETING_SCHEDULED', p_title);

    RETURN v_mtg_id;
END;
$$;
