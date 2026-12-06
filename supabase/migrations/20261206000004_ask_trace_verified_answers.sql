-- Phase 7.2 AI layer.
-- 1. query_log.doc_nodes: which index nodes the answer read (also kept on refusals, for debugging).
-- 2. verified_answers: a scientist-checked answer to an exact question, served before the model runs.

ALTER TABLE public.query_log ADD COLUMN IF NOT EXISTS doc_nodes jsonb;

CREATE TABLE IF NOT EXISTS public.verified_answers (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    question text NOT NULL CHECK (length(btrim(question)) > 0),
    -- Must match normalize_question() in rag/query_service.py.
    question_norm text GENERATED ALWAYS AS (
        regexp_replace(regexp_replace(lower(btrim(question)), '\s+', ' ', 'g'), '[?.!\s]+$', '')
    ) STORED,
    answer text NOT NULL CHECK (length(btrim(answer)) > 0),
    citations jsonb NOT NULL CHECK (jsonb_typeof(citations) = 'array' AND jsonb_array_length(citations) > 0),
    source_query_id uuid REFERENCES public.query_log(id) ON DELETE SET NULL,
    verified_by uuid NOT NULL REFERENCES auth.users(id),
    verified_at timestamptz NOT NULL DEFAULT now(),
    expires_on date NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS verified_answers_question_norm_key ON public.verified_answers (question_norm);
ALTER TABLE public.verified_answers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.verified_answers FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.verified_answers TO authenticated;
GRANT ALL ON public.verified_answers TO service_role;

-- A live answer is served only to a caller who can read every cited document (the documents
-- subquery runs under the caller's own RLS). Platform admins also see expired rows, to renew them.
DROP POLICY IF EXISTS verified_answers_read ON public.verified_answers;
CREATE POLICY verified_answers_read ON public.verified_answers FOR SELECT TO authenticated USING (
    (public.caller_is_admin() AND public.has_any_role(ARRAY['SystemAdmin', 'MasterAdmin']))
    OR (expires_on >= public.ist_today()
        AND NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(verified_answers.citations) c
             WHERE NOT EXISTS (SELECT 1 FROM public.documents d WHERE d.id::text = c ->> 'document_id')))
);

-- Promote one logged answer. Only a grounded document answer with citations: structured answers
-- count through the asker's RLS, so the same text would be a wrong number for someone else.
CREATE OR REPLACE FUNCTION public.verified_answer_promote(p_query_id uuid, p_expires_on date)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_q public.query_log%ROWTYPE;
    v_id uuid;
BEGIN
    IF NOT (COALESCE(public.caller_is_admin(), false)
            AND COALESCE(public.has_any_role(ARRAY['SystemAdmin', 'MasterAdmin']), false)) THEN
        RAISE EXCEPTION 'Only a platform admin signed in with 2FA can verify answers';
    END IF;
    IF p_expires_on IS NULL OR p_expires_on <= public.ist_today() OR p_expires_on > public.ist_today() + 730 THEN
        RAISE EXCEPTION 'Pick an expiry date after today and within two years';
    END IF;
    SELECT * INTO v_q FROM public.query_log WHERE id = p_query_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Query not found';
    END IF;
    IF v_q.mode <> 'document' OR v_q.refusal_reason IS NOT NULL OR jsonb_array_length(COALESCE(v_q.citations, '[]')) = 0 THEN
        RAISE EXCEPTION 'Only a document answer with citations can be verified';
    END IF;
    INSERT INTO public.verified_answers (question, answer, citations, source_query_id, verified_by, expires_on)
    VALUES (v_q.question, v_q.answer, v_q.citations, v_q.id, auth.uid(), p_expires_on)
    ON CONFLICT (question_norm) DO UPDATE
       SET answer = EXCLUDED.answer, citations = EXCLUDED.citations, source_query_id = EXCLUDED.source_query_id,
           verified_by = EXCLUDED.verified_by, verified_at = now(), expires_on = EXCLUDED.expires_on
    RETURNING id INTO v_id;
    RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.verified_answer_promote(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verified_answer_promote(uuid, date) TO authenticated;
