-- 20261215000003_analytics_snapshot_rpcs.sql
-- Expose RLS-scoped, multi-lab-scoped read RPCs over mv_division_metrics and mv_portfolio_health
-- while keeping direct SELECT on the materialized views revoked from authenticated/anon.

CREATE OR REPLACE FUNCTION public.division_metrics_snapshot()
RETURNS TABLE (
    div_code text,
    div_name text,
    lab_code text,
    staff_count int,
    active_projects int,
    sanctioned_cost_total numeric,
    phd_count int,
    equipment_count int
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_lab text;
BEGIN
    IF v_caller IS NULL OR NOT public.caller_is_verified() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    v_lab := public.caller_lab_code();

    RETURN QUERY
    SELECT
        m.div_code,
        m.div_name,
        m.lab_code,
        m.staff_count,
        m.active_projects,
        m.sanctioned_cost_total::numeric,
        m.phd_count,
        m.equipment_count
    FROM public.mv_division_metrics m
    WHERE m.lab_code = v_lab
      AND (
          public.caller_sees_all_personnel()
          OR public.caller_is_finance()
          OR public.caller_is_pme()
          OR public.caller_in_division(m.div_code)
      )
    ORDER BY m.div_code;
END;
$$;

REVOKE ALL ON FUNCTION public.division_metrics_snapshot() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.division_metrics_snapshot() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.portfolio_health_snapshot()
RETURNS TABLE (
    project_id text,
    project_no text,
    division_code text,
    stage text,
    sanctioned_cost numeric,
    total_received numeric,
    total_spent numeric,
    milestones_total int,
    milestones_achieved int,
    active_engagements int
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_lab text;
BEGIN
    IF v_caller IS NULL OR NOT public.caller_is_verified() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    v_lab := public.caller_lab_code();

    RETURN QUERY
    SELECT
        m.project_id,
        m.project_no,
        m.division_code,
        m.stage,
        m.sanctioned_cost::numeric,
        m.total_received::numeric,
        m.total_spent::numeric,
        m.milestones_total,
        m.milestones_achieved,
        m.active_engagements
    FROM public.mv_portfolio_health m
    WHERE EXISTS (
        SELECT 1
          FROM public.divisions d
         WHERE d."divCode" = m.division_code
           AND d.lab_code = v_lab
    )
      AND (
          public.caller_sees_all_personnel()
          OR public.caller_is_finance()
          OR public.caller_is_pme()
          OR public.caller_in_division(m.division_code)
      )
    ORDER BY m.project_no NULLS LAST, m.project_id;
END;
$$;

REVOKE ALL ON FUNCTION public.portfolio_health_snapshot() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.portfolio_health_snapshot() TO authenticated, service_role;
