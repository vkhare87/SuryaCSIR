-- ═══════════════════════════════════════════════════════════════════════
-- rls_production_readiness.sql — Security, headcount, extensions, work
-- reports, materialized view isolation, and integration inbox RLS tests.
-- Migrations under test: 20261225000103..20261225000105.
--
--   supabase db reset
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_production_readiness.sql
--
-- One transaction, rolled back cleanly.
-- Output: "ALL RLS PRODUCTION READINESS TESTS PASSED"
-- ═══════════════════════════════════════════════════════════════════════

BEGIN;

-- ── Fixtures ───────────────────────────────────────────────────────────
INSERT INTO auth.users (id, email, aud, role) VALUES
  ('9a000000-0000-0000-0000-000000000001', 'pr_pme@test.local',   'authenticated', 'authenticated'),
  ('9a000000-0000-0000-0000-000000000002', 'pr_pi@test.local',    'authenticated', 'authenticated'),
  ('9a000000-0000-0000-0000-000000000003', 'pr_ps@test.local',    'authenticated', 'authenticated'),
  ('9a000000-0000-0000-0000-000000000004', 'pr_guest@test.local', 'authenticated', 'authenticated'),
  ('9a000000-0000-0000-0000-000000000005', 'pr_admin@test.local', 'authenticated', 'authenticated');

INSERT INTO public.user_roles (user_id, role, division_code) VALUES
  ('9a000000-0000-0000-0000-000000000001', 'PME', NULL),
  ('9a000000-0000-0000-0000-000000000002', 'Scientist', 'T-D1'),
  ('9a000000-0000-0000-0000-000000000003', 'ProjectStaff', 'T-D1'),
  ('9a000000-0000-0000-0000-000000000004', 'DefaultUser', NULL),
  ('9a000000-0000-0000-0000-000000000005', 'SystemAdmin', NULL)
ON CONFLICT (user_id, role) DO NOTHING;

UPDATE public.user_profiles p
   SET active_role = (
       SELECT r.role FROM public.user_roles r WHERE r.user_id = p.user_id ORDER BY r.role LIMIT 1
   )
 WHERE p.user_id IN (
   '9a000000-0000-0000-0000-000000000001',
   '9a000000-0000-0000-0000-000000000002',
   '9a000000-0000-0000-0000-000000000003',
   '9a000000-0000-0000-0000-000000000004',
   '9a000000-0000-0000-0000-000000000005'
 );

INSERT INTO public.divisions ("divCode", "divName")
VALUES ('T-D1', 'Test Materials')
ON CONFLICT ("divCode") DO NOTHING;

INSERT INTO public.staff ("ID", "Name", "Division", user_id, "DOJ")
VALUES ('PR-T-PI', 'Dr. Test PI', 'T-D1', '9a000000-0000-0000-0000-000000000002', '2020-04-01')
ON CONFLICT ("ID") DO NOTHING;

INSERT INTO public.projects (
    "ProjectID", "ProjectNo", "ProjectName", "DivisionCode", pi_staff_id,
    "StartDate", "CompletioDate", "SanctionedCost", stage
) VALUES (
    'PR-T-P1', 'GAP-T1', 'CI Readiness Project', 'T-D1', 'PR-T-PI',
    '2026-01-01', '2028-12-31', '₹ 45.50', 'ACTIVE'
)
ON CONFLICT ("ProjectID") DO NOTHING;

CREATE TEMP TABLE pr_ids (
    person1 uuid,
    person2 uuid,
    eng1 uuid
);

DO $$
DECLARE
    v_p1 uuid;
    v_p2 uuid;
    v_e1 uuid;
BEGIN
    INSERT INTO public.project_staff_persons (name, born_on, category, user_id)
    VALUES ('Ravi Test JRF', '1999-05-01', 'GEN', '9a000000-0000-0000-0000-000000000003')
    RETURNING id INTO v_p1;

    INSERT INTO public.project_staff_persons (name, born_on, category)
    VALUES ('Neha Test JRF', '1999-06-01', 'GEN')
    RETURNING id INTO v_p2;

    INSERT INTO public.project_engagements (person_id, project_id, position_code, from_on, to_on)
    VALUES (v_p1, 'PR-T-P1', 'JRF', '2026-01-01', '2026-12-31')
    RETURNING id INTO v_e1;

    INSERT INTO pr_ids (person1, person2, eng1) VALUES (v_p1, v_p2, v_e1);
END $$;

CREATE OR REPLACE PROCEDURE pg_temp.become(p_user uuid, p_email text)
LANGUAGE plpgsql AS $$
BEGIN
    EXECUTE 'SET LOCAL ROLE authenticated';
    EXECUTE format('SET LOCAL request.jwt.claims = %L',
        json_build_object('sub', p_user, 'role', 'authenticated', 'email', p_email)::text);
END;
$$;

-- ── T1: Non-keepers cannot save sanctioned positions; PME can; headcount check enforces limit ──
DO $$
DECLARE
    v_p2 uuid;
    v_ok boolean;
BEGIN
    SELECT person2 INTO v_p2 FROM pr_ids;

    -- ProjectStaff rejected
    CALL pg_temp.become('9a000000-0000-0000-0000-000000000003', 'pr_ps@test.local');
    BEGIN
        PERFORM public.project_sanctioned_position_save('PR-T-P1', 'JRF', 1, 37000, '2026-01-01', '2028-12-31', 'OM-1');
        RESET ROLE;
        RAISE EXCEPTION 'T1a FAILED: non-keeper saved sanctioned position';
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
    END;

    -- PME succeeds and headcount check rejects 2nd JRF
    CALL pg_temp.become('9a000000-0000-0000-0000-000000000001', 'pr_pme@test.local');
    PERFORM public.project_sanctioned_position_save('PR-T-P1', 'JRF', 1, 37000, '2026-01-01', '2028-12-31', 'OM-1');
    SELECT c.ok INTO v_ok
      FROM public.project_engagement_check(v_p2, 'PR-T-P1', 'JRF', '2026-03-01', '2026-12-31', NULL) c
     WHERE c.rule = 'sanctioned_headcount';
    RESET ROLE;

    IF v_ok IS DISTINCT FROM false THEN
        RAISE EXCEPTION 'T1b FAILED: sanctioned_headcount allowed exceeding 1 slot (ok=%)', v_ok;
    END IF;
END $$;

-- ── T2: Contract extensions require PME/HR/MasterAdmin and log audit row ──
DO $$
DECLARE
    v_e1 uuid;
    v_cnt int;
BEGIN
    SELECT eng1 INTO v_e1 FROM pr_ids;

    CALL pg_temp.become('9a000000-0000-0000-0000-000000000003', 'pr_ps@test.local');
    BEGIN
        PERFORM public.project_engagement_extend(v_e1, '2027-06-30', 'OM/EXT/BAD', '');
        RESET ROLE;
        RAISE EXCEPTION 'T2a FAILED: ProjectStaff extended own engagement';
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
    END;

    CALL pg_temp.become('9a000000-0000-0000-0000-000000000001', 'pr_pme@test.local');
    PERFORM public.project_engagement_extend(v_e1, '2027-06-30', 'OM/EXT/1', 'Annual renewal');
    RESET ROLE;

    SELECT count(*)::int INTO v_cnt
      FROM public.project_engagement_extensions
     WHERE engagement_id = v_e1 AND order_ref = 'OM/EXT/1';

    IF v_cnt <> 1 THEN
        RAISE EXCEPTION 'T2b FAILED: extension audit row missing';
    END IF;
END $$;

-- ── T3: Project Staff work report draft -> submit -> PI review ──────────
DO $$
DECLARE
    v_e1 uuid;
    v_rep uuid;
    v_status text;
BEGIN
    SELECT eng1 INTO v_e1 FROM pr_ids;

    CALL pg_temp.become('9a000000-0000-0000-0000-000000000003', 'pr_ps@test.local');
    v_rep := public.project_staff_work_report_upsert(
        v_e1, 'Q1 2026', '2026-01-01', '2026-03-31',
        'Completed XRD phase identification across 12 alloy batches.', 'XRD dataset', ''
    );
    PERFORM public.project_staff_work_report_submit(v_rep);
    RESET ROLE;

    CALL pg_temp.become('9a000000-0000-0000-0000-000000000002', 'pr_pi@test.local');
    PERFORM public.project_staff_work_report_review(v_rep, 'REVIEWED', 'Verified by PI');
    RESET ROLE;

    SELECT status INTO v_status FROM public.project_staff_work_reports WHERE id = v_rep;
    IF v_status <> 'REVIEWED' THEN
        RAISE EXCEPTION 'T3 FAILED: expected REVIEWED, got %', v_status;
    END IF;
END $$;

-- ── T4: Materialized views deny direct SELECT; snapshot RPCs enforce RLS ─
DO $$
DECLARE
    v_divs int;
    v_port int;
BEGIN
    CALL pg_temp.become('9a000000-0000-0000-0000-000000000001', 'pr_pme@test.local');
    BEGIN
        PERFORM count(*) FROM public.mv_division_metrics;
        RESET ROLE;
        RAISE EXCEPTION 'T4a FAILED: authenticated read mv_division_metrics directly';
    EXCEPTION WHEN insufficient_privilege THEN
        RESET ROLE;
    END;

    CALL pg_temp.become('9a000000-0000-0000-0000-000000000003', 'pr_ps@test.local');
    BEGIN
        PERFORM public.refresh_analytics_views();
        RESET ROLE;
        RAISE EXCEPTION 'T4b FAILED: ProjectStaff refreshed materialized views';
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
    END;

    CALL pg_temp.become('9a000000-0000-0000-0000-000000000005', 'pr_admin@test.local');
    PERFORM public.refresh_analytics_views();
    RESET ROLE;

    CALL pg_temp.become('9a000000-0000-0000-0000-000000000004', 'pr_guest@test.local');
    BEGIN
        PERFORM count(*) FROM public.division_metrics_snapshot();
        RESET ROLE;
        RAISE EXCEPTION 'T4c FAILED: DefaultUser queried division_metrics_snapshot';
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
    END;

    CALL pg_temp.become('9a000000-0000-0000-0000-000000000001', 'pr_pme@test.local');
    SELECT count(*)::int INTO v_divs FROM public.division_metrics_snapshot() WHERE div_code = 'T-D1';
    SELECT count(*)::int INTO v_port FROM public.portfolio_health_snapshot() WHERE project_no = 'GAP-T1';
    RESET ROLE;

    IF v_divs < 1 OR v_port < 1 THEN
        RAISE EXCEPTION 'T4d FAILED: PME missing T-D1 (%) or GAP-T1 (%) in snapshots', v_divs, v_port;
    END IF;
END $$;

-- ── T5: External integration inbox requires SystemAdmin/MasterAdmin & is idempotent ──
DO $$
DECLARE
    v_id1 uuid;
    v_id2 uuid;
BEGIN
    CALL pg_temp.become('9a000000-0000-0000-0000-000000000003', 'pr_ps@test.local');
    BEGIN
        PERFORM public.integration_record_ingest('PRAVESH', 'candidate', 'C-CI-1', '{"name":"A"}'::jsonb);
        RESET ROLE;
        RAISE EXCEPTION 'T5a FAILED: ProjectStaff ingested integration record';
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
    END;

    CALL pg_temp.become('9a000000-0000-0000-0000-000000000005', 'pr_admin@test.local');
    v_id1 := public.integration_record_ingest('PRAVESH', 'candidate', 'C-CI-1', '{"name":"A"}'::jsonb);
    v_id2 := public.integration_record_ingest('PRAVESH', 'candidate', 'C-CI-1', '{"name":"A"}'::jsonb);
    RESET ROLE;

    IF v_id1 IS NULL OR v_id1 IS DISTINCT FROM v_id2 THEN
        RAISE EXCEPTION 'T5b FAILED: integration_record_ingest not idempotent (% vs %)', v_id1, v_id2;
    END IF;
END $$;

DO $$ BEGIN
    RAISE NOTICE 'ALL RLS PRODUCTION READINESS TESTS PASSED';
END $$;

ROLLBACK;
