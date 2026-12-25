import { supabase } from '../../utils/supabaseClient';
import { createSignedUrl } from '../documents/registry';
import { friendlyError } from '../errors';
import type {
  ChangeKind, ChangePayload, ChangeRequest, ChangeStep, ClosureItem, CompletionFields, Lesson,
  MyChangeStep, DueSlot, ExpenditurePeriod, PortfolioRow, ProjectDocType, ProjectDocument, ProjectFile, ProjectMilestone,
  ReviewDecision, ReviewSlot, PackKind, ProjectPack, StageItem, StageDeliverable, CpdRow, ComplianceCounts,
} from '../../types/projectFile';

const BUCKET = 'project-documents';
const MAX_BYTES = 25 * 1024 * 1024;

function client() {
  if (!supabase) throw new Error('Database not provisioned');
  return supabase;
}

const num = (v: any) => Number(v ?? 0);

const mapSlot = (x: any): ReviewSlot => ({
  id: x.id, kind: x.kind, body: x.body, periodLabel: x.period_label, dueDate: x.due_date, generated: !!x.generated,
  status: x.status, meetingId: x.meeting_id, heldOn: x.held_on, decision: x.decision, outcome: x.outcome,
  minutesDue: x.minutes_due, minutesDocumentId: x.minutes_document_id, reportId: x.report_id, notes: x.notes,
});

const pickFields = (x: any): CompletionFields => ({
  summary: x.summary ?? '', objectives_status: x.objectives_status ?? null, objectives_reason: x.objectives_reason ?? '',
  what_worked: x.what_worked ?? '', what_did_not: x.what_did_not ?? '', reusable_assets: x.reusable_assets ?? '',
  trl_target: x.trl_target ?? null, trl_reached: x.trl_reached ?? null, recommendations: x.recommendations ?? '',
  follow_on_ideas: x.follow_on_ideas ?? '',
});

/** The ledger, plan and history of one project. Tables from 20261111000001/2; empty until applied. */
export async function loadProjectFile(projectId: string): Promise<ProjectFile> {
  const c = client();
  const [b, r, e, m, d, ev, sl, cr, pc, isPiRes, isPartyRes, md] = await Promise.all([
    c.from('project_budget_lines').select('*').eq('project_id', projectId).order('fiscal_year'),
    c.from('project_fund_receipts').select('*').eq('project_id', projectId).order('received_on').order('recorded_at'),
    c.from('project_expenditure').select('*').eq('project_id', projectId).order('fiscal_year').order('recorded_at'),
    c.from('project_milestones').select('*').eq('project_id', projectId).order('target_date'),
    c.from('project_documents').select('*').eq('project_id', projectId).order('uploaded_at', { ascending: false }),
    c.from('project_events').select('*').eq('project_id', projectId).order('at', { ascending: false }).limit(200),
    c.from('project_review_slots').select('*').eq('project_id', projectId).order('due_date'),
    c.from('project_change_requests').select('*, project_change_steps(*)').eq('project_id', projectId).order('created_at', { ascending: false }),
    c.from('project_completion_reports').select('*, project_completion_steps(*)').eq('project_id', projectId),
    typeof c.rpc === 'function' ? c.rpc('project_caller_is_pi', { p_project_id: projectId }) : Promise.resolve({ data: null, error: null }),
    typeof c.rpc === 'function' ? c.rpc('project_caller_is_party', { p_project_id: projectId }) : Promise.resolve({ data: null, error: null }),
    c.from('project_milestone_forecasts').select('*, project_milestones!inner(project_id)').eq('project_milestones.project_id', projectId).order('created_at'),
  ]);
  const loadErr = b.error ?? r.error ?? e.error ?? m.error ?? d.error ?? ev.error ?? sl.error ?? cr.error ?? pc.error;
  if (loadErr) throw loadErr;
  const report = (pc.data ?? [])[0] as any;
  const pcsRows = report
    ? ((report.project_completion_steps as any[] | undefined) ?? [])
        .filter((x: any) => x.round === report.round)
        .sort((a: any, b: any) => a.seq - b.seq)
    : [];
  const stepsByChange = new Map<string, ChangeStep[]>();
  for (const ch of cr.data ?? []) {
    const rawSteps = ((ch as any).project_change_steps as any[] | undefined) ?? [];
    stepsByChange.set(
      ch.id,
      rawSteps
        .filter((x: any) => x.round === ch.round)
        .sort((a: any, b: any) => a.seq - b.seq)
        .map((x: any): ChangeStep => ({
          id: x.id, round: x.round, seq: x.seq, kind: x.kind, status: x.status,
          decidedAt: x.decided_at, notes: x.notes, documentId: x.document_id,
        })),
    );
  }
  return {
    budgetLines: (b.data ?? []).map((x: any) => ({ fiscalYear: x.fiscal_year, head: x.head, item: x.item ?? '', amount: num(x.amount) })),
    receipts: (r.data ?? []).map((x: any) => ({
      id: x.id, receivedOn: x.received_on, fiscalYear: x.fiscal_year, amount: num(x.amount), head: x.head,
      source: x.source ?? '', orderNo: x.order_no ?? '', orderDate: x.order_date, ifdFileNo: x.ifd_file_no,
      ifdDate: x.ifd_date, documentId: x.document_id, notes: x.notes, reversesId: x.reverses_id, recordedAt: x.recorded_at,
    })),
    expenditure: (e.data ?? []).map((x: any) => ({
      id: x.id, fiscalYear: x.fiscal_year, period: x.period, head: x.head, amount: num(x.amount),
      documentId: x.document_id, notes: x.notes, reversesId: x.reverses_id, recordedAt: x.recorded_at,
    })),
    milestones: (m.data ?? []).map((x: any): ProjectMilestone => ({
      id: x.id, title: x.title, targetDate: x.target_date, status: x.status, achievedOn: x.achieved_on,
      reportNote: x.report_note, documentId: x.document_id, decisionNote: x.decision_note,
      dates: (md.data ?? []).filter((f: any) => f.milestone_id === x.id).map((f: any) => ({
        id: f.id, date: f.forecast_date, reportedOn: f.reported_on, reason: f.reason ?? '', source: f.source,
      })),
    })),
    documents: (d.data ?? []).map((x: any): ProjectDocument => ({
      id: x.id, docType: x.doc_type, storagePath: x.storage_path, fileName: x.file_name, uploadedAt: x.uploaded_at,
    })),
    events: (ev.data ?? []).map((x: any) => ({ id: x.id, at: x.at, kind: x.kind, summary: x.summary })),
    slots: (sl.data ?? []).map(mapSlot),
    changes: (cr.data ?? []).map((x: any): ChangeRequest => ({
      id: x.id, kind: x.kind, status: x.status, round: x.round, justification: x.justification ?? '',
      payload: x.payload ?? {}, increasePct: x.increase_pct === null ? null : num(x.increase_pct),
      orderNo: x.order_no, orderDate: x.order_date, ifdFileNo: x.ifd_file_no, decisionNote: x.decision_note,
      createdBy: x.created_by, createdAt: x.created_at, submittedAt: x.submitted_at, decidedAt: x.decided_at,
      steps: stepsByChange.get(x.id) ?? [],
    })),
    completion: report ? {
      ...pickFields(report),
      id: report.id, status: report.status, round: report.round,
      financialStatement: report.financial_statement ?? null, annexures: report.annexures ?? [],
      decisionNote: report.decision_note, publishedDocumentId: report.published_document_id,
      createdBy: report.created_by, submittedAt: report.submitted_at, decidedAt: report.decided_at,
      steps: pcsRows.map((x: any) => ({ id: x.id, round: x.round, seq: x.seq, kind: x.kind, status: x.status, notes: x.notes })),
    } : null,
    callerIsPi: !isPiRes.error && typeof isPiRes.data === 'boolean' ? isPiRes.data : undefined,
    callerIsParty: !isPartyRes.error && typeof isPartyRes.data === 'boolean' ? isPartyRes.data : undefined,
  };
}

/** Store a scan in the project's folder and register it. PDF only, 25 MB. */
export async function uploadProjectDocument(projectId: string, docType: ProjectDocType, file: File): Promise<ProjectDocument> {
  if (file.type !== 'application/pdf') throw new Error('Only PDF files are allowed');
  if (file.size > MAX_BYTES) throw new Error('File exceeds 25 MB');
  const c = client();
  const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  const path = `${projectId}/${docType}/${Date.now()}_${safe}`;
  const { error: upErr } = await c.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
  if (upErr) throw new Error(friendlyError(upErr));
  const { data, error } = await c.from('project_documents')
    .insert({ project_id: projectId, doc_type: docType, storage_path: path, file_name: file.name, file_size: file.size })
    .select().single();
  if (error || !data) {
    await c.storage.from(BUCKET).remove([path]);
    throw error ?? new Error('Upload failed');
  }
  return { id: data.id, docType: data.doc_type, storagePath: data.storage_path, fileName: data.file_name, uploadedAt: data.uploaded_at };
}

export function projectDocumentUrl(storagePath: string): Promise<string | null> {
  return createSignedUrl(BUCKET, storagePath);
}

async function rpc<T = unknown>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await client().rpc(name, args);
  if (error) throw error;
  return data as T;
}

export interface ReceiptInput {
  receivedOn: string;
  amount: number;
  head: string | null;
  source: string;
  orderNo: string;
  orderDate: string | null;
  ifdFileNo: string | null;
  ifdDate: string | null;
  notes: string;
}

export function recordReceipt(projectId: string, r: ReceiptInput, documentId: string) {
  return rpc('project_record_receipt', {
    p_project_id: projectId, p_received_on: r.receivedOn, p_amount: r.amount, p_head: r.head, p_source: r.source,
    p_order_no: r.orderNo, p_order_date: r.orderDate, p_ifd_file_no: r.ifdFileNo, p_ifd_date: r.ifdDate,
    p_document_id: documentId, p_notes: r.notes,
  });
}

export function recordExpenditure(
  projectId: string, e: { fiscalYear: string; period: ExpenditurePeriod; head: string; amount: number; notes: string }, documentId: string,
) {
  return rpc('project_record_expenditure', {
    p_project_id: projectId, p_fiscal_year: e.fiscalYear, p_period: e.period, p_head: e.head,
    p_amount: e.amount, p_document_id: documentId, p_notes: e.notes,
  });
}

export function reverseEntry(kind: 'receipt' | 'expenditure', entryId: string, reason: string) {
  return rpc('project_reverse_entry', { p_kind: kind, p_entry_id: entryId, p_reason: reason });
}

export function addMilestone(projectId: string, title: string, targetDate: string) {
  return rpc('project_milestone_add', { p_project_id: projectId, p_title: title, p_target_date: targetDate });
}

export function reportMilestone(id: string, achievedOn: string, note: string, documentId: string) {
  return rpc('project_milestone_report', { p_id: id, p_achieved_on: achievedOn, p_note: note, p_document_id: documentId });
}

/** PME, or the team on its own proposal, moves the date; on an accepted milestone the team records a forecast. */
export function setMilestoneDate(id: string, date: string, reason: string) {
  return rpc('project_milestone_set_date', { p_id: id, p_date: date, p_reason: reason });
}

export type MilestoneDecision = 'ACCEPT' | 'CONFIRM' | 'RETURN' | 'DROP';

export function decideMilestone(id: string, decision: MilestoneDecision, note: string) {
  return rpc('project_milestone_decide', { p_id: id, p_decision: decision, p_note: note });
}

export type OutputKind = 'publication' | 'patent' | 'equipment';

/** Link an output to a project, or unlink it with null. */
export function linkOutput(kind: OutputKind, outputId: string, projectId: string | null) {
  return rpc('project_link_output', { p_kind: kind, p_output_id: outputId, p_project_id: projectId });
}

/** Milestones waiting on PME across all projects, for the PME desk. */
export async function milestonesAwaitingPme(): Promise<number> {
  const { count, error } = await client()
    .from('project_milestones').select('id', { count: 'exact', head: true }).in('status', ['PROPOSED', 'REPORTED']);
  if (error) return 0;
  return count ?? 0;
}

// --- Monitoring (20261111000003) ---

/** Put a review on a committee meeting's agenda. */
export function scheduleSlot(slotId: string, meetingId: string) {
  return rpc('project_slot_schedule', { p_slot_id: slotId, p_meeting_id: meetingId });
}

export function recordSlot(slotId: string, heldOn: string, decision: ReviewDecision, outcome: string, minutesDocumentId: string | null) {
  return rpc('project_slot_record', {
    p_slot_id: slotId, p_held_on: heldOn, p_decision: decision, p_outcome: outcome, p_minutes_document_id: minutesDocumentId,
  });
}

export function addSlotMinutes(slotId: string, documentId: string) {
  return rpc('project_slot_add_minutes', { p_slot_id: slotId, p_document_id: documentId });
}

export function callReview(projectId: string, dueDate: string, reason: string) {
  return rpc('project_call_review', { p_project_id: projectId, p_due_date: dueDate, p_reason: reason });
}

/** Every running project the caller may see, one row each (RLS-scoped view). */
export async function loadPortfolio(): Promise<PortfolioRow[]> {
  const { data, error } = await client().from('project_portfolio').select('*').order('project_no');
  if (error) throw error;
  return (data ?? []).map((x: any): PortfolioRow => ({
    projectId: x.project_id, projectNo: x.project_no, projectName: x.project_name ?? '', divisionCode: x.division_code ?? '',
    piName: x.pi_name ?? '', stage: x.stage, track: x.track, startDate: x.start_date, endDate: x.end_date,
    sanctionedCost: x.sanctioned_cost === null ? null : Number(x.sanctioned_cost),
    elapsedPct: x.elapsed_pct === null ? null : Number(x.elapsed_pct),
    received: Number(x.received ?? 0), spent: Number(x.spent ?? 0),
    milestonesTotal: Number(x.milestones_total ?? 0), milestonesAchieved: Number(x.milestones_achieved ?? 0),
    overdue: Number(x.overdue ?? 0), minutesOverdue: Number(x.minutes_overdue ?? 0),
    nextDue: x.next_due, lastReportOn: x.last_report_on, lastDecision: x.last_decision,
  }));
}

/** Reports and called reviews the caller owes on projects they lead, due within 30 days or past. */
export async function myDueSlots(): Promise<DueSlot[]> {
  const { data, error } = await client().rpc('my_due_project_slots');
  if (error) return [];
  return ((data ?? []) as any[]).map((x): DueSlot => ({
    slotId: x.slot_id, projectId: x.project_id, projectNo: x.project_no, kind: x.kind,
    body: x.body, periodLabel: x.period_label, dueDate: x.due_date,
  }));
}

/** Create (id null) or update a draft change request; returns its id. */
export function saveChange(id: string | null, projectId: string, kind: ChangeKind, justification: string, payload: ChangePayload) {
  return rpc<string>('project_change_save', {
    p_id: id, p_project_id: projectId, p_kind: kind, p_justification: justification, p_payload: payload,
  });
}

export function submitChange(id: string, documentId: string) {
  return rpc('project_change_submit', { p_id: id, p_document_id: documentId });
}

export function withdrawChange(id: string) {
  return rpc('project_change_withdraw', { p_id: id });
}

export type ChangeDecision = 'APPROVE' | 'RETURN' | 'REJECT';

export interface ChangeOrder { orderNo: string; orderDate: string | null; ifdFileNo: string; ifdDate: string | null }

export function recordChangeStep(stepId: string, decision: ChangeDecision, notes: string, documentId: string | null, order?: ChangeOrder) {
  return rpc('project_change_record_step', {
    p_step_id: stepId, p_decision: decision, p_notes: notes, p_document_id: documentId, p_meeting_id: null,
    p_order_no: order?.orderNo || null, p_order_date: order?.orderDate || null,
    p_ifd_file_no: order?.ifdFileNo || null, p_ifd_date: order?.ifdDate || null,
  });
}

/** Change-request steps waiting on the caller (20261112000001); empty until applied. */
export async function myChangeSteps(): Promise<MyChangeStep[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc('my_change_steps');
  if (error) return [];
  return (data ?? []).map((x: any) => ({
    stepId: x.step_id, changeId: x.change_id, projectId: x.project_id, projectNo: x.project_no,
    changeKind: x.change_kind, stepKind: x.step_kind, submittedAt: x.submitted_at,
  }));
}

/** Save the PI's completion report; the first save moves the project to CLOSING (20261112000002). */
export function saveCompletion(projectId: string, fields: Partial<CompletionFields>) {
  return rpc<string>('project_completion_save', { p_project_id: projectId, p_fields: fields });
}

export function submitCompletion(projectId: string, documentId: string) {
  return rpc('project_completion_submit', { p_project_id: projectId, p_document_id: documentId });
}

export function recordCompletionStep(stepId: string, decision: 'APPROVE' | 'RETURN', notes: string, documentId: string | null) {
  return rpc('project_completion_record_step', { p_step_id: stepId, p_decision: decision, p_notes: notes, p_document_id: documentId });
}

/** Archive a closed project; documentId is the published report (null only for a legacy project). */
export function archiveProject(projectId: string, documentId: string | null) {
  return rpc('project_archive', { p_project_id: projectId, p_document_id: documentId });
}

/** Approved lessons from every project, readable institute-wide. */
export async function loadLessons(): Promise<Lesson[]> {
  const { data, error } = await client().from('project_lessons').select('*').order('approved_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map((x: any) => ({
    ...pickFields(x), projectId: x.project_id, projectNo: x.project_no, projectName: x.project_name ?? '',
    divisionCode: x.division_code, piName: x.pi_name, track: x.track, stage: x.stage, endDate: x.end_date, approvedAt: x.approved_at,
  }));
}

/** Completion steps waiting on the caller, and reports the caller owes; empty until applied. */
export async function myClosureItems(): Promise<ClosureItem[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc('my_closure_items');
  if (error) return [];
  return (data ?? []).map((x: any) => ({
    item: x.item, projectId: x.project_id, projectNo: x.project_no, stepId: x.step_id, stepKind: x.step_kind, endDate: x.end_date,
  }));
}

export interface LegacyInput {
  track: string;
  category: string | null;
  start: string;
  end: string;
  sanctionRef: string;
  sanctionDate: string;
  lines: { fiscal_year: string; head: string; amount: number }[];
  received: { fiscal_year: string; amount: number }[];
  spent: { fiscal_year: string; head: string; amount: number }[];
  asOf: string;
}

/** PME brings a pre-SURYA running project in: sanction by head, money to date as opening balances (20261112000003). */
export function completeLegacy(projectId: string, x: LegacyInput, sanctionDocumentId: string) {
  return rpc('project_legacy_complete', {
    p_project_id: projectId, p_track: x.track, p_category: x.category, p_start: x.start, p_end: x.end,
    p_sanction_ref: x.sanctionRef, p_sanction_date: x.sanctionDate, p_document_id: sanctionDocumentId,
    p_lines: x.lines, p_received: x.received, p_spent: x.spent, p_as_of: x.asOf,
  });
}

/** A lessons note for a project closed before SURYA; no approval chain. */
export function recordLegacyLessons(projectId: string, fields: Partial<CompletionFields>) {
  return rpc<string>('project_legacy_lessons', { p_project_id: projectId, p_fields: fields });
}

// --- Enterprise P3: packs, stage gates, CPD report, desk counts ---

export function projectPack(projectId: string, kind: PackKind, changeRequestId: string | null = null) {
  return rpc<ProjectPack>('project_pack', { p_project_id: projectId, p_kind: kind, p_change_request_id: changeRequestId });
}

export async function loadStageGate(projectId: string): Promise<{ items: StageItem[]; done: StageDeliverable[] }> {
  const [items, done] = await Promise.all([
    client().from('project_stage_items').select('item_key, stage, label, sort').order('stage').order('sort'),
    client().from('project_stage_deliverables').select('item_key, document_id, done_at').eq('project_id', projectId),
  ]);
  if (items.error) throw items.error;
  if (done.error) throw done.error;
  return {
    items: (items.data ?? []).map((x: any) => ({ itemKey: x.item_key, stage: x.stage, label: x.label })),
    done: (done.data ?? []).map((x: any) => ({ itemKey: x.item_key, documentId: x.document_id, doneAt: x.done_at })),
  };
}

export function recordStageDeliverable(projectId: string, itemKey: string, documentId: string) {
  return rpc('project_stage_deliverable_record', { p_project_id: projectId, p_item_key: itemKey, p_document_id: documentId });
}

export async function cpdHalfYearly(periodEnd: string): Promise<CpdRow[]> {
  const rows = await rpc<any[]>('project_cpd_halfyearly', { p_period_end: periodEnd });
  return (rows ?? []).map(x => ({
    projectId: x.project_id, projectNo: x.project_no, title: x.title, pi: x.pi, category: x.category, stage: x.stage,
    startDate: x.start_date, endDate: x.end_date, reviewsDue: x.reviews_due, reviewsHeld: x.reviews_held,
    reviewsMissed: x.reviews_missed, lastReviewOn: x.last_review_on, received: num(x.received), spent: num(x.spent),
    milestonesAchieved: x.milestones_achieved, milestonesTotal: x.milestones_total, reportsSubmitted: x.reports_submitted,
  }));
}

export async function complianceCounts(): Promise<ComplianceCounts> {
  const rows = await rpc<any[]>('pme_compliance_counts', {});
  const x = rows?.[0] ?? {};
  return { declarationsMissing: num(x.declarations_missing), transfersMissingDocs: num(x.transfers_missing_docs), logbooksIdle: num(x.logbooks_idle) };
}

export function projectCategory(projectId: string) {
  return rpc<string | null>('project_category', { p_project_id: projectId });
}
