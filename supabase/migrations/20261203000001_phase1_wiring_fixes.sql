-- 20261203000001_phase1_wiring_fixes
-- Phase 1 Part A (docs/roadmap/sources/MISSING-FEATURES-PHASE-1-PLAN.md).
--
-- 1. agenda_circulate linked members to /committees/meetings/<id>, a route that
--    does not exist. The app route is /committees/<committee_id>/meetings/<id>.
--    Existing notifications are rewritten too.
-- 2. my_decisions() looked for room bookings and hospitality requests with
--    status 'PENDING', but both tables only allow 'REQUESTED', so they never
--    reached anyone's queue. The rooms and hospitality desks, who may decide
--    them, now see them as well.
--
-- Both functions are copied unchanged from 20261121000012 apart from those lines.
-- Tests: scripts/db/stage3.db.test.ts ("Phase 1A").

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
               OR (prs.kind = 'FINANCE' AND public.has_any_role(ARRAY['Finance', 'Admin', 'MasterAdmin']))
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
               OR (pcs.kind = 'FINANCE' AND public.has_any_role(ARRAY['Finance', 'Admin', 'MasterAdmin']))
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
               OR (pcomp.kind = 'FINANCE' AND public.has_any_role(ARRAY['Finance', 'Admin', 'MasterAdmin']))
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
               OR public.has_any_role(ARRAY['Admin', 'MasterAdmin', 'SystemAdmin'])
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
               OR public.has_any_role(ARRAY['Admin', 'MasterAdmin', 'SystemAdmin'])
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

CREATE OR REPLACE FUNCTION public.agenda_circulate(
    p_meeting_id uuid,
    p_notes text DEFAULT ''
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_committee_id uuid;
    v_term_id uuid;
    v_title text;
    v_version integer;
    v_circ_id uuid;
    v_member record;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;

    SELECT m.committee_id, m.term_id, m.title
      INTO v_committee_id, v_term_id, v_title
      FROM public.meetings m
     WHERE m.id = p_meeting_id;

    IF v_committee_id IS NULL THEN
        RAISE EXCEPTION 'Meeting not found';
    END IF;

    IF NOT public.committee_can_run(v_committee_id) THEN
        RAISE EXCEPTION 'Not authorized to circulate agenda for this committee';
    END IF;

    SELECT COALESCE(max(version), 0) + 1
      INTO v_version
      FROM public.agenda_circulations
     WHERE meeting_id = p_meeting_id;

    INSERT INTO public.agenda_circulations (meeting_id, version, circulated_by, notes)
    VALUES (p_meeting_id, v_version, v_caller, COALESCE(p_notes, ''))
    RETURNING id INTO v_circ_id;

    UPDATE public.meetings
       SET stage = CASE WHEN stage = 'PLANNED' OR stage = 'NOTICE_ISSUED' THEN 'AGENDA_CIRCULATED' ELSE stage END
     WHERE id = p_meeting_id;

    FOR v_member IN
        SELECT DISTINCT COALESCE(s.user_id, em.user_id) AS user_id
          FROM public.committee_memberships cm
          LEFT JOIN public.staff s ON s."ID" = cm.staff_id
          LEFT JOIN public.external_members em ON em.id = cm.external_member_id
         WHERE cm.committee_id = v_committee_id
           AND (v_term_id IS NULL OR cm.term_id = v_term_id)
           AND cm.to_on IS NULL
           AND COALESCE(s.user_id, em.user_id) IS NOT NULL
    LOOP
        INSERT INTO public.agenda_receipts (circulation_id, member_user_id)
        VALUES (v_circ_id, v_member.user_id)
        ON CONFLICT (circulation_id, member_user_id) DO NOTHING;

        INSERT INTO public.notifications (user_id, kind, severity, title, body, link, dedupe_key)
        VALUES (
            v_member.user_id,
            'AGENDA_CIRCULATED',
            'info',
            'Agenda v' || v_version::text || ' circulated: ' || v_title,
            COALESCE(NULLIF(btrim(p_notes), ''), 'Please review the meeting agenda.'),
            '/committees/' || v_committee_id::text || '/meetings/' || p_meeting_id::text,
            'agenda:circ:' || v_circ_id::text || ':' || v_member.user_id::text
        )
        ON CONFLICT (user_id, dedupe_key) DO NOTHING;
    END LOOP;

    RETURN v_version;
END;
$$;

UPDATE public.notifications n
   SET link = '/committees/' || m.committee_id::text || '/meetings/' || m.id::text
  FROM public.meetings m
 WHERE n.link = '/committees/meetings/' || m.id::text;
