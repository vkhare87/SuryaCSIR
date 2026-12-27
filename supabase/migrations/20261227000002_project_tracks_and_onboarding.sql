-- 20261227000002_project_tracks_and_onboarding.sql
-- Wave 2 — Dynamic proposal review chains from project_schemes, BD_VETTING &
-- LEGAL_IP_CHECK steps, OVERHEAD/GST_TAXES budget heads, commercial metadata
-- (mou_id, overhead_pct, gst_applicable), BD read access on non-draft proposals
-- and projects, and governed project onboarding / metadata / archive RPCs.

-- ── 1. Expand budget heads & commercial metadata ────────────────────────────

ALTER TABLE public.proposal_budget_lines
    DROP CONSTRAINT IF EXISTS proposal_budget_lines_head_check,
    ADD CONSTRAINT proposal_budget_lines_head_check CHECK (head = ANY (ARRAY[
        'EQUIPMENT'::text, 'WORKS'::text, 'MANPOWER'::text, 'CONSUMABLES'::text,
        'TA_INDIA'::text, 'TA_ABROAD'::text, 'CONTINGENCY'::text, 'OUTSOURCING'::text,
        'OVERHEAD'::text, 'GST_TAXES'::text, 'OTHER'::text
    ]));

ALTER TABLE public.project_fund_receipts
    DROP CONSTRAINT IF EXISTS project_fund_receipts_head_check,
    ADD CONSTRAINT project_fund_receipts_head_check CHECK (head IS NULL OR head = ANY (ARRAY[
        'EQUIPMENT'::text, 'WORKS'::text, 'MANPOWER'::text, 'CONSUMABLES'::text,
        'TA_INDIA'::text, 'TA_ABROAD'::text, 'CONTINGENCY'::text, 'OUTSOURCING'::text,
        'OVERHEAD'::text, 'GST_TAXES'::text, 'OTHER'::text
    ]));

ALTER TABLE public.project_expenditure
    DROP CONSTRAINT IF EXISTS project_expenditure_head_check,
    ADD CONSTRAINT project_expenditure_head_check CHECK (head = ANY (ARRAY[
        'EQUIPMENT'::text, 'WORKS'::text, 'MANPOWER'::text, 'CONSUMABLES'::text,
        'TA_INDIA'::text, 'TA_ABROAD'::text, 'CONTINGENCY'::text, 'OUTSOURCING'::text,
        'OVERHEAD'::text, 'GST_TAXES'::text, 'OTHER'::text
    ]));

ALTER TABLE public.proposals
    ADD COLUMN IF NOT EXISTS mou_id uuid REFERENCES public.mous(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS overhead_pct numeric(5,2),
    ADD COLUMN IF NOT EXISTS gst_applicable boolean NOT NULL DEFAULT false;

ALTER TABLE public.proposals
    DROP CONSTRAINT IF EXISTS proposals_overhead_pct_check,
    ADD CONSTRAINT proposals_overhead_pct_check CHECK (overhead_pct IS NULL OR (overhead_pct >= 0 AND overhead_pct <= 100));

CREATE INDEX IF NOT EXISTS proposals_mou_id_idx ON public.proposals (mou_id) WHERE mou_id IS NOT NULL;

ALTER TABLE public.projects
    ADD COLUMN IF NOT EXISTS mou_id uuid REFERENCES public.mous(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS overhead_pct numeric(5,2),
    ADD COLUMN IF NOT EXISTS gst_applicable boolean NOT NULL DEFAULT false;

ALTER TABLE public.projects
    DROP CONSTRAINT IF EXISTS projects_overhead_pct_check,
    ADD CONSTRAINT projects_overhead_pct_check CHECK (overhead_pct IS NULL OR (overhead_pct >= 0 AND overhead_pct <= 100));

CREATE INDEX IF NOT EXISTS projects_mou_id_idx ON public.projects (mou_id) WHERE mou_id IS NOT NULL;

-- ── 2. Dynamic review chains, BD_VETTING & BD read access ───────────────────

ALTER TABLE public.proposal_review_steps
    DROP CONSTRAINT IF EXISTS proposal_review_steps_kind_check,
    ADD CONSTRAINT proposal_review_steps_kind_check CHECK (kind = ANY (ARRAY[
        'BD_VETTING'::text,
        'LEGAL_IP_CHECK'::text,
        'PME_VETTING'::text,
        'FINANCE'::text,
        'REVIEW_COMMITTEE'::text,
        'DIRECTOR_APPROVAL'::text,
        'DIRECTOR_FORWARD'::text,
        'HQ_SCREENING'::text,
        'HQ_EXPERT'::text,
        'COMPETENT_AUTHORITY'::text
    ]));

CREATE OR REPLACE FUNCTION public.proposal_status_after(p_kind text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
    SELECT CASE p_kind
        WHEN 'BD_VETTING'          THEN 'UNDER_REVIEW'
        WHEN 'LEGAL_IP_CHECK'      THEN 'UNDER_REVIEW'
        WHEN 'PME_VETTING'         THEN 'UNDER_REVIEW'
        WHEN 'FINANCE'             THEN 'UNDER_REVIEW'
        WHEN 'REVIEW_COMMITTEE'    THEN 'RECOMMENDED'
        WHEN 'DIRECTOR_FORWARD'    THEN 'RECOMMENDED'
        WHEN 'HQ_SCREENING'        THEN 'RECOMMENDED'
        WHEN 'HQ_EXPERT'           THEN 'RECOMMENDED'
        WHEN 'DIRECTOR_APPROVAL'   THEN 'APPROVED'
        WHEN 'COMPETENT_AUTHORITY' THEN 'APPROVED'
    END;
$$;

CREATE OR REPLACE FUNCTION public.proposal_step_kinds(p_track text)
RETURNS text[]
LANGUAGE plpgsql
STABLE
SET search_path TO 'public'
AS $$
DECLARE
    v_group text;
    v_bd    boolean;
BEGIN
    IF p_track IS NULL THEN
        RETURN NULL;
    END IF;

    CASE p_track
        WHEN 'ULIP', 'OLP' THEN
            RETURN ARRAY['PME_VETTING', 'REVIEW_COMMITTEE', 'DIRECTOR_APPROVAL'];
        WHEN 'HQ' THEN
            RETURN ARRAY['PME_VETTING', 'FINANCE', 'DIRECTOR_FORWARD', 'HQ_SCREENING', 'HQ_EXPERT', 'COMPETENT_AUTHORITY'];
        WHEN 'EFP', 'GAP' THEN
            RETURN ARRAY['PME_VETTING', 'FINANCE', 'DIRECTOR_FORWARD', 'COMPETENT_AUTHORITY'];
        WHEN 'SSP', 'CLP' THEN
            RETURN ARRAY['BD_VETTING', 'PME_VETTING', 'FINANCE', 'DIRECTOR_APPROVAL'];
        WHEN 'CNP', 'TSP' THEN
            RETURN ARRAY['BD_VETTING', 'FINANCE', 'DIRECTOR_APPROVAL'];
        ELSE
            SELECT s.scheme_group, s.requires_bd_vetting
              INTO v_group, v_bd
              FROM public.project_schemes s
             WHERE s.code = p_track;

            IF NOT FOUND THEN
                RETURN NULL;
            END IF;
            IF v_bd OR v_group = 'COMMERCIAL_BD' THEN
                RETURN ARRAY['BD_VETTING', 'PME_VETTING', 'FINANCE', 'DIRECTOR_APPROVAL'];
            ELSIF v_group = 'EXTERNAL_GRANT' THEN
                RETURN ARRAY['PME_VETTING', 'FINANCE', 'DIRECTOR_FORWARD', 'COMPETENT_AUTHORITY'];
            ELSIF v_group = 'CSIR_HQ' THEN
                RETURN ARRAY['PME_VETTING', 'FINANCE', 'DIRECTOR_FORWARD', 'HQ_SCREENING', 'HQ_EXPERT', 'COMPETENT_AUTHORITY'];
            ELSE
                RETURN ARRAY['PME_VETTING', 'REVIEW_COMMITTEE', 'DIRECTOR_APPROVAL'];
            END IF;
    END CASE;
END;
$$;

CREATE OR REPLACE FUNCTION public.proposal_caller_may_act(p proposals, p_kind text)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
    SELECT NOT public.proposal_caller_is_party(p)
       AND (
           public.caller_has_role('MasterAdmin')
           OR CASE p_kind
                WHEN 'BD_VETTING'          THEN public.caller_is_bd()
                WHEN 'LEGAL_IP_CHECK'      THEN public.caller_is_bd()
                WHEN 'PME_VETTING'         THEN public.caller_is_pme()
                WHEN 'FINANCE'             THEN public.caller_has_role('FinanceAdmin')
                WHEN 'REVIEW_COMMITTEE'    THEN public.caller_is_pme()
                                             OR EXISTS (SELECT 1 FROM public.project_schemes s
                                                         WHERE s.code = p.track AND s.leader_user_id = (SELECT auth.uid()))
                WHEN 'DIRECTOR_APPROVAL'   THEN public.caller_has_role('Director') OR public.caller_is_pme()
                WHEN 'DIRECTOR_FORWARD'    THEN public.caller_has_role('Director') OR public.caller_is_pme()
                WHEN 'HQ_SCREENING'        THEN public.caller_is_pme()
                WHEN 'HQ_EXPERT'           THEN public.caller_is_pme()
                WHEN 'COMPETENT_AUTHORITY' THEN public.caller_is_pme()
                WHEN 'SANCTION'            THEN public.caller_is_pme()
                ELSE false
              END
       );
$$;

-- Dynamic works-head rule backed by project_scheme_categories.allows_works_head
CREATE OR REPLACE FUNCTION public.proposal_readiness(p_id uuid)
RETURNS text[]
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
    SELECT public.proposal_missing_fields(p) || array_remove(ARRAY[
        CASE WHEN EXISTS (SELECT 1 FROM public.proposal_budget_lines b
                           WHERE b.proposal_id = p.id AND b.head = 'EQUIPMENT'
                             AND b.amount >= public.csir_rule('project.major_equipment_threshold_inr')::numeric)
              AND NOT EXISTS (SELECT 1 FROM public.proposal_documents d
                               WHERE d.proposal_id = p.id AND d.doc_type = 'quotation')
             THEN 'equipment_quotation' END,
        CASE WHEN p.track = 'HQ'
              AND NOT COALESCE((SELECT c.allows_works_head
                                  FROM public.project_scheme_categories c
                                 WHERE c.code = p.category_code), false)
              AND EXISTS (SELECT 1 FROM public.proposal_budget_lines b
                           WHERE b.proposal_id = p.id AND b.head = 'WORKS')
             THEN 'works_not_allowed' END
    ], NULL)
    FROM public.proposals p WHERE p.id = p_id;
$$;

CREATE OR REPLACE FUNCTION public.proposals_can_read(p_row proposals)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
    SELECT
        p_row.pi_user_id = (SELECT auth.uid())
        OR p_row.created_by = (SELECT auth.uid())
        OR public.proposal_caller_is_copi(p_row.id)
        OR (
            p_row.status <> 'DRAFT'
            AND (
                ((public.proposals_caller_has_role('HOD')
                  OR public.proposals_caller_has_role('DivisionHead'))
                 AND p_row.division_code = public.proposals_caller_division())
                OR public.proposals_caller_has_role('Director')
                OR public.proposals_caller_has_role('HRAdmin')
                OR public.proposals_caller_has_role('SystemAdmin')
                OR public.proposals_caller_has_role('MasterAdmin')
                OR public.proposals_caller_has_role('FinanceAdmin')
                OR public.caller_is_pme()
                OR public.caller_is_bd()
                OR EXISTS (
                    SELECT 1 FROM public.project_schemes s
                     WHERE s.code = p_row.track
                       AND s.leader_user_id = (SELECT auth.uid()))
            )
        );
$$;

DROP POLICY IF EXISTS "projects_select" ON public.projects;
CREATE POLICY "projects_select" ON public.projects
    FOR SELECT TO authenticated
    USING (
        public.caller_sees_all_personnel()
        OR public.caller_is_finance()
        OR public.caller_is_pme()
        OR public.caller_is_bd()
        OR public.caller_in_division("DivisionCode")
        OR (pi_staff_id IS NOT NULL AND pi_staff_id = public.caller_staff_id())
        OR EXISTS (
            SELECT 1
              FROM public.project_staff ps
             WHERE ps."ProjectNo" = projects."ProjectNo"
               AND ps.staff_id IS NOT NULL
               AND ps.staff_id = public.caller_staff_id()
        )
    );

-- Propagate mou_id, overhead_pct, gst_applicable on sanction
CREATE OR REPLACE FUNCTION public.proposal_sanction(
    p_id uuid,
    p_project_no text,
    p_sanction_ref text,
    p_sanction_date date,
    p_amount numeric,
    p_document_id uuid,
    p_project_id text DEFAULT NULL::text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
    v_row   public.proposals%ROWTYPE;
    v_pid   text;
    v_no    text := btrim(coalesce(p_project_no, ''));
    v_start date;
    v_end   date;
    v_staff text;
BEGIN
    SELECT * INTO v_row FROM public.proposals WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Proposal not found'; END IF;
    IF NOT public.proposal_caller_may_act(v_row, 'SANCTION') THEN
        RAISE EXCEPTION 'Only PME can record the sanction';
    END IF;
    IF v_row.status NOT IN ('APPROVED', 'OM_ISSUED') THEN
        RAISE EXCEPTION 'The proposal must be approved before it is sanctioned';
    END IF;
    IF EXISTS (SELECT 1 FROM public.proposal_review_steps
                WHERE proposal_id = p_id AND status = 'PENDING') THEN
        RAISE EXCEPTION 'A review step is still pending';
    END IF;
    IF v_no = '' THEN RAISE EXCEPTION 'Enter the project number'; END IF;
    IF coalesce(btrim(p_sanction_ref), '') = '' OR p_sanction_date IS NULL THEN
        RAISE EXCEPTION 'Enter the sanction order number and date';
    END IF;
    IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Enter the sanctioned amount'; END IF;
    IF p_document_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.proposal_documents d
         WHERE d.id = p_document_id AND d.proposal_id = p_id AND d.doc_type = 'sanction_order') THEN
        RAISE EXCEPTION 'Upload the scanned sanction order first';
    END IF;
    -- Guidelines §2.2 coding (FY 2024-25 onwards): category, then six digits.
    IF v_row.track = 'HQ' AND v_row.category_code IN ('FIR','FBR','NCP','FTT','FTC','MMP','FCP','HCP')
       AND v_no !~ ('^' || v_row.category_code || '[0-9]{6}$') THEN
        RAISE EXCEPTION 'An % project number is % followed by six digits, e.g. %040511',
            v_row.category_code, v_row.category_code, v_row.category_code;
    END IF;
    IF v_row.proposed_start_date IS NULL OR v_row.proposed_duration_months IS NULL THEN
        RAISE EXCEPTION 'The proposal has no start date or duration';
    END IF;

    v_pid := coalesce(nullif(btrim(p_project_id), ''), 'PRJ-' || substring(v_row.proposal_code FROM 6));
    IF EXISTS (SELECT 1 FROM public.projects WHERE "ProjectID" = v_pid) THEN
        RAISE EXCEPTION 'A project with ID % already exists', v_pid;
    END IF;

    v_start := v_row.proposed_start_date;
    v_end   := (v_start + make_interval(months => v_row.proposed_duration_months) - interval '1 day')::date;
    SELECT "ID" INTO v_staff FROM public.staff WHERE user_id = v_row.pi_user_id LIMIT 1;

    INSERT INTO public.projects (
        "ProjectID", "ProjectNo", "ProjectName", "FundType", "SponsorerType", "SponsorerName",
        "ProjectCategory", "StartDate", "CompletioDate", "SanctionedCost", "UtilizedAmount",
        "PrincipalInvestigator", "DivisionCode", "ApprovalAuthority",
        stage, track, pi_staff_id, proposal_id, sanction_ref, sanction_date,
        mou_id, overhead_pct, gst_applicable
    ) VALUES (
        v_pid, v_no, v_row.title, v_row.fund_type, v_row.sponsor_type, v_row.sponsor_name,
        coalesce(v_row.category_code, v_row.project_category), v_start::text, v_end::text, p_amount::text, '0',
        v_row.pi_name, v_row.division_code,
        CASE v_row.track
            WHEN 'HQ' THEN 'CSIR HQ'
            WHEN 'ULIP' THEN 'Director, CSIR-AMPRI'
            WHEN 'OLP' THEN 'Director, CSIR-AMPRI'
            WHEN 'SSP' THEN 'Director, CSIR-AMPRI'
            WHEN 'CNP' THEN 'Director, CSIR-AMPRI'
            WHEN 'CLP' THEN 'Director, CSIR-AMPRI'
            WHEN 'TSP' THEN 'Director, CSIR-AMPRI'
            ELSE coalesce(nullif(btrim(v_row.sponsor_name), ''), 'Sponsoring Agency')
        END,
        'SANCTIONED', v_row.track, v_staff, p_id, btrim(p_sanction_ref), p_sanction_date,
        v_row.mou_id, v_row.overhead_pct, coalesce(v_row.gst_applicable, false)
    );

    INSERT INTO public.project_budget_lines (project_id, fiscal_year, head, item, amount, source)
    SELECT v_pid, fiscal_year, head, item, amount, 'SANCTION'
      FROM public.proposal_budget_lines WHERE proposal_id = p_id;

    UPDATE public.proposals SET
        status = 'LINKED', sanctioned_amount = p_amount, sanction_date = p_sanction_date,
        om_number = btrim(p_sanction_ref), om_date = p_sanction_date,
        linked_project_no = v_no, project_id = v_pid,
        updated_at = now(), last_status_change_by = auth.uid(), last_status_change_at = now()
     WHERE id = p_id;

    INSERT INTO public.proposal_status_history(proposal_id, from_status, to_status, payload, changed_by)
    VALUES (p_id, v_row.status, 'LINKED',
            jsonb_build_object('project_id', v_pid, 'project_no', v_no, 'sanction_ref', btrim(p_sanction_ref),
                               'sanction_date', p_sanction_date, 'amount', p_amount, 'document_id', p_document_id),
            auth.uid());
    RETURN v_pid;
END;
$$;

-- ── 3. Governed direct project onboarding, metadata edit & archive RPCs ────

CREATE OR REPLACE FUNCTION public.project_onboard_direct(
    p_payload jsonb,
    p_budget_lines jsonb DEFAULT '[]'::jsonb,
    p_positions jsonb DEFAULT '[]'::jsonb
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller     uuid := auth.uid();
    v_is_pme     boolean := public.caller_is_pme();
    v_is_bd      boolean := public.caller_is_bd();
    v_is_master  boolean := public.caller_has_role('MasterAdmin');
    v_pid        text := btrim(coalesce(p_payload ->> 'project_id', ''));
    v_pno        text := btrim(coalesce(p_payload ->> 'project_no', ''));
    v_pname      text := btrim(coalesce(p_payload ->> 'project_name', ''));
    v_track      text := NULLIF(upper(btrim(coalesce(p_payload ->> 'track', ''))), '');
    v_stage      text := coalesce(NULLIF(upper(btrim(coalesce(p_payload ->> 'stage', ''))), ''), 'SANCTIONED');
    v_pi_id      text := NULLIF(btrim(coalesce(p_payload ->> 'pi_staff_id', '')), '');
    v_pi_name    text := btrim(coalesce(p_payload ->> 'pi_name', ''));
    v_start      date := NULLIF(btrim(coalesce(p_payload ->> 'start_date', '')), '')::date;
    v_end        date := NULLIF(btrim(coalesce(p_payload ->> 'end_date', '')), '')::date;
    v_cost       numeric := NULLIF(btrim(coalesce(p_payload ->> 'sanctioned_cost', '')), '')::numeric;
    v_sanc_ref   text := NULLIF(btrim(coalesce(p_payload ->> 'sanction_ref', '')), '');
    v_sanc_date  date := NULLIF(btrim(coalesce(p_payload ->> 'sanction_date', '')), '')::date;
    v_mou_id     uuid := NULLIF(btrim(coalesce(p_payload ->> 'mou_id', '')), '')::uuid;
    v_overhead   numeric(5,2) := NULLIF(btrim(coalesce(p_payload ->> 'overhead_pct', '')), '')::numeric;
    v_gst        boolean := coalesce((p_payload ->> 'gst_applicable')::boolean, false);
    v_group      text;
    v_req_bd     boolean;
    v_line       jsonb;
    v_pos        jsonb;
BEGIN
    IF v_caller IS NULL OR NOT (v_is_pme OR v_is_bd OR v_is_master) THEN
        RAISE EXCEPTION 'Only PME, BD, or MasterAdmin may onboard projects';
    END IF;
    IF v_pid = '' OR v_pno = '' OR v_pname = '' THEN
        RAISE EXCEPTION 'Project ID, Project No, and Project Name are required';
    END IF;
    IF EXISTS (SELECT 1 FROM public.projects WHERE "ProjectID" = v_pid) THEN
        RAISE EXCEPTION 'A project with ID % already exists', v_pid;
    END IF;
    IF v_stage NOT IN ('SANCTIONED', 'ACTIVE', 'ON_HOLD', 'CLOSING', 'CLOSED', 'ARCHIVED', 'FORECLOSED') THEN
        RAISE EXCEPTION 'Invalid project stage: %', v_stage;
    END IF;
    IF v_track IS NOT NULL THEN
        SELECT scheme_group, requires_bd_vetting
          INTO v_group, v_req_bd
          FROM public.project_schemes
         WHERE code = v_track;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Unknown project scheme/track: %', v_track;
        END IF;
        IF v_is_bd AND NOT v_is_pme AND NOT v_is_master
           AND NOT (coalesce(v_req_bd, false) OR v_group = 'COMMERCIAL_BD') THEN
            RAISE EXCEPTION 'BD can only onboard commercial/BD-vetted project tracks (SSP, CNP, CLP, TSP)';
        END IF;
    ELSIF v_is_bd AND NOT v_is_pme AND NOT v_is_master THEN
        RAISE EXCEPTION 'Select a commercial/BD project track';
    END IF;

    IF v_start IS NOT NULL AND v_end IS NOT NULL AND v_end < v_start THEN
        RAISE EXCEPTION 'End date cannot be before start date';
    END IF;
    IF v_cost IS NOT NULL AND v_cost < 0 THEN
        RAISE EXCEPTION 'Sanctioned cost cannot be negative';
    END IF;
    IF v_overhead IS NOT NULL AND (v_overhead < 0 OR v_overhead > 100) THEN
        RAISE EXCEPTION 'Overhead percent must be between 0 and 100';
    END IF;

    -- Resolve PI name from staff table so PrincipalInvestigator never holds a raw staff ID.
    IF v_pi_id IS NOT NULL THEN
        SELECT "Name" INTO v_pi_name FROM public.staff WHERE "ID" = v_pi_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Staff ID % not found', v_pi_id;
        END IF;
    END IF;

    INSERT INTO public.projects (
        "ProjectID", "ProjectNo", "ProjectName", "FundType", "SponsorerType", "SponsorerName",
        "ProjectCategory", "ProjectStatus", "StartDate", "CompletioDate",
        "SanctionedCost", "UtilizedAmount", "PrincipalInvestigator", "DivisionCode",
        "Extension", "ApprovalAuthority",
        pi_staff_id, stage, track, sanctioned_cost, start_date, end_date,
        sanction_ref, sanction_date, mou_id, overhead_pct, gst_applicable
    ) VALUES (
        v_pid, v_pno, v_pname,
        NULLIF(btrim(coalesce(p_payload ->> 'fund_type', '')), ''),
        NULLIF(btrim(coalesce(p_payload ->> 'sponsorer_type', '')), ''),
        NULLIF(btrim(coalesce(p_payload ->> 'sponsorer_name', '')), ''),
        NULLIF(btrim(coalesce(p_payload ->> 'project_category', '')), ''),
        public.project_stage_label(v_stage),
        v_start::text, v_end::text,
        CASE WHEN v_cost IS NOT NULL THEN v_cost::text END,
        '0',
        NULLIF(v_pi_name, ''),
        NULLIF(btrim(coalesce(p_payload ->> 'division_code', '')), ''),
        NULLIF(btrim(coalesce(p_payload ->> 'extension', '')), ''),
        NULLIF(btrim(coalesce(p_payload ->> 'approval_authority', '')), ''),
        v_pi_id, v_stage, v_track, v_cost, v_start, v_end,
        v_sanc_ref, v_sanc_date, v_mou_id, v_overhead, v_gst
    );

    FOR v_line IN SELECT * FROM jsonb_array_elements(coalesce(p_budget_lines, '[]'::jsonb)) LOOP
        IF coalesce((v_line ->> 'amount')::numeric, 0) > 0 THEN
            INSERT INTO public.project_budget_lines (project_id, fiscal_year, head, item, amount, source)
            VALUES (
                v_pid,
                btrim(v_line ->> 'fiscal_year'),
                upper(btrim(v_line ->> 'head')),
                coalesce(btrim(v_line ->> 'item'), ''),
                (v_line ->> 'amount')::numeric,
                'SANCTION'
            );
        END IF;
    END LOOP;

    FOR v_pos IN SELECT * FROM jsonb_array_elements(coalesce(p_positions, '[]'::jsonb)) LOOP
        IF length(btrim(coalesce(v_pos ->> 'position_code', ''))) > 0
           AND coalesce((v_pos ->> 'sanctioned_count')::int, 0) > 0 THEN
            INSERT INTO public.project_sanctioned_positions (
                project_id, position_code, sanctioned_count, monthly_emoluments,
                valid_from, valid_to, sanction_ref, created_by
            ) VALUES (
                v_pid,
                btrim(v_pos ->> 'position_code'),
                (v_pos ->> 'sanctioned_count')::int,
                NULLIF(btrim(coalesce(v_pos ->> 'monthly_emoluments', '')), '')::numeric,
                v_start, v_end, v_sanc_ref, v_caller
            )
            ON CONFLICT (project_id, position_code) DO UPDATE
               SET sanctioned_count = EXCLUDED.sanctioned_count,
                   monthly_emoluments = EXCLUDED.monthly_emoluments,
                   updated_at = now();
        END IF;
    END LOOP;

    IF v_start IS NOT NULL AND v_end IS NOT NULL THEN
        PERFORM public.project_generate_slots(v_pid);
    END IF;

    INSERT INTO public.project_events (project_id, actor, kind, summary)
    VALUES (
        v_pid, v_caller, 'ONBOARDED',
        format('Project %s onboarded (%s)%s', v_pno, coalesce(v_track, 'unclassified'),
               CASE WHEN v_sanc_ref IS NOT NULL THEN ' — sanction ' || v_sanc_ref ELSE '' END)
    );

    RETURN v_pid;
END;
$$;

REVOKE ALL ON FUNCTION public.project_onboard_direct(jsonb, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_onboard_direct(jsonb, jsonb, jsonb) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.project_update_metadata(
    p_project_id text,
    p_patch jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller     uuid := auth.uid();
    v_is_pme     boolean := public.caller_is_pme();
    v_is_bd      boolean := public.caller_is_bd();
    v_is_master  boolean := public.caller_has_role('MasterAdmin');
    v_pr         public.projects%ROWTYPE;
    v_group      text;
    v_req_bd     boolean;
    v_pi_id      text;
    v_pi_name    text;
    v_track      text;
    v_stage      text;
    v_start      date;
    v_end        date;
    v_cost       numeric;
    v_overhead   numeric(5,2);
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    SELECT * INTO v_pr FROM public.projects WHERE "ProjectID" = p_project_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Project not found';
    END IF;

    IF NOT (v_is_pme OR v_is_master) THEN
        IF v_is_bd THEN
            SELECT s.scheme_group, s.requires_bd_vetting
              INTO v_group, v_req_bd
              FROM public.project_schemes s
             WHERE s.code = v_pr.track;
            IF NOT FOUND OR NOT (coalesce(v_req_bd, false) OR v_group = 'COMMERCIAL_BD') THEN
                RAISE EXCEPTION 'BD may only edit commercial/BD-vetted project metadata';
            END IF;
        ELSE
            RAISE EXCEPTION 'Only PME, BD (commercial tracks), or MasterAdmin may edit project metadata';
        END IF;
    END IF;

    v_pi_id := CASE WHEN p_patch ? 'pi_staff_id' THEN NULLIF(btrim(coalesce(p_patch ->> 'pi_staff_id', '')), '') ELSE v_pr.pi_staff_id END;
    v_pi_name := v_pr."PrincipalInvestigator";
    IF p_patch ? 'pi_staff_id' THEN
        IF v_pi_id IS NOT NULL THEN
            SELECT "Name" INTO v_pi_name FROM public.staff WHERE "ID" = v_pi_id;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Staff ID % not found', v_pi_id;
            END IF;
        ELSIF p_patch ? 'pi_name' THEN
            v_pi_name := NULLIF(btrim(coalesce(p_patch ->> 'pi_name', '')), '');
        END IF;
    ELSIF p_patch ? 'pi_name' THEN
        v_pi_name := NULLIF(btrim(coalesce(p_patch ->> 'pi_name', '')), '');
    END IF;

    v_track := CASE WHEN p_patch ? 'track' THEN NULLIF(upper(btrim(coalesce(p_patch ->> 'track', ''))), '') ELSE v_pr.track END;
    IF v_track IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.project_schemes WHERE code = v_track) THEN
        RAISE EXCEPTION 'Unknown project scheme/track: %', v_track;
    END IF;

    v_stage := CASE WHEN p_patch ? 'stage' THEN NULLIF(upper(btrim(coalesce(p_patch ->> 'stage', ''))), '') ELSE v_pr.stage END;
    IF v_stage IS NOT NULL AND v_stage NOT IN ('SANCTIONED', 'ACTIVE', 'ON_HOLD', 'CLOSING', 'CLOSED', 'ARCHIVED', 'FORECLOSED') THEN
        RAISE EXCEPTION 'Invalid project stage: %', v_stage;
    END IF;

    v_start := CASE WHEN p_patch ? 'start_date' THEN NULLIF(btrim(coalesce(p_patch ->> 'start_date', '')), '')::date ELSE v_pr.start_date END;
    v_end   := CASE WHEN p_patch ? 'end_date'   THEN NULLIF(btrim(coalesce(p_patch ->> 'end_date', '')), '')::date   ELSE v_pr.end_date END;
    IF v_start IS NOT NULL AND v_end IS NOT NULL AND v_end < v_start THEN
        RAISE EXCEPTION 'End date cannot be before start date';
    END IF;

    v_cost := CASE WHEN p_patch ? 'sanctioned_cost' THEN NULLIF(btrim(coalesce(p_patch ->> 'sanctioned_cost', '')), '')::numeric ELSE v_pr.sanctioned_cost END;
    IF v_cost IS NOT NULL AND v_cost < 0 THEN
        RAISE EXCEPTION 'Sanctioned cost cannot be negative';
    END IF;

    v_overhead := CASE WHEN p_patch ? 'overhead_pct' THEN NULLIF(btrim(coalesce(p_patch ->> 'overhead_pct', '')), '')::numeric ELSE v_pr.overhead_pct END;
    IF v_overhead IS NOT NULL AND (v_overhead < 0 OR v_overhead > 100) THEN
        RAISE EXCEPTION 'Overhead percent must be between 0 and 100';
    END IF;

    UPDATE public.projects
       SET "ProjectName"           = CASE WHEN p_patch ? 'project_name'       THEN coalesce(NULLIF(btrim(p_patch ->> 'project_name'), ''), "ProjectName") ELSE "ProjectName" END,
           "FundType"              = CASE WHEN p_patch ? 'fund_type'          THEN NULLIF(btrim(coalesce(p_patch ->> 'fund_type', '')), '') ELSE "FundType" END,
           "SponsorerType"         = CASE WHEN p_patch ? 'sponsorer_type'     THEN NULLIF(btrim(coalesce(p_patch ->> 'sponsorer_type', '')), '') ELSE "SponsorerType" END,
           "SponsorerName"         = CASE WHEN p_patch ? 'sponsorer_name'     THEN NULLIF(btrim(coalesce(p_patch ->> 'sponsorer_name', '')), '') ELSE "SponsorerName" END,
           "ProjectCategory"       = CASE WHEN p_patch ? 'project_category'   THEN NULLIF(btrim(coalesce(p_patch ->> 'project_category', '')), '') ELSE "ProjectCategory" END,
           "DivisionCode"          = CASE WHEN p_patch ? 'division_code'      THEN NULLIF(btrim(coalesce(p_patch ->> 'division_code', '')), '') ELSE "DivisionCode" END,
           "Extension"             = CASE WHEN p_patch ? 'extension'          THEN NULLIF(btrim(coalesce(p_patch ->> 'extension', '')), '') ELSE "Extension" END,
           "ApprovalAuthority"     = CASE WHEN p_patch ? 'approval_authority' THEN NULLIF(btrim(coalesce(p_patch ->> 'approval_authority', '')), '') ELSE "ApprovalAuthority" END,
           pi_staff_id             = v_pi_id,
           "PrincipalInvestigator" = v_pi_name,
           track                   = v_track,
           stage                   = v_stage,
           "ProjectStatus"         = CASE WHEN p_patch ? 'stage' AND v_stage IS NOT NULL THEN public.project_stage_label(v_stage) ELSE "ProjectStatus" END,
           start_date              = v_start,
           "StartDate"             = CASE WHEN p_patch ? 'start_date' THEN v_start::text ELSE "StartDate" END,
           end_date                = v_end,
           "CompletioDate"         = CASE WHEN p_patch ? 'end_date' THEN v_end::text ELSE "CompletioDate" END,
           sanctioned_cost         = v_cost,
           "SanctionedCost"        = CASE WHEN p_patch ? 'sanctioned_cost' THEN v_cost::text ELSE "SanctionedCost" END,
           sanction_ref            = CASE WHEN p_patch ? 'sanction_ref' THEN NULLIF(btrim(coalesce(p_patch ->> 'sanction_ref', '')), '') ELSE sanction_ref END,
           sanction_date           = CASE WHEN p_patch ? 'sanction_date' THEN NULLIF(btrim(coalesce(p_patch ->> 'sanction_date', '')), '')::date ELSE sanction_date END,
           mou_id                  = CASE WHEN p_patch ? 'mou_id' THEN NULLIF(btrim(coalesce(p_patch ->> 'mou_id', '')), '')::uuid ELSE mou_id END,
           overhead_pct            = v_overhead,
           gst_applicable          = CASE WHEN p_patch ? 'gst_applicable' THEN coalesce((p_patch ->> 'gst_applicable')::boolean, false) ELSE gst_applicable END
     WHERE "ProjectID" = p_project_id;

    INSERT INTO public.project_events (project_id, actor, kind, summary)
    VALUES (p_project_id, v_caller, 'METADATA_UPDATED', 'Project metadata updated');
END;
$$;

REVOKE ALL ON FUNCTION public.project_update_metadata(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_update_metadata(text, jsonb) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.project_cancel_or_archive(
    p_project_id text,
    p_target_stage text,
    p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_stage  text := upper(btrim(coalesce(p_target_stage, '')));
    v_reason text := btrim(coalesce(p_reason, ''));
BEGIN
    IF v_caller IS NULL OR NOT (public.caller_is_pme() OR public.caller_has_role('MasterAdmin')) THEN
        RAISE EXCEPTION 'Only PME or MasterAdmin may hold, foreclose, or archive a project';
    END IF;
    IF v_stage NOT IN ('ON_HOLD', 'FORECLOSED', 'ARCHIVED') THEN
        RAISE EXCEPTION 'Target stage must be ON_HOLD, FORECLOSED, or ARCHIVED';
    END IF;
    IF length(v_reason) < 10 THEN
        RAISE EXCEPTION 'Provide a reason of at least 10 characters';
    END IF;

    UPDATE public.projects
       SET stage = v_stage,
           "ProjectStatus" = public.project_stage_label(v_stage)
     WHERE "ProjectID" = p_project_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Project not found';
    END IF;

    INSERT INTO public.project_events (project_id, actor, kind, summary)
    VALUES (p_project_id, v_caller, 'STATUS_' || v_stage, v_reason);
END;
$$;

REVOKE ALL ON FUNCTION public.project_cancel_or_archive(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_cancel_or_archive(text, text, text) TO authenticated, service_role;
