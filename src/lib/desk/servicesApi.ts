import { call, select } from './deskApi';

export const NO_DUES_DESKS = ['LIBRARY', 'STORES', 'ACCOUNTS', 'IT', 'HOSTEL', 'DIVISION'] as const;
export type NoDuesDesk = (typeof NO_DUES_DESKS)[number];

export interface NoDuesClearance {
  id: string;
  applicant_user_id: string;
  status: 'IN_PROGRESS' | 'CLEARED';
  library_ok: boolean; stores_ok: boolean; accounts_ok: boolean; it_ok: boolean; hostel_ok: boolean; division_ok: boolean;
  created_at: string;
  cleared_at: string | null;
  certificate_code: string | null;
}

export const deskDone = (c: NoDuesClearance, d: NoDuesDesk) =>
  ({ LIBRARY: c.library_ok, STORES: c.stores_ok, ACCOUNTS: c.accounts_ok, IT: c.it_ok, HOSTEL: c.hostel_ok, DIVISION: c.division_ok })[d];

export const fetchClearances = () =>
  select<NoDuesClearance>('no_dues_clearances', '*', (q) => q.order('created_at', { ascending: false }).limit(50));
export const requestNoDues = () => call('no_dues_request');
export const submitPrivateGrievance = (category: string, summary: string) =>
  call('private_grievance_submit', { p_category: category, p_summary: summary, p_against_user_id: null });
export const signNoDues = (id: string, desk: NoDuesDesk) => call('no_dues_signoff', { p_clearance_id: id, p_desk: desk });

export interface CampusRequest {
  id: string; kind: 'VEHICLE' | 'GUEST_ROOM' | 'CAMPUS_UTILITY'; requested_by: string; needed_on: string;
  details: string; status: string; decision_note: string;
}
export const fetchCampusRequests = () =>
  select<CampusRequest>('campus_requests', 'id, kind, requested_by, needed_on, details, status, decision_note',
    (q) => q.order('needed_on', { ascending: true }).limit(50));
export const createCampusRequest = (kind: CampusRequest['kind'], neededOn: string, details: string) =>
  call('campus_request_create', { p_kind: kind, p_needed_on: neededOn, p_details: details });
export const decideCampusRequest = (id: string, status: 'APPROVED' | 'REJECTED', note: string) =>
  call('campus_request_decide', { p_id: id, p_status: status, p_note: note });

export interface Visitor {
  id: string; host_user_id: string; name: string; organisation: string; purpose: string; expected_on: string;
  status: 'EXPECTED' | 'IN' | 'OUT' | 'CANCELLED';
}
export const fetchVisitors = (fromIso: string) =>
  select<Visitor>('visitors', 'id, host_user_id, name, organisation, purpose, expected_on, status',
    (q) => q.gte('expected_on', fromIso).order('expected_on').limit(100));
export const registerVisitor = (name: string, org: string, purpose: string, on: string) =>
  call('visitor_register', { p_name: name, p_org: org, p_purpose: purpose, p_expected_on: on });
export const moveVisitor = (id: string, to: 'IN' | 'OUT' | 'CANCELLED') => call('visitor_move', { p_id: id, p_to: to });

export interface RefreshmentRequest {
  id: string; headcount: number; items: string; status: 'REQUESTED' | 'APPROVED';
  meetings: { title: string; meeting_date: string; venue: string } | null;
}
export const fetchRefreshmentRequests = () =>
  select<RefreshmentRequest>('hospitality_requests', 'id, headcount, items, status, meetings(title, meeting_date, venue)',
    (q) => q.in('status', ['REQUESTED', 'APPROVED']).order('created_at'));
export const decideRefreshments = (id: string, status: 'APPROVED' | 'SERVED' | 'CANCELLED') =>
  call('hospitality_request_decide', { p_request_id: id, p_status: status });
