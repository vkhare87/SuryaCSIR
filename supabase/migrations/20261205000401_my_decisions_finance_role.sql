-- 20261205000401_my_decisions_finance_role
-- my_decisions() gave FINANCE steps to roles 'Finance' and 'Admin', which
-- user_roles does not allow, so FinanceAdmin never saw them. Every other
-- FINANCE check (20261121000008) uses 'FinanceAdmin'. The dead 'Admin' in the
-- room and hospitality branches goes too. Otherwise copied unchanged from
-- 20261203000001. Test: scripts/db/stage3.db.test.ts.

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
