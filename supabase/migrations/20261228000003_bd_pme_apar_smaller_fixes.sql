-- 20261228000003_bd_pme_apar_smaller_fixes.sql
-- The other nine faults found on 2026-12-27
-- (scripts/db/bdPmeAparScenario.db.test.ts, F4, F9-F16).
-- Functions are the shipped bodies with only the faulty lines changed.

-- ── F4. After a Director's decision the two parts still add up to the total ──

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
    v_perf numeric(5,2);
    v_beh numeric(5,2);
    v_total numeric(5,2);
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

    -- The final mark is always performance (from the grade) + behaviour. A new
    -- total therefore changes the behaviour part.
    v_perf := CASE WHEN v_grade IS NULL THEN v_rep.final_performance_marks_75
                   ELSE round(public.apar_grade_to_marks(v_grade) * 0.75, 2) END;
    IF v_grade IS NOT NULL AND v_perf IS NULL THEN
        RAISE EXCEPTION 'Invalid 7-point grade code: %', v_grade;
    END IF;
    v_beh := CASE WHEN p_final_total_100 IS NULL THEN v_rep.final_behavioral_marks_25
                  ELSE p_final_total_100 - v_perf END;
    IF p_final_total_100 IS NOT NULL AND v_beh NOT BETWEEN 5 AND 25 THEN
        RAISE EXCEPTION 'With this grade the final marks must be between % and %', v_perf + 5, v_perf + 25;
    END IF;
    v_total := coalesce(v_perf + v_beh, v_rep.final_total_100);

    v_next_status := CASE WHEN v_rep.status = 'REPRESENTATION_FILED' THEN 'FINALIZED' ELSE 'REVIEWED_PENDING_DISCLOSURE' END;

    UPDATE public.apar_reports
       SET head_remarks = btrim(coalesce(p_remarks, '')),
           final_grade_code = coalesce(v_grade, final_grade_code),
           final_performance_marks_75 = v_perf,
           final_behavioral_marks_25 = v_beh,
           final_total_100 = v_total,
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
           revised_total_100 = CASE WHEN v_grade IS NULL AND p_final_total_100 IS NULL THEN NULL ELSE v_total END,
           decided_by = v_caller,
           decided_at = now(),
           updated_at = now()
     WHERE report_id = p_report_id AND status = 'PENDING';
END;
$function$;

-- ── F9. The employee sees grade and performance marks, as on the printed form.
--        The total would give away the confidential behaviour marks. ────────

CREATE OR REPLACE FUNCTION public.apar_get_report_bundle(p_report_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
                'final_behavioral_marks_25', NULL,
                -- total - performance = behaviour, so the totals go too
                'ro_total_100', NULL,
                'revo_total_100', NULL,
                'final_total_100', NULL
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
                     || jsonb_build_object('behavioral_scores', '{}'::jsonb, 'behavioral_total_25', NULL, 'total_marks_100', NULL, 'integrity_remarks', '', 'behavioral_redacted', true)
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
                     || jsonb_build_object('behavioral_scores', '{}'::jsonb, 'behavioral_total_25', NULL, 'total_marks_100', NULL, 'integrity_remarks', '', 'behavioral_redacted', true)
            END
          INTO v_revo
          FROM public.apar_revo_appraisals r
         WHERE r.report_id = p_report_id;
    END IF;

    IF v_is_admin OR v_is_emp THEN
        SELECT coalesce(jsonb_agg(
                   CASE WHEN v_can_see_behavioral OR v_emp_can_see_behavioral THEN to_jsonb(rp)
                        ELSE to_jsonb(rp) || jsonb_build_object('revised_total_100', NULL) END
                   ORDER BY rp.created_at DESC), '[]'::jsonb)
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
$function$;

-- ── F10. Only the inventor or BD changes an invention disclosure ────────────

CREATE OR REPLACE FUNCTION public.ip_disclosure_save(p_id uuid, p_title text, p_division_code text, p_ip_kind text DEFAULT 'Patent'::text, p_summary text DEFAULT ''::text, p_project_id text DEFAULT NULL::text, p_lead_inventor_staff_id text DEFAULT NULL::text, p_co_inventors text[] DEFAULT '{}'::text[], p_prior_art_notes text DEFAULT ''::text, p_commercial_potential text DEFAULT ''::text, p_submit boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
            v_caller,
            CASE WHEN coalesce(p_submit, false) THEN now() ELSE NULL END
        )
        RETURNING id INTO v_id;
    ELSE
        IF NOT EXISTS (SELECT 1 FROM public.ip_disclosures d
                        WHERE d.id = p_id
                          AND (public.caller_is_bd() OR public.caller_has_role('MasterAdmin')
                               OR d.submitted_by = v_caller
                               OR d.lead_inventor_staff_id = public.caller_staff_id())) THEN
            RAISE EXCEPTION 'Only the inventor or BD may change this invention disclosure';
        END IF;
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
$function$;

-- ── F11. The cost sheet is locked once the bill is sent ─────────────────────

CREATE OR REPLACE FUNCTION public.bd_service_cost_item_save(p_id uuid, p_service_request_id uuid, p_item_kind text, p_description text, p_quantity numeric, p_unit text DEFAULT 'unit'::text, p_unit_rate_inr numeric DEFAULT 0, p_equipment_id text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    IF v_status IN ('INVOICED', 'PAID', 'CLOSED', 'CANCELLED') THEN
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
$function$;

CREATE OR REPLACE FUNCTION public.bd_service_cost_item_delete(p_item_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    IF v_status IN ('INVOICED', 'PAID', 'CLOSED', 'CANCELLED') THEN
        RAISE EXCEPTION 'Cannot edit cost sheet for % request', v_status;
    END IF;

    DELETE FROM public.bd_service_cost_items WHERE id = p_item_id;
    PERFORM public.bd_service_recompute_totals(v_req_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.bd_service_request_save(p_id uuid, p_service_kind text, p_title text, p_client_name text, p_division_code text, p_organization_id uuid DEFAULT NULL::uuid, p_lead_staff_id text DEFAULT NULL::text, p_project_id text DEFAULT NULL::text, p_scope text DEFAULT ''::text, p_overhead_pct numeric DEFAULT NULL::numeric, p_gst_pct numeric DEFAULT NULL::numeric, p_quote_valid_until date DEFAULT NULL::date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
        IF EXISTS (SELECT 1 FROM public.bd_service_requests
                    WHERE id = p_id AND status IN ('INVOICED', 'PAID', 'CLOSED', 'CANCELLED')) THEN
            RAISE EXCEPTION 'The bill is already sent. Take it back before changing the request';
        END IF;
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
$function$;

-- ── F15. Paid only after a bill, closed only after payment, and then final ──

CREATE OR REPLACE FUNCTION public.bd_service_transition(p_service_id uuid, p_status text, p_ref text DEFAULT NULL::text, p_date date DEFAULT NULL::date, p_paid_amount_inr numeric DEFAULT NULL::numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

    SELECT * INTO v_req FROM public.bd_service_requests WHERE id = p_service_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Service request not found';
    END IF;

    IF v_status = 'PAID' AND v_req.status <> 'INVOICED' THEN
        RAISE EXCEPTION 'Send the bill before confirming the payment';
    END IF;
    IF v_status = 'CLOSED' AND v_req.status <> 'PAID' THEN
        RAISE EXCEPTION 'Only a paid request can be closed';
    END IF;
    IF v_req.status IN ('PAID', 'CLOSED', 'CANCELLED') AND NOT (v_req.status = 'PAID' AND v_status = 'CLOSED') THEN
        RAISE EXCEPTION 'A % request cannot be moved to %', v_req.status, v_status;
    END IF;

    IF v_status IN ('QUOTED', 'WORK_ORDER_ISSUED', 'INVOICED') AND v_req.total_inr <= 0 THEN
        RAISE EXCEPTION 'Add cost items before moving request to %', v_status;
    END IF;

    UPDATE public.bd_service_requests
       SET status = v_status,
           quote_valid_until = CASE WHEN v_status = 'QUOTED' THEN coalesce(p_date, quote_valid_until) ELSE quote_valid_until END,
           work_order_ref = CASE WHEN v_status = 'WORK_ORDER_ISSUED' THEN coalesce(NULLIF(btrim(coalesce(p_ref, '')), ''), work_order_ref) ELSE work_order_ref END,
           work_order_date = CASE WHEN v_status = 'WORK_ORDER_ISSUED' THEN coalesce(p_date, public.ist_today()) ELSE work_order_date END,
           report_delivered_on = CASE WHEN v_status = 'REPORT_DELIVERED' THEN coalesce(p_date, report_delivered_on, public.ist_today()) ELSE report_delivered_on END,
           invoice_ref = CASE WHEN v_status = 'INVOICED' THEN coalesce(NULLIF(btrim(coalesce(p_ref, '')), ''), invoice_ref) ELSE invoice_ref END,
           payment_confirmed_by = CASE WHEN v_status = 'PAID' THEN v_caller ELSE payment_confirmed_by END,
           payment_confirmed_at = CASE WHEN v_status = 'PAID' THEN now() ELSE payment_confirmed_at END,
           payment_ref = CASE WHEN v_status = 'PAID' THEN coalesce(NULLIF(btrim(coalesce(p_ref, '')), ''), payment_ref) ELSE payment_ref END,
           paid_amount_inr = CASE WHEN v_status = 'PAID' THEN coalesce(p_paid_amount_inr, total_inr) ELSE paid_amount_inr END,
           updated_at = now()
     WHERE id = p_service_id;
END;
$function$;

-- ── F12. One payment is shared once ─────────────────────────────────────────

CREATE UNIQUE INDEX bd_revenue_distributions_milestone_once
    ON public.bd_revenue_distributions (transfer_milestone_id) WHERE transfer_milestone_id IS NOT NULL;
CREATE UNIQUE INDEX bd_revenue_distributions_service_once
    ON public.bd_revenue_distributions (service_request_id) WHERE service_request_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.bd_revenue_distribution_create(p_source_kind text, p_fiscal_year text, p_gross_receipt_inr numeric, p_deductions_inr numeric DEFAULT 0, p_transfer_id uuid DEFAULT NULL::uuid, p_transfer_milestone_id uuid DEFAULT NULL::uuid, p_service_request_id uuid DEFAULT NULL::uuid, p_remarks text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

    -- Every distribution names the one receipt it shares, and a receipt is shared once.
    IF v_kind = 'LICENSING' THEN
        IF NOT EXISTS (SELECT 1 FROM public.bd_transfer_milestones WHERE id = p_transfer_milestone_id AND status = 'RECEIVED') THEN
            RAISE EXCEPTION 'Choose the received licence payment that is shared';
        END IF;
    ELSIF NOT EXISTS (SELECT 1 FROM public.bd_service_requests
                       WHERE id = p_service_request_id AND status IN ('PAID', 'CLOSED')
                         AND service_kind = CASE v_kind WHEN 'CONSULTANCY' THEN 'CNP' ELSE 'TSP' END) THEN
        RAISE EXCEPTION 'Choose the paid % request that is shared', lower(v_kind);
    END IF;
    IF EXISTS (SELECT 1 FROM public.bd_revenue_distributions
                WHERE status <> 'DRAFT'
                  AND (transfer_milestone_id = p_transfer_milestone_id OR service_request_id = p_service_request_id)) THEN
        RAISE EXCEPTION 'This payment has already been shared';
    END IF;
    -- A draft is only a calculation: working it out again replaces it.
    DELETE FROM public.bd_revenue_distributions
     WHERE status = 'DRAFT'
       AND (transfer_milestone_id = p_transfer_milestone_id OR service_request_id = p_service_request_id);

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
$function$;

-- ── F13. Client contacts, jobs, money shares and inventions: the roles that
--        open the /bd page (src/constants/access.ts), and the person named. ──

CREATE OR REPLACE FUNCTION public.bd_caller_reads()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public
AS $$
    SELECT public.caller_is_verified()
       AND public.has_any_role(ARRAY['Director', 'DivisionHead', 'HOD', 'FinanceAdmin', 'PME', 'BD', 'MasterAdmin']);
$$;

ALTER POLICY bd_contacts_select ON public.bd_contacts USING (public.bd_caller_reads());
ALTER POLICY bd_service_requests_select ON public.bd_service_requests
    USING (public.bd_caller_reads() OR lead_staff_id = public.caller_staff_id());
ALTER POLICY bd_service_cost_items_select ON public.bd_service_cost_items
    USING (EXISTS (SELECT 1 FROM public.bd_service_requests r WHERE r.id = service_request_id));
ALTER POLICY bd_transfer_milestones_select ON public.bd_transfer_milestones USING (public.bd_caller_reads());
ALTER POLICY bd_revenue_distributions_select ON public.bd_revenue_distributions USING (public.bd_caller_reads());
ALTER POLICY bd_revenue_beneficiaries_select ON public.bd_revenue_beneficiaries
    USING (public.bd_caller_reads() OR staff_id = public.caller_staff_id());
ALTER POLICY ip_disclosures_select ON public.ip_disclosures
    USING (public.bd_caller_reads() OR submitted_by = (select auth.uid()) OR lead_inventor_staff_id = public.caller_staff_id());

-- ── F14. An MoU that is not signed yet is a draft, not "Active" ─────────────

ALTER TABLE public.mous DROP CONSTRAINT mous_status_check;
ALTER TABLE public.mous ADD CONSTRAINT mous_status_check
    CHECK (status IN ('Draft', 'Active', 'Expired', 'Under Renewal', 'Terminated'));
UPDATE public.mous SET status = 'Draft'
 WHERE status = 'Active' AND workflow_status IN ('DRAFT', 'BD_REVIEW', 'LEGAL_REVIEW', 'DIRECTOR_APPROVED');

CREATE OR REPLACE FUNCTION public.bd_mou_save(p_id uuid, p_partner_name text, p_partner_type text, p_agreement_kind text DEFAULT 'MOU'::text, p_organization_id uuid DEFAULT NULL::uuid, p_purpose text DEFAULT ''::text, p_signed_date date DEFAULT NULL::date, p_valid_until date DEFAULT NULL::date, p_division_code text DEFAULT NULL::text, p_pi_staff_id text DEFAULT NULL::text, p_project_id text DEFAULT NULL::text, p_auto_renew boolean DEFAULT false, p_remarks text DEFAULT NULL::text, p_signed_document_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
            CASE WHEN v_wf = 'DRAFT' THEN 'Draft' ELSE 'Active' END, v_wf,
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
$function$;

CREATE OR REPLACE FUNCTION public.bd_mou_transition(p_mou_id uuid, p_workflow_status text, p_signed_date date DEFAULT NULL::date, p_valid_until date DEFAULT NULL::date, p_remarks text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
        WHEN 'DRAFT' THEN 'Draft'
        WHEN 'BD_REVIEW' THEN 'Draft'
        WHEN 'LEGAL_REVIEW' THEN 'Draft'
        WHEN 'DIRECTOR_APPROVED' THEN 'Draft'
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
$function$;

-- ── F16. The old PI loses access when the PI changes ────────────────────────

-- The proposer keeps access while no other person is the project's PI.
CREATE OR REPLACE FUNCTION public.project_caller_is_party(p_project_id text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
    SELECT EXISTS (
        SELECT 1
          FROM public.projects pr
          LEFT JOIN public.proposals p ON p.id = pr.proposal_id
         WHERE pr."ProjectID" = p_project_id
           AND (
               (pr.pi_staff_id IS NOT NULL AND pr.pi_staff_id = public.caller_staff_id())
               OR ((p.pi_user_id = (SELECT auth.uid()) OR p.created_by = (SELECT auth.uid()))
                   AND NOT EXISTS (SELECT 1 FROM public.staff s
                                    WHERE s.user_id = p.pi_user_id AND s."ID" <> pr.pi_staff_id))
               OR (p.id IS NOT NULL AND EXISTS (
                   SELECT 1 FROM public.proposal_copis c
                    WHERE c.proposal_id = p.id AND c.staff_id = public.caller_staff_id()))
               OR EXISTS (
                   SELECT 1 FROM public.project_team_members tm
                    WHERE tm.project_id = pr."ProjectID"
                      AND tm.active
                      AND tm.staff_id = public.caller_staff_id())
           )
    );
$function$;

CREATE OR REPLACE FUNCTION public.project_caller_is_pi(p_project_id text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.projects pr
      LEFT JOIN public.proposals p ON p.id = pr.proposal_id
     WHERE pr."ProjectID" = p_project_id
       AND ((pr.pi_staff_id IS NOT NULL AND pr.pi_staff_id = public.caller_staff_id())
            OR ((p.pi_user_id = (SELECT auth.uid()) OR p.created_by = (SELECT auth.uid()))
                AND NOT EXISTS (SELECT 1 FROM public.staff s
                                    WHERE s.user_id = p.pi_user_id AND s."ID" <> pr.pi_staff_id))));
$function$;

ALTER POLICY projects_select_parties ON public.projects
    USING (proposal_id IS NOT NULL
           AND (public.proposal_caller_is_copi(proposal_id)
                OR (EXISTS (SELECT 1 FROM public.proposals p
                             WHERE p.id = projects.proposal_id AND p.pi_user_id = (select auth.uid()))
                    AND public.project_caller_is_pi("ProjectID"))));

CREATE OR REPLACE FUNCTION public.project_update_metadata(p_project_id text, p_patch jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    v_caller     uuid := auth.uid();
    v_is_pme     boolean := public.caller_is_pme();
    v_is_bd      boolean := public.caller_is_bd();
    v_is_master  boolean := public.caller_has_role('MasterAdmin');
    v_pr         public.projects%ROWTYPE;
    v_group      text;
    v_req_bd     boolean;
    v_new_group  text;
    v_new_req_bd boolean;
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

    -- Prevent BD from reclassifying a project into a non-commercial/non-BD track or clearing its track.
    IF v_is_bd AND NOT (v_is_pme OR v_is_master) AND v_track IS DISTINCT FROM v_pr.track THEN
        IF v_track IS NULL THEN
            RAISE EXCEPTION 'BD may only assign commercial/BD-vetted project tracks';
        END IF;
        SELECT s.scheme_group, s.requires_bd_vetting
          INTO v_new_group, v_new_req_bd
          FROM public.project_schemes s
         WHERE s.code = v_track;
        IF NOT FOUND OR NOT (coalesce(v_new_req_bd, false) OR v_new_group = 'COMMERCIAL_BD') THEN
            RAISE EXCEPTION 'BD may only assign commercial/BD-vetted project tracks';
        END IF;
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

    IF v_pi_id IS DISTINCT FROM v_pr.pi_staff_id THEN
        UPDATE public.project_team_members
           SET active = false, updated_at = now()
         WHERE project_id = p_project_id AND role_in_project = 'PI' AND active
           AND staff_id IS DISTINCT FROM v_pi_id;
    END IF;

    IF v_pi_id IS NOT NULL THEN
        INSERT INTO public.project_team_members (project_id, staff_id, role_in_project, effort_pct, active, added_by)
        VALUES (p_project_id, v_pi_id, 'PI', 25, true, v_caller)
        ON CONFLICT (project_id, staff_id, role_in_project) DO UPDATE
           SET active = true,
               updated_at = now();
    END IF;

    INSERT INTO public.project_events (project_id, actor, kind, summary)
    VALUES (p_project_id, v_caller, 'METADATA_UPDATED', 'Project metadata updated');
END;
$function$;
