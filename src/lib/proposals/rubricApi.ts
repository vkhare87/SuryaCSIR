import { supabase } from '../../utils/supabaseClient';
import type { Role } from '../../types';

export interface RubricScore {
  evaluatorUserId: string;
  novelty: number;
  feasibility: number;
  impact: number;
  notes: string;
  createdAt: string;
}

export interface RubricInput {
  novelty: number;
  feasibility: number;
  impact: number;
  notes: string;
}

/** Roles proposal_rubric_score accepts. */
export const RUBRIC_ROLES: Role[] = ['Director', 'PME', 'MasterAdmin', 'SystemAdmin', 'HOD', 'DivisionHead', 'EmpoweredCommittee'];

export const isRubricScore = (n: number) => Number.isInteger(n) && n >= 1 && n <= 10;

export async function listRubricScores(proposalId: string): Promise<RubricScore[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('proposal_evaluations')
    .select('evaluator_user_id, novelty_score, feasibility_score, impact_score, notes, created_at')
    .eq('proposal_id', proposalId)
    .order('created_at');
  if (error) throw error;
  return (data ?? []).map((r) => ({
    evaluatorUserId: r.evaluator_user_id,
    novelty: r.novelty_score,
    feasibility: r.feasibility_score,
    impact: r.impact_score,
    notes: r.notes,
    createdAt: r.created_at,
  }));
}

export async function scoreProposal(proposalId: string, x: RubricInput): Promise<void> {
  if (!supabase) throw new Error('Not connected');
  const { error } = await supabase.rpc('proposal_rubric_score', {
    p_proposal_id: proposalId, p_novelty: x.novelty, p_feasibility: x.feasibility, p_impact: x.impact, p_notes: x.notes,
  });
  if (error) throw error;
}
