-- 20261229000001_bd_apar_security_and_integrity.sql
-- Phase 1 — Security, Confidentiality & APAR Integrity Hardening:
--   1. Scope `bd-documents` storage SELECT policy to `bd_caller_reads()` (matching PR #55 F13).
--   2. Freeze `apar_attach_signed_pdf()` after `FINALIZED` (except HRAdmin/MasterAdmin)
--      and enforce `<report_id>/` prefix on attached paths.
--   3. Extend `apar_detect_cadre()` for Arabic numerals and Gr./Grp abbreviations.
--   4. Backfill `user_id` into open APAR rows when `staff.user_id` is linked after submission,
--      and sync newly added ROs in `apar_mapping_save()` on `SUBMITTED_TO_RO` reports.
--   5. Show human-readable employee name + division on APAR rows in `my_decisions()`.

-- ── 1. Lock down bd-documents storage SELECT ────────────────────────────────

DROP POLICY IF EXISTS "bd_docs_storage_select" ON storage.objects;
CREATE POLICY "bd_docs_storage_select" ON storage.objects
    FOR SELECT TO authenticated
    USING (bucket_id = 'bd-documents'::text AND public.bd_caller_reads());

-- ── 2. Freeze apar_attach_signed_pdf() after FINALIZED ──────────────────────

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
    v_path text := NULLIF(btrim(coalesce(p_file_path, '')), '');
    v_is_hr boolean;
BEGIN
    IF v_caller IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
    SELECT * INTO v_rep FROM public.apar_reports WHERE id = p_report_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'APAR report not found'; END IF;

    v_is_hr := public.has_any_role(ARRAY['HRAdmin', 'MasterAdmin']);

    IF v_rep.employee_user_id IS DISTINCT FROM v_caller
       AND NOT public.apar_caller_is_ro(p_report_id)
       AND NOT public.apar_caller_is_revo(p_report_id)
       AND NOT public.has_any_role(ARRAY['HRAdmin', 'Director', 'MasterAdmin']) THEN
        RAISE EXCEPTION 'Not authorized to attach signed PDF to this APAR';
    END IF;

    IF v_rep.status = 'FINALIZED' AND NOT v_is_hr THEN
        RAISE EXCEPTION 'Signed PDF cannot be changed after APAR is finalized';
    END IF;

    IF v_path IS NOT NULL AND left(v_path, length(p_report_id::text) + 1) <> p_report_id::text || '/' THEN
        RAISE EXCEPTION 'Signed PDF path must belong to this APAR report folder';
    END IF;

    UPDATE public.apar_reports
       SET signed_pdf_path = v_path,
           updated_at = now()
     WHERE id = p_report_id;
END;
$$;

REVOKE ALL ON FUNCTION public.apar_attach_signed_pdf(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_attach_signed_pdf(uuid, text) TO authenticated, service_role;

-- ── 3. Extend apar_detect_cadre() for Arabic numerals & abbreviations ───────

CREATE OR REPLACE FUNCTION public.apar_detect_cadre(p_group text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
    SELECT CASE
        WHEN coalesce(p_group, '') ~* '(?:group|grp\.?|gr\.?)[- ]*(?:iii|3)(\y|\(|$)'
          OR coalesce(p_group, '') ~* '^(?:iii|3)(\y|\(|$)' THEN 'GROUP_III'
        WHEN coalesce(p_group, '') ~* '(?:group|grp\.?|gr\.?)[- ]*(?:ii|2)(\y|\(|$)'
          OR coalesce(p_group, '') ~* '^(?:ii|2)(\y|\(|$)' THEN 'GROUP_II'
        WHEN coalesce(p_group, '') ~* '(?:group|grp\.?|gr\.?)[- ]*(?:i|1)(\y|\(|$)'
          OR coalesce(p_group, '') ~* '^(?:i|1)(\y|\(|$)' THEN 'GROUP_I'
        ELSE NULL
    END;
$$;

-- ── 4. Backfill user_id into open APAR rows on staff.user_id link ───────────

CREATE OR REPLACE FUNCTION public.apar_sync_staff_user_link()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NEW.user_id IS NULL OR NEW.user_id IS NOT DISTINCT FROM OLD.user_id THEN
        RETURN NEW;
    END IF;

    UPDATE public.apar_officer_mappings
       SET employee_user_id = NEW.user_id,
           updated_at = now()
     WHERE staff_id = NEW."ID"
       AND employee_user_id IS DISTINCT FROM NEW.user_id;

    UPDATE public.apar_officer_mappings
       SET reviewing_officer_user_id = NEW.user_id,
           updated_at = now()
     WHERE reviewing_officer_staff_id = NEW."ID"
       AND reviewing_officer_user_id IS DISTINCT FROM NEW.user_id;

    UPDATE public.apar_reporting_officers
       SET ro_user_id = NEW.user_id
     WHERE ro_staff_id = NEW."ID"
       AND ro_user_id IS DISTINCT FROM NEW.user_id;

    UPDATE public.apar_reports
       SET employee_user_id = NEW.user_id,
           updated_at = now()
     WHERE staff_id = NEW."ID"
       AND status <> 'FINALIZED'
       AND employee_user_id IS DISTINCT FROM NEW.user_id;

    UPDATE public.apar_ro_appraisals
       SET ro_user_id = NEW.user_id,
           updated_at = now()
     WHERE ro_staff_id = NEW."ID"
       AND status <> 'SUBMITTED'
       AND ro_user_id IS DISTINCT FROM NEW.user_id;

    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT NEW.user_id,
           'apar-ro-assigned',
           'info',
           'APAR awaiting your marking (' || coalesce(nullif(btrim(emp."Name"), ''), r.staff_id) || ')',
           'Cadre: ' || replace(r.cadre_group, '_', ' ') || ' · Your login was linked; please complete RO marking.',
           '/apar/' || r.id::text,
           'rule',
           'apar-ro:' || r.id::text || ':' || NEW."ID"
      FROM public.apar_ro_appraisals a
      JOIN public.apar_reports r ON r.id = a.report_id
      LEFT JOIN public.staff emp ON emp."ID" = r.staff_id
     WHERE a.ro_staff_id = NEW."ID"
       AND a.status <> 'SUBMITTED'
       AND r.status = 'SUBMITTED_TO_RO'
    ON CONFLICT DO NOTHING;

    UPDATE public.apar_revo_appraisals
       SET revo_user_id = NEW.user_id,
           updated_at = now()
     WHERE revo_staff_id = NEW."ID"
       AND status <> 'SUBMITTED'
       AND revo_user_id IS DISTINCT FROM NEW.user_id;

    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT NEW.user_id,
           'apar-revo-assigned',
           'info',
           'APAR awaiting your review (' || coalesce(nullif(btrim(emp."Name"), ''), r.staff_id) || ')',
           'Cadre: ' || replace(r.cadre_group, '_', ' ') || ' · Your login was linked; please complete Reviewing Officer review.',
           '/apar/' || r.id::text,
           'rule',
           'apar-revo:' || r.id::text || ':' || NEW."ID"
      FROM public.apar_revo_appraisals rv
      JOIN public.apar_reports r ON r.id = rv.report_id
      LEFT JOIN public.staff emp ON emp."ID" = r.staff_id
     WHERE rv.revo_staff_id = NEW."ID"
       AND rv.status <> 'SUBMITTED'
       AND r.status = 'SUBMITTED_TO_REVO'
    ON CONFLICT DO NOTHING;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.apar_sync_staff_user_link() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_apar_sync_staff_user_link ON public.staff;
CREATE TRIGGER trg_apar_sync_staff_user_link
    AFTER UPDATE OF user_id ON public.staff
    FOR EACH ROW
    WHEN (NEW.user_id IS NOT NULL AND NEW.user_id IS DISTINCT FROM OLD.user_id)
    EXECUTE FUNCTION public.apar_sync_staff_user_link();

-- Sync newly added/updated ROs when mapping is edited on DRAFT or SUBMITTED_TO_RO reports
-- (preserves PR #55 F6 RevO sync verbatim).
CREATE OR REPLACE FUNCTION public.apar_mapping_save(
    p_cycle_id uuid,
    p_staff_id text,
    p_cadre_group text,
    p_revo_staff_id text,
    p_ro_staff_ids text[],
    p_notes text DEFAULT ''::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    v_caller uuid := auth.uid();
    v_emp_user uuid;
    v_emp_name text := '';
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

    SELECT user_id, coalesce("Name", '') INTO v_emp_user, v_emp_name FROM public.staff WHERE "ID" = p_staff_id;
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
        END IF;

        IF v_report_status IN ('DRAFT', 'SUBMITTED_TO_RO') THEN
            IF v_report_status = 'SUBMITTED_TO_RO'
               AND EXISTS (SELECT 1 FROM public.apar_reporting_officers WHERE mapping_id = v_map_id) THEN
                DELETE FROM public.apar_ro_appraisals
                 WHERE report_id = v_report_id
                   AND status <> 'SUBMITTED'
                   AND ro_staff_id NOT IN (
                       SELECT ro_staff_id FROM public.apar_reporting_officers WHERE mapping_id = v_map_id
                   );
            END IF;

            FOR v_ro_id, v_ro_user IN
                SELECT ro_staff_id, ro_user_id FROM public.apar_reporting_officers WHERE mapping_id = v_map_id
            LOOP
                SELECT coalesce("Name", ''), coalesce("Designation", '') INTO v_ro_name, v_ro_desig
                  FROM public.staff WHERE "ID" = v_ro_id;
                INSERT INTO public.apar_ro_appraisals (report_id, ro_staff_id, ro_user_id, ro_name, ro_designation)
                VALUES (v_report_id, v_ro_id, v_ro_user, v_ro_name, v_ro_desig)
                ON CONFLICT (report_id, ro_staff_id) DO UPDATE
                   SET ro_user_id = EXCLUDED.ro_user_id,
                       ro_name = EXCLUDED.ro_name,
                       ro_designation = EXCLUDED.ro_designation,
                       updated_at = now()
                 WHERE apar_ro_appraisals.status <> 'SUBMITTED';

                IF v_report_status = 'SUBMITTED_TO_RO' AND v_ro_user IS NOT NULL THEN
                    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
                    VALUES (
                        v_ro_user,
                        'apar-ro-assigned',
                        'info',
                        'APAR awaiting your marking (' || coalesce(nullif(btrim(v_emp_name), ''), p_staff_id) || ')',
                        'Cadre: ' || replace(p_cadre_group, '_', ' ') || ' · Officer mapping updated by HR.',
                        '/apar/' || v_report_id::text,
                        'rule',
                        'apar-ro:' || v_report_id::text || ':' || v_ro_id
                    )
                    ON CONFLICT DO NOTHING;
                END IF;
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

REVOKE ALL ON FUNCTION public.apar_mapping_save(uuid, text, text, text, text[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_mapping_save(uuid, text, text, text, text[], text) TO authenticated, service_role;

-- ── 5. Human-readable employee name + division in my_decisions() APAR rows ──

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
            'APAR RO marking (' || replace(r.cadre_group, '_', ' ') || '): '
                || coalesce(nullif(btrim(emp."Name"), ''), nullif(btrim(ps.data->>'name'), ''), r.staff_id)
                || CASE
                    WHEN coalesce(nullif(btrim(emp."Division"), ''), nullif(btrim(ps.data->>'division'), '')) IS NOT NULL
                    THEN ' (' || coalesce(nullif(btrim(emp."Division"), ''), nullif(btrim(ps.data->>'division'), '')) || ')'
                    ELSE ''
                END AS title,
            r.employee_user_id AS requester_user_id,
            coalesce(r.submitted_at, r.created_at) AS waiting_since,
            false AS quick,
            '/apar/' || r.id::text AS link
          FROM public.apar_reports r
          JOIN public.apar_ro_appraisals ro ON ro.report_id = r.id
          LEFT JOIN public.apar_sections ps ON ps.report_id = r.id AND ps.section_key = 'part1'
          LEFT JOIN public.staff emp ON emp."ID" = r.staff_id
         WHERE r.status = 'SUBMITTED_TO_RO'
           AND ro.status <> 'SUBMITTED'
           AND ro.ro_user_id = (SELECT auth.uid())

        UNION ALL

        -- 12. APAR Reviewing Officer marking
        SELECT
            'APAR_REVO_MARKING'::text AS kind,
            'apar_report'::text AS subject_type,
            r.id::text AS subject_id,
            'APAR RevO review (' || replace(r.cadre_group, '_', ' ') || '): '
                || coalesce(nullif(btrim(emp."Name"), ''), nullif(btrim(ps.data->>'name'), ''), r.staff_id)
                || CASE
                    WHEN coalesce(nullif(btrim(emp."Division"), ''), nullif(btrim(ps.data->>'division'), '')) IS NOT NULL
                    THEN ' (' || coalesce(nullif(btrim(emp."Division"), ''), nullif(btrim(ps.data->>'division'), '')) || ')'
                    ELSE ''
                END AS title,
            r.employee_user_id AS requester_user_id,
            coalesce(r.ro_completed_at, r.created_at) AS waiting_since,
            false AS quick,
            '/apar/' || r.id::text AS link
          FROM public.apar_reports r
          JOIN public.apar_revo_appraisals rv ON rv.report_id = r.id
          LEFT JOIN public.apar_sections ps ON ps.report_id = r.id AND ps.section_key = 'part1'
          LEFT JOIN public.staff emp ON emp."ID" = r.staff_id
         WHERE r.status = 'SUBMITTED_TO_REVO'
           AND rv.status <> 'SUBMITTED'
           AND rv.revo_user_id = (SELECT auth.uid())

        UNION ALL

        -- 13. APAR Head of Institute decision (difference of opinion or representation)
        SELECT
            'APAR_HEAD_DECISION'::text AS kind,
            'apar_report'::text AS subject_type,
            r.id::text AS subject_id,
            'APAR Head decision (' || replace(r.cadre_group, '_', ' ') || '): '
                || coalesce(nullif(btrim(emp."Name"), ''), nullif(btrim(ps.data->>'name'), ''), r.staff_id)
                || CASE
                    WHEN coalesce(nullif(btrim(emp."Division"), ''), nullif(btrim(ps.data->>'division'), '')) IS NOT NULL
                    THEN ' (' || coalesce(nullif(btrim(emp."Division"), ''), nullif(btrim(ps.data->>'division'), '')) || ')'
                    ELSE ''
                END AS title,
            r.employee_user_id AS requester_user_id,
            coalesce(r.revo_completed_at, r.updated_at) AS waiting_since,
            false AS quick,
            '/apar/' || r.id::text AS link
          FROM public.apar_reports r
          LEFT JOIN public.apar_sections ps ON ps.report_id = r.id AND ps.section_key = 'part1'
          LEFT JOIN public.staff emp ON emp."ID" = r.staff_id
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
