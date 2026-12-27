import { supabase } from '../../utils/supabaseClient';

function sb() {
  if (!supabase) throw new Error('Database not configured');
  return supabase;
}

export type ProjectTeamRole = 'PI' | 'CO_PI' | 'INVESTIGATOR' | 'TECHNICAL_LEAD' | 'PROJECT_MANAGER' | 'BD_COORDINATOR';

export interface ProjectTeamMember {
  id: string;
  project_id: string;
  staff_id: string;
  role_in_project: ProjectTeamRole;
  effort_pct: number;
  from_on: string | null;
  to_on: string | null;
  active: boolean;
}

export interface ProjectSanctionedPosition {
  id: string;
  project_id: string;
  position_code: string;
  sanctioned_count: number;
  monthly_emoluments: number | null;
  valid_from: string | null;
  valid_to: string | null;
  sanction_ref: string | null;
}

export interface ProjectWorkPackage {
  id: string;
  project_id: string;
  wp_code: string;
  title: string;
  lead_staff_id: string | null;
  start_date: string | null;
  end_date: string | null;
  weight_pct: number;
  status: 'PLANNED' | 'ACTIVE' | 'COMPLETED' | 'ON_HOLD';
}

export interface ProjectTask {
  id: string;
  project_id: string;
  work_package_id: string | null;
  milestone_id: string | null;
  title: string;
  assignee_staff_id: string | null;
  assignee_person_id: string | null;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status: 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'REVIEW' | 'DONE';
  progress_pct: number;
  start_date: string | null;
  due_date: string | null;
  notes: string;
}

export interface ProjectDeliverable {
  id: string;
  project_id: string;
  milestone_id: string | null;
  title: string;
  deliverable_type: 'REPORT' | 'PROTOTYPE' | 'SOFTWARE' | 'DATASET' | 'SAMPLE' | 'TEST_REPORT' | 'PATENT_DRAFT' | 'TRAINING';
  due_date: string | null;
  status: 'PLANNED' | 'DRAFT' | 'SUBMITTED' | 'CLIENT_ACCEPTED' | 'REJECTED';
  signoff_ref: string | null;
  signed_off_on: string | null;
  remarks: string;
}

export interface ProjectRisk {
  id: string;
  project_id: string;
  kind: 'RISK' | 'ISSUE';
  title: string;
  category: 'TECHNICAL' | 'FINANCIAL' | 'PROCUREMENT' | 'MANPOWER' | 'REGULATORY' | 'CLIENT';
  likelihood: number;
  impact: number;
  mitigation_plan: string;
  owner_staff_id: string | null;
  status: 'OPEN' | 'MITIGATING' | 'ESCALATED' | 'CLOSED';
  due_on: string | null;
}

export interface ProjectCommitment {
  id: string;
  project_id: string;
  fiscal_year: string;
  head: string;
  indent_or_po_no: string;
  vendor_name: string;
  description: string;
  committed_amount: number;
  settled_amount: number;
  status: 'INDENTED' | 'PO_ISSUED' | 'PARTIALLY_PAID' | 'SETTLED' | 'CANCELLED';
  linked_equipment_id: string | null;
}

export interface UcHeadRow {
  head: string;
  sanctioned: number;
  spent: number;
}

export interface ProjectUcSe {
  id: string;
  project_id: string;
  fiscal_year: string;
  kind: 'GFR_12A' | 'GFR_12C' | 'SE_ANNUAL' | 'SE_FINAL';
  opening_balance: number;
  grants_received: number;
  interest_earned: number;
  total_available: number;
  expenditure: number;
  unspent_refunded: number;
  closing_balance: number;
  head_breakdown: UcHeadRow[];
  status: 'DRAFT' | 'PME_VERIFIED' | 'FINANCE_VERIFIED' | 'DIRECTOR_SIGNED' | 'SENT_TO_SPONSOR';
  verification_code: string | null;
  notes: string;
  pme_verified_at: string | null;
  finance_verified_at: string | null;
  director_signed_at: string | null;
  sent_at: string | null;
}

// ── Team & Sanctioned Positions ──
export async function fetchProjectTeam(projectId: string): Promise<ProjectTeamMember[]> {
  if (!supabase) return [];
  const { data, error } = await sb()
    .from('project_team_members')
    .select('id, project_id, staff_id, role_in_project, effort_pct, from_on, to_on, active')
    .eq('project_id', projectId)
    .order('role_in_project');
  if (error) throw error;
  return (data ?? []) as ProjectTeamMember[];
}

export async function saveProjectTeamMember(input: {
  project_id: string; staff_id: string; role_in_project: ProjectTeamRole;
  effort_pct: number; from_on?: string | null; to_on?: string | null; active?: boolean;
}): Promise<string> {
  const { data, error } = await sb().rpc('project_team_member_save', {
    p_project_id: input.project_id,
    p_staff_id: input.staff_id,
    p_role: input.role_in_project,
    p_effort_pct: input.effort_pct,
    p_from_on: input.from_on || null,
    p_to_on: input.to_on || null,
    p_active: input.active ?? true,
  });
  if (error) throw error;
  return String(data);
}

export async function removeProjectTeamMember(id: string): Promise<void> {
  const { error } = await sb().rpc('project_team_member_remove', { p_id: id });
  if (error) throw error;
}

export async function fetchSanctionedPositions(projectId: string): Promise<ProjectSanctionedPosition[]> {
  if (!supabase) return [];
  const { data, error } = await sb()
    .from('project_sanctioned_positions')
    .select('id, project_id, position_code, sanctioned_count, monthly_emoluments, valid_from, valid_to, sanction_ref')
    .eq('project_id', projectId)
    .order('position_code');
  if (error) throw error;
  return (data ?? []).map((r) => ({
    ...r,
    sanctioned_count: Number(r.sanctioned_count),
    monthly_emoluments: r.monthly_emoluments != null ? Number(r.monthly_emoluments) : null,
  })) as ProjectSanctionedPosition[];
}

export async function saveSanctionedPosition(input: {
  project_id: string; position_code: string; sanctioned_count: number;
  monthly_emoluments?: number | null; valid_from?: string | null; valid_to?: string | null; sanction_ref?: string | null;
}): Promise<string> {
  const { data, error } = await sb().rpc('project_sanctioned_position_save', {
    p_project_id: input.project_id,
    p_position_code: input.position_code,
    p_sanctioned_count: input.sanctioned_count,
    p_monthly_emoluments: input.monthly_emoluments ?? null,
    p_valid_from: input.valid_from || null,
    p_valid_to: input.valid_to || null,
    p_sanction_ref: input.sanction_ref || null,
  });
  if (error) throw error;
  return String(data);
}

// ── WBS, Tasks & Deliverables ──
export async function fetchProjectWorkPackages(projectId: string): Promise<ProjectWorkPackage[]> {
  if (!supabase) return [];
  const { data, error } = await sb()
    .from('project_work_packages')
    .select('*')
    .eq('project_id', projectId)
    .order('wp_code');
  if (error) throw error;
  return (data ?? []) as ProjectWorkPackage[];
}

export async function saveProjectWorkPackage(input: {
  id?: string | null; project_id: string; wp_code: string; title: string;
  lead_staff_id?: string | null; start_date?: string | null; end_date?: string | null;
  weight_pct?: number; status?: string;
}): Promise<string> {
  const { data, error } = await sb().rpc('project_wp_save', {
    p_id: input.id ?? null,
    p_project_id: input.project_id,
    p_wp_code: input.wp_code,
    p_title: input.title,
    p_lead_staff_id: input.lead_staff_id || null,
    p_start_date: input.start_date || null,
    p_end_date: input.end_date || null,
    p_weight_pct: input.weight_pct ?? 0,
    p_status: input.status ?? 'PLANNED',
  });
  if (error) throw error;
  return String(data);
}

export async function fetchProjectTasks(projectId: string): Promise<ProjectTask[]> {
  if (!supabase) return [];
  const { data, error } = await sb()
    .from('project_tasks')
    .select('*')
    .eq('project_id', projectId)
    .order('due_date', { ascending: true, nullsFirst: false });
  if (error) throw error;
  return (data ?? []) as ProjectTask[];
}

export async function saveProjectTask(input: {
  id?: string | null; project_id: string; title: string;
  work_package_id?: string | null; milestone_id?: string | null;
  assignee_staff_id?: string | null; priority?: string; status?: string;
  progress_pct?: number; start_date?: string | null; due_date?: string | null; notes?: string;
}): Promise<string> {
  const { data, error } = await sb().rpc('project_task_save', {
    p_id: input.id ?? null,
    p_project_id: input.project_id,
    p_title: input.title,
    p_work_package_id: input.work_package_id || null,
    p_milestone_id: input.milestone_id || null,
    p_assignee_staff_id: input.assignee_staff_id || null,
    p_assignee_person_id: null,
    p_priority: input.priority ?? 'MEDIUM',
    p_status: input.status ?? 'TODO',
    p_progress_pct: input.progress_pct ?? 0,
    p_start_date: input.start_date || null,
    p_due_date: input.due_date || null,
    p_notes: input.notes ?? '',
  });
  if (error) throw error;
  return String(data);
}

export async function setProjectTaskProgress(taskId: string, status: string, progressPct: number, notes?: string): Promise<void> {
  const { error } = await sb().rpc('project_task_set_progress', {
    p_task_id: taskId,
    p_status: status,
    p_progress_pct: progressPct,
    p_notes: notes ?? null,
  });
  if (error) throw error;
}

export async function fetchProjectDeliverables(projectId: string): Promise<ProjectDeliverable[]> {
  if (!supabase) return [];
  const { data, error } = await sb()
    .from('project_deliverables')
    .select('*')
    .eq('project_id', projectId)
    .order('due_date', { ascending: true, nullsFirst: false });
  if (error) throw error;
  return (data ?? []) as ProjectDeliverable[];
}

export async function saveProjectDeliverable(input: {
  id?: string | null; project_id: string; title: string; deliverable_type: string;
  milestone_id?: string | null; due_date?: string | null; status?: string; remarks?: string;
}): Promise<string> {
  const { data, error } = await sb().rpc('project_deliverable_save', {
    p_id: input.id ?? null,
    p_project_id: input.project_id,
    p_title: input.title,
    p_deliverable_type: input.deliverable_type,
    p_milestone_id: input.milestone_id || null,
    p_due_date: input.due_date || null,
    p_status: input.status ?? 'PLANNED',
    p_remarks: input.remarks ?? '',
  });
  if (error) throw error;
  return String(data);
}

export async function decideProjectDeliverable(
  id: string, status: 'CLIENT_ACCEPTED' | 'REJECTED', signoffRef?: string, remarks?: string,
): Promise<void> {
  const { error } = await sb().rpc('project_deliverable_decide', {
    p_id: id,
    p_status: status,
    p_signoff_ref: signoffRef || null,
    p_signed_off_on: null,
    p_remarks: remarks || null,
  });
  if (error) throw error;
}

// ── Risks & Issues ──
export async function fetchProjectRisks(projectId: string): Promise<ProjectRisk[]> {
  if (!supabase) return [];
  const { data, error } = await sb()
    .from('project_risks')
    .select('*')
    .eq('project_id', projectId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as ProjectRisk[];
}

export async function saveProjectRisk(input: {
  id?: string | null; project_id: string; kind: 'RISK' | 'ISSUE'; title: string;
  category: string; likelihood: number; impact: number; mitigation_plan?: string;
  owner_staff_id?: string | null; due_on?: string | null;
}): Promise<string> {
  const { data, error } = await sb().rpc('project_risk_save', {
    p_id: input.id ?? null,
    p_project_id: input.project_id,
    p_kind: input.kind,
    p_title: input.title,
    p_category: input.category,
    p_likelihood: input.likelihood,
    p_impact: input.impact,
    p_mitigation_plan: input.mitigation_plan ?? '',
    p_owner_staff_id: input.owner_staff_id || null,
    p_due_on: input.due_on || null,
  });
  if (error) throw error;
  return String(data);
}

export async function setProjectRiskStatus(id: string, status: string, mitigationPlan?: string): Promise<void> {
  const { error } = await sb().rpc('project_risk_set_status', {
    p_id: id,
    p_status: status,
    p_mitigation_plan: mitigationPlan ?? null,
  });
  if (error) throw error;
}

// ── Commitments ──
export async function fetchProjectCommitments(projectId: string): Promise<ProjectCommitment[]> {
  if (!supabase) return [];
  const { data, error } = await sb()
    .from('project_commitments')
    .select('*')
    .eq('project_id', projectId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map((r) => ({
    ...r,
    committed_amount: Number(r.committed_amount),
    settled_amount: Number(r.settled_amount),
  })) as ProjectCommitment[];
}

export async function saveProjectCommitment(input: {
  id?: string | null; project_id: string; fiscal_year: string; head: string;
  indent_or_po_no: string; vendor_name?: string; description?: string;
  committed_amount: number; status?: string; linked_equipment_id?: string | null;
}): Promise<string> {
  const { data, error } = await sb().rpc('project_commitment_save', {
    p_id: input.id ?? null,
    p_project_id: input.project_id,
    p_fiscal_year: input.fiscal_year,
    p_head: input.head,
    p_indent_or_po_no: input.indent_or_po_no,
    p_vendor_name: input.vendor_name ?? '',
    p_description: input.description ?? '',
    p_committed_amount: input.committed_amount,
    p_status: input.status ?? 'INDENTED',
    p_linked_equipment_id: input.linked_equipment_id || null,
  });
  if (error) throw error;
  return String(data);
}

export async function settleProjectCommitment(id: string, additionalSettled: number): Promise<void> {
  const { error } = await sb().rpc('project_commitment_settle', {
    p_id: id,
    p_additional_settled: additionalSettled,
  });
  if (error) throw error;
}

export async function cancelProjectCommitment(id: string, reason: string): Promise<void> {
  const { error } = await sb().rpc('project_commitment_cancel', {
    p_id: id,
    p_reason: reason,
  });
  if (error) throw error;
}

// ── UC / SE ──
function mapUcSeRow(r: Record<string, unknown>): ProjectUcSe {
  return {
    ...(r as unknown as ProjectUcSe),
    opening_balance: Number(r.opening_balance),
    grants_received: Number(r.grants_received),
    interest_earned: Number(r.interest_earned),
    total_available: Number(r.total_available),
    expenditure: Number(r.expenditure),
    unspent_refunded: Number(r.unspent_refunded),
    closing_balance: Number(r.closing_balance),
    head_breakdown: Array.isArray(r.head_breakdown) ? (r.head_breakdown as UcHeadRow[]) : [],
  };
}

export async function fetchProjectUcSe(projectId: string): Promise<ProjectUcSe[]> {
  if (!supabase) return [];
  const { data, error } = await sb()
    .from('project_uc_se')
    .select('*')
    .eq('project_id', projectId)
    .order('fiscal_year', { ascending: false });
  if (error) throw error;
  return (data ?? []).map((r) => mapUcSeRow(r as Record<string, unknown>));
}

export async function fetchAllUcSe(statuses?: ProjectUcSe['status'][]): Promise<ProjectUcSe[]> {
  if (!supabase) return [];
  let q = sb().from('project_uc_se').select('*').order('updated_at', { ascending: false });
  if (statuses && statuses.length > 0) q = q.in('status', statuses);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []).map((r) => mapUcSeRow(r as Record<string, unknown>));
}

export async function generateProjectUcSe(input: {
  project_id: string; fiscal_year: string; kind: ProjectUcSe['kind'];
  interest_earned?: number; unspent_refunded?: number; notes?: string;
}): Promise<string> {
  const { data, error } = await sb().rpc('project_uc_generate', {
    p_project_id: input.project_id,
    p_fiscal_year: input.fiscal_year,
    p_kind: input.kind,
    p_interest_earned: input.interest_earned ?? 0,
    p_unspent_refunded: input.unspent_refunded ?? 0,
    p_notes: input.notes ?? '',
  });
  if (error) throw error;
  return String(data);
}

export async function advanceProjectUcSe(
  id: string, action: 'PME_VERIFY' | 'FINANCE_VERIFY' | 'DIRECTOR_SIGN' | 'MARK_SENT' | 'RETURN', notes = '',
): Promise<void> {
  const { error } = await sb().rpc('project_uc_advance', {
    p_id: id,
    p_action: action,
    p_notes: notes,
  });
  if (error) throw error;
}
