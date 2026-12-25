-- Phase 4 B1 (CD8): dak letters get a yearly diary number, a routing trail, replies and a due date.

CREATE TABLE IF NOT EXISTS public.dak_counters (
    direction text NOT NULL CHECK (direction IN ('INWARD', 'OUTWARD')),
    year integer NOT NULL,
    last_no integer NOT NULL DEFAULT 0,
    PRIMARY KEY (direction, year)
);
ALTER TABLE public.dak_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.dak_counters FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.dak_counters TO service_role;

ALTER TABLE public.dak_letters ALTER COLUMN dak_no DROP NOT NULL;
ALTER TABLE public.dak_letters
    ADD COLUMN IF NOT EXISTS diary_no text UNIQUE,
    ADD COLUMN IF NOT EXISTS reply_to uuid REFERENCES public.dak_letters(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS due_on date,
    ADD COLUMN IF NOT EXISTS entity_type text,
    ADD COLUMN IF NOT EXISTS entity_id text;

-- Number the letters already in the register.
WITH numbered AS (
    SELECT id, direction, extract(year FROM received_or_sent_on)::int AS yr,
           row_number() OVER (PARTITION BY direction, extract(year FROM received_or_sent_on) ORDER BY created_at, id) AS n
      FROM public.dak_letters
     WHERE diary_no IS NULL
)
UPDATE public.dak_letters d
   SET diary_no = CASE WHEN n.direction = 'INWARD' THEN 'IN' ELSE 'OUT' END || '/' || n.yr || '/' || lpad(n.n::text, 4, '0')
  FROM numbered n
 WHERE d.id = n.id;
INSERT INTO public.dak_counters (direction, year, last_no)
SELECT direction, extract(year FROM received_or_sent_on)::int, count(*)
  FROM public.dak_letters GROUP BY 1, 2
ON CONFLICT (direction, year) DO UPDATE SET last_no = EXCLUDED.last_no;

CREATE TABLE IF NOT EXISTS public.correspondence_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    dak_id uuid NOT NULL REFERENCES public.dak_letters(id) ON DELETE CASCADE,
    from_user uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    to_user uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    action text NOT NULL CHECK (action IN ('LOGGED', 'FORWARDED', 'NOTED', 'REPLIED', 'CLOSED')),
    note text NOT NULL DEFAULT '',
    at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS correspondence_events_dak_idx ON public.correspondence_events (dak_id, at);
ALTER TABLE public.correspondence_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.correspondence_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.correspondence_events TO authenticated;
GRANT ALL ON TABLE public.correspondence_events TO service_role;
DROP POLICY IF EXISTS correspondence_events_read ON public.correspondence_events;
CREATE POLICY correspondence_events_read ON public.correspondence_events
    FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM public.dak_letters d WHERE d.id = correspondence_events.dak_id));

-- Holders (the assignee) also see letters routed to them; already covered by dak_letters_read.

DROP FUNCTION IF EXISTS public.dak_letter_log(text, text, text, text, boolean, text, uuid);

CREATE FUNCTION public.dak_letter_log(
    p_dak_no text,
    p_direction text,
    p_from_or_to text,
    p_subject text,
    p_is_hq boolean DEFAULT false,
    p_division_code text DEFAULT NULL,
    p_assigned_to uuid DEFAULT NULL,
    p_due_on date DEFAULT NULL,
    p_reply_to uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_year int := extract(year FROM public.ist_today())::int;
    v_no int;
    v_id uuid;
    v_reply public.dak_letters%ROWTYPE;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    IF p_reply_to IS NOT NULL THEN
        SELECT * INTO v_reply FROM public.dak_letters WHERE id = p_reply_to FOR UPDATE;
        IF NOT FOUND OR v_reply.direction <> 'INWARD' OR p_direction <> 'OUTWARD' THEN
            RAISE EXCEPTION 'A reply must be an outward letter to an inward letter';
        END IF;
        -- The holder of the inward letter may reply even without a dak role.
        IF NOT COALESCE(v_reply.assigned_to = v_caller OR v_reply.created_by = v_caller
                        OR public.has_any_role(ARRAY['Director', 'MasterAdmin', 'SystemAdmin', 'Admin', 'HRAdmin', 'PME', 'HOD', 'DivisionHead']), false) THEN
            RAISE EXCEPTION 'Not authorized to reply to this letter';
        END IF;
    ELSIF NOT public.has_any_role(ARRAY['Director', 'MasterAdmin', 'SystemAdmin', 'Admin', 'HRAdmin', 'PME', 'HOD', 'DivisionHead']) THEN
        RAISE EXCEPTION 'Not authorized to log Dak entries';
    END IF;

    INSERT INTO public.dak_counters (direction, year, last_no) VALUES (p_direction, v_year, 1)
    ON CONFLICT (direction, year) DO UPDATE SET last_no = public.dak_counters.last_no + 1
    RETURNING last_no INTO v_no;

    INSERT INTO public.dak_letters (dak_no, diary_no, direction, from_or_to, subject, is_hq, division_code,
                                    assigned_to, created_by, due_on, reply_to)
    VALUES (NULLIF(btrim(COALESCE(p_dak_no, '')), ''),
            CASE WHEN p_direction = 'INWARD' THEN 'IN' ELSE 'OUT' END || '/' || v_year || '/' || lpad(v_no::text, 4, '0'),
            p_direction, btrim(p_from_or_to), btrim(p_subject), COALESCE(p_is_hq, false), p_division_code,
            p_assigned_to, v_caller, p_due_on, p_reply_to)
    RETURNING id INTO v_id;

    INSERT INTO public.correspondence_events (dak_id, from_user, to_user, action)
    VALUES (v_id, v_caller, p_assigned_to, 'LOGGED');

    IF p_reply_to IS NOT NULL THEN
        UPDATE public.dak_letters SET status = 'CLOSED' WHERE id = p_reply_to;
        INSERT INTO public.correspondence_events (dak_id, from_user, action, note)
        VALUES (p_reply_to, v_caller, 'REPLIED', 'Reply logged');
    END IF;
    IF p_assigned_to IS NOT NULL AND p_assigned_to <> v_caller THEN
        INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
        VALUES (p_assigned_to, 'dak-assigned', 'info', 'Letter to answer: ' || btrim(p_subject),
                COALESCE('Due ' || to_char(p_due_on, 'DD Mon YYYY') || '.', ''), '/desk', 'rule', 'dak:' || v_id || ':' || p_assigned_to)
        ON CONFLICT (user_id, dedupe_key) DO NOTHING;
    END IF;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.dak_letter_forward(p_id uuid, p_to uuid, p_note text DEFAULT '')
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_letter public.dak_letters%ROWTYPE;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    SELECT * INTO v_letter FROM public.dak_letters WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Letter not found';
    END IF;
    IF NOT COALESCE(v_letter.assigned_to = v_caller OR v_letter.created_by = v_caller
                    OR public.has_any_role(ARRAY['Director', 'MasterAdmin', 'SystemAdmin', 'Admin']), false) THEN
        RAISE EXCEPTION 'Only the holder can forward this letter';
    END IF;
    IF v_letter.status = 'CLOSED' THEN
        RAISE EXCEPTION 'This letter is closed';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_to) THEN
        RAISE EXCEPTION 'Unknown person';
    END IF;

    UPDATE public.dak_letters SET assigned_to = p_to, status = 'IN_ACTION' WHERE id = p_id;
    INSERT INTO public.correspondence_events (dak_id, from_user, to_user, action, note)
    VALUES (p_id, v_caller, p_to, 'FORWARDED', COALESCE(btrim(p_note), ''));
    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    VALUES (p_to, 'dak-assigned', 'info', 'Letter to answer: ' || v_letter.subject,
            COALESCE(btrim(p_note), ''), '/desk', 'rule', 'dak:' || p_id || ':' || p_to || ':' || extract(epoch FROM now())::bigint)
    ON CONFLICT (user_id, dedupe_key) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public.dak_letter_log(text, text, text, text, boolean, text, uuid, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dak_letter_log(text, text, text, text, boolean, text, uuid, date, uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.dak_letter_forward(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dak_letter_forward(uuid, uuid, text) TO authenticated, service_role;
