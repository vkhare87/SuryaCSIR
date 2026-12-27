-- 20261228000001_apar_technical_support_schema.sql
-- Waves A1-A5 — Technical & Support Staff APAR (Group III, Group II, Group I)
-- Workflow: Employee (DRAFT) -> Reporting Officer(s) (30d SLA, NO auto-escalation)
--           -> Reviewing Officer -> [Head of Lab on diff of opinion] -> Communicated
--           -> [4-week Representation] -> Finalized.
--
-- Reuses public.appraisal_cycles, public.staff, public.csir_rules, and public.my_decisions().
-- Enforces CSIR Note III behavioral aspects confidentiality inside apar_get_report_bundle().

-- ── 1. CSIR APAR Rules ──────────────────────────────────────────────────────

INSERT INTO public.csir_rules (rule_key, value, unit, effective_from, source_ref, verified, note, created_by)
VALUES
    ('apar.ro_window_days', '30'::jsonb, 'days', '2025-04-01'::date,
     'CSIR APAR Guidelines (Group I, II & III)', false,
     'Default Reporting Officer marking window; manual progression only (no auto-escalation).', NULL),
    ('apar.revo_window_days', '30'::jsonb, 'days', '2025-04-01'::date,
     'CSIR APAR Guidelines (Group I, II & III)', false,
     'Default Reviewing Officer marking window.', NULL),
    ('apar.representation_window_days', '28'::jsonb, 'days', '2025-04-01'::date,
     'CSIR APAR Note 1 (4-week representation window)', false,
     'Days after communication for employee to submit a written representation.', NULL),
    ('apar.seven_point_scale',
     '{"OUTSTANDING":100,"EXCELLENT":90,"VERY_GOOD":75,"GOOD":60,"SATISFACTORY":50,"FAIR":35,"POOR":20}'::jsonb,
     'marks', '2025-04-01'::date,
     'CSIR APAR Seven Point Grade Scale', false,
     'Maps 7-point grade codes to marks out of 100 (apportioned x 0.75 for Performance).', NULL)
ON CONFLICT (rule_key, effective_from) DO NOTHING;

-- ── 2. Private storage bucket for signed APAR scans ─────────────────────────

INSERT INTO storage.buckets (id, name, public)
VALUES ('apar-documents', 'apar-documents', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "apar_docs_storage_select" ON storage.objects;
CREATE POLICY "apar_docs_storage_select" ON storage.objects
    FOR SELECT TO authenticated
    USING (bucket_id = 'apar-documents'::text AND public.caller_is_verified());

DROP POLICY IF EXISTS "apar_docs_storage_insert" ON storage.objects;
CREATE POLICY "apar_docs_storage_insert" ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'apar-documents'::text AND public.caller_is_verified());

DROP POLICY IF EXISTS "apar_docs_storage_update" ON storage.objects;
CREATE POLICY "apar_docs_storage_update" ON storage.objects
    FOR UPDATE TO authenticated
    USING (bucket_id = 'apar-documents'::text AND public.caller_is_verified())
    WITH CHECK (bucket_id = 'apar-documents'::text AND public.caller_is_verified());

DROP POLICY IF EXISTS "apar_docs_storage_delete" ON storage.objects;
CREATE POLICY "apar_docs_storage_delete" ON storage.objects
    FOR DELETE TO authenticated
    USING (
        bucket_id = 'apar-documents'::text
        AND (public.caller_has_role('HRAdmin'::text) OR public.caller_has_role('MasterAdmin'::text))
    );

-- ── 3. Tables ───────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.apar_officer_mappings (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    cycle_id uuid NOT NULL REFERENCES public.appraisal_cycles(id) ON DELETE CASCADE,
    staff_id text NOT NULL REFERENCES public.staff("ID") ON DELETE CASCADE,
    employee_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    cadre_group text NOT NULL CHECK (cadre_group = ANY (ARRAY['GROUP_III'::text, 'GROUP_II'::text, 'GROUP_I'::text])),
    reviewing_officer_staff_id text REFERENCES public.staff("ID") ON DELETE SET NULL,
    reviewing_officer_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    part1_verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    part1_verified_at timestamptz,
    notes text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (cycle_id, staff_id)
);

CREATE TABLE IF NOT EXISTS public.apar_reporting_officers (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    mapping_id uuid NOT NULL REFERENCES public.apar_officer_mappings(id) ON DELETE CASCADE,
    ro_staff_id text NOT NULL REFERENCES public.staff("ID") ON DELETE CASCADE,
    ro_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    period_from date,
    period_to date,
    is_primary boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (mapping_id, ro_staff_id)
);

CREATE TABLE IF NOT EXISTS public.apar_reports (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    cycle_id uuid NOT NULL REFERENCES public.appraisal_cycles(id) ON DELETE CASCADE,
    mapping_id uuid REFERENCES public.apar_officer_mappings(id) ON DELETE SET NULL,
    staff_id text NOT NULL REFERENCES public.staff("ID") ON DELETE CASCADE,
    employee_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    cadre_group text NOT NULL CHECK (cadre_group = ANY (ARRAY['GROUP_III'::text, 'GROUP_II'::text, 'GROUP_I'::text])),
    period_from date,
    period_to date,
    status text NOT NULL DEFAULT 'DRAFT' CHECK (status = ANY (ARRAY[
        'DRAFT'::text, 'SUBMITTED_TO_RO'::text, 'SUBMITTED_TO_REVO'::text,
        'HEAD_OF_LAB_REVIEW'::text, 'REVIEWED_PENDING_DISCLOSURE'::text,
        'COMMUNICATED'::text, 'REPRESENTATION_FILED'::text, 'FINALIZED'::text
    ])),
    part1_verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    part1_verified_at timestamptz,
    submitted_at timestamptz,
    ro_due_at timestamptz,
    ro_completed_at timestamptz,
    revo_due_at timestamptz,
    revo_completed_at timestamptz,
    communicated_at timestamptz,
    representation_due_at timestamptz,
    finalized_at timestamptz,
    signed_pdf_path text,
    difference_of_opinion boolean NOT NULL DEFAULT false,
    ro_performance_marks_75 numeric(5,2),
    ro_behavioral_marks_25 numeric(5,2),
    ro_total_100 numeric(5,2),
    ro_grade_code text,
    revo_performance_marks_75 numeric(5,2),
    revo_behavioral_marks_25 numeric(5,2),
    revo_total_100 numeric(5,2),
    revo_grade_code text,
    final_performance_marks_75 numeric(5,2),
    final_behavioral_marks_25 numeric(5,2),
    final_total_100 numeric(5,2),
    final_grade_code text,
    head_remarks text,
    head_decided_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    head_decided_at timestamptz,
    created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (cycle_id, staff_id)
);

CREATE TABLE IF NOT EXISTS public.apar_sections (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    report_id uuid NOT NULL REFERENCES public.apar_reports(id) ON DELETE CASCADE,
    section_key text NOT NULL,
    data jsonb NOT NULL DEFAULT '{}'::jsonb,
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (report_id, section_key)
);

CREATE TABLE IF NOT EXISTS public.apar_ro_appraisals (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    report_id uuid NOT NULL REFERENCES public.apar_reports(id) ON DELETE CASCADE,
    ro_staff_id text NOT NULL REFERENCES public.staff("ID") ON DELETE CASCADE,
    ro_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    ro_name text NOT NULL DEFAULT '',
    ro_designation text NOT NULL DEFAULT '',
    status text NOT NULL DEFAULT 'PENDING' CHECK (status = ANY (ARRAY['PENDING'::text, 'DRAFT'::text, 'SUBMITTED'::text])),
    work_assigned_summary text NOT NULL DEFAULT '',
    work_completed_summary text NOT NULL DEFAULT '',
    distinguished_service_remarks text NOT NULL DEFAULT '',
    task_remarks jsonb NOT NULL DEFAULT '{}'::jsonb,
    key_strengths text NOT NULL DEFAULT '',
    areas_of_development text NOT NULL DEFAULT '',
    critical_appraisal text NOT NULL DEFAULT '',
    grade_code text CHECK (grade_code IS NULL OR grade_code = ANY (ARRAY[
        'OUTSTANDING'::text, 'EXCELLENT'::text, 'VERY_GOOD'::text, 'GOOD'::text,
        'SATISFACTORY'::text, 'FAIR'::text, 'POOR'::text
    ])),
    grade_marks_100 numeric(5,2),
    performance_marks_75 numeric(5,2),
    behavioral_scores jsonb NOT NULL DEFAULT '{}'::jsonb,
    behavioral_total_25 numeric(5,2),
    total_marks_100 numeric(5,2),
    has_poor_behavioral boolean NOT NULL DEFAULT false,
    integrity_status text NOT NULL DEFAULT 'IMPECCABLE' CHECK (integrity_status = ANY (ARRAY[
        'IMPECCABLE'::text, 'NOT_WATCHED'::text, 'TO_BE_MONITORED'::text
    ])),
    integrity_remarks text NOT NULL DEFAULT '',
    pen_picture text NOT NULL DEFAULT '',
    submitted_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (report_id, ro_staff_id)
);

CREATE TABLE IF NOT EXISTS public.apar_revo_appraisals (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    report_id uuid NOT NULL UNIQUE REFERENCES public.apar_reports(id) ON DELETE CASCADE,
    revo_staff_id text REFERENCES public.staff("ID") ON DELETE SET NULL,
    revo_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    revo_name text NOT NULL DEFAULT '',
    revo_designation text NOT NULL DEFAULT '',
    status text NOT NULL DEFAULT 'PENDING' CHECK (status = ANY (ARRAY['PENDING'::text, 'DRAFT'::text, 'SUBMITTED'::text])),
    agrees_with_ro boolean NOT NULL DEFAULT true,
    exceptions_remarks text NOT NULL DEFAULT '',
    task_remarks jsonb NOT NULL DEFAULT '{}'::jsonb,
    distinguished_service_remarks text NOT NULL DEFAULT '',
    key_strengths text NOT NULL DEFAULT '',
    areas_of_development text NOT NULL DEFAULT '',
    grade_code text CHECK (grade_code IS NULL OR grade_code = ANY (ARRAY[
        'OUTSTANDING'::text, 'EXCELLENT'::text, 'VERY_GOOD'::text, 'GOOD'::text,
        'SATISFACTORY'::text, 'FAIR'::text, 'POOR'::text
    ])),
    grade_marks_100 numeric(5,2),
    performance_marks_75 numeric(5,2),
    behavioral_scores jsonb NOT NULL DEFAULT '{}'::jsonb,
    behavioral_total_25 numeric(5,2),
    total_marks_100 numeric(5,2),
    has_poor_behavioral boolean NOT NULL DEFAULT false,
    integrity_status text NOT NULL DEFAULT 'IMPECCABLE' CHECK (integrity_status = ANY (ARRAY[
        'IMPECCABLE'::text, 'NOT_WATCHED'::text, 'TO_BE_MONITORED'::text
    ])),
    integrity_remarks text NOT NULL DEFAULT '',
    pen_picture text NOT NULL DEFAULT '',
    submitted_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.apar_representations (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    report_id uuid NOT NULL REFERENCES public.apar_reports(id) ON DELETE CASCADE,
    employee_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    grounds text NOT NULL CHECK (length(btrim(grounds)) >= 10),
    status text NOT NULL DEFAULT 'PENDING' CHECK (status = ANY (ARRAY['PENDING'::text, 'RESOLVED'::text])),
    decision_notes text,
    revised_grade_code text,
    revised_total_100 numeric(5,2),
    decided_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    decided_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS apar_mappings_cycle_idx ON public.apar_officer_mappings (cycle_id);
CREATE INDEX IF NOT EXISTS apar_ro_map_idx ON public.apar_reporting_officers (mapping_id);
CREATE INDEX IF NOT EXISTS apar_reports_cycle_idx ON public.apar_reports (cycle_id, status);
CREATE INDEX IF NOT EXISTS apar_reports_emp_idx ON public.apar_reports (employee_user_id);
CREATE INDEX IF NOT EXISTS apar_ro_user_idx ON public.apar_ro_appraisals (ro_user_id, status);
CREATE INDEX IF NOT EXISTS apar_revo_user_idx ON public.apar_revo_appraisals (revo_user_id, status);
CREATE INDEX IF NOT EXISTS apar_sections_report_idx ON public.apar_sections (report_id);
CREATE INDEX IF NOT EXISTS apar_reps_report_idx ON public.apar_representations (report_id);

-- ── 4. Pure scoring helpers (SECURITY INVOKER) ──────────────────────────────

CREATE OR REPLACE FUNCTION public.apar_grade_to_marks(p_grade text)
RETURNS numeric
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
    v_code text := upper(btrim(coalesce(p_grade, '')));
    v_scale jsonb;
    v_val numeric;
BEGIN
    BEGIN
        v_scale := public.csir_rule('apar.seven_point_scale');
        v_val := (v_scale ->> v_code)::numeric;
    EXCEPTION WHEN OTHERS THEN
        v_val := NULL;
    END;
    IF v_val IS NOT NULL THEN
        RETURN v_val;
    END IF;
    RETURN CASE v_code
        WHEN 'OUTSTANDING' THEN 100
        WHEN 'EXCELLENT' THEN 90
        WHEN 'VERY_GOOD' THEN 75
        WHEN 'GOOD' THEN 60
        WHEN 'SATISFACTORY' THEN 50
        WHEN 'FAIR' THEN 35
        WHEN 'POOR' THEN 20
        ELSE NULL
    END;
END;
$$;

CREATE OR REPLACE FUNCTION public.apar_marks_to_grade(p_marks numeric)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
    SELECT CASE
        WHEN p_marks IS NULL THEN NULL
        WHEN p_marks >= 95 THEN 'OUTSTANDING'
        WHEN p_marks >= 82.5 THEN 'EXCELLENT'
        WHEN p_marks >= 67.5 THEN 'VERY_GOOD'
        WHEN p_marks >= 55 THEN 'GOOD'
        WHEN p_marks >= 42.5 THEN 'SATISFACTORY'
        WHEN p_marks >= 27.5 THEN 'FAIR'
        ELSE 'POOR'
    END;
$$;

CREATE OR REPLACE FUNCTION public.apar_detect_cadre(p_group text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
    SELECT CASE
        WHEN coalesce(p_group, '') ~* 'group[- ]*iii(\y|\(|$)' OR coalesce(p_group, '') ~* '^iii(\y|\()' THEN 'GROUP_III'
        WHEN coalesce(p_group, '') ~* 'group[- ]*ii(\y|\(|$)' OR coalesce(p_group, '') ~* '^ii(\y|\()' THEN 'GROUP_II'
        WHEN coalesce(p_group, '') ~* 'group[- ]*i(\y|\(|$)' OR coalesce(p_group, '') ~* '^i(\y|\()' THEN 'GROUP_I'
        ELSE NULL
    END;
$$;

-- Helper returning TRUE if caller is mapped as RO on p_report_id (avoids RLS recursion)
CREATE OR REPLACE FUNCTION public.apar_caller_is_ro(p_report_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.apar_ro_appraisals a
         WHERE a.report_id = p_report_id AND a.ro_user_id = auth.uid()
    );
$$;

CREATE OR REPLACE FUNCTION public.apar_caller_is_revo(p_report_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.apar_revo_appraisals a
         WHERE a.report_id = p_report_id AND a.revo_user_id = auth.uid()
    );
$$;

REVOKE ALL ON FUNCTION public.apar_caller_is_ro(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_caller_is_ro(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.apar_caller_is_revo(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_caller_is_revo(uuid) TO authenticated, service_role;

-- ── 5. RLS & Audit Triggers ─────────────────────────────────────────────────

ALTER TABLE public.apar_officer_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.apar_reporting_officers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.apar_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.apar_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.apar_ro_appraisals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.apar_revo_appraisals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.apar_representations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
    public.apar_officer_mappings,
    public.apar_reporting_officers,
    public.apar_reports,
    public.apar_sections,
    public.apar_ro_appraisals,
    public.apar_revo_appraisals,
    public.apar_representations
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE
    public.apar_officer_mappings,
    public.apar_reporting_officers,
    public.apar_reports,
    public.apar_sections,
    public.apar_ro_appraisals,
    public.apar_revo_appraisals,
    public.apar_representations
TO authenticated;

GRANT ALL ON TABLE
    public.apar_officer_mappings,
    public.apar_reporting_officers,
    public.apar_reports,
    public.apar_sections,
    public.apar_ro_appraisals,
    public.apar_revo_appraisals,
    public.apar_representations
TO service_role;

DROP POLICY IF EXISTS apar_mappings_select ON public.apar_officer_mappings;
CREATE POLICY apar_mappings_select ON public.apar_officer_mappings FOR SELECT TO authenticated
    USING (
        public.has_any_role(ARRAY['HRAdmin', 'Director', 'MasterAdmin'])
        OR employee_user_id = (SELECT auth.uid())
        OR reviewing_officer_user_id = (SELECT auth.uid())
        OR EXISTS (SELECT 1 FROM public.apar_reporting_officers ro WHERE ro.mapping_id = apar_officer_mappings.id AND ro.ro_user_id = (SELECT auth.uid()))
    );

DROP POLICY IF EXISTS apar_ro_map_select ON public.apar_reporting_officers;
CREATE POLICY apar_ro_map_select ON public.apar_reporting_officers FOR SELECT TO authenticated
    USING (
        public.has_any_role(ARRAY['HRAdmin', 'Director', 'MasterAdmin'])
        OR ro_user_id = (SELECT auth.uid())
        OR EXISTS (SELECT 1 FROM public.apar_officer_mappings m WHERE m.id = apar_reporting_officers.mapping_id AND (m.employee_user_id = (SELECT auth.uid()) OR m.reviewing_officer_user_id = (SELECT auth.uid())))
    );

DROP POLICY IF EXISTS apar_reports_select ON public.apar_reports;
CREATE POLICY apar_reports_select ON public.apar_reports FOR SELECT TO authenticated
    USING (
        public.has_any_role(ARRAY['HRAdmin', 'Director', 'MasterAdmin'])
        OR employee_user_id = (SELECT auth.uid())
        OR public.apar_caller_is_ro(id)
        OR (status <> 'DRAFT' AND status <> 'SUBMITTED_TO_RO' AND public.apar_caller_is_revo(id))
    );

DROP POLICY IF EXISTS apar_sections_select ON public.apar_sections;
CREATE POLICY apar_sections_select ON public.apar_sections FOR SELECT TO authenticated
    USING (
        EXISTS (SELECT 1 FROM public.apar_reports r WHERE r.id = apar_sections.report_id)
    );

-- Employees NEVER directly select raw RO/RevO appraisal tables (Note III confidentiality).
DROP POLICY IF EXISTS apar_ro_appraisals_select ON public.apar_ro_appraisals;
CREATE POLICY apar_ro_appraisals_select ON public.apar_ro_appraisals FOR SELECT TO authenticated
    USING (
        public.has_any_role(ARRAY['HRAdmin', 'Director', 'MasterAdmin'])
        OR ro_user_id = (SELECT auth.uid())
        OR EXISTS (
            SELECT 1 FROM public.apar_reports r
             WHERE r.id = apar_ro_appraisals.report_id
               AND r.status NOT IN ('DRAFT', 'SUBMITTED_TO_RO')
               AND public.apar_caller_is_revo(r.id)
        )
    );

DROP POLICY IF EXISTS apar_revo_appraisals_select ON public.apar_revo_appraisals;
CREATE POLICY apar_revo_appraisals_select ON public.apar_revo_appraisals FOR SELECT TO authenticated
    USING (
        public.has_any_role(ARRAY['HRAdmin', 'Director', 'MasterAdmin'])
        OR revo_user_id = (SELECT auth.uid())
    );

DROP POLICY IF EXISTS apar_reps_select ON public.apar_representations;
CREATE POLICY apar_reps_select ON public.apar_representations FOR SELECT TO authenticated
    USING (
        public.has_any_role(ARRAY['HRAdmin', 'Director', 'MasterAdmin'])
        OR employee_user_id = (SELECT auth.uid())
    );

DROP TRIGGER IF EXISTS trg_apar_mappings_updated_at ON public.apar_officer_mappings;
CREATE TRIGGER trg_apar_mappings_updated_at BEFORE UPDATE ON public.apar_officer_mappings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_apar_reports_updated_at ON public.apar_reports;
CREATE TRIGGER trg_apar_reports_updated_at BEFORE UPDATE ON public.apar_reports FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_apar_sections_updated_at ON public.apar_sections;
CREATE TRIGGER trg_apar_sections_updated_at BEFORE UPDATE ON public.apar_sections FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_apar_ro_updated_at ON public.apar_ro_appraisals;
CREATE TRIGGER trg_apar_ro_updated_at BEFORE UPDATE ON public.apar_ro_appraisals FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_apar_revo_updated_at ON public.apar_revo_appraisals;
CREATE TRIGGER trg_apar_revo_updated_at BEFORE UPDATE ON public.apar_revo_appraisals FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_apar_reps_updated_at ON public.apar_representations;
CREATE TRIGGER trg_apar_reps_updated_at BEFORE UPDATE ON public.apar_representations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_audit_apar_mappings ON public.apar_officer_mappings;
CREATE TRIGGER trg_audit_apar_mappings AFTER INSERT OR UPDATE OR DELETE ON public.apar_officer_mappings FOR EACH ROW EXECUTE FUNCTION public.platform_audit_row('id');
DROP TRIGGER IF EXISTS trg_audit_apar_reports ON public.apar_reports;
CREATE TRIGGER trg_audit_apar_reports AFTER INSERT OR UPDATE OR DELETE ON public.apar_reports FOR EACH ROW EXECUTE FUNCTION public.platform_audit_row('id');
DROP TRIGGER IF EXISTS trg_audit_apar_ro ON public.apar_ro_appraisals;
CREATE TRIGGER trg_audit_apar_ro AFTER INSERT OR UPDATE OR DELETE ON public.apar_ro_appraisals FOR EACH ROW EXECUTE FUNCTION public.platform_audit_row('id');
DROP TRIGGER IF EXISTS trg_audit_apar_revo ON public.apar_revo_appraisals;
CREATE TRIGGER trg_audit_apar_revo AFTER INSERT OR UPDATE OR DELETE ON public.apar_revo_appraisals FOR EACH ROW EXECUTE FUNCTION public.platform_audit_row('id');
DROP TRIGGER IF EXISTS trg_audit_apar_reps ON public.apar_representations;
CREATE TRIGGER trg_audit_apar_reps AFTER INSERT OR UPDATE OR DELETE ON public.apar_representations FOR EACH ROW EXECUTE FUNCTION public.platform_audit_row('id');

-- ── 6. SECURITY DEFINER RPCs ────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.apar_bulk_initialize_mappings(p_cycle_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_rec record;
    v_cadre text;
    v_ro_id text;
    v_ro_user uuid;
    v_revo_id text;
    v_revo_user uuid;
    v_map_id uuid;
    v_count integer := 0;
BEGIN
    IF v_caller IS NULL OR NOT public.has_any_role(ARRAY['HRAdmin', 'Director', 'MasterAdmin']) THEN
        RAISE EXCEPTION 'Only HRAdmin, Director, or MasterAdmin may initialize APAR mappings';
    END IF;

    FOR v_rec IN SELECT * FROM public.staff LOOP
        v_cadre := public.apar_detect_cadre(v_rec."Group");
        IF v_cadre IS NULL THEN
            CONTINUE;
        END IF;

        v_ro_id := NULLIF(btrim(coalesce(v_rec."ReportingID", '')), '');
        v_ro_user := NULL;
        v_revo_id := NULL;
        v_revo_user := NULL;

        IF v_ro_id IS NOT NULL AND v_ro_id <> v_rec."ID" THEN
            SELECT s.user_id, NULLIF(btrim(coalesce(s."ReportingID", '')), '')
              INTO v_ro_user, v_revo_id
              FROM public.staff s WHERE s."ID" = v_ro_id;
            IF NOT FOUND THEN
                v_ro_id := NULL;
                v_revo_id := NULL;
            END IF;
        ELSE
            v_ro_id := NULL;
        END IF;

        IF v_revo_id IS NOT NULL AND v_revo_id NOT IN (v_rec."ID", coalesce(v_ro_id, '')) THEN
            SELECT s.user_id INTO v_revo_user FROM public.staff s WHERE s."ID" = v_revo_id;
            IF NOT FOUND THEN v_revo_id := NULL; END IF;
        ELSE
            v_revo_id := NULL;
        END IF;

        INSERT INTO public.apar_officer_mappings (
            cycle_id, staff_id, employee_user_id, cadre_group,
            reviewing_officer_staff_id, reviewing_officer_user_id
        ) VALUES (
            p_cycle_id, v_rec."ID", v_rec.user_id, v_cadre,
            v_revo_id, v_revo_user
        )
        ON CONFLICT (cycle_id, staff_id) DO NOTHING
        RETURNING id INTO v_map_id;

        IF v_map_id IS NOT NULL THEN
            v_count := v_count + 1;
            IF v_ro_id IS NOT NULL THEN
                INSERT INTO public.apar_reporting_officers (mapping_id, ro_staff_id, ro_user_id, is_primary)
                VALUES (v_map_id, v_ro_id, v_ro_user, true)
                ON CONFLICT (mapping_id, ro_staff_id) DO NOTHING;
            END IF;
        END IF;
    END LOOP;

    RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.apar_mapping_save(
    p_cycle_id uuid,
    p_staff_id text,
    p_cadre_group text,
    p_revo_staff_id text,
    p_ro_staff_ids text[],
    p_notes text DEFAULT ''
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_emp_user uuid;
    v_revo_id text := NULLIF(btrim(coalesce(p_revo_staff_id, '')), '');
    v_revo_user uuid;
    v_revo_name text := '';
    v_revo_desig text := '';
    v_map_id uuid;
    v_ro_id text;
    v_ro_user uuid;
    v_ro_name text;
    v_ro_desig text;
    v_idx integer := 0;
    v_report_id uuid;
    v_report_status text;
BEGIN
    IF v_caller IS NULL OR NOT public.has_any_role(ARRAY['HRAdmin', 'Director', 'MasterAdmin']) THEN
        RAISE EXCEPTION 'Only HRAdmin, Director, or MasterAdmin may edit APAR officer mappings';
    END IF;
    IF p_cadre_group NOT IN ('GROUP_III', 'GROUP_II', 'GROUP_I') THEN
        RAISE EXCEPTION 'Invalid cadre group: %', p_cadre_group;
    END IF;

    SELECT user_id INTO v_emp_user FROM public.staff WHERE "ID" = p_staff_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Staff ID % not found', p_staff_id; END IF;

    IF v_revo_id IS NOT NULL THEN
        IF v_revo_id = p_staff_id THEN
            RAISE EXCEPTION 'Employee cannot be their own Reviewing Officer';
        END IF;
        SELECT user_id, coalesce("Name", ''), coalesce("Designation", '')
          INTO v_revo_user, v_revo_name, v_revo_desig
          FROM public.staff WHERE "ID" = v_revo_id;
        IF NOT FOUND THEN RAISE EXCEPTION 'Reviewing Officer staff ID % not found', v_revo_id; END IF;
    END IF;

    IF p_ro_staff_ids IS NOT NULL THEN
        FOREACH v_ro_id IN ARRAY p_ro_staff_ids LOOP
            v_ro_id := btrim(coalesce(v_ro_id, ''));
            IF v_ro_id = '' THEN CONTINUE; END IF;
            IF v_ro_id = p_staff_id THEN
                RAISE EXCEPTION 'Employee cannot be their own Reporting Officer';
            END IF;
            IF v_revo_id IS NOT NULL AND v_ro_id = v_revo_id THEN
                RAISE EXCEPTION 'Reporting Officer and Reviewing Officer must be different persons';
            END IF;
        END LOOP;
    END IF;

    INSERT INTO public.apar_officer_mappings (
        cycle_id, staff_id, employee_user_id, cadre_group,
        reviewing_officer_staff_id, reviewing_officer_user_id, notes
    ) VALUES (
        p_cycle_id, p_staff_id, v_emp_user, p_cadre_group,
        v_revo_id, v_revo_user, coalesce(btrim(p_notes), '')
    )
    ON CONFLICT (cycle_id, staff_id) DO UPDATE
       SET employee_user_id = EXCLUDED.employee_user_id,
           cadre_group = EXCLUDED.cadre_group,
           reviewing_officer_staff_id = EXCLUDED.reviewing_officer_staff_id,
           reviewing_officer_user_id = EXCLUDED.reviewing_officer_user_id,
           notes = EXCLUDED.notes,
           updated_at = now()
    RETURNING id INTO v_map_id;

    DELETE FROM public.apar_reporting_officers WHERE mapping_id = v_map_id;
    IF p_ro_staff_ids IS NOT NULL THEN
        FOREACH v_ro_id IN ARRAY p_ro_staff_ids LOOP
            v_ro_id := btrim(coalesce(v_ro_id, ''));
            IF v_ro_id = '' THEN CONTINUE; END IF;
            SELECT user_id INTO v_ro_user FROM public.staff WHERE "ID" = v_ro_id;
            IF NOT FOUND THEN RAISE EXCEPTION 'Reporting Officer staff ID % not found', v_ro_id; END IF;
            v_idx := v_idx + 1;
            INSERT INTO public.apar_reporting_officers (mapping_id, ro_staff_id, ro_user_id, is_primary)
            VALUES (v_map_id, v_ro_id, v_ro_user, v_idx = 1)
            ON CONFLICT (mapping_id, ro_staff_id) DO NOTHING;
        END LOOP;
    END IF;

    -- Sync any existing DRAFT report's RO/RevO rows (and PENDING RevO rows while SUBMITTED_TO_RO)
    SELECT id, status INTO v_report_id, v_report_status
      FROM public.apar_reports
     WHERE cycle_id = p_cycle_id AND staff_id = p_staff_id;

    IF v_report_id IS NOT NULL AND v_report_status IN ('DRAFT', 'SUBMITTED_TO_RO') THEN
        IF v_report_status = 'DRAFT' THEN
            UPDATE public.apar_reports
               SET mapping_id = v_map_id,
                   cadre_group = p_cadre_group,
                   employee_user_id = v_emp_user,
                   updated_at = now()
             WHERE id = v_report_id;

            DELETE FROM public.apar_ro_appraisals WHERE report_id = v_report_id AND status = 'PENDING';
            FOR v_ro_id, v_ro_user IN
                SELECT ro_staff_id, ro_user_id FROM public.apar_reporting_officers WHERE mapping_id = v_map_id
            LOOP
                SELECT coalesce("Name", ''), coalesce("Designation", '') INTO v_ro_name, v_ro_desig
                  FROM public.staff WHERE "ID" = v_ro_id;
                INSERT INTO public.apar_ro_appraisals (report_id, ro_staff_id, ro_user_id, ro_name, ro_designation)
                VALUES (v_report_id, v_ro_id, v_ro_user, v_ro_name, v_ro_desig)
                ON CONFLICT (report_id, ro_staff_id) DO NOTHING;
            END LOOP;
        END IF;

        IF v_revo_id IS NOT NULL THEN
            INSERT INTO public.apar_revo_appraisals (report_id, revo_staff_id, revo_user_id, revo_name, revo_designation)
            VALUES (v_report_id, v_revo_id, v_revo_user, v_revo_name, v_revo_desig)
            ON CONFLICT (report_id) DO UPDATE
               SET revo_staff_id = EXCLUDED.revo_staff_id,
                   revo_user_id = EXCLUDED.revo_user_id,
                   revo_name = EXCLUDED.revo_name,
                   revo_designation = EXCLUDED.revo_designation,
                   updated_at = now()
             WHERE apar_revo_appraisals.status = 'PENDING';
        END IF;
    END IF;

    RETURN v_map_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.apar_report_create_or_get(
    p_cycle_id uuid,
    p_staff_id text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_target_staff text;
    v_staff public.staff%ROWTYPE;
    v_cycle public.appraisal_cycles%ROWTYPE;
    v_map public.apar_officer_mappings%ROWTYPE;
    v_has_map boolean := false;
    v_cadre text;
    v_report_id uuid;
    v_ro_names text;
    v_revo_name text := '';
    v_revo_desig text := '';
    v_ro_rec record;
BEGIN
    IF v_caller IS NULL OR NOT public.caller_is_verified() THEN
        RAISE EXCEPTION 'Verified user session required';
    END IF;

    IF p_staff_id IS NULL OR btrim(p_staff_id) = '' THEN
        SELECT "ID" INTO v_target_staff FROM public.staff WHERE user_id = v_caller LIMIT 1;
        IF v_target_staff IS NULL THEN
            RAISE EXCEPTION 'No staff record is linked to your account';
        END IF;
    ELSE
        v_target_staff := btrim(p_staff_id);
        SELECT * INTO v_staff FROM public.staff WHERE "ID" = v_target_staff;
        IF NOT FOUND THEN RAISE EXCEPTION 'Staff record % not found', v_target_staff; END IF;
        IF v_staff.user_id IS DISTINCT FROM v_caller
           AND NOT public.has_any_role(ARRAY['HRAdmin', 'Director', 'MasterAdmin']) THEN
            RAISE EXCEPTION 'Not authorized to initiate APAR for another employee';
        END IF;
    END IF;

    SELECT id INTO v_report_id
      FROM public.apar_reports
     WHERE cycle_id = p_cycle_id AND staff_id = v_target_staff;
    IF v_report_id IS NOT NULL THEN
        RETURN v_report_id;
    END IF;

    SELECT * INTO v_staff FROM public.staff WHERE "ID" = v_target_staff;
    IF NOT FOUND THEN RAISE EXCEPTION 'Staff record % not found', v_target_staff; END IF;
    SELECT * INTO v_cycle FROM public.appraisal_cycles WHERE id = p_cycle_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Appraisal cycle not found'; END IF;

    SELECT * INTO v_map FROM public.apar_officer_mappings WHERE cycle_id = p_cycle_id AND staff_id = v_target_staff;
    v_has_map := FOUND;

    v_cadre := CASE WHEN v_has_map THEN v_map.cadre_group ELSE coalesce(public.apar_detect_cadre(v_staff."Group"), 'GROUP_III') END;

    INSERT INTO public.apar_reports (
        cycle_id, mapping_id, staff_id, employee_user_id, cadre_group,
        period_from, period_to, status, created_by
    ) VALUES (
        p_cycle_id, CASE WHEN v_has_map THEN v_map.id ELSE NULL END,
        v_target_staff, v_staff.user_id, v_cadre,
        v_cycle.start_date, v_cycle.end_date, 'DRAFT', v_caller
    )
    RETURNING id INTO v_report_id;

    -- Seed RO appraisals from mapping
    IF v_has_map THEN
        FOR v_ro_rec IN
            SELECT ro.ro_staff_id, ro.ro_user_id, coalesce(s."Name", '') AS ro_name, coalesce(s."Designation", '') AS ro_desig
              FROM public.apar_reporting_officers ro
              JOIN public.staff s ON s."ID" = ro.ro_staff_id
             WHERE ro.mapping_id = v_map.id
        LOOP
            INSERT INTO public.apar_ro_appraisals (report_id, ro_staff_id, ro_user_id, ro_name, ro_designation)
            VALUES (v_report_id, v_ro_rec.ro_staff_id, v_ro_rec.ro_user_id, v_ro_rec.ro_name, v_ro_rec.ro_desig)
            ON CONFLICT (report_id, ro_staff_id) DO NOTHING;
        END LOOP;

        IF v_map.reviewing_officer_staff_id IS NOT NULL THEN
            SELECT coalesce("Name", ''), coalesce("Designation", '')
              INTO v_revo_name, v_revo_desig
              FROM public.staff WHERE "ID" = v_map.reviewing_officer_staff_id;
            INSERT INTO public.apar_revo_appraisals (report_id, revo_staff_id, revo_user_id, revo_name, revo_designation)
            VALUES (v_report_id, v_map.reviewing_officer_staff_id, v_map.reviewing_officer_user_id, v_revo_name, v_revo_desig)
            ON CONFLICT (report_id) DO NOTHING;
        END IF;
    END IF;

    SELECT coalesce(string_agg(ro_name, ', '), '') INTO v_ro_names FROM public.apar_ro_appraisals WHERE report_id = v_report_id;

    -- Prefill Part I section from staff directory
    INSERT INTO public.apar_sections (report_id, section_key, data)
    VALUES (
        v_report_id,
        'part1',
        jsonb_build_object(
            'name', coalesce(v_staff."Name", ''),
            'codeNumber', v_staff."ID",
            'dob', coalesce(v_staff."DOB", ''),
            'dojCsir', coalesce(v_staff."DOJ", ''),
            'division', coalesce(v_staff."Division", ''),
            'programme', coalesce(v_staff."CoreArea", ''),
            'designation', coalesce(v_staff."Designation", ''),
            'groupAndGrade', btrim(coalesce(v_staff."Group", '') || ' ' || coalesce(v_staff."Level", '')),
            'doappPresentPost', coalesce(v_staff."DoAPP", ''),
            'dojDivision', coalesce(v_staff."DOJ", ''),
            'reportingOfficers', v_ro_names,
            'reviewingOfficer', v_revo_name,
            'qualifications', CASE
                WHEN coalesce(btrim(v_staff."HighestQualification"), '') <> ''
                THEN jsonb_build_array(jsonb_build_object('degree', v_staff."HighestQualification", 'year', '', 'subject', '', 'specialization', ''))
                ELSE '[]'::jsonb
            END,
            'societies', '[]'::jsonb,
            'leaveRecord', ''
        )
    )
    ON CONFLICT (report_id, section_key) DO NOTHING;

    RETURN v_report_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.apar_part1_verify(p_report_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
BEGIN
    IF v_caller IS NULL OR NOT public.has_any_role(ARRAY['HRAdmin', 'MasterAdmin']) THEN
        RAISE EXCEPTION 'Only HRAdmin or MasterAdmin may verify APAR Part I';
    END IF;
    UPDATE public.apar_reports
       SET part1_verified_by = v_caller,
           part1_verified_at = now(),
           updated_at = now()
     WHERE id = p_report_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'APAR report not found'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.apar_section_save(
    p_report_id uuid,
    p_section_key text,
    p_data jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_rep public.apar_reports%ROWTYPE;
BEGIN
    IF v_caller IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
    SELECT * INTO v_rep FROM public.apar_reports WHERE id = p_report_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'APAR report not found'; END IF;
    IF v_rep.employee_user_id IS DISTINCT FROM v_caller
       AND NOT public.has_any_role(ARRAY['HRAdmin', 'MasterAdmin']) THEN
        RAISE EXCEPTION 'Not authorized to edit this APAR';
    END IF;
    IF v_rep.status <> 'DRAFT' THEN
        RAISE EXCEPTION 'APAR can only be edited while in DRAFT status';
    END IF;

    INSERT INTO public.apar_sections (report_id, section_key, data, updated_at)
    VALUES (p_report_id, btrim(p_section_key), coalesce(p_data, '{}'::jsonb), now())
    ON CONFLICT (report_id, section_key) DO UPDATE
       SET data = EXCLUDED.data,
           updated_at = now();

    UPDATE public.apar_reports SET updated_at = now() WHERE id = p_report_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.apar_attach_signed_pdf(
    p_report_id uuid,
    p_file_path text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_rep public.apar_reports%ROWTYPE;
BEGIN
    IF v_caller IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
    SELECT * INTO v_rep FROM public.apar_reports WHERE id = p_report_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'APAR report not found'; END IF;
    IF v_rep.employee_user_id IS DISTINCT FROM v_caller
       AND NOT public.apar_caller_is_ro(p_report_id)
       AND NOT public.apar_caller_is_revo(p_report_id)
       AND NOT public.has_any_role(ARRAY['HRAdmin', 'Director', 'MasterAdmin']) THEN
        RAISE EXCEPTION 'Not authorized to attach signed PDF to this APAR';
    END IF;

    UPDATE public.apar_reports
       SET signed_pdf_path = NULLIF(btrim(coalesce(p_file_path, '')), ''),
           updated_at = now()
     WHERE id = p_report_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.apar_report_submit(p_report_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_rep public.apar_reports%ROWTYPE;
    v_ro_days integer := 30;
    v_ro_count integer := 0;
    v_ro_rec record;
BEGIN
    IF v_caller IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
    SELECT * INTO v_rep FROM public.apar_reports WHERE id = p_report_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'APAR report not found'; END IF;
    IF v_rep.employee_user_id IS DISTINCT FROM v_caller
       AND NOT public.has_any_role(ARRAY['HRAdmin', 'MasterAdmin']) THEN
        RAISE EXCEPTION 'Not authorized to submit this APAR';
    END IF;
    IF v_rep.status <> 'DRAFT' THEN
        RAISE EXCEPTION 'Only DRAFT APARs can be submitted';
    END IF;

    -- Attach late-created mapping if report was started before mapping existed
    IF v_rep.mapping_id IS NULL THEN
        SELECT id INTO v_rep.mapping_id
          FROM public.apar_officer_mappings
         WHERE cycle_id = v_rep.cycle_id AND staff_id = v_rep.staff_id;
        IF v_rep.mapping_id IS NOT NULL THEN
            UPDATE public.apar_reports SET mapping_id = v_rep.mapping_id WHERE id = p_report_id;
        END IF;
    END IF;

    -- Sync ROs from mapping if not yet seeded
    SELECT count(*)::int INTO v_ro_count FROM public.apar_ro_appraisals WHERE report_id = p_report_id;
    IF v_ro_count = 0 AND v_rep.mapping_id IS NOT NULL THEN
        FOR v_ro_rec IN
            SELECT ro.ro_staff_id, ro.ro_user_id, coalesce(s."Name", '') AS ro_name, coalesce(s."Designation", '') AS ro_desig
              FROM public.apar_reporting_officers ro
              JOIN public.staff s ON s."ID" = ro.ro_staff_id
             WHERE ro.mapping_id = v_rep.mapping_id
        LOOP
            INSERT INTO public.apar_ro_appraisals (report_id, ro_staff_id, ro_user_id, ro_name, ro_designation)
            VALUES (p_report_id, v_ro_rec.ro_staff_id, v_ro_rec.ro_user_id, v_ro_rec.ro_name, v_ro_rec.ro_desig)
            ON CONFLICT (report_id, ro_staff_id) DO NOTHING;
        END LOOP;
        SELECT count(*)::int INTO v_ro_count FROM public.apar_ro_appraisals WHERE report_id = p_report_id;
    END IF;

    -- Sync RevO row from mapping if not yet seeded
    IF v_rep.mapping_id IS NOT NULL THEN
        INSERT INTO public.apar_revo_appraisals (report_id, revo_staff_id, revo_user_id, revo_name, revo_designation)
        SELECT p_report_id, m.reviewing_officer_staff_id, m.reviewing_officer_user_id,
               coalesce(s."Name", ''), coalesce(s."Designation", '')
          FROM public.apar_officer_mappings m
          JOIN public.staff s ON s."ID" = m.reviewing_officer_staff_id
         WHERE m.id = v_rep.mapping_id AND m.reviewing_officer_staff_id IS NOT NULL
        ON CONFLICT (report_id) DO NOTHING;
    END IF;

    IF v_ro_count = 0 THEN
        RAISE EXCEPTION 'No Reporting Officer mapped for this employee. Contact HR.';
    END IF;

    BEGIN
        v_ro_days := coalesce((public.csir_rule('apar.ro_window_days') #>> '{}')::int, 30);
    EXCEPTION WHEN OTHERS THEN
        v_ro_days := 30;
    END;

    UPDATE public.apar_reports
       SET status = 'SUBMITTED_TO_RO',
           submitted_at = now(),
           ro_due_at = now() + make_interval(days => v_ro_days),
           updated_at = now()
     WHERE id = p_report_id;

    -- Notify assigned Reporting Officers (no automatic forwarding timer!)
    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT a.ro_user_id,
           'apar-ro-assigned',
           'info',
           'APAR awaiting your marking (' || v_rep.staff_id || ')',
           'Cadre: ' || v_rep.cadre_group || ' · Suggested marking window: ' || v_ro_days || ' days',
           '/apar/' || p_report_id::text,
           'rule',
           'apar-ro:' || p_report_id::text || ':' || a.ro_staff_id
      FROM public.apar_ro_appraisals a
     WHERE a.report_id = p_report_id AND a.ro_user_id IS NOT NULL
    ON CONFLICT DO NOTHING;
END;
$$;

CREATE OR REPLACE FUNCTION public.apar_ro_save(
    p_report_id uuid,
    p_payload jsonb,
    p_submit boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_rep public.apar_reports%ROWTYPE;
    v_ro public.apar_ro_appraisals%ROWTYPE;
    v_grade text;
    v_grade_100 numeric(5,2);
    v_perf_75 numeric(5,2);
    v_beh jsonb;
    v_beh_total numeric(5,2) := 0;
    v_beh_count integer := 0;
    v_has_poor boolean := false;
    v_attr record;
    v_mark numeric;
    v_total numeric(5,2);
    v_pending integer;
    v_avg_p75 numeric(5,2);
    v_avg_b25 numeric(5,2);
    v_avg_tot numeric(5,2);
    v_revo_days integer := 30;
    v_revo_user uuid;
    v_target_ro_staff text;
BEGIN
    IF v_caller IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
    SELECT * INTO v_rep FROM public.apar_reports WHERE id = p_report_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'APAR report not found'; END IF;
    IF v_rep.status <> 'SUBMITTED_TO_RO' THEN
        RAISE EXCEPTION 'Reporting Officer can only score APAR while status is SUBMITTED_TO_RO';
    END IF;

    v_target_ro_staff := NULLIF(btrim(coalesce(p_payload ->> 'ro_staff_id', '')), '');
    IF public.caller_has_role('MasterAdmin') AND v_target_ro_staff IS NOT NULL THEN
        SELECT * INTO v_ro FROM public.apar_ro_appraisals WHERE report_id = p_report_id AND ro_staff_id = v_target_ro_staff FOR UPDATE;
    ELSE
        SELECT * INTO v_ro FROM public.apar_ro_appraisals WHERE report_id = p_report_id AND ro_user_id = v_caller FOR UPDATE;
    END IF;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'You are not an assigned Reporting Officer for this APAR';
    END IF;
    IF v_ro.status = 'SUBMITTED' THEN
        RAISE EXCEPTION 'Your Reporting Officer appraisal is already submitted';
    END IF;

    v_grade := NULLIF(upper(btrim(coalesce(p_payload ->> 'grade_code', ''))), '');
    v_grade_100 := CASE WHEN v_grade IS NOT NULL THEN public.apar_grade_to_marks(v_grade) ELSE NULL END;
    IF v_grade IS NOT NULL AND v_grade_100 IS NULL THEN
        RAISE EXCEPTION 'Invalid 7-point grade code: %', v_grade;
    END IF;
    v_perf_75 := CASE WHEN v_grade_100 IS NOT NULL THEN round(v_grade_100 * 0.75, 2) ELSE NULL END;

    v_beh := coalesce(p_payload -> 'behavioral_scores', '{}'::jsonb);
    FOR v_attr IN SELECT key, value FROM jsonb_each(v_beh) LOOP
        v_mark := NULLIF(btrim(coalesce(v_attr.value ->> 'marks', '')), '')::numeric;
        IF v_mark IS NOT NULL AND v_mark <> 0 THEN
            IF v_mark < 1 OR v_mark > 5 THEN
                RAISE EXCEPTION 'Behavioral mark for % must be between 1 and 5', v_attr.key;
            END IF;
            v_beh_total := v_beh_total + v_mark;
            v_beh_count := v_beh_count + 1;
            IF v_mark = 1 THEN
                v_has_poor := true;
            END IF;
        END IF;
    END LOOP;

    v_total := CASE WHEN v_perf_75 IS NOT NULL AND v_beh_count > 0 THEN round(v_perf_75 + v_beh_total, 2) ELSE NULL END;

    IF coalesce(p_submit, false) THEN
        IF v_grade IS NULL THEN RAISE EXCEPTION 'Select a 7-point performance grade before submitting'; END IF;
        IF v_beh_count < 5 THEN RAISE EXCEPTION 'Score all 5 behavioral attributes (1-5) before submitting'; END IF;
    END IF;

    UPDATE public.apar_ro_appraisals
       SET work_assigned_summary = coalesce(p_payload ->> 'work_assigned_summary', work_assigned_summary),
           work_completed_summary = coalesce(p_payload ->> 'work_completed_summary', work_completed_summary),
           distinguished_service_remarks = coalesce(p_payload ->> 'distinguished_service_remarks', distinguished_service_remarks),
           task_remarks = coalesce(p_payload -> 'task_remarks', task_remarks),
           key_strengths = coalesce(p_payload ->> 'key_strengths', key_strengths),
           areas_of_development = coalesce(p_payload ->> 'areas_of_development', areas_of_development),
           critical_appraisal = coalesce(p_payload ->> 'critical_appraisal', critical_appraisal),
           grade_code = v_grade,
           grade_marks_100 = v_grade_100,
           performance_marks_75 = v_perf_75,
           behavioral_scores = v_beh,
           behavioral_total_25 = CASE WHEN v_beh_count > 0 THEN v_beh_total ELSE NULL END,
           total_marks_100 = v_total,
           has_poor_behavioral = v_has_poor,
           integrity_status = coalesce(NULLIF(upper(btrim(p_payload ->> 'integrity_status')), ''), integrity_status),
           integrity_remarks = coalesce(p_payload ->> 'integrity_remarks', integrity_remarks),
           pen_picture = coalesce(p_payload ->> 'pen_picture', pen_picture),
           status = CASE WHEN coalesce(p_submit, false) THEN 'SUBMITTED' ELSE 'DRAFT' END,
           submitted_at = CASE WHEN coalesce(p_submit, false) THEN now() ELSE submitted_at END,
           updated_at = now()
     WHERE id = v_ro.id;

    -- Check if ALL assigned Reporting Officers have submitted (supports multi-RO arithmetic mean per Note 2)
    IF coalesce(p_submit, false) THEN
        SELECT count(*)::int INTO v_pending
          FROM public.apar_ro_appraisals
         WHERE report_id = p_report_id AND status <> 'SUBMITTED';

        IF v_pending = 0 THEN
            SELECT round(avg(performance_marks_75), 2),
                   round(avg(behavioral_total_25), 2),
                   round(avg(total_marks_100), 2)
              INTO v_avg_p75, v_avg_b25, v_avg_tot
              FROM public.apar_ro_appraisals
             WHERE report_id = p_report_id;

            BEGIN
                v_revo_days := coalesce((public.csir_rule('apar.revo_window_days') #>> '{}')::int, 30);
            EXCEPTION WHEN OTHERS THEN
                v_revo_days := 30;
            END;

            UPDATE public.apar_reports
               SET ro_performance_marks_75 = v_avg_p75,
                   ro_behavioral_marks_25 = v_avg_b25,
                   ro_total_100 = v_avg_tot,
                   ro_grade_code = public.apar_marks_to_grade(round(v_avg_p75 / 0.75, 2)),
                   ro_completed_at = now(),
                   revo_due_at = now() + make_interval(days => v_revo_days),
                   status = 'SUBMITTED_TO_REVO',
                   updated_at = now()
             WHERE id = p_report_id;

            SELECT revo_user_id INTO v_revo_user FROM public.apar_revo_appraisals WHERE report_id = p_report_id;
            IF v_revo_user IS NOT NULL THEN
                INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
                VALUES (
                    v_revo_user, 'apar-revo-assigned', 'info',
                    'APAR awaiting your review (' || v_rep.staff_id || ')',
                    'Reporting Officer marking complete · Please review and award marks.',
                    '/apar/' || p_report_id::text, 'rule',
                    'apar-revo:' || p_report_id::text
                )
                ON CONFLICT DO NOTHING;
            END IF;
        END IF;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.apar_hr_forward_to_revo(
    p_report_id uuid,
    p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_rep public.apar_reports%ROWTYPE;
    v_revo_days integer := 30;
BEGIN
    IF v_caller IS NULL OR NOT public.has_any_role(ARRAY['HRAdmin', 'MasterAdmin']) THEN
        RAISE EXCEPTION 'Only HRAdmin or MasterAdmin may manually forward an APAR to Reviewing Officer';
    END IF;
    IF length(btrim(coalesce(p_reason, ''))) < 10 THEN
        RAISE EXCEPTION 'Provide a justification of at least 10 characters';
    END IF;
    SELECT * INTO v_rep FROM public.apar_reports WHERE id = p_report_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'APAR report not found'; END IF;
    IF v_rep.status <> 'SUBMITTED_TO_RO' THEN
        RAISE EXCEPTION 'Only SUBMITTED_TO_RO APARs can be manually forwarded';
    END IF;

    BEGIN
        v_revo_days := coalesce((public.csir_rule('apar.revo_window_days') #>> '{}')::int, 30);
    EXCEPTION WHEN OTHERS THEN
        v_revo_days := 30;
    END;

    UPDATE public.apar_reports
       SET status = 'SUBMITTED_TO_REVO',
           ro_completed_at = now(),
           revo_due_at = now() + make_interval(days => v_revo_days),
           head_remarks = coalesce(head_remarks || E'\n', '') || '[HR Manual Forward] ' || btrim(p_reason),
           updated_at = now()
     WHERE id = p_report_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.apar_revo_save(
    p_report_id uuid,
    p_payload jsonb,
    p_submit boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_rep public.apar_reports%ROWTYPE;
    v_revo public.apar_revo_appraisals%ROWTYPE;
    v_grade text;
    v_grade_100 numeric(5,2);
    v_perf_75 numeric(5,2);
    v_beh jsonb;
    v_beh_total numeric(5,2) := 0;
    v_beh_count integer := 0;
    v_has_poor boolean := false;
    v_attr record;
    v_mark numeric;
    v_total numeric(5,2);
    v_agrees boolean;
    v_diff boolean;
BEGIN
    IF v_caller IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
    SELECT * INTO v_rep FROM public.apar_reports WHERE id = p_report_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'APAR report not found'; END IF;
    IF v_rep.status <> 'SUBMITTED_TO_REVO' THEN
        RAISE EXCEPTION 'Reviewing Officer can only mark APAR while status is SUBMITTED_TO_REVO';
    END IF;

    SELECT * INTO v_revo FROM public.apar_revo_appraisals WHERE report_id = p_report_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'No Reviewing Officer mapped for this APAR'; END IF;
    IF v_revo.revo_user_id IS DISTINCT FROM v_caller AND NOT public.caller_has_role('MasterAdmin') THEN
        RAISE EXCEPTION 'Only the assigned Reviewing Officer or MasterAdmin may review this APAR';
    END IF;

    v_grade := NULLIF(upper(btrim(coalesce(p_payload ->> 'grade_code', ''))), '');
    v_grade_100 := CASE WHEN v_grade IS NOT NULL THEN public.apar_grade_to_marks(v_grade) ELSE NULL END;
    IF v_grade IS NOT NULL AND v_grade_100 IS NULL THEN
        RAISE EXCEPTION 'Invalid 7-point grade code: %', v_grade;
    END IF;
    v_perf_75 := CASE WHEN v_grade_100 IS NOT NULL THEN round(v_grade_100 * 0.75, 2) ELSE NULL END;

    v_beh := coalesce(p_payload -> 'behavioral_scores', '{}'::jsonb);
    FOR v_attr IN SELECT key, value FROM jsonb_each(v_beh) LOOP
        v_mark := NULLIF(btrim(coalesce(v_attr.value ->> 'marks', '')), '')::numeric;
        IF v_mark IS NOT NULL AND v_mark <> 0 THEN
            IF v_mark < 1 OR v_mark > 5 THEN
                RAISE EXCEPTION 'Behavioral mark for % must be between 1 and 5', v_attr.key;
            END IF;
            v_beh_total := v_beh_total + v_mark;
            v_beh_count := v_beh_count + 1;
            IF v_mark = 1 THEN v_has_poor := true; END IF;
        END IF;
    END LOOP;

    v_agrees := coalesce((p_payload ->> 'agrees_with_ro')::boolean, true);

    IF coalesce(p_submit, false) THEN
        IF v_grade IS NULL THEN RAISE EXCEPTION 'Select a 7-point performance grade before submitting'; END IF;
        IF NOT v_agrees AND length(btrim(coalesce(p_payload ->> 'exceptions_remarks', ''))) < 5 THEN
            RAISE EXCEPTION 'Provide exceptions/reasons when disagreeing with Reporting Officer';
        END IF;
        IF v_beh_count > 0 AND v_beh_count < 5 THEN
            RAISE EXCEPTION 'Score all 5 behavioral attributes (1-5) or leave all blank to inherit RO marks';
        END IF;
        IF v_beh_count = 0 AND v_rep.ro_behavioral_marks_25 IS NULL THEN
            RAISE EXCEPTION 'Score all 5 behavioral attributes (1-5) before submitting';
        END IF;
    END IF;

    -- For Group III, if RevO does not override behavioral marks, inherit RO mean.
    IF v_beh_count = 0 AND v_rep.ro_behavioral_marks_25 IS NOT NULL THEN
        v_beh_total := v_rep.ro_behavioral_marks_25;
        v_beh_count := 5;
    END IF;

    v_total := CASE WHEN v_perf_75 IS NOT NULL AND v_beh_count > 0 THEN round(v_perf_75 + v_beh_total, 2) ELSE NULL END;

    UPDATE public.apar_revo_appraisals
       SET agrees_with_ro = v_agrees,
           exceptions_remarks = coalesce(p_payload ->> 'exceptions_remarks', exceptions_remarks),
           task_remarks = coalesce(p_payload -> 'task_remarks', task_remarks),
           distinguished_service_remarks = coalesce(p_payload ->> 'distinguished_service_remarks', distinguished_service_remarks),
           key_strengths = coalesce(p_payload ->> 'key_strengths', key_strengths),
           areas_of_development = coalesce(p_payload ->> 'areas_of_development', areas_of_development),
           grade_code = v_grade,
           grade_marks_100 = v_grade_100,
           performance_marks_75 = v_perf_75,
           behavioral_scores = v_beh,
           behavioral_total_25 = CASE WHEN v_beh_count > 0 THEN v_beh_total ELSE NULL END,
           total_marks_100 = v_total,
           has_poor_behavioral = v_has_poor,
           integrity_status = coalesce(NULLIF(upper(btrim(p_payload ->> 'integrity_status')), ''), integrity_status),
           integrity_remarks = coalesce(p_payload ->> 'integrity_remarks', integrity_remarks),
           pen_picture = coalesce(p_payload ->> 'pen_picture', pen_picture),
           status = CASE WHEN coalesce(p_submit, false) THEN 'SUBMITTED' ELSE 'DRAFT' END,
           submitted_at = CASE WHEN coalesce(p_submit, false) THEN now() ELSE submitted_at END,
           updated_at = now()
     WHERE id = v_revo.id;

    IF coalesce(p_submit, false) THEN
        v_diff := (v_rep.ro_grade_code IS NOT NULL AND v_grade IS DISTINCT FROM v_rep.ro_grade_code) OR NOT v_agrees;

        UPDATE public.apar_reports
           SET revo_performance_marks_75 = v_perf_75,
               revo_behavioral_marks_25 = CASE WHEN v_beh_count > 0 THEN v_beh_total ELSE NULL END,
               revo_total_100 = v_total,
               revo_grade_code = v_grade,
               final_performance_marks_75 = v_perf_75,
               final_behavioral_marks_25 = CASE WHEN v_beh_count > 0 THEN v_beh_total ELSE NULL END,
               final_total_100 = v_total,
               final_grade_code = v_grade,
               difference_of_opinion = v_diff,
               revo_completed_at = now(),
               status = CASE WHEN v_diff THEN 'HEAD_OF_LAB_REVIEW' ELSE 'REVIEWED_PENDING_DISCLOSURE' END,
               updated_at = now()
         WHERE id = p_report_id;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.apar_head_decide(
    p_report_id uuid,
    p_remarks text,
    p_final_grade_code text DEFAULT NULL,
    p_final_total_100 numeric DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_rep public.apar_reports%ROWTYPE;
    v_grade text := NULLIF(upper(btrim(coalesce(p_final_grade_code, ''))), '');
    v_next_status text;
BEGIN
    IF v_caller IS NULL OR NOT public.has_any_role(ARRAY['Director', 'MasterAdmin']) THEN
        RAISE EXCEPTION 'Only Director or MasterAdmin may record Head of Institute decision';
    END IF;
    SELECT * INTO v_rep FROM public.apar_reports WHERE id = p_report_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'APAR report not found'; END IF;
    IF v_rep.status NOT IN ('HEAD_OF_LAB_REVIEW', 'REPRESENTATION_FILED') THEN
        RAISE EXCEPTION 'APAR is not awaiting Head of Institute decision';
    END IF;

    v_next_status := CASE WHEN v_rep.status = 'REPRESENTATION_FILED' THEN 'FINALIZED' ELSE 'REVIEWED_PENDING_DISCLOSURE' END;

    UPDATE public.apar_reports
       SET head_remarks = btrim(coalesce(p_remarks, '')),
           final_grade_code = coalesce(v_grade, final_grade_code),
           final_total_100 = coalesce(p_final_total_100, final_total_100),
           head_decided_by = v_caller,
           head_decided_at = now(),
           finalized_at = CASE WHEN v_next_status = 'FINALIZED' THEN now() ELSE finalized_at END,
           status = v_next_status,
           updated_at = now()
     WHERE id = p_report_id;

    UPDATE public.apar_representations
       SET status = 'RESOLVED',
           decision_notes = btrim(coalesce(p_remarks, '')),
           revised_grade_code = v_grade,
           revised_total_100 = p_final_total_100,
           decided_by = v_caller,
           decided_at = now(),
           updated_at = now()
     WHERE report_id = p_report_id AND status = 'PENDING';
END;
$$;

CREATE OR REPLACE FUNCTION public.apar_communicate(p_report_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_rep public.apar_reports%ROWTYPE;
    v_days integer := 28;
BEGIN
    IF v_caller IS NULL OR NOT public.has_any_role(ARRAY['HRAdmin', 'Director', 'MasterAdmin']) THEN
        RAISE EXCEPTION 'Only HRAdmin, Director, or MasterAdmin may communicate APAR';
    END IF;
    SELECT * INTO v_rep FROM public.apar_reports WHERE id = p_report_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'APAR report not found'; END IF;
    IF v_rep.status <> 'REVIEWED_PENDING_DISCLOSURE' THEN
        RAISE EXCEPTION 'APAR must be REVIEWED_PENDING_DISCLOSURE before communicating';
    END IF;

    BEGIN
        v_days := coalesce((public.csir_rule('apar.representation_window_days') #>> '{}')::int, 28);
    EXCEPTION WHEN OTHERS THEN
        v_days := 28;
    END;

    UPDATE public.apar_reports
       SET status = 'COMMUNICATED',
           communicated_at = now(),
           representation_due_at = now() + make_interval(days => v_days),
           updated_at = now()
     WHERE id = p_report_id;

    IF v_rep.employee_user_id IS NOT NULL THEN
        INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
        VALUES (
            v_rep.employee_user_id, 'apar-communicated', 'info',
            'Your APAR grade has been communicated',
            'You may accept or submit a written representation within ' || v_days || ' days.',
            '/apar/' || p_report_id::text, 'rule',
            'apar-comm:' || p_report_id::text
        )
        ON CONFLICT DO NOTHING;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.apar_representation_submit(
    p_report_id uuid,
    p_grounds text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_rep public.apar_reports%ROWTYPE;
    v_id uuid;
BEGIN
    IF v_caller IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
    SELECT * INTO v_rep FROM public.apar_reports WHERE id = p_report_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'APAR report not found'; END IF;
    IF v_rep.employee_user_id IS DISTINCT FROM v_caller THEN
        RAISE EXCEPTION 'Only the employee may submit a representation';
    END IF;
    IF v_rep.status <> 'COMMUNICATED' THEN
        RAISE EXCEPTION 'Representations can only be submitted after communication';
    END IF;
    IF length(btrim(coalesce(p_grounds, ''))) < 10 THEN
        RAISE EXCEPTION 'Representation grounds must be at least 10 characters';
    END IF;

    INSERT INTO public.apar_representations (report_id, employee_user_id, grounds)
    VALUES (p_report_id, v_caller, btrim(p_grounds))
    RETURNING id INTO v_id;

    UPDATE public.apar_reports SET status = 'REPRESENTATION_FILED', updated_at = now() WHERE id = p_report_id;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.apar_finalize(p_report_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
          AND v_rep.status IN ('COMMUNICATED', 'REVIEWED_PENDING_DISCLOSURE') THEN
        NULL;
    ELSE
        RAISE EXCEPTION 'Not authorized to finalize APAR in status %', v_rep.status;
    END IF;

    UPDATE public.apar_reports
       SET status = 'FINALIZED',
           finalized_at = now(),
           updated_at = now()
     WHERE id = p_report_id;
END;
$$;

-- Bundle fetcher enforcing Note III behavioral confidentiality for employees.
CREATE OR REPLACE FUNCTION public.apar_get_report_bundle(p_report_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_rep public.apar_reports%ROWTYPE;
    v_is_admin boolean;
    v_is_ro boolean;
    v_is_revo boolean;
    v_is_emp boolean;
    v_role_label text;
    v_sections jsonb;
    v_ros jsonb := '[]'::jsonb;
    v_revo jsonb := NULL;
    v_reps jsonb := '[]'::jsonb;
    v_disclosed boolean;
    v_can_see_behavioral boolean;
    v_emp_can_see_behavioral boolean := false;
    v_rep_json jsonb;
BEGIN
    IF v_caller IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
    SELECT * INTO v_rep FROM public.apar_reports WHERE id = p_report_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'APAR report not found'; END IF;

    v_is_admin := public.has_any_role(ARRAY['HRAdmin', 'Director', 'MasterAdmin']);
    v_is_ro := public.apar_caller_is_ro(p_report_id);
    v_is_revo := public.apar_caller_is_revo(p_report_id);
    v_is_emp := (v_rep.employee_user_id = v_caller);

    IF NOT (v_is_admin OR v_is_ro OR (v_is_revo AND v_rep.status NOT IN ('DRAFT', 'SUBMITTED_TO_RO')) OR v_is_emp) THEN
        RAISE EXCEPTION 'Not authorized to view this APAR';
    END IF;

    v_role_label := CASE
        WHEN v_is_admin THEN 'ADMIN'
        WHEN v_is_revo THEN 'REVO'
        WHEN v_is_ro THEN 'RO'
        ELSE 'EMPLOYEE'
    END;

    v_disclosed := v_rep.status IN ('COMMUNICATED', 'REPRESENTATION_FILED', 'FINALIZED');
    v_can_see_behavioral := v_is_admin OR v_is_ro OR v_is_revo;

    SELECT EXISTS (
        SELECT 1 FROM public.apar_ro_appraisals a
         WHERE a.report_id = p_report_id AND (a.has_poor_behavioral OR a.integrity_status = 'TO_BE_MONITORED')
    ) OR EXISTS (
        SELECT 1 FROM public.apar_revo_appraisals r
         WHERE r.report_id = p_report_id AND (r.has_poor_behavioral OR r.integrity_status = 'TO_BE_MONITORED')
    ) INTO v_emp_can_see_behavioral;

    v_rep_json := to_jsonb(v_rep);
    IF v_is_emp AND NOT v_can_see_behavioral THEN
        IF NOT v_disclosed THEN
            v_rep_json := v_rep_json || jsonb_build_object(
                'ro_performance_marks_75', NULL,
                'ro_behavioral_marks_25', NULL,
                'ro_total_100', NULL,
                'ro_grade_code', NULL,
                'revo_performance_marks_75', NULL,
                'revo_behavioral_marks_25', NULL,
                'revo_total_100', NULL,
                'revo_grade_code', NULL,
                'final_performance_marks_75', NULL,
                'final_behavioral_marks_25', NULL,
                'final_total_100', NULL,
                'final_grade_code', NULL,
                'head_remarks', NULL,
                'difference_of_opinion', false
            );
        ELSIF NOT v_emp_can_see_behavioral THEN
            v_rep_json := v_rep_json || jsonb_build_object(
                'ro_behavioral_marks_25', NULL,
                'revo_behavioral_marks_25', NULL,
                'final_behavioral_marks_25', NULL
            );
        END IF;
    END IF;

    SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.section_key), '[]'::jsonb)
      INTO v_sections
      FROM public.apar_sections s
     WHERE s.report_id = p_report_id;

    IF v_can_see_behavioral OR v_disclosed THEN
        SELECT coalesce(jsonb_agg(
            CASE
                WHEN v_can_see_behavioral OR a.has_poor_behavioral OR a.integrity_status = 'TO_BE_MONITORED'
                THEN to_jsonb(a) || jsonb_build_object('behavioral_redacted', false)
                ELSE (to_jsonb(a) - 'behavioral_scores' - 'behavioral_total_25' - 'integrity_remarks')
                     || jsonb_build_object('behavioral_scores', '{}'::jsonb, 'behavioral_total_25', NULL, 'integrity_remarks', '', 'behavioral_redacted', true)
            END
            ORDER BY a.created_at
        ), '[]'::jsonb)
          INTO v_ros
          FROM public.apar_ro_appraisals a
         WHERE a.report_id = p_report_id
           AND (v_is_admin OR v_is_revo OR (v_is_ro AND a.ro_user_id = v_caller) OR (v_is_emp AND v_disclosed));
    END IF;

    IF v_is_admin OR v_is_revo OR (v_is_emp AND v_disclosed) THEN
        SELECT
            CASE
                WHEN v_is_admin OR v_is_revo OR r.has_poor_behavioral OR r.integrity_status = 'TO_BE_MONITORED'
                THEN to_jsonb(r) || jsonb_build_object('behavioral_redacted', false)
                ELSE (to_jsonb(r) - 'behavioral_scores' - 'behavioral_total_25' - 'integrity_remarks')
                     || jsonb_build_object('behavioral_scores', '{}'::jsonb, 'behavioral_total_25', NULL, 'integrity_remarks', '', 'behavioral_redacted', true)
            END
          INTO v_revo
          FROM public.apar_revo_appraisals r
         WHERE r.report_id = p_report_id;
    END IF;

    IF v_is_admin OR v_is_emp THEN
        SELECT coalesce(jsonb_agg(to_jsonb(rp) ORDER BY rp.created_at DESC), '[]'::jsonb)
          INTO v_reps
          FROM public.apar_representations rp
         WHERE rp.report_id = p_report_id;
    END IF;

    RETURN jsonb_build_object(
        'report', v_rep_json,
        'sections', v_sections,
        'ro_appraisals', v_ros,
        'revo_appraisal', v_revo,
        'representations', v_reps,
        'caller_role_on_report', v_role_label
    );
END;
$$;

REVOKE ALL ON FUNCTION public.apar_bulk_initialize_mappings(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_bulk_initialize_mappings(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.apar_mapping_save(uuid, text, text, text, text[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_mapping_save(uuid, text, text, text, text[], text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.apar_report_create_or_get(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_report_create_or_get(uuid, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.apar_part1_verify(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_part1_verify(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.apar_section_save(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_section_save(uuid, text, jsonb) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.apar_attach_signed_pdf(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_attach_signed_pdf(uuid, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.apar_report_submit(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_report_submit(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.apar_ro_save(uuid, jsonb, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_ro_save(uuid, jsonb, boolean) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.apar_hr_forward_to_revo(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_hr_forward_to_revo(uuid, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.apar_revo_save(uuid, jsonb, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_revo_save(uuid, jsonb, boolean) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.apar_head_decide(uuid, text, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_head_decide(uuid, text, text, numeric) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.apar_communicate(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_communicate(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.apar_representation_submit(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_representation_submit(uuid, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.apar_finalize(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_finalize(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.apar_get_report_bundle(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_get_report_bundle(uuid) TO authenticated, service_role;

-- ── 7. Extend my_decisions() with APAR queues ───────────────────────────────

CREATE OR REPLACE FUNCTION public.my_decisions()
RETURNS TABLE(
    kind text,
    subject_type text,
    subject_id text,
    title text,
    requester_user_id uuid,
    waiting_since timestamptz,
    quick boolean,
    link text,
    days_waiting integer,
    open_question boolean
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
    WITH div_codes AS (
        SELECT unnest(public.caller_division_codes()) AS code
    ),
    raw_items AS (
        -- 1. Proposal review steps
        SELECT
            prs.kind,
            'proposal'::text AS subject_type,
            prs.proposal_id::text AS subject_id,
            COALESCE(pr.title, 'Proposal review') AS title,
            pr.created_by AS requester_user_id,
            prs.created_at AS waiting_since,
            false AS quick,
            '/proposals/' || prs.proposal_id::text AS link
          FROM public.proposal_review_steps prs
          JOIN public.proposals pr ON pr.id = prs.proposal_id
         WHERE prs.status = 'PENDING'
           AND (
               (prs.kind IN ('DIRECTOR_APPROVAL', 'DIRECTOR_FORWARD') AND public.has_any_role(ARRAY['Director', 'MasterAdmin']))
               OR (prs.kind = 'PME_VETTING' AND public.has_any_role(ARRAY['PME', 'MasterAdmin']))
               OR (prs.kind = 'FINANCE' AND public.has_any_role(ARRAY['FinanceAdmin', 'MasterAdmin']))
               OR (prs.kind IN ('BD_VETTING', 'LEGAL_IP_CHECK') AND public.has_any_role(ARRAY['BD', 'MasterAdmin']))
           )

        UNION ALL

        -- 2. Project progress reports awaiting division / PME review
        SELECT
            'PROGRESS_REPORT'::text AS kind,
            'project_report'::text AS subject_type,
            rep.id::text AS subject_id,
            'Progress report: ' || rep.project_no || ' (' || rep.period_label || ')' AS title,
            rep.submitted_by AS requester_user_id,
            COALESCE(rep.submitted_at, rep.created_at) AS waiting_since,
            false AS quick,
            '/reports/' || rep.id::text || '/edit' AS link
          FROM public.project_reports rep
         WHERE rep.status IN ('SUBMITTED', 'UNDER_REVIEW')
           AND (
               public.has_any_role(ARRAY['PME', 'Director', 'MasterAdmin'])
               OR (rep.division_code IS NOT NULL AND EXISTS (SELECT 1 FROM div_codes d WHERE d.code = rep.division_code))
           )

        UNION ALL

        -- 3. Project change steps
        SELECT
            pcs.kind,
            'project_change'::text AS subject_type,
            pcs.change_id::text AS subject_id,
            'Project change (' || pcr.kind || ')' AS title,
            pcr.created_by AS requester_user_id,
            pcs.created_at AS waiting_since,
            false AS quick,
            '/projects/' || pcr.project_id AS link
          FROM public.project_change_steps pcs
          JOIN public.project_change_requests pcr ON pcr.id = pcs.change_id
         WHERE pcs.status = 'PENDING'
           AND (
               (pcs.kind IN ('DIRECTOR_APPROVAL', 'DIRECTOR_FORWARD') AND public.has_any_role(ARRAY['Director', 'MasterAdmin']))
               OR (pcs.kind = 'PME_VETTING' AND public.has_any_role(ARRAY['PME', 'MasterAdmin']))
               OR (pcs.kind = 'FINANCE' AND public.has_any_role(ARRAY['FinanceAdmin', 'MasterAdmin']))
           )

        UNION ALL

        -- 4. Project completion steps
        SELECT
            pcomp.kind,
            'project_completion'::text AS subject_type,
            pcomp.report_id::text AS subject_id,
            'Project completion report' AS title,
            pcr.created_by AS requester_user_id,
            pcomp.created_at AS waiting_since,
            false AS quick,
            '/projects/' || pcr.project_id AS link
          FROM public.project_completion_steps pcomp
          JOIN public.project_completion_reports pcr ON pcr.id = pcomp.report_id
         WHERE pcomp.status = 'PENDING'
           AND (
               (pcomp.kind = 'DIRECTOR_APPROVAL' AND public.has_any_role(ARRAY['Director', 'MasterAdmin']))
               OR (pcomp.kind = 'PME_VETTING' AND public.has_any_role(ARRAY['PME', 'MasterAdmin']))
               OR (pcomp.kind = 'FINANCE' AND public.has_any_role(ARRAY['FinanceAdmin', 'MasterAdmin']))
           )

        UNION ALL

        -- 5. Room bookings
        SELECT
            'ROOM_BOOKING'::text AS kind,
            'room_booking'::text AS subject_type,
            rb.id::text AS subject_id,
            'Room booking: ' || COALESCE(r.name, 'Room') || ' — ' || rb.purpose AS title,
            rb.booked_by AS requester_user_id,
            rb.created_at AS waiting_since,
            true AS quick,
            '/rooms'::text AS link
          FROM public.room_bookings rb
          JOIN public.rooms r ON r.id = rb.room_id
         WHERE rb.status = 'REQUESTED'
           AND (
               public.caller_is_committee_authority()
               OR public.has_any_role(ARRAY['MasterAdmin', 'SystemAdmin'])
               OR EXISTS (SELECT 1 FROM public.module_desks md WHERE md.desk = 'rooms' AND md.user_id = (SELECT auth.uid()))
           )

        UNION ALL

        -- 6. Hospitality requests
        SELECT
            'HOSPITALITY'::text AS kind,
            'hospitality_request'::text AS subject_type,
            hr.id::text AS subject_id,
            'Refreshments (' || hr.headcount::text || '): ' || hr.items AS title,
            hr.requested_by AS requester_user_id,
            hr.created_at AS waiting_since,
            true AS quick,
            '/rooms'::text AS link
          FROM public.hospitality_requests hr
         WHERE hr.status = 'REQUESTED'
           AND (
               public.caller_is_committee_authority()
               OR public.has_any_role(ARRAY['MasterAdmin', 'SystemAdmin'])
               OR EXISTS (SELECT 1 FROM public.module_desks md WHERE md.desk = 'hospitality' AND md.user_id = (SELECT auth.uid()))
           )

        UNION ALL

        -- 7. Project UC/SE
        SELECT
            CASE u.status
                WHEN 'DRAFT' THEN 'UC_SE_PME'
                WHEN 'PME_VERIFIED' THEN 'UC_SE_FINANCE'
                ELSE 'UC_SE_DIRECTOR'
            END::text AS kind,
            'project_uc_se'::text AS subject_type,
            u.id::text AS subject_id,
            'UC/SE (' || u.kind || ' · ' || u.fiscal_year || '): ' || u.project_id AS title,
            u.created_by AS requester_user_id,
            u.created_at AS waiting_since,
            false AS quick,
            '/projects/' || u.project_id AS link
          FROM public.project_uc_se u
         WHERE (u.status = 'DRAFT' AND public.has_any_role(ARRAY['PME', 'MasterAdmin']))
            OR (u.status = 'PME_VERIFIED' AND public.has_any_role(ARRAY['FinanceAdmin', 'MasterAdmin']))
            OR (u.status = 'FINANCE_VERIFIED' AND public.has_any_role(ARRAY['Director', 'MasterAdmin']))

        UNION ALL

        -- 8. CSIR revenue-sharing distributions
        SELECT
            CASE d.status
                WHEN 'DRAFT' THEN 'REVENUE_BD_VERIFY'
                WHEN 'BD_VERIFIED' THEN 'REVENUE_FINANCE_APPROVE'
                WHEN 'FINANCE_APPROVED' THEN 'REVENUE_DIRECTOR_APPROVE'
                ELSE 'REVENUE_DISBURSE'
            END::text AS kind,
            'bd_revenue_distribution'::text AS subject_type,
            d.id::text AS subject_id,
            'Revenue split (' || d.source_kind || ' · ' || d.fiscal_year || ')' AS title,
            d.created_by AS requester_user_id,
            d.created_at AS waiting_since,
            false AS quick,
            '/bd?tab=revenue'::text AS link
          FROM public.bd_revenue_distributions d
         WHERE (d.status = 'DRAFT' AND public.has_any_role(ARRAY['BD', 'MasterAdmin']))
            OR (d.status = 'BD_VERIFIED' AND public.has_any_role(ARRAY['FinanceAdmin', 'MasterAdmin']))
            OR (d.status = 'FINANCE_APPROVED' AND public.has_any_role(ARRAY['Director', 'MasterAdmin']))
            OR (d.status = 'DIRECTOR_APPROVED' AND public.has_any_role(ARRAY['FinanceAdmin', 'MasterAdmin']))

        UNION ALL

        -- 9. Invention disclosures
        SELECT
            'IP_DISCLOSURE'::text AS kind,
            'ip_disclosure'::text AS subject_type,
            idf.id::text AS subject_id,
            'IDF (' || coalesce(idf.idf_code, 'NEW') || '): ' || idf.title AS title,
            idf.submitted_by AS requester_user_id,
            coalesce(idf.submitted_at, idf.created_at) AS waiting_since,
            false AS quick,
            '/bd?tab=ip'::text AS link
          FROM public.ip_disclosures idf
         WHERE idf.status IN ('SUBMITTED', 'BD_SCREENING', 'IP_COMMITTEE_APPROVED')
           AND public.has_any_role(ARRAY['BD', 'Director', 'MasterAdmin'])

        UNION ALL

        -- 10. Invoiced consultancy / testing requests
        SELECT
            'SERVICE_PAYMENT'::text AS kind,
            'bd_service_request'::text AS subject_type,
            sr.id::text AS subject_id,
            'Confirm payment: ' || coalesce(sr.request_code, sr.service_kind) || ' — ' || sr.client_name AS title,
            sr.created_by AS requester_user_id,
            sr.updated_at AS waiting_since,
            false AS quick,
            '/bd?tab=services'::text AS link
          FROM public.bd_service_requests sr
         WHERE sr.status = 'INVOICED'
           AND public.has_any_role(ARRAY['FinanceAdmin', 'MasterAdmin'])

        UNION ALL

        -- 11. APAR Reporting Officer marking
        SELECT
            'APAR_RO_MARKING'::text AS kind,
            'apar_report'::text AS subject_type,
            r.id::text AS subject_id,
            'APAR RO marking (' || r.cadre_group || '): ' || r.staff_id AS title,
            r.employee_user_id AS requester_user_id,
            coalesce(r.submitted_at, r.created_at) AS waiting_since,
            false AS quick,
            '/apar/' || r.id::text AS link
          FROM public.apar_reports r
          JOIN public.apar_ro_appraisals ro ON ro.report_id = r.id
         WHERE r.status = 'SUBMITTED_TO_RO'
           AND ro.status <> 'SUBMITTED'
           AND ro.ro_user_id = (SELECT auth.uid())

        UNION ALL

        -- 12. APAR Reviewing Officer marking
        SELECT
            'APAR_REVO_MARKING'::text AS kind,
            'apar_report'::text AS subject_type,
            r.id::text AS subject_id,
            'APAR RevO review (' || r.cadre_group || '): ' || r.staff_id AS title,
            r.employee_user_id AS requester_user_id,
            coalesce(r.ro_completed_at, r.created_at) AS waiting_since,
            false AS quick,
            '/apar/' || r.id::text AS link
          FROM public.apar_reports r
          JOIN public.apar_revo_appraisals rv ON rv.report_id = r.id
         WHERE r.status = 'SUBMITTED_TO_REVO'
           AND rv.status <> 'SUBMITTED'
           AND rv.revo_user_id = (SELECT auth.uid())

        UNION ALL

        -- 13. APAR Head of Institute decision (difference of opinion or representation)
        SELECT
            'APAR_HEAD_DECISION'::text AS kind,
            'apar_report'::text AS subject_type,
            r.id::text AS subject_id,
            'APAR Head decision (' || r.cadre_group || '): ' || r.staff_id AS title,
            r.employee_user_id AS requester_user_id,
            coalesce(r.revo_completed_at, r.updated_at) AS waiting_since,
            false AS quick,
            '/apar/' || r.id::text AS link
          FROM public.apar_reports r
         WHERE r.status IN ('HEAD_OF_LAB_REVIEW', 'REPRESENTATION_FILED')
           AND public.has_any_role(ARRAY['Director', 'MasterAdmin'])
    )
    SELECT
        ri.kind,
        ri.subject_type,
        ri.subject_id,
        ri.title,
        ri.requester_user_id,
        ri.waiting_since,
        ri.quick,
        ri.link,
        GREATEST(0, (public.ist_today() - ri.waiting_since::date))::integer AS days_waiting,
        EXISTS (
            SELECT 1
              FROM public.decision_questions dq
             WHERE dq.subject_type = ri.subject_type
               AND dq.subject_id = ri.subject_id
               AND dq.answered_at IS NULL
        ) AS open_question
      FROM raw_items ri
     ORDER BY ri.waiting_since ASC;
$$;
