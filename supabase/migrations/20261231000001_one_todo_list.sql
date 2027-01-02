-- 20261231000001_one_todo_list.sql
-- my_decisions() lists every item that waits for the caller: work plans, papers, project-staff
-- leave and instrument bookings are new, and a review step shows only when it is its turn.
-- decision_ask() runs my_decisions() as the owner, so every branch filters on the caller itself.

-- ── 1. Leave: the project leader and the division head, without the Director and HR ──

CREATE OR REPLACE FUNCTION public.project_leave_caller_heads(p_user_id uuid, p_person_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT auth.uid() IS NOT NULL AND p_user_id IS DISTINCT FROM auth.uid() AND EXISTS (
        SELECT 1
          FROM public.project_engagements e
          JOIN public.project_staff_persons ps ON ps.id = e.person_id
          JOIN public.projects pr ON pr."ProjectID" = e.project_id
         WHERE (ps.id = p_person_id OR ps.user_id = p_user_id)
           AND (pr.pi_staff_id = public.caller_staff_id()
                OR EXISTS (SELECT 1 FROM public.divisions d JOIN public.staff h ON h."ID" = d."divHoDID"
                            WHERE d."divCode" = pr."DivisionCode" AND h.user_id = auth.uid())));
$$;
REVOKE ALL ON FUNCTION public.project_leave_caller_heads(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_leave_caller_heads(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.project_leave_caller_decides(p_user_id uuid, p_person_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT p_user_id IS DISTINCT FROM auth.uid() AND (
        public.caller_has_role('Director') OR public.caller_has_role('HRAdmin') OR public.caller_is_admin()
        OR public.project_leave_caller_heads(p_user_id, p_person_id));
$$;

-- A division head cannot read project_staff_persons; the list needs the name only.
CREATE OR REPLACE FUNCTION public.project_leave_person_name(p_leave_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT ps.name
      FROM public.project_leave_requests l
      JOIN public.project_staff_persons ps ON ps.id = l.person_id OR ps.user_id = l.user_id
     WHERE auth.uid() IS NOT NULL
       AND l.id = p_leave_id
       AND public.project_leave_caller_heads(l.user_id, l.person_id)
     ORDER BY (ps.id = l.person_id) DESC NULLS LAST
     LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.project_leave_person_name(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_leave_person_name(uuid) TO authenticated, service_role;

-- ── 2. Instruments: the person in charge, without the Director and admins ──

CREATE OR REPLACE FUNCTION public.caller_in_charge_of_instrument(p_equipment_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT auth.uid() IS NOT NULL AND (
        EXISTS (SELECT 1 FROM public.equipment e WHERE e."UInsID" = p_equipment_id AND e.owner_user_id = auth.uid())
        OR EXISTS (SELECT 1 FROM public.equipment_in_charge c
                    WHERE c.equipment_id = p_equipment_id AND c.staff_id = public.caller_staff_id()
                      AND c.from_on <= public.ist_today() AND (c.to_on IS NULL OR c.to_on >= public.ist_today())));
$$;
REVOKE ALL ON FUNCTION public.caller_in_charge_of_instrument(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.caller_in_charge_of_instrument(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.caller_runs_instrument(p_equipment_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    SELECT COALESCE(public.caller_is_admin(), false)
        OR COALESCE(public.caller_has_role('Director'), false)
        OR public.caller_in_charge_of_instrument(p_equipment_id);
$$;
REVOKE ALL ON FUNCTION public.caller_runs_instrument(text) FROM PUBLIC, anon, authenticated;

-- ── 3. Papers: the Director clears only what no other head of the division can clear ──

CREATE OR REPLACE FUNCTION public.publication_needs_director(p_division text, p_owner uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT auth.uid() IS NOT NULL AND COALESCE(public.caller_has_role('Director'), false) AND (
        EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p_owner AND r.role IN ('HOD', 'DivisionHead'))
        OR NOT EXISTS (SELECT 1 FROM public.user_roles r
                        WHERE r.user_id IS DISTINCT FROM p_owner AND r.role IN ('HOD', 'DivisionHead')
                          AND r.division_code = p_division));
$$;
REVOKE ALL ON FUNCTION public.publication_needs_director(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.publication_needs_director(text, uuid) TO authenticated, service_role;

-- ── 4. The list ──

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
           AND pr.status IN ('SUBMITTED', 'UNDER_REVIEW', 'RECOMMENDED')
           -- A party to the proposal may not record its steps (proposal_caller_may_act).
           AND NOT COALESCE(public.proposal_caller_is_party(pr), false)
           AND prs.round = (SELECT max(m.round) FROM public.proposal_review_steps m WHERE m.proposal_id = prs.proposal_id)
           AND NOT EXISTS (SELECT 1 FROM public.proposal_review_steps e
                            WHERE e.proposal_id = prs.proposal_id AND e.round = prs.round
                              AND e.seq < prs.seq AND e.status = 'PENDING')
           AND (
               (prs.kind IN ('DIRECTOR_APPROVAL', 'DIRECTOR_FORWARD') AND public.has_any_role(ARRAY['Director', 'MasterAdmin']))
               OR (prs.kind = 'PME_VETTING' AND public.has_any_role(ARRAY['PME', 'MasterAdmin']))
               OR (prs.kind = 'FINANCE' AND public.has_any_role(ARRAY['FinanceAdmin', 'MasterAdmin']))
               OR (prs.kind IN ('BD_VETTING', 'LEGAL_IP_CHECK') AND public.has_any_role(ARRAY['BD', 'MasterAdmin']))
           )

        UNION ALL

        -- 2. Project progress reports awaiting division review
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
               public.has_any_role(ARRAY['Director', 'MasterAdmin'])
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
            '/projects/' || pcr.project_id || '?tab=changes' AS link
          FROM public.project_change_steps pcs
          JOIN public.project_change_requests pcr ON pcr.id = pcs.change_id
         WHERE pcs.status = 'PENDING'
           AND pcr.status IN ('SUBMITTED', 'UNDER_REVIEW')
           AND pcs.round = pcr.round
           AND NOT public.project_caller_is_party(pcr.project_id)
           AND NOT EXISTS (SELECT 1 FROM public.project_change_steps e
                            WHERE e.change_id = pcs.change_id AND e.round = pcs.round
                              AND e.seq < pcs.seq AND e.status = 'PENDING')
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
            '/projects/' || pcr.project_id || '?tab=closure' AS link
          FROM public.project_completion_steps pcomp
          JOIN public.project_completion_reports pcr ON pcr.id = pcomp.report_id
         WHERE pcomp.status = 'PENDING'
           AND pcr.status IN ('SUBMITTED', 'UNDER_REVIEW')
           AND pcomp.round = pcr.round
           AND NOT public.project_caller_is_party(pcr.project_id)
           AND NOT EXISTS (SELECT 1 FROM public.project_completion_steps e
                            WHERE e.report_id = pcomp.report_id AND e.round = pcomp.round
                              AND e.seq < pcomp.seq AND e.status = 'PENDING')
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

        UNION ALL

        -- 14. Annual work plans at the Reporting Officer, Reviewing Officer or Director.
        -- user_has_role, not caller_has_role: an acting Director cannot decide a work plan.
        SELECT
            CASE a.status WHEN 'WITH_RO' THEN 'WORK_PLAN_RO' WHEN 'WITH_RVO' THEN 'WORK_PLAN_RVO' ELSE 'WORK_PLAN_DIRECTOR' END,
            'work_plan'::text,
            a.id::text,
            'Work plan: ' || coalesce(nullif(btrim(s."Name"), ''), nullif(btrim(a.part_a->>'name'), ''), a.staff_id)
                || ' (' || a.reporting_year || ')',
            a.scientist_user_id,
            coalesce(CASE a.status WHEN 'WITH_RO' THEN a.submitted_at WHEN 'WITH_RVO' THEN a.ro_at ELSE a.rvo_at END, a.updated_at),
            false,
            '/pms/awp/inbox'::text
          FROM public.pms_awps a
          LEFT JOIN public.staff s ON s."ID" = a.staff_id
         WHERE (a.status = 'WITH_RO' AND a.reporting_officer_id = public.caller_staff_id())
            OR (a.status = 'WITH_RVO' AND a.reviewing_officer_id = public.caller_staff_id())
            OR (a.status = 'WITH_DIRECTOR' AND public.user_has_role('Director'))

        UNION ALL

        -- 15. Changes to an approved work plan
        SELECT
            'WORK_PLAN_CHANGE'::text,
            'work_plan_revision'::text,
            v.id::text,
            'Change to work plan: ' || coalesce(nullif(btrim(s."Name"), ''), nullif(btrim(a.part_a->>'name'), ''), a.staff_id)
                || ' (' || a.reporting_year || ')',
            v.initiated_by,
            v.created_at,
            false,
            '/pms/awp/inbox'::text
          FROM public.pms_awp_revisions v
          JOIN public.pms_awps a ON a.id = v.awp_id
          LEFT JOIN public.staff s ON s."ID" = a.staff_id
         WHERE v.status = 'PENDING' AND public.user_has_role('Director')

        UNION ALL

        -- 16. Papers at the ethics check
        SELECT
            'PAPER_CLEARANCE'::text,
            'publication_file'::text,
            f.id::text,
            'Paper to clear: ' || f.title,
            f.created_by,
            f.created_at,
            false,
            '/publication-files'::text
          FROM public.publication_files f
         WHERE f.status = 'ETHICS_CHECK'
           AND f.created_by <> (SELECT auth.uid())
           AND (
               ((public.caller_has_role('HOD') OR public.caller_has_role('DivisionHead')) AND public.caller_in_division(f.division_code))
               OR public.publication_needs_director(f.division_code, f.created_by)
           )

        UNION ALL

        -- 17. Consent of an in-house author
        SELECT
            'PAPER_CONSENT'::text,
            'publication_consent'::text,
            f.id::text,
            'Your consent to a paper: ' || f.title,
            nullif(f.created_by, (SELECT auth.uid())),
            f.created_at,
            true,
            '/publication-files'::text
          FROM public.publication_files f
         WHERE f.status IN ('ETHICS_CHECK', 'CLEARED')
           -- publication_consent() needs the staff link; a match by email only cannot consent.
           AND EXISTS (SELECT 1 FROM public.publication_author_consents c
                         JOIN public.staff s ON s."ID" = c.staff_id
                        WHERE c.file_id = f.id AND c.consented_at IS NULL AND s.user_id = (SELECT auth.uid()))

        UNION ALL

        -- 18. Leave of project staff
        SELECT
            'STAFF_LEAVE'::text,
            'project_leave'::text,
            l.id::text,
            'Leave: ' || coalesce(nullif(btrim(public.project_leave_person_name(l.id)), ''), 'project staff') || ', ' || l.from_on || ' to ' || l.to_on,
            l.user_id,
            l.created_at,
            true,
            '/desk?tab=leave'::text
          FROM public.project_leave_requests l
         WHERE l.status = 'PENDING' AND public.project_leave_caller_heads(l.user_id, l.person_id)

        UNION ALL

        -- 19. Instrument bookings
        SELECT
            'INSTRUMENT_BOOKING'::text,
            'instrument_booking'::text,
            b.id::text,
            'Instrument booking: ' || coalesce(nullif(btrim(e."Name"), ''), b.equipment_id) || ' — ' || b.purpose,
            b.requested_by,
            b.created_at,
            true,
            '/desk?tab=instruments'::text
          FROM public.instrument_bookings b
          LEFT JOIN public.equipment e ON e."UInsID" = b.equipment_id
         WHERE b.status = 'PENDING'
           AND b.ends_at > now()
           AND b.requested_by <> (SELECT auth.uid())
           AND public.caller_in_charge_of_instrument(b.equipment_id)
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
