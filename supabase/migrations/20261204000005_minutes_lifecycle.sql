-- Phase 3 C1: finish the minutes lifecycle — edit draft, resolve comments, issue,
-- confirm at the next meeting, and correct issued minutes by corrigendum.

ALTER TABLE public.minutes_versions
    ADD COLUMN IF NOT EXISTS corrects_version_id uuid REFERENCES public.minutes_versions(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS corrigendum_reason text,
    ADD COLUMN IF NOT EXISTS issued_at timestamptz,
    ADD COLUMN IF NOT EXISTS confirmed_at timestamptz,
    ADD COLUMN IF NOT EXISTS confirmed_in_meeting_id uuid REFERENCES public.meetings(id) ON DELETE SET NULL;

-- Locks a minutes version and raises unless the caller runs its committee; returns the row.
-- Internal: EXECUTE revoked below.
CREATE OR REPLACE FUNCTION public.caller_is_minutes_runner(p_version_id uuid)
RETURNS public.minutes_versions
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_version public.minutes_versions%ROWTYPE;
    v_committee_id uuid;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    SELECT * INTO v_version FROM public.minutes_versions WHERE id = p_version_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Minutes not found';
    END IF;
    SELECT committee_id INTO v_committee_id FROM public.meetings WHERE id = v_version.meeting_id;
    IF NOT COALESCE(public.committee_can_run(v_committee_id), false) THEN
        RAISE EXCEPTION 'Not authorized to manage these minutes';
    END IF;
    RETURN v_version;
END;
$$;

CREATE OR REPLACE FUNCTION public.minutes_update_draft(p_version_id uuid, p_body text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_version public.minutes_versions%ROWTYPE;
BEGIN
    v_version := public.caller_is_minutes_runner(p_version_id);  -- authorization: runner only
    IF v_version.status <> 'DRAFT' THEN
        RAISE EXCEPTION 'Only DRAFT minutes can be edited';
    END IF;
    UPDATE public.minutes_versions SET body_markdown = COALESCE(p_body, '') WHERE id = p_version_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.minutes_resolve_comment(p_comment_id uuid, p_resolution text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_version_id uuid;
BEGIN
    SELECT minutes_version_id INTO v_version_id FROM public.minutes_comments WHERE id = p_comment_id;
    IF v_version_id IS NULL THEN
        RAISE EXCEPTION 'Comment not found';
    END IF;
    PERFORM public.caller_is_minutes_runner(v_version_id);  -- authorization: runner only
    IF length(btrim(COALESCE(p_resolution, ''))) = 0 THEN
        RAISE EXCEPTION 'Say how the comment was resolved';
    END IF;
    UPDATE public.minutes_comments
       SET resolution = btrim(p_resolution), resolved_by = auth.uid(), resolved_at = now()
     WHERE id = p_comment_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.minutes_issue(p_version_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_version public.minutes_versions%ROWTYPE;
    v_meeting public.meetings%ROWTYPE;
BEGIN
    v_version := public.caller_is_minutes_runner(p_version_id);  -- authorization: runner only
    IF v_version.status <> 'SIGNED' THEN
        RAISE EXCEPTION 'Only signed minutes can be issued';
    END IF;
    UPDATE public.minutes_versions SET status = 'ISSUED', issued_at = now() WHERE id = p_version_id;

    SELECT * INTO v_meeting FROM public.meetings WHERE id = v_version.meeting_id;
    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT DISTINCT u.uid, 'minutes-issued', 'info',
           'Minutes issued: ' || v_meeting.title,
           'Version ' || v_version.version_no || ' of the minutes is issued.',
           '/committees/' || v_meeting.committee_id || '/meetings/' || v_meeting.id,
           'rule', 'minutes-issued:' || p_version_id
      FROM public.committee_terms t
      JOIN public.committee_memberships m ON m.term_id = t.id AND (m.to_on IS NULL OR m.to_on >= public.ist_today())
      LEFT JOIN public.staff s ON s."ID" = m.staff_id
      LEFT JOIN public.external_members em ON em.id = m.external_member_id
      CROSS JOIN LATERAL (SELECT COALESCE(s.user_id, em.user_id) AS uid) u
     WHERE t.committee_id = v_meeting.committee_id AND t.status = 'ACTIVE' AND u.uid IS NOT NULL
    ON CONFLICT (user_id, dedupe_key) DO NOTHING;
END;
$$;

CREATE OR REPLACE FUNCTION public.minutes_confirm(p_version_id uuid, p_confirming_meeting_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_version public.minutes_versions%ROWTYPE;
    v_meeting public.meetings%ROWTYPE;
    v_next    public.meetings%ROWTYPE;
BEGIN
    v_version := public.caller_is_minutes_runner(p_version_id);  -- authorization: runner only
    IF v_version.status <> 'ISSUED' THEN
        RAISE EXCEPTION 'Only issued minutes can be confirmed';
    END IF;
    SELECT * INTO v_meeting FROM public.meetings WHERE id = v_version.meeting_id;
    SELECT * INTO v_next FROM public.meetings WHERE id = p_confirming_meeting_id;
    IF NOT FOUND OR v_next.committee_id <> v_meeting.committee_id
       OR v_next.meeting_no IS DISTINCT FROM v_meeting.meeting_no + 1 THEN
        RAISE EXCEPTION 'Minutes are confirmed only at the next meeting of the same committee';
    END IF;
    IF v_next.stage NOT IN ('HELD', 'MINUTES_DRAFT', 'MINUTES_CIRCULATED', 'MINUTES_SIGNED', 'CONFIRMED') THEN
        RAISE EXCEPTION 'The next meeting must be held before it confirms these minutes';
    END IF;

    UPDATE public.minutes_versions
       SET status = 'CONFIRMED', confirmed_at = now(), confirmed_in_meeting_id = p_confirming_meeting_id
     WHERE id = p_version_id;
    UPDATE public.meetings SET stage = 'CONFIRMED' WHERE id = v_meeting.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.minutes_corrigendum(p_version_id uuid, p_reason text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_version public.minutes_versions%ROWTYPE;
    v_id uuid;
BEGIN
    v_version := public.caller_is_minutes_runner(p_version_id);  -- authorization: runner only
    IF v_version.status NOT IN ('ISSUED', 'CONFIRMED') THEN
        RAISE EXCEPTION 'A corrigendum is only for issued or confirmed minutes';
    END IF;
    IF length(btrim(COALESCE(p_reason, ''))) = 0 THEN
        RAISE EXCEPTION 'Give the reason for the corrigendum';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext('minutes_no:' || v_version.meeting_id::text));
    INSERT INTO public.minutes_versions (meeting_id, version_no, body_markdown, status, created_by, corrects_version_id, corrigendum_reason)
    SELECT v_version.meeting_id, max(version_no) + 1, v_version.body_markdown, 'DRAFT', auth.uid(), p_version_id, btrim(p_reason)
      FROM public.minutes_versions WHERE meeting_id = v_version.meeting_id
    RETURNING id INTO v_id;
    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.caller_is_minutes_runner(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION
    public.minutes_update_draft(uuid, text),
    public.minutes_resolve_comment(uuid, text),
    public.minutes_issue(uuid),
    public.minutes_confirm(uuid, uuid),
    public.minutes_corrigendum(uuid, text)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
    public.minutes_update_draft(uuid, text),
    public.minutes_resolve_comment(uuid, text),
    public.minutes_issue(uuid),
    public.minutes_confirm(uuid, uuid),
    public.minutes_corrigendum(uuid, text)
TO authenticated, service_role;
