import { supabase } from '../../utils/supabaseClient';

function sb() {
  if (!supabase) throw new Error('Supabase client is not configured');
  return supabase;
}
async function rpc<T = void>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await sb().rpc(name, args);
  if (error) throw error;
  return data as T;
}
async function rows<T>(q: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as T[];
}

// ── Technologies (HH5) ──
export interface Technology { id: string; title: string; division_code: string; lead_staff_id: string | null; trl: number; trl_on: string; status: string }
export const TECH_STEPS = ['TRL_STEP', 'DEMO', 'IP_FILED', 'IP_GRANTED', 'LICENSEE_CONTACT', 'TRANSFER'] as const;
export const fetchTechnologies = async (divs: string[]) => rows<Technology>(
  sb().from('technologies').select('id, title, division_code, lead_staff_id, trl, trl_on, status').in('division_code', divs).order('title'));
export const createTechnology = async (title: string, division: string, trl: number) =>
  rpc<string>('technology_create', { p_title: title, p_division: division, p_lead_staff_id: null, p_thrust: '', p_trl: trl });
export const logTechnologyStep = async (id: string, kind: string, note: string, newTrl: number | null, evidenceId: string | null) =>
  rpc<string>('technology_log_step', { p_technology_id: id, p_kind: kind, p_note: note, p_new_trl: newTrl, p_evidence_document_id: evidenceId });

// ── Outside threads (HH6) ──
export interface OutsideThread {
  id: string; partner_name: string; partner_type: string; division_code: string; stage: string;
  next_step: string; next_step_by: string; next_step_due: string | null; last_contact_on: string; status: string;
}
export const THREAD_STAGES = ['LEAD', 'TALKS', 'DRAFT_AGREEMENT', 'WITH_LEGAL', 'SIGNED', 'ACTIVE', 'CLOSED'] as const;
export const fetchThreads = async (divs: string[]) => rows<OutsideThread>(
  sb().from('outside_threads')
    .select('id, partner_name, partner_type, division_code, stage, next_step, next_step_by, next_step_due, last_contact_on, status')
    .in('division_code', divs).eq('status', 'OPEN').order('last_contact_on'));
export const createThread = async (partner: string, type: string, division: string, nextStep: string) =>
  rpc<string>('outside_thread_create', { p_partner: partner, p_type: type, p_division: division, p_purpose: '', p_next_step: nextStep, p_next_step_by: 'US', p_due: null });
export const updateThreadStage = async (t: OutsideThread, stage: string) =>
  rpc('outside_thread_update', { p_id: t.id, p_stage: stage, p_next_step: t.next_step, p_next_step_by: t.next_step_by, p_due: t.next_step_due });
export const logContact = async (threadId: string, kind: string, summary: string) =>
  rpc<string>('outside_contact_log', { p_thread_id: threadId, p_kind: kind, p_summary: summary, p_on_date: null });

// ── Division report inputs (HH4) ──
export interface ReportInput { report_id: string; staff_id: string; received_at: string | null }
export const fetchReportInputs = async (reportIds: string[]) => reportIds.length === 0
  ? Promise.resolve([] as ReportInput[])
  : rows<ReportInput>(sb().from('division_report_inputs').select('report_id, staff_id, received_at').in('report_id', reportIds));
export const fetchMyOpenInputs = async (staffId: string) => rows<ReportInput & { report: { kind: string; due_on: string | null; division_code: string } | null }>(
  sb().from('division_report_inputs').select('report_id, staff_id, received_at, report:division_reports(kind, due_on, division_code)')
    .eq('staff_id', staffId).is('received_at', null));
/** Window event fired after the caller marks an input done, so the HoD report card recounts. */
export const REPORT_INPUT_DONE = 'surya:report-input-done';
export const markInputDone = async (reportId: string) => rpc('division_report_input_done', { p_report_id: reportId });
export const nudgeReport = async (reportId: string) => rpc<number>('division_report_nudge', { p_report_id: reportId });

// ── Division exceptions (HH1) ──
export interface EndingContract { id: string; project_id: string; to_on: string; person: { name: string } | null }
export const fetchEndingContracts = async (projectIds: string[], todayIso: string, untilIso: string) => projectIds.length === 0
  ? Promise.resolve([] as EndingContract[])
  : rows<EndingContract>(sb().from('project_engagements').select('id, project_id, to_on, person:project_staff_persons(name)')
      .in('project_id', projectIds).gte('to_on', todayIso).lte('to_on', untilIso).order('to_on'));
export interface VacantPost { id: string; post_code: string; designation: string; division_code: string; state: string }
export const fetchVacantPosts = async (divs: string[]) => rows<VacantPost>(
  sb().from('sanctioned_posts').select('id, post_code, designation, division_code, state')
    .in('division_code', divs).in('state', ['VACANT', 'ADVERTISED']));

// ── Director (DH5, DH8, DH9, DH13) ──
export interface HqLetter { id: string; diary_no: string | null; from_or_to: string; subject: string; due_on: string | null; division_code: string | null; status: string }
export const fetchHqLetters = async () => rows<HqLetter>(
  sb().from('dak_letters').select('id, diary_no, from_or_to, subject, due_on, division_code, status')
    .eq('is_hq', true).eq('direction', 'INWARD').neq('status', 'CLOSED').order('due_on', { ascending: true, nullsFirst: false }));
export interface BriefingRow { kind: string; title: string; at: string; link: string }
export const fetchBriefing = async (sinceIso: string) => rows<BriefingRow>(sb().rpc('director_briefing', { p_since: sinceIso }));
export interface LookAheadRow { kind: 'PROJECT_CLOSE' | 'MEETING' | 'RETIREMENT'; on_date: string; title: string; ref: string; link: string; flags: string[] }
export const fetchLookAhead = async (months = 12) => rows<LookAheadRow>(sb().rpc('director_look_ahead', { p_months: months }));
export const setSuccessor = async (staffId: string, successorId: string, note: string) =>
  rpc('succession_note_set', { p_staff_id: staffId, p_successor_staff_id: successorId, p_note: note });

export interface WatchItem { id: string; tag: string; subject_type: string; subject_id: string; title: string }
export const fetchWatchFor = async (subjectType: string, subjectId: string) => rows<WatchItem>(
  sb().from('director_watch_items').select('id, tag, subject_type, subject_id, title')
    .eq('subject_type', subjectType).eq('subject_id', subjectId).eq('active', true));
export const fetchActiveWatch = async () => rows<WatchItem>(
  sb().from('director_watch_items').select('id, tag, subject_type, subject_id, title').eq('active', true).order('created_at', { ascending: false }));
export const pinWatch = async (tag: 'PEOPLE' | 'PROJECT', subjectType: string, subjectId: string, title: string) =>
  rpc<string>('director_watch_pin', { p_tag: tag, p_subject_type: subjectType, p_subject_id: subjectId, p_title: title, p_note: '' });
export const unpinWatch = async (id: string) => rpc('director_watch_unpin', { p_id: id });
