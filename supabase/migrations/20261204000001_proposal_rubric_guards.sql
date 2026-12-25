-- C3 rubric guards: nobody scores a proposal they are on (PI, co-PI, creator);
-- scoring only while the proposal is in review; scorers can read each other's scores.

CREATE OR REPLACE FUNCTION public.proposal_rubric_score(
    p_proposal_id uuid,
    p_novelty integer,
    p_feasibility integer,
    p_impact integer,
    p_notes text DEFAULT ''
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_prop   public.proposals%ROWTYPE;
    v_id     uuid;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    IF NOT COALESCE(public.has_any_role(ARRAY['Director', 'PME', 'MasterAdmin', 'SystemAdmin', 'HOD', 'DivisionHead', 'EmpoweredCommittee']), false) THEN
        RAISE EXCEPTION 'Not authorized to score proposal rubric';
    END IF;
    SELECT * INTO v_prop FROM public.proposals WHERE id = p_proposal_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Proposal not found';
    END IF;
    IF v_prop.status NOT IN ('SUBMITTED', 'UNDER_REVIEW', 'RECOMMENDED') THEN
        RAISE EXCEPTION 'A proposal can be scored only while it is under review';
    END IF;
    IF v_prop.pi_user_id = v_caller OR v_prop.created_by = v_caller
       OR EXISTS (SELECT 1 FROM public.proposal_copis c
                   WHERE c.proposal_id = p_proposal_id AND c.staff_id = public.caller_staff_id()) THEN
        RAISE EXCEPTION 'You cannot score a proposal you are part of';
    END IF;
    INSERT INTO public.proposal_evaluations (proposal_id, evaluator_user_id, novelty_score, feasibility_score, impact_score, notes)
    VALUES (p_proposal_id, v_caller, p_novelty, p_feasibility, p_impact, COALESCE(btrim(p_notes), ''))
    ON CONFLICT (proposal_id, evaluator_user_id) DO UPDATE
       SET novelty_score = EXCLUDED.novelty_score,
           feasibility_score = EXCLUDED.feasibility_score,
           impact_score = EXCLUDED.impact_score,
           notes = EXCLUDED.notes
    RETURNING id INTO v_id;
    RETURN v_id;
END;
$$;

DROP POLICY IF EXISTS proposal_evaluations_read ON public.proposal_evaluations;
CREATE POLICY proposal_evaluations_read ON public.proposal_evaluations
    FOR SELECT TO authenticated
    USING (
        evaluator_user_id = (SELECT auth.uid())
        OR public.has_any_role(ARRAY['Director', 'PME', 'MasterAdmin', 'SystemAdmin', 'HOD', 'DivisionHead', 'EmpoweredCommittee'])
    );
