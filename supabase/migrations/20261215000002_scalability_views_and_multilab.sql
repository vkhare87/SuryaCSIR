-- 20261215000002_scalability_views_and_multilab.sql
-- Phase 4 scalability & multi-lab tenant readiness:
--   1. Add lab_code column to divisions & user_roles (default 'AMPRI')
--   2. Add caller_lab_code() helper
--   3. Create mv_division_metrics and mv_portfolio_health materialized views with unique indexes
--   4. Revoke direct authenticated/anon access on materialized views (prevent RLS bypass)
--   5. Add refresh_analytics_views() SECURITY DEFINER RPC for CONCURRENTLY refresh

-- ── 1. Multi-lab tenant columns ─────────────────────────────────────────────

ALTER TABLE public.divisions
    ADD COLUMN IF NOT EXISTS lab_code text NOT NULL DEFAULT 'AMPRI';

ALTER TABLE public.user_roles
    ADD COLUMN IF NOT EXISTS lab_code text NOT NULL DEFAULT 'AMPRI';

CREATE INDEX IF NOT EXISTS divisions_lab_code_idx ON public.divisions (lab_code);
CREATE INDEX IF NOT EXISTS user_roles_lab_code_idx ON public.user_roles (user_id, lab_code);

-- ── 2. caller_lab_code() ────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.caller_lab_code()
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_lab text;
BEGIN
    IF v_caller IS NULL THEN
        RETURN 'AMPRI';
    END IF;

    SELECT ur.lab_code
      INTO v_lab
      FROM public.user_roles ur
      LEFT JOIN public.user_profiles up ON up.user_id = ur.user_id
     WHERE ur.user_id = v_caller
     ORDER BY (ur.role = up.active_role) DESC NULLS LAST, ur.role ASC
     LIMIT 1;

    RETURN COALESCE(NULLIF(btrim(v_lab), ''), 'AMPRI');
END;
$$;

REVOKE ALL ON FUNCTION public.caller_lab_code() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.caller_lab_code() TO authenticated, service_role;

-- ── 3. Materialized executive views ─────────────────────────────────────────

CREATE MATERIALIZED VIEW IF NOT EXISTS public.mv_division_metrics AS
SELECT
    d."divCode" AS div_code,
    d."divName" AS div_name,
    d.lab_code,
    (SELECT count(*)::int FROM public.staff s WHERE s."Division" = d."divCode") AS staff_count,
    (
        SELECT count(*)::int
          FROM public.projects p
         WHERE p."DivisionCode" = d."divCode"
           AND (
               COALESCE(p.stage, '') IN ('SANCTIONED', 'ACTIVE', 'ON_HOLD', 'CLOSING')
               OR (p.stage IS NULL AND lower(COALESCE(p."ProjectStatus", '')) IN ('ongoing', 'active', 'running'))
           )
    ) AS active_projects,
    (
        SELECT COALESCE(sum(p.sanctioned_cost), 0)
          FROM public.projects p
         WHERE p."DivisionCode" = d."divCode"
    ) AS sanctioned_cost_total,
    (SELECT count(*)::int FROM public.phd_students ph WHERE ph."DivisionCode" = d."divCode") AS phd_count,
    (SELECT count(*)::int FROM public.equipment eq WHERE eq."Division" = d."divCode") AS equipment_count
FROM public.divisions d;

CREATE UNIQUE INDEX IF NOT EXISTS mv_division_metrics_div_code_uidx
    ON public.mv_division_metrics (div_code);

CREATE MATERIALIZED VIEW IF NOT EXISTS public.mv_portfolio_health AS
SELECT
    p."ProjectID" AS project_id,
    p."ProjectNo" AS project_no,
    p."DivisionCode" AS division_code,
    p.stage,
    COALESCE(p.sanctioned_cost, 0) AS sanctioned_cost,
    (SELECT COALESCE(sum(r.amount), 0) FROM public.project_fund_receipts r WHERE r.project_id = p."ProjectID") AS total_received,
    (SELECT COALESCE(sum(e.amount), 0) FROM public.project_expenditure e WHERE e.project_id = p."ProjectID") AS total_spent,
    (SELECT count(*)::int FROM public.project_milestones m WHERE m.project_id = p."ProjectID" AND m.status <> 'DROPPED') AS milestones_total,
    (SELECT count(*)::int FROM public.project_milestones m WHERE m.project_id = p."ProjectID" AND m.status = 'ACHIEVED') AS milestones_achieved,
    (
        SELECT count(*)::int
          FROM public.project_engagements pe
         WHERE pe.project_id = p."ProjectID"
           AND pe.to_on >= CURRENT_DATE
    ) AS active_engagements
FROM public.projects p;

CREATE UNIQUE INDEX IF NOT EXISTS mv_portfolio_health_project_id_uidx
    ON public.mv_portfolio_health (project_id);

-- Materialized views do not support RLS directly: keep direct client reads revoked.
REVOKE ALL ON public.mv_division_metrics FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.mv_portfolio_health FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mv_division_metrics TO service_role;
GRANT SELECT ON public.mv_portfolio_health TO service_role;

-- ── 4. refresh_analytics_views() ────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.refresh_analytics_views()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_role text := COALESCE(auth.role(), '');
BEGIN
    IF v_role NOT IN ('service_role', 'postgres', 'supabase_admin')
       AND NOT (public.caller_has_role('MasterAdmin') OR public.caller_has_role('SystemAdmin')) THEN
        RAISE EXCEPTION 'Not authorized to refresh analytics views';
    END IF;

    REFRESH MATERIALIZED VIEW CONCURRENTLY public.mv_division_metrics;
    REFRESH MATERIALIZED VIEW CONCURRENTLY public.mv_portfolio_health;
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_analytics_views() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refresh_analytics_views() TO authenticated, service_role;
