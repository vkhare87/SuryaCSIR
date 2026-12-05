-- Phase 3 E1: a progress log on committee actions, and verification by the committee's runners.

CREATE TABLE IF NOT EXISTS public.action_item_updates (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    action_id uuid NOT NULL REFERENCES public.action_items(id) ON DELETE CASCADE,
    author_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    note text NOT NULL CHECK (length(btrim(note)) > 0),
    evidence_document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS action_item_updates_action_idx ON public.action_item_updates (action_id, created_at);

ALTER TABLE public.action_item_updates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.action_item_updates FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.action_item_updates TO authenticated;
GRANT ALL ON TABLE public.action_item_updates TO service_role;

DROP POLICY IF EXISTS action_item_updates_read ON public.action_item_updates;
CREATE POLICY action_item_updates_read ON public.action_item_updates
    FOR SELECT TO authenticated
    USING (EXISTS (
        SELECT 1 FROM public.action_items a
          LEFT JOIN public.meetings m ON m.id = a.meeting_id
         WHERE a.id = action_item_updates.action_id
           AND (public.committee_can_read(m.committee_id)
                OR a.assigned_staff_id = public.caller_staff_id()
                OR public.caller_is_committee_authority())
    ));

CREATE OR REPLACE FUNCTION public.action_item_update_add(
    p_action_id uuid,
    p_note text,
    p_document_id uuid DEFAULT NULL,
    p_mark_done boolean DEFAULT false
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_action public.action_items%ROWTYPE;
    v_committee_id uuid;
    v_id uuid;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    SELECT * INTO v_action FROM public.action_items WHERE id = p_action_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Action not found';
    END IF;
    SELECT committee_id INTO v_committee_id FROM public.meetings WHERE id = v_action.meeting_id;
    IF NOT COALESCE(v_action.assigned_staff_id = public.caller_staff_id()
                    OR public.committee_can_run(v_committee_id)
                    OR public.caller_is_committee_authority(), false) THEN
        RAISE EXCEPTION 'Only the person assigned or the committee secretariat can update this action';
    END IF;
    IF v_action.status IN ('Verified', 'Dropped') THEN
        RAISE EXCEPTION 'This action is closed';
    END IF;
    IF p_document_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.documents d WHERE d.id = p_document_id AND d.owner_id = auth.uid()) THEN
        RAISE EXCEPTION 'Evidence must be a document you uploaded';
    END IF;

    INSERT INTO public.action_item_updates (action_id, author_user_id, note, evidence_document_id)
    VALUES (p_action_id, auth.uid(), btrim(p_note), p_document_id)
    RETURNING id INTO v_id;

    UPDATE public.action_items
       SET status = CASE WHEN p_mark_done THEN 'Completed' WHEN status = 'Pending' THEN 'InProgress' ELSE status END,
           completed_at = CASE WHEN p_mark_done THEN now() ELSE completed_at END
     WHERE id = p_action_id;
    RETURN v_id;
END;
$$;

-- Verification is by the committee that set the action (or the Director / admins), and only of completed work.
CREATE OR REPLACE FUNCTION public.action_item_verify(p_action_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_action public.action_items%ROWTYPE;
    v_committee_id uuid;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    SELECT * INTO v_action FROM public.action_items WHERE id = p_action_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Action not found';
    END IF;
    SELECT committee_id INTO v_committee_id FROM public.meetings WHERE id = v_action.meeting_id;
    IF NOT COALESCE(public.committee_can_run(v_committee_id) OR public.caller_is_committee_authority(), false) THEN
        RAISE EXCEPTION 'Not authorized to verify action item closure';
    END IF;
    IF v_action.status <> 'Completed' THEN
        RAISE EXCEPTION 'Only completed actions can be verified';
    END IF;
    IF v_action.assigned_staff_id = public.caller_staff_id() THEN
        RAISE EXCEPTION 'An action cannot be verified by the person assigned to it';
    END IF;
    UPDATE public.action_items
       SET status = 'Verified', verified_by = auth.uid(), verified_at = now()
     WHERE id = p_action_id;
END;
$$;

REVOKE ALL ON FUNCTION public.action_item_update_add(uuid, text, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.action_item_update_add(uuid, text, uuid, boolean) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.action_item_verify(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.action_item_verify(uuid) TO authenticated, service_role;
