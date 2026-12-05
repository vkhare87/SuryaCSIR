-- 20261203000003_pms_2026_closure
-- Phase 1 Part D (docs/roadmap/sources/MISSING-FEATURES-PHASE-1-PLAN.md).
--
-- 1. D3: the annexures bucket refuses files over 10 MB (the client checks too).
-- 2. D4: the Reporting Officer may upload the signed Part III scan to
--    <report_id>/panel_scan_* in the annexures bucket. pms_record_panel_score
--    already stores p_signed_scan_path. Part IV has no scan column yet.
-- 3. D5: the Empowered Committee is valid only when its chairman holds the
--    Director role (2026 guidelines). The Evaluation Committee and the
--    Empowered Committee can each add an observation on a pending
--    representation, and the Grievance Committee can record a mala-fide
--    finding with reasons when it resolves one.
--
-- pms_resolve_representation is copied from 20261121000008 apart from the
-- mala-fide parameters. Tests: scripts/db/pms2026Closure.db.test.ts.

-- --- 1. Annexure size cap ---
UPDATE storage.buckets SET file_size_limit = 10 * 1024 * 1024 WHERE id = 'annexures';

-- The caller's seat on this report's committees: their Evaluation Committee
-- role, else 'EMPOWERED', else NULL. Definer because committee members cannot
-- always read the report row itself.
CREATE FUNCTION public.pms_caller_report_seat(p_report_id text)
 RETURNS text
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path = ''
AS $$
    SELECT COALESCE(
        (SELECT m.role FROM public.pms_reports r
           JOIN public.pms_evaluation_committee_members m ON m.committee_id = r.committee_id
          WHERE r.id::text = p_report_id AND m.user_id = auth.uid()
          ORDER BY m.role = 'REPORTING_OFFICER' DESC LIMIT 1),
        (SELECT 'EMPOWERED' FROM public.pms_reports r
           JOIN public.pms_empowered_committee_members e ON e.cycle_id = r.cycle_id
          WHERE r.id::text = p_report_id AND e.user_id = auth.uid() LIMIT 1));
$$;
REVOKE ALL ON FUNCTION public.pms_caller_report_seat(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.pms_caller_report_seat(text) TO authenticated, service_role;

-- --- 2. Signed Part III scan ---
CREATE POLICY "pms_panel_scan_write" ON storage.objects FOR INSERT TO authenticated WITH CHECK (
    bucket_id = 'annexures'
    AND split_part(name, '/', 2) LIKE 'panel\_scan\_%'
    AND public.pms_caller_report_seat(split_part(name, '/', 1)) = 'REPORTING_OFFICER'
);

-- --- 3a. Director chairs the Empowered Committee ---
CREATE OR REPLACE FUNCTION public.pms_empowered_committee_valid(p_cycle_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
    SELECT COUNT(*) FILTER (WHERE NOT m.is_chairman) IN (3,5,7)
       AND COUNT(*) FILTER (WHERE m.is_chairman) = 1
       AND COALESCE(bool_and(NOT m.is_chairman OR EXISTS (
               SELECT 1 FROM public.user_roles ur WHERE ur.user_id = m.user_id AND ur.role = 'Director')), false)
      FROM public.pms_empowered_committee_members m
     WHERE m.cycle_id = p_cycle_id;
$$;

-- --- 3b. Observations and mala-fide on representations ---
ALTER TABLE public.pms_representations
    ADD COLUMN IF NOT EXISTS ec_observation text,
    ADD COLUMN IF NOT EXISTS empowered_observation text,
    ADD COLUMN IF NOT EXISTS mala_fide boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS mala_fide_reasons text;

-- Evaluation and Empowered Committee members of the report read its
-- representation, so they can answer it.
DROP POLICY IF EXISTS "representations_select" ON public.pms_representations;
CREATE POLICY "representations_select" ON public.pms_representations FOR SELECT TO authenticated USING (
    scientist_id = (SELECT auth.uid())
    OR public.pms_is_admin()
    OR EXISTS (
        SELECT 1 FROM public.pms_reports r
         WHERE r.id = pms_representations.report_id AND public.pms_is_grievance_member(r.cycle_id)
    )
    OR public.pms_caller_report_seat(report_id::text) IS NOT NULL
);

-- Writes the slot of the caller's committee. A member of both writes the
-- Evaluation Committee slot. Only while the representation is pending.
CREATE FUNCTION public.pms_add_representation_observation(p_representation_id uuid, p_body text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $$
DECLARE
    v_rep  public.pms_representations%ROWTYPE;
    v_seat text;
    v_slot text;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
    SELECT * INTO v_rep FROM public.pms_representations WHERE id = p_representation_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Representation not found'; END IF;

    v_seat := public.pms_caller_report_seat(v_rep.report_id::text);
    IF v_seat IS NULL THEN
        RAISE EXCEPTION 'Only the Evaluation or Empowered Committee of this report can add an observation';
    END IF;
    v_slot := CASE WHEN v_seat = 'EMPOWERED' THEN 'EMPOWERED' ELSE 'EC' END;

    IF v_rep.status <> 'PENDING' THEN RAISE EXCEPTION 'The representation is already resolved'; END IF;
    IF length(btrim(coalesce(p_body, ''))) < 20 THEN
        RAISE EXCEPTION 'The observation must be at least 20 characters';
    END IF;

    IF v_slot = 'EC' THEN
        UPDATE public.pms_representations SET ec_observation = btrim(p_body) WHERE id = p_representation_id;
    ELSE
        UPDATE public.pms_representations SET empowered_observation = btrim(p_body) WHERE id = p_representation_id;
    END IF;

    INSERT INTO public.pms_audit_logs (user_id, action, entity_type, entity_id, details)
    VALUES (auth.uid(), 'REPRESENTATION_OBSERVATION', 'pms_reports', v_rep.report_id,
            jsonb_build_object('committee', v_slot));
    RETURN v_slot;
END;
$$;
REVOKE ALL ON FUNCTION public.pms_add_representation_observation(uuid, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.pms_add_representation_observation(uuid, text) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.pms_resolve_representation(uuid, text, integer, text, text, text);

CREATE FUNCTION public.pms_resolve_representation(
    p_report_id uuid,
    p_resolution text,
    p_revised_score integer DEFAULT NULL,
    p_reasons_outstanding text DEFAULT NULL,
    p_reasons_below text DEFAULT NULL,
    p_suggestions text DEFAULT NULL,
    p_mala_fide boolean DEFAULT false,
    p_mala_fide_reasons text DEFAULT NULL
)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE
    v_report public.pms_reports%ROWTYPE;
    v_rep    public.pms_representations%ROWTYPE;
BEGIN
    SELECT * INTO v_report FROM public.pms_reports WHERE id = p_report_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Report not found'; END IF;
    IF v_report.status <> 'UNDER_GRIEVANCE_REVIEW' THEN
        RAISE EXCEPTION 'Report is not under grievance review';
    END IF;
    IF NOT COALESCE(public.pms_is_admin() OR public.pms_is_grievance_member(v_report.cycle_id), false) THEN
        RAISE EXCEPTION 'Only Grievance Committee members can resolve representations';
    END IF;
    SELECT * INTO v_rep FROM public.pms_representations WHERE report_id = p_report_id FOR UPDATE;
    IF NOT FOUND OR v_rep.status <> 'PENDING' THEN
        RAISE EXCEPTION 'There is no pending representation for this report';
    END IF;
    IF length(trim(coalesce(p_resolution, ''))) < 20 THEN
        RAISE EXCEPTION 'Resolution must be at least 20 characters';
    END IF;
    IF COALESCE(p_mala_fide, false) AND length(btrim(coalesce(p_mala_fide_reasons, ''))) < 20 THEN
        RAISE EXCEPTION 'A mala-fide finding needs reasons of at least 20 characters';
    END IF;

    IF p_revised_score IS NOT NULL THEN
        IF p_revised_score < 0 OR p_revised_score > 100 THEN
            RAISE EXCEPTION 'Revised score must be an integer between 0 and 100';
        END IF;
        IF p_revised_score >= 90 AND length(trim(coalesce(p_reasons_outstanding, ''))) = 0 THEN
            RAISE EXCEPTION 'Scores of 90 or above require reasons_for_outstanding';
        END IF;
        IF p_revised_score <= 75 AND (length(trim(coalesce(p_reasons_below, ''))) = 0
                                       OR length(trim(coalesce(p_suggestions, ''))) = 0) THEN
            RAISE EXCEPTION 'Scores of 75 or below require reasons_below_threshold and suggestions_for_improvement';
        END IF;

        UPDATE public.pms_committee_decisions
            SET final_score                 = p_revised_score,
                reasons_for_outstanding     = p_reasons_outstanding,
                reasons_below_threshold     = p_reasons_below,
                suggestions_for_improvement = p_suggestions
            WHERE report_id = p_report_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'This report has no committee score to revise';
        END IF;
    END IF;

    UPDATE public.pms_representations
        SET status = 'RESOLVED', resolution = p_resolution,
            resolved_by = auth.uid(), resolved_at = now(),
            mala_fide = COALESCE(p_mala_fide, false),
            mala_fide_reasons = CASE WHEN COALESCE(p_mala_fide, false) THEN btrim(p_mala_fide_reasons) END
        WHERE report_id = p_report_id;

    UPDATE public.pms_reports
        SET status = 'FINALIZED', updated_at = now()
        WHERE id = p_report_id;

    INSERT INTO public.pms_audit_logs (user_id, action, entity_type, entity_id, details)
    VALUES (auth.uid(), 'REPRESENTATION_RESOLVED', 'pms_reports', p_report_id,
            jsonb_build_object('revised_score', p_revised_score, 'mala_fide', COALESCE(p_mala_fide, false)));

    INSERT INTO public.pms_notifications (user_id, type, title, body, report_id)
    VALUES (v_report.scientist_id, 'representation_resolved',
            'Your representation has been resolved',
            'The Grievance Redressal Committee has resolved your representation.',
            p_report_id);
END;
$$;
REVOKE ALL ON FUNCTION public.pms_resolve_representation(uuid, text, integer, text, text, text, boolean, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.pms_resolve_representation(uuid, text, integer, text, text, text, boolean, text) TO authenticated, service_role;
