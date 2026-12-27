-- 20261227000004_bd_crm_mous_technologies.sql
-- Wave 4 — Business Development Hub Maturity:
--   1. Unified Client & Partner CRM (`bd_organizations`, `bd_contacts`)
--   2. Deal Pipeline extensions on `outside_threads` + conversion RPCs
--   3. Full MoU/NDA/MTA lifecycle on `mous` + `mou_obligations`
--   4. Institute-wide Technology Catalog extensions on `technologies`

-- ── 1. Client & Partner CRM ─────────────────────────────────────────────────

CREATE SEQUENCE IF NOT EXISTS public.bd_org_code_seq START 1;
CREATE SEQUENCE IF NOT EXISTS public.bd_mou_code_seq START 1;
CREATE SEQUENCE IF NOT EXISTS public.bd_tech_code_seq START 1;

CREATE TABLE IF NOT EXISTS public.bd_organizations (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    org_code text UNIQUE DEFAULT ('ORG-' || lpad(nextval('public.bd_org_code_seq')::text, 4, '0')),
    name text NOT NULL CHECK (length(btrim(name)) > 0),
    org_type text NOT NULL DEFAULT 'INDUSTRY' CHECK (org_type = ANY (ARRAY[
        'INDUSTRY'::text, 'MSME'::text, 'STARTUP'::text, 'PSU'::text,
        'GOVT_MINISTRY'::text, 'ACADEMIC'::text, 'INTERNATIONAL'::text, 'NGO'::text
    ])),
    sector text NOT NULL DEFAULT '',
    gstin text,
    pan text,
    website text,
    city text NOT NULL DEFAULT '',
    state text NOT NULL DEFAULT '',
    country text NOT NULL DEFAULT 'India',
    tier text NOT NULL DEFAULT 'PROSPECT' CHECK (tier = ANY (ARRAY[
        'STRATEGIC'::text, 'ACTIVE'::text, 'PROSPECT'::text, 'DORMANT'::text
    ])),
    account_manager_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    notes text NOT NULL DEFAULT '',
    created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.bd_contacts (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    organization_id uuid NOT NULL REFERENCES public.bd_organizations(id) ON DELETE CASCADE,
    full_name text NOT NULL CHECK (length(btrim(full_name)) > 0),
    designation text NOT NULL DEFAULT '',
    email text NOT NULL DEFAULT '',
    phone text NOT NULL DEFAULT '',
    is_primary boolean NOT NULL DEFAULT false,
    notes text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS bd_organizations_type_idx ON public.bd_organizations (org_type);
CREATE INDEX IF NOT EXISTS bd_contacts_org_idx ON public.bd_contacts (organization_id);

ALTER TABLE public.bd_organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bd_contacts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.bd_organizations, public.bd_contacts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.bd_organizations, public.bd_contacts TO authenticated;
GRANT ALL ON TABLE public.bd_organizations, public.bd_contacts TO service_role;

DROP POLICY IF EXISTS bd_organizations_select ON public.bd_organizations;
CREATE POLICY bd_organizations_select ON public.bd_organizations
    FOR SELECT TO authenticated USING (public.caller_is_verified());

DROP POLICY IF EXISTS bd_contacts_select ON public.bd_contacts;
CREATE POLICY bd_contacts_select ON public.bd_contacts
    FOR SELECT TO authenticated USING (public.caller_is_verified());

DROP TRIGGER IF EXISTS trg_bd_organizations_updated_at ON public.bd_organizations;
CREATE TRIGGER trg_bd_organizations_updated_at BEFORE UPDATE ON public.bd_organizations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_bd_contacts_updated_at ON public.bd_contacts;
CREATE TRIGGER trg_bd_contacts_updated_at BEFORE UPDATE ON public.bd_contacts FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Link CRM organizations across BD & Project tables
ALTER TABLE public.outside_threads ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.bd_organizations(id) ON DELETE SET NULL;
ALTER TABLE public.mous ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.bd_organizations(id) ON DELETE SET NULL;
ALTER TABLE public.tech_transfers ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.bd_organizations(id) ON DELETE SET NULL;
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.bd_organizations(id) ON DELETE SET NULL;
ALTER TABLE public.proposals ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.bd_organizations(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS outside_threads_org_idx ON public.outside_threads (organization_id) WHERE organization_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS mous_org_idx ON public.mous (organization_id) WHERE organization_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS tech_transfers_org_idx ON public.tech_transfers (organization_id) WHERE organization_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS projects_org_idx ON public.projects (organization_id) WHERE organization_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS proposals_org_idx ON public.proposals (organization_id) WHERE organization_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.bd_organization_save(
    p_id uuid,
    p_name text,
    p_org_type text DEFAULT 'INDUSTRY',
    p_sector text DEFAULT '',
    p_gstin text DEFAULT NULL,
    p_pan text DEFAULT NULL,
    p_website text DEFAULT NULL,
    p_city text DEFAULT '',
    p_state text DEFAULT '',
    p_country text DEFAULT 'India',
    p_tier text DEFAULT 'PROSPECT',
    p_notes text DEFAULT ''
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_id uuid;
BEGIN
    IF v_caller IS NULL OR NOT (
        public.caller_is_bd()
        OR public.caller_is_pme()
        OR public.caller_has_role('Director')
        OR public.caller_has_role('HOD')
        OR public.caller_has_role('DivisionHead')
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Not authorized to manage BD organizations';
    END IF;
    IF length(btrim(coalesce(p_name, ''))) = 0 THEN
        RAISE EXCEPTION 'Organization name is required';
    END IF;

    IF p_id IS NULL THEN
        INSERT INTO public.bd_organizations (
            name, org_type, sector, gstin, pan, website, city, state, country, tier, notes,
            account_manager_user_id, created_by
        ) VALUES (
            btrim(p_name), coalesce(p_org_type, 'INDUSTRY'), coalesce(btrim(p_sector), ''),
            NULLIF(upper(btrim(coalesce(p_gstin, ''))), ''),
            NULLIF(upper(btrim(coalesce(p_pan, ''))), ''),
            NULLIF(btrim(coalesce(p_website, '')), ''),
            coalesce(btrim(p_city), ''), coalesce(btrim(p_state), ''),
            coalesce(NULLIF(btrim(p_country), ''), 'India'),
            coalesce(p_tier, 'PROSPECT'), coalesce(btrim(p_notes), ''),
            v_caller, v_caller
        )
        RETURNING id INTO v_id;
    ELSE
        UPDATE public.bd_organizations
           SET name = btrim(p_name),
               org_type = coalesce(p_org_type, org_type),
               sector = coalesce(btrim(p_sector), sector),
               gstin = NULLIF(upper(btrim(coalesce(p_gstin, ''))), ''),
               pan = NULLIF(upper(btrim(coalesce(p_pan, ''))), ''),
               website = NULLIF(btrim(coalesce(p_website, '')), ''),
               city = coalesce(btrim(p_city), city),
               state = coalesce(btrim(p_state), state),
               country = coalesce(NULLIF(btrim(p_country), ''), country),
               tier = coalesce(p_tier, tier),
               notes = coalesce(btrim(p_notes), notes),
               updated_at = now()
         WHERE id = p_id
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN RAISE EXCEPTION 'Organization not found'; END IF;
    END IF;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.bd_contact_save(
    p_id uuid,
    p_organization_id uuid,
    p_full_name text,
    p_designation text DEFAULT '',
    p_email text DEFAULT '',
    p_phone text DEFAULT '',
    p_is_primary boolean DEFAULT false,
    p_notes text DEFAULT ''
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_id uuid;
BEGIN
    IF v_caller IS NULL OR NOT (
        public.caller_is_bd()
        OR public.caller_is_pme()
        OR public.caller_has_role('Director')
        OR public.caller_has_role('HOD')
        OR public.caller_has_role('DivisionHead')
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Not authorized to manage BD contacts';
    END IF;
    IF length(btrim(coalesce(p_full_name, ''))) = 0 THEN
        RAISE EXCEPTION 'Contact full name is required';
    END IF;
    IF p_id IS NULL THEN
        INSERT INTO public.bd_contacts (
            organization_id, full_name, designation, email, phone, is_primary, notes
        ) VALUES (
            p_organization_id, btrim(p_full_name), coalesce(btrim(p_designation), ''),
            coalesce(btrim(p_email), ''), coalesce(btrim(p_phone), ''),
            coalesce(p_is_primary, false), coalesce(btrim(p_notes), '')
        )
        RETURNING id INTO v_id;
    ELSE
        UPDATE public.bd_contacts
           SET full_name = btrim(p_full_name),
               designation = coalesce(btrim(p_designation), designation),
               email = coalesce(btrim(p_email), email),
               phone = coalesce(btrim(p_phone), phone),
               is_primary = coalesce(p_is_primary, is_primary),
               notes = coalesce(btrim(p_notes), notes),
               updated_at = now()
         WHERE id = p_id AND organization_id = p_organization_id
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN RAISE EXCEPTION 'Contact not found'; END IF;
    END IF;
    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.bd_organization_save(uuid, text, text, text, text, text, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bd_organization_save(uuid, text, text, text, text, text, text, text, text, text, text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.bd_contact_save(uuid, uuid, text, text, text, text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bd_contact_save(uuid, uuid, text, text, text, text, boolean, text) TO authenticated, service_role;

-- ── 2. Promote outside_threads to BD Deal Pipeline ──────────────────────────

ALTER TABLE public.outside_threads
    ADD COLUMN IF NOT EXISTS deal_kind text NOT NULL DEFAULT 'MOU',
    ADD COLUMN IF NOT EXISTS estimated_value_inr numeric(14,2),
    ADD COLUMN IF NOT EXISTS probability_pct smallint NOT NULL DEFAULT 30,
    ADD COLUMN IF NOT EXISTS expected_close_date date,
    ADD COLUMN IF NOT EXISTS converted_proposal_id uuid REFERENCES public.proposals(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS converted_mou_id uuid REFERENCES public.mous(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS converted_transfer_id uuid REFERENCES public.tech_transfers(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS lost_reason text;

ALTER TABLE public.outside_threads
    DROP CONSTRAINT IF EXISTS outside_threads_deal_kind_check,
    ADD CONSTRAINT outside_threads_deal_kind_check CHECK (deal_kind = ANY (ARRAY[
        'SSP'::text, 'CNP'::text, 'TSP'::text, 'CLP'::text, 'MOU'::text,
        'NDA'::text, 'LICENSE'::text, 'JOINT_DEV'::text, 'GRANT'::text
    ])),
    DROP CONSTRAINT IF EXISTS outside_threads_est_val_check,
    ADD CONSTRAINT outside_threads_est_val_check CHECK (estimated_value_inr IS NULL OR estimated_value_inr >= 0),
    DROP CONSTRAINT IF EXISTS outside_threads_prob_check,
    ADD CONSTRAINT outside_threads_prob_check CHECK (probability_pct BETWEEN 0 AND 100);

CREATE OR REPLACE FUNCTION public.bd_deal_save(
    p_id uuid,
    p_partner_name text,
    p_partner_type text,
    p_division_code text,
    p_organization_id uuid DEFAULT NULL,
    p_deal_kind text DEFAULT 'MOU',
    p_estimated_value_inr numeric DEFAULT NULL,
    p_probability_pct integer DEFAULT 30,
    p_expected_close_date date DEFAULT NULL,
    p_purpose text DEFAULT '',
    p_next_step text DEFAULT '',
    p_next_step_by text DEFAULT 'US',
    p_next_step_due date DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_id uuid;
    v_name text := btrim(coalesce(p_partner_name, ''));
BEGIN
    IF v_caller IS NULL OR NOT public.caller_is_in_division(p_division_code) THEN
        RAISE EXCEPTION 'Not authorized to manage deals for this division';
    END IF;
    IF p_organization_id IS NOT NULL AND v_name = '' THEN
        SELECT name INTO v_name FROM public.bd_organizations WHERE id = p_organization_id;
    END IF;
    IF v_name = '' THEN
        RAISE EXCEPTION 'Partner name is required';
    END IF;
    IF p_probability_pct < 0 OR p_probability_pct > 100 THEN
        RAISE EXCEPTION 'Probability must be between 0 and 100';
    END IF;

    IF p_id IS NULL THEN
        INSERT INTO public.outside_threads (
            partner_name, partner_type, division_code, owner_staff_id, purpose,
            next_step, next_step_by, next_step_due,
            organization_id, deal_kind, estimated_value_inr, probability_pct, expected_close_date
        ) VALUES (
            v_name, coalesce(NULLIF(btrim(p_partner_type), ''), 'Industry'), p_division_code,
            public.caller_staff_id(), coalesce(btrim(p_purpose), ''),
            coalesce(btrim(p_next_step), ''), coalesce(p_next_step_by, 'US'), p_next_step_due,
            p_organization_id, coalesce(p_deal_kind, 'MOU'), p_estimated_value_inr,
            coalesce(p_probability_pct, 30)::smallint, p_expected_close_date
        )
        RETURNING id INTO v_id;
    ELSE
        UPDATE public.outside_threads
           SET partner_name = v_name,
               partner_type = coalesce(NULLIF(btrim(p_partner_type), ''), partner_type),
               division_code = p_division_code,
               organization_id = p_organization_id,
               deal_kind = coalesce(p_deal_kind, deal_kind),
               estimated_value_inr = p_estimated_value_inr,
               probability_pct = coalesce(p_probability_pct, probability_pct)::smallint,
               expected_close_date = p_expected_close_date,
               purpose = coalesce(btrim(p_purpose), purpose),
               next_step = coalesce(btrim(p_next_step), next_step),
               next_step_by = coalesce(p_next_step_by, next_step_by),
               next_step_due = p_next_step_due
         WHERE id = p_id
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN RAISE EXCEPTION 'Deal not found'; END IF;
    END IF;
    RETURN v_id;
END;
$$;

-- ── 3. Full MoU / NDA / MTA Lifecycle & Obligations ─────────────────────────

ALTER TABLE public.mous
    ADD COLUMN IF NOT EXISTS mou_code text,
    ADD COLUMN IF NOT EXISTS agreement_kind text NOT NULL DEFAULT 'MOU',
    ADD COLUMN IF NOT EXISTS pi_staff_id text REFERENCES public.staff("ID") ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS workflow_status text NOT NULL DEFAULT 'ACTIVE',
    ADD COLUMN IF NOT EXISTS auto_renew boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS renewal_of_mou_id uuid REFERENCES public.mous(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS signed_document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS mous_mou_code_key ON public.mous (mou_code) WHERE mou_code IS NOT NULL;

ALTER TABLE public.mous
    DROP CONSTRAINT IF EXISTS mous_agreement_kind_check,
    ADD CONSTRAINT mous_agreement_kind_check CHECK (agreement_kind = ANY (ARRAY[
        'MOU'::text, 'NDA'::text, 'MTA'::text, 'MOA'::text, 'COLLABORATION'::text
    ])),
    DROP CONSTRAINT IF EXISTS mous_workflow_status_check,
    ADD CONSTRAINT mous_workflow_status_check CHECK (workflow_status = ANY (ARRAY[
        'DRAFT'::text, 'BD_REVIEW'::text, 'LEGAL_REVIEW'::text, 'DIRECTOR_APPROVED'::text,
        'SIGNED'::text, 'ACTIVE'::text, 'UNDER_RENEWAL'::text, 'EXPIRED'::text, 'TERMINATED'::text
    ]));

CREATE TABLE IF NOT EXISTS public.mou_obligations (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    mou_id uuid NOT NULL REFERENCES public.mous(id) ON DELETE CASCADE,
    title text NOT NULL CHECK (length(btrim(title)) > 0),
    party text NOT NULL DEFAULT 'CSIR' CHECK (party = ANY (ARRAY['CSIR'::text, 'PARTNER'::text, 'JOINT'::text])),
    due_date date,
    status text NOT NULL DEFAULT 'OPEN' CHECK (status = ANY (ARRAY['OPEN'::text, 'DONE'::text, 'OVERDUE'::text])),
    owner_staff_id text REFERENCES public.staff("ID") ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS mou_obligations_mou_idx ON public.mou_obligations (mou_id);

ALTER TABLE public.mou_obligations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mou_obligations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.mou_obligations TO authenticated;
GRANT ALL ON TABLE public.mou_obligations TO service_role;

DROP POLICY IF EXISTS mou_obligations_select ON public.mou_obligations;
CREATE POLICY mou_obligations_select ON public.mou_obligations
    FOR SELECT TO authenticated USING (public.caller_is_verified());

DROP TRIGGER IF EXISTS trg_mou_obligations_updated_at ON public.mou_obligations;
CREATE TRIGGER trg_mou_obligations_updated_at BEFORE UPDATE ON public.mou_obligations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.bd_mou_save(
    p_id uuid,
    p_partner_name text,
    p_partner_type text,
    p_agreement_kind text DEFAULT 'MOU',
    p_organization_id uuid DEFAULT NULL,
    p_purpose text DEFAULT '',
    p_signed_date date DEFAULT NULL,
    p_valid_until date DEFAULT NULL,
    p_division_code text DEFAULT NULL,
    p_pi_staff_id text DEFAULT NULL,
    p_project_id text DEFAULT NULL,
    p_auto_renew boolean DEFAULT false,
    p_remarks text DEFAULT NULL,
    p_signed_document_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_id uuid;
    v_name text := btrim(coalesce(p_partner_name, ''));
    v_code text;
    v_wf text;
BEGIN
    IF v_caller IS NULL OR NOT (
        public.caller_is_bd()
        OR public.caller_is_pme()
        OR public.caller_has_role('Director')
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Only BD, PME, Director, or MasterAdmin may manage MoUs';
    END IF;
    IF p_organization_id IS NOT NULL AND v_name = '' THEN
        SELECT name INTO v_name FROM public.bd_organizations WHERE id = p_organization_id;
    END IF;
    IF v_name = '' THEN RAISE EXCEPTION 'Partner name is required'; END IF;
    IF p_signed_date IS NOT NULL AND p_valid_until IS NOT NULL AND p_valid_until < p_signed_date THEN
        RAISE EXCEPTION 'valid_until cannot be before signed_date';
    END IF;

    IF p_id IS NULL THEN
        v_code := upper(coalesce(p_agreement_kind, 'MOU')) || '-' || extract(year FROM public.ist_today())::int || '-' || lpad(nextval('public.bd_mou_code_seq')::text, 4, '0');
        v_wf := CASE WHEN p_signed_date IS NOT NULL THEN 'ACTIVE' ELSE 'DRAFT' END;
        INSERT INTO public.mous (
            mou_code, partner_name, partner_type, agreement_kind, organization_id,
            purpose, signed_date, valid_until, status, workflow_status,
            division_code, pi_staff_id, project_id, auto_renew, remarks, signed_document_id
        ) VALUES (
            v_code, v_name, coalesce(NULLIF(btrim(p_partner_type), ''), 'Industry'),
            coalesce(p_agreement_kind, 'MOU'), p_organization_id,
            coalesce(btrim(p_purpose), ''), p_signed_date, p_valid_until,
            'Active', v_wf,
            NULLIF(btrim(coalesce(p_division_code, '')), ''),
            NULLIF(btrim(coalesce(p_pi_staff_id, '')), ''),
            NULLIF(btrim(coalesce(p_project_id, '')), ''),
            coalesce(p_auto_renew, false),
            NULLIF(btrim(coalesce(p_remarks, '')), ''),
            p_signed_document_id
        )
        RETURNING id INTO v_id;
    ELSE
        UPDATE public.mous
           SET partner_name = v_name,
               partner_type = coalesce(NULLIF(btrim(p_partner_type), ''), partner_type),
               agreement_kind = coalesce(p_agreement_kind, agreement_kind),
               organization_id = p_organization_id,
               purpose = coalesce(btrim(p_purpose), purpose),
               signed_date = p_signed_date,
               valid_until = p_valid_until,
               division_code = NULLIF(btrim(coalesce(p_division_code, '')), ''),
               pi_staff_id = NULLIF(btrim(coalesce(p_pi_staff_id, '')), ''),
               project_id = NULLIF(btrim(coalesce(p_project_id, '')), ''),
               auto_renew = coalesce(p_auto_renew, auto_renew),
               remarks = NULLIF(btrim(coalesce(p_remarks, '')), ''),
               signed_document_id = coalesce(p_signed_document_id, signed_document_id)
         WHERE id = p_id
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN RAISE EXCEPTION 'MoU not found'; END IF;
    END IF;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.bd_mou_transition(
    p_mou_id uuid,
    p_workflow_status text,
    p_signed_date date DEFAULT NULL,
    p_valid_until date DEFAULT NULL,
    p_remarks text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_wf text := upper(btrim(coalesce(p_workflow_status, '')));
    v_legacy text;
BEGIN
    IF v_caller IS NULL OR NOT (
        public.caller_is_bd()
        OR public.caller_is_pme()
        OR public.caller_has_role('Director')
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Only BD, PME, Director, or MasterAdmin may transition MoUs';
    END IF;
    IF v_wf NOT IN ('DRAFT','BD_REVIEW','LEGAL_REVIEW','DIRECTOR_APPROVED','SIGNED','ACTIVE','UNDER_RENEWAL','EXPIRED','TERMINATED') THEN
        RAISE EXCEPTION 'Invalid MoU workflow status: %', v_wf;
    END IF;
    v_legacy := CASE v_wf
        WHEN 'UNDER_RENEWAL' THEN 'Under Renewal'
        WHEN 'EXPIRED' THEN 'Expired'
        WHEN 'TERMINATED' THEN 'Terminated'
        ELSE 'Active'
    END;

    UPDATE public.mous
       SET workflow_status = v_wf,
           status = v_legacy,
           signed_date = coalesce(p_signed_date, signed_date),
           valid_until = coalesce(p_valid_until, valid_until),
           remarks = coalesce(NULLIF(btrim(p_remarks), ''), remarks)
     WHERE id = p_mou_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'MoU not found'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.bd_mou_renew(
    p_mou_id uuid,
    p_new_valid_until date,
    p_remarks text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_old public.mous%ROWTYPE;
    v_new_id uuid;
    v_code text;
BEGIN
    IF v_caller IS NULL OR NOT (
        public.caller_is_bd()
        OR public.caller_is_pme()
        OR public.caller_has_role('Director')
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Only BD, PME, Director, or MasterAdmin may renew MoUs';
    END IF;
    SELECT * INTO v_old FROM public.mous WHERE id = p_mou_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'MoU not found'; END IF;
    IF p_new_valid_until IS NULL THEN RAISE EXCEPTION 'New valid_until date is required'; END IF;

    v_code := v_old.agreement_kind || '-' || extract(year FROM public.ist_today())::int || '-' || lpad(nextval('public.bd_mou_code_seq')::text, 4, '0');
    INSERT INTO public.mous (
        mou_code, partner_name, partner_type, agreement_kind, organization_id,
        purpose, signed_date, valid_until, status, workflow_status,
        division_code, pi_staff_id, project_id, auto_renew, renewal_of_mou_id, remarks
    ) VALUES (
        v_code, v_old.partner_name, v_old.partner_type, v_old.agreement_kind, v_old.organization_id,
        v_old.purpose, public.ist_today(), p_new_valid_until, 'Active', 'ACTIVE',
        v_old.division_code, v_old.pi_staff_id, v_old.project_id, v_old.auto_renew, p_mou_id,
        coalesce(NULLIF(btrim(p_remarks), ''), 'Renewed from ' || coalesce(v_old.mou_code, p_mou_id::text))
    )
    RETURNING id INTO v_new_id;

    UPDATE public.mous SET status = 'Expired', workflow_status = 'EXPIRED' WHERE id = p_mou_id;
    RETURN v_new_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.bd_mou_obligation_save(
    p_id uuid,
    p_mou_id uuid,
    p_title text,
    p_party text DEFAULT 'CSIR',
    p_due_date date DEFAULT NULL,
    p_owner_staff_id text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_id uuid;
BEGIN
    IF v_caller IS NULL OR NOT (
        public.caller_is_bd()
        OR public.caller_is_pme()
        OR public.caller_has_role('Director')
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Not authorized to manage MoU obligations';
    END IF;
    IF p_id IS NULL THEN
        INSERT INTO public.mou_obligations (mou_id, title, party, due_date, owner_staff_id)
        VALUES (p_mou_id, btrim(p_title), coalesce(p_party, 'CSIR'), p_due_date, NULLIF(btrim(coalesce(p_owner_staff_id, '')), ''))
        RETURNING id INTO v_id;
    ELSE
        UPDATE public.mou_obligations
           SET title = btrim(p_title),
               party = coalesce(p_party, party),
               due_date = p_due_date,
               owner_staff_id = NULLIF(btrim(coalesce(p_owner_staff_id, '')), ''),
               updated_at = now()
         WHERE id = p_id AND mou_id = p_mou_id
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN RAISE EXCEPTION 'Obligation not found'; END IF;
    END IF;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.bd_mou_obligation_toggle(
    p_id uuid,
    p_status text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
BEGIN
    IF v_caller IS NULL OR NOT (
        public.caller_is_bd()
        OR public.caller_is_pme()
        OR public.caller_has_role('Director')
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Not authorized to update MoU obligation';
    END IF;
    UPDATE public.mou_obligations SET status = upper(btrim(p_status)), updated_at = now() WHERE id = p_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Obligation not found'; END IF;
END;
$$;

-- Deal conversion RPCs (defined after bd_mou_save / mous extensions exist)
CREATE OR REPLACE FUNCTION public.bd_deal_convert_to_mou(
    p_thread_id uuid,
    p_agreement_kind text DEFAULT 'MOU',
    p_signed_date date DEFAULT NULL,
    p_valid_until date DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_t public.outside_threads%ROWTYPE;
    v_mou_id uuid;
    v_pt text;
BEGIN
    IF v_caller IS NULL OR NOT (
        public.caller_is_bd()
        OR public.caller_is_pme()
        OR public.caller_has_role('Director')
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Only BD, PME, Director, or MasterAdmin may convert deals to MoUs';
    END IF;
    SELECT * INTO v_t FROM public.outside_threads WHERE id = p_thread_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Deal not found'; END IF;
    v_pt := CASE WHEN v_t.partner_type IN ('Academic','Industry','Government','International','Other') THEN v_t.partner_type ELSE 'Industry' END;

    v_mou_id := public.bd_mou_save(
        NULL, v_t.partner_name, v_pt, p_agreement_kind, v_t.organization_id,
        v_t.purpose, p_signed_date, p_valid_until, v_t.division_code, v_t.owner_staff_id, NULL, false,
        'Converted from BD pipeline deal'
    );

    UPDATE public.outside_threads
       SET converted_mou_id = v_mou_id,
           stage = CASE WHEN p_signed_date IS NOT NULL THEN 'SIGNED' ELSE 'DRAFT_AGREEMENT' END
     WHERE id = p_thread_id;

    RETURN v_mou_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.bd_deal_convert_to_transfer(
    p_thread_id uuid,
    p_technology_title text,
    p_agreement_type text DEFAULT 'License',
    p_value_lakhs numeric DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_t public.outside_threads%ROWTYPE;
    v_tt_id uuid;
    v_lt text;
BEGIN
    IF v_caller IS NULL OR NOT (
        public.caller_is_bd()
        OR public.caller_is_pme()
        OR public.caller_has_role('Director')
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Only BD, PME, Director, or MasterAdmin may convert deals to tech transfers';
    END IF;
    SELECT * INTO v_t FROM public.outside_threads WHERE id = p_thread_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Deal not found'; END IF;
    v_lt := CASE WHEN v_t.partner_type IN ('Industry','Startup','PSU','Government','Other') THEN v_t.partner_type ELSE 'Industry' END;

    INSERT INTO public.tech_transfers (
        technology_title, licensee, licensee_type, agreement_type, agreement_date,
        value_lakhs, status, division_code, organization_id, remarks
    ) VALUES (
        btrim(coalesce(NULLIF(p_technology_title, ''), v_t.purpose, v_t.partner_name || ' Technology')),
        v_t.partner_name, v_lt, coalesce(p_agreement_type, 'License'), public.ist_today(),
        p_value_lakhs, 'Under Negotiation', v_t.division_code, v_t.organization_id,
        'Converted from BD pipeline deal'
    )
    RETURNING id INTO v_tt_id;

    UPDATE public.outside_threads
       SET converted_transfer_id = v_tt_id,
           stage = 'SIGNED'
     WHERE id = p_thread_id;

    RETURN v_tt_id;
END;
$$;

REVOKE ALL ON FUNCTION public.bd_deal_save(uuid, text, text, text, uuid, text, numeric, integer, date, text, text, text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bd_deal_save(uuid, text, text, text, uuid, text, numeric, integer, date, text, text, text, date) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.bd_mou_save(uuid, text, text, text, uuid, text, date, date, text, text, text, boolean, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bd_mou_save(uuid, text, text, text, uuid, text, date, date, text, text, text, boolean, text, uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.bd_mou_transition(uuid, text, date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bd_mou_transition(uuid, text, date, date, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.bd_mou_renew(uuid, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bd_mou_renew(uuid, date, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.bd_mou_obligation_save(uuid, uuid, text, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bd_mou_obligation_save(uuid, uuid, text, text, date, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.bd_mou_obligation_toggle(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bd_mou_obligation_toggle(uuid, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.bd_deal_convert_to_mou(uuid, text, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bd_deal_convert_to_mou(uuid, text, date, date) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.bd_deal_convert_to_transfer(uuid, text, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bd_deal_convert_to_transfer(uuid, text, text, numeric) TO authenticated, service_role;

-- ── 4. Institute-Wide Technology Catalog ────────────────────────────────────

ALTER TABLE public.technologies
    ADD COLUMN IF NOT EXISTS tech_code text,
    ADD COLUMN IF NOT EXISTS summary text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS application_sectors text[] NOT NULL DEFAULT '{}'::text[],
    ADD COLUMN IF NOT EXISTS source_project_id text REFERENCES public.projects("ProjectID") ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS commercial_status text NOT NULL DEFAULT 'R_AND_D',
    ADD COLUMN IF NOT EXISTS indicative_fee_inr numeric(14,2),
    ADD COLUMN IF NOT EXISTS brochure_document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS technologies_tech_code_key ON public.technologies (tech_code) WHERE tech_code IS NOT NULL;

ALTER TABLE public.technologies
    DROP CONSTRAINT IF EXISTS technologies_commercial_status_check,
    ADD CONSTRAINT technologies_commercial_status_check CHECK (commercial_status = ANY (ARRAY[
        'R_AND_D'::text, 'READY_FOR_TRANSFER'::text, 'MARKETING'::text,
        'LICENSED_NON_EXCLUSIVE'::text, 'LICENSED_EXCLUSIVE'::text, 'WITHDRAWN'::text
    ])),
    DROP CONSTRAINT IF EXISTS technologies_indicative_fee_check,
    ADD CONSTRAINT technologies_indicative_fee_check CHECK (indicative_fee_inr IS NULL OR indicative_fee_inr >= 0);

CREATE OR REPLACE FUNCTION public.bd_technology_save(
    p_id uuid,
    p_title text,
    p_division_code text,
    p_lead_staff_id text DEFAULT NULL,
    p_thrust_area text DEFAULT '',
    p_trl integer DEFAULT 1,
    p_summary text DEFAULT '',
    p_application_sectors text[] DEFAULT '{}'::text[],
    p_source_project_id text DEFAULT NULL,
    p_commercial_status text DEFAULT 'R_AND_D',
    p_indicative_fee_inr numeric DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_id uuid;
    v_code text;
BEGIN
    IF v_caller IS NULL OR NOT public.caller_is_in_division(p_division_code) THEN
        RAISE EXCEPTION 'Not authorized to manage technologies for this division';
    END IF;
    IF length(btrim(coalesce(p_title, ''))) = 0 THEN
        RAISE EXCEPTION 'Technology title is required';
    END IF;
    IF p_trl < 1 OR p_trl > 9 THEN
        RAISE EXCEPTION 'TRL must be between 1 and 9';
    END IF;

    IF p_id IS NULL THEN
        v_code := 'TECH-' || extract(year FROM public.ist_today())::int || '-' || lpad(nextval('public.bd_tech_code_seq')::text, 4, '0');
        INSERT INTO public.technologies (
            tech_code, title, division_code, lead_staff_id, thrust_area, trl,
            summary, application_sectors, source_project_id, commercial_status, indicative_fee_inr
        ) VALUES (
            v_code, btrim(p_title), p_division_code,
            NULLIF(btrim(coalesce(p_lead_staff_id, '')), ''),
            coalesce(btrim(p_thrust_area), ''), p_trl::smallint,
            coalesce(btrim(p_summary), ''), coalesce(p_application_sectors, '{}'::text[]),
            NULLIF(btrim(coalesce(p_source_project_id, '')), ''),
            coalesce(p_commercial_status, 'R_AND_D'), p_indicative_fee_inr
        )
        RETURNING id INTO v_id;
    ELSE
        UPDATE public.technologies
           SET title = btrim(p_title),
               division_code = p_division_code,
               lead_staff_id = NULLIF(btrim(coalesce(p_lead_staff_id, '')), ''),
               thrust_area = coalesce(btrim(p_thrust_area), thrust_area),
               trl = p_trl::smallint,
               trl_on = public.ist_today(),
               summary = coalesce(btrim(p_summary), summary),
               application_sectors = coalesce(p_application_sectors, application_sectors),
               source_project_id = NULLIF(btrim(coalesce(p_source_project_id, '')), ''),
               commercial_status = coalesce(p_commercial_status, commercial_status),
               indicative_fee_inr = p_indicative_fee_inr
         WHERE id = p_id
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN RAISE EXCEPTION 'Technology not found'; END IF;
    END IF;
    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.bd_technology_save(uuid, text, text, text, text, integer, text, text[], text, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bd_technology_save(uuid, text, text, text, text, integer, text, text[], text, text, numeric) TO authenticated, service_role;
