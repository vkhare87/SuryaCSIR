import { supabase } from '../../utils/supabaseClient';

function sb() {
  if (!supabase) throw new Error('Database not configured');
  return supabase;
}

export type BdOrgType = 'INDUSTRY' | 'MSME' | 'STARTUP' | 'PSU' | 'GOVT_MINISTRY' | 'ACADEMIC' | 'INTERNATIONAL' | 'NGO';
export type BdOrgTier = 'STRATEGIC' | 'ACTIVE' | 'PROSPECT' | 'DORMANT';
export type BdDealKind = 'SSP' | 'CNP' | 'TSP' | 'CLP' | 'MOU' | 'NDA' | 'LICENSE' | 'JOINT_DEV' | 'GRANT';
export type BdAgreementKind = 'MOU' | 'NDA' | 'MTA' | 'MOA' | 'COLLABORATION';
export type BdMouWorkflowStatus = 'DRAFT' | 'BD_REVIEW' | 'LEGAL_REVIEW' | 'DIRECTOR_APPROVED' | 'SIGNED' | 'ACTIVE' | 'UNDER_RENEWAL' | 'EXPIRED' | 'TERMINATED';
export type BdCommercialStatus = 'R_AND_D' | 'READY_FOR_TRANSFER' | 'MARKETING' | 'LICENSED_NON_EXCLUSIVE' | 'LICENSED_EXCLUSIVE' | 'WITHDRAWN';

export interface BdOrganization {
  id: string;
  org_code: string | null;
  name: string;
  org_type: BdOrgType;
  sector: string;
  gstin: string | null;
  pan: string | null;
  website: string | null;
  city: string;
  state: string;
  country: string;
  tier: BdOrgTier;
  notes: string;
}

export interface BdContact {
  id: string;
  organization_id: string;
  full_name: string;
  designation: string;
  email: string;
  phone: string;
  is_primary: boolean;
  notes: string;
}

export interface BdDeal {
  id: string;
  partner_name: string;
  partner_type: string;
  division_code: string;
  organization_id: string | null;
  deal_kind: BdDealKind;
  stage: string;
  purpose: string;
  next_step: string;
  next_step_by: string;
  next_step_due: string | null;
  last_contact_on: string;
  estimated_value_inr: number | null;
  probability_pct: number;
  expected_close_date: string | null;
  converted_mou_id: string | null;
  converted_transfer_id: string | null;
  status: string;
}

export interface BdMou {
  id: string;
  mou_code: string | null;
  partner_name: string;
  partner_type: string;
  agreement_kind: BdAgreementKind;
  organization_id: string | null;
  purpose: string;
  signed_date: string | null;
  valid_until: string | null;
  status: string;
  workflow_status: BdMouWorkflowStatus;
  division_code: string | null;
  pi_staff_id: string | null;
  project_id: string | null;
  auto_renew: boolean;
  renewal_of_mou_id: string | null;
  remarks: string | null;
}

export interface MouObligation {
  id: string;
  mou_id: string;
  title: string;
  party: 'CSIR' | 'PARTNER' | 'JOINT';
  due_date: string | null;
  status: 'OPEN' | 'DONE' | 'OVERDUE';
  owner_staff_id: string | null;
}

export interface BdTechnology {
  id: string;
  tech_code: string | null;
  title: string;
  division_code: string;
  lead_staff_id: string | null;
  thrust_area: string;
  trl: number;
  trl_on: string;
  status: string;
  summary: string;
  application_sectors: string[];
  source_project_id: string | null;
  commercial_status: BdCommercialStatus;
  indicative_fee_inr: number | null;
}

// ── CRM ──
export async function fetchBdOrganizations(): Promise<BdOrganization[]> {
  if (!supabase) return [];
  const { data, error } = await sb().from('bd_organizations').select('*').order('name');
  if (error) throw error;
  return (data ?? []) as BdOrganization[];
}

export async function fetchBdContacts(orgId?: string): Promise<BdContact[]> {
  if (!supabase) return [];
  let q = sb().from('bd_contacts').select('*').order('is_primary', { ascending: false }).order('full_name');
  if (orgId) q = q.eq('organization_id', orgId);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as BdContact[];
}

export async function saveBdOrganization(input: {
  id?: string | null; name: string; org_type: BdOrgType; sector?: string;
  gstin?: string | null; pan?: string | null; website?: string | null;
  city?: string; state?: string; country?: string; tier?: BdOrgTier; notes?: string;
}): Promise<string> {
  const { data, error } = await sb().rpc('bd_organization_save', {
    p_id: input.id ?? null,
    p_name: input.name,
    p_org_type: input.org_type,
    p_sector: input.sector ?? '',
    p_gstin: input.gstin || null,
    p_pan: input.pan || null,
    p_website: input.website || null,
    p_city: input.city ?? '',
    p_state: input.state ?? '',
    p_country: input.country ?? 'India',
    p_tier: input.tier ?? 'PROSPECT',
    p_notes: input.notes ?? '',
  });
  if (error) throw error;
  return String(data);
}

export async function saveBdContact(input: {
  id?: string | null; organization_id: string; full_name: string; designation?: string;
  email?: string; phone?: string; is_primary?: boolean; notes?: string;
}): Promise<string> {
  const { data, error } = await sb().rpc('bd_contact_save', {
    p_id: input.id ?? null,
    p_organization_id: input.organization_id,
    p_full_name: input.full_name,
    p_designation: input.designation ?? '',
    p_email: input.email ?? '',
    p_phone: input.phone ?? '',
    p_is_primary: input.is_primary ?? false,
    p_notes: input.notes ?? '',
  });
  if (error) throw error;
  return String(data);
}

// ── Deal Pipeline ──
export async function fetchBdDeals(): Promise<BdDeal[]> {
  if (!supabase) return [];
  const { data, error } = await sb()
    .from('outside_threads')
    .select('id, partner_name, partner_type, division_code, organization_id, deal_kind, stage, purpose, next_step, next_step_by, next_step_due, last_contact_on, estimated_value_inr, probability_pct, expected_close_date, converted_mou_id, converted_transfer_id, status')
    .order('last_contact_on', { ascending: false });
  if (error) throw error;
  return (data ?? []).map((r) => ({
    ...r,
    estimated_value_inr: r.estimated_value_inr != null ? Number(r.estimated_value_inr) : null,
    probability_pct: Number(r.probability_pct ?? 30),
  })) as BdDeal[];
}

export async function saveBdDeal(input: {
  id?: string | null; partner_name: string; partner_type: string; division_code: string;
  organization_id?: string | null; deal_kind?: BdDealKind; estimated_value_inr?: number | null;
  probability_pct?: number; expected_close_date?: string | null; purpose?: string;
  next_step?: string; next_step_by?: string; next_step_due?: string | null;
}): Promise<string> {
  const { data, error } = await sb().rpc('bd_deal_save', {
    p_id: input.id ?? null,
    p_partner_name: input.partner_name,
    p_partner_type: input.partner_type,
    p_division_code: input.division_code,
    p_organization_id: input.organization_id || null,
    p_deal_kind: input.deal_kind ?? 'MOU',
    p_estimated_value_inr: input.estimated_value_inr ?? null,
    p_probability_pct: input.probability_pct ?? 30,
    p_expected_close_date: input.expected_close_date || null,
    p_purpose: input.purpose ?? '',
    p_next_step: input.next_step ?? '',
    p_next_step_by: input.next_step_by ?? 'US',
    p_next_step_due: input.next_step_due || null,
  });
  if (error) throw error;
  return String(data);
}

export async function advanceBdDealStage(deal: BdDeal, stage: string): Promise<void> {
  const { error } = await sb().rpc('outside_thread_update', {
    p_id: deal.id,
    p_stage: stage,
    p_next_step: deal.next_step,
    p_next_step_by: deal.next_step_by,
    p_due: deal.next_step_due,
  });
  if (error) throw error;
}

export async function convertDealToMou(threadId: string, agreementKind: BdAgreementKind = 'MOU'): Promise<string> {
  const { data, error } = await sb().rpc('bd_deal_convert_to_mou', {
    p_thread_id: threadId,
    p_agreement_kind: agreementKind,
  });
  if (error) throw error;
  return String(data);
}

export async function convertDealToTransfer(threadId: string, title: string, valueLakhs?: number | null): Promise<string> {
  const { data, error } = await sb().rpc('bd_deal_convert_to_transfer', {
    p_thread_id: threadId,
    p_technology_title: title,
    p_agreement_type: 'License',
    p_value_lakhs: valueLakhs ?? null,
  });
  if (error) throw error;
  return String(data);
}

// ── MoUs & Obligations ──
export async function fetchBdMous(): Promise<BdMou[]> {
  if (!supabase) return [];
  const { data, error } = await sb()
    .from('mous')
    .select('id, mou_code, partner_name, partner_type, agreement_kind, organization_id, purpose, signed_date, valid_until, status, workflow_status, division_code, pi_staff_id, project_id, auto_renew, renewal_of_mou_id, remarks')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as BdMou[];
}

export async function saveBdMou(input: {
  id?: string | null; partner_name: string; partner_type: string; agreement_kind: BdAgreementKind;
  organization_id?: string | null; purpose?: string; signed_date?: string | null; valid_until?: string | null;
  division_code?: string | null; pi_staff_id?: string | null; auto_renew?: boolean; remarks?: string | null;
}): Promise<string> {
  const { data, error } = await sb().rpc('bd_mou_save', {
    p_id: input.id ?? null,
    p_partner_name: input.partner_name,
    p_partner_type: input.partner_type,
    p_agreement_kind: input.agreement_kind,
    p_organization_id: input.organization_id || null,
    p_purpose: input.purpose ?? '',
    p_signed_date: input.signed_date || null,
    p_valid_until: input.valid_until || null,
    p_division_code: input.division_code || null,
    p_pi_staff_id: input.pi_staff_id || null,
    p_project_id: null,
    p_auto_renew: input.auto_renew ?? false,
    p_remarks: input.remarks || null,
    p_signed_document_id: null,
  });
  if (error) throw error;
  return String(data);
}

export async function transitionBdMou(mouId: string, status: BdMouWorkflowStatus): Promise<void> {
  const { error } = await sb().rpc('bd_mou_transition', {
    p_mou_id: mouId,
    p_workflow_status: status,
  });
  if (error) throw error;
}

export async function renewBdMou(mouId: string, newValidUntil: string, remarks?: string): Promise<string> {
  const { data, error } = await sb().rpc('bd_mou_renew', {
    p_mou_id: mouId,
    p_new_valid_until: newValidUntil,
    p_remarks: remarks || null,
  });
  if (error) throw error;
  return String(data);
}

export async function fetchMouObligations(): Promise<MouObligation[]> {
  if (!supabase) return [];
  const { data, error } = await sb().from('mou_obligations').select('*').order('due_date', { ascending: true, nullsFirst: false });
  if (error) throw error;
  return (data ?? []) as MouObligation[];
}

export async function saveMouObligation(input: {
  mou_id: string; title: string; party: 'CSIR' | 'PARTNER' | 'JOINT'; due_date?: string | null;
}): Promise<string> {
  const { data, error } = await sb().rpc('bd_mou_obligation_save', {
    p_id: null,
    p_mou_id: input.mou_id,
    p_title: input.title,
    p_party: input.party,
    p_due_date: input.due_date || null,
    p_owner_staff_id: null,
  });
  if (error) throw error;
  return String(data);
}

export async function toggleMouObligation(id: string, status: 'OPEN' | 'DONE'): Promise<void> {
  const { error } = await sb().rpc('bd_mou_obligation_toggle', { p_id: id, p_status: status });
  if (error) throw error;
}

// ── Technology Catalog ──
export async function fetchBdTechnologies(): Promise<BdTechnology[]> {
  if (!supabase) return [];
  const { data, error } = await sb()
    .from('technologies')
    .select('id, tech_code, title, division_code, lead_staff_id, thrust_area, trl, trl_on, status, summary, application_sectors, source_project_id, commercial_status, indicative_fee_inr')
    .order('trl', { ascending: false })
    .order('title');
  if (error) throw error;
  return (data ?? []).map((r) => ({
    ...r,
    application_sectors: Array.isArray(r.application_sectors) ? (r.application_sectors as string[]) : [],
    indicative_fee_inr: r.indicative_fee_inr != null ? Number(r.indicative_fee_inr) : null,
  })) as BdTechnology[];
}

export async function saveBdTechnology(input: {
  id?: string | null; title: string; division_code: string; lead_staff_id?: string | null;
  thrust_area?: string; trl: number; summary?: string; application_sectors?: string[];
  source_project_id?: string | null; commercial_status: BdCommercialStatus; indicative_fee_inr?: number | null;
}): Promise<string> {
  const { data, error } = await sb().rpc('bd_technology_save', {
    p_id: input.id ?? null,
    p_title: input.title,
    p_division_code: input.division_code,
    p_lead_staff_id: input.lead_staff_id || null,
    p_thrust_area: input.thrust_area ?? '',
    p_trl: input.trl,
    p_summary: input.summary ?? '',
    p_application_sectors: input.application_sectors ?? [],
    p_source_project_id: input.source_project_id || null,
    p_commercial_status: input.commercial_status,
    p_indicative_fee_inr: input.indicative_fee_inr ?? null,
  });
  if (error) throw error;
  return String(data);
}
