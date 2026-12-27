import { supabase } from '../../utils/supabaseClient';

function sb() {
  if (!supabase) throw new Error('Database not configured');
  return supabase;
}

export type BdServiceKind = 'CNP' | 'TSP';
export type BdServiceStatus =
  | 'INTAKE' | 'COSTED' | 'QUOTED' | 'WORK_ORDER_ISSUED'
  | 'IN_PROGRESS' | 'REPORT_DELIVERED' | 'INVOICED' | 'PAID' | 'CLOSED' | 'CANCELLED';
export type BdCostItemKind =
  | 'MANPOWER' | 'EQUIPMENT' | 'CONSUMABLES' | 'TRAVEL'
  | 'TESTING_SAMPLE' | 'EXTERNAL_LAB' | 'OTHER';

export interface BdServiceRequest {
  id: string;
  request_code: string | null;
  service_kind: BdServiceKind;
  title: string;
  organization_id: string | null;
  client_name: string;
  division_code: string;
  lead_staff_id: string | null;
  project_id: string | null;
  scope: string;
  status: BdServiceStatus;
  direct_cost_inr: number;
  overhead_pct: number;
  overhead_inr: number;
  subtotal_inr: number;
  gst_pct: number;
  gst_inr: number;
  total_inr: number;
  quote_valid_until: string | null;
  work_order_ref: string | null;
  work_order_date: string | null;
  report_delivered_on: string | null;
  invoice_ref: string | null;
  payment_ref: string | null;
  paid_amount_inr: number | null;
  payment_confirmed_at: string | null;
}

export interface BdServiceCostItem {
  id: string;
  service_request_id: string;
  item_kind: BdCostItemKind;
  description: string;
  quantity: number;
  unit: string;
  unit_rate_inr: number;
  amount_inr: number;
  equipment_id: string | null;
}

export type BdExclusivity = 'EXCLUSIVE' | 'NON_EXCLUSIVE' | 'CO_EXCLUSIVE';
export type BdMilestoneKind = 'UPFRONT' | 'MILESTONE' | 'ROYALTY' | 'ANNUAL_MINIMUM' | 'RENEWAL';
export type BdMilestoneStatus = 'DUE' | 'INVOICED' | 'RECEIVED' | 'WAIVED' | 'OVERDUE';

export interface BdTransferDetailed {
  id: string;
  technology_title: string;
  licensee: string;
  licensee_type: string;
  agreement_type: string;
  agreement_date: string | null;
  value_lakhs: number | null;
  status: string;
  division_code: string | null;
  technology_id: string | null;
  organization_id: string | null;
  exclusivity: BdExclusivity;
  territory: string;
  upfront_fee_inr: number | null;
  royalty_pct: number | null;
  license_term_years: number | null;
}

export interface BdTransferMilestone {
  id: string;
  transfer_id: string;
  milestone_kind: BdMilestoneKind;
  title: string;
  due_date: string | null;
  expected_amount_inr: number;
  received_amount_inr: number;
  received_on: string | null;
  payment_ref: string | null;
  status: BdMilestoneStatus;
  confirmed_at: string | null;
}

export type BdRevenueSourceKind = 'LICENSING' | 'CONSULTANCY' | 'TESTING';
export type BdDistributionStatus = 'DRAFT' | 'BD_VERIFIED' | 'FINANCE_APPROVED' | 'DIRECTOR_APPROVED' | 'DISBURSED';

export interface BdRevenueDistribution {
  id: string;
  source_kind: BdRevenueSourceKind;
  transfer_id: string | null;
  transfer_milestone_id: string | null;
  service_request_id: string | null;
  fiscal_year: string;
  gross_receipt_inr: number;
  deductions_inr: number;
  distributable_inr: number;
  rule_snapshot: {
    rule_key?: string;
    source_kind?: string;
    lab_pct?: number;
    csir_hq_pct?: number;
    team_pool_pct?: number;
  };
  lab_share_inr: number;
  csir_hq_share_inr: number;
  team_pool_inr: number;
  status: BdDistributionStatus;
  disbursement_ref: string | null;
  remarks: string | null;
  created_at: string;
}

export interface BdRevenueBeneficiary {
  id: string;
  distribution_id: string;
  staff_id: string | null;
  beneficiary_name: string;
  role_label: string;
  share_pct: number;
  amount_inr: number;
}

export type IpKind = 'Patent' | 'Copyright' | 'Design' | 'Trademark' | 'TradeSecret';
export type IdfStatus = 'DRAFT' | 'SUBMITTED' | 'BD_SCREENING' | 'IP_COMMITTEE_APPROVED' | 'FILED' | 'REJECTED';

export interface IpDisclosure {
  id: string;
  idf_code: string | null;
  title: string;
  summary: string;
  division_code: string;
  project_id: string | null;
  lead_inventor_staff_id: string | null;
  co_inventors: string[];
  ip_kind: IpKind;
  prior_art_notes: string;
  commercial_potential: string;
  status: IdfStatus;
  linked_ip_id: string | null;
  decision_notes: string | null;
  created_at: string;
}

export type IpEventKind =
  | 'PROVISIONAL_FILED' | 'COMPLETE_FILED' | 'PCT_FILED' | 'PUBLISHED'
  | 'FER_ISSUED' | 'FER_REPLIED' | 'HEARING' | 'GRANTED' | 'REFUSED' | 'ABANDONED' | 'ASSIGNMENT';

export interface IpProsecutionEvent {
  id: string;
  ip_id: string;
  event_kind: IpEventKind;
  jurisdiction: string;
  application_no: string | null;
  event_date: string;
  due_date: string | null;
  attorney_ref: string | null;
  notes: string;
}

export type IpAnnuityStatus = 'UPCOMING' | 'DUE' | 'PAID' | 'WAIVED' | 'LAPSED';

export interface IpAnnuity {
  id: string;
  ip_id: string;
  jurisdiction: string;
  annuity_year: number;
  due_date: string;
  fee_inr: number;
  status: IpAnnuityStatus;
  paid_on: string | null;
  payment_ref: string | null;
  notes: string;
}

// ── Consultancy & Testing (CNP / TSP) ───────────────────────────────────────

export async function fetchServiceRequests(): Promise<BdServiceRequest[]> {
  if (!supabase) return [];
  const { data, error } = await sb()
    .from('bd_service_requests')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map((r) => ({
    ...(r as BdServiceRequest),
    direct_cost_inr: Number(r.direct_cost_inr ?? 0),
    overhead_pct: Number(r.overhead_pct ?? 0),
    overhead_inr: Number(r.overhead_inr ?? 0),
    subtotal_inr: Number(r.subtotal_inr ?? 0),
    gst_pct: Number(r.gst_pct ?? 0),
    gst_inr: Number(r.gst_inr ?? 0),
    total_inr: Number(r.total_inr ?? 0),
    paid_amount_inr: r.paid_amount_inr != null ? Number(r.paid_amount_inr) : null,
  }));
}

export async function fetchServiceCostItems(serviceRequestId: string): Promise<BdServiceCostItem[]> {
  if (!supabase) return [];
  const { data, error } = await sb()
    .from('bd_service_cost_items')
    .select('*')
    .eq('service_request_id', serviceRequestId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []).map((r) => ({
    ...(r as BdServiceCostItem),
    quantity: Number(r.quantity ?? 0),
    unit_rate_inr: Number(r.unit_rate_inr ?? 0),
    amount_inr: Number(r.amount_inr ?? 0),
  }));
}

export async function saveServiceRequest(input: {
  id?: string | null;
  service_kind: BdServiceKind;
  title: string;
  client_name: string;
  division_code: string;
  organization_id?: string | null;
  lead_staff_id?: string | null;
  project_id?: string | null;
  scope?: string;
  overhead_pct?: number | null;
  gst_pct?: number | null;
  quote_valid_until?: string | null;
}): Promise<string> {
  const { data, error } = await sb().rpc('bd_service_request_save', {
    p_id: input.id ?? null,
    p_service_kind: input.service_kind,
    p_title: input.title,
    p_client_name: input.client_name,
    p_division_code: input.division_code,
    p_organization_id: input.organization_id ?? null,
    p_lead_staff_id: input.lead_staff_id ?? null,
    p_project_id: input.project_id ?? null,
    p_scope: input.scope ?? '',
    p_overhead_pct: input.overhead_pct ?? null,
    p_gst_pct: input.gst_pct ?? null,
    p_quote_valid_until: input.quote_valid_until ?? null,
  });
  if (error) throw error;
  return String(data);
}

export async function saveServiceCostItem(input: {
  id?: string | null;
  service_request_id: string;
  item_kind: BdCostItemKind;
  description: string;
  quantity: number;
  unit?: string;
  unit_rate_inr: number;
  equipment_id?: string | null;
}): Promise<string> {
  const { data, error } = await sb().rpc('bd_service_cost_item_save', {
    p_id: input.id ?? null,
    p_service_request_id: input.service_request_id,
    p_item_kind: input.item_kind,
    p_description: input.description,
    p_quantity: input.quantity,
    p_unit: input.unit ?? 'unit',
    p_unit_rate_inr: input.unit_rate_inr,
    p_equipment_id: input.equipment_id ?? null,
  });
  if (error) throw error;
  return String(data);
}

export async function deleteServiceCostItem(itemId: string): Promise<void> {
  const { error } = await sb().rpc('bd_service_cost_item_delete', { p_item_id: itemId });
  if (error) throw error;
}

export async function transitionServiceRequest(input: {
  service_id: string;
  status: BdServiceStatus;
  ref?: string | null;
  date?: string | null;
  paid_amount_inr?: number | null;
}): Promise<void> {
  const { error } = await sb().rpc('bd_service_transition', {
    p_service_id: input.service_id,
    p_status: input.status,
    p_ref: input.ref ?? null,
    p_date: input.date ?? null,
    p_paid_amount_inr: input.paid_amount_inr ?? null,
  });
  if (error) throw error;
}

// ── Tech Transfer Terms, Milestones & Revenue Sharing ───────────────────────

export async function fetchTechTransfersDetailed(): Promise<BdTransferDetailed[]> {
  if (!supabase) return [];
  const { data, error } = await sb()
    .from('tech_transfers')
    .select('id, technology_title, licensee, licensee_type, agreement_type, agreement_date, value_lakhs, status, division_code, technology_id, organization_id, exclusivity, territory, upfront_fee_inr, royalty_pct, license_term_years')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map((r) => ({
    ...(r as BdTransferDetailed),
    value_lakhs: r.value_lakhs != null ? Number(r.value_lakhs) : null,
    upfront_fee_inr: r.upfront_fee_inr != null ? Number(r.upfront_fee_inr) : null,
    royalty_pct: r.royalty_pct != null ? Number(r.royalty_pct) : null,
    license_term_years: r.license_term_years != null ? Number(r.license_term_years) : null,
    exclusivity: (r.exclusivity ?? 'NON_EXCLUSIVE') as BdExclusivity,
    territory: String(r.territory ?? 'India'),
  }));
}

export async function createTechTransfer(input: {
  technology_title: string;
  licensee: string;
  licensee_type: string;
  agreement_type: string;
  agreement_date?: string | null;
  value_lakhs?: number | null;
  status?: string;
  division_code?: string | null;
  organization_id?: string | null;
  technology_id?: string | null;
  exclusivity?: BdExclusivity;
  territory?: string;
  royalty_pct?: number | null;
  license_term_years?: number | null;
}): Promise<string> {
  const { data, error } = await sb()
    .from('tech_transfers')
    .insert({
      technology_title: input.technology_title.trim(),
      licensee: input.licensee.trim(),
      licensee_type: input.licensee_type,
      agreement_type: input.agreement_type,
      agreement_date: input.agreement_date || null,
      value_lakhs: input.value_lakhs ?? null,
      status: input.status ?? 'Signed',
      division_code: input.division_code || null,
      organization_id: input.organization_id || null,
      technology_id: input.technology_id || null,
      exclusivity: input.exclusivity ?? 'NON_EXCLUSIVE',
      territory: (input.territory ?? 'India').trim() || 'India',
      royalty_pct: input.royalty_pct ?? null,
      license_term_years: input.license_term_years ?? null,
    })
    .select('id')
    .single();
  if (error) throw error;
  return String((data as { id: string }).id);
}

export async function updateTransferTerms(input: {
  transfer_id: string;
  technology_id?: string | null;
  organization_id?: string | null;
  exclusivity?: BdExclusivity;
  territory?: string;
  upfront_fee_inr?: number | null;
  royalty_pct?: number | null;
  license_term_years?: number | null;
  status?: string | null;
}): Promise<void> {
  const { error } = await sb().rpc('bd_transfer_update_terms', {
    p_transfer_id: input.transfer_id,
    p_technology_id: input.technology_id ?? null,
    p_organization_id: input.organization_id ?? null,
    p_exclusivity: input.exclusivity ?? 'NON_EXCLUSIVE',
    p_territory: input.territory ?? 'India',
    p_upfront_fee_inr: input.upfront_fee_inr ?? null,
    p_royalty_pct: input.royalty_pct ?? null,
    p_license_term_years: input.license_term_years ?? null,
    p_status: input.status ?? null,
  });
  if (error) throw error;
}

export async function fetchTransferMilestones(transferId?: string): Promise<BdTransferMilestone[]> {
  if (!supabase) return [];
  let q = sb().from('bd_transfer_milestones').select('*').order('due_date', { ascending: true });
  if (transferId) q = q.eq('transfer_id', transferId);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []).map((r) => ({
    ...(r as BdTransferMilestone),
    expected_amount_inr: Number(r.expected_amount_inr ?? 0),
    received_amount_inr: Number(r.received_amount_inr ?? 0),
  }));
}

export async function saveTransferMilestone(input: {
  id?: string | null;
  transfer_id: string;
  milestone_kind: BdMilestoneKind;
  title: string;
  due_date?: string | null;
  expected_amount_inr: number;
}): Promise<string> {
  const { data, error } = await sb().rpc('bd_transfer_milestone_save', {
    p_id: input.id ?? null,
    p_transfer_id: input.transfer_id,
    p_milestone_kind: input.milestone_kind,
    p_title: input.title,
    p_due_date: input.due_date ?? null,
    p_expected_amount_inr: input.expected_amount_inr,
  });
  if (error) throw error;
  return String(data);
}

export async function recordMilestoneReceipt(input: {
  milestone_id: string;
  received_amount_inr: number;
  received_on?: string | null;
  payment_ref?: string | null;
}): Promise<void> {
  const { error } = await sb().rpc('bd_transfer_milestone_record_receipt', {
    p_milestone_id: input.milestone_id,
    p_received_amount_inr: input.received_amount_inr,
    p_received_on: input.received_on ?? null,
    p_payment_ref: input.payment_ref ?? null,
  });
  if (error) throw error;
}

export async function fetchRevenueDistributions(): Promise<BdRevenueDistribution[]> {
  if (!supabase) return [];
  const { data, error } = await sb()
    .from('bd_revenue_distributions')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map((r) => ({
    ...(r as BdRevenueDistribution),
    gross_receipt_inr: Number(r.gross_receipt_inr ?? 0),
    deductions_inr: Number(r.deductions_inr ?? 0),
    distributable_inr: Number(r.distributable_inr ?? 0),
    lab_share_inr: Number(r.lab_share_inr ?? 0),
    csir_hq_share_inr: Number(r.csir_hq_share_inr ?? 0),
    team_pool_inr: Number(r.team_pool_inr ?? 0),
  }));
}

export async function fetchRevenueBeneficiaries(distributionId: string): Promise<BdRevenueBeneficiary[]> {
  if (!supabase) return [];
  const { data, error } = await sb()
    .from('bd_revenue_beneficiaries')
    .select('*')
    .eq('distribution_id', distributionId)
    .order('share_pct', { ascending: false });
  if (error) throw error;
  return (data ?? []).map((r) => ({
    ...(r as BdRevenueBeneficiary),
    share_pct: Number(r.share_pct ?? 0),
    amount_inr: Number(r.amount_inr ?? 0),
  }));
}

export async function createRevenueDistribution(input: {
  source_kind: BdRevenueSourceKind;
  fiscal_year: string;
  gross_receipt_inr: number;
  deductions_inr?: number;
  transfer_id?: string | null;
  transfer_milestone_id?: string | null;
  service_request_id?: string | null;
  remarks?: string | null;
}): Promise<string> {
  const { data, error } = await sb().rpc('bd_revenue_distribution_create', {
    p_source_kind: input.source_kind,
    p_fiscal_year: input.fiscal_year,
    p_gross_receipt_inr: input.gross_receipt_inr,
    p_deductions_inr: input.deductions_inr ?? 0,
    p_transfer_id: input.transfer_id ?? null,
    p_transfer_milestone_id: input.transfer_milestone_id ?? null,
    p_service_request_id: input.service_request_id ?? null,
    p_remarks: input.remarks ?? null,
  });
  if (error) throw error;
  return String(data);
}

export async function setRevenueBeneficiaries(
  distributionId: string,
  items: { staff_id?: string | null; beneficiary_name: string; role_label?: string; share_pct: number }[],
): Promise<void> {
  const { error } = await sb().rpc('bd_revenue_beneficiaries_set', {
    p_distribution_id: distributionId,
    p_items: items,
  });
  if (error) throw error;
}

export async function advanceRevenueDistribution(
  distributionId: string,
  action: 'BD_VERIFY' | 'FINANCE_APPROVE' | 'DIRECTOR_APPROVE' | 'DISBURSE',
  ref?: string | null,
): Promise<void> {
  const { error } = await sb().rpc('bd_revenue_distribution_advance', {
    p_distribution_id: distributionId,
    p_action: action,
    p_ref: ref ?? null,
  });
  if (error) throw error;
}

// ── IP Disclosures, Prosecution Events & Patent Annuities ───────────────────

export async function fetchIpDisclosures(): Promise<IpDisclosure[]> {
  if (!supabase) return [];
  const { data, error } = await sb()
    .from('ip_disclosures')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as IpDisclosure[];
}

export async function saveIpDisclosure(input: {
  id?: string | null;
  title: string;
  division_code: string;
  ip_kind?: IpKind;
  summary?: string;
  project_id?: string | null;
  lead_inventor_staff_id?: string | null;
  co_inventors?: string[];
  prior_art_notes?: string;
  commercial_potential?: string;
  submit?: boolean;
}): Promise<string> {
  const { data, error } = await sb().rpc('ip_disclosure_save', {
    p_id: input.id ?? null,
    p_title: input.title,
    p_division_code: input.division_code,
    p_ip_kind: input.ip_kind ?? 'Patent',
    p_summary: input.summary ?? '',
    p_project_id: input.project_id ?? null,
    p_lead_inventor_staff_id: input.lead_inventor_staff_id ?? null,
    p_co_inventors: input.co_inventors ?? [],
    p_prior_art_notes: input.prior_art_notes ?? '',
    p_commercial_potential: input.commercial_potential ?? '',
    p_submit: input.submit ?? false,
  });
  if (error) throw error;
  return String(data);
}

export async function reviewIpDisclosure(input: {
  idf_id: string;
  status: 'BD_SCREENING' | 'IP_COMMITTEE_APPROVED' | 'FILED' | 'REJECTED';
  decision_notes?: string | null;
  filing_date?: string | null;
}): Promise<string | null> {
  const { data, error } = await sb().rpc('ip_disclosure_review', {
    p_idf_id: input.idf_id,
    p_status: input.status,
    p_decision_notes: input.decision_notes ?? null,
    p_filing_date: input.filing_date ?? null,
  });
  if (error) throw error;
  return data ? String(data) : null;
}

export async function fetchIpProsecutionEvents(ipId: string): Promise<IpProsecutionEvent[]> {
  if (!supabase) return [];
  const { data, error } = await sb()
    .from('ip_prosecution_events')
    .select('*')
    .eq('ip_id', ipId)
    .order('event_date', { ascending: true });
  if (error) throw error;
  return (data ?? []) as IpProsecutionEvent[];
}

export async function addIpProsecutionEvent(input: {
  ip_id: string;
  event_kind: IpEventKind;
  jurisdiction?: string;
  application_no?: string | null;
  event_date: string;
  due_date?: string | null;
  attorney_ref?: string | null;
  notes?: string;
}): Promise<string> {
  const { data, error } = await sb().rpc('ip_prosecution_event_add', {
    p_ip_id: input.ip_id,
    p_event_kind: input.event_kind,
    p_jurisdiction: input.jurisdiction ?? 'IN',
    p_application_no: input.application_no ?? null,
    p_event_date: input.event_date,
    p_due_date: input.due_date ?? null,
    p_attorney_ref: input.attorney_ref ?? null,
    p_notes: input.notes ?? '',
  });
  if (error) throw error;
  return String(data);
}

export async function fetchIpAnnuities(): Promise<IpAnnuity[]> {
  if (!supabase) return [];
  const { data, error } = await sb()
    .from('ip_annuities')
    .select('*')
    .order('due_date', { ascending: true });
  if (error) throw error;
  return (data ?? []).map((r) => ({
    ...(r as IpAnnuity),
    annuity_year: Number(r.annuity_year ?? 0),
    fee_inr: Number(r.fee_inr ?? 0),
  }));
}

export async function saveIpAnnuity(input: {
  id?: string | null;
  ip_id: string;
  jurisdiction?: string;
  annuity_year: number;
  due_date: string;
  fee_inr: number;
  notes?: string;
}): Promise<string> {
  const { data, error } = await sb().rpc('ip_annuity_save', {
    p_id: input.id ?? null,
    p_ip_id: input.ip_id,
    p_jurisdiction: input.jurisdiction ?? 'IN',
    p_annuity_year: input.annuity_year,
    p_due_date: input.due_date,
    p_fee_inr: input.fee_inr,
    p_notes: input.notes ?? '',
  });
  if (error) throw error;
  return String(data);
}

export async function markIpAnnuityPaid(input: {
  annuity_id: string;
  paid_on?: string | null;
  payment_ref?: string | null;
  fee_inr?: number | null;
}): Promise<void> {
  const { error } = await sb().rpc('ip_annuity_mark_paid', {
    p_annuity_id: input.annuity_id,
    p_paid_on: input.paid_on ?? null,
    p_payment_ref: input.payment_ref ?? null,
    p_fee_inr: input.fee_inr ?? null,
  });
  if (error) throw error;
}

// ── External Cash Flow (ECF) Snapshot ───────────────────────────────────────

export interface BdEcfSummary {
  fiscal_year: string;
  service_quoted_inr: number;
  service_received_inr: number;
  licensing_received_inr: number;
  licensing_pipeline_inr: number;
  grant_receipts_fy_inr: number;
  total_ecf_received_inr: number;
  revenue_distributed_fy_inr: number;
  revenue_pending_approvals: number;
  pending_uc_finance: number;
  pending_service_payments: number;
  pending_milestone_receipts: number;
  open_idfs: number;
  annuities_due_90d: number;
}

export async function fetchBdEcfSummary(fy?: string | null): Promise<BdEcfSummary | null> {
  if (!supabase) return null;
  const { data, error } = await sb().rpc('bd_ecf_summary', { p_fy: fy ?? null });
  if (error) throw error;
  if (!data || typeof data !== 'object') return null;
  const r = data as Record<string, unknown>;
  return {
    fiscal_year: String(r.fiscal_year ?? ''),
    service_quoted_inr: Number(r.service_quoted_inr ?? 0),
    service_received_inr: Number(r.service_received_inr ?? 0),
    licensing_received_inr: Number(r.licensing_received_inr ?? 0),
    licensing_pipeline_inr: Number(r.licensing_pipeline_inr ?? 0),
    grant_receipts_fy_inr: Number(r.grant_receipts_fy_inr ?? 0),
    total_ecf_received_inr: Number(r.total_ecf_received_inr ?? 0),
    revenue_distributed_fy_inr: Number(r.revenue_distributed_fy_inr ?? 0),
    revenue_pending_approvals: Number(r.revenue_pending_approvals ?? 0),
    pending_uc_finance: Number(r.pending_uc_finance ?? 0),
    pending_service_payments: Number(r.pending_service_payments ?? 0),
    pending_milestone_receipts: Number(r.pending_milestone_receipts ?? 0),
    open_idfs: Number(r.open_idfs ?? 0),
    annuities_due_90d: Number(r.annuities_due_90d ?? 0),
  };
}
