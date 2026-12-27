-- 20261229000004_apar_finalize_after_window.sql
-- HR, the Director and MasterAdmin close an APAR only after the employee's time
-- to object is over (rule apar.representation_window_days, 28 days). The employee
-- can still accept earlier. Same body as 20261228000002 plus this one check.

CREATE OR REPLACE FUNCTION public.apar_finalize(p_report_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    v_caller uuid := auth.uid();
    v_rep public.apar_reports%ROWTYPE;
BEGIN
    IF v_caller IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
    SELECT * INTO v_rep FROM public.apar_reports WHERE id = p_report_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'APAR report not found'; END IF;

    IF v_rep.employee_user_id = v_caller AND v_rep.status = 'COMMUNICATED' THEN
        -- Employee accepts communicated grade
        NULL;
    ELSIF public.has_any_role(ARRAY['HRAdmin', 'Director', 'MasterAdmin'])
          AND v_rep.status = 'COMMUNICATED' THEN
        -- The employee has been given the marks, and the time to object is over
        IF NOT coalesce(v_rep.representation_due_at <= now(), false) THEN
            RAISE EXCEPTION 'The employee can object until %. Finalize the APAR after that',
                to_char(v_rep.representation_due_at AT TIME ZONE 'Asia/Kolkata', 'DD Mon YYYY HH24:MI');
        END IF;
    ELSE
        RAISE EXCEPTION 'Not authorized to finalize APAR in status %', v_rep.status;
    END IF;

    UPDATE public.apar_reports
       SET status = 'FINALIZED',
           finalized_at = now(),
           updated_at = now()
     WHERE id = p_report_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.apar_finalize(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_finalize(uuid) TO authenticated, service_role;
