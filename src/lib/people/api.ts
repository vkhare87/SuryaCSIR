import { supabase } from '../../utils/supabaseClient';

// Enterprise P5 (20261113000001–04): post register, workload, outlook,
// career events, project staff engagement, acting charge. Writes are RPCs;
// reads are RLS-scoped.

function client() {
  if (!supabase) throw new Error('Database not provisioned');
  return supabase;
}

async function rpc<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await client().rpc(name, args);
  if (error) throw error;
  return data as T;
}

async function rows<T>(q: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as T[];
}

// --- Post register ---
/** Totals per post from the establishment list (cadre_strength, 20261226000004). */
export interface CadreStrength { sl_no: number; section: string; post: string; sanctioned: number; filled: number; vacant: number; remarks: string | null; as_on: string }
export const loadCadreStrength = () => rows<CadreStrength>(client().from('cadre_strength').select('*').order('sl_no'));
export type CadreInput = Pick<CadreStrength, 'section' | 'post' | 'sanctioned' | 'filled' | 'remarks'>;
/** Adds a row (`slNo` null) or changes one. The database keeps who changed what. */
export async function saveCadrePost(slNo: number | null, x: CadreInput): Promise<void> {
  const row = { ...x, as_on: new Date().toLocaleDateString('en-CA') };
  const table = client().from('cadre_strength');
  const { data, error } = await (slNo === null ? table.insert(row) : table.update(row).eq('sl_no', slNo)).select('sl_no');
  if (error) throw error;
  // Row security hides a refused change as "0 rows"; say so instead of showing success.
  if (!data?.length) throw new Error('Nothing was saved. You may not have permission to change this record.');
}
export async function deleteCadrePost(slNo: number): Promise<void> {
  const { data, error } = await client().from('cadre_strength').delete().eq('sl_no', slNo).select('sl_no');
  if (error) throw error;
  if (!data?.length) throw new Error('Nothing was deleted. You may not have permission to change this record.');
}

export type PostState = 'FILLED' | 'VACANT' | 'ADVERTISED' | 'ABEYANCE' | 'ABOLISHED';
export interface SanctionedPost {
  id: string; post_code: string; staff_group: string; level: string | null; designation: string;
  discipline: string | null; division_code: string | null; category: string | null; state: PostState;
  holder_staff_id: string | null; vacant_since: string | null; sanction_ref: string | null;
}
export interface DivisionStrength { division_code: string; sanctioned: number; filled: number; vacant: number; advertised: number; oldest_vacancy: string | null }

export const loadPosts = () => rows<SanctionedPost>(client().from('sanctioned_posts').select('*').order('division_code').order('post_code'));
export const loadDivisionStrength = () => rows<DivisionStrength>(client().from('division_strength').select('*').order('division_code'));
export const fillPost = (id: string, staffId: string, on: string, orderRef: string) =>
  rpc('post_fill', { p_post_id: id, p_staff_id: staffId, p_on: on, p_order_ref: orderRef });
export const vacatePost = (id: string, on: string, reason: string, orderRef: string) =>
  rpc('post_vacate', { p_post_id: id, p_on: on, p_reason: reason, p_order_ref: orderRef });
export const setPostState = (id: string, state: Exclude<PostState, 'FILLED'>, orderRef: string) =>
  rpc('post_set_state', { p_post_id: id, p_state: state, p_order_ref: orderRef });

// --- Workload, outlook, careers ---
export interface WorkloadRow {
  staff_id: string; name: string; division: string | null; active_projects: number; as_pi: number;
  sanctioned_value: number; awp_year: string | null; awp_time_pct: { label: string; role: string; timePct: number }[]; overload: boolean;
}
export interface OutlookRow { kind: 'RETIREMENT' | 'VACANCY'; year: number; discipline: string | null; division: string | null; ref: string; label: string; single_holder: boolean }
export const loadWorkload = () => rpc<WorkloadRow[]>('staff_workload', { p_staff_id: null });
export const loadOutlook = (years = 5) => rpc<OutlookRow[]>('workforce_outlook', { p_years: years });

// Leaver checklist (20261225000004): who leaves soon, what they hold, and where no-dues stands.
// items is null for a contract person: with no staff record, what they hold is not known.
export interface LeaverRow {
  ref: string; staff_id: string | null; name: string; designation: string | null; division: string | null;
  leaving_on: string; reason: string; items: number | null;
  no_dues: 'NOT_STARTED' | 'IN_PROGRESS' | 'CLEARED' | 'NO_LOGIN'; desks_pending: string[];
}
export type HandoverKind = 'INSTRUMENT' | 'PROJECT' | 'STUDENT' | 'ACTION_ITEM' | 'COMMITTEE' | 'PROPOSAL' | 'TICKET' | 'STEWARD';
export interface HandoverItem { kind: HandoverKind; ref: string; label: string; link: string; due: string | null }
export const loadLeavers = (months = 12) => rpc<LeaverRow[]>('leavers', { p_months: months });
export const loadHandover = (staffId: string) => rpc<HandoverItem[]>('staff_handover', { p_staff_id: staffId });
export interface CareerEventInput { staff_id: string; kind: string; effective_on: string; order_ref?: string; detail?: { summary?: string } }
export const importCareerEvents = (events: CareerEventInput[]) => rpc<number>('career_events_import', { p_rows: events });

// --- Earlier staff (20261225000300): people who left are marked, never deleted ---
export const EXIT_REASONS = {
  RESIGNED: 'Resigned', TENURE_COMPLETED: 'Completed tenure', TERMINATED: 'Terminated',
  SUPERANNUATED: 'Superannuated', TRANSFERRED: 'Transferred', OTHER: 'Other',
} as const;
export type ExitReason = keyof typeof EXIT_REASONS;
export type ExitTable = 'staff' | 'project_staff';
export interface ExitDetails { exit_reason: ExitReason | null; left_on: string | null; exit_note: string | null }
export interface EarlierPerson extends ExitDetails {
  id: string; name: string; designation: string; division: string; project: string; pi: string;
  joined_on: string | null; ends_on: string | null; archived_on: string;
}
const EXIT_KEY: Record<ExitTable, string> = { staff: 'ID', project_staff: 'id' };

const mapEarlier = (table: ExitTable, r: Record<string, string | null>): EarlierPerson => ({
  id: r[EXIT_KEY[table]] ?? '', name: r.Name ?? r.StaffName ?? '', designation: r.Designation ?? '',
  division: r.Division ?? r.DivisionCode ?? '', project: r.ProjectNo ?? '', pi: r.PIName ?? '',
  joined_on: r.doj_date ?? r.joined_on ?? null, ends_on: r.project_ends_on ?? null, archived_on: r.archived_on ?? '',
  exit_reason: r.exit_reason as ExitReason | null, left_on: r.left_on, exit_note: r.exit_note,
});

export async function loadEarlier(table: ExitTable): Promise<EarlierPerson[]> {
  const res = await rows<Record<string, string | null>>(
    client().from(table).select('*').not('archived_on', 'is', null).order(EXIT_KEY[table]));
  return res.map(r => mapEarlier(table, r));
}

/** Earlier project-staff entries of these people, oldest first, keyed by person id. */
export async function loadProjectHistory(personIds: string[]): Promise<Map<string, EarlierPerson[]>> {
  const out = new Map<string, EarlierPerson[]>();
  if (personIds.length === 0) return out;
  const res = await rows<Record<string, string | null>>(
    client().from('project_staff').select('*').not('archived_on', 'is', null).in('person_id', personIds).order('joined_on').order('id'));
  for (const r of res) {
    const key = r.person_id ?? '';
    out.set(key, [...(out.get(key) ?? []), mapEarlier('project_staff', r)]);
  }
  return out;
}

/** "GAP-120 · Project Associate-I · 2023-05-01 to 2026-05-26". The planned end is
 *  left out when the person had already joined the next project by then. */
export function historyLine(e: EarlierPerson, nextJoined: string): string {
  const end = e.left_on ?? (e.ends_on && nextJoined && e.ends_on < nextJoined ? e.ends_on : null);
  const dates = e.joined_on ? (end ? `${e.joined_on} to ${end}` : `from ${e.joined_on}`) : end ? `to ${end}` : '';
  return [e.project, e.designation, dates].filter(Boolean).join(' · ');
}

/** Mark a person as left, or correct why and when. `null` puts the person back on the current list. */
export async function saveExit(table: ExitTable, id: string, exit: (ExitDetails & { archived_on: string }) | null): Promise<void> {
  const { data, error } = await client().from(table)
    .update(exit ?? { archived_on: null, exit_reason: null, left_on: null, exit_note: null })
    .eq(EXIT_KEY[table], id).select(EXIT_KEY[table]);
  if (error) throw error;
  // Row security hides a refused update as "0 rows"; say so instead of showing success.
  if (!data?.length) throw new Error('Nothing was saved. You may not have permission to change this record.');
}

// --- Acting charge ---
export interface ActingAssignment {
  id: string; role: 'HOD' | 'DivisionHead' | 'Director'; division_code: string | null; principal_user_id: string | null;
  acting_user_id: string; from_on: string; to_on: string; order_ref: string;
}
export const loadActing = () => rows<ActingAssignment>(client().from('acting_assignments').select('*').order('from_on', { ascending: false }));
export const assignActing = (a: { role: string; division: string | null; principal: string | null; acting: string; from: string; to: string; orderRef: string }) =>
  rpc<string>('acting_assign', {
    p_role: a.role, p_division: a.division, p_principal: a.principal, p_acting: a.acting, p_from: a.from, p_to: a.to, p_order_ref: a.orderRef,
  });
export const endActing = (id: string, lastDay: string) => rpc('acting_end', { p_id: id, p_last_day: lastDay });

// --- Project staff engagement ---
export interface PsPerson {
  id: string; name: string; born_on: string | null; category: string | null; gender: string | null;
  phd_registered_on: string | null; thesis_submitted_on: string | null; abroad_last_5y: boolean; antecedents_verified_on: string | null;
}
export interface PsSelection { id: string; project_id: string; position_code: string; mode: 'SELECTION' | 'WAITLIST' | 'DIRECT'; advert_ncs_ref: string | null; advert_on: string | null; created_at: string }
export interface PsEngagement { id: string; person_id: string; project_id: string; position_code: string; from_on: string; to_on: string; selection_id: string | null }
export interface RuleCheck { rule: string; ok: boolean | null; detail: string }
export interface LegacyPending { name_key: string; legacy_ids: string[]; names: string[]; projects: string[] }

export const loadPersons = () => rows<PsPerson>(client().from('project_staff_persons').select('*').order('name'));
export const loadSelections = () => rows<PsSelection>(client().from('project_selections').select('id, project_id, position_code, mode, advert_ncs_ref, advert_on, created_at').order('created_at', { ascending: false }));
export const loadEngagements = () => rows<PsEngagement>(client().from('project_engagements').select('id, person_id, project_id, position_code, from_on, to_on, selection_id').order('from_on', { ascending: false }));
export const savePerson = (id: string | null, p: Partial<PsPerson>) => rpc<string>('project_staff_person_save', { p_id: id, p });
export const createSelection = (s: { projectId: string; position: string; mode: string; ncsRef: string; advertOn: string | null; committee: { name: string; role: 'CHAIR' | 'MEMBER' }[]; exigencyNote: string; waitlistUntil: string | null }) =>
  rpc<string>('project_selection_create', {
    p_project_id: s.projectId, p_position_code: s.position, p_mode: s.mode, p_advert_ncs_ref: s.ncsRef, p_advert_on: s.advertOn,
    p_committee: s.committee, p_exigency_note: s.exigencyNote, p_waitlist_valid_until: s.waitlistUntil, p_minutes_document_id: null,
  });
export const checkEngagement = (personId: string, projectId: string, position: string, from: string, to: string, selectionId: string | null) =>
  rpc<RuleCheck[]>('project_engagement_check', {
    p_person_id: personId, p_project_id: projectId, p_position_code: position, p_from: from, p_to: to, p_selection_id: selectionId,
  });
export const engage = (selectionId: string, personId: string, from: string, to: string) =>
  rpc<string>('project_engage', { p_selection_id: selectionId, p_person_id: personId, p_from: from, p_to: to, p_emoluments: null });
export const loadLegacyPending = () => rpc<LegacyPending[]>('project_staff_legacy_pending');
export const linkLegacy = (legacyIds: string[], personId: string | null = null) =>
  rpc<string>('project_staff_link_legacy', { p_legacy_ids: legacyIds, p_person_id: personId });
export const backfillLegacy = () => rpc<number>('project_staff_backfill');

// --- Sanctioned project positions, contract extensions & work reports (20261215000001) ---
export interface SanctionedProjectPosition {
  id: string;
  project_id: string;
  position_code: string;
  sanctioned_count: number;
  monthly_emoluments: number | null;
  valid_from: string | null;
  valid_to: string | null;
  sanction_ref: string | null;
}

export const loadSanctionedPositions = (projectId?: string) => {
  const q = client().from('project_sanctioned_positions').select('*').order('position_code');
  return rows<SanctionedProjectPosition>(projectId ? q.eq('project_id', projectId) : q);
};

export const saveSanctionedPosition = (p: {
  projectId: string;
  positionCode: string;
  sanctionedCount: number;
  monthlyEmoluments?: number | null;
  validFrom?: string | null;
  validTo?: string | null;
  sanctionRef?: string | null;
}) =>
  rpc<string>('project_sanctioned_position_save', {
    p_project_id: p.projectId,
    p_position_code: p.positionCode,
    p_sanctioned_count: p.sanctionedCount,
    p_monthly_emoluments: p.monthlyEmoluments ?? null,
    p_valid_from: p.validFrom || null,
    p_valid_to: p.validTo || null,
    p_sanction_ref: p.sanctionRef || null,
  });

export const extendEngagement = (engagementId: string, newToOn: string, orderRef: string, notes = '') =>
  rpc<string>('project_engagement_extend', {
    p_engagement_id: engagementId,
    p_new_to_on: newToOn,
    p_order_ref: orderRef,
    p_notes: notes,
  });

export type WorkReportStatus = 'DRAFT' | 'SUBMITTED' | 'REVIEWED' | 'REVISION_REQUESTED';

export interface ProjectStaffWorkReport {
  id: string;
  engagement_id: string;
  project_id: string;
  person_id: string;
  submitted_by: string;
  period_label: string;
  period_from: string;
  period_to: string;
  summary: string;
  deliverables: string;
  blockers: string;
  status: WorkReportStatus;
  pi_remarks: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
}

export const loadWorkReports = (engagementId?: string) => {
  const q = client().from('project_staff_work_reports').select('*').order('period_from', { ascending: false });
  return rows<ProjectStaffWorkReport>(engagementId ? q.eq('engagement_id', engagementId) : q);
};

export const saveWorkReport = (r: {
  engagementId: string;
  periodLabel: string;
  periodFrom: string;
  periodTo: string;
  summary: string;
  deliverables?: string;
  blockers?: string;
  reportId?: string | null;
}) =>
  rpc<string>('project_staff_work_report_upsert', {
    p_engagement_id: r.engagementId,
    p_period_label: r.periodLabel,
    p_period_from: r.periodFrom,
    p_period_to: r.periodTo,
    p_summary: r.summary,
    p_deliverables: r.deliverables ?? '',
    p_blockers: r.blockers ?? '',
    p_report_id: r.reportId ?? null,
  });

export const submitWorkReport = (reportId: string) =>
  rpc('project_staff_work_report_submit', { p_report_id: reportId });

export const reviewWorkReport = (reportId: string, decision: 'REVIEWED' | 'REVISION_REQUESTED', remarks = '') =>
  rpc('project_staff_work_report_review', { p_report_id: reportId, p_decision: decision, p_remarks: remarks });
