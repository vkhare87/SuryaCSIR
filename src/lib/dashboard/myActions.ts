import type { ActionItem, Meeting, Ticket, Role, StaffMember, ContractStaff, ContributionRequest, DataSteward } from '../../types';
import type { AppraisalCycle, PMSAWP, PMSReport, PMSEvaluation } from '../../types/pms';
import type { Proposal } from '../../types/proposal';
import type { ProjectReport } from '../../types/projectReport';
import type { ChangeStepKind, ClosureItem, DueSlot, MyChangeStep } from '../../types/projectFile';
import { CLOSURE_STEP_LABELS } from '../projects/closure';
import { STEP_LABELS, changeKindInfo } from '../projects/changes';
import { DATA_ADMINS } from '../../constants/access';
import { refersToStaff } from '../relations';
import { retirementDate, yearsUntilRetirement } from '../staff/retirement';
import { inboxBucket, isReviewer } from '../contributions/state';
import { PMS_DEADLINES } from '../pms/constants';
import { isSystemLocked } from '../pms/deadlines';
import { pmsTrack } from '../pms/permissions';

export interface MyAction {
  id: string;
  kind: 'pms-draft' | 'pms-evaluation' | 'proposal' | 'action-item' | 'ticket' | 'progress-report' | 'project-review'
      | 'project-change' | 'project-closure' | 'retirement' | 'contract-end' | 'contribution' | 'work-plan';
  label: string;
  detail: string;
  due: string | null;
  link: string;
  /** `<subject_type>:<subject_id>` of the my_decisions() row for the same work. */
  subjectKey?: string;
}

// Who picks a proposal up at each stage (20261111000001). The step list on
// the proposal page says exactly whose turn it is; this is the inbox nudge.
const PROPOSAL_DESK: Role[] = ['PME'];
const PROGRESS_REVIEWERS: Role[] = ['HOD', 'DivisionHead', 'Director', 'HRAdmin'];
// Roles that steward workforce continuity. Their `staff` list is already
// division-scoped by RLS, so a DivisionHead only sees their own division's
// retirees — no extra client filter needed here.
const RETIREMENT_WATCHERS: Role[] = ['Director', 'DivisionHead', 'HOD', 'HRAdmin'];
const APPRAISED: Role[] = ['Scientist', 'HOD', 'DivisionHead'];
const CLOSED_ACTION_ITEMS: ActionItem['status'][] = ['Completed', 'Verified', 'Dropped'];
const CONTRACT_WATCHERS: Role[] = ['HRAdmin'];

const RETIREMENT_HORIZON_YEARS = 0.5; // alert when superannuation is within 6 months
const CONTRACT_HORIZON_DAYS = 60;
const MS_PER_DAY = 86400000;

const isoDate = (d: Date) => d.toISOString().slice(0, 10);
/** Self-appraisals and work plans share one last date: 15 May. */
const selfAppraisalDue = (year: string) =>
  `${year.slice(0, 4)}-${String(PMS_DEADLINES.SELF_APPRAISAL.month).padStart(2, '0')}-${PMS_DEADLINES.SELF_APPRAISAL.day}`;

export type DueUrgency = 'overdue' | 'soon' | 'later' | 'none';
const DUE_SOON_DAYS = 14;

/** Classifies an ISO due date against today: past → overdue, within 14 days → soon. */
export function dueUrgency(due: string | null, now: Date = new Date()): DueUrgency {
  if (!due) return 'none';
  const today = isoDate(now);
  if (due < today) return 'overdue';
  return due <= isoDate(new Date(now.getTime() + DUE_SOON_DAYS * MS_PER_DAY)) ? 'soon' : 'later';
}

export interface MyActionsInput {
  userId: string;
  staffName: string;
  role: Role;
  reports: PMSReport[];
  evaluations: PMSEvaluation[];
  proposals: Proposal[];
  progressReports: ProjectReport[];
  actionItems: ActionItem[];
  tickets: Ticket[];
  staff: StaffMember[];
  contractStaff: ContractStaff[];
  /** Every role the user holds — request review rights follow any role, not the active one. */
  roles: Role[];
  contributions: ContributionRequest[];
  stewards: DataSteward[];
  /** Reports and called reviews owed on projects the user leads (my_due_project_slots). */
  dueSlots?: DueSlot[];
  /** Change-request steps waiting on the user (my_change_steps). */
  changeSteps?: MyChangeStep[];
  /** Completion steps waiting on the user, and reports the user owes (my_closure_items). */
  closureItems?: ClosureItem[];
  /** Appraisal cycles, given only when the PMS data has loaded, so that a missing report is a fact. */
  cycles?: AppraisalCycle[];
  workPlans?: PMSAWP[];
  ownStaffId?: string;
  /** Used to open a committee task at its meeting. */
  meetings?: Meeting[];
  /** Roles that somebody else already covers. MasterAdmin gets the work of every other role. */
  coveredRoles?: Role[];
}

/** Pending items requiring the current user's action, most urgent first (nulls-last by due date). */
export function deriveMyActions(input: MyActionsInput): MyAction[] {
  const {
    userId, staffName, role, reports, evaluations, proposals, progressReports, actionItems, tickets, staff,
    contractStaff, roles, contributions, stewards, dueSlots = [], changeSteps = [], closureItems = [],
    cycles = [], workPlans = [], ownStaffId = '', meetings = [], coveredRoles = [],
  } = input;
  // The same rule as caller_on_duty() in the database.
  const onDuty = (desk: Role[]) =>
    desk.includes(role) || (role === 'MasterAdmin' && !desk.some(r => coveredRoles.includes(r)));
  const actions: MyAction[] = [];

  for (const s of dueSlots) {
    const inWork = s.kind === 'PROGRESS_REPORT' && progressReports.some(pr =>
      pr.submittedBy === userId && (pr.status === 'DRAFT' || pr.status === 'REVISION_REQUESTED')
      && pr.projectNo === s.projectNo && pr.periodLabel === s.periodLabel);
    if (inWork) continue;
    actions.push({
      id: `slot-${s.slotId}`,
      kind: 'project-review',
      label: s.kind === 'PROGRESS_REPORT' ? `Progress report due — ${s.projectNo}` : `Review called — ${s.projectNo}`,
      detail: `${s.body} · ${s.periodLabel}`,
      due: s.dueDate,
      link: s.kind === 'PROGRESS_REPORT' ? '/reports/new' : `/projects/${encodeURIComponent(s.projectId)}?tab=monitoring`,
    });
  }
  for (const c of changeSteps) {
    actions.push({
      id: `change-${c.stepId}`,
      kind: 'project-change',
      label: `Change request to record — ${c.projectNo}`,
      detail: `${changeKindInfo(c.changeKind).label} · ${STEP_LABELS[c.stepKind]}`,
      due: null,
      link: `/projects/${encodeURIComponent(c.projectId)}?tab=changes`,
      subjectKey: `project_change:${c.changeId}`,
    });
  }
  for (const c of closureItems) {
    actions.push({
      id: `closure-${c.item}-${c.stepId ?? c.projectId}`,
      kind: 'project-closure',
      label: c.item === 'due' ? `Completion report due — ${c.projectNo}` : `Completion report to record — ${c.projectNo}`,
      detail: c.item === 'due' ? 'Write what the project did and learned; it closes the project'
        : CLOSURE_STEP_LABELS[c.stepKind as ChangeStepKind] ?? '',
      due: c.item === 'due' ? c.endDate : null,
      link: `/projects/${encodeURIComponent(c.projectId)}?tab=closure`,
    });
  }
  const now = new Date();
  const todayIst = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

  for (const r of reports) {
    if (r.scientistId === userId && r.status === 'DRAFT') {
      actions.push({
        id: `pms-${r.id}`,
        kind: 'pms-draft',
        label: 'PMS report in draft',
        detail: 'Complete and submit your appraisal report',
        due: r.cycle ? selfAppraisalDue(r.cycle.endDate) : null,
        link: `/pms/reports/${r.id}/edit`,
      });
    }
  }

  const designation = staff.find(s => s.ID === ownStaffId)?.Designation;
  // The report page refuses a designation that has no track, and every write after 30 November.
  if (APPRAISED.includes(role) && (!designation || pmsTrack(role, designation) !== null)) {
    for (const c of cycles) {
      if (c.status !== 'OPEN' || isSystemLocked(c, now) || reports.some(r => r.scientistId === userId && r.cycleId === c.id)) continue;
      actions.push({
        id: `pms-start-${c.id}`,
        kind: 'pms-draft',
        label: 'Self-appraisal not started',
        detail: c.name,
        due: selfAppraisalDue(c.endDate),
        link: '/pms/reports/new',
      });
    }
  }

  for (const w of workPlans) {
    if (!ownStaffId || w.staffId !== ownStaffId || (w.status !== 'DRAFT' && w.status !== 'RETURNED')) continue;
    // After the last date only HR can forward the plan, and only a returned plan of this year still matters.
    const due = selfAppraisalDue(w.reportingYear);
    const past = todayIst > due;
    if (past && (w.status === 'DRAFT' || todayIst > `${Number(due.slice(0, 4)) + 1}-03-31`)) continue;
    actions.push({
      id: `awp-${w.id}`,
      kind: 'work-plan',
      label: w.status === 'DRAFT' ? 'Work plan not sent yet' : 'Work plan came back for changes',
      detail: past ? `${w.reportingYear} · The last date has passed. Ask HR to forward it.` : w.reportingYear,
      due: past ? null : due,
      link: `/pms/awp?year=${w.reportingYear}`,
    });
  }

  for (const e of evaluations) {
    if (e.evaluatorId === userId && e.status !== 'COMPLETED') {
      actions.push({
        id: `eval-${e.id}`,
        kind: 'pms-evaluation',
        label: 'PMS evaluation pending',
        detail: 'A report is awaiting your evaluation',
        due: null,
        link: `/pms/evaluate/${e.id}`,
      });
    }
  }

  for (const p of proposals) {
    if (p.piUserId === userId && p.status === 'REVISION_REQUESTED') {
      actions.push({
        id: `prop-${p.id}`,
        kind: 'proposal',
        label: 'Proposal revision requested',
        detail: p.title,
        due: null,
        link: `/proposals/${p.id}/edit`,
      });
    } else if (p.piUserId === userId && p.status === 'DRAFT') {
      actions.push({
        id: `prop-${p.id}`,
        kind: 'proposal',
        label: 'Draft proposal not yet submitted',
        detail: p.title,
        due: null,
        link: `/proposals/${p.id}/edit`,
      });
    } else if (onDuty(PROPOSAL_DESK) && p.status === 'SUBMITTED') {
      actions.push({
        id: `prop-review-${p.id}`, kind: 'proposal', label: 'Proposal awaiting vetting',
        detail: p.title, due: null, link: `/proposals/${p.id}`, subjectKey: `proposal:${p.id}`,
      });
    } else if (onDuty(PROPOSAL_DESK) && (p.status === 'APPROVED' || p.status === 'OM_ISSUED')) {
      actions.push({
        id: `prop-sanction-${p.id}`, kind: 'proposal', label: 'Approved — record the sanction',
        detail: p.title, due: null, link: `/proposals/${p.id}`,
      });
    } else if (role === 'Director' && p.status === 'RECOMMENDED' && p.track === 'ULIP') {
      actions.push({
        id: `prop-review-${p.id}`, kind: 'proposal', label: 'Recommended — awaiting your approval',
        detail: p.title, due: null, link: `/proposals/${p.id}`, subjectKey: `proposal:${p.id}`,
      });
    }
  }

  for (const pr of progressReports) {
    if (pr.submittedBy === userId && (pr.status === 'DRAFT' || pr.status === 'REVISION_REQUESTED')) {
      actions.push({
        id: `pr-${pr.id}`,
        kind: 'progress-report',
        label: pr.status === 'REVISION_REQUESTED' ? 'Progress report needs revision' : 'Progress report in draft',
        detail: `${pr.projectName} · ${pr.periodLabel}`,
        due: pr.dueDate,
        link: `/reports/${pr.id}`,
      });
    } else if (onDuty(PROGRESS_REVIEWERS) && (pr.status === 'SUBMITTED' || pr.status === 'UNDER_REVIEW')) {
      actions.push({
        id: `pr-review-${pr.id}`,
        kind: 'progress-report',
        label: 'Progress report awaiting review',
        detail: `${pr.projectName} · ${pr.periodLabel}`,
        due: pr.dueDate,
        link: `/reports/${pr.id}`,
        subjectKey: `project_report:${pr.id}`,
      });
    }
  }

  const me = { ID: staff.find(s => s.user_id === userId)?.ID ?? '', Name: staffName };
  for (const a of actionItems) {
    const meeting = a.meeting_id ? meetings.find(m => m.id === a.meeting_id) : undefined;
    if (!CLOSED_ACTION_ITEMS.includes(a.status) && refersToStaff(a.assigned_staff_id, a.assigned_to, me)) {
      actions.push({
        id: `ai-${a.id}`,
        kind: 'action-item',
        label: 'Committee action item',
        detail: a.task,
        due: a.deadline || null,
        link: meeting ? `/committees/${meeting.committee_id}/meetings/${meeting.id}` : '/committees',
      });
    }
  }

  for (const t of tickets) {
    if (t.assigned_to === userId && (t.status === 'Open' || t.status === 'InProgress')) {
      actions.push({
        id: `tk-${t.id}`,
        kind: 'ticket',
        label: 'Helpdesk ticket assigned to you',
        detail: t.subject,
        due: null,
        link: `/helpdesk/${t.id}`,
      });
    }
  }

  // Staff superannuating within the horizon — workforce-continuity alert for
  // stewards. `staff` is RLS-scoped, so managers only see their own division.
  if (onDuty(RETIREMENT_WATCHERS)) {
    for (const s of staff) {
      const yrs = yearsUntilRetirement(s.DOB, now);
      if (yrs === null || yrs < 0 || yrs > RETIREMENT_HORIZON_YEARS) continue;
      const on = retirementDate(s.DOB);
      actions.push({
        id: `retire-${s.ID}`,
        kind: 'retirement',
        label: 'Superannuation approaching',
        detail: `${s.Name}${s.Designation ? ` · ${s.Designation}` : ''}`,
        due: on ? isoDate(on) : null,
        link: '/staff/analytics?view=service',
      });
    }
  }

  // Contract staff whose engagement ends soon — for HR (all) and the person
  // themselves (name match).
  for (const c of contractStaff) {
    const t = Date.parse(c.ContractEndDate);
    if (!Number.isFinite(t)) continue;
    const days = (t - now.getTime()) / MS_PER_DAY;
    if (days < 0 || days > CONTRACT_HORIZON_DAYS) continue;
    const isSelf = refersToStaff(null, c.Name, me);
    if (!onDuty(CONTRACT_WATCHERS) && !isSelf) continue;
    actions.push({
      id: `contract-${c.id}`,
      kind: 'contract-end',
      label: isSelf ? 'Your engagement ends soon' : 'Contract ending soon',
      detail: `${c.Name}${c.Designation ? ` · ${c.Designation}` : ''}`,
      due: isoDate(new Date(t)),
      link: isSelf ? '/staff/project' : '/staff/contract',
    });
  }

  const reviewRoles = role === 'MasterAdmin' && DATA_ADMINS.some(r => coveredRoles.includes(r))
    ? roles.filter(r => !DATA_ADMINS.includes(r)) : roles;
  for (const c of contributions) {
    const bucket = inboxBucket(c, userId, isReviewer(c, userId, reviewRoles, stewards));
    const label = bucket === 'todo' ? 'Data request'
      : bucket === 'review' && c.status === 'submitted' ? 'Update awaiting your review'
      : null;
    if (!label) continue;
    actions.push({ id: `cr-${c.id}`, kind: 'contribution', label, detail: c.title, due: c.dueDate, link: `/work?r=${c.id}` });
  }

  // Due-dated items first (ascending), undated after, stable within groups.
  return actions.sort((a, b) => {
    if (a.due && b.due) return a.due.localeCompare(b.due);
    if (a.due) return -1;
    if (b.due) return 1;
    return 0;
  });
}
