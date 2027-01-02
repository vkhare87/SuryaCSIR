-- HR Admin and IT Admin (SystemAdmin) do the daily work. MasterAdmin may still do
-- everything, but work is sent to them only while nobody else covers the role.
-- Design: docs/superpowers/specs/2027-01-02-admin-role-split-design.md

-- --- 1. Who covers a role ---

-- Real holders of any of the roles (an acting charge counts), with `active` = has signed in
-- and has not left. MasterAdmin holds HRAdmin and SystemAdmin automatically: not a real holder.
CREATE OR REPLACE FUNCTION public.role_real_holders(p_roles text[])
RETURNS TABLE(user_id uuid, active boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT h.user_id,
           COALESCE(bool_or(up.last_seen_at IS NOT NULL), false)
           AND NOT EXISTS (SELECT 1 FROM public.staff s WHERE s.user_id = h.user_id AND s.archived_on IS NOT NULL)
      FROM (
          SELECT ur.user_id
            FROM public.user_roles ur
           WHERE ur.role = ANY (p_roles)
             AND NOT (ur.role IN ('HRAdmin', 'SystemAdmin')
                      AND EXISTS (SELECT 1 FROM public.user_roles m
                                   WHERE m.user_id = ur.user_id AND m.role = 'MasterAdmin'))
          UNION
          SELECT aa.acting_user_id
            FROM public.acting_assignments aa
           WHERE aa.role = ANY (p_roles)
             AND public.ist_today() BETWEEN aa.from_on AND aa.to_on
      ) h
      LEFT JOIN public.user_profiles up ON up.user_id = h.user_id
     GROUP BY h.user_id;
$$;

-- The people who take part in a proposal or project and so may not record its steps: the same
-- people as proposal_caller_is_party() and project_caller_is_party(), for everybody at once.
CREATE OR REPLACE FUNCTION public.step_parties(p_proposal uuid, p_project text)
RETURNS TABLE(user_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT x.user_id
      FROM public.proposals p CROSS JOIN LATERAL (VALUES (p.pi_user_id), (p.created_by)) AS x(user_id)
     WHERE p.id = p_proposal AND x.user_id IS NOT NULL
    UNION
    SELECT s.user_id
      FROM public.proposal_copis c JOIN public.staff s ON s."ID" = c.staff_id
     WHERE s.user_id IS NOT NULL
       AND c.proposal_id IN (SELECT p_proposal UNION SELECT pr.proposal_id FROM public.projects pr WHERE pr."ProjectID" = p_project)
    UNION
    SELECT s.user_id
      FROM public.projects pr JOIN public.staff s ON s."ID" = pr.pi_staff_id
     WHERE pr."ProjectID" = p_project AND s.user_id IS NOT NULL
    UNION
    SELECT x.user_id
      FROM public.projects pr
      JOIN public.proposals p ON p.id = pr.proposal_id
     CROSS JOIN LATERAL (VALUES (p.pi_user_id), (p.created_by)) AS x(user_id)
     WHERE pr."ProjectID" = p_project AND x.user_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.staff s WHERE s.user_id = p.pi_user_id AND s."ID" <> pr.pi_staff_id)
    UNION
    SELECT s.user_id
      FROM public.project_team_members tm JOIN public.staff s ON s."ID" = tm.staff_id
     WHERE tm.project_id = p_project AND tm.active AND s.user_id IS NOT NULL;
$$;

-- Who gets the work of these roles: the real holders, and every MasterAdmin while none of them is
-- active. For a step of a proposal or project, a person who takes part in it does not count.
CREATE OR REPLACE FUNCTION public.duty_holders(p_roles text[], p_proposal uuid DEFAULT NULL, p_project text DEFAULT NULL)
RETURNS TABLE(user_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    WITH parties AS (
        SELECT sp.user_id FROM public.step_parties(p_proposal, p_project) sp
    ), real_holders AS (
        SELECT h.user_id, h.active FROM public.role_real_holders(p_roles) h
         WHERE NOT EXISTS (SELECT 1 FROM parties x WHERE x.user_id = h.user_id)
    )
    SELECT h.user_id FROM real_holders h
    UNION
    SELECT m.user_id
      FROM public.user_roles m
     WHERE m.role = 'MasterAdmin'
       AND NOT EXISTS (SELECT 1 FROM real_holders a WHERE a.active)
       AND NOT EXISTS (SELECT 1 FROM parties x WHERE x.user_id = m.user_id);
$$;

CREATE OR REPLACE FUNCTION public.caller_on_duty(p_roles text[], p_proposal uuid DEFAULT NULL, p_project text DEFAULT NULL)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (SELECT 1 FROM public.duty_holders(p_roles, p_proposal, p_project) d WHERE d.user_id = (SELECT auth.uid()));
$$;

CREATE OR REPLACE FUNCTION public.admin_role_cover()
RETURNS TABLE(role text, holders integer, covered boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT COALESCE(public.user_has_role('MasterAdmin'), false) THEN
        RAISE EXCEPTION 'not authorized';
    END IF;
    RETURN QUERY
    SELECT r.name, count(h.user_id)::integer, COALESCE(bool_or(h.active), false)
      FROM unnest(ARRAY['Director', 'HRAdmin', 'SystemAdmin', 'FinanceAdmin', 'PME', 'BD']) AS r(name)
      LEFT JOIN LATERAL public.role_real_holders(ARRAY[r.name]) h ON true
     GROUP BY r.name;
END;
$$;

REVOKE ALL ON FUNCTION public.role_real_holders(text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.step_parties(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.duty_holders(text[], uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caller_on_duty(text[], uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_role_cover() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.role_real_holders(text[]), public.step_parties(uuid, text), public.duty_holders(text[], uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.caller_on_duty(text[], uuid, text), public.admin_role_cover() TO authenticated, service_role;

-- --- 2. Who may give a role ---

CREATE OR REPLACE FUNCTION public.admin_set_user_roles(p_user_id uuid, p_roles text[], p_active_role text, p_division text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE
    v_allowed     text[] := ARRAY[
        'Director','DivisionHead','HOD','Scientist','Technician',
        'HRAdmin','FinanceAdmin','SystemAdmin','MasterAdmin','Student',
        'ProjectStaff','Guest','DefaultUser','EmpoweredCommittee','PME','BD'
    ];
    v_role        text;
    v_current     text[];
    v_added       text[];
    v_removed     text[];
    v_caller      uuid := auth.uid();
    v_guarded     text;
BEGIN
    -- 1. Authz
    IF NOT (public.user_has_role('SystemAdmin') OR public.user_has_role('MasterAdmin')) THEN
        RAISE EXCEPTION 'not authorized';
    END IF;

    -- 2. Validation
    IF array_length(p_roles, 1) IS NULL THEN
        RAISE EXCEPTION 'no roles selected';
    END IF;
    FOREACH v_role IN ARRAY p_roles LOOP
        IF NOT (v_role = ANY(v_allowed)) THEN
            RAISE EXCEPTION 'invalid role: %', v_role;
        END IF;
    END LOOP;
    IF NOT (p_active_role = ANY(p_roles)) THEN
        RAISE EXCEPTION 'active role must be one of the assigned roles';
    END IF;

    -- A MasterAdmin also works as HR Admin and IT Admin (the role switch needs the rows).
    IF 'MasterAdmin' = ANY(p_roles) THEN
        p_roles := ARRAY(SELECT DISTINCT unnest(p_roles || ARRAY['HRAdmin', 'SystemAdmin']));
    END IF;

    -- Current roles for the target user.
    SELECT COALESCE(array_agg(role), ARRAY[]::text[]) INTO v_current
        FROM public.user_roles WHERE user_id = p_user_id;

    -- 3. Only a MasterAdmin gives or removes an admin role or the Director role.
    IF NOT COALESCE(public.user_has_role('MasterAdmin'), false) THEN
        SELECT g INTO v_guarded
          FROM unnest(ARRAY['MasterAdmin', 'Director', 'HRAdmin', 'FinanceAdmin', 'SystemAdmin']) g
         WHERE (g = ANY(p_roles)) IS DISTINCT FROM (g = ANY(v_current))
         LIMIT 1;
        IF v_guarded IS NOT NULL THEN
            RAISE EXCEPTION 'only a MasterAdmin can give or remove this role: %', v_guarded;
        END IF;
    END IF;

    -- A MasterAdmin always remains: one may remove another, never themselves.
    IF p_user_id = v_caller AND 'MasterAdmin' = ANY(v_current) AND NOT ('MasterAdmin' = ANY(p_roles)) THEN
        RAISE EXCEPTION 'cannot remove your own MasterAdmin role';
    END IF;

    -- 4. Diff
    SELECT COALESCE(array_agg(r), ARRAY[]::text[]) INTO v_added
        FROM unnest(p_roles) r WHERE NOT (r = ANY(v_current));
    SELECT COALESCE(array_agg(r), ARRAY[]::text[]) INTO v_removed
        FROM unnest(v_current) r WHERE NOT (r = ANY(p_roles));

    -- 5. Apply
    DELETE FROM public.user_roles
        WHERE user_id = p_user_id AND NOT (role = ANY(p_roles));
    FOREACH v_role IN ARRAY p_roles LOOP
        INSERT INTO public.user_roles (user_id, role, division_code, must_change_password)
        VALUES (p_user_id, v_role, p_division, false)
        ON CONFLICT (user_id, role) DO UPDATE SET division_code = EXCLUDED.division_code;
    END LOOP;

    -- 6. Active role
    UPDATE public.user_profiles SET active_role = p_active_role WHERE user_id = p_user_id;

    -- 7. Audit
    INSERT INTO public.pms_audit_logs (user_id, action, entity_type, entity_id, details)
    VALUES (
        v_caller, 'ROLES_UPDATED', 'user_roles', p_user_id,
        jsonb_build_object(
            'added', to_jsonb(v_added),
            'removed', to_jsonb(v_removed),
            'active_role', p_active_role,
            'division', p_division
        )
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_access_request(p_request_id uuid, p_roles text[], p_division text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE
    v_user uuid;
    v_role text;
    v_guarded text;
    v_left text[] := '{}';
BEGIN
    IF NOT (public.user_has_role('SystemAdmin') OR public.user_has_role('MasterAdmin')) THEN
        RAISE EXCEPTION 'not authorized';
    END IF;
    IF array_length(p_roles, 1) IS NULL THEN
        RAISE EXCEPTION 'no roles selected';
    END IF;
    SELECT user_id INTO v_user FROM public.access_requests
        WHERE id = p_request_id AND status = 'PENDING';
    IF v_user IS NULL THEN
        RAISE EXCEPTION 'request not found or not pending';
    END IF;

    IF NOT COALESCE(public.user_has_role('MasterAdmin'), false) THEN
        SELECT g INTO v_guarded
          FROM unnest(ARRAY['MasterAdmin', 'Director', 'HRAdmin', 'FinanceAdmin', 'SystemAdmin']) g
         WHERE g = ANY(p_roles)
           AND NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = v_user AND ur.role = g)
         LIMIT 1;
        IF v_guarded IS NOT NULL THEN
            RAISE EXCEPTION 'only a MasterAdmin can give or remove this role: %', v_guarded;
        END IF;
    END IF;
    IF 'MasterAdmin' = ANY(p_roles) THEN
        p_roles := p_roles || ARRAY(SELECT r FROM unnest(ARRAY['HRAdmin', 'SystemAdmin']) r WHERE NOT (r = ANY(p_roles)));
    END IF;

    FOREACH v_role IN ARRAY p_roles LOOP
        INSERT INTO public.user_roles (user_id, role, division_code, must_change_password)
        VALUES (v_user, v_role, p_division, false)
        ON CONFLICT (user_id, role) DO UPDATE SET division_code = EXCLUDED.division_code;
    END LOOP;

    DELETE FROM public.user_roles WHERE user_id = v_user AND role = 'DefaultUser';
    UPDATE public.user_profiles SET active_role = p_roles[1] WHERE user_id = v_user;

    -- An admin role that was asked for, and that this caller may not give, waits for a MasterAdmin.
    IF NOT COALESCE(public.user_has_role('MasterAdmin'), false) THEN
        SELECT COALESCE(array_agg(r), '{}') INTO v_left
          FROM public.access_requests ar CROSS JOIN LATERAL unnest(ar.requested_roles) r
         WHERE ar.id = p_request_id
           AND r IN ('MasterAdmin', 'Director', 'HRAdmin', 'FinanceAdmin', 'SystemAdmin')
           AND NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = v_user AND ur.role = r);
    END IF;
    IF cardinality(v_left) > 0 THEN
        UPDATE public.access_requests SET requested_roles = v_left WHERE id = p_request_id;
        RETURN;
    END IF;

    UPDATE public.access_requests
        SET status = 'APPROVED', review_note = NULL, reviewed_by = auth.uid(), reviewed_at = now()
        WHERE id = p_request_id;
END;
$$;

INSERT INTO public.user_roles (user_id, role, division_code, must_change_password)
SELECT m.user_id, r.role, NULL, false
  FROM public.user_roles m
 CROSS JOIN (VALUES ('HRAdmin'), ('SystemAdmin')) AS r(role)
 WHERE m.role = 'MasterAdmin'
ON CONFLICT (user_id, role) DO NOTHING;

-- --- 3. HR Admin keeps the holiday list too ---

DROP POLICY IF EXISTS "holidays_insert" ON public.holidays;
CREATE POLICY "holidays_insert" ON public.holidays FOR INSERT TO authenticated WITH CHECK ((SELECT public.has_any_role(ARRAY['HRAdmin', 'SystemAdmin', 'MasterAdmin'])));
DROP POLICY IF EXISTS "holidays_update" ON public.holidays;
CREATE POLICY "holidays_update" ON public.holidays FOR UPDATE TO authenticated USING ((SELECT public.has_any_role(ARRAY['HRAdmin', 'SystemAdmin', 'MasterAdmin']))) WITH CHECK ((SELECT public.has_any_role(ARRAY['HRAdmin', 'SystemAdmin', 'MasterAdmin'])));
DROP POLICY IF EXISTS "holidays_delete" ON public.holidays;
CREATE POLICY "holidays_delete" ON public.holidays FOR DELETE TO authenticated USING ((SELECT public.has_any_role(ARRAY['HRAdmin', 'SystemAdmin', 'MasterAdmin'])));

-- --- 4. Tasks, reminders and tickets follow the rule ---
-- Each function is its newest definition; only the choice of people changed.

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
               (prs.kind IN ('DIRECTOR_APPROVAL', 'DIRECTOR_FORWARD') AND public.caller_on_duty(ARRAY['Director'], prs.proposal_id))
               OR (prs.kind = 'PME_VETTING' AND public.caller_on_duty(ARRAY['PME'], prs.proposal_id))
               OR (prs.kind = 'FINANCE' AND public.caller_on_duty(ARRAY['FinanceAdmin'], prs.proposal_id))
               OR (prs.kind IN ('BD_VETTING', 'LEGAL_IP_CHECK') AND public.caller_on_duty(ARRAY['BD'], prs.proposal_id))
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
               (SELECT public.caller_on_duty(ARRAY['Director']))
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
               (pcs.kind IN ('DIRECTOR_APPROVAL', 'DIRECTOR_FORWARD') AND public.caller_on_duty(ARRAY['Director'], NULL, pcr.project_id))
               OR (pcs.kind = 'PME_VETTING' AND public.caller_on_duty(ARRAY['PME'], NULL, pcr.project_id))
               OR (pcs.kind = 'FINANCE' AND public.caller_on_duty(ARRAY['FinanceAdmin'], NULL, pcr.project_id))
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
               (pcomp.kind = 'DIRECTOR_APPROVAL' AND public.caller_on_duty(ARRAY['Director'], NULL, pcr.project_id))
               OR (pcomp.kind = 'PME_VETTING' AND public.caller_on_duty(ARRAY['PME'], NULL, pcr.project_id))
               OR (pcomp.kind = 'FINANCE' AND public.caller_on_duty(ARRAY['FinanceAdmin'], NULL, pcr.project_id))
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
               (SELECT public.caller_on_duty(ARRAY['Director', 'HRAdmin', 'SystemAdmin']))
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
               (SELECT public.caller_on_duty(ARRAY['Director', 'HRAdmin', 'SystemAdmin']))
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
         WHERE (u.status = 'DRAFT' AND public.caller_on_duty(ARRAY['PME'], NULL, u.project_id))
            OR (u.status = 'PME_VERIFIED' AND (SELECT public.caller_on_duty(ARRAY['FinanceAdmin'])))
            OR (u.status = 'FINANCE_VERIFIED' AND (SELECT public.caller_on_duty(ARRAY['Director'])))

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
         WHERE (d.status = 'DRAFT' AND (SELECT public.caller_on_duty(ARRAY['BD'])))
            OR (d.status = 'BD_VERIFIED' AND (SELECT public.caller_on_duty(ARRAY['FinanceAdmin'])))
            OR (d.status = 'FINANCE_APPROVED' AND (SELECT public.caller_on_duty(ARRAY['Director'])))
            OR (d.status = 'DIRECTOR_APPROVED' AND (SELECT public.caller_on_duty(ARRAY['FinanceAdmin'])))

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
           AND (SELECT public.caller_on_duty(ARRAY['BD', 'Director']))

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
           AND (SELECT public.caller_on_duty(ARRAY['FinanceAdmin']))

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
           AND (SELECT public.caller_on_duty(ARRAY['Director']))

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

CREATE OR REPLACE FUNCTION public.my_change_steps()
 RETURNS TABLE(step_id uuid, change_id uuid, project_id text, project_no text, change_kind text, step_kind text, submitted_at timestamp with time zone)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $$
  SELECT s.id, r.id, r.project_id, p."ProjectNo", r.kind, s.kind, r.submitted_at
    FROM public.project_change_steps s
    JOIN public.project_change_requests r ON r.id = s.change_id AND s.round = r.round
    JOIN public.projects p ON p."ProjectID" = r.project_id
   WHERE s.status = 'PENDING' AND r.status IN ('SUBMITTED', 'UNDER_REVIEW')
     AND NOT EXISTS (SELECT 1 FROM public.project_change_steps e
                      WHERE e.change_id = s.change_id AND e.round = s.round AND e.seq < s.seq AND e.status = 'PENDING')
     AND public.project_change_caller_may_act(r.project_id, s.kind)
     -- MasterAdmin may record every step, but sees one here only while nobody covers its role.
     AND (NOT (SELECT public.user_has_role('MasterAdmin'))
          OR public.caller_on_duty(CASE s.kind WHEN 'FINANCE' THEN ARRAY['FinanceAdmin']
                                               WHEN 'DIRECTOR_APPROVAL' THEN ARRAY['Director', 'PME']
                                               WHEN 'DIRECTOR_FORWARD' THEN ARRAY['Director', 'PME']
                                               ELSE ARRAY['PME'] END, NULL, r.project_id))
   ORDER BY r.submitted_at;
$$;

CREATE OR REPLACE FUNCTION public.my_closure_items()
 RETURNS TABLE(item text, project_id text, project_no text, step_id uuid, step_kind text, end_date date)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $$
  SELECT 'step', r.project_id, p."ProjectNo", s.id, s.kind, p.end_date
    FROM public.project_completion_steps s
    JOIN public.project_completion_reports r ON r.id = s.report_id AND s.round = r.round
    JOIN public.projects p ON p."ProjectID" = r.project_id
   WHERE s.status = 'PENDING' AND r.status IN ('SUBMITTED', 'UNDER_REVIEW')
     AND NOT EXISTS (SELECT 1 FROM public.project_completion_steps e
                      WHERE e.report_id = s.report_id AND e.round = s.round AND e.seq < s.seq AND e.status = 'PENDING')
     AND public.project_change_caller_may_act(r.project_id, s.kind)
     -- MasterAdmin may record every step, but sees one here only while nobody covers its role.
     AND (NOT (SELECT public.user_has_role('MasterAdmin'))
          OR public.caller_on_duty(CASE s.kind WHEN 'FINANCE' THEN ARRAY['FinanceAdmin']
                                               WHEN 'DIRECTOR_APPROVAL' THEN ARRAY['Director', 'PME']
                                               WHEN 'DIRECTOR_FORWARD' THEN ARRAY['Director', 'PME']
                                               ELSE ARRAY['PME'] END, NULL, r.project_id))
  UNION ALL
  -- The PI's: the end date has passed (or the project is closing) and no
  -- report has gone forward.
  SELECT 'due', p."ProjectID", p."ProjectNo", NULL, NULL, p.end_date
    FROM public.projects p
    LEFT JOIN public.project_completion_reports r ON r.project_id = p."ProjectID"
   WHERE (p.stage = 'CLOSING' OR (p.stage IN ('ACTIVE', 'ON_HOLD') AND p.end_date < public.ist_today())
          OR (p.stage = 'FORECLOSED' AND p.proposal_id IS NOT NULL))
     AND coalesce(r.status, 'DRAFT') IN ('DRAFT', 'RETURNED')
     AND public.project_caller_is_pi(p."ProjectID");
$$;

CREATE OR REPLACE FUNCTION public.notifications_sweep()
 RETURNS integer
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
    WITH due (user_id, kind, severity, title, body, link, dedupe_key) AS (
        -- PMS self-appraisal still in draft and its submission deadline
        -- (15 May, or the condoned date) falls within 14 days. The due date is
        -- in the key, so a condonation earns its own reminder.
        SELECT r.scientist_id, 'pms-draft', 'warning',
               'PMS report in draft',
               'Complete and submit your appraisal report by ' || to_char(d.due, 'DD Mon YYYY'),
               '/pms/reports/' || r.id || '/edit',
               'pms-draft:' || r.id || ':' || d.due
          FROM pms_reports r
          JOIN appraisal_cycles c ON c.id = r.cycle_id
          JOIN LATERAL (
              SELECT greatest(
                       public.pms_deadline(c.id, 'SELF_APPRAISAL'),
                       (SELECT cd.condoned_until FROM pms_condonations cd WHERE cd.report_id = r.id)
                     ) AS due
          ) d ON true
         WHERE r.status = 'DRAFT'
           AND c.status = 'OPEN'
           AND d.due BETWEEN public.ist_today() AND public.ist_today() + 14

        UNION ALL
        -- PMS evaluation assigned and not completed.
        SELECT e.evaluator_id, 'pms-evaluation', 'info',
               'PMS evaluation pending',
               'A report is awaiting your evaluation',
               '/pms/evaluate/' || e.id,
               'pms-evaluation:' || e.id
          FROM pms_evaluations e
         WHERE e.status <> 'COMPLETED'

        UNION ALL
        -- Proposal sent back to its PI. The history count makes each
        -- revision round its own notification.
        SELECT p.pi_user_id, 'proposal-revision', 'warning',
               'Proposal revision requested',
               p.title,
               '/proposals/' || p.id || '/edit',
               'proposal-revision:' || p.id || ':'
                   || (SELECT count(*) FROM proposal_status_history h WHERE h.proposal_id = p.id)
          FROM proposals p
         WHERE p.status = 'REVISION_REQUESTED'

        UNION ALL
        -- Progress report in draft / sent back, due within 14 days (or overdue).
        SELECT pr.submitted_by, 'progress-report', 'warning',
               CASE pr.status WHEN 'REVISION_REQUESTED' THEN 'Progress report needs revision'
                              ELSE 'Progress report in draft' END,
               pr.project_name || ' · ' || pr.period_label || ' · due ' || to_char(pr.due_date, 'DD Mon YYYY'),
               '/reports/' || pr.id,
               'progress-report:' || pr.id || ':'
                   || (SELECT count(*) FROM project_report_history h WHERE h.report_id = pr.id)
          FROM project_reports pr
         WHERE pr.status IN ('DRAFT','REVISION_REQUESTED')
           AND pr.due_date <= current_date + 14

        UNION ALL
        -- Helpdesk ticket waiting on its handler. assigned_to is an auth
        -- user id since 20260725000004, so no staff mapping is needed.
        SELECT t.assigned_to, 'ticket', 'info',
               'Helpdesk ticket assigned to you',
               t.token || ' · ' || t.subject,
               '/helpdesk/' || t.id,
               'ticket:' || t.id
          FROM tickets t
         WHERE t.assigned_to IS NOT NULL
           AND t.status IN ('Open','InProgress')

        UNION ALL
        -- Contract engagement ending within 60 days → HRAdmin (duty_holders).
        -- SystemAdmin is platform-only and cannot open /staff/project.
        SELECT w.user_id, 'contract-end', 'warning',
               'Contract ending soon',
               coalesce(cs."Name", cs.id) || coalesce(' · ' || nullif(cs."Designation", ''), '')
                   || ' · ends ' || to_char(d.end_on, 'DD Mon YYYY'),
               '/staff/project',
               'contract-end:' || cs.id || ':' || d.end_on
          FROM contract_staff cs
         CROSS JOIN LATERAL (SELECT try_parse_date(cs."ContractEndDate") AS end_on) d
         CROSS JOIN public.duty_holders(ARRAY['HRAdmin']) w
         WHERE d.end_on BETWEEN current_date AND current_date + 60

        UNION ALL
        -- NEW (review A1): active MoU expiring within 90 days → Director
        -- (duty_holders). valid_until is in the key so a renewed MoU alerts again.
        SELECT w.user_id, 'mou-expiry', 'warning',
               'MoU expiring soon',
               m.partner_name || ' · valid until ' || to_char(m.valid_until, 'DD Mon YYYY'),
               '/partnerships',
               'mou-expiry:' || m.id || ':' || m.valid_until
          FROM mous m
         CROSS JOIN public.duty_holders(ARRAY['Director']) w
         WHERE m.status = 'Active'
           AND m.valid_until BETWEEN current_date AND current_date + 90

        UNION ALL
        -- ── P1 / EI4: rules that lived only in myActions.ts ─────────────
        -- Progress report owed on a project the user leads, due within 30 days
        -- or past. A called review is notified when it is called.
        SELECT pi.user_id, 'project-review', 'warning',
               'Progress report due — ' || p."ProjectNo",
               s.body || ' · ' || s.period_label || ' · due ' || to_char(s.due_date, 'DD Mon YYYY'),
               '/reports/new',
               'project-slot:' || s.id
          FROM project_review_slots s
          JOIN projects p ON p."ProjectID" = s.project_id
          JOIN LATERAL (SELECT coalesce((SELECT pr.pi_user_id FROM proposals pr WHERE pr.id = p.proposal_id),
                                        (SELECT st.user_id FROM staff st WHERE st."ID" = p.pi_staff_id)) AS user_id) pi ON true
         WHERE s.status = 'PENDING' AND s.kind = 'PROGRESS_REPORT'
           AND s.due_date <= public.ist_today() + 30
           AND pi.user_id IS NOT NULL

        UNION ALL
        -- Change-request step whose turn it is → the desk that records it
        -- (MasterAdmin only while nobody covers it).
        SELECT ur.user_id, 'project-change', 'info',
               'Change request to record — ' || p."ProjectNo",
               initcap(lower(replace(r.kind, '_', ' '))) || ' · ' || initcap(lower(replace(s.kind, '_', ' '))),
               '/projects/' || r.project_id || '?tab=changes',
               'change-step:' || s.id
          FROM project_change_steps s
          JOIN project_change_requests r ON r.id = s.change_id AND s.round = r.round
          JOIN projects p ON p."ProjectID" = r.project_id
         CROSS JOIN LATERAL public.duty_holders(ARRAY[CASE s.kind WHEN 'FINANCE' THEN 'FinanceAdmin'
                                                                  WHEN 'DIRECTOR_APPROVAL' THEN 'Director'
                                                                  WHEN 'DIRECTOR_FORWARD' THEN 'Director'
                                                                  ELSE 'PME' END], NULL, r.project_id) ur
         WHERE s.status = 'PENDING' AND r.status IN ('SUBMITTED', 'UNDER_REVIEW')
           AND NOT EXISTS (SELECT 1 FROM project_change_steps e
                            WHERE e.change_id = s.change_id AND e.round = s.round AND e.seq < s.seq AND e.status = 'PENDING')

        UNION ALL
        -- Completion-report step whose turn it is → its desk.
        SELECT ur.user_id, 'project-closure', 'info',
               'Completion report to record — ' || p."ProjectNo",
               initcap(lower(replace(s.kind, '_', ' '))),
               '/projects/' || r.project_id || '?tab=closure',
               'closure-step:' || s.id
          FROM project_completion_steps s
          JOIN project_completion_reports r ON r.id = s.report_id AND s.round = r.round
          JOIN projects p ON p."ProjectID" = r.project_id
         CROSS JOIN LATERAL public.duty_holders(ARRAY[CASE s.kind WHEN 'FINANCE' THEN 'FinanceAdmin'
                                                                  WHEN 'DIRECTOR_APPROVAL' THEN 'Director'
                                                                  WHEN 'DIRECTOR_FORWARD' THEN 'Director'
                                                                  ELSE 'PME' END], NULL, r.project_id) ur
         WHERE s.status = 'PENDING' AND r.status IN ('SUBMITTED', 'UNDER_REVIEW')
           AND NOT EXISTS (SELECT 1 FROM project_completion_steps e
                            WHERE e.report_id = s.report_id AND e.round = s.round AND e.seq < s.seq AND e.status = 'PENDING')

        UNION ALL
        -- Completion report owed by the PI (my_closure_items 'due').
        SELECT pi.user_id, 'project-closure', 'warning',
               'Completion report due — ' || p."ProjectNo",
               'Write what the project did and learned; it closes the project',
               '/projects/' || p."ProjectID" || '?tab=closure',
               'closure-due:' || p."ProjectID" || ':' || coalesce(p.end_date::text, '')
          FROM projects p
          LEFT JOIN project_completion_reports r ON r.project_id = p."ProjectID"
          JOIN LATERAL (SELECT coalesce((SELECT pr.pi_user_id FROM proposals pr WHERE pr.id = p.proposal_id),
                                        (SELECT st.user_id FROM staff st WHERE st."ID" = p.pi_staff_id)) AS user_id) pi ON true
         WHERE (p.stage = 'CLOSING' OR (p.stage IN ('ACTIVE', 'ON_HOLD') AND p.end_date < public.ist_today())
                OR (p.stage = 'FORECLOSED' AND p.proposal_id IS NOT NULL))
           AND coalesce(r.status, 'DRAFT') IN ('DRAFT', 'RETURNED')
           AND pi.user_id IS NOT NULL

        UNION ALL
        -- Proposal desk: vetting and sanction → PME;
        -- a recommended in-house proposal → the Director.
        SELECT ur.user_id, 'proposal', 'info',
               CASE p.status WHEN 'SUBMITTED' THEN 'Proposal awaiting vetting'
                             WHEN 'RECOMMENDED' THEN 'Recommended — awaiting your approval'
                             ELSE 'Approved — record the sanction' END,
               p.title,
               '/proposals/' || p.id,
               'proposal-desk:' || p.id || ':' || p.status || ':'
                   || (SELECT count(*) FROM proposal_status_history h WHERE h.proposal_id = p.id)
          FROM proposals p
         CROSS JOIN LATERAL public.duty_holders(ARRAY[CASE p.status WHEN 'RECOMMENDED' THEN 'Director' ELSE 'PME' END], p.id) ur
         WHERE p.status IN ('SUBMITTED', 'APPROVED', 'OM_ISSUED')
            OR (p.status = 'RECOMMENDED' AND p.track = 'ULIP')

        UNION ALL
        -- Progress report awaiting review → division heads of its division,
        -- and the institute-wide reviewers.
        SELECT DISTINCT ur.user_id, 'progress-report', 'info',
               'Progress report awaiting review',
               pr.project_name || ' · ' || pr.period_label,
               '/reports/' || pr.id,
               'progress-review:' || pr.id || ':'
                   || (SELECT count(*) FROM project_report_history h WHERE h.report_id = pr.id)
          FROM project_reports pr
         CROSS JOIN LATERAL (
               SELECT r.user_id FROM user_roles r WHERE r.role IN ('HOD', 'DivisionHead') AND r.division_code = pr.division_code
               UNION SELECT d.user_id FROM public.duty_holders(ARRAY['Director', 'HRAdmin']) d) ur
         WHERE pr.status IN ('SUBMITTED', 'UNDER_REVIEW')

        UNION ALL
        -- Committee action item → its assignee: a staff ID, or a name that
        -- exactly one staff member carries.
        SELECT st.user_id, 'action-item', 'info',
               'Committee action item',
               a.task || ' · due ' || to_char(a.deadline, 'DD Mon YYYY'),
               '/committees',
               'action-item:' || a.id
          FROM action_items a
          JOIN staff st ON st."ID" = coalesce(
                 (SELECT s1."ID" FROM staff s1 WHERE s1."ID" = a.assigned_to),
                 (SELECT min(s2."ID") FROM staff s2
                   WHERE public.person_name_key(s2."Name") = public.person_name_key(a.assigned_to)
                  HAVING count(*) = 1))
         WHERE a.status <> 'Completed' AND st.user_id IS NOT NULL

        UNION ALL
        -- Superannuation (DOB + 60) within 6 months → institute-wide watchers,
        -- and division heads of the person's division. A DOB that does not
        -- parse raises nothing.
        SELECT DISTINCT ur.user_id, 'retirement', 'info',
               'Superannuation approaching',
               coalesce(st."Name", st."ID") || coalesce(' · ' || nullif(st."Designation", ''), '')
                   || ' · ' || to_char(d.on_date, 'DD Mon YYYY'),
               '/staff/analytics',
               'retirement:' || st."ID" || ':' || d.on_date
          FROM staff st
         CROSS JOIN LATERAL (SELECT (st.dob_date + interval '60 years')::date AS on_date) d
         CROSS JOIN LATERAL (
               SELECT r.user_id FROM user_roles r WHERE r.role IN ('HOD', 'DivisionHead') AND r.division_code = st."Division"
               UNION SELECT w.user_id FROM public.duty_holders(ARRAY['Director', 'HRAdmin']) w) ur
         WHERE d.on_date BETWEEN public.ist_today() AND (public.ist_today() + interval '6 months')::date
    ),
    ins AS (
        INSERT INTO notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
        SELECT user_id, kind, severity, title, body, link, 'rule', dedupe_key
          FROM due
        ON CONFLICT (user_id, dedupe_key) DO NOTHING
        RETURNING 1
    )
    SELECT count(*)::int FROM ins;
$$;

CREATE OR REPLACE FUNCTION public.pms_timeline_sweep()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE
    v_n integer;
BEGIN
    UPDATE public.pms_reports pr
       SET deemed_accepted_at = now()
     WHERE pr.status = 'FINALIZED'
       AND pr.score_communicated_at IS NOT NULL
       AND pr.deemed_accepted_at IS NULL
       AND public.ist_today() > (pr.score_communicated_at AT TIME ZONE 'Asia/Kolkata')::date + 15
       AND NOT EXISTS (SELECT 1 FROM public.pms_representations rep WHERE rep.report_id = pr.id)
       AND NOT public.pms_cycle_locked(pr.cycle_id);
    GET DIAGNOSTICS v_n = ROW_COUNT;

    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    -- Representation not disposed within a month → grievance members and PMS admins.
    SELECT DISTINCT w.user_id, 'pms-representation-overdue', 'warning', 'Representation overdue',
           'A PMS representation received on ' || to_char(rep.submitted_at AT TIME ZONE 'Asia/Kolkata', 'DD Mon YYYY')
               || ' is not yet disposed (one month allowed)',
           '/pms/grievance', 'rule', 'pms-rep-overdue:' || rep.id
      FROM public.pms_representations rep
      JOIN public.pms_reports pr ON pr.id = rep.report_id
      JOIN (SELECT g.cycle_id, g.user_id FROM public.pms_grievance_members g
            UNION SELECT c.id, ur.user_id FROM public.appraisal_cycles c
                    CROSS JOIN public.duty_holders(ARRAY['HRAdmin']) ur) w ON w.cycle_id = pr.cycle_id
     WHERE rep.status = 'PENDING'
       AND public.ist_today() > ((rep.submitted_at AT TIME ZONE 'Asia/Kolkata') + interval '1 month')::date
    UNION ALL
    -- Empowered Committee past 31 July → its members.
    SELECT m.user_id, 'pms-empowered-overdue', 'warning', 'PMS decision overdue',
           'A report has waited for the Empowered Committee since 31 July',
           '/pms/committee', 'rule', 'pms-ec-overdue:' || pr.id
      FROM public.pms_reports pr
      JOIN public.pms_empowered_committee_members m ON m.cycle_id = pr.cycle_id
     WHERE pr.status = 'EMPOWERED_COMMITTEE_REVIEW'
       AND public.ist_today() > public.pms_annexure_b_due(pr.cycle_id, 4::smallint)
    ON CONFLICT (user_id, dedupe_key) DO NOTHING;
    RETURN v_n;
END;
$$;

CREATE OR REPLACE FUNCTION public.contract_notice_sweep()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_n integer;
BEGIN
    WITH ending AS (
        SELECT 'contract-notice:' || cs.id AS ref, cs.ends_on, COALESCE(NULLIF(cs."Name", ''), cs.id) AS name,
               btrim(COALESCE(cs."Designation", '')) AS post, cs."Division" AS division, NULL::uuid AS person_user
          FROM public.contract_staff cs
        UNION ALL
        -- Only the last engagement of a person: one already followed by another is not an end.
        SELECT 'engagement-notice:' || e.id, e.to_on, ps.name, e.position_code, NULL, ps.user_id
          FROM public.project_engagements e JOIN public.project_staff_persons ps ON ps.id = e.person_id
         WHERE NOT EXISTS (SELECT 1 FROM public.project_engagements n WHERE n.person_id = e.person_id AND n.to_on > e.to_on)
    ), told AS (
        SELECT e.*, r.user_id, false AS own
          FROM ending e JOIN public.user_roles r
            ON r.role IN ('HOD', 'DivisionHead') AND r.division_code = e.division
        UNION
        SELECT e.*, d.user_id, false FROM ending e CROSS JOIN public.duty_holders(ARRAY['HRAdmin']) d
        UNION
        SELECT e.*, aa.acting_user_id, false
          FROM ending e JOIN public.acting_assignments aa
            ON aa.role IN ('HOD', 'DivisionHead') AND aa.division_code = e.division
           AND public.ist_today() BETWEEN aa.from_on AND aa.to_on
        UNION
        SELECT e.*, e.person_user, true FROM ending e WHERE e.person_user IS NOT NULL
    )
    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT t.user_id, 'contract-notice', 'info',
           CASE WHEN t.own THEN 'Your engagement ends in ' || (t.ends_on - public.ist_today()) || ' days'
                ELSE 'Contract ends in ' || (t.ends_on - public.ist_today()) || ' days: ' || t.name END,
           COALESCE(NULLIF(t.post, '') || ' · ', '') || 'ends ' || to_char(t.ends_on, 'DD Mon YYYY') || ' · '
               || COALESCE('Open posts: ' || v.posts, 'No open post with this designation'),
           CASE WHEN t.own THEN '/' ELSE '/staff/planning' END, 'rule', t.ref || ':' || t.ends_on
      FROM told t
     CROSS JOIN LATERAL (
            SELECT string_agg(DISTINCT COALESCE(NULLIF(a.advt_no, ''), a.title), ', ') AS posts
              FROM public.vacancy_posts p JOIN public.vacancy_advertisements a ON a.id = p.advertisement_id
             WHERE t.post <> '' AND lower(t.post) IN (lower(btrim(p.designation)), lower(btrim(p.post_code)))
               AND COALESCE(p.status, 'Open') = 'Open' AND a.status IN ('Open', 'Published')
               AND (a.closing_date IS NULL OR a.closing_date >= public.ist_today())) v
     -- Inside 60 days the older rules already speak; a second notice the same day is noise.
     WHERE t.ends_on BETWEEN public.ist_today() + 61 AND public.ist_today() + 180
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RETURN v_n;
END;
$$;

CREATE OR REPLACE FUNCTION public.ask_scope_sweep()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_day date := public.ist_today() - 1;
    v_n   integer;
BEGIN
    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT hr.user_id, 'ask-scope', 'warning',
           'Repeated out-of-scope Ask SURYA requests',
           coalesce(nullif(st."Name", ''), u.email, s.user_id::text)
               || ' · ' || s.n || ' refused requests on ' || to_char(v_day, 'DD Mon YYYY'),
           NULL, 'rule',
           'ask-scope:' || s.user_id || ':' || to_char(v_day, 'YYYY-MM-DD')
      FROM (SELECT q.user_id, count(*) AS n
              FROM public.query_log q
             WHERE q.refusal_reason = 'out_of_scope'
               AND (q.created_at AT TIME ZONE 'Asia/Kolkata')::date = v_day
             GROUP BY q.user_id
            HAVING count(*) > 5) s
      JOIN auth.users u ON u.id = s.user_id
      LEFT JOIN LATERAL (
            SELECT "Name" FROM public.staff
             WHERE user_id = s.user_id
                OR (user_id IS NULL AND lower("Email") = lower(u.email))
             ORDER BY (user_id = s.user_id) DESC NULLS LAST
             LIMIT 1) st ON true
     CROSS JOIN public.duty_holders(ARRAY['HRAdmin']) hr
    ON CONFLICT (user_id, dedupe_key) DO NOTHING;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RETURN v_n;
END;
$$;

CREATE OR REPLACE FUNCTION public.outside_engagement_sweep()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_n integer;
BEGIN
    -- Cron runs with no auth.uid(); a signed-in caller must be an admin.
    IF auth.uid() IS NOT NULL AND NOT COALESCE(public.caller_is_admin(), false) THEN
        RAISE EXCEPTION 'Not authorized to run the outside engagement sweep';
    END IF;
    WITH due AS (
        SELECT o.id, o.person_name, o.to_on, o.division_code,
               CASE WHEN o.to_on - public.ist_today() <= 30 THEN 30 ELSE 60 END AS band
          FROM public.outside_engagements o
         WHERE o.to_on BETWEEN public.ist_today() AND public.ist_today() + 60
           AND NOT EXISTS (SELECT 1 FROM public.outside_engagements r WHERE r.renewed_from = o.id)
    ), targets AS (
        SELECT d.*, ur.user_id FROM due d CROSS JOIN public.duty_holders(ARRAY['HRAdmin']) ur
        UNION
        SELECT d.*, h.user_id FROM due d
          JOIN public.divisions dv ON dv."divCode" = d.division_code
          JOIN public.staff h ON h."ID" = dv."divHoDID"
         WHERE d.band = 30 AND h.user_id IS NOT NULL
    )
    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT t.user_id, 'outside-engagement-due', CASE WHEN t.band = 30 THEN 'warning' ELSE 'info' END,
           'Renew or end: ' || t.person_name,
           t.person_name || ' (' || t.division_code || ') ends on ' || to_char(t.to_on, 'DD Mon YYYY') || '.',
           '/staff/outside', 'rule', 'outside:' || t.id || ':' || t.band
      FROM targets t
    ON CONFLICT (user_id, dedupe_key) DO NOTHING;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RETURN v_n;
END;
$$;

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
        SELECT d.user_id FROM public.duty_holders(ARRAY['BD', 'Director']) d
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
        SELECT d.user_id FROM public.duty_holders(ARRAY['BD', 'FinanceAdmin', 'Director']) d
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
        SELECT d.user_id FROM public.duty_holders(ARRAY['BD']) d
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
        SELECT d.user_id FROM public.duty_holders(ARRAY['BD', 'FinanceAdmin']) d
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
         CROSS JOIN public.duty_holders(ARRAY['PME']) ur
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
         CROSS JOIN public.duty_holders(ARRAY['PME']) ur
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
         CROSS JOIN LATERAL public.duty_holders(ARRAY[CASE u.status WHEN 'DRAFT' THEN 'PME'
                                                                    WHEN 'PME_VERIFIED' THEN 'FinanceAdmin'
                                                                    ELSE 'Director' END],
                                                 NULL, CASE WHEN u.status = 'DRAFT' THEN u.project_id END) ur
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

CREATE OR REPLACE FUNCTION public.route_ticket(p_category text, p_submitter_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE
    v_target_type text;
    v_target_id   text;
    v_result_id   uuid;
    v_div_code    text;
BEGIN
    SELECT target_type, target_id INTO v_target_type, v_target_id
      FROM public.helpdesk_routing WHERE category = p_category;

    IF FOUND THEN
        IF v_target_type = 'role' THEN
            -- The first person who works with SURYA; a holder who never signed in only when there is nobody else.
            SELECT d.user_id INTO v_result_id
              FROM public.duty_holders(ARRAY[v_target_id]) d
              LEFT JOIN public.role_real_holders(ARRAY[v_target_id]) h ON h.user_id = d.user_id
             ORDER BY COALESCE(h.active, true) DESC, d.user_id LIMIT 1;
        ELSIF v_target_type = 'division' THEN
            SELECT s.user_id INTO v_result_id
              FROM public.divisions d
              JOIN public.staff s ON s."ID" = d."divHoDID"
             WHERE d."divCode" = v_target_id AND s.user_id IS NOT NULL
             LIMIT 1;
        END IF;
        IF v_result_id IS NOT NULL THEN RETURN v_result_id; END IF;
    END IF;

    SELECT s."Division" INTO v_div_code
      FROM public.staff s WHERE s.user_id = p_submitter_id LIMIT 1;

    IF v_div_code IS NOT NULL THEN
        SELECT hod.user_id INTO v_result_id
          FROM public.divisions d
          JOIN public.staff hod ON hod."ID" = d."divHoDID"
         WHERE d."divCode" = v_div_code AND hod.user_id IS NOT NULL
         LIMIT 1;
        IF v_result_id IS NOT NULL THEN RETURN v_result_id; END IF;
    END IF;

    -- The first person who works with SURYA; a holder who never signed in only when there is nobody else.
    SELECT d.user_id INTO v_result_id
      FROM public.duty_holders(ARRAY['HRAdmin']) d
      LEFT JOIN public.role_real_holders(ARRAY['HRAdmin']) h ON h.user_id = d.user_id
     ORDER BY COALESCE(h.active, true) DESC, d.user_id LIMIT 1;
    IF v_result_id IS NOT NULL THEN RETURN v_result_id; END IF;

    -- The first person who works with SURYA; a holder who never signed in only when there is nobody else.
    SELECT d.user_id INTO v_result_id
      FROM public.duty_holders(ARRAY['SystemAdmin']) d
      LEFT JOIN public.role_real_holders(ARRAY['SystemAdmin']) h ON h.user_id = d.user_id
     ORDER BY COALESCE(h.active, true) DESC, d.user_id LIMIT 1;
    RETURN v_result_id;
END;
$$;

-- MasterAdmin now also holds HRAdmin; the digest still uses the wider role.
CREATE OR REPLACE FUNCTION public.metric_digest_run()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE
    v_n integer;
    v_week text := to_char(public.ist_today(), 'IYYY-IW');
BEGIN
    IF auth.uid() IS NOT NULL AND NOT coalesce(public.caller_has_role('MasterAdmin'), false) THEN
        RAISE EXCEPTION 'Only MasterAdmin runs the digest';
    END IF;
    WITH readers AS (
        -- One digest per user: the widest role wins (institute before division).
        SELECT DISTINCT ON (r.user_id) r.user_id, r.role,
               CASE WHEN r.role IN ('HOD', 'DivisionHead') THEN r.division_code END AS division
          FROM public.user_roles r
         WHERE r.role IN ('Director', 'MasterAdmin', 'HRAdmin', 'PME', 'HOD', 'DivisionHead')
         ORDER BY r.user_id, (r.role IN ('HOD', 'DivisionHead')), (r.role NOT IN ('Director', 'MasterAdmin')), r.role
    ), wanted AS (
        SELECT rd.user_id, rd.division, m.key, m.label, m.unit, m.sort,
               CASE WHEN rd.division IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('division', rd.division) END AS scope
          FROM readers rd JOIN public.metrics m
            ON (rd.role IN ('Director', 'MasterAdmin', 'HOD', 'DivisionHead'))
            OR (rd.role = 'HRAdmin' AND m.owner_role = 'HRAdmin')
            OR (rd.role = 'PME' AND m.owner_role = 'PME')
    ), judged AS (
        SELECT w.*, v.now_v, r.low, r.high,
               CASE WHEN v.now_v IS NULL OR r.points < 12 THEN 'short'
                    WHEN v.now_v < r.low OR v.now_v > r.high THEN 'outside'
                    ELSE 'normal' END AS verdict
          FROM wanted w
         CROSS JOIN LATERAL (SELECT public.metric_value(w.key, w.scope) AS now_v) v
         CROSS JOIN LATERAL public.metric_normal_range(w.key, w.scope) r
    ), worded AS (
        SELECT j.*, j.label || ' ' || coalesce(CASE j.unit WHEN 'pct' THEN j.now_v || '%'
                                                           WHEN 'inr' THEN '₹' || to_char(j.now_v, 'FM99,99,99,99,999')
                                                           ELSE j.now_v::text END, '—') AS words
          FROM judged j
    ), bodies AS (
        SELECT w.user_id, w.division,
               count(*) FILTER (WHERE w.verdict = 'outside') AS moved,
               concat_ws('. ',
                   'Outside normal range: ' || string_agg(w.words || CASE WHEN w.now_v > w.high THEN ' (high)' ELSE ' (low)' END, ' · ' ORDER BY w.sort)
                       FILTER (WHERE w.verdict = 'outside'),
                   'Within normal range: ' || string_agg(w.words, ' · ' ORDER BY w.sort) FILTER (WHERE w.verdict = 'normal'),
                   'History too short to judge: ' || string_agg(w.words, ' · ' ORDER BY w.sort) FILTER (WHERE w.verdict = 'short')) AS body
          FROM worded w
         GROUP BY w.user_id, w.division
    )
    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT b.user_id, 'metric-digest', CASE WHEN b.moved > 0 THEN 'warning' ELSE 'info' END,
           'Weekly numbers' || coalesce(' · ' || b.division, '')
               || CASE WHEN b.moved > 0 THEN ' · ' || b.moved || ' to look at' ELSE '' END,
           b.body, '/divisions', 'rule', 'metric-digest:' || v_week
      FROM bodies b
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RETURN v_n;
END;
$$;
