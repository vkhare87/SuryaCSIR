-- Phase 6 Parts A and B.
-- A (HH5, HH6): technologies and outside threads get create / update RPCs; writes and contact notes are
--   limited to the record's division (its HoD and staff), Director, PME, admins. Was: any Scientist wrote,
--   everyone read every contact note.
-- B (HH4): the division report counts the period's project reports, technology events and outside contacts,
--   asks each division staff member for an input, and the HoD can nudge the ones not in.

-- Internal helper: may the caller work on this division's records? EXECUTE revoked from clients.
CREATE OR REPLACE FUNCTION public.caller_is_in_division(p_div text)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    SELECT COALESCE(p_div = ANY(public.caller_division_codes()), false)
        OR EXISTS (SELECT 1 FROM public.staff s WHERE s.user_id = auth.uid() AND s."Division" = p_div)
        OR COALESCE(public.has_any_role(ARRAY['Director', 'PME', 'MasterAdmin', 'SystemAdmin']), false);
$$;
REVOKE ALL ON FUNCTION public.caller_is_in_division(text) FROM PUBLIC, anon, authenticated;

-- RLS has only read policies on these tables, so direct writes were already refused; the RPCs are the
-- only write path. Remove the default write grants too, so that stays true if a policy is added later.
REVOKE INSERT, UPDATE, DELETE ON public.technologies, public.technology_events, public.outside_threads, public.outside_contacts
    FROM authenticated, anon;

-- Policies cannot call a revoked helper as the client, so the read policy spells the same rule out.
DROP POLICY IF EXISTS outside_contacts_read ON public.outside_contacts;
CREATE POLICY outside_contacts_read ON public.outside_contacts FOR SELECT TO authenticated USING (
    EXISTS (
        SELECT 1 FROM public.outside_threads t
         WHERE t.id = outside_contacts.thread_id
           AND (t.division_code = ANY(public.caller_division_codes())
                OR EXISTS (SELECT 1 FROM public.staff s WHERE s.user_id = (SELECT auth.uid()) AND s."Division" = t.division_code)
                OR public.has_any_role(ARRAY['Director', 'PME', 'MasterAdmin', 'SystemAdmin']))));

CREATE OR REPLACE FUNCTION public.technology_create(
    p_title text,
    p_division text,
    p_lead_staff_id text DEFAULT NULL,
    p_thrust text DEFAULT '',
    p_trl integer DEFAULT 1
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_id uuid;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    IF NOT COALESCE(public.caller_is_in_division(p_division), false) THEN
        RAISE EXCEPTION 'Only the division''s staff or head can add its technologies';
    END IF;
    IF length(btrim(COALESCE(p_title, ''))) = 0 THEN
        RAISE EXCEPTION 'Give the technology a title';
    END IF;
    IF COALESCE(p_trl, 1) NOT BETWEEN 1 AND 9 THEN
        RAISE EXCEPTION 'TRL must be 1 to 9';
    END IF;
    INSERT INTO public.technologies (title, division_code, lead_staff_id, thrust_area, trl)
    VALUES (btrim(p_title), p_division, NULLIF(btrim(p_lead_staff_id), ''), COALESCE(btrim(p_thrust), ''), COALESCE(p_trl, 1))
    RETURNING id INTO v_id;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.technology_log_step(
    p_technology_id uuid,
    p_kind text,
    p_note text,
    p_new_trl integer DEFAULT NULL,
    p_evidence_document_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_div text;
    v_id uuid;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    SELECT division_code INTO v_div FROM public.technologies WHERE id = p_technology_id;
    IF v_div IS NULL THEN
        RAISE EXCEPTION 'Technology not found';
    END IF;
    IF NOT COALESCE(public.caller_is_in_division(v_div), false) THEN
        RAISE EXCEPTION 'Only the division''s staff or head can update this technology';
    END IF;
    IF p_kind = 'TRL_STEP' AND p_evidence_document_id IS NULL THEN
        RAISE EXCEPTION 'A TRL step requires an evidence document';
    END IF;
    IF p_new_trl IS NOT NULL AND p_new_trl NOT BETWEEN 1 AND 9 THEN
        RAISE EXCEPTION 'TRL must be 1 to 9';
    END IF;

    INSERT INTO public.technology_events (technology_id, kind, note, evidence_document_id, actor)
    VALUES (p_technology_id, p_kind, COALESCE(btrim(p_note), ''), p_evidence_document_id, v_caller)
    RETURNING id INTO v_id;

    IF p_new_trl IS NOT NULL THEN
        UPDATE public.technologies SET trl = p_new_trl::smallint, trl_on = public.ist_today() WHERE id = p_technology_id;
    END IF;
    IF p_kind = 'TRANSFER' THEN
        UPDATE public.technologies SET status = 'TRANSFERRED' WHERE id = p_technology_id;
    END IF;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.outside_thread_create(
    p_partner text,
    p_type text,
    p_division text,
    p_purpose text DEFAULT '',
    p_next_step text DEFAULT '',
    p_next_step_by text DEFAULT 'US',
    p_due date DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_id uuid;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    IF NOT COALESCE(public.caller_is_in_division(p_division), false) THEN
        RAISE EXCEPTION 'Only the division''s staff or head can open its outside threads';
    END IF;
    IF length(btrim(COALESCE(p_partner, ''))) = 0 THEN
        RAISE EXCEPTION 'Name the partner';
    END IF;
    INSERT INTO public.outside_threads (partner_name, partner_type, division_code, owner_staff_id, purpose,
                                        next_step, next_step_by, next_step_due)
    VALUES (btrim(p_partner), COALESCE(NULLIF(btrim(p_type), ''), 'Industry'), p_division, public.caller_staff_id(),
            COALESCE(btrim(p_purpose), ''), COALESCE(btrim(p_next_step), ''), COALESCE(p_next_step_by, 'US'), p_due)
    RETURNING id INTO v_id;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.outside_thread_update(
    p_id uuid,
    p_stage text,
    p_next_step text DEFAULT '',
    p_next_step_by text DEFAULT 'US',
    p_due date DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_div text;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    SELECT division_code INTO v_div FROM public.outside_threads WHERE id = p_id;
    IF v_div IS NULL THEN
        RAISE EXCEPTION 'Thread not found';
    END IF;
    IF NOT COALESCE(public.caller_is_in_division(v_div), false) THEN
        RAISE EXCEPTION 'Only the division''s staff or head can update this thread';
    END IF;
    UPDATE public.outside_threads
       SET stage = p_stage,
           status = CASE WHEN p_stage = 'CLOSED' THEN 'CLOSED' ELSE 'OPEN' END,
           next_step = COALESCE(btrim(p_next_step), ''),
           next_step_by = COALESCE(p_next_step_by, 'US'),
           next_step_due = p_due
     WHERE id = p_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.outside_contact_log(
    p_thread_id uuid,
    p_kind text,
    p_summary text,
    p_on_date date DEFAULT public.ist_today()
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_div text;
    v_id uuid;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    SELECT division_code INTO v_div FROM public.outside_threads WHERE id = p_thread_id;
    IF v_div IS NULL THEN
        RAISE EXCEPTION 'Thread not found';
    END IF;
    IF NOT COALESCE(public.caller_is_in_division(v_div), false) THEN
        RAISE EXCEPTION 'Only the division''s staff or head can log contacts on this thread';
    END IF;
    IF COALESCE(p_on_date, public.ist_today()) > public.ist_today() THEN
        RAISE EXCEPTION 'A contact cannot be in the future';
    END IF;

    INSERT INTO public.outside_contacts (thread_id, on_date, kind, summary, by_user_id)
    VALUES (p_thread_id, COALESCE(p_on_date, public.ist_today()), p_kind, btrim(p_summary), v_caller)
    RETURNING id INTO v_id;

    UPDATE public.outside_threads
       SET last_contact_on = GREATEST(last_contact_on, COALESCE(p_on_date, public.ist_today()))
     WHERE id = p_thread_id;
    RETURN v_id;
END;
$$;

-- ── Part B: division report ──
CREATE OR REPLACE FUNCTION public.division_report_assemble(
    p_division_code text,
    p_kind text,
    p_period_from date,
    p_period_to date,
    p_due_on date DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_proj integer;
    v_pub integer;
    v_rep integer;
    v_tech integer;
    v_contacts integer;
    v_id uuid;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    IF NOT COALESCE(p_division_code = ANY(public.caller_division_codes())
            OR public.has_any_role(ARRAY['Director', 'PME', 'MasterAdmin', 'SystemAdmin']), false) THEN
        RAISE EXCEPTION 'Not authorized to assemble report for division %', p_division_code;
    END IF;
    IF p_period_to < p_period_from THEN
        RAISE EXCEPTION 'The period ends before it starts';
    END IF;

    SELECT count(*)::integer INTO v_proj FROM public.projects p
     WHERE p."DivisionCode" = p_division_code AND p."ProjectStatus" = 'Active';
    SELECT count(*)::integer INTO v_pub FROM public.scientific_outputs so WHERE so.division_code = p_division_code;
    SELECT count(*)::integer INTO v_rep FROM public.project_reports r
     WHERE r.division_code = p_division_code AND r.status <> 'DRAFT' AND r.due_date BETWEEN p_period_from AND p_period_to;
    SELECT count(*)::integer INTO v_tech FROM public.technology_events e JOIN public.technologies t ON t.id = e.technology_id
     WHERE t.division_code = p_division_code AND (e.at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_period_from AND p_period_to;
    SELECT count(*)::integer INTO v_contacts FROM public.outside_contacts c JOIN public.outside_threads t ON t.id = c.thread_id
     WHERE t.division_code = p_division_code AND c.on_date BETWEEN p_period_from AND p_period_to;

    INSERT INTO public.division_reports (division_code, kind, period_from, period_to, due_on, body_markdown, created_by)
    VALUES (p_division_code, p_kind, p_period_from, p_period_to, p_due_on,
            '## Division ' || p_division_code || ' — ' || p_kind || ' Report (' || p_period_from || ' to ' || p_period_to || ')' || E'\n\n'
            || '- **Active projects:** ' || v_proj || ' _(Source: public.projects)_' || E'\n'
            || '- **Scientific outputs on record:** ' || v_pub || ' _(Source: public.scientific_outputs)_' || E'\n'
            || '- **Project reports submitted in the period:** ' || v_rep || ' _(Source: public.project_reports)_' || E'\n'
            || '- **Technology steps in the period:** ' || v_tech || ' _(Source: public.technology_events)_' || E'\n'
            || '- **Outside contacts in the period:** ' || v_contacts || ' _(Source: public.outside_contacts)_' || E'\n',
            v_caller)
    RETURNING id INTO v_id;

    INSERT INTO public.division_report_inputs (report_id, staff_id)
    SELECT v_id, s."ID" FROM public.staff s WHERE s."Division" = p_division_code AND s.user_id IS NOT NULL
    ON CONFLICT DO NOTHING;
    RETURN v_id;
END;
$$;

-- Staff see their own input requests (was: only the report's division head, Director, PME).
DROP POLICY IF EXISTS division_report_inputs_read ON public.division_report_inputs;
CREATE POLICY division_report_inputs_read ON public.division_report_inputs
    FOR SELECT TO authenticated
    USING (
        staff_id IN (SELECT s."ID" FROM public.staff s WHERE s.user_id = (SELECT auth.uid()))
        OR EXISTS (
            SELECT 1 FROM public.division_reports dr
             WHERE dr.id = division_report_inputs.report_id
               AND (dr.created_by = (SELECT auth.uid()) OR dr.division_code = ANY(public.caller_division_codes())
                    OR public.has_any_role(ARRAY['Director', 'PME', 'MasterAdmin']))));

-- The staff member says their input is in.
CREATE OR REPLACE FUNCTION public.division_report_input_done(p_report_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    UPDATE public.division_report_inputs
       SET received_at = now()
     WHERE report_id = p_report_id AND received_at IS NULL
       AND staff_id IN (SELECT s."ID" FROM public.staff s WHERE s.user_id = auth.uid());
    IF NOT FOUND THEN
        RAISE EXCEPTION 'No open input request for you on this report';
    END IF;
END;
$$;

-- One notice per day to each staff member whose input is not in.
CREATE OR REPLACE FUNCTION public.division_report_nudge(p_report_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_r public.division_reports%ROWTYPE;
    v_n integer;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    SELECT * INTO v_r FROM public.division_reports WHERE id = p_report_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Report not found';
    END IF;
    IF NOT COALESCE(v_r.division_code = ANY(public.caller_division_codes())
            OR public.caller_has_role('Director') OR public.caller_is_admin(), false) THEN
        RAISE EXCEPTION 'Only the division head or the Director can nudge';
    END IF;
    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT s.user_id, 'report-input', 'warning', 'Your input for the division report',
           'Please send your input for the ' || lower(v_r.kind) || ' report' ||
           COALESCE(' by ' || to_char(v_r.due_on, 'DD Mon'), '') || '.', '/', 'rule',
           'report-input:' || p_report_id || ':' || public.ist_today()
      FROM public.division_report_inputs i
      JOIN public.staff s ON s."ID" = i.staff_id
     WHERE i.report_id = p_report_id AND i.received_at IS NULL AND s.user_id IS NOT NULL
    ON CONFLICT (user_id, dedupe_key) DO NOTHING;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RETURN v_n;
END;
$$;

REVOKE ALL ON FUNCTION
    public.technology_create(text, text, text, text, integer),
    public.outside_thread_create(text, text, text, text, text, text, date),
    public.outside_thread_update(uuid, text, text, text, date),
    public.division_report_input_done(uuid),
    public.division_report_nudge(uuid)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
    public.technology_create(text, text, text, text, integer),
    public.outside_thread_create(text, text, text, text, text, text, date),
    public.outside_thread_update(uuid, text, text, text, date),
    public.division_report_input_done(uuid),
    public.division_report_nudge(uuid)
TO authenticated;
