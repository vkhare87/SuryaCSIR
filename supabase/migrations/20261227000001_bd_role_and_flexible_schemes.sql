-- 20261227000001_bd_role_and_flexible_schemes.sql
-- Wave 1 — Business Development (BD) role foundation, CSIR-prescribed BD rules,
-- private bd-documents storage bucket, and flexible/extensible project schemes &
-- category registry with mandatory justification and platform_audit_log trail.
--
-- Separation of duties: neither PME nor BD is added to caller_is_admin() or
-- proposals_caller_is_admin().

-- ── 1. Add 'BD' role to user_roles & RBAC helpers ───────────────────────────

ALTER TABLE public.user_roles
    DROP CONSTRAINT IF EXISTS user_roles_role_check;

ALTER TABLE public.user_roles
    ADD CONSTRAINT user_roles_role_check CHECK (role = ANY (ARRAY[
        'Director'::text,
        'DivisionHead'::text,
        'Scientist'::text,
        'Technician'::text,
        'HRAdmin'::text,
        'FinanceAdmin'::text,
        'SystemAdmin'::text,
        'MasterAdmin'::text,
        'DefaultUser'::text,
        'HOD'::text,
        'Student'::text,
        'ProjectStaff'::text,
        'Guest'::text,
        'EmpoweredCommittee'::text,
        'PME'::text,
        'BD'::text
    ]));

CREATE OR REPLACE FUNCTION public.caller_is_bd()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = 'public'
AS $$
    SELECT public.caller_has_role('BD');
$$;

CREATE OR REPLACE FUNCTION public.bd_caller_manages()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = 'public'
AS $$
    SELECT public.caller_is_bd() OR public.caller_has_role('MasterAdmin');
$$;

REVOKE ALL ON FUNCTION public.caller_is_bd() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.caller_is_bd() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.bd_caller_manages() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bd_caller_manages() TO authenticated, service_role;

-- ── 2. Update BD-adjacent RLS policies & helpers ────────────────────────────

DROP POLICY IF EXISTS "mous_insert" ON public.mous;
CREATE POLICY "mous_insert" ON public.mous
    FOR INSERT TO authenticated
    WITH CHECK (
        public.caller_is_bd()
        OR public.caller_is_pme()
        OR public.user_has_role('HRAdmin'::text)
        OR public.user_has_role('SystemAdmin'::text)
        OR public.user_has_role('MasterAdmin'::text)
    );

DROP POLICY IF EXISTS "mous_update" ON public.mous;
CREATE POLICY "mous_update" ON public.mous
    FOR UPDATE TO authenticated
    USING (
        public.caller_is_bd()
        OR public.caller_is_pme()
        OR public.user_has_role('HRAdmin'::text)
        OR public.user_has_role('SystemAdmin'::text)
        OR public.user_has_role('MasterAdmin'::text)
    )
    WITH CHECK (
        public.caller_is_bd()
        OR public.caller_is_pme()
        OR public.user_has_role('HRAdmin'::text)
        OR public.user_has_role('SystemAdmin'::text)
        OR public.user_has_role('MasterAdmin'::text)
    );

DROP POLICY IF EXISTS "mous_delete" ON public.mous;
CREATE POLICY "mous_delete" ON public.mous
    FOR DELETE TO authenticated
    USING (
        public.caller_is_bd()
        OR public.caller_is_pme()
        OR public.user_has_role('HRAdmin'::text)
        OR public.user_has_role('SystemAdmin'::text)
        OR public.user_has_role('MasterAdmin'::text)
    );

DROP POLICY IF EXISTS "tech_transfers_insert" ON public.tech_transfers;
CREATE POLICY "tech_transfers_insert" ON public.tech_transfers
    FOR INSERT TO authenticated
    WITH CHECK (
        public.caller_is_bd()
        OR public.caller_is_pme()
        OR public.user_has_role('HRAdmin'::text)
        OR public.user_has_role('SystemAdmin'::text)
        OR public.user_has_role('MasterAdmin'::text)
    );

DROP POLICY IF EXISTS "tech_transfers_update" ON public.tech_transfers;
CREATE POLICY "tech_transfers_update" ON public.tech_transfers
    FOR UPDATE TO authenticated
    USING (
        public.caller_is_bd()
        OR public.caller_is_pme()
        OR public.user_has_role('HRAdmin'::text)
        OR public.user_has_role('SystemAdmin'::text)
        OR public.user_has_role('MasterAdmin'::text)
    )
    WITH CHECK (
        public.caller_is_bd()
        OR public.caller_is_pme()
        OR public.user_has_role('HRAdmin'::text)
        OR public.user_has_role('SystemAdmin'::text)
        OR public.user_has_role('MasterAdmin'::text)
    );

DROP POLICY IF EXISTS "tech_transfers_delete" ON public.tech_transfers;
CREATE POLICY "tech_transfers_delete" ON public.tech_transfers
    FOR DELETE TO authenticated
    USING (
        public.caller_is_bd()
        OR public.caller_is_pme()
        OR public.user_has_role('HRAdmin'::text)
        OR public.user_has_role('SystemAdmin'::text)
        OR public.user_has_role('MasterAdmin'::text)
    );

DROP POLICY IF EXISTS "ip_intelligence_insert" ON public.ip_intelligence;
CREATE POLICY "ip_intelligence_insert" ON public.ip_intelligence
    FOR INSERT TO authenticated
    WITH CHECK (
        public.caller_is_bd()
        OR public.user_has_role('HRAdmin'::text)
        OR public.user_has_role('SystemAdmin'::text)
        OR public.user_has_role('MasterAdmin'::text)
    );

DROP POLICY IF EXISTS "ip_intelligence_update" ON public.ip_intelligence;
CREATE POLICY "ip_intelligence_update" ON public.ip_intelligence
    FOR UPDATE TO authenticated
    USING (
        public.caller_is_bd()
        OR public.user_has_role('HRAdmin'::text)
        OR public.user_has_role('SystemAdmin'::text)
        OR public.user_has_role('MasterAdmin'::text)
    )
    WITH CHECK (
        public.caller_is_bd()
        OR public.user_has_role('HRAdmin'::text)
        OR public.user_has_role('SystemAdmin'::text)
        OR public.user_has_role('MasterAdmin'::text)
    );

DROP POLICY IF EXISTS "ip_intelligence_delete" ON public.ip_intelligence;
CREATE POLICY "ip_intelligence_delete" ON public.ip_intelligence
    FOR DELETE TO authenticated
    USING (
        public.caller_is_bd()
        OR public.user_has_role('HRAdmin'::text)
        OR public.user_has_role('SystemAdmin'::text)
        OR public.user_has_role('MasterAdmin'::text)
    );

-- Let BD manage technologies and outside collaboration threads institute-wide
-- (mirrors PME/Director in 20261205000201_division_records.sql).
CREATE OR REPLACE FUNCTION public.caller_is_in_division(p_div text)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    SELECT COALESCE(p_div = ANY(public.caller_division_codes()), false)
        OR EXISTS (SELECT 1 FROM public.staff s WHERE s.user_id = auth.uid() AND s."Division" = p_div)
        OR COALESCE(public.has_any_role(ARRAY['Director', 'PME', 'BD', 'MasterAdmin', 'SystemAdmin']), false);
$$;
REVOKE ALL ON FUNCTION public.caller_is_in_division(text) FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS outside_contacts_read ON public.outside_contacts;
CREATE POLICY outside_contacts_read ON public.outside_contacts
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.outside_threads t
             WHERE t.id = outside_contacts.thread_id
               AND (
                   t.division_code = ANY(public.caller_division_codes())
                   OR EXISTS (
                       SELECT 1 FROM public.staff s
                        WHERE s.user_id = (SELECT auth.uid())
                          AND s."Division" = t.division_code
                   )
                   OR public.has_any_role(ARRAY['Director', 'PME', 'BD', 'MasterAdmin', 'SystemAdmin'])
               )
        )
    );

-- Private storage bucket for BD agreements, MoUs, NDAs, brochures, licensing deeds.
INSERT INTO storage.buckets (id, name, public)
VALUES ('bd-documents', 'bd-documents', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "bd_docs_storage_select" ON storage.objects;
CREATE POLICY "bd_docs_storage_select" ON storage.objects
    FOR SELECT TO authenticated
    USING (bucket_id = 'bd-documents'::text AND public.caller_is_verified());

DROP POLICY IF EXISTS "bd_docs_storage_insert" ON storage.objects;
CREATE POLICY "bd_docs_storage_insert" ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'bd-documents'::text
        AND (
            public.caller_is_bd()
            OR public.caller_is_pme()
            OR public.caller_has_role('Director'::text)
            OR public.caller_has_role('MasterAdmin'::text)
        )
    );

DROP POLICY IF EXISTS "bd_docs_storage_update" ON storage.objects;
CREATE POLICY "bd_docs_storage_update" ON storage.objects
    FOR UPDATE TO authenticated
    USING (
        bucket_id = 'bd-documents'::text
        AND (
            public.caller_is_bd()
            OR public.caller_is_pme()
            OR public.caller_has_role('Director'::text)
            OR public.caller_has_role('MasterAdmin'::text)
        )
    )
    WITH CHECK (
        bucket_id = 'bd-documents'::text
        AND (
            public.caller_is_bd()
            OR public.caller_is_pme()
            OR public.caller_has_role('Director'::text)
            OR public.caller_has_role('MasterAdmin'::text)
        )
    );

DROP POLICY IF EXISTS "bd_docs_storage_delete" ON storage.objects;
CREATE POLICY "bd_docs_storage_delete" ON storage.objects
    FOR DELETE TO authenticated
    USING (
        bucket_id = 'bd-documents'::text
        AND (
            public.caller_is_bd()
            OR public.caller_is_pme()
            OR public.caller_has_role('Director'::text)
            OR public.caller_has_role('MasterAdmin'::text)
        )
    );

-- ── 3. Seed CSIR-prescribed BD rules (editable via /admin/rules) ────────────

INSERT INTO public.csir_rules (rule_key, value, unit, effective_from, source_ref, verified, note, created_by)
VALUES
    (
        'bd.revenue_split_pct',
        '{"licensing":{"lab_pct":40,"csir_hq_pct":20,"inventor_pool_pct":40},"consultancy":{"lab_pct":40,"csir_hq_pct":20,"team_pool_pct":40},"testing":{"lab_pct":60,"csir_hq_pct":20,"team_pool_pct":20}}'::jsonb,
        'pct',
        '2025-04-01'::date,
        'CSIR Guidelines for Technology Transfer and Marketing (CTT)',
        false,
        'Verify institute-specific CSIR OM ratios in Admin > CSIR Rules before disbursement.',
        NULL
    ),
    (
        'bd.overhead_pct',
        '{"GAP":10,"EFP":10,"SSP":20,"CNP":25,"CLP":15,"TSP":20,"ULIP":0,"OLP":0,"HQ":0}'::jsonb,
        'pct',
        '2025-04-01'::date,
        'CSIR Project & Consultancy Guidelines',
        false,
        'Default institutional overhead percentages by project scheme code; override per sanction/rule update.',
        NULL
    ),
    (
        'bd.gst_pct',
        '18'::jsonb,
        'pct',
        '2025-04-01'::date,
        'GST Applicable on Commercial R&D / Consultancy / Testing',
        false,
        'Applicable GST rate on commercial sponsored, consultancy and testing invoices.',
        NULL
    ),
    (
        'bd.mou_renewal_notice_days',
        '[90,60,30]'::jsonb,
        'days',
        '2025-04-01'::date,
        'CSIR BD Standard Operating Procedure',
        false,
        'Days before MoU expiry to trigger renewal reminders.',
        NULL
    ),
    (
        'bd.patent_annuity_notice_days',
        '[90,30]'::jsonb,
        'days',
        '2025-04-01'::date,
        'CSIR-IPU Patent Maintenance SOP',
        false,
        'Days before patent annuity/renewal deadline to trigger reminders.',
        NULL
    )
ON CONFLICT (rule_key, effective_from) DO NOTHING;

-- ── 4. Flexible, justified project schemes & category registry ──────────────

ALTER TABLE public.project_schemes
    ADD COLUMN IF NOT EXISTS scheme_group text NOT NULL DEFAULT 'INTERNAL',
    ADD COLUMN IF NOT EXISTS default_overhead_pct numeric(5,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS requires_bd_vetting boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS requires_mou boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS justification text NOT NULL DEFAULT 'Seeded CSIR standard scheme',
    ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.project_schemes
    DROP CONSTRAINT IF EXISTS project_schemes_scheme_group_check,
    ADD CONSTRAINT project_schemes_scheme_group_check
        CHECK (scheme_group = ANY (ARRAY['INTERNAL'::text, 'CSIR_HQ'::text, 'EXTERNAL_GRANT'::text, 'COMMERCIAL_BD'::text]));

ALTER TABLE public.project_schemes
    DROP CONSTRAINT IF EXISTS project_schemes_overhead_check,
    ADD CONSTRAINT project_schemes_overhead_check
        CHECK (default_overhead_pct >= 0 AND default_overhead_pct <= 100);

INSERT INTO public.project_schemes (
    code, name, scheme_group, default_overhead_pct, requires_bd_vetting, requires_mou, active, justification
) VALUES
    ('ULIP', 'In-house (ULIP)', 'INTERNAL', 0, false, false, true, 'Seeded CSIR in-house laboratory project scheme'),
    ('OLP',  'Lab seed / own project (OLP)', 'INTERNAL', 0, false, false, true, 'Seeded CSIR own laboratory seed project scheme'),
    ('HQ',   'CSIR HQ scheme', 'CSIR_HQ', 0, false, false, true, 'Seeded CSIR headquarters-funded scheme umbrella'),
    ('EFP',  'Externally funded project (EFP)', 'EXTERNAL_GRANT', 10, false, false, true, 'Seeded legacy externally funded project scheme'),
    ('GAP',  'Grant-in-Aid Project (GAP)', 'EXTERNAL_GRANT', 10, false, false, true, 'Seeded standard Grant-in-Aid project scheme (DST/ANRF/DBT/DRDO/Ministries)'),
    ('SSP',  'Sponsored Project (SSP)', 'COMMERCIAL_BD', 20, true, true, true, 'Seeded CSIR sponsored project scheme for industry/PSU/govt sponsors'),
    ('CNP',  'Consultancy Project (CNP)', 'COMMERCIAL_BD', 25, true, false, true, 'Seeded CSIR consultancy project scheme'),
    ('CLP',  'Collaborative Project (CLP)', 'COMMERCIAL_BD', 15, true, true, true, 'Seeded CSIR collaborative R&D project scheme'),
    ('TSP',  'Technical Services / Testing (TSP)', 'COMMERCIAL_BD', 20, true, false, true, 'Seeded CSIR technical services and testing project scheme')
ON CONFLICT (code) DO UPDATE
   SET scheme_group = EXCLUDED.scheme_group,
       default_overhead_pct = EXCLUDED.default_overhead_pct,
       requires_bd_vetting = EXCLUDED.requires_bd_vetting,
       requires_mou = EXCLUDED.requires_mou,
       justification = CASE
           WHEN length(btrim(COALESCE(public.project_schemes.justification, ''))) = 0
                OR public.project_schemes.justification = 'Seeded CSIR standard scheme'
           THEN EXCLUDED.justification
           ELSE public.project_schemes.justification
       END;

-- Flexible category registry replacing hardcoded proposals_category_code_check.
CREATE TABLE IF NOT EXISTS public.project_scheme_categories (
    code text NOT NULL PRIMARY KEY,
    scheme_code text NOT NULL REFERENCES public.project_schemes(code) ON DELETE CASCADE,
    name text NOT NULL,
    min_months integer,
    max_months integer,
    target_trl text,
    allows_works_head boolean NOT NULL DEFAULT false,
    active boolean NOT NULL DEFAULT true,
    justification text NOT NULL,
    created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT project_scheme_categories_code_check CHECK (code ~ '^[A-Z0-9_-]{2,16}$'::text),
    CONSTRAINT project_scheme_categories_name_check CHECK (length(btrim(name)) > 0),
    CONSTRAINT project_scheme_categories_months_check CHECK (
        (min_months IS NULL OR min_months > 0)
        AND (max_months IS NULL OR max_months > 0)
        AND (min_months IS NULL OR max_months IS NULL OR max_months >= min_months)
    ),
    CONSTRAINT project_scheme_categories_justification_check CHECK (length(btrim(justification)) >= 10)
);

CREATE INDEX IF NOT EXISTS project_scheme_categories_scheme_idx
    ON public.project_scheme_categories (scheme_code);

ALTER TABLE public.project_scheme_categories ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.project_scheme_categories FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.project_scheme_categories TO authenticated;
GRANT ALL ON TABLE public.project_scheme_categories TO service_role;

DROP POLICY IF EXISTS project_scheme_categories_select ON public.project_scheme_categories;
CREATE POLICY project_scheme_categories_select ON public.project_scheme_categories
    FOR SELECT TO authenticated
    USING (public.caller_is_verified());

DROP TRIGGER IF EXISTS trg_project_scheme_categories_updated_at ON public.project_scheme_categories;
CREATE TRIGGER trg_project_scheme_categories_updated_at
    BEFORE UPDATE ON public.project_scheme_categories
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Seed existing 9 CSIR HQ categories so every existing proposal remains valid.
INSERT INTO public.project_scheme_categories (
    code, scheme_code, name, min_months, max_months, target_trl, allows_works_head, active, justification
) VALUES
    ('FIR', 'HQ', 'Focused Basic Research — Idea / Exploratory (FIR)', 12, 24, 'TRL 1–3', false, true, 'Seeded standard CSIR HQ category code'),
    ('FBR', 'HQ', 'Focused Basic Research (FBR)', 24, 36, 'TRL 1–3', false, true, 'Seeded standard CSIR HQ category code'),
    ('NCP', 'HQ', 'Niche Creating Projects (NCP)', 24, 36, 'TRL 2–4', false, true, 'Seeded standard CSIR HQ category code'),
    ('FTT', 'HQ', 'Fast Track Translational (FTT)', 12, 24, 'TRL 4–7', false, true, 'Seeded standard CSIR HQ category code'),
    ('FTC', 'HQ', 'Fast Track Commercialization (FTC)', 12, 24, 'TRL 7–9', false, true, 'Seeded standard CSIR HQ category code'),
    ('MMP', 'HQ', 'Mission Mode Projects (MMP)', 36, 60, 'TRL 5–8', true,  true, 'Seeded standard CSIR HQ category code (Works head allowed)'),
    ('FCP', 'HQ', 'Flagship / Facility Creation Projects (FCP)', 36, 60, 'TRL 5–9', true,  true, 'Seeded standard CSIR HQ category code (Works head allowed)'),
    ('HCP', 'HQ', 'Horizontal / Healthcare / Cluster Projects (HCP)', 24, 36, 'TRL 3–6', false, true, 'Seeded standard CSIR HQ category code'),
    ('IST', 'HQ', 'International S&T / Inter-Lab Projects (IST)', 24, 36, 'TRL 2–6', false, true, 'Seeded standard CSIR HQ category code')
ON CONFLICT (code) DO NOTHING;

-- Replace hardcoded CHECK constraint on proposals.category_code with FK to registry.
ALTER TABLE public.proposals
    DROP CONSTRAINT IF EXISTS proposals_category_code_check;

ALTER TABLE public.proposals
    DROP CONSTRAINT IF EXISTS proposals_category_code_fkey;

ALTER TABLE public.proposals
    ADD CONSTRAINT proposals_category_code_fkey
        FOREIGN KEY (category_code) REFERENCES public.project_scheme_categories(code)
        ON UPDATE CASCADE;

-- Track all scheme & category registry edits in append-only platform_audit_log.
DROP TRIGGER IF EXISTS project_schemes_platform_audit ON public.project_schemes;
CREATE TRIGGER project_schemes_platform_audit
    AFTER INSERT OR UPDATE OR DELETE ON public.project_schemes
    FOR EACH ROW EXECUTE FUNCTION public.platform_audit_row('code');

DROP TRIGGER IF EXISTS project_scheme_categories_platform_audit ON public.project_scheme_categories;
CREATE TRIGGER project_scheme_categories_platform_audit
    AFTER INSERT OR UPDATE OR DELETE ON public.project_scheme_categories
    FOR EACH ROW EXECUTE FUNCTION public.platform_audit_row('code');

-- ── 5. SECURITY DEFINER RPCs for justified scheme/category changes ──────────

CREATE OR REPLACE FUNCTION public.project_scheme_save(
    p_code text,
    p_name text,
    p_scheme_group text,
    p_default_overhead_pct numeric DEFAULT 0,
    p_requires_bd_vetting boolean DEFAULT false,
    p_requires_mou boolean DEFAULT false,
    p_active boolean DEFAULT true,
    p_justification text DEFAULT ''
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_code text := upper(btrim(COALESCE(p_code, '')));
    v_name text := btrim(COALESCE(p_name, ''));
    v_just text := btrim(COALESCE(p_justification, ''));
BEGIN
    IF v_caller IS NULL OR NOT (
        public.caller_is_pme()
        OR public.caller_is_bd()
        OR public.caller_has_role('Director')
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Only PME, BD, Director, or MasterAdmin may manage project schemes';
    END IF;
    IF v_code !~ '^[A-Z0-9_-]{2,16}$' THEN
        RAISE EXCEPTION 'Scheme code must be 2–16 uppercase letters, digits, hyphens, or underscores';
    END IF;
    IF length(v_name) = 0 THEN
        RAISE EXCEPTION 'Scheme name is required';
    END IF;
    IF p_scheme_group NOT IN ('INTERNAL', 'CSIR_HQ', 'EXTERNAL_GRANT', 'COMMERCIAL_BD') THEN
        RAISE EXCEPTION 'Invalid scheme group: %', COALESCE(p_scheme_group, 'NULL');
    END IF;
    IF COALESCE(p_default_overhead_pct, 0) < 0 OR COALESCE(p_default_overhead_pct, 0) > 100 THEN
        RAISE EXCEPTION 'Default overhead percent must be between 0 and 100';
    END IF;
    IF length(v_just) < 10 THEN
        RAISE EXCEPTION 'Provide a justification of at least 10 characters (e.g., CSIR HQ OM or institute circular)';
    END IF;

    INSERT INTO public.project_schemes (
        code, name, scheme_group, default_overhead_pct, requires_bd_vetting,
        requires_mou, active, justification, created_by
    ) VALUES (
        v_code, v_name, p_scheme_group, COALESCE(p_default_overhead_pct, 0),
        COALESCE(p_requires_bd_vetting, false), COALESCE(p_requires_mou, false),
        COALESCE(p_active, true), v_just, v_caller
    )
    ON CONFLICT (code) DO UPDATE
       SET name = EXCLUDED.name,
           scheme_group = EXCLUDED.scheme_group,
           default_overhead_pct = EXCLUDED.default_overhead_pct,
           requires_bd_vetting = EXCLUDED.requires_bd_vetting,
           requires_mou = EXCLUDED.requires_mou,
           active = EXCLUDED.active,
           justification = EXCLUDED.justification,
           updated_at = now();

    RETURN v_code;
END;
$$;

REVOKE ALL ON FUNCTION public.project_scheme_save(text, text, text, numeric, boolean, boolean, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_scheme_save(text, text, text, numeric, boolean, boolean, boolean, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.project_scheme_category_save(
    p_code text,
    p_scheme_code text,
    p_name text,
    p_min_months integer DEFAULT NULL,
    p_max_months integer DEFAULT NULL,
    p_target_trl text DEFAULT NULL,
    p_allows_works_head boolean DEFAULT false,
    p_active boolean DEFAULT true,
    p_justification text DEFAULT ''
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_code text := upper(btrim(COALESCE(p_code, '')));
    v_scheme text := upper(btrim(COALESCE(p_scheme_code, '')));
    v_name text := btrim(COALESCE(p_name, ''));
    v_just text := btrim(COALESCE(p_justification, ''));
BEGIN
    IF v_caller IS NULL OR NOT (
        public.caller_is_pme()
        OR public.caller_is_bd()
        OR public.caller_has_role('Director')
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Only PME, BD, Director, or MasterAdmin may manage project scheme categories';
    END IF;
    IF v_code !~ '^[A-Z0-9_-]{2,16}$' THEN
        RAISE EXCEPTION 'Category code must be 2–16 uppercase letters, digits, hyphens, or underscores';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.project_schemes WHERE code = v_scheme) THEN
        RAISE EXCEPTION 'Scheme code % does not exist', v_scheme;
    END IF;
    IF length(v_name) = 0 THEN
        RAISE EXCEPTION 'Category name is required';
    END IF;
    IF (p_min_months IS NOT NULL AND p_min_months <= 0)
       OR (p_max_months IS NOT NULL AND p_max_months <= 0)
       OR (p_min_months IS NOT NULL AND p_max_months IS NOT NULL AND p_max_months < p_min_months) THEN
        RAISE EXCEPTION 'Duration months must be positive with max_months >= min_months';
    END IF;
    IF length(v_just) < 10 THEN
        RAISE EXCEPTION 'Provide a justification of at least 10 characters (e.g., CSIR HQ OM or institute circular)';
    END IF;

    INSERT INTO public.project_scheme_categories (
        code, scheme_code, name, min_months, max_months, target_trl,
        allows_works_head, active, justification, created_by
    ) VALUES (
        v_code, v_scheme, v_name, p_min_months, p_max_months,
        NULLIF(btrim(COALESCE(p_target_trl, '')), ''),
        COALESCE(p_allows_works_head, false), COALESCE(p_active, true),
        v_just, v_caller
    )
    ON CONFLICT (code) DO UPDATE
       SET scheme_code = EXCLUDED.scheme_code,
           name = EXCLUDED.name,
           min_months = EXCLUDED.min_months,
           max_months = EXCLUDED.max_months,
           target_trl = EXCLUDED.target_trl,
           allows_works_head = EXCLUDED.allows_works_head,
           active = EXCLUDED.active,
           justification = EXCLUDED.justification,
           updated_at = now();

    RETURN v_code;
END;
$$;

REVOKE ALL ON FUNCTION public.project_scheme_category_save(text, text, text, integer, integer, text, boolean, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_scheme_category_save(text, text, text, integer, integer, text, boolean, boolean, text) TO authenticated, service_role;
