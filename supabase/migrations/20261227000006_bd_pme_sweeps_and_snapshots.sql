-- 20261227000006_bd_pme_sweeps_and_snapshots.sql
-- Wave 6 — Automated BD & PME sweeps, External Cash Flow (ECF) snapshot RPC,
-- and my_decisions() integration for BD, PME, FinanceAdmin and Director.

-- ── 1A. BD expiry & deadline sweep ──────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.bd_expiry_and_deadline_sweep(p_today date DEFAULT public.ist_today())
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_n integer := 0;
    v_total integer := 0;
    v_mou_days integer := 90;
    v_ann_days integer := 90;
    v_rule jsonb;
BEGIN
    IF auth.uid() IS NOT NULL AND NOT public.caller_has_role('MasterAdmin') THEN
        RAISE EXCEPTION 'Only service_role or MasterAdmin may run BD sweep';
    END IF;

    BEGIN
        v_rule := public.csir_rule('bd.mou_renewal_notice_days');
        SELECT coalesce(max((elem)::int), 90)
          INTO v_mou_days
          FROM jsonb_array_elements_text(v_rule) elem;
    EXCEPTION WHEN OTHERS THEN
        v_mou_days := 90;
    END;

    BEGIN
        v_rule := public.csir_rule('bd.patent_annuity_notice_days');
        SELECT coalesce(max((elem)::int), 90)
          INTO v_ann_days
          FROM jsonb_array_elements_text(v_rule) elem;
    EXCEPTION WHEN OTHERS THEN
        v_ann_days := 90;
    END;

    -- 1. MoU obligations overdue + expiring MoUs
    UPDATE public.mou_obligations
       SET status = 'OVERDUE', updated_at = now()
     WHERE status = 'OPEN'
       AND due_date IS NOT NULL
       AND due_date < p_today;

    WITH recips AS (
        SELECT DISTINCT ur.user_id
          FROM public.user_roles ur
         WHERE ur.role IN ('BD', 'Director', 'MasterAdmin')
    )
    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT r.user_id,
           'bd-mou-expiry',
           CASE WHEN m.valid_until <= p_today + 30 THEN 'warning' ELSE 'info' END,
           'MoU expiring in ' || (m.valid_until - p_today) || 'd: ' || m.partner_name,
           'Valid until ' || to_char(m.valid_until, 'DD Mon YYYY') || ' · Status: ' || m.status,
           '/bd?tab=mous',
           'rule',
           'bd-mou-exp:' || m.id::text || ':' || m.valid_until::text
      FROM public.mous m
     CROSS JOIN recips r
     WHERE m.status IN ('Active', 'Under Renewal')
       AND m.valid_until IS NOT NULL
       AND m.valid_until BETWEEN p_today AND p_today + v_mou_days
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_total := v_total + v_n;

    -- 2. Patent annuity deadlines
    UPDATE public.ip_annuities
       SET status = 'DUE', updated_at = now()
     WHERE status = 'UPCOMING'
       AND due_date <= p_today + 30;

    WITH recips AS (
        SELECT DISTINCT ur.user_id
          FROM public.user_roles ur
         WHERE ur.role IN ('BD', 'FinanceAdmin', 'Director', 'MasterAdmin')
    )
    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT r.user_id,
           'bd-patent-annuity',
           CASE WHEN a.due_date < p_today THEN 'danger' ELSE 'warning' END,
           'Patent annuity due (' || a.ip_id || ' Y' || a.annuity_year || ')',
           'Jurisdiction ' || a.jurisdiction || ' · Due ' || to_char(a.due_date, 'DD Mon YYYY') || ' · ₹' || a.fee_inr::text,
           '/bd?tab=ip',
           'rule',
           'bd-annuity-due:' || a.id::text || ':' || a.due_date::text
      FROM public.ip_annuities a
     CROSS JOIN recips r
     WHERE a.status IN ('UPCOMING', 'DUE')
       AND a.due_date <= p_today + v_ann_days
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_total := v_total + v_n;

    -- 3. Idle BD deal threads (21d+)
    WITH recips AS (
        SELECT DISTINCT ur.user_id
          FROM public.user_roles ur
         WHERE ur.role IN ('BD', 'MasterAdmin')
    )
    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT r.user_id,
           'bd-deal-idle',
           'info',
           'BD thread idle 21d+: ' || t.partner_name,
           'Stage: ' || t.stage || ' · Last contact ' || to_char(t.last_contact_on, 'DD Mon YYYY'),
           '/bd?tab=pipeline',
           'rule',
           'bd-deal-idle:' || t.id::text || ':' || to_char(p_today, 'IYYY-IW')
      FROM public.outside_threads t
     CROSS JOIN recips r
     WHERE t.status = 'OPEN'
       AND t.last_contact_on <= p_today - 21
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_total := v_total + v_n;

    -- 4. Overdue tech transfer payment milestones
    UPDATE public.bd_transfer_milestones
       SET status = 'OVERDUE', updated_at = now()
     WHERE status IN ('DUE', 'INVOICED')
       AND due_date IS NOT NULL
       AND due_date < p_today;

    WITH recips AS (
        SELECT DISTINCT ur.user_id
          FROM public.user_roles ur
         WHERE ur.role IN ('BD', 'FinanceAdmin', 'MasterAdmin')
    )
    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT r.user_id,
           'bd-milestone-overdue',
           'warning',
           'Overdue transfer receipt: ' || tt.licensee,
           ms.title || ' (' || ms.milestone_kind || ') · Due ' || to_char(ms.due_date, 'DD Mon YYYY'),
           '/bd?tab=revenue',
           'rule',
           'bd-ms-overdue:' || ms.id::text || ':' || coalesce(ms.due_date::text, 'nodate')
      FROM public.bd_transfer_milestones ms
      JOIN public.tech_transfers tt ON tt.id = ms.transfer_id
     CROSS JOIN recips r
     WHERE ms.status = 'OVERDUE'
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_total := v_total + v_n;

    RETURN v_total;
END;
$$;

REVOKE ALL ON FUNCTION public.bd_expiry_and_deadline_sweep(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bd_expiry_and_deadline_sweep(date) TO service_role;
SELECT cron.schedule('bd-expiry-deadline-sweep', '40 1 * * *', 'select public.bd_expiry_and_deadline_sweep()');

-- ── 1B. PME execution sweep ─────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.pme_execution_sweep(p_today date DEFAULT public.ist_today())
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_n integer := 0;
    v_total integer := 0;
BEGIN
    IF auth.uid() IS NOT NULL AND NOT public.caller_has_role('MasterAdmin') THEN
        RAISE EXCEPTION 'Only service_role or MasterAdmin may run PME sweep';
    END IF;

    -- 1. Overdue project tasks -> PME + assignee
    WITH recips AS (
        SELECT t.id AS task_id, t.project_id, t.title, t.due_date, ur.user_id
          FROM public.project_tasks t
          JOIN public.user_roles ur ON ur.role = 'PME'
         WHERE t.status <> 'DONE' AND t.due_date IS NOT NULL AND t.due_date < p_today
        UNION
        SELECT t.id, t.project_id, t.title, t.due_date, s.user_id
          FROM public.project_tasks t
          JOIN public.staff s ON s."ID" = t.assignee_staff_id AND s.user_id IS NOT NULL
         WHERE t.status <> 'DONE' AND t.due_date IS NOT NULL AND t.due_date < p_today
    )
    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT r.user_id,
           'pme-task-overdue',
           'warning',
           'Overdue task: ' || r.title,
           'Project ' || r.project_id || ' · Due ' || to_char(r.due_date, 'DD Mon YYYY'),
           '/projects/' || r.project_id,
           'rule',
           'pme-task-overdue:' || r.task_id::text || ':' || r.due_date::text
      FROM recips r
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_total := v_total + v_n;

    -- 2. Overdue project deliverables -> PME + PI
    WITH recips AS (
        SELECT d.id AS deliv_id, d.project_id, d.title, d.due_date, ur.user_id
          FROM public.project_deliverables d
          JOIN public.user_roles ur ON ur.role = 'PME'
         WHERE d.status IN ('PLANNED', 'DRAFT', 'SUBMITTED') AND d.due_date IS NOT NULL AND d.due_date < p_today
        UNION
        SELECT d.id, d.project_id, d.title, d.due_date, s.user_id
          FROM public.project_deliverables d
          JOIN public.projects p ON p."ProjectID" = d.project_id
          JOIN public.staff s ON s."ID" = p.pi_staff_id AND s.user_id IS NOT NULL
         WHERE d.status IN ('PLANNED', 'DRAFT', 'SUBMITTED') AND d.due_date IS NOT NULL AND d.due_date < p_today
    )
    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT r.user_id,
           'pme-deliverable-overdue',
           'warning',
           'Overdue deliverable: ' || r.title,
           'Project ' || r.project_id || ' · Due ' || to_char(r.due_date, 'DD Mon YYYY'),
           '/projects/' || r.project_id,
           'rule',
           'pme-deliv-overdue:' || r.deliv_id::text || ':' || r.due_date::text
      FROM recips r
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_total := v_total + v_n;

    -- 3. Pending UC/SE approvals (14d+) -> PME / FinanceAdmin / Director
    WITH recips AS (
        SELECT u.id AS uc_id, u.project_id, u.fiscal_year, u.kind, u.status, ur.user_id
          FROM public.project_uc_se u
          JOIN public.user_roles ur
            ON (u.status = 'DRAFT' AND ur.role = 'PME')
            OR (u.status = 'PME_VERIFIED' AND ur.role = 'FinanceAdmin')
            OR (u.status = 'FINANCE_VERIFIED' AND ur.role = 'Director')
         WHERE u.status IN ('DRAFT', 'PME_VERIFIED', 'FINANCE_VERIFIED')
           AND u.created_at::date <= p_today - 14
    )
    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT r.user_id,
           'pme-uc-pending',
           'info',
           'UC/SE awaiting review: ' || r.kind || ' (' || r.fiscal_year || ')',
           'Project ' || r.project_id || ' · Status: ' || r.status,
           '/projects/' || r.project_id,
           'rule',
           'pme-uc-pending:' || r.uc_id::text || ':' || r.status
      FROM recips r
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_total := v_total + v_n;

    RETURN v_total;
END;
$$;

REVOKE ALL ON FUNCTION public.pme_execution_sweep(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pme_execution_sweep(date) TO service_role;
SELECT cron.schedule('pme-execution-sweep', '45 1 * * *', 'select public.pme_execution_sweep()');

-- ── 1C. External Cash Flow (ECF) snapshot RPC ───────────────────────────────

CREATE OR REPLACE FUNCTION public.bd_ecf_summary(p_fy text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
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
     WHERE status IN ('PAID', 'CLOSED');

    SELECT coalesce(sum(received_amount_inr), 0)
      INTO v_licensing_received
      FROM public.bd_transfer_milestones
     WHERE status = 'RECEIVED';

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
$$;

REVOKE ALL ON FUNCTION public.bd_ecf_summary(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bd_ecf_summary(text) TO authenticated, service_role;

-- ── 1D. Upgrade my_decisions() with BD, PME, UC/SE, Revenue & IDF queues ────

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
        -- 1. Proposal review steps (now includes BD_VETTING & LEGAL_IP_CHECK)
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

        -- 5. Room bookings waiting on desk / authority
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

        -- 6. Hospitality requests waiting on desk / authority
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

        -- 7. Project UC/SE verification & signature steps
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

        -- 8. CSIR revenue-sharing distributions awaiting approval/disbursement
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

        -- 9. Invention disclosures awaiting BD / Director action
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

        -- 10. Invoiced consultancy / testing requests awaiting Finance payment confirmation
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
