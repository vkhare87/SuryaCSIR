import { supabase } from '../../utils/supabaseClient';

function sb() {
  if (!supabase) throw new Error('Supabase client is not configured');
  return supabase;
}

async function rpc(name: string, args: Record<string, unknown> = {}): Promise<void> {
  const { error } = await sb().rpc(name, args);
  if (error) throw error;
}

async function rows<T>(q: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as T[];
}

// ── Supervisor meetings (ST3) ──
export interface SupervisorMeetingRow {
  id: string; student_user_id: string; enrollment_no: string | null; met_on: string;
  notes: string; next_goal: string; confirmed_at: string | null;
}
export const fetchSupervisorMeetings = () => rows<SupervisorMeetingRow>(
  sb().from('supervisor_meetings').select('id, student_user_id, enrollment_no, met_on, notes, next_goal, confirmed_at')
    .order('met_on', { ascending: false }).limit(100));
export const logSupervisorMeeting = (metOn: string, notes: string, nextGoal: string) =>
  rpc('supervisor_meeting_log', { p_met_on: metOn, p_notes: notes, p_next_goal: nextGoal });
export const confirmSupervisorMeeting = (id: string) => rpc('supervisor_meeting_confirm', { p_id: id });

/** Whole days from `fromIso` to `toIso` (both YYYY-MM-DD). */
export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 86_400_000);
}

/** Days since the last supervisor meeting: over 30 is amber (turmeric), over 60 or none is red. */
export function gapTone(days: number | null): string {
  if (days === null || days > 60) return 'text-danger';
  return days > 30 ? 'text-turmeric' : 'text-archive-green';
}

/** "2 years 3 months" from a day count (365-day years, 30-day months). */
export function yearsMonths(days: number): string {
  const d = Math.max(0, days);
  const y = Math.floor(d / 365);
  const m = Math.floor((d % 365) / 30);
  return `${y} year${y === 1 ? '' : 's'} ${m} month${m === 1 ? '' : 's'}`;
}

/** `iso` (YYYY-MM-DD) moved by `delta` days. */
export function addDaysIso(iso: string, delta: number): string {
  return new Date(Date.parse(iso) + delta * 86_400_000).toISOString().slice(0, 10);
}

// ── Instruments (TS1-TS3) ──
export interface QueueBooking {
  id: string; equipment_id: string; requested_by: string; starts_at: string; ends_at: string; purpose: string; status: string;
}
export interface CalibrationRow { equipment_id: string; due_on: string; done_on: string }

export async function fetchInstrumentQueue(equipmentIds: string[]): Promise<{ bookings: QueueBooking[]; calibrations: CalibrationRow[] }> {
  if (equipmentIds.length === 0) return { bookings: [], calibrations: [] };
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const until = new Date(Date.now() + 7 * 86_400_000).toISOString();
  const [bookings, calibrations] = await Promise.all([
    rows<QueueBooking>(sb().from('instrument_bookings')
      .select('id, equipment_id, requested_by, starts_at, ends_at, purpose, status')
      .in('equipment_id', equipmentIds).in('status', ['PENDING', 'APPROVED'])
      .gte('ends_at', since).lte('starts_at', until).order('starts_at')),
    rows<CalibrationRow>(sb().from('equipment_calibration').select('equipment_id, due_on, done_on')
      .in('equipment_id', equipmentIds).order('done_on', { ascending: false })),
  ]);
  return { bookings, calibrations };
}
export const fetchInChargeIds = async (staffId: string) =>
  (await rows<{ equipment_id: string }>(sb().from('equipment_in_charge').select('equipment_id').eq('staff_id', staffId)))
    .map((r) => r.equipment_id);
export const completeBooking = (id: string, hours: number | null) =>
  rpc('instrument_booking_complete', { p_booking_id: id, p_hours: hours });
export const recordCalibration = (equipmentId: string, nextDue: string) =>
  rpc('calibration_record', { p_equipment_id: equipmentId, p_next_due: nextDue });
export const reportFault = (equipmentId: string, summary: string, severity: 'DOWN' | 'MINOR') =>
  rpc('equipment_fault_report', { p_equipment_id: equipmentId, p_summary: summary, p_severity: severity });
export interface OpenFault { id: string; equipment_id: string; fault_summary: string; severity: string; opened_at: string }
export const fetchOpenFaults = (equipmentIds: string[]) => equipmentIds.length === 0
  ? Promise.resolve([] as OpenFault[])
  : rows<OpenFault>(sb().from('equipment_faults').select('id, equipment_id, fault_summary, severity, opened_at')
      .in('equipment_id', equipmentIds).neq('status', 'RESOLVED').order('opened_at'));
/** Fault fixed: when no DOWN fault is left open, the instrument goes back to working. */
export const resolveFault = (id: string) => rpc('equipment_fault_resolve', { p_fault_id: id });
/** Project staff on these projects with an engagement running today (project_engagements, not legacy project_staff). */
export async function countActiveEngagements(projectIds: string[], todayIso: string): Promise<number> {
  if (projectIds.length === 0) return 0;
  const { count, error } = await sb().from('project_engagements').select('id', { count: 'exact', head: true })
    .in('project_id', projectIds).lte('from_on', todayIso).gte('to_on', todayIso);
  if (error) throw error;
  return count ?? 0;
}

export async function fetchMyInstrumentHours(staffId: string, fromIso: string): Promise<number> {
  const r = await rows<{ hours: number }>(sb().from('equipment_usage_log').select('hours')
    .eq('user_staff_id', staffId).gte('used_on', fromIso));
  return r.reduce((s, x) => s + Number(x.hours), 0);
}

// ── Project staff (PJ1-PJ4) ──
export interface EngagementSummary {
  engagement_id: string; project_no: string; position_code: string; from_on: string; to_on: string;
  days_left: number; emoluments: number | null; tenure_days_used: number; tenure_cap_days: number;
}
export async function fetchMyEngagement(): Promise<EngagementSummary | null> {
  const r = await rows<EngagementSummary>(sb().rpc('my_engagement'));
  return r[0] ?? null;
}
export interface MyLeaveRow { leave_type: string; days_count: number; status: string; from_on: string }
export const fetchMyProjectLeave = (userId: string, fromIso: string) => rows<MyLeaveRow>(
  sb().from('project_leave_requests').select('leave_type, days_count, status, from_on')
    .eq('user_id', userId).gte('from_on', fromIso).order('from_on', { ascending: false }));
export interface MyLetterRow {
  id: string; letter_no: string; template_kind: string; recipient_name: string; subject: string;
  body_markdown: string; status: string; issued_at: string | null; verification_code: string | null;
}
export const fetchMyLetters = (userId: string) => rows<MyLetterRow>(
  sb().from('official_letters')
    .select('id, letter_no, template_kind, recipient_name, subject, body_markdown, status, issued_at, verification_code')
    .eq('recipient_user_id', userId).order('created_at', { ascending: false }).limit(10));

export interface ExtensionAnswerRow { engagement_id: string; for_to_on: string; answer: 'EXTEND' | 'END'; note: string }
export const fetchExtensionAnswers = (engagementIds: string[]) => engagementIds.length === 0
  ? Promise.resolve([] as ExtensionAnswerRow[])
  : rows<ExtensionAnswerRow>(sb().from('extension_answers').select('engagement_id, for_to_on, answer, note').in('engagement_id', engagementIds));
export const answerExtension = (engagementId: string, answer: 'EXTEND' | 'END', note: string) =>
  rpc('extension_answer', { p_engagement_id: engagementId, p_answer: answer, p_note: note });

export interface EndingEngagement { id: string; project_id: string; to_on: string; person: { name: string } | null }
export const fetchEndingEngagements = (projectIds: string[], untilIso: string, todayIso: string) => projectIds.length === 0
  ? Promise.resolve([] as EndingEngagement[])
  : rows<EndingEngagement>(sb().from('project_engagements').select('id, project_id, to_on, person:project_staff_persons(name)')
      .in('project_id', projectIds).gte('to_on', todayIso).lte('to_on', untilIso).order('to_on'));

// ── Grievance desk (ST4) ──
export interface GrievanceRow { id: string; category: string; summary: string; status: string; created_at: string; resolution: string | null }
export const fetchGrievances = () => rows<GrievanceRow>(
  sb().from('private_grievances').select('id, category, summary, status, created_at, resolution')
    .order('created_at', { ascending: false }).limit(50));
export const updateGrievance = (id: string, status: 'IN_REVIEW' | 'RESOLVED', resolution: string) =>
  rpc('private_grievance_update', { p_id: id, p_status: status, p_resolution: resolution });
