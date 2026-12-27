-- 20261228000002_bd_pme_apar_fault_fixes.sql
-- Nine faults found by running the whole BD / PME / APAR story on 2026-12-27
-- (scripts/db/bdPmeAparScenario.db.test.ts, F1-F3, F5-F8, F17, F18).
-- Functions are the shipped bodies with only the faulty lines changed.

-- ── F1. Money spent reaches "UtilizedAmount" on every project whose ledger is
--        complete: sanctioned, brought in, or onboarded directly. Excel rows
--        that were not brought in keep their own figure (possibly in lakhs). ──

CREATE OR REPLACE FUNCTION public.project_expenditure_sync_utilized()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
    UPDATE public.projects p
       SET "UtilizedAmount" = (SELECT coalesce(sum(amount), 0)::text FROM public.project_expenditure
                                WHERE project_id = NEW.project_id)
     WHERE p."ProjectID" = NEW.project_id
       AND (p.proposal_id IS NOT NULL
            OR p.legacy_completed_at IS NOT NULL
            OR EXISTS (SELECT 1 FROM public.project_events e
                        WHERE e.project_id = p."ProjectID" AND e.kind = 'ONBOARDED'));
    RETURN NULL;
END;
$function$;

UPDATE public.projects p
   SET "UtilizedAmount" = x.spent::text
  FROM (SELECT project_id, sum(amount) AS spent FROM public.project_expenditure GROUP BY project_id) x
 WHERE x.project_id = p."ProjectID"
   AND p.stage IS DISTINCT FROM 'ARCHIVED'
   AND p.proposal_id IS NULL
   AND (p.legacy_completed_at IS NOT NULL
        OR EXISTS (SELECT 1 FROM public.project_events e
                    WHERE e.project_id = p."ProjectID" AND e.kind = 'ONBOARDED'));

-- ── F2. The yearly cash total counts service and licence money of that year only ──

CREATE OR REPLACE FUNCTION public.bd_ecf_summary(p_fy text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    v_today date := public.ist_today();
    v_fy text;
    v_service_quoted numeric(14,2) := 0;
    v_service_received numeric(14,2) := 0;
    v_licensing_received numeric(14,2) := 0;
    v_licensing_pipeline numeric(14,2) := 0;
    v_grant_receipts numeric(14,2) := 0;
    v_rev_dist numeric(14,2) := 0;
    v_rev_pending integer := 0;
    v_uc_finance integer := 0;
    v_srv_pending integer := 0;
    v_ms_pending integer := 0;
    v_open_idfs integer := 0;
    v_ann_due integer := 0;
BEGIN
    IF auth.uid() IS NULL OR NOT public.caller_is_verified() THEN
        RAISE EXCEPTION 'Verified user required';
    END IF;

    v_fy := coalesce(
        NULLIF(btrim(p_fy), ''),
        CASE WHEN extract(month FROM v_today) >= 4
             THEN extract(year FROM v_today)::int::text || '-' || lpad(((extract(year FROM v_today)::int + 1) % 100)::text, 2, '0')
             ELSE (extract(year FROM v_today)::int - 1)::text || '-' || lpad((extract(year FROM v_today)::int % 100)::text, 2, '0')
        END
    );

    SELECT coalesce(sum(total_inr), 0)
      INTO v_service_quoted
      FROM public.bd_service_requests
     WHERE status IN ('QUOTED', 'WORK_ORDER_ISSUED', 'IN_PROGRESS', 'REPORT_DELIVERED', 'INVOICED');

    SELECT coalesce(sum(coalesce(paid_amount_inr, total_inr)), 0)
      INTO v_service_received
      FROM public.bd_service_requests
     WHERE status IN ('PAID', 'CLOSED')
       AND public.fiscal_year_of((coalesce(payment_confirmed_at, updated_at) AT TIME ZONE 'Asia/Kolkata')::date) = v_fy;

    SELECT coalesce(sum(received_amount_inr), 0)
      INTO v_licensing_received
      FROM public.bd_transfer_milestones
     WHERE status = 'RECEIVED'
       AND public.fiscal_year_of(coalesce(received_on, (updated_at AT TIME ZONE 'Asia/Kolkata')::date)) = v_fy;

    SELECT coalesce(sum(expected_amount_inr), 0)
      INTO v_licensing_pipeline
      FROM public.bd_transfer_milestones
     WHERE status IN ('DUE', 'INVOICED', 'OVERDUE');

    SELECT coalesce(sum(amount), 0)
      INTO v_grant_receipts
      FROM public.project_fund_receipts
     WHERE fiscal_year = v_fy;

    SELECT coalesce(sum(distributable_inr), 0)
      INTO v_rev_dist
      FROM public.bd_revenue_distributions
     WHERE fiscal_year = v_fy;

    SELECT count(*)::int INTO v_rev_pending FROM public.bd_revenue_distributions WHERE status <> 'DISBURSED';
    SELECT count(*)::int INTO v_uc_finance FROM public.project_uc_se WHERE status = 'PME_VERIFIED';
    SELECT count(*)::int INTO v_srv_pending FROM public.bd_service_requests WHERE status = 'INVOICED';
    SELECT count(*)::int INTO v_ms_pending FROM public.bd_transfer_milestones WHERE status IN ('DUE', 'INVOICED', 'OVERDUE');
    SELECT count(*)::int INTO v_open_idfs FROM public.ip_disclosures WHERE status IN ('SUBMITTED', 'BD_SCREENING', 'IP_COMMITTEE_APPROVED');
    SELECT count(*)::int INTO v_ann_due FROM public.ip_annuities WHERE status IN ('UPCOMING', 'DUE') AND due_date <= v_today + 90;

    RETURN jsonb_build_object(
        'fiscal_year', v_fy,
        'service_quoted_inr', v_service_quoted,
        'service_received_inr', v_service_received,
        'licensing_received_inr', v_licensing_received,
        'licensing_pipeline_inr', v_licensing_pipeline,
        'grant_receipts_fy_inr', v_grant_receipts,
        'total_ecf_received_inr', v_service_received + v_licensing_received + v_grant_receipts,
        'revenue_distributed_fy_inr', v_rev_dist,
        'revenue_pending_approvals', v_rev_pending,
        'pending_uc_finance', v_uc_finance,
        'pending_service_payments', v_srv_pending,
        'pending_milestone_receipts', v_ms_pending,
        'open_idfs', v_open_idfs,
        'annuities_due_90d', v_ann_due
    );
END;
$function$;

-- ── F3. A use certificate opens with last year's closing balance ────────────

CREATE OR REPLACE FUNCTION public.project_uc_generate(p_project_id text, p_fiscal_year text, p_kind text, p_interest_earned numeric DEFAULT 0, p_unspent_refunded numeric DEFAULT 0, p_notes text DEFAULT ''::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    v_caller uuid := auth.uid();
    v_prior_rec numeric(14,2);
    v_prior_exp numeric(14,2);
    v_prior_adj numeric(14,2);
    v_opening numeric(14,2);
    v_grants numeric(14,2);
    v_exp numeric(14,2);
    v_interest numeric(14,2) := coalesce(p_interest_earned, 0);
    v_refund numeric(14,2) := coalesce(p_unspent_refunded, 0);
    v_avail numeric(14,2);
    v_closing numeric(14,2);
    v_heads jsonb;
    v_existing_status text;
    v_id uuid;
BEGIN
    IF v_caller IS NULL OR NOT (
        public.project_caller_is_office(p_project_id)
        OR public.project_caller_is_pi(p_project_id)
        OR public.caller_has_role('FinanceAdmin')
        OR public.caller_has_role('MasterAdmin')
    ) THEN
        RAISE EXCEPTION 'Not authorized to generate UC/SE';
    END IF;
    IF p_kind NOT IN ('GFR_12A', 'GFR_12C', 'SE_ANNUAL', 'SE_FINAL') THEN
        RAISE EXCEPTION 'Invalid UC/SE kind: %', p_kind;
    END IF;

    SELECT status INTO v_existing_status
      FROM public.project_uc_se
     WHERE project_id = p_project_id AND fiscal_year = p_fiscal_year AND kind = p_kind;
    IF v_existing_status IS NOT NULL AND v_existing_status <> 'DRAFT' THEN
        RAISE EXCEPTION 'Cannot regenerate a % UC/SE; return it to DRAFT first', v_existing_status;
    END IF;

    SELECT coalesce(sum(amount), 0) INTO v_prior_rec
      FROM public.project_fund_receipts
     WHERE project_id = p_project_id AND fiscal_year < p_fiscal_year;

    SELECT coalesce(sum(amount), 0) INTO v_prior_exp
      FROM public.project_expenditure
     WHERE project_id = p_project_id AND fiscal_year < p_fiscal_year;

    SELECT coalesce(sum(amount), 0) INTO v_grants
      FROM public.project_fund_receipts
     WHERE project_id = p_project_id AND fiscal_year = p_fiscal_year;

    SELECT coalesce(sum(amount), 0) INTO v_exp
      FROM public.project_expenditure
     WHERE project_id = p_project_id AND fiscal_year = p_fiscal_year;

    -- Interest and refunds are only on the certificates, not in the ledger. One
    -- certificate per earlier year (this kind first), and never a draft.
    SELECT coalesce(sum(y.interest_earned - y.unspent_refunded), 0) INTO v_prior_adj
      FROM (
          SELECT DISTINCT ON (u.fiscal_year) u.interest_earned, u.unspent_refunded
            FROM public.project_uc_se u
           WHERE u.project_id = p_project_id AND u.fiscal_year < p_fiscal_year AND u.status <> 'DRAFT'
           ORDER BY u.fiscal_year, (u.kind = p_kind) DESC, u.updated_at DESC
      ) y;

    v_opening := v_prior_rec - v_prior_exp + v_prior_adj;
    v_avail := v_opening + v_grants + v_interest;
    v_closing := v_avail - v_exp - v_refund;

    SELECT coalesce(jsonb_agg(jsonb_build_object('head', head, 'sanctioned', sanc, 'spent', sp) ORDER BY head), '[]'::jsonb)
      INTO v_heads
      FROM (
          SELECT coalesce(b.head, e.head) AS head,
                 coalesce(b.sanc, 0) AS sanc,
                 coalesce(e.sp, 0) AS sp
            FROM (
                SELECT head, sum(amount) AS sanc
                  FROM public.project_budget_lines
                 WHERE project_id = p_project_id AND fiscal_year = p_fiscal_year
                 GROUP BY head
            ) b
            FULL OUTER JOIN (
                SELECT head, sum(amount) AS sp
                  FROM public.project_expenditure
                 WHERE project_id = p_project_id AND fiscal_year = p_fiscal_year
                 GROUP BY head
            ) e ON e.head = b.head
      ) x;

    INSERT INTO public.project_uc_se (
        project_id, fiscal_year, kind, opening_balance, grants_received, interest_earned,
        total_available, expenditure, unspent_refunded, closing_balance, head_breakdown,
        status, notes, created_by
    ) VALUES (
        p_project_id, p_fiscal_year, p_kind, v_opening, v_grants, v_interest,
        v_avail, v_exp, v_refund, v_closing, v_heads,
        'DRAFT', coalesce(btrim(p_notes), ''), v_caller
    )
    ON CONFLICT (project_id, fiscal_year, kind) DO UPDATE
       SET opening_balance = EXCLUDED.opening_balance,
           grants_received = EXCLUDED.grants_received,
           interest_earned = EXCLUDED.interest_earned,
           total_available = EXCLUDED.total_available,
           expenditure = EXCLUDED.expenditure,
           unspent_refunded = EXCLUDED.unspent_refunded,
           closing_balance = EXCLUDED.closing_balance,
           head_breakdown = EXCLUDED.head_breakdown,
           notes = EXCLUDED.notes,
           updated_at = now()
    RETURNING id INTO v_id;

    RETURN v_id;
END;
$function$;

-- ── F5. The employee's own APAR row no longer comes straight from the table
--        (RLS cannot hide columns). The list goes through this function, which
--        hides the marks with the same rules as apar_get_report_bundle(). ────

CREATE OR REPLACE FUNCTION public.apar_reports_visible(p_cycle_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_admin boolean;
BEGIN
    IF v_caller IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
    v_admin := public.has_any_role(ARRAY['HRAdmin', 'Director', 'MasterAdmin']);
    RETURN (
        SELECT coalesce(jsonb_agg(
                   CASE WHEN r.employee_user_id = v_caller
                        THEN public.apar_get_report_bundle(r.id) -> 'report'
                        ELSE to_jsonb(r) END
                   ORDER BY r.updated_at DESC), '[]'::jsonb)
          FROM public.apar_reports r
         WHERE (p_cycle_id IS NULL OR r.cycle_id = p_cycle_id)
           AND (v_admin
                OR r.employee_user_id = v_caller
                OR public.apar_caller_is_ro(r.id)
                OR (r.status NOT IN ('DRAFT', 'SUBMITTED_TO_RO') AND public.apar_caller_is_revo(r.id)))
    );
END;
$$;
REVOKE ALL ON FUNCTION public.apar_reports_visible(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_reports_visible(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS apar_reports_select ON public.apar_reports;
CREATE POLICY apar_reports_select ON public.apar_reports FOR SELECT TO authenticated
    USING (
        public.has_any_role(ARRAY['HRAdmin', 'Director', 'MasterAdmin'])
        OR public.apar_caller_is_ro(id)
        OR (status NOT IN ('DRAFT', 'SUBMITTED_TO_RO') AND public.apar_caller_is_revo(id))
    );

-- ── F6. HR can add the Reviewing Officer after the first marking ────────────

CREATE OR REPLACE FUNCTION public.apar_mapping_save(p_cycle_id uuid, p_staff_id text, p_cadre_group text, p_revo_staff_id text, p_ro_staff_ids text[], p_notes text DEFAULT ''::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

    -- Sync any existing DRAFT report's RO/RevO rows (and PENDING RevO rows until the RevO starts)
    SELECT id, status INTO v_report_id, v_report_status
      FROM public.apar_reports
     WHERE cycle_id = p_cycle_id AND staff_id = p_staff_id;

    IF v_report_id IS NOT NULL AND v_report_status IN ('DRAFT', 'SUBMITTED_TO_RO', 'SUBMITTED_TO_REVO') THEN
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
$function$;

-- ── F7. The Director's final marks stay between 0 and 100 ───────────────────

CREATE OR REPLACE FUNCTION public.apar_head_decide(p_report_id uuid, p_remarks text, p_final_grade_code text DEFAULT NULL::text, p_final_total_100 numeric DEFAULT NULL::numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    v_caller uuid := auth.uid();
    v_rep public.apar_reports%ROWTYPE;
    v_grade text := NULLIF(upper(btrim(coalesce(p_final_grade_code, ''))), '');
    v_next_status text;
BEGIN
    IF v_caller IS NULL OR NOT public.has_any_role(ARRAY['Director', 'MasterAdmin']) THEN
        RAISE EXCEPTION 'Only Director or MasterAdmin may record Head of Institute decision';
    END IF;
    IF p_final_total_100 IS NOT NULL AND p_final_total_100 NOT BETWEEN 0 AND 100 THEN
        RAISE EXCEPTION 'Final marks must be between 0 and 100';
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
$function$;

-- ── F8. A signed scan opens only for the people of that APAR. Path is
--        <report id>/<file>. The employee opens an own upload at any time, and
--        the officers' scan only after the marks are given. ─────────────────

CREATE OR REPLACE FUNCTION public.apar_caller_may_use_file(p_name text, p_is_own boolean)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT auth.uid() IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.apar_reports r
         WHERE r.id::text = split_part(p_name, '/', 1)
           AND (public.has_any_role(ARRAY['HRAdmin', 'Director', 'MasterAdmin'])
                OR public.apar_caller_is_ro(r.id)
                OR (r.status NOT IN ('DRAFT', 'SUBMITTED_TO_RO') AND public.apar_caller_is_revo(r.id))
                OR (r.employee_user_id = auth.uid()
                    AND (p_is_own OR r.status IN ('COMMUNICATED', 'REPRESENTATION_FILED', 'FINALIZED'))))
    );
$$;
REVOKE ALL ON FUNCTION public.apar_caller_may_use_file(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_caller_may_use_file(text, boolean) TO authenticated, service_role;

DROP POLICY IF EXISTS "apar_docs_storage_select" ON storage.objects;
CREATE POLICY "apar_docs_storage_select" ON storage.objects
    FOR SELECT TO authenticated
    USING (bucket_id = 'apar-documents'::text AND public.caller_is_verified()
           AND public.apar_caller_may_use_file(name, coalesce(owner_id = (select auth.uid())::text, false)));

DROP POLICY IF EXISTS "apar_docs_storage_insert" ON storage.objects;
CREATE POLICY "apar_docs_storage_insert" ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'apar-documents'::text AND public.caller_is_verified()
                AND public.apar_caller_may_use_file(name, true));

-- Only the person who uploaded a scan replaces it.
DROP POLICY IF EXISTS "apar_docs_storage_update" ON storage.objects;
CREATE POLICY "apar_docs_storage_update" ON storage.objects
    FOR UPDATE TO authenticated
    USING (bucket_id = 'apar-documents'::text AND public.caller_is_verified()
           AND owner_id = (select auth.uid())::text AND public.apar_caller_may_use_file(name, true))
    WITH CHECK (bucket_id = 'apar-documents'::text AND public.caller_is_verified()
                AND owner_id = (select auth.uid())::text AND public.apar_caller_may_use_file(name, true));

-- ── F17. The two officer tables asked each other for permission without end ─

CREATE OR REPLACE FUNCTION public.apar_caller_is_ro_on_mapping(p_mapping_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.apar_reporting_officers ro
         WHERE ro.mapping_id = p_mapping_id AND ro.ro_user_id = auth.uid()
    );
$$;
REVOKE ALL ON FUNCTION public.apar_caller_is_ro_on_mapping(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_caller_is_ro_on_mapping(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS apar_mappings_select ON public.apar_officer_mappings;
CREATE POLICY apar_mappings_select ON public.apar_officer_mappings FOR SELECT TO authenticated
    USING (
        public.has_any_role(ARRAY['HRAdmin', 'Director', 'MasterAdmin'])
        OR employee_user_id = (select auth.uid())
        OR reviewing_officer_user_id = (select auth.uid())
        OR public.apar_caller_is_ro_on_mapping(id)
    );

-- ── F18. HR cannot finalize an APAR that the employee has not seen ──────────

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
        -- Never before the employee has been given the marks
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
$function$;
