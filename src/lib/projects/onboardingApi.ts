import { supabase } from '../../utils/supabaseClient';
import type { BudgetHead } from './heads';

function sb() {
  if (!supabase) throw new Error('Database not configured');
  return supabase;
}

export interface OnboardProjectPayload {
  project_id: string;
  project_no: string;
  project_name: string;
  track?: string | null;
  stage?: string | null;
  project_category?: string | null;
  fund_type?: string | null;
  sponsorer_type?: string | null;
  sponsorer_name?: string | null;
  division_code?: string | null;
  approval_authority?: string | null;
  extension?: string | null;
  pi_staff_id?: string | null;
  pi_name?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  sanctioned_cost?: number | string | null;
  sanction_ref?: string | null;
  sanction_date?: string | null;
  mou_id?: string | null;
  overhead_pct?: number | string | null;
  gst_applicable?: boolean;
}

export interface OnboardBudgetLine {
  fiscal_year: string;
  head: BudgetHead;
  item?: string;
  amount: number;
}

export interface OnboardSanctionedPosition {
  position_code: string;
  sanctioned_count: number;
  monthly_emoluments?: number | null;
}

export async function projectOnboardDirect(
  payload: OnboardProjectPayload,
  budgetLines: OnboardBudgetLine[] = [],
  positions: OnboardSanctionedPosition[] = [],
): Promise<string> {
  const { data, error } = await sb().rpc('project_onboard_direct', {
    p_payload: payload,
    p_budget_lines: budgetLines,
    p_positions: positions,
  });
  if (error) throw error;
  return String(data);
}

export async function projectUpdateMetadata(
  projectId: string,
  patch: Partial<OnboardProjectPayload>,
): Promise<void> {
  const { error } = await sb().rpc('project_update_metadata', {
    p_project_id: projectId,
    p_patch: patch,
  });
  if (error) throw error;
}

export async function projectCancelOrArchive(
  projectId: string,
  targetStage: 'ON_HOLD' | 'FORECLOSED' | 'ARCHIVED',
  reason: string,
): Promise<void> {
  const { error } = await sb().rpc('project_cancel_or_archive', {
    p_project_id: projectId,
    p_target_stage: targetStage,
    p_reason: reason,
  });
  if (error) throw error;
}
