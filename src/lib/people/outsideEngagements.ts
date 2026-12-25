import { supabase } from '../../utils/supabaseClient';

// 7.3 EP11: register of outsourced staff and retired experts, each order at most 6 months.
// HR records and renews orders approved off-system (20261206000005).

export type OutsideKind = 'OUTSOURCED' | 'RETIRED_EXPERT';

export interface OutsideEngagement {
  id: string;
  kind: OutsideKind;
  person_name: string;
  agency: string | null;
  division_code: string;
  purpose: string;
  from_on: string;
  to_on: string;
  monthly_amount: number | null;
  order_ref: string;
  renewed_from: string | null;
}

export interface NewOutsideEngagement {
  kind: OutsideKind; personName: string; divisionCode: string; purpose: string;
  fromOn: string; toOn: string; orderRef: string; agency?: string; monthlyAmount?: number | null;
}

function sb() {
  if (!supabase) throw new Error('Supabase client is not configured');
  return supabase;
}

export async function fetchOutsideEngagements(): Promise<OutsideEngagement[]> {
  const { data, error } = await sb().from('outside_engagements')
    .select('id, kind, person_name, agency, division_code, purpose, from_on, to_on, monthly_amount, order_ref, renewed_from')
    .order('to_on', { ascending: false });
  if (error) throw error;
  return (data ?? []) as OutsideEngagement[];
}

export async function recordOutsideEngagement(e: NewOutsideEngagement): Promise<void> {
  const { error } = await sb().rpc('outside_engagement_record', {
    p_kind: e.kind, p_person_name: e.personName, p_division_code: e.divisionCode, p_purpose: e.purpose,
    p_from_on: e.fromOn, p_to_on: e.toOn, p_order_ref: e.orderRef, p_agency: e.agency ?? null,
    p_monthly_amount: e.monthlyAmount ?? null,
  });
  if (error) throw error;
}

export async function renewOutsideEngagement(id: string, toOn: string, orderRef: string): Promise<void> {
  const { error } = await sb().rpc('outside_engagement_renew', { p_id: id, p_to_on: toOn, p_order_ref: orderRef });
  if (error) throw error;
}

const DAY = 86_400_000;
const diffDays = (fromIso: string, toIso: string) => Math.round((Date.parse(toIso) - Date.parse(fromIso)) / DAY);

/** The latest order of each chain only: a renewed order is history, not a current engagement. */
export function currentOrders(rows: OutsideEngagement[]): OutsideEngagement[] {
  const renewed = new Set(rows.map((r) => r.renewed_from).filter(Boolean));
  return rows.filter((r) => !renewed.has(r.id));
}

/** 'ended' | 'due' (≤ 30 days left) | 'soon' (≤ 60) | 'ok'. Mirrors the sweep's 60 / 30 day reminders. */
export function renewalState(r: Pick<OutsideEngagement, 'to_on'>, todayIso: string): 'ended' | 'due' | 'soon' | 'ok' {
  const left = diffDays(todayIso, r.to_on);
  if (left < 0) return 'ended';
  if (left <= 30) return 'due';
  if (left <= 60) return 'soon';
  return 'ok';
}

/** The longest renewal the database accepts: the day before six months from the new start. */
export function maxRenewalEnd(r: Pick<OutsideEngagement, 'to_on'>): string {
  const start = new Date(Date.parse(r.to_on) + DAY);
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 6, start.getUTCDate()) - DAY);
  return end.toISOString().slice(0, 10);
}
