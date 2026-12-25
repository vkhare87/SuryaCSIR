-- 20261215000001_production_readiness_hardening.sql
-- Production-readiness & audit-remediation migration:
--   1. Per-project sanctioned positions (`project_sanctioned_positions`) + headcount check in `project_engagement_check`
--   2. Formal contract extension/renewal table & RPC (`project_engagement_extensions`, `project_engagement_extend`)
--   3. Project Staff periodic work reports (`project_staff_work_reports` + upsert/submit/review RPCs)
--   4. Multi-worker atomic RAG queue claim RPC (`rag_claim_next_document` with FOR UPDATE SKIP LOCKED)
--   5. Dual-column sync triggers on `staff` and `projects` to prevent legacy-text vs typed-column drift
--   6. Server-side RLS-scoped `institute_dashboard_summary()` RPC for scalable dashboards
--   7. Idempotent external integration staging (`integration_inbox`, `integration_record_ingest`) for Pravesh/AHEAD+/eHRMS/CPS/AMS

-- ── 1. Per-project sanctioned manpower positions (AUD-02) ───────────────────

CREATE TABLE IF NOT EXISTS public.project_sanctioned_positions (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    project_id text NOT NULL REFERENCES public.projects("ProjectID") ON DELETE CASCADE,
    position_code text NOT NULL CHECK (length(btrim(position_code)) > 0),
    sanctioned_count integer NOT NULL CHECK (sanctioned_count > 0),
    monthly_emoluments numeric(12,2),
    valid_from date,
    valid_to date,
    sanction_ref text,
    created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT project_sanctioned_positions_dates_check CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to >= valid_from),
    CONSTRAINT project_sanctioned_positions_proj_pos_key UNIQUE (project_id, position_code)
);

CREATE INDEX IF NOT EXISTS project_sanctioned_positions_project_idx
    ON public.project_sanctioned_positions (project_id);

ALTER TABLE public.project_sanctioned_positions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS project_sanctioned_positions_select ON public.project_sanctioned_positions;
CREATE POLICY project_sanctioned_positions_select ON public.project_sanctioned_positions
    FOR SELECT TO authenticated
    USING (
        public.caller_is_verified()
        AND EXISTS (
            SELECT 1 FROM public.projects p WHERE p."ProjectID" = project_sanctioned_positions.project_id
        )
    );

CREATE OR REPLACE FUNCTION public.project_sanctioned_position_save(
    p_project_id text,
    p_position_code text,
    p_sanctioned_count integer,
    p_monthly_emoluments numeric DEFAULT NULL,
    p_valid_from date DEFAULT NULL,
    p_valid_to date DEFAULT NULL,
    p_sanction_ref text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_id uuid;
BEGIN
    IF v_caller IS NULL OR NOT public.project_staff_caller_keeps() THEN
        RAISE EXCEPTION 'Only PME, HR, or MasterAdmin may manage sanctioned project positions';
    END IF;
    IF p_sanctioned_count IS NULL OR p_sanctioned_count < 1 THEN
        RAISE EXCEPTION 'Sanctioned count must be at least 1';
    END IF;
    IF p_valid_from IS NOT NULL AND p_valid_to IS NOT NULL AND p_valid_to < p_valid_from THEN
        RAISE EXCEPTION 'valid_to cannot be before valid_from';
    END IF;

    INSERT INTO public.project_sanctioned_positions (
        project_id, position_code, sanctioned_count, monthly_emoluments,
        valid_from, valid_to, sanction_ref, created_by, updated_at
    ) VALUES (
        p_project_id, btrim(p_position_code), p_sanctioned_count, p_monthly_emoluments,
        p_valid_from, p_valid_to, NULLIF(btrim(COALESCE(p_sanction_ref, '')), ''), v_caller, now()
    )
    ON CONFLICT (project_id, position_code) DO UPDATE
       SET sanctioned_count = EXCLUDED.sanctioned_count,
           monthly_emoluments = EXCLUDED.monthly_emoluments,
           valid_from = EXCLUDED.valid_from,
           valid_to = EXCLUDED.valid_to,
           sanction_ref = EXCLUDED.sanction_ref,
           updated_at = now()
    RETURNING id INTO v_id;

    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.project_sanctioned_position_save(text, text, integer, numeric, date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_sanctioned_position_save(text, text, integer, numeric, date, date, text) TO authenticated, service_role;

-- Upgrade project_engagement_check to also verify sanctioned headcount when configured for the project
CREATE OR REPLACE FUNCTION public.project_engagement_check(
    p_person_id uuid, p_project_id text, p_position_code text, p_from date, p_to date, p_selection_id uuid DEFAULT NULL)
RETURNS TABLE (rule text, ok boolean, detail text)
LANGUAGE plpgsql STABLE SET search_path = public AS $$
#variable_conflict use_column
DECLARE
    v_person          public.project_staff_persons%ROWTYPE;
    v_sel             public.project_selections%ROWTYPE;
    v_pr              public.projects%ROWTYPE;
    v_max_age         integer;
    v_relax           integer;
    v_age             integer;
    v_cap             integer := public.csir_rule('project_staff.tenure_cap_years')::int;
    v_days            integer;
    v_months          integer;
    v_quorum          jsonb := public.csir_rule('project_staff.selection_quorum');
    v_wl_months       integer := public.csir_rule('project_staff.waitlist_validity_months')::int;
    v_wl_from         date;
    v_wl_cap          date;
    v_has_sanctions   boolean;
    v_sanc_count      integer;
    v_overlap_count   integer;
BEGIN
    SELECT * INTO v_person FROM public.project_staff_persons WHERE id = p_person_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Person not found'; END IF;
    SELECT * INTO v_pr FROM public.projects WHERE "ProjectID" = p_project_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Project not found'; END IF;
    IF p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN RAISE EXCEPTION 'Give the engagement dates'; END IF;
    IF p_selection_id IS NOT NULL THEN SELECT * INTO v_sel FROM public.project_selections WHERE id = p_selection_id; END IF;
    v_months := CASE WHEN v_pr.start_date IS NOT NULL AND v_pr.end_date IS NOT NULL
                     THEN (extract(year FROM age(v_pr.end_date, v_pr.start_date)) * 12 + extract(month FROM age(v_pr.end_date, v_pr.start_date)))::int END;

    v_max_age := (public.csir_rules_value_or_null('project_staff.positions', public.ist_today()) -> p_position_code ->> 'max_age')::int;
    v_relax := greatest(coalesce((public.csir_rule('project_staff.age_relaxation_years') ->> v_person.category)::int, 0),
                        CASE WHEN lower(coalesce(v_person.gender, '')) IN ('f', 'female', 'woman')
                             THEN coalesce((public.csir_rule('project_staff.age_relaxation_years') ->> 'Women')::int, 0) ELSE 0 END);
    rule := 'age';
    IF v_person.born_on IS NULL THEN
        ok := false; detail := 'Date of birth missing';
    ELSIF v_max_age IS NULL THEN
        ok := NULL; detail := 'Position catalogue not loaded — enter project_staff.positions from the OM; age not checked';
    ELSE
        v_age := extract(year FROM age(coalesce(v_sel.advert_on, p_from), v_person.born_on))::int;
        ok := v_age <= v_max_age + v_relax;
        detail := 'Age ' || v_age || ', limit ' || v_max_age || CASE WHEN v_relax > 0 THEN ' + ' || v_relax || ' relaxation' ELSE '' END;
    END IF;
    RETURN NEXT;

    v_days := public.project_staff_tenure_days(
        p_person_id,
        greatest(p_to, coalesce((SELECT max(e.to_on) FROM public.project_engagements e WHERE e.person_id = p_person_id), p_to)),
        p_from,
        p_to
    );
    rule := 'tenure'; ok := v_days <= floor(v_cap * 365.25);
    detail := round(v_days / 365.25, 1) || ' years on projects with this engagement (PhD period excluded); cap ' || v_cap || ' years';
    RETURN NEXT;

    rule := 'selection';
    IF p_selection_id IS NULL THEN
        ok := false; detail := 'Record how the person was selected';
    ELSIF v_sel.project_id <> p_project_id THEN
        ok := false; detail := 'A move to another project needs a fresh selection for that project';
    ELSE
        ok := true; detail := initcap(lower(v_sel.mode));
    END IF;
    RETURN NEXT;

    IF v_sel.mode IN ('SELECTION', 'WAITLIST') THEN
        rule := 'quorum';
        ok := (SELECT count(*) FROM jsonb_array_elements(v_sel.committee) c WHERE c ->> 'role' = 'CHAIR') >= (v_quorum ->> 'chair')::int
          AND (SELECT count(*) FROM jsonb_array_elements(v_sel.committee) c WHERE c ->> 'role' = 'MEMBER') >= (v_quorum ->> 'members')::int;
        detail := 'Committee: chair + ' || (v_quorum ->> 'members') || ' members needed';
        RETURN NEXT;
    END IF;
    IF v_sel.mode = 'SELECTION' THEN
        rule := 'ncs_posting'; ok := coalesce(btrim(v_sel.advert_ncs_ref), '') <> '';
        detail := CASE WHEN ok THEN 'Posted on the NCS portal: ' || v_sel.advert_ncs_ref ELSE 'Record the NCS portal posting' END;
        RETURN NEXT;
    ELSIF v_sel.mode = 'WAITLIST' THEN
        rule := 'waitlist';
        v_wl_from := coalesce(v_sel.waitlist_valid_from, v_sel.advert_on, (v_sel.created_at AT TIME ZONE 'Asia/Kolkata')::date);
        v_wl_cap := (v_wl_from + make_interval(months => v_wl_months))::date;
        ok := v_sel.waitlist_valid_until IS NOT NULL
          AND v_sel.waitlist_valid_until >= p_from
          AND v_sel.waitlist_valid_until <= v_wl_cap
          AND coalesce(v_months, 0) >= public.csir_rule('project_staff.waitlist_min_project_months')::int;
        detail := 'Waitlist valid until ' || coalesce(v_sel.waitlist_valid_until::text, '—') || ' (max ' || v_wl_cap || '); project of '
            || coalesce(v_months::text, '?') || ' months (needs ' || public.csir_rule('project_staff.waitlist_min_project_months')::text || '+)';
        RETURN NEXT;
    ELSIF v_sel.mode = 'DIRECT' THEN
        rule := 'direct';
        ok := v_months IS NOT NULL AND v_months < public.csir_rule('project_staff.direct_engagement_max_project_months')::int
          AND coalesce(btrim(v_sel.exigency_note), '') <> '';
        detail := 'Direct engagement needs a project under '
            || public.csir_rule('project_staff.direct_engagement_max_project_months')::text || ' months ('
            || coalesce(v_months::text, 'dates missing') || ') and the reason recorded';
        RETURN NEXT;
    END IF;

    rule := 'antecedents';
    ok := NOT v_person.abroad_last_5y OR v_person.antecedents_verified_on IS NOT NULL;
    detail := CASE WHEN NOT v_person.abroad_last_5y THEN 'Not abroad in the last 5 years'
                   WHEN ok THEN 'Antecedents verified ' || v_person.antecedents_verified_on
                   ELSE 'Abroad in the last 5 years: verify antecedents first' END;
    RETURN NEXT;

    -- Enforced whenever sanctioned manpower rows are configured for this project
    SELECT EXISTS (
        SELECT 1 FROM public.project_sanctioned_positions sp WHERE sp.project_id = p_project_id
    ) INTO v_has_sanctions;

    IF v_has_sanctions THEN
        SELECT sp.sanctioned_count
          INTO v_sanc_count
          FROM public.project_sanctioned_positions sp
         WHERE sp.project_id = p_project_id
           AND sp.position_code = p_position_code;

        rule := 'sanctioned_headcount';
        IF v_sanc_count IS NULL THEN
            ok := false;
            detail := 'Position ' || p_position_code || ' is not in this project''s sanctioned positions';
        ELSE
            SELECT count(*)::int
              INTO v_overlap_count
              FROM public.project_engagements e
             WHERE e.project_id = p_project_id
               AND e.position_code = p_position_code
               AND e.person_id <> p_person_id
               AND e.from_on <= p_to
               AND e.to_on >= p_from;

            ok := v_overlap_count < v_sanc_count;
            detail := v_overlap_count || ' of ' || v_sanc_count || ' sanctioned ' || p_position_code || ' slot(s) occupied during this period';
        END IF;
        RETURN NEXT;
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.project_engagement_check(uuid, text, text, date, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_engagement_check(uuid, text, text, date, date, uuid) TO authenticated, service_role;

-- ── 2. Formal Project Staff Contract Extensions & Renewals (AUD-03) ─────────

CREATE TABLE IF NOT EXISTS public.project_engagement_extensions (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    engagement_id uuid NOT NULL REFERENCES public.project_engagements(id) ON DELETE CASCADE,
    previous_to_on date NOT NULL,
    new_to_on date NOT NULL,
    order_ref text NOT NULL CHECK (length(btrim(order_ref)) > 0),
    notes text NOT NULL DEFAULT '',
    approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    approved_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT project_engagement_extensions_dates_check CHECK (new_to_on > previous_to_on)
);

CREATE INDEX IF NOT EXISTS project_engagement_extensions_eng_idx
    ON public.project_engagement_extensions (engagement_id, approved_at DESC);

ALTER TABLE public.project_engagement_extensions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS project_engagement_extensions_select ON public.project_engagement_extensions;
CREATE POLICY project_engagement_extensions_select ON public.project_engagement_extensions
    FOR SELECT TO authenticated
    USING (
        public.project_staff_caller_keeps()
        OR EXISTS (
            SELECT 1
              FROM public.project_engagements e
              JOIN public.project_staff_persons p ON p.id = e.person_id
             WHERE e.id = project_engagement_extensions.engagement_id
               AND p.user_id = (SELECT auth.uid())
        )
    );

CREATE OR REPLACE FUNCTION public.project_engagement_extend(
    p_engagement_id uuid,
    p_new_to_on date,
    p_order_ref text,
    p_notes text DEFAULT ''
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_eng public.project_engagements%ROWTYPE;
    v_pr_end date;
    v_cap integer := public.csir_rule('project_staff.tenure_cap_years')::int;
    v_days integer;
    v_ext_id uuid;
    v_staff_uid uuid;
BEGIN
    IF v_caller IS NULL OR NOT public.project_staff_caller_keeps() THEN
        RAISE EXCEPTION 'Only PME, HR, or MasterAdmin may extend a project staff engagement';
    END IF;
    IF p_new_to_on IS NULL OR length(btrim(COALESCE(p_order_ref, ''))) = 0 THEN
        RAISE EXCEPTION 'New end date and sanction/office order reference are required';
    END IF;

    SELECT * INTO v_eng FROM public.project_engagements WHERE id = p_engagement_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Engagement not found';
    END IF;
    IF p_new_to_on <= v_eng.to_on THEN
        RAISE EXCEPTION 'Extended end date (%) must be after current end date (%)', p_new_to_on, v_eng.to_on;
    END IF;

    SELECT p.end_date INTO v_pr_end FROM public.projects p WHERE p."ProjectID" = v_eng.project_id;
    IF v_pr_end IS NOT NULL AND p_new_to_on > v_pr_end THEN
        RAISE EXCEPTION 'Extended end date (%) cannot exceed project end date (%)', p_new_to_on, v_pr_end;
    END IF;

    v_days := public.project_staff_tenure_days(
        v_eng.person_id,
        greatest(p_new_to_on, COALESCE((SELECT max(e.to_on) FROM public.project_engagements e WHERE e.person_id = v_eng.person_id), p_new_to_on)),
        v_eng.from_on,
        p_new_to_on
    );
    IF v_days > floor(v_cap * 365.25) THEN
        RAISE EXCEPTION 'Extension exceeds CSIR tenure cap of % years (would reach % years)',
            v_cap, round(v_days / 365.25, 1);
    END IF;

    INSERT INTO public.project_engagement_extensions (
        engagement_id, previous_to_on, new_to_on, order_ref, notes, approved_by
    ) VALUES (
        v_eng.id, v_eng.to_on, p_new_to_on, btrim(p_order_ref), COALESCE(btrim(p_notes), ''), v_caller
    ) RETURNING id INTO v_ext_id;

    UPDATE public.project_engagements
       SET to_on = p_new_to_on
     WHERE id = v_eng.id;

    SELECT p.user_id INTO v_staff_uid FROM public.project_staff_persons p WHERE p.id = v_eng.person_id;
    IF v_staff_uid IS NOT NULL THEN
        INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
        VALUES (
            v_staff_uid, 'engagement-extended', 'info',
            'Contract extended to ' || to_char(p_new_to_on, 'DD Mon YYYY'),
            'Engagement ' || v_eng.position_code || ' extended via order ' || btrim(p_order_ref),
            '/project-staff', 'rule', 'engagement-ext:' || v_ext_id::text
        )
        ON CONFLICT DO NOTHING;
    END IF;

    RETURN v_ext_id;
END;
$$;

REVOKE ALL ON FUNCTION public.project_engagement_extend(uuid, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_engagement_extend(uuid, date, text, text) TO authenticated, service_role;

-- ── 3. Project Staff Periodic Work Reports (AUD-03) ─────────────────────────

CREATE TABLE IF NOT EXISTS public.project_staff_work_reports (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    engagement_id uuid NOT NULL REFERENCES public.project_engagements(id) ON DELETE CASCADE,
    project_id text NOT NULL REFERENCES public.projects("ProjectID") ON DELETE CASCADE,
    person_id uuid NOT NULL REFERENCES public.project_staff_persons(id) ON DELETE CASCADE,
    submitted_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    period_label text NOT NULL CHECK (length(btrim(period_label)) > 0),
    period_from date NOT NULL,
    period_to date NOT NULL,
    summary text NOT NULL DEFAULT '',
    deliverables text NOT NULL DEFAULT '',
    blockers text NOT NULL DEFAULT '',
    status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SUBMITTED', 'REVIEWED', 'REVISION_REQUESTED')),
    pi_remarks text,
    reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    reviewed_at timestamptz,
    submitted_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT project_staff_work_reports_dates_check CHECK (period_to >= period_from)
);

CREATE INDEX IF NOT EXISTS project_staff_work_reports_engagement_idx
    ON public.project_staff_work_reports (engagement_id, period_from DESC);
CREATE INDEX IF NOT EXISTS project_staff_work_reports_project_idx
    ON public.project_staff_work_reports (project_id, status);

ALTER TABLE public.project_staff_work_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS project_staff_work_reports_select ON public.project_staff_work_reports;
CREATE POLICY project_staff_work_reports_select ON public.project_staff_work_reports
    FOR SELECT TO authenticated
    USING (
        submitted_by = (SELECT auth.uid())
        OR public.project_staff_caller_keeps()
        OR public.has_any_role(ARRAY['Director', 'HOD', 'DivisionHead'])
        OR public.project_caller_is_pi(project_id)
    );

CREATE OR REPLACE FUNCTION public.project_staff_work_report_upsert(
    p_engagement_id uuid,
    p_period_label text,
    p_period_from date,
    p_period_to date,
    p_summary text,
    p_deliverables text DEFAULT '',
    p_blockers text DEFAULT '',
    p_report_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_eng public.project_engagements%ROWTYPE;
    v_person_uid uuid;
    v_id uuid;
BEGIN
    IF v_caller IS NULL OR NOT public.caller_is_verified() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;
    IF p_period_from IS NULL OR p_period_to IS NULL OR p_period_to < p_period_from THEN
        RAISE EXCEPTION 'Invalid reporting period dates';
    END IF;

    SELECT * INTO v_eng FROM public.project_engagements WHERE id = p_engagement_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Engagement not found';
    END IF;
    SELECT p.user_id INTO v_person_uid FROM public.project_staff_persons p WHERE p.id = v_eng.person_id;
    IF v_person_uid IS DISTINCT FROM v_caller THEN
        RAISE EXCEPTION 'You may only author work reports for your own active engagement';
    END IF;

    IF p_report_id IS NULL THEN
        INSERT INTO public.project_staff_work_reports (
            engagement_id, project_id, person_id, submitted_by,
            period_label, period_from, period_to, summary, deliverables, blockers, status
        ) VALUES (
            v_eng.id, v_eng.project_id, v_eng.person_id, v_caller,
            btrim(p_period_label), p_period_from, p_period_to,
            COALESCE(btrim(p_summary), ''), COALESCE(btrim(p_deliverables), ''), COALESCE(btrim(p_blockers), ''), 'DRAFT'
        ) RETURNING id INTO v_id;
    ELSE
        UPDATE public.project_staff_work_reports
           SET period_label = btrim(p_period_label),
               period_from = p_period_from,
               period_to = p_period_to,
               summary = COALESCE(btrim(p_summary), ''),
               deliverables = COALESCE(btrim(p_deliverables), ''),
               blockers = COALESCE(btrim(p_blockers), ''),
               updated_at = now()
         WHERE id = p_report_id
           AND submitted_by = v_caller
           AND status IN ('DRAFT', 'REVISION_REQUESTED')
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN
            RAISE EXCEPTION 'Work report not found or not editable';
        END IF;
    END IF;

    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.project_staff_work_report_upsert(uuid, text, date, date, text, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_staff_work_report_upsert(uuid, text, date, date, text, text, text, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.project_staff_work_report_submit(p_report_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_rep public.project_staff_work_reports%ROWTYPE;
BEGIN
    IF v_caller IS NULL OR NOT public.caller_is_verified() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;
    SELECT * INTO v_rep FROM public.project_staff_work_reports WHERE id = p_report_id FOR UPDATE;
    IF NOT FOUND OR v_rep.submitted_by <> v_caller THEN
        RAISE EXCEPTION 'Work report not found';
    END IF;
    IF v_rep.status NOT IN ('DRAFT', 'REVISION_REQUESTED') THEN
        RAISE EXCEPTION 'Work report is already submitted or reviewed';
    END IF;
    IF length(btrim(v_rep.summary)) < 10 THEN
        RAISE EXCEPTION 'Work summary must be at least 10 characters before submission';
    END IF;

    UPDATE public.project_staff_work_reports
       SET status = 'SUBMITTED',
           submitted_at = now(),
           updated_at = now()
     WHERE id = p_report_id;
END;
$$;

REVOKE ALL ON FUNCTION public.project_staff_work_report_submit(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_staff_work_report_submit(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.project_staff_work_report_review(
    p_report_id uuid,
    p_decision text,
    p_remarks text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_rep public.project_staff_work_reports%ROWTYPE;
BEGIN
    IF v_caller IS NULL OR NOT public.caller_is_verified() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;
    IF p_decision NOT IN ('REVIEWED', 'REVISION_REQUESTED') THEN
        RAISE EXCEPTION 'Decision must be REVIEWED or REVISION_REQUESTED';
    END IF;

    SELECT * INTO v_rep FROM public.project_staff_work_reports WHERE id = p_report_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Work report not found';
    END IF;
    IF v_rep.status <> 'SUBMITTED' THEN
        RAISE EXCEPTION 'Only SUBMITTED work reports can be reviewed';
    END IF;
    IF NOT (
        public.project_caller_is_pi(v_rep.project_id)
        OR public.project_staff_caller_keeps()
        OR public.has_any_role(ARRAY['Director', 'HOD', 'DivisionHead'])
    ) THEN
        RAISE EXCEPTION 'Only the PI, Division Head/HOD, PME, HR, or Director may review work reports';
    END IF;

    UPDATE public.project_staff_work_reports
       SET status = p_decision,
           pi_remarks = NULLIF(btrim(COALESCE(p_remarks, '')), ''),
           reviewed_by = v_caller,
           reviewed_at = now(),
           updated_at = now()
     WHERE id = p_report_id;

    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    VALUES (
        v_rep.submitted_by, 'work-report-reviewed',
        CASE WHEN p_decision = 'REVIEWED' THEN 'info' ELSE 'warning' END,
        'Work report ' || lower(replace(p_decision, '_', ' ')) || ': ' || v_rep.period_label,
        COALESCE(NULLIF(btrim(COALESCE(p_remarks, '')), ''), 'Reviewed by supervisor.'),
        '/project-staff', 'rule', 'work-report:' || p_report_id::text || ':' || p_decision
    )
    ON CONFLICT DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public.project_staff_work_report_review(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_staff_work_report_review(uuid, text, text) TO authenticated, service_role;

-- ── 4. Multi-worker atomic RAG queue claim (AUD-14) ─────────────────────────

CREATE OR REPLACE FUNCTION public.rag_claim_next_document(p_max_attempts integer DEFAULT 3)
RETURNS TABLE (
    id uuid,
    storage_bucket text,
    storage_path text,
    mime_type text,
    title text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_role text := COALESCE(auth.role(), current_user);
    v_doc_id uuid;
BEGIN
    IF v_role NOT IN ('service_role', 'postgres', 'supabase_admin') THEN
        RAISE EXCEPTION 'Only service_role may claim documents for indexing';
    END IF;

    SELECT d.id
      INTO v_doc_id
      FROM public.documents d
     WHERE d.ingest_status = 'pending'
        OR (d.ingest_status = 'failed' AND COALESCE(d.ingest_attempts, 0) < p_max_attempts)
     ORDER BY CASE WHEN d.ingest_status = 'pending' THEN 0 ELSE 1 END, d.created_at ASC
     FOR UPDATE SKIP LOCKED
     LIMIT 1;

    IF v_doc_id IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    UPDATE public.documents d
       SET ingest_status = 'processing',
           processing_started_at = now()
     WHERE d.id = v_doc_id
    RETURNING d.id, d.storage_bucket, d.storage_path, d.mime_type, d.title;
END;
$$;

REVOKE ALL ON FUNCTION public.rag_claim_next_document(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rag_claim_next_document(integer) TO service_role;

-- ── 5. Dual-column sync triggers on staff and projects (AUD-08) ─────────────

CREATE OR REPLACE FUNCTION public.sync_staff_typed_dates()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF NEW."DOJ" IS DISTINCT FROM OLD."DOJ" OR (NEW.doj_date IS NULL AND NEW."DOJ" IS NOT NULL) THEN
        NEW.doj_date := COALESCE(public.try_parse_date(NEW."DOJ"), NEW.doj_date);
    END IF;
    IF NEW."DOB" IS DISTINCT FROM OLD."DOB" OR (NEW.dob_date IS NULL AND NEW."DOB" IS NOT NULL) THEN
        NEW.dob_date := COALESCE(public.try_parse_date(NEW."DOB"), NEW.dob_date);
    END IF;
    IF NEW."DoAPP" IS DISTINCT FROM OLD."DoAPP" OR (NEW.doapp_date IS NULL AND NEW."DoAPP" IS NOT NULL) THEN
        NEW.doapp_date := COALESCE(public.try_parse_date(NEW."DoAPP"), NEW.doapp_date);
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_staff_typed_dates ON public.staff;
CREATE TRIGGER trg_sync_staff_typed_dates
    BEFORE INSERT OR UPDATE ON public.staff
    FOR EACH ROW EXECUTE FUNCTION public.sync_staff_typed_dates();

CREATE OR REPLACE FUNCTION public.sync_projects_typed_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_clean_cost text;
BEGIN
    IF NEW."StartDate" IS DISTINCT FROM OLD."StartDate" OR (NEW.start_date IS NULL AND NEW."StartDate" IS NOT NULL) THEN
        NEW.start_date := COALESCE(public.try_parse_date(NEW."StartDate"), NEW.start_date);
    END IF;
    IF NEW."CompletioDate" IS DISTINCT FROM OLD."CompletioDate" OR (NEW.end_date IS NULL AND NEW."CompletioDate" IS NOT NULL) THEN
        NEW.end_date := COALESCE(public.try_parse_date(NEW."CompletioDate"), NEW.end_date);
    END IF;
    IF (NEW."SanctionedCost" IS DISTINCT FROM OLD."SanctionedCost" OR NEW.sanctioned_cost IS NULL)
       AND NEW."SanctionedCost" IS NOT NULL THEN
        v_clean_cost := regexp_replace(NEW."SanctionedCost", '[^0-9.]', '', 'g');
        IF v_clean_cost ~ '^[0-9]+(\.[0-9]+)?$' THEN
            NEW.sanctioned_cost := v_clean_cost::numeric;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_projects_typed_fields ON public.projects;
CREATE TRIGGER trg_sync_projects_typed_fields
    BEFORE INSERT OR UPDATE ON public.projects
    FOR EACH ROW EXECUTE FUNCTION public.sync_projects_typed_fields();

-- ── 6. Server-side RLS-scoped dashboard summary RPC (AUD-04) ────────────────

CREATE OR REPLACE FUNCTION public.institute_dashboard_summary()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    SELECT jsonb_build_object(
        'staff_total', (SELECT count(*)::int FROM public.staff),
        'divisions_total', (SELECT count(*)::int FROM public.divisions),
        'projects_total', (SELECT count(*)::int FROM public.projects),
        'projects_active', (
            SELECT count(*)::int FROM public.projects p
             WHERE COALESCE(p.stage, '') IN ('SANCTIONED', 'ACTIVE', 'ON_HOLD', 'CLOSING')
                OR (p.stage IS NULL AND lower(COALESCE(p."ProjectStatus", '')) IN ('ongoing', 'active', 'running'))
        ),
        'sanctioned_cost_total', (SELECT COALESCE(sum(p.sanctioned_cost), 0) FROM public.projects p),
        'phd_total', (SELECT count(*)::int FROM public.phd_students),
        'equipment_total', (SELECT count(*)::int FROM public.equipment),
        'tickets_open', (SELECT count(*)::int FROM public.tickets t WHERE t.status NOT IN ('RESOLVED', 'CLOSED')),
        'engagements_expiring_90d', (
            SELECT count(*)::int FROM public.project_engagements e
             WHERE e.to_on BETWEEN public.ist_today() AND public.ist_today() + 90
        ),
        'work_reports_pending', (
            SELECT count(*)::int FROM public.project_staff_work_reports r
             WHERE r.status = 'SUBMITTED'
        )
    );
$$;

REVOKE ALL ON FUNCTION public.institute_dashboard_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.institute_dashboard_summary() TO authenticated, service_role;

-- ── 7. Idempotent external integration staging (Pravesh/AHEAD+/eHRMS/CPS/AMS) ─

CREATE TABLE IF NOT EXISTS public.integration_inbox (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    source_system text NOT NULL CHECK (source_system IN ('PRAVESH', 'AHEAD_PLUS', 'EHRMS', 'CPS', 'AMS', 'IRINS', 'PFMS')),
    entity_type text NOT NULL CHECK (length(btrim(entity_type)) > 0),
    external_id text NOT NULL CHECK (length(btrim(external_id)) > 0),
    payload jsonb NOT NULL,
    payload_hash text NOT NULL,
    status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPLIED', 'FAILED', 'IGNORED')),
    error_message text,
    received_at timestamptz NOT NULL DEFAULT now(),
    processed_at timestamptz,
    CONSTRAINT integration_inbox_source_ext_key UNIQUE (source_system, entity_type, external_id)
);

CREATE INDEX IF NOT EXISTS integration_inbox_status_idx
    ON public.integration_inbox (source_system, status, received_at DESC);

ALTER TABLE public.integration_inbox ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS integration_inbox_admin_select ON public.integration_inbox;
CREATE POLICY integration_inbox_admin_select ON public.integration_inbox
    FOR SELECT TO authenticated
    USING (public.has_any_role(ARRAY['SystemAdmin', 'MasterAdmin', 'HRAdmin', 'PME']));

CREATE OR REPLACE FUNCTION public.integration_record_ingest(
    p_source_system text,
    p_entity_type text,
    p_external_id text,
    p_payload jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_role text := COALESCE(auth.role(), '');
    v_hash text;
    v_id uuid;
BEGIN
    IF v_role NOT IN ('service_role', 'postgres', 'supabase_admin')
       AND NOT (public.caller_has_role('SystemAdmin') OR public.caller_has_role('MasterAdmin')) THEN
        RAISE EXCEPTION 'Not authorized to ingest external integration records';
    END IF;

    v_hash := encode(sha256(COALESCE(p_payload::text, '{}')::bytea), 'hex');

    INSERT INTO public.integration_inbox (
        source_system, entity_type, external_id, payload, payload_hash, status, received_at
    ) VALUES (
        upper(btrim(p_source_system)), btrim(p_entity_type), btrim(p_external_id),
        COALESCE(p_payload, '{}'::jsonb), v_hash, 'PENDING', now()
    )
    ON CONFLICT (source_system, entity_type, external_id) DO UPDATE
       SET payload = EXCLUDED.payload,
           payload_hash = EXCLUDED.payload_hash,
           status = CASE WHEN public.integration_inbox.payload_hash = EXCLUDED.payload_hash
                         THEN public.integration_inbox.status
                         ELSE 'PENDING' END,
           received_at = now()
    RETURNING id INTO v_id;

    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.integration_record_ingest(text, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.integration_record_ingest(text, text, text, jsonb) TO authenticated, service_role;
