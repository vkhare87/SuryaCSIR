import { supabase } from '../../utils/supabaseClient';

export type Seat = 'CHAIRPERSON' | 'MEMBER_SECRETARY' | 'CONVENER' | 'MEMBER' | 'EXTERNAL_EXPERT' | 'NOMINEE' | 'INVITEE';
export interface SeatInput { staff_id?: string; external_member_id?: string; seat: Seat }

export interface TermInput {
  fromOn: string;
  toOn: string | null;
  orderRef: string;
  termsOfReference: string;
  quorumMin: number;
  quorumNeedsChair: boolean;
  cadenceMonths: number | null;
}

export interface TermRow {
  id: string; term_no: number; from_on: string; to_on: string | null; order_ref: string;
  status: 'ACTIVE' | 'EXPIRED' | 'SUPERSEDED'; quorum_min: number; cadence_months: number | null;
}
export interface MembershipRow {
  id: string; term_id: string; staff_id: string | null; external_member_id: string | null;
  seat: Seat; from_on: string; to_on: string | null; ended_reason: string | null;
}
export interface ExternalMemberRow { id: string; name: string; organisation: string; designation: string }
export interface CommitteeEventRow { id: string; event_type: string; summary: string; created_at: string; meeting_id: string | null }

function sb() {
  if (!supabase) throw new Error('Database not configured');
  return supabase;
}

async function call(fn: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await sb().rpc(fn, args);
  if (error) throw error;
  return data;
}

const termArgs = (t: TermInput) => ({
  p_from_on: t.fromOn, p_to_on: t.toOn, p_order_ref: t.orderRef, p_terms_of_reference: t.termsOfReference,
  p_quorum_min: t.quorumMin, p_quorum_needs_chair: t.quorumNeedsChair, p_cadence_months: t.cadenceMonths,
});

export const constituteCommittee = async (c: { name: string; type: string; confidentiality: string; signPolicy: string },
  term: TermInput, members: SeatInput[]) =>
  String(await call('committee_constitute', {
    p_name: c.name, p_type: c.type, p_confidentiality: c.confidentiality, p_sign_policy: c.signPolicy,
    ...termArgs(term), p_members: members,
  }));

export const reconstituteCommittee = (committeeId: string, term: TermInput, members: SeatInput[]) =>
  call('committee_reconstitute', { p_committee_id: committeeId, ...termArgs(term), p_members: members });

export const changeMembers = (committeeId: string, add: SeatInput[], endIds: string[], reason: string) =>
  call('committee_member_change', { p_committee_id: committeeId, p_add: add, p_end_membership_ids: endIds, p_reason: reason });

export const dissolveCommittee = (committeeId: string, orderRef: string) =>
  call('committee_dissolve', { p_committee_id: committeeId, p_order_ref: orderRef });

export const upsertExternalMember = async (m: { id?: string; name: string; organisation: string; designation: string; email: string }) =>
  String(await call('external_member_upsert', {
    p_id: m.id ?? null, p_name: m.name, p_organisation: m.organisation, p_designation: m.designation, p_email: m.email,
  }));

export async function fetchConstitution(committeeId: string): Promise<{
  terms: TermRow[]; memberships: MembershipRow[]; externals: ExternalMemberRow[]; events: CommitteeEventRow[];
}> {
  const [t, m, e, ev] = await Promise.all([
    sb().from('committee_terms').select('id, term_no, from_on, to_on, order_ref, status, quorum_min, cadence_months')
      .eq('committee_id', committeeId).order('term_no', { ascending: false }),
    sb().from('committee_memberships').select('id, term_id, staff_id, external_member_id, seat, from_on, to_on, ended_reason')
      .eq('committee_id', committeeId).order('from_on'),
    sb().from('external_members').select('id, name, organisation, designation').order('name'),
    sb().from('committee_events').select('id, event_type, summary, created_at, meeting_id')
      .eq('committee_id', committeeId).order('created_at', { ascending: false }).limit(200),
  ]);
  for (const r of [t, m, e, ev]) if (r.error) throw r.error;
  return {
    terms: (t.data ?? []) as TermRow[], memberships: (m.data ?? []) as MembershipRow[],
    externals: (e.data ?? []) as ExternalMemberRow[], events: (ev.data ?? []) as CommitteeEventRow[],
  };
}

export interface MonitorData {
  terms: { committee_id: string; cadence_months: number | null }[];
  seats: { committee_id: string; staff_id: string | null }[];
  signed: { meeting_id: string; signed_at: string }[];
}

/** Inputs for the committee monitor: active terms, current seats, and signing dates of minutes. */
export async function fetchMonitorData(): Promise<MonitorData> {
  const [t, m, v] = await Promise.all([
    sb().from('committee_terms').select('committee_id, cadence_months').eq('status', 'ACTIVE'),
    sb().from('committee_memberships').select('committee_id, staff_id').is('to_on', null),
    sb().from('minutes_versions').select('meeting_id, signed_at').not('signed_at', 'is', null),
  ]);
  for (const r of [t, m, v]) if (r.error) throw r.error;
  return { terms: (t.data ?? []) as MonitorData['terms'], seats: (m.data ?? []) as MonitorData['seats'], signed: (v.data ?? []) as MonitorData['signed'] };
}
