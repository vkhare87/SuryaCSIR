-- 20261227000005_bd_commercialization_ip_revenue.sql
-- Wave 5 — Commercialization, Consultancy/Testing (CNP/TSP) Cost Sheets,
-- CSIR Revenue-Sharing Ledger & IP Prosecution / Annuity Tracking.
--
-- Separation of duties: FinanceAdmin (or MasterAdmin) confirms client payments,
-- transfer receipts, revenue approvals and disbursements. Neither PME nor BD
-- is added to caller_is_admin().

-- ── 1A. Consultancy (CNP) & Technical Services / Testing (TSP) ──────────────

CREATE SEQUENCE IF NOT EXISTS public.bd_service_code_seq START 1;

CREATE TABLE IF NOT EXISTS public.bd_service_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    request_code text UNIQUE,
    service_kind text NOT NULL CHECK (service_kind = ANY (ARRAY['CNP'::text, 'TSP'::text])),
    title text NOT NULL CHECK (length(btrim(title)) > 0),
    organization_id uuid REFERENCES public.bd_organizations(id) ON DELETE SET NULL,
    client_name text NOT NULL CHECK (length(btrim(client_name)) > 0),
    division_code text NOT NULL,
    lead_staff_id text REFERENCES public.staff("ID") ON DELETE SET NULL,
    project_id text REFERENCES public.projects("ProjectID") ON DELETE SET NULL,
    scope text NOT NULL DEFAULT '',
    status text NOT NULL DEFAULT 'INTAKE' CHECK (status = ANY (ARRAY[
        'INTAKE'::text, 'COSTED'::text, 'QUOTED'::text, 'WORK_ORDER_ISSUED'::text,
        'IN_PROGRESS'::text, 'REPORT_DELIVERED'::text, 'INVOICED'::text,
        'PAID'::text, 'CLOSED'::text, 'CANCELLED'::text
    ])),
    direct_cost_inr numeric(14,2) NOT NULL DEFAULT 0 CHECK (direct_cost_inr >= 0),
    overhead_pct numeric(5,2) NOT NULL DEFAULT 20 CHECK (overhead_pct >= 0 AND overhead_pct <= 100),
    overhead_inr numeric(14,2) NOT NULL DEFAULT 0 CHECK (overhead_inr >= 0),
    subtotal_inr numeric(14,2) NOT NULL DEFAULT 0 CHECK (subtotal_inr >= 0),
    gst_pct numeric(5,2) NOT NULL DEFAULT 18 CHECK (gst_pct >= 0 AND gst_pct <= 50),
    gst_inr numeric(14,2) NOT NULL DEFAULT 0 CHECK (gst_inr >= 0),
    total_inr numeric(14,2) NOT NULL DEFAULT 0 CHECK (total_inr >= 0),
    quote_valid_until date,
    work_order_ref text,
    work_order_date date,
    report_delivered_on date,
    invoice_ref text,
    payment_confirmed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    payment_confirmed_at timestamptz,
    payment_ref text,
    paid_amount_inr numeric(14,2) CHECK (paid_amount_inr IS NULL OR paid_amount_inr >= 0),
    created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.bd_service_cost_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    service_request_id uuid NOT NULL REFERENCES public.bd_service_requests(id) ON DELETE CASCADE,
    item_kind text NOT NULL DEFAULT 'MANPOWER' CHECK (item_kind = ANY (ARRAY[
        'MANPOWER'::text, 'EQUIPMENT'::text, 'CONSUMABLES'::text, 'TRAVEL'::text,
        'TESTING_SAMPLE'::text, 'EXTERNAL_LAB'::text, 'OTHER'::text
    ])),
    description text NOT NULL CHECK (length(btrim(description)) > 0),
    quantity numeric(10,2) NOT NULL DEFAULT 1 CHECK (quantity > 0),
    unit text NOT NULL DEFAULT 'unit',
    unit_rate_inr numeric(14,2) NOT NULL DEFAULT 0 CHECK (unit_rate_inr >= 0),
    amount_inr numeric(14,2) GENERATED ALWAYS AS (round(quantity * unit_rate_inr, 2)) STORED,
    equipment_id text REFERENCES public.equipment("UInsID") ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS bd_service_requests_status_idx ON public.bd_service_requests (status);
CREATE INDEX IF NOT EXISTS bd_service_requests_div_idx ON public.bd_service_requests (division_code);
CREATE INDEX IF NOT EXISTS bd_service_requests_org_idx ON public.bd_service_requests (organization_id) WHERE organization_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS bd_service_cost_items_req_idx ON public.bd_service_cost_items (service_request_id);

-- Internal non-DEFINER helper invoked by SECURITY DEFINER RPCs below.
CREATE OR REPLACE FUNCTION public.bd_service_recompute_totals(p_service_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_direct numeric(14,2);
    v_oh_pct numeric(5,2);
    v_gst_pct numeric(5,2);
    v_oh numeric(14,2);
    v_sub numeric(14,2);
    v_gst numeric(14,2);
BEGIN
    SELECT coalesce(sum(amount_inr), 0)::numeric(14,2)
      INTO v_direct
      FROM public.bd_service_cost_items
     WHERE service_request_id = p_service_id;

    SELECT overhead_pct, gst_pct
      INTO v_oh_pct, v_gst_pct
      FROM public.bd_service_requests
     WHERE id = p_service_id;

    IF NOT FOUND THEN
        RETURN;
    END IF;

    v_oh := round(v_direct * v_oh_pct / 100, 2);
    v_sub := v_direct + v_oh;
    v_gst := round(v_sub * v_gst_pct / 100, 2);

    UPDATE public.bd_service_requests
       SET direct_cost_inr = v_direct,
           overhead_inr = v_oh,
           subtotal_inr = v_sub,
           gst_inr = v_gst,
           total_inr = v_sub + v_gst,
           status = CASE WHEN status = 'INTAKE' AND v_direct > 0 THEN 'COSTED' ELSE status END,
           updated_at = now()
     WHERE id = p_service_id;
END;
$$;

REVOKE ALL ON FUNCTION public.bd_service_recompute_totals(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.bd_service_request_save(
    p_id uuid,
    p_service_kind text,
    p_title text,
    p_client_name text,
    p_division_code text,
    p_organization_id uuid DEFAULT NULL,
    p_lead_staff_id text DEFAULT NULL,
    p_project_id text DEFAULT NULL,
    p_scope text DEFAULT '',
    p_overhead_pct numeric DEFAULT NULL,
    p_gst_pct numeric DEFAULT NULL,
    p_quote_valid_until date DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_kind text := upper(btrim(coalesce(p_service_kind, '')));
    v_client text := btrim(coalesce(p_client_name, ''));
    v_oh numeric(5,2);
    v_gst numeric(5,2);
    v_oh_json jsonb;
    v_gst_json jsonb;
    v_code text;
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
        RAISE EXCEPTION 'Not authorized to manage consultancy/testing requests';
    END IF;
    IF v_kind NOT IN ('CNP', 'TSP') THEN
        RAISE EXCEPTION 'service_kind must be CNP or TSP';
    END IF;
    IF length(btrim(coalesce(p_title, ''))) = 0 THEN
        RAISE EXCEPTION 'Request title is required';
    END IF;
    IF p_organization_id IS NOT NULL AND v_client = '' THEN
        SELECT name INTO v_client FROM public.bd_organizations WHERE id = p_organization_id;
    END IF;
    IF v_client = '' THEN
        RAISE EXCEPTION 'Client name is required';
    END IF;

    -- Resolve CSIR rule defaults when omitted
    IF p_overhead_pct IS NOT NULL THEN
        v_oh := p_overhead_pct::numeric(5,2);
    ELSE
        BEGIN
            v_oh_json := public.csir_rule('bd.overhead_pct');
            v_oh := (v_oh_json ->> v_kind)::numeric(5,2);
        EXCEPTION WHEN OTHERS THEN
            v_oh := NULL;
        END;
        IF v_oh IS NULL THEN
            v_oh := CASE WHEN v_kind = 'CNP' THEN 25 ELSE 20 END;
        END IF;
    END IF;

    IF p_gst_pct IS NOT NULL THEN
        v_gst := p_gst_pct::numeric(5,2);
    ELSE
        BEGIN
            v_gst_json := public.csir_rule('bd.gst_pct');
            v_gst := (v_gst_json #>> '{}')::numeric(5,2);
        EXCEPTION WHEN OTHERS THEN
            v_gst := NULL;
        END;
        IF v_gst IS NULL THEN
            v_gst := 18;
        END IF;
    END IF;

    IF v_oh < 0 OR v_oh > 100 THEN
        RAISE EXCEPTION 'Overhead %% must be between 0 and 100';
    END IF;
    IF v_gst < 0 OR v_gst > 50 THEN
        RAISE EXCEPTION 'GST %% must be between 0 and 50';
    END IF;

    IF p_id IS NULL THEN
        v_code := v_kind || '-' || extract(year FROM public.ist_today())::int || '-' || lpad(nextval('public.bd_service_code_seq')::text, 4, '0');
        INSERT INTO public.bd_service_requests (
            request_code, service_kind, title, organization_id, client_name,
            division_code, lead_staff_id, project_id, scope,
            overhead_pct, gst_pct, quote_valid_until, created_by
        ) VALUES (
            v_code, v_kind, btrim(p_title), p_organization_id, v_client,
            btrim(coalesce(p_division_code, '')),
            NULLIF(btrim(coalesce(p_lead_staff_id, '')), ''),
            NULLIF(btrim(coalesce(p_project_id, '')), ''),
            coalesce(btrim(p_scope), ''),
            v_oh, v_gst, p_quote_valid_until, v_caller
        )
        RETURNING id INTO v_id;
    ELSE
        UPDATE public.bd_service_requests
           SET service_kind = v_kind,
               title = btrim(p_title),
               organization_id = p_organization_id,
               client_name = v_client,
               division_code = btrim(coalesce(p_division_code, '')),
               lead_staff_id = NULLIF(btrim(coalesce(p_lead_staff_id, '')), ''),
               project_id = NULLIF(btrim(coalesce(p_project_id, '')), ''),
               scope = coalesce(btrim(p_scope), ''),
               overhead_pct = v_oh,
               gst_pct = v_gst,
               quote_valid_until = p_quote_valid_until,
               updated_at = now()
         WHERE id = p_id
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN
            RAISE EXCEPTION 'Service request not found';
        END IF;
        PERFORM public.bd_service_recompute_totals(v_id);
    END IF;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.bd_service_cost_item_save(
    p_id uuid,
    p_service_request_id uuid,
    p_item_kind text,
    p_description text,
    p_quantity numeric,
    p_unit text DEFAULT 'unit',
    p_unit_rate_inr numeric DEFAULT 0,
    p_equipment_id text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_status text;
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
        RAISE EXCEPTION 'Not authorized to edit service cost sheets';
    END IF;

    SELECT status INTO v_status FROM public.bd_service_requests WHERE id = p_service_request_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Service request not found';
    END IF;
    IF v_status IN ('PAID', 'CLOSED', 'CANCELLED') THEN
        RAISE EXCEPTION 'Cannot edit cost sheet for % request', v_status;
    END IF;
    IF length(btrim(coalesce(p_description, ''))) = 0 THEN
        RAISE EXCEPTION 'Item description is required';
    END IF;
    IF p_quantity IS NULL OR p_quantity <= 0 THEN
        RAISE EXCEPTION 'Quantity must be positive';
    END IF;
    IF p_unit_rate_inr IS NULL OR p_unit_rate_inr < 0 THEN
        RAISE EXCEPTION 'Unit rate cannot be negative';
    END IF;

    IF p_id IS NULL THEN
        INSERT INTO public.bd_service_cost_items (
            service_request_id, item_kind, description, quantity, unit, unit_rate_inr, equipment_id
        ) VALUES (
            p_service_request_id, coalesce(upper(btrim(p_item_kind)), 'MANPOWER'),
            btrim(p_description), p_quantity, coalesce(NULLIF(btrim(p_unit), ''), 'unit'),
            p_unit_rate_inr, NULLIF(btrim(coalesce(p_equipment_id, '')), '')
        )
        RETURNING id INTO v_id;
    ELSE
        UPDATE public.bd_service_cost_items
           SET item_kind = coalesce(upper(btrim(p_item_kind)), item_kind),
               description = btrim(p_description),
               quantity = p_quantity,
               unit = coalesce(NULLIF(btrim(p_unit), ''), unit),
               unit_rate_inr = p_unit_rate_inr,
               equipment_id = NULLIF(btrim(coalesce(p_equipment_id, '')), '')
         WHERE id = p_id AND service_request_id = p_service_request_id
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN
            RAISE EXCEPTION 'Cost item not found';
        END IF;
    END IF;

    PERFORM public.bd_service_recompute_totals(p_service_request_id);
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.bd_service_cost_item_delete(p_item_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_req_id uuid;
    v_status text;
BEGIN
    IF v_caller IS NULL OR NOT (
        public.caller_is_bd()
        OR public.caller_is_pme()
        OR public.caller_has_role('Director')
        OR public.caller_has_role('HOD')
        OR public.caller_has_role('DivisionHead')
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Not authorized to edit service cost sheets';
    END IF;

    SELECT ci.service_request_id, sr.status
      INTO v_req_id, v_status
      FROM public.bd_service_cost_items ci
      JOIN public.bd_service_requests sr ON sr.id = ci.service_request_id
     WHERE ci.id = p_item_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Cost item not found';
    END IF;
    IF v_status IN ('PAID', 'CLOSED', 'CANCELLED') THEN
        RAISE EXCEPTION 'Cannot edit cost sheet for % request', v_status;
    END IF;

    DELETE FROM public.bd_service_cost_items WHERE id = p_item_id;
    PERFORM public.bd_service_recompute_totals(v_req_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.bd_service_transition(
    p_service_id uuid,
    p_status text,
    p_ref text DEFAULT NULL,
    p_date date DEFAULT NULL,
    p_paid_amount_inr numeric DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_status text := upper(btrim(coalesce(p_status, '')));
    v_req public.bd_service_requests%ROWTYPE;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;
    IF v_status NOT IN (
        'INTAKE','COSTED','QUOTED','WORK_ORDER_ISSUED','IN_PROGRESS',
        'REPORT_DELIVERED','INVOICED','PAID','CLOSED','CANCELLED'
    ) THEN
        RAISE EXCEPTION 'Invalid service request status: %', v_status;
    END IF;

    IF v_status = 'PAID' THEN
        IF NOT (public.caller_has_role('FinanceAdmin') OR public.caller_has_role('MasterAdmin')) THEN
            RAISE EXCEPTION 'Only FinanceAdmin or MasterAdmin may confirm service payment receipt';
        END IF;
    ELSIF v_status IN ('INVOICED', 'CLOSED') THEN
        IF NOT (
            public.caller_is_bd()
            OR public.caller_is_pme()
            OR public.caller_has_role('FinanceAdmin')
            OR public.caller_has_role('Director')
            OR public.caller_has_role('MasterAdmin')
        ) THEN
            RAISE EXCEPTION 'Not authorized to transition service request to %', v_status;
        END IF;
    ELSE
        IF NOT (
            public.caller_is_bd()
            OR public.caller_is_pme()
            OR public.caller_has_role('Director')
            OR public.caller_has_role('HOD')
            OR public.caller_has_role('DivisionHead')
            OR public.caller_has_role('MasterAdmin')
        ) THEN
            RAISE EXCEPTION 'Not authorized to transition service request to %', v_status;
        END IF;
    END IF;

    SELECT * INTO v_req FROM public.bd_service_requests WHERE id = p_service_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Service request not found';
    END IF;

    IF v_status IN ('QUOTED', 'WORK_ORDER_ISSUED', 'INVOICED') AND v_req.total_inr <= 0 THEN
        RAISE EXCEPTION 'Add cost items before moving request to %', v_status;
    END IF;

    UPDATE public.bd_service_requests
       SET status = v_status,
           quote_valid_until = CASE WHEN v_status = 'QUOTED' THEN coalesce(p_date, quote_valid_until) ELSE quote_valid_until END,
           work_order_ref = CASE WHEN v_status = 'WORK_ORDER_ISSUED' THEN coalesce(NULLIF(btrim(coalesce(p_ref, '')), ''), work_order_ref) ELSE work_order_ref END,
           work_order_date = CASE WHEN v_status = 'WORK_ORDER_ISSUED' THEN coalesce(p_date, public.ist_today()) ELSE work_order_date END,
           report_delivered_on = CASE WHEN v_status = 'REPORT_DELIVERED' THEN coalesce(p_date, public.ist_today()) ELSE report_delivered_on END,
           invoice_ref = CASE WHEN v_status = 'INVOICED' THEN coalesce(NULLIF(btrim(coalesce(p_ref, '')), ''), invoice_ref) ELSE invoice_ref END,
           payment_confirmed_by = CASE WHEN v_status = 'PAID' THEN v_caller ELSE payment_confirmed_by END,
           payment_confirmed_at = CASE WHEN v_status = 'PAID' THEN now() ELSE payment_confirmed_at END,
           payment_ref = CASE WHEN v_status = 'PAID' THEN coalesce(NULLIF(btrim(coalesce(p_ref, '')), ''), payment_ref) ELSE payment_ref END,
           paid_amount_inr = CASE WHEN v_status = 'PAID' THEN coalesce(p_paid_amount_inr, total_inr) ELSE paid_amount_inr END,
           updated_at = now()
     WHERE id = p_service_id;
END;
$$;

REVOKE ALL ON FUNCTION public.bd_service_request_save(uuid, text, text, text, text, uuid, text, text, text, numeric, numeric, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bd_service_request_save(uuid, text, text, text, text, uuid, text, text, text, numeric, numeric, date) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.bd_service_cost_item_save(uuid, uuid, text, text, numeric, text, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bd_service_cost_item_save(uuid, uuid, text, text, numeric, text, numeric, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.bd_service_cost_item_delete(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bd_service_cost_item_delete(uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.bd_service_transition(uuid, text, text, date, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bd_service_transition(uuid, text, text, date, numeric) TO authenticated, service_role;

-- ── 1B. Tech Transfer Terms, Milestones & CSIR Revenue-Sharing Ledger ───────

ALTER TABLE public.tech_transfers
    ADD COLUMN IF NOT EXISTS technology_id uuid REFERENCES public.technologies(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS exclusivity text NOT NULL DEFAULT 'NON_EXCLUSIVE',
    ADD COLUMN IF NOT EXISTS territory text NOT NULL DEFAULT 'India',
    ADD COLUMN IF NOT EXISTS upfront_fee_inr numeric(14,2),
    ADD COLUMN IF NOT EXISTS royalty_pct numeric(5,2),
    ADD COLUMN IF NOT EXISTS license_term_years integer;

ALTER TABLE public.tech_transfers
    DROP CONSTRAINT IF EXISTS tech_transfers_exclusivity_check,
    ADD CONSTRAINT tech_transfers_exclusivity_check CHECK (exclusivity = ANY (ARRAY['EXCLUSIVE'::text, 'NON_EXCLUSIVE'::text, 'CO_EXCLUSIVE'::text])),
    DROP CONSTRAINT IF EXISTS tech_transfers_upfront_fee_check,
    ADD CONSTRAINT tech_transfers_upfront_fee_check CHECK (upfront_fee_inr IS NULL OR upfront_fee_inr >= 0),
    DROP CONSTRAINT IF EXISTS tech_transfers_royalty_pct_check,
    ADD CONSTRAINT tech_transfers_royalty_pct_check CHECK (royalty_pct IS NULL OR (royalty_pct >= 0 AND royalty_pct <= 100)),
    DROP CONSTRAINT IF EXISTS tech_transfers_term_years_check,
    ADD CONSTRAINT tech_transfers_term_years_check CHECK (license_term_years IS NULL OR license_term_years > 0);

CREATE TABLE IF NOT EXISTS public.bd_transfer_milestones (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    transfer_id uuid NOT NULL REFERENCES public.tech_transfers(id) ON DELETE CASCADE,
    milestone_kind text NOT NULL DEFAULT 'UPFRONT' CHECK (milestone_kind = ANY (ARRAY[
        'UPFRONT'::text, 'MILESTONE'::text, 'ROYALTY'::text, 'ANNUAL_MINIMUM'::text, 'RENEWAL'::text
    ])),
    title text NOT NULL CHECK (length(btrim(title)) > 0),
    due_date date,
    expected_amount_inr numeric(14,2) NOT NULL CHECK (expected_amount_inr >= 0),
    received_amount_inr numeric(14,2) NOT NULL DEFAULT 0 CHECK (received_amount_inr >= 0),
    received_on date,
    payment_ref text,
    status text NOT NULL DEFAULT 'DUE' CHECK (status = ANY (ARRAY[
        'DUE'::text, 'INVOICED'::text, 'RECEIVED'::text, 'WAIVED'::text, 'OVERDUE'::text
    ])),
    confirmed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    confirmed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.bd_revenue_distributions (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    source_kind text NOT NULL CHECK (source_kind = ANY (ARRAY['LICENSING'::text, 'CONSULTANCY'::text, 'TESTING'::text])),
    transfer_id uuid REFERENCES public.tech_transfers(id) ON DELETE SET NULL,
    transfer_milestone_id uuid REFERENCES public.bd_transfer_milestones(id) ON DELETE SET NULL,
    service_request_id uuid REFERENCES public.bd_service_requests(id) ON DELETE SET NULL,
    fiscal_year text NOT NULL CHECK (fiscal_year ~ '^[0-9]{4}-[0-9]{2}$'),
    gross_receipt_inr numeric(14,2) NOT NULL CHECK (gross_receipt_inr > 0),
    deductions_inr numeric(14,2) NOT NULL DEFAULT 0 CHECK (deductions_inr >= 0 AND deductions_inr <= gross_receipt_inr),
    distributable_inr numeric(14,2) NOT NULL CHECK (distributable_inr >= 0),
    rule_snapshot jsonb NOT NULL,
    lab_share_inr numeric(14,2) NOT NULL DEFAULT 0,
    csir_hq_share_inr numeric(14,2) NOT NULL DEFAULT 0,
    team_pool_inr numeric(14,2) NOT NULL DEFAULT 0,
    status text NOT NULL DEFAULT 'DRAFT' CHECK (status = ANY (ARRAY[
        'DRAFT'::text, 'BD_VERIFIED'::text, 'FINANCE_APPROVED'::text, 'DIRECTOR_APPROVED'::text, 'DISBURSED'::text
    ])),
    bd_verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    bd_verified_at timestamptz,
    finance_approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    finance_approved_at timestamptz,
    director_approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    director_approved_at timestamptz,
    disbursed_at timestamptz,
    disbursement_ref text,
    remarks text,
    created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.bd_revenue_beneficiaries (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    distribution_id uuid NOT NULL REFERENCES public.bd_revenue_distributions(id) ON DELETE CASCADE,
    staff_id text REFERENCES public.staff("ID") ON DELETE SET NULL,
    beneficiary_name text NOT NULL CHECK (length(btrim(beneficiary_name)) > 0),
    role_label text NOT NULL DEFAULT 'Inventor / Team',
    share_pct numeric(5,2) NOT NULL CHECK (share_pct > 0 AND share_pct <= 100),
    amount_inr numeric(14,2) NOT NULL CHECK (amount_inr >= 0),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS bd_transfer_milestones_tt_idx ON public.bd_transfer_milestones (transfer_id);
CREATE INDEX IF NOT EXISTS bd_revenue_distributions_fy_idx ON public.bd_revenue_distributions (fiscal_year);
CREATE INDEX IF NOT EXISTS bd_revenue_beneficiaries_dist_idx ON public.bd_revenue_beneficiaries (distribution_id);

CREATE OR REPLACE FUNCTION public.bd_transfer_update_terms(
    p_transfer_id uuid,
    p_technology_id uuid DEFAULT NULL,
    p_organization_id uuid DEFAULT NULL,
    p_exclusivity text DEFAULT 'NON_EXCLUSIVE',
    p_territory text DEFAULT 'India',
    p_upfront_fee_inr numeric DEFAULT NULL,
    p_royalty_pct numeric DEFAULT NULL,
    p_license_term_years integer DEFAULT NULL,
    p_status text DEFAULT NULL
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
        RAISE EXCEPTION 'Only BD, PME, Director, or MasterAdmin may update transfer terms';
    END IF;
    UPDATE public.tech_transfers
       SET technology_id = coalesce(p_technology_id, technology_id),
           organization_id = coalesce(p_organization_id, organization_id),
           exclusivity = coalesce(upper(btrim(p_exclusivity)), exclusivity),
           territory = coalesce(NULLIF(btrim(coalesce(p_territory, '')), ''), territory),
           upfront_fee_inr = coalesce(p_upfront_fee_inr, upfront_fee_inr),
           royalty_pct = coalesce(p_royalty_pct, royalty_pct),
           license_term_years = coalesce(p_license_term_years, license_term_years),
           status = coalesce(NULLIF(btrim(coalesce(p_status, '')), ''), status),
           updated_at = now()
     WHERE id = p_transfer_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Tech transfer not found';
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.bd_transfer_milestone_save(
    p_id uuid,
    p_transfer_id uuid,
    p_milestone_kind text,
    p_title text,
    p_due_date date,
    p_expected_amount_inr numeric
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
        RAISE EXCEPTION 'Only BD, PME, Director, or MasterAdmin may manage transfer milestones';
    END IF;
    IF length(btrim(coalesce(p_title, ''))) = 0 THEN
        RAISE EXCEPTION 'Milestone title is required';
    END IF;
    IF p_expected_amount_inr IS NULL OR p_expected_amount_inr < 0 THEN
        RAISE EXCEPTION 'Expected amount cannot be negative';
    END IF;

    IF p_id IS NULL THEN
        INSERT INTO public.bd_transfer_milestones (
            transfer_id, milestone_kind, title, due_date, expected_amount_inr
        ) VALUES (
            p_transfer_id, coalesce(upper(btrim(p_milestone_kind)), 'UPFRONT'),
            btrim(p_title), p_due_date, p_expected_amount_inr
        )
        RETURNING id INTO v_id;
    ELSE
        UPDATE public.bd_transfer_milestones
           SET milestone_kind = coalesce(upper(btrim(p_milestone_kind)), milestone_kind),
               title = btrim(p_title),
               due_date = p_due_date,
               expected_amount_inr = p_expected_amount_inr,
               updated_at = now()
         WHERE id = p_id AND transfer_id = p_transfer_id
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN
            RAISE EXCEPTION 'Transfer milestone not found';
        END IF;
    END IF;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.bd_transfer_milestone_record_receipt(
    p_milestone_id uuid,
    p_received_amount_inr numeric,
    p_received_on date,
    p_payment_ref text DEFAULT NULL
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
        public.caller_has_role('FinanceAdmin')
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Only FinanceAdmin or MasterAdmin may confirm transfer receipts';
    END IF;
    IF p_received_amount_inr IS NULL OR p_received_amount_inr <= 0 THEN
        RAISE EXCEPTION 'Received amount must be positive';
    END IF;

    UPDATE public.bd_transfer_milestones
       SET received_amount_inr = p_received_amount_inr,
           received_on = coalesce(p_received_on, public.ist_today()),
           payment_ref = NULLIF(btrim(coalesce(p_payment_ref, '')), ''),
           status = 'RECEIVED',
           confirmed_by = v_caller,
           confirmed_at = now(),
           updated_at = now()
     WHERE id = p_milestone_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Transfer milestone not found';
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.bd_revenue_distribution_create(
    p_source_kind text,
    p_fiscal_year text,
    p_gross_receipt_inr numeric,
    p_deductions_inr numeric DEFAULT 0,
    p_transfer_id uuid DEFAULT NULL,
    p_transfer_milestone_id uuid DEFAULT NULL,
    p_service_request_id uuid DEFAULT NULL,
    p_remarks text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_kind text := upper(btrim(coalesce(p_source_kind, '')));
    v_ded numeric(14,2) := coalesce(p_deductions_inr, 0)::numeric(14,2);
    v_rule jsonb;
    v_slice jsonb;
    v_lab_pct numeric;
    v_hq_pct numeric;
    v_team_pct numeric;
    v_dist numeric(14,2);
    v_lab numeric(14,2);
    v_hq numeric(14,2);
    v_team numeric(14,2);
    v_id uuid;
BEGIN
    IF v_caller IS NULL OR NOT (
        public.caller_is_bd()
        OR public.caller_has_role('FinanceAdmin')
        OR public.caller_is_pme()
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Not authorized to create revenue distributions';
    END IF;
    IF v_kind NOT IN ('LICENSING', 'CONSULTANCY', 'TESTING') THEN
        RAISE EXCEPTION 'source_kind must be LICENSING, CONSULTANCY, or TESTING';
    END IF;
    IF p_gross_receipt_inr IS NULL OR p_gross_receipt_inr <= 0 THEN
        RAISE EXCEPTION 'Gross receipt must be positive';
    END IF;
    IF v_ded < 0 OR v_ded > p_gross_receipt_inr THEN
        RAISE EXCEPTION 'Deductions must be between 0 and gross receipt';
    END IF;

    v_rule := public.csir_rule('bd.revenue_split_pct');
    v_slice := v_rule -> lower(v_kind);
    IF v_slice IS NULL THEN
        RAISE EXCEPTION 'No CSIR revenue split rule configured for %', v_kind;
    END IF;

    v_lab_pct := coalesce((v_slice ->> 'lab_pct')::numeric, 0);
    v_hq_pct := coalesce((v_slice ->> 'csir_hq_pct')::numeric, 0);
    v_team_pct := coalesce((v_slice ->> 'team_pool_pct')::numeric, (v_slice ->> 'inventor_pool_pct')::numeric, 0);

    v_dist := round(p_gross_receipt_inr - v_ded, 2);
    v_lab := round(v_dist * v_lab_pct / 100, 2);
    v_hq := round(v_dist * v_hq_pct / 100, 2);
    v_team := round(v_dist - v_lab - v_hq, 2);

    INSERT INTO public.bd_revenue_distributions (
        source_kind, transfer_id, transfer_milestone_id, service_request_id,
        fiscal_year, gross_receipt_inr, deductions_inr, distributable_inr,
        rule_snapshot, lab_share_inr, csir_hq_share_inr, team_pool_inr,
        remarks, created_by
    ) VALUES (
        v_kind, p_transfer_id, p_transfer_milestone_id, p_service_request_id,
        btrim(p_fiscal_year), p_gross_receipt_inr, v_ded, v_dist,
        jsonb_build_object(
            'rule_key', 'bd.revenue_split_pct',
            'source_kind', lower(v_kind),
            'lab_pct', v_lab_pct,
            'csir_hq_pct', v_hq_pct,
            'team_pool_pct', v_team_pct
        ),
        v_lab, v_hq, v_team,
        NULLIF(btrim(coalesce(p_remarks, '')), ''), v_caller
    )
    RETURNING id INTO v_id;

    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.bd_revenue_beneficiaries_set(
    p_distribution_id uuid,
    p_items jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_dist public.bd_revenue_distributions%ROWTYPE;
    v_elem jsonb;
    v_total_pct numeric := 0;
    v_count integer := 0;
    v_idx integer := 0;
    v_running numeric(14,2) := 0;
    v_pct numeric(5,2);
    v_amt numeric(14,2);
BEGIN
    IF v_caller IS NULL OR NOT (
        public.caller_is_bd()
        OR public.caller_is_pme()
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Only BD, PME, or MasterAdmin may set beneficiary splits';
    END IF;

    SELECT * INTO v_dist FROM public.bd_revenue_distributions WHERE id = p_distribution_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Revenue distribution not found';
    END IF;
    IF v_dist.status <> 'DRAFT' THEN
        RAISE EXCEPTION 'Beneficiaries can only be edited while distribution is DRAFT';
    END IF;
    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'At least one beneficiary is required';
    END IF;

    v_count := jsonb_array_length(p_items);
    FOR v_elem IN SELECT * FROM jsonb_array_elements(p_items) LOOP
        v_pct := (v_elem ->> 'share_pct')::numeric;
        IF v_pct IS NULL OR v_pct <= 0 OR v_pct > 100 THEN
            RAISE EXCEPTION 'Each beneficiary share_pct must be between 0 and 100';
        END IF;
        IF length(btrim(coalesce(v_elem ->> 'beneficiary_name', ''))) = 0 THEN
            RAISE EXCEPTION 'Each beneficiary requires a name';
        END IF;
        v_total_pct := v_total_pct + v_pct;
    END LOOP;

    IF abs(v_total_pct - 100) > 0.01 THEN
        RAISE EXCEPTION 'Beneficiary shares must sum to 100%% (got %)', v_total_pct;
    END IF;

    DELETE FROM public.bd_revenue_beneficiaries WHERE distribution_id = p_distribution_id;

    FOR v_elem IN SELECT * FROM jsonb_array_elements(p_items) LOOP
        v_idx := v_idx + 1;
        v_pct := (v_elem ->> 'share_pct')::numeric(5,2);
        IF v_idx = v_count THEN
            v_amt := round(v_dist.team_pool_inr - v_running, 2);
        ELSE
            v_amt := round(v_dist.team_pool_inr * v_pct / 100, 2);
            v_running := v_running + v_amt;
        END IF;

        INSERT INTO public.bd_revenue_beneficiaries (
            distribution_id, staff_id, beneficiary_name, role_label, share_pct, amount_inr
        ) VALUES (
            p_distribution_id,
            NULLIF(btrim(coalesce(v_elem ->> 'staff_id', '')), ''),
            btrim(v_elem ->> 'beneficiary_name'),
            coalesce(NULLIF(btrim(coalesce(v_elem ->> 'role_label', '')), ''), 'Inventor / Team'),
            v_pct,
            v_amt
        );
    END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.bd_revenue_distribution_advance(
    p_distribution_id uuid,
    p_action text,
    p_ref text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_action text := upper(btrim(coalesce(p_action, '')));
    v_dist public.bd_revenue_distributions%ROWTYPE;
    v_ben_pct numeric;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;
    SELECT * INTO v_dist FROM public.bd_revenue_distributions WHERE id = p_distribution_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Revenue distribution not found';
    END IF;

    IF v_action = 'BD_VERIFY' THEN
        IF NOT (public.caller_is_bd() OR public.caller_has_role('MasterAdmin')) THEN
            RAISE EXCEPTION 'Only BD or MasterAdmin may verify a revenue distribution';
        END IF;
        IF v_dist.status <> 'DRAFT' THEN
            RAISE EXCEPTION 'Distribution must be DRAFT for BD verification';
        END IF;
        IF v_dist.team_pool_inr > 0 THEN
            SELECT coalesce(sum(share_pct), 0) INTO v_ben_pct
              FROM public.bd_revenue_beneficiaries
             WHERE distribution_id = p_distribution_id;
            IF abs(v_ben_pct - 100) > 0.01 THEN
                RAISE EXCEPTION 'Beneficiary split must total 100%% before BD verification (got %)', v_ben_pct;
            END IF;
        END IF;
        UPDATE public.bd_revenue_distributions
           SET status = 'BD_VERIFIED',
               bd_verified_by = v_caller,
               bd_verified_at = now(),
               updated_at = now()
         WHERE id = p_distribution_id;

    ELSIF v_action = 'FINANCE_APPROVE' THEN
        IF NOT (public.caller_has_role('FinanceAdmin') OR public.caller_has_role('MasterAdmin')) THEN
            RAISE EXCEPTION 'Only FinanceAdmin or MasterAdmin may approve revenue distribution';
        END IF;
        IF v_dist.status <> 'BD_VERIFIED' THEN
            RAISE EXCEPTION 'Distribution must be BD_VERIFIED for Finance approval';
        END IF;
        UPDATE public.bd_revenue_distributions
           SET status = 'FINANCE_APPROVED',
               finance_approved_by = v_caller,
               finance_approved_at = now(),
               updated_at = now()
         WHERE id = p_distribution_id;

    ELSIF v_action = 'DIRECTOR_APPROVE' THEN
        IF NOT (public.caller_has_role('Director') OR public.caller_has_role('MasterAdmin')) THEN
            RAISE EXCEPTION 'Only Director or MasterAdmin may grant final approval';
        END IF;
        IF v_dist.status <> 'FINANCE_APPROVED' THEN
            RAISE EXCEPTION 'Distribution must be FINANCE_APPROVED for Director approval';
        END IF;
        UPDATE public.bd_revenue_distributions
           SET status = 'DIRECTOR_APPROVED',
               director_approved_by = v_caller,
               director_approved_at = now(),
               updated_at = now()
         WHERE id = p_distribution_id;

    ELSIF v_action = 'DISBURSE' THEN
        IF NOT (public.caller_has_role('FinanceAdmin') OR public.caller_has_role('MasterAdmin')) THEN
            RAISE EXCEPTION 'Only FinanceAdmin or MasterAdmin may mark distribution disbursed';
        END IF;
        IF v_dist.status <> 'DIRECTOR_APPROVED' THEN
            RAISE EXCEPTION 'Distribution must be DIRECTOR_APPROVED before disbursement';
        END IF;
        UPDATE public.bd_revenue_distributions
           SET status = 'DISBURSED',
               disbursed_at = now(),
               disbursement_ref = NULLIF(btrim(coalesce(p_ref, '')), ''),
               updated_at = now()
         WHERE id = p_distribution_id;

    ELSE
        RAISE EXCEPTION 'Invalid distribution action: %', v_action;
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.bd_transfer_update_terms(uuid, uuid, uuid, text, text, numeric, numeric, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bd_transfer_update_terms(uuid, uuid, uuid, text, text, numeric, numeric, integer, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.bd_transfer_milestone_save(uuid, uuid, text, text, date, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bd_transfer_milestone_save(uuid, uuid, text, text, date, numeric) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.bd_transfer_milestone_record_receipt(uuid, numeric, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bd_transfer_milestone_record_receipt(uuid, numeric, date, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.bd_revenue_distribution_create(text, text, numeric, numeric, uuid, uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bd_revenue_distribution_create(text, text, numeric, numeric, uuid, uuid, uuid, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.bd_revenue_beneficiaries_set(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bd_revenue_beneficiaries_set(uuid, jsonb) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.bd_revenue_distribution_advance(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bd_revenue_distribution_advance(uuid, text, text) TO authenticated, service_role;

-- ── 1C. IP Disclosures (IDF), Prosecution Events & Patent Annuities ─────────

CREATE SEQUENCE IF NOT EXISTS public.bd_idf_code_seq START 1;

CREATE TABLE IF NOT EXISTS public.ip_disclosures (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    idf_code text UNIQUE,
    title text NOT NULL CHECK (length(btrim(title)) > 0),
    summary text NOT NULL DEFAULT '',
    division_code text NOT NULL,
    project_id text REFERENCES public.projects("ProjectID") ON DELETE SET NULL,
    lead_inventor_staff_id text REFERENCES public.staff("ID") ON DELETE SET NULL,
    co_inventors text[] NOT NULL DEFAULT '{}'::text[],
    ip_kind text NOT NULL DEFAULT 'Patent' CHECK (ip_kind = ANY (ARRAY[
        'Patent'::text, 'Copyright'::text, 'Design'::text, 'Trademark'::text, 'TradeSecret'::text
    ])),
    prior_art_notes text NOT NULL DEFAULT '',
    commercial_potential text NOT NULL DEFAULT '',
    status text NOT NULL DEFAULT 'DRAFT' CHECK (status = ANY (ARRAY[
        'DRAFT'::text, 'SUBMITTED'::text, 'BD_SCREENING'::text,
        'IP_COMMITTEE_APPROVED'::text, 'FILED'::text, 'REJECTED'::text
    ])),
    linked_ip_id text REFERENCES public.ip_intelligence(id) ON DELETE SET NULL,
    submitted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    submitted_at timestamptz,
    screened_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    screened_at timestamptz,
    decision_notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ip_prosecution_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    ip_id text NOT NULL REFERENCES public.ip_intelligence(id) ON DELETE CASCADE,
    event_kind text NOT NULL CHECK (event_kind = ANY (ARRAY[
        'PROVISIONAL_FILED'::text, 'COMPLETE_FILED'::text, 'PCT_FILED'::text,
        'PUBLISHED'::text, 'FER_ISSUED'::text, 'FER_REPLIED'::text,
        'HEARING'::text, 'GRANTED'::text, 'REFUSED'::text,
        'ABANDONED'::text, 'ASSIGNMENT'::text
    ])),
    jurisdiction text NOT NULL DEFAULT 'IN',
    application_no text,
    event_date date NOT NULL,
    due_date date,
    attorney_ref text,
    notes text NOT NULL DEFAULT '',
    created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ip_annuities (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    ip_id text NOT NULL REFERENCES public.ip_intelligence(id) ON DELETE CASCADE,
    jurisdiction text NOT NULL DEFAULT 'IN',
    annuity_year integer NOT NULL CHECK (annuity_year BETWEEN 1 AND 25),
    due_date date NOT NULL,
    fee_inr numeric(12,2) NOT NULL DEFAULT 0 CHECK (fee_inr >= 0),
    status text NOT NULL DEFAULT 'UPCOMING' CHECK (status = ANY (ARRAY[
        'UPCOMING'::text, 'DUE'::text, 'PAID'::text, 'WAIVED'::text, 'LAPSED'::text
    ])),
    paid_on date,
    payment_ref text,
    paid_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    notes text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (ip_id, jurisdiction, annuity_year)
);

CREATE INDEX IF NOT EXISTS ip_disclosures_status_idx ON public.ip_disclosures (status);
CREATE INDEX IF NOT EXISTS ip_prosecution_events_ip_idx ON public.ip_prosecution_events (ip_id);
CREATE INDEX IF NOT EXISTS ip_annuities_due_idx ON public.ip_annuities (due_date);

CREATE OR REPLACE FUNCTION public.ip_disclosure_save(
    p_id uuid,
    p_title text,
    p_division_code text,
    p_ip_kind text DEFAULT 'Patent',
    p_summary text DEFAULT '',
    p_project_id text DEFAULT NULL,
    p_lead_inventor_staff_id text DEFAULT NULL,
    p_co_inventors text[] DEFAULT '{}',
    p_prior_art_notes text DEFAULT '',
    p_commercial_potential text DEFAULT '',
    p_submit boolean DEFAULT false
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_code text;
    v_id uuid;
    v_status text := CASE WHEN coalesce(p_submit, false) THEN 'SUBMITTED' ELSE 'DRAFT' END;
BEGIN
    IF v_caller IS NULL OR NOT public.caller_is_verified() THEN
        RAISE EXCEPTION 'Verified user session required';
    END IF;
    IF length(btrim(coalesce(p_title, ''))) = 0 THEN
        RAISE EXCEPTION 'Disclosure title is required';
    END IF;

    IF p_id IS NULL THEN
        v_code := 'IDF-' || extract(year FROM public.ist_today())::int || '-' || lpad(nextval('public.bd_idf_code_seq')::text, 4, '0');
        INSERT INTO public.ip_disclosures (
            idf_code, title, summary, division_code, project_id, lead_inventor_staff_id,
            co_inventors, ip_kind, prior_art_notes, commercial_potential,
            status, submitted_by, submitted_at
        ) VALUES (
            v_code, btrim(p_title), coalesce(btrim(p_summary), ''), btrim(coalesce(p_division_code, '')),
            NULLIF(btrim(coalesce(p_project_id, '')), ''),
            NULLIF(btrim(coalesce(p_lead_inventor_staff_id, '')), ''),
            coalesce(p_co_inventors, '{}'::text[]),
            coalesce(p_ip_kind, 'Patent'),
            coalesce(btrim(p_prior_art_notes), ''),
            coalesce(btrim(p_commercial_potential), ''),
            v_status,
            CASE WHEN coalesce(p_submit, false) THEN v_caller ELSE NULL END,
            CASE WHEN coalesce(p_submit, false) THEN now() ELSE NULL END
        )
        RETURNING id INTO v_id;
    ELSE
        UPDATE public.ip_disclosures
           SET title = btrim(p_title),
               summary = coalesce(btrim(p_summary), summary),
               division_code = btrim(coalesce(p_division_code, division_code)),
               project_id = NULLIF(btrim(coalesce(p_project_id, '')), ''),
               lead_inventor_staff_id = NULLIF(btrim(coalesce(p_lead_inventor_staff_id, '')), ''),
               co_inventors = coalesce(p_co_inventors, co_inventors),
               ip_kind = coalesce(p_ip_kind, ip_kind),
               prior_art_notes = coalesce(btrim(p_prior_art_notes), prior_art_notes),
               commercial_potential = coalesce(btrim(p_commercial_potential), commercial_potential),
               status = CASE WHEN coalesce(p_submit, false) AND status = 'DRAFT' THEN 'SUBMITTED' ELSE status END,
               submitted_by = CASE WHEN coalesce(p_submit, false) AND status = 'DRAFT' THEN v_caller ELSE submitted_by END,
               submitted_at = CASE WHEN coalesce(p_submit, false) AND status = 'DRAFT' THEN now() ELSE submitted_at END,
               updated_at = now()
         WHERE id = p_id
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN
            RAISE EXCEPTION 'Invention disclosure not found';
        END IF;
    END IF;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.ip_disclosure_review(
    p_idf_id uuid,
    p_status text,
    p_decision_notes text DEFAULT NULL,
    p_filing_date date DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_status text := upper(btrim(coalesce(p_status, '')));
    v_idf public.ip_disclosures%ROWTYPE;
    v_ip_id text;
    v_lead_name text;
    v_inventors text[];
    v_file_date date := coalesce(p_filing_date, public.ist_today());
BEGIN
    IF v_caller IS NULL OR NOT (
        public.caller_is_bd()
        OR public.caller_has_role('Director')
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Only BD, Director, or MasterAdmin may review invention disclosures';
    END IF;
    IF v_status NOT IN ('BD_SCREENING', 'IP_COMMITTEE_APPROVED', 'FILED', 'REJECTED') THEN
        RAISE EXCEPTION 'Invalid IDF review status: %', v_status;
    END IF;

    SELECT * INTO v_idf FROM public.ip_disclosures WHERE id = p_idf_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Invention disclosure not found';
    END IF;

    v_ip_id := v_idf.linked_ip_id;

    IF v_status = 'FILED' AND v_ip_id IS NULL AND v_idf.ip_kind <> 'TradeSecret' THEN
        v_ip_id := 'IP-' || v_idf.idf_code;
        v_inventors := coalesce(v_idf.co_inventors, '{}'::text[]);
        IF v_idf.lead_inventor_staff_id IS NOT NULL THEN
            SELECT "Name" INTO v_lead_name FROM public.staff WHERE "ID" = v_idf.lead_inventor_staff_id;
            IF v_lead_name IS NOT NULL THEN
                v_inventors := array_prepend(v_lead_name, v_inventors);
            END IF;
        END IF;

        INSERT INTO public.ip_intelligence (
            id, title, type, status, filing_date, inventors, division_code, project_id
        ) VALUES (
            v_ip_id, v_idf.title, v_idf.ip_kind, 'Filed',
            v_file_date::text, v_inventors, v_idf.division_code, v_idf.project_id
        );

        INSERT INTO public.ip_prosecution_events (
            ip_id, event_kind, jurisdiction, event_date, notes, created_by
        ) VALUES (
            v_ip_id, 'PROVISIONAL_FILED', 'IN', v_file_date,
            'Auto-created from ' || v_idf.idf_code, v_caller
        );
    END IF;

    UPDATE public.ip_disclosures
       SET status = v_status,
           linked_ip_id = v_ip_id,
           screened_by = v_caller,
           screened_at = now(),
           decision_notes = coalesce(NULLIF(btrim(coalesce(p_decision_notes, '')), ''), decision_notes),
           updated_at = now()
     WHERE id = p_idf_id;

    RETURN v_ip_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.ip_prosecution_event_add(
    p_ip_id text,
    p_event_kind text,
    p_jurisdiction text DEFAULT 'IN',
    p_application_no text DEFAULT NULL,
    p_event_date date DEFAULT public.ist_today(),
    p_due_date date DEFAULT NULL,
    p_attorney_ref text DEFAULT NULL,
    p_notes text DEFAULT ''
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_kind text := upper(btrim(coalesce(p_event_kind, '')));
    v_id uuid;
BEGIN
    IF v_caller IS NULL OR NOT (
        public.caller_is_bd()
        OR public.caller_has_role('Director')
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Only BD, Director, or MasterAdmin may add IP prosecution events';
    END IF;

    INSERT INTO public.ip_prosecution_events (
        ip_id, event_kind, jurisdiction, application_no, event_date, due_date, attorney_ref, notes, created_by
    ) VALUES (
        p_ip_id, v_kind, coalesce(NULLIF(upper(btrim(p_jurisdiction)), ''), 'IN'),
        NULLIF(btrim(coalesce(p_application_no, '')), ''),
        coalesce(p_event_date, public.ist_today()), p_due_date,
        NULLIF(btrim(coalesce(p_attorney_ref, '')), ''),
        coalesce(btrim(p_notes), ''), v_caller
    )
    RETURNING id INTO v_id;

    IF v_kind = 'PUBLISHED' THEN
        UPDATE public.ip_intelligence SET status = 'Published' WHERE id = p_ip_id AND status = 'Filed';
    ELSIF v_kind = 'GRANTED' THEN
        UPDATE public.ip_intelligence
           SET status = 'Granted',
               grant_date = coalesce(p_event_date, public.ist_today())::text
         WHERE id = p_ip_id;
    END IF;

    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.ip_annuity_save(
    p_id uuid,
    p_ip_id text,
    p_jurisdiction text DEFAULT 'IN',
    p_annuity_year integer DEFAULT 3,
    p_due_date date DEFAULT public.ist_today(),
    p_fee_inr numeric DEFAULT 0,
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
        OR public.caller_has_role('FinanceAdmin')
        OR public.caller_has_role('Director')
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Not authorized to manage patent annuities';
    END IF;

    IF p_id IS NULL THEN
        INSERT INTO public.ip_annuities (
            ip_id, jurisdiction, annuity_year, due_date, fee_inr, notes
        ) VALUES (
            p_ip_id, coalesce(NULLIF(upper(btrim(p_jurisdiction)), ''), 'IN'),
            p_annuity_year, p_due_date, coalesce(p_fee_inr, 0), coalesce(btrim(p_notes), '')
        )
        RETURNING id INTO v_id;
    ELSE
        UPDATE public.ip_annuities
           SET jurisdiction = coalesce(NULLIF(upper(btrim(p_jurisdiction)), ''), jurisdiction),
               annuity_year = coalesce(p_annuity_year, annuity_year),
               due_date = coalesce(p_due_date, due_date),
               fee_inr = coalesce(p_fee_inr, fee_inr),
               notes = coalesce(btrim(p_notes), notes),
               updated_at = now()
         WHERE id = p_id
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN
            RAISE EXCEPTION 'Annuity record not found';
        END IF;
    END IF;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.ip_annuity_mark_paid(
    p_annuity_id uuid,
    p_paid_on date DEFAULT public.ist_today(),
    p_payment_ref text DEFAULT NULL,
    p_fee_inr numeric DEFAULT NULL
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
        public.caller_has_role('FinanceAdmin')
        OR public.caller_is_bd()
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Only FinanceAdmin, BD, or MasterAdmin may mark annuity paid';
    END IF;

    UPDATE public.ip_annuities
       SET status = 'PAID',
           paid_on = coalesce(p_paid_on, public.ist_today()),
           payment_ref = NULLIF(btrim(coalesce(p_payment_ref, '')), ''),
           fee_inr = coalesce(p_fee_inr, fee_inr),
           paid_by = v_caller,
           updated_at = now()
     WHERE id = p_annuity_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Annuity record not found';
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.ip_disclosure_save(uuid, text, text, text, text, text, text, text[], text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ip_disclosure_save(uuid, text, text, text, text, text, text, text[], text, text, boolean) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.ip_disclosure_review(uuid, text, text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ip_disclosure_review(uuid, text, text, date) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.ip_prosecution_event_add(text, text, text, text, date, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ip_prosecution_event_add(text, text, text, text, date, date, text, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.ip_annuity_save(uuid, text, text, integer, date, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ip_annuity_save(uuid, text, text, integer, date, numeric, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.ip_annuity_mark_paid(uuid, date, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ip_annuity_mark_paid(uuid, date, text, numeric) TO authenticated, service_role;

-- ── 1D. RLS, Grants, updated_at & Audit Triggers ────────────────────────────

ALTER TABLE public.bd_service_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bd_service_cost_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bd_transfer_milestones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bd_revenue_distributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bd_revenue_beneficiaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ip_disclosures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ip_prosecution_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ip_annuities ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
    public.bd_service_requests,
    public.bd_service_cost_items,
    public.bd_transfer_milestones,
    public.bd_revenue_distributions,
    public.bd_revenue_beneficiaries,
    public.ip_disclosures,
    public.ip_prosecution_events,
    public.ip_annuities
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE
    public.bd_service_requests,
    public.bd_service_cost_items,
    public.bd_transfer_milestones,
    public.bd_revenue_distributions,
    public.bd_revenue_beneficiaries,
    public.ip_disclosures,
    public.ip_prosecution_events,
    public.ip_annuities
TO authenticated;

GRANT ALL ON TABLE
    public.bd_service_requests,
    public.bd_service_cost_items,
    public.bd_transfer_milestones,
    public.bd_revenue_distributions,
    public.bd_revenue_beneficiaries,
    public.ip_disclosures,
    public.ip_prosecution_events,
    public.ip_annuities
TO service_role;

DROP POLICY IF EXISTS bd_service_requests_select ON public.bd_service_requests;
CREATE POLICY bd_service_requests_select ON public.bd_service_requests FOR SELECT TO authenticated USING (public.caller_is_verified());

DROP POLICY IF EXISTS bd_service_cost_items_select ON public.bd_service_cost_items;
CREATE POLICY bd_service_cost_items_select ON public.bd_service_cost_items FOR SELECT TO authenticated USING (public.caller_is_verified());

DROP POLICY IF EXISTS bd_transfer_milestones_select ON public.bd_transfer_milestones;
CREATE POLICY bd_transfer_milestones_select ON public.bd_transfer_milestones FOR SELECT TO authenticated USING (public.caller_is_verified());

DROP POLICY IF EXISTS bd_revenue_distributions_select ON public.bd_revenue_distributions;
CREATE POLICY bd_revenue_distributions_select ON public.bd_revenue_distributions FOR SELECT TO authenticated USING (public.caller_is_verified());

DROP POLICY IF EXISTS bd_revenue_beneficiaries_select ON public.bd_revenue_beneficiaries;
CREATE POLICY bd_revenue_beneficiaries_select ON public.bd_revenue_beneficiaries FOR SELECT TO authenticated USING (public.caller_is_verified());

DROP POLICY IF EXISTS ip_disclosures_select ON public.ip_disclosures;
CREATE POLICY ip_disclosures_select ON public.ip_disclosures FOR SELECT TO authenticated USING (public.caller_is_verified());

DROP POLICY IF EXISTS ip_prosecution_events_select ON public.ip_prosecution_events;
CREATE POLICY ip_prosecution_events_select ON public.ip_prosecution_events FOR SELECT TO authenticated USING (public.caller_is_verified());

DROP POLICY IF EXISTS ip_annuities_select ON public.ip_annuities;
CREATE POLICY ip_annuities_select ON public.ip_annuities FOR SELECT TO authenticated USING (public.caller_is_verified());

DROP TRIGGER IF EXISTS trg_bd_service_requests_updated_at ON public.bd_service_requests;
CREATE TRIGGER trg_bd_service_requests_updated_at BEFORE UPDATE ON public.bd_service_requests FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_bd_transfer_milestones_updated_at ON public.bd_transfer_milestones;
CREATE TRIGGER trg_bd_transfer_milestones_updated_at BEFORE UPDATE ON public.bd_transfer_milestones FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_bd_revenue_distributions_updated_at ON public.bd_revenue_distributions;
CREATE TRIGGER trg_bd_revenue_distributions_updated_at BEFORE UPDATE ON public.bd_revenue_distributions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_ip_disclosures_updated_at ON public.ip_disclosures;
CREATE TRIGGER trg_ip_disclosures_updated_at BEFORE UPDATE ON public.ip_disclosures FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_ip_annuities_updated_at ON public.ip_annuities;
CREATE TRIGGER trg_ip_annuities_updated_at BEFORE UPDATE ON public.ip_annuities FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_audit_bd_service_requests ON public.bd_service_requests;
CREATE TRIGGER trg_audit_bd_service_requests AFTER INSERT OR UPDATE OR DELETE ON public.bd_service_requests FOR EACH ROW EXECUTE FUNCTION public.platform_audit_row('id');

DROP TRIGGER IF EXISTS trg_audit_bd_transfer_milestones ON public.bd_transfer_milestones;
CREATE TRIGGER trg_audit_bd_transfer_milestones AFTER INSERT OR UPDATE OR DELETE ON public.bd_transfer_milestones FOR EACH ROW EXECUTE FUNCTION public.platform_audit_row('id');

DROP TRIGGER IF EXISTS trg_audit_bd_revenue_distributions ON public.bd_revenue_distributions;
CREATE TRIGGER trg_audit_bd_revenue_distributions AFTER INSERT OR UPDATE OR DELETE ON public.bd_revenue_distributions FOR EACH ROW EXECUTE FUNCTION public.platform_audit_row('id');

DROP TRIGGER IF EXISTS trg_audit_ip_disclosures ON public.ip_disclosures;
CREATE TRIGGER trg_audit_ip_disclosures AFTER INSERT OR UPDATE OR DELETE ON public.ip_disclosures FOR EACH ROW EXECUTE FUNCTION public.platform_audit_row('id');

DROP TRIGGER IF EXISTS trg_audit_ip_annuities ON public.ip_annuities;
CREATE TRIGGER trg_audit_ip_annuities AFTER INSERT OR UPDATE OR DELETE ON public.ip_annuities FOR EACH ROW EXECUTE FUNCTION public.platform_audit_row('id');
