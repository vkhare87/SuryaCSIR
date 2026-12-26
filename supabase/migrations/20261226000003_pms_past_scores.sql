-- APAR / PMS marks of the years before SURYA. pms_reports cannot hold them: it needs a login and a full report.
-- Confidential: no client reads or writes this table. pms_score_history is the only way in, with its rule unchanged
-- (the person, the Director, the open cycle's Empowered Committee, the current RO / RvO).
CREATE TABLE public.pms_past_scores (
    staff_id       text NOT NULL REFERENCES public.staff("ID") ON DELETE CASCADE,
    reporting_year text NOT NULL CHECK (reporting_year ~ '^\d{4}-\d{2}$'),
    score          numeric(4,1) CHECK (score BETWEEN 0 AND 100),
    PRIMARY KEY (staff_id, reporting_year)
);
COMMENT ON COLUMN public.pms_past_scores.score IS 'NULL = APAR submitted, not graded yet. A year with no record has no row.';
ALTER TABLE public.pms_past_scores ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pms_past_scores FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pms_past_scores TO service_role;
CREATE POLICY pms_past_scores_no_client ON public.pms_past_scores FOR ALL TO authenticated USING (false) WITH CHECK (false);

-- score becomes numeric (old marks have halves), so the function is dropped and made again.
-- Past years show no lab average: the marks of people who have left are not on record.
DROP FUNCTION public.pms_score_history(text);
CREATE FUNCTION public.pms_score_history(p_staff_id text)
RETURNS TABLE (cycle_id uuid, cycle text, score numeric, grade text, lab_average numeric, normalised numeric, remarks text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_user uuid;
BEGIN
    IF auth.uid() IS NULL THEN RETURN; END IF;
    -- NULL when the person has no login yet; the guard below then lets in only the officers.
    SELECT user_id INTO v_user FROM public.staff WHERE "ID" = p_staff_id;
    IF NOT coalesce(
           v_user = auth.uid()
        OR public.caller_has_role('Director')
        OR EXISTS (SELECT 1 FROM public.pms_empowered_committee_members m
                     JOIN public.appraisal_cycles c ON c.id = m.cycle_id
                    WHERE m.user_id = auth.uid() AND c.status = 'OPEN')
        OR EXISTS (SELECT 1 FROM public.pms_reports r
                     JOIN public.appraisal_cycles c ON c.id = r.cycle_id AND c.status = 'OPEN'
                     JOIN public.pms_evaluation_committee_members m ON m.committee_id = r.committee_id
                    WHERE r.scientist_id = v_user AND m.user_id = auth.uid()
                      AND m.role IN ('REPORTING_OFFICER', 'REVIEWING_OFFICER')),
        false) THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT h.id, h.name, h.score, h.grade, h.lab, h.norm, h.note
      FROM (
        SELECT c.id, c.name, d.final_score::numeric AS score, public.pms_grade(d.final_score) AS grade,
               round(avg_.a, 1) AS lab, round(100.0 * d.final_score / nullif(avg_.a, 0), 1) AS norm,
               d.justification AS note, c.end_date AS ends
          FROM public.pms_reports r
          JOIN public.appraisal_cycles c ON c.id = r.cycle_id
          JOIN public.pms_committee_decisions d ON d.report_id = r.id
          CROSS JOIN LATERAL (
              SELECT avg(d2.final_score)::numeric AS a
                FROM public.pms_committee_decisions d2
                JOIN public.pms_reports r2 ON r2.id = d2.report_id
               WHERE r2.cycle_id = r.cycle_id AND r2.status IN ('FINALIZED', 'UNDER_GRIEVANCE_REVIEW')) avg_
         WHERE r.scientist_id = v_user AND r.status IN ('FINALIZED', 'UNDER_GRIEVANCE_REVIEW')
        UNION ALL
        SELECT NULL, 'FY ' || p.reporting_year, p.score, CASE WHEN p.score IS NULL THEN 'Not graded yet' END,
               NULL, NULL, NULL, make_date(left(p.reporting_year, 4)::int + 1, 3, 31)
          FROM public.pms_past_scores p WHERE p.staff_id = p_staff_id
      ) h
     ORDER BY h.ends DESC;
END;
$$;
REVOKE ALL ON FUNCTION public.pms_score_history(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pms_score_history(text) TO authenticated, service_role;
