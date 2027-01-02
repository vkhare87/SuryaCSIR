import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { deriveMyActions, dueUrgency, type MyActionsInput } from './myActions';
import type { AppraisalCycle, PMSAWP, PMSReport, PMSEvaluation } from '../../types/pms';
import type { Proposal } from '../../types/proposal';
import type { ProjectReport } from '../../types/projectReport';
import type { ActionItem, Meeting, Ticket, StaffMember, ContractStaff, ContributionRequest } from '../../types';

const base: MyActionsInput = {
  userId: 'u1',
  staffName: 'Dr. A Kumar',
  role: 'Scientist',
  reports: [],
  evaluations: [],
  proposals: [],
  progressReports: [],
  actionItems: [],
  tickets: [],
  staff: [],
  contractStaff: [],
  roles: ['Scientist'],
  contributions: [],
  stewards: [],
};

// DOB such that superannuation (DOB + 60y) lands ~`years` from today.
// Uses day arithmetic to avoid setFullYear truncating a fractional year to
// midnight-today (which would read as already-retired).
const dobForYearsToRetire = (years: number): string => {
  const d = new Date();
  d.setDate(d.getDate() + Math.round(years * 365) - Math.round(60 * 365));
  return d.toISOString().slice(0, 10);
};
const daysFromNow = (days: number): string => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

const staffMember = (over: Partial<StaffMember>): StaffMember => ({
  ID: 's1', LabCode: '', EmployeeType: '', Name: 'Dr. R Old', Designation: 'Chief Scientist',
  Group: '', Division: 'D1', DoAPP: '', DOJ: '', DOB: dobForYearsToRetire(0.3), Cat: '',
  AppointmentType: '', Level: '', CoreArea: '', Expertise: '', Email: '', Ext: '',
  VidwanID: '', ReportingID: '', HighestQualification: '', Gender: '', ...over,
} as StaffMember);

const contractStaff = (over: Partial<ContractStaff>): ContractStaff => ({
  id: 'cs1', Name: 'Mr B Temp', Designation: 'JRF', Division: 'D1',
  DateOfJoining: '', ContractEndDate: daysFromNow(30), LabCode: '',
  DateOfBirth: '', AttachedToStaffID: '', service: '', contractor: '', unit: '', ...over,
});

const progressReport = (over: Partial<ProjectReport>): ProjectReport => ({
  id: 'g1', projectNo: 'P1', projectName: 'Coating', divisionCode: 'D1',
  periodType: 'Q', periodLabel: 'Q1 2026-27', dueDate: '2026-08-01', status: 'DRAFT',
  objectivesProgress: '', milestones: '', expenditureSummary: '', outcomes: '', remarks: '',
  reviewNotes: null, reviewedBy: null, reviewedAt: null,
  submittedBy: 'u1', submittedAt: null, createdAt: '', updatedAt: '', ...over,
});

const report = (over: Partial<PMSReport>): PMSReport => ({
  id: 'r1', cycleId: 'c1', scientistId: 'u1', status: 'DRAFT',
  periodFrom: null, periodTo: null, selfScore: null, submittedAt: null,
  signatureUrl: null, createdAt: '', updatedAt: '', ...over,
});

const evaluation = (over: Partial<PMSEvaluation>): PMSEvaluation => ({
  id: 'e1', reportId: 'r1', evaluatorId: 'u1', status: 'PENDING',
  scores: {}, comments: null, createdAt: '', updatedAt: '', ...over,
});

const proposal = (over: Partial<Proposal>): Proposal => ({
  id: 'p1', proposalCode: 'PC1', title: 'Nano coating', acronym: null,
  domainTheme: '', fundType: '', sponsorType: '', sponsorName: '',
  projectCategory: '', proposedStartDate: '', proposedDurationMonths: 12,
  requestedBudget: 0, piUserId: 'u1', piName: '', divisionCode: '',
  abstract: '', problemStatement: '', objectives: '', expectedOutcomes: '',
  currentTrl: null, targetTrl: null, status: 'DRAFT', ...over,
} as Proposal);

const actionItem = (over: Partial<ActionItem>): ActionItem => ({
  id: 'a1', meeting_id: null, source: 'manual', task: 'Prepare agenda',
  assigned_to: 'Dr. A Kumar', deadline: '2026-07-10', status: 'Pending',
  completed_at: null, notes: '', ...over,
});

const ticket = (over: Partial<Ticket>): Ticket => ({
  id: 't1', token: 'TK-1', subject: 'AC not working', category: 'Infrastructure',
  urgency: 'Medium', description: '', submitted_by: 'u9', assigned_to: 'u1',
  status: 'Open', created_at: '', updated_at: '', resolved_at: null, ...over,
} as Ticket);

const contribution = (over: Partial<ContributionRequest>): ContributionRequest => ({
  id: 'cr1', domain: 'equipment', recordRef: 'UI-1', divisionCode: 'D1',
  title: 'Confirm AMC date', reason: '', link: null, requestedBy: 'u9',
  assigneeId: 'u1', delegateId: null, status: 'open', dueDate: '2026-12-01',
  prefill: {}, response: null, createdAt: '', resolvedAt: null, ...over,
});

describe('deriveMyActions', () => {
  it('returns empty for no inputs', () => {
    expect(deriveMyActions(base)).toEqual([]);
  });

  it('surfaces own draft PMS report, not others or submitted', () => {
    const out = deriveMyActions({
      ...base,
      reports: [
        report({}),
        report({ id: 'r2', scientistId: 'u2' }),
        report({ id: 'r3', status: 'SUBMITTED' }),
      ],
    });
    expect(out).toHaveLength(1);
    expect(out[0].link).toBe('/pms/reports/r1/edit');
  });

  it('surfaces pending evaluations assigned to me', () => {
    const out = deriveMyActions({
      ...base,
      evaluations: [
        evaluation({}),
        evaluation({ id: 'e2', status: 'COMPLETED' }),
        evaluation({ id: 'e3', evaluatorId: 'u2' }),
      ],
    });
    expect(out.map(a => a.id)).toEqual(['eval-e1']);
  });

  it('surfaces own draft/revision proposals; review queue only for reviewer roles', () => {
    const proposals = [
      proposal({}),
      proposal({ id: 'p2', status: 'REVISION_REQUESTED' }),
      proposal({ id: 'p3', piUserId: 'u2', status: 'SUBMITTED' }),
    ];
    const scientist = deriveMyActions({ ...base, proposals });
    expect(scientist.map(a => a.id).sort()).toEqual(['prop-p1', 'prop-p2']);

    const pme = deriveMyActions({ ...base, role: 'PME', proposals });
    expect(pme.map(a => a.id)).toContain('prop-review-p3');
    // HR no longer reviews proposals: the chain is PME's (20261111000001).
    expect(deriveMyActions({ ...base, role: 'HRAdmin', proposals }).map(a => a.id)).not.toContain('prop-review-p3');

    const recommended = [proposal({ id: 'p4', piUserId: 'u2', status: 'RECOMMENDED', track: 'ULIP' })];
    expect(deriveMyActions({ ...base, role: 'Director', proposals: recommended }).map(a => a.id)).toEqual(['prop-review-p4']);
  });

  it('lists progress reports and called reviews owed on the user\'s projects, with their due date', () => {
    const out = deriveMyActions({ ...base, dueSlots: [
      { slotId: 's1', projectId: 'P1', projectNo: 'ULIP-1', kind: 'PROGRESS_REPORT', body: 'Progress report', periodLabel: 'H1 2027-28', dueDate: '2027-10-15' },
      { slotId: 's2', projectId: 'P1', projectNo: 'ULIP-1', kind: 'CALLED_REVIEW', body: 'Review called by the Director', periodLabel: 'Called', dueDate: '2027-10-20' },
    ] });
    expect(out.map(a => [a.id, a.label, a.due])).toEqual([
      ['slot-s1', 'Progress report due — ULIP-1', '2027-10-15'],
      ['slot-s2', 'Review called — ULIP-1', '2027-10-20'],
    ]);
  });

  it('lists change-request steps the user is to record', () => {
    const out = deriveMyActions({ ...base, changeSteps: [
      { stepId: 'c1', changeId: 'r1', projectId: 'P1', projectNo: 'FTT040511', changeKind: 'REAPPROPRIATION', stepKind: 'FINANCE', submittedAt: null },
    ] });
    expect(out.map(a => [a.label, a.detail, a.link])).toEqual([
      ['Change request to record — FTT040511', 'Move money between heads · Finance', '/projects/P1?tab=changes'],
    ]);
  });

  it('reminds a PI of a completion report due, and a reviewer of a step to record', () => {
    const out = deriveMyActions({ ...base, closureItems: [
      { item: 'due', projectId: 'P1', projectNo: 'ULIP-1', stepId: null, stepKind: null, endDate: '2026-03-31' },
      { item: 'step', projectId: 'P2', projectNo: 'FTT040511', stepId: 's9', stepKind: 'COMPETENT_AUTHORITY', endDate: null },
    ] });
    expect(out.map(a => [a.label, a.detail, a.due])).toEqual([
      ['Completion report due — ULIP-1', 'Write what the project did and learned; it closes the project', '2026-03-31'],
      ['Completion report to record — FTT040511', 'DG, CSIR closure', null],
    ]);
  });

  it('surfaces own draft/revision progress reports; review queue only for reviewers', () => {
    const progressReports = [
      progressReport({}),
      progressReport({ id: 'g2', status: 'REVISION_REQUESTED' }),
      progressReport({ id: 'g3', submittedBy: 'u2', status: 'SUBMITTED' }),
    ];
    const scientist = deriveMyActions({ ...base, progressReports });
    expect(scientist.map(a => a.id).sort()).toEqual(['pr-g1', 'pr-g2']);

    const hod = deriveMyActions({ ...base, role: 'HOD', progressReports });
    expect(hod.map(a => a.id)).toContain('pr-review-g3');
  });

  it('surfaces assigned action items and open tickets, sorted due-first', () => {
    const out = deriveMyActions({
      ...base,
      actionItems: [actionItem({}), actionItem({ id: 'a2', status: 'Completed' })],
      tickets: [ticket({}), ticket({ id: 't2', status: 'Resolved' })],
    });
    expect(out.map(a => a.id)).toEqual(['ai-a1', 'tk-t1']); // dated action item first
  });

  it('alerts watchers to imminent retirements, but not non-watchers', () => {
    const staff = [
      staffMember({}),                                            // 0.3y → within horizon
      staffMember({ ID: 's2', Name: 'Dr Young', DOB: dobForYearsToRetire(9) }), // far off
      staffMember({ ID: 's3', Name: 'No DOB', DOB: '' }),         // unknown
    ];
    const director = deriveMyActions({ ...base, role: 'Director', staff });
    expect(director.map(a => a.id)).toEqual(['retire-s1']);
    expect(director[0].link).toBe('/staff/analytics?view=service');

    const scientist = deriveMyActions({ ...base, role: 'Scientist', staff });
    expect(scientist).toEqual([]); // Scientist is not a retirement watcher
  });

  it('alerts HR to contracts ending soon, and the holder to their own', () => {
    const cs = [
      contractStaff({}),                                          // 30d → soon
      contractStaff({ id: 'cs2', Name: 'Mr Late', ContractEndDate: daysFromNow(200) }), // far off
    ];
    const hr = deriveMyActions({ ...base, role: 'HRAdmin', contractStaff: cs });
    expect(hr.map(a => [a.id, a.link])).toEqual([['contract-cs1', '/staff/contract']]);

    // The contract holder sees their own even without a watcher role.
    const self = deriveMyActions({ ...base, role: 'ProjectStaff', staffName: 'Mr B Temp', contractStaff: cs });
    expect(self.map(a => a.id)).toEqual(['contract-cs1']);
    expect(self[0].label).toBe('Your engagement ends soon');
  });
});

describe('deriveMyActions — contribution requests', () => {
  it('lists an open request assigned to me with link /work?r=<id> and its due date', () => {
    const out = deriveMyActions({ ...base, contributions: [contribution({})] });
    expect(out).toEqual([{
      id: 'cr-cr1', kind: 'contribution', label: 'Data request',
      detail: 'Confirm AMC date', due: '2026-12-01', link: '/work?r=cr1',
    }]);
  });

  it('lists a request where I am the delegate', () => {
    const out = deriveMyActions({ ...base, contributions: [contribution({ assigneeId: 'u2', delegateId: 'u1' })] });
    expect(out.map(a => a.label)).toEqual(['Data request']);
  });

  it('lists a submitted request I requested as "Update awaiting your review"', () => {
    const out = deriveMyActions({
      ...base,
      contributions: [contribution({ requestedBy: 'u1', assigneeId: 'u2', status: 'submitted' })],
    });
    expect(out.map(a => a.label)).toEqual(['Update awaiting your review']);
  });

  it('reviews by any held role, not just the active one', () => {
    const submitted = contribution({ assigneeId: 'u2', status: 'submitted' });
    expect(deriveMyActions({ ...base, contributions: [submitted] })).toEqual([]);
    const out = deriveMyActions({ ...base, roles: ['Scientist', 'HRAdmin'], contributions: [submitted] });
    expect(out.map(a => a.label)).toEqual(['Update awaiting your review']);
  });

  it('omits done, declined and blocked requests', () => {
    const out = deriveMyActions({
      ...base,
      contributions: (['done', 'declined', 'blocked'] as const).map((status, i) =>
        contribution({ id: `c${i}`, requestedBy: 'u1', status })),
    });
    expect(out).toEqual([]);
  });
});

describe('dueUrgency', () => {
  const now = new Date('2026-10-31T10:00:00Z');
  it.each([
    [null, 'none'],
    ['2026-06-12', 'overdue'],
    ['2026-10-30', 'overdue'],
    ['2026-10-31', 'soon'],
    ['2026-11-14', 'soon'],
    ['2026-11-15', 'later'],
  ] as const)('%s → %s', (due, expected) => {
    expect(dueUrgency(due, now)).toBe(expected);
  });
});

describe('deriveMyActions — work that was missing or already closed', () => {
  const cycle = (over: Partial<AppraisalCycle> = {}): AppraisalCycle => ({
    id: 'c1', name: '2026', startDate: '2026-04-01', endDate: '2027-03-31', status: 'OPEN', createdAt: '', ...over,
  });
  const plan = (over: Partial<PMSAWP>) => ({ id: 'w1', staffId: 'S1', reportingYear: '2026-27', status: 'DRAFT', ...over }) as PMSAWP;

  beforeEach(() => { vi.useFakeTimers({ now: new Date('2026-05-10T06:00:00Z') }); });
  afterEach(() => { vi.useRealTimers(); });

  it('leaves out closed committee tasks and keeps a blocked one', () => {
    const actionItems = (['Completed', 'Verified', 'Dropped', 'Blocked'] as const).map((status) => actionItem({ id: status, status }));
    expect(deriveMyActions({ ...base, actionItems }).map((a) => a.id)).toEqual(['ai-Blocked']);
  });

  it('links a committee task to its meeting when the meeting is known', () => {
    const meetings = [{ id: 'm1', committee_id: 'c1' } as Meeting];
    const links = (meeting_id: string | null) =>
      deriveMyActions({ ...base, meetings, actionItems: [actionItem({ meeting_id })] })[0].link;
    expect([links('m1'), links('m2'), links(null)]).toEqual(['/committees/c1/meetings/m1', '/committees', '/committees']);
  });

  it('asks for a self-appraisal that is not started', () => {
    expect(deriveMyActions({ ...base, cycles: [cycle(), cycle({ id: 'c0', status: 'CLOSED' })] })).toEqual([
      expect.objectContaining({
        id: 'pms-start-c1', kind: 'pms-draft', label: 'Self-appraisal not started', due: '2027-05-15', link: '/pms/reports/new',
      }),
    ]);
    for (const role of ['HOD', 'DivisionHead'] as const) expect(deriveMyActions({ ...base, role, cycles: [cycle()] })).toHaveLength(1);
    for (const role of ['Director', 'Technician', 'HRAdmin'] as const) expect(deriveMyActions({ ...base, role, cycles: [cycle()] })).toEqual([]);
    expect(deriveMyActions({ ...base, cycles: [cycle()], reports: [report({ status: 'FINALIZED' })] })).toEqual([]);
    expect(deriveMyActions({ ...base, cycles: [cycle()], reports: [report({ scientistId: 'u2' })] })).toHaveLength(1);
    expect(deriveMyActions(base)).toEqual([]);
  });

  it('gives the draft report the same last date, 15 May after the year', () => {
    const [a] = deriveMyActions({ ...base, reports: [report({ cycle: cycle() })] });
    expect([a.id, a.due]).toEqual(['pms-r1', '2027-05-15']);
  });

  it('does not ask for a self-appraisal that the person cannot start', () => {
    const start = (Designation: string) => deriveMyActions({
      ...base, cycles: [cycle()], ownStaffId: 'S1', staff: [{ ID: 'S1', Name: 'A', Designation } as StaffMember],
    });
    expect(start('Senior Scientist')).toHaveLength(1);
    expect(start('Section Officer')).toEqual([]);
    vi.setSystemTime(new Date('2027-12-01T06:00:00Z'));
    expect(start('Senior Scientist')).toEqual([]);
  });

  it('after 15 May leaves out a draft plan and says what to do with a returned one', () => {
    const workPlans = [plan({}), plan({ id: 'w2', status: 'RETURNED' }), plan({ id: 'w5', status: 'RETURNED', reportingYear: '2025-26' })];
    vi.setSystemTime(new Date('2026-05-16T06:00:00Z'));
    expect(deriveMyActions({ ...base, workPlans, ownStaffId: 'S1' }).map((a) => [a.id, a.due, a.detail])).toEqual([
      ['awp-w2', null, '2026-27 · The last date has passed. Ask HR to forward it.'],
    ]);
  });

  it('lists the own work plan in draft or returned, not the plan of another person', () => {
    const workPlans = [
      plan({}), plan({ id: 'w2', status: 'RETURNED' }), plan({ id: 'w3', status: 'WITH_RO' }), plan({ id: 'w4', staffId: 'S2' }),
    ];
    const out = deriveMyActions({ ...base, workPlans, ownStaffId: 'S1' });
    expect(out.map((a) => [a.id, a.kind, a.label, a.link, a.due])).toEqual([
      ['awp-w1', 'work-plan', 'Work plan not sent yet', '/pms/awp?year=2026-27', '2026-05-15'],
      ['awp-w2', 'work-plan', 'Work plan came back for changes', '/pms/awp?year=2026-27', '2026-05-15'],
    ]);
    expect(deriveMyActions({ ...base, workPlans: [plan({ staffId: '' })], ownStaffId: '' })).toEqual([]);
    expect(deriveMyActions({ ...base, workPlans })).toEqual([]);
  });

  it('does not repeat a due report that the user already writes', () => {
    const dueSlots = [{ slotId: 's1', projectId: 'P1', projectNo: 'P1', kind: 'PROGRESS_REPORT' as const, body: 'Progress report', periodLabel: 'Q1 2026-27', dueDate: '2026-08-01' }];
    const idsFor = (over: Partial<ProjectReport>) =>
      deriveMyActions({ ...base, dueSlots, progressReports: [progressReport(over)] }).map((a) => a.id);
    expect(idsFor({})).toEqual(['pr-g1']);
    expect(idsFor({ status: 'REVISION_REQUESTED' })).toEqual(['pr-g1']);
    expect(idsFor({ periodLabel: 'Q2 2026-27' })).toContain('slot-s1');
    expect(idsFor({ projectNo: 'P2' })).toContain('slot-s1');
  });

  it('gives a subject key to review tasks only', () => {
    const out = deriveMyActions({
      ...base, role: 'MasterAdmin',
      proposals: [
        proposal({}), proposal({ id: 'p3', piUserId: 'u2', status: 'SUBMITTED' }), proposal({ id: 'p5', piUserId: 'u2', status: 'APPROVED' }),
      ],
      progressReports: [progressReport({}), progressReport({ id: 'g3', submittedBy: 'u2', status: 'SUBMITTED' })],
      changeSteps: [{ stepId: 'c1', changeId: 'r1', projectId: 'P1', projectNo: 'F1', changeKind: 'REAPPROPRIATION', stepKind: 'FINANCE', submittedAt: null }],
    });
    expect(Object.fromEntries(out.map((a) => [a.id, a.subjectKey]))).toEqual({
      'prop-p1': undefined, 'prop-review-p3': 'proposal:p3', 'prop-sanction-p5': undefined,
      'pr-g1': undefined, 'pr-review-g3': 'project_report:g3', 'change-c1': 'project_change:r1',
    });
  });
});

describe('MasterAdmin and covered roles', () => {
  const input: MyActionsInput = {
    ...base, userId: 'boss', role: 'MasterAdmin', roles: ['MasterAdmin', 'HRAdmin', 'SystemAdmin'],
    proposals: [proposal({ id: 'p1', status: 'SUBMITTED' }), proposal({ id: 'p2', status: 'APPROVED' })],
    progressReports: [progressReport({ id: 'g1', status: 'SUBMITTED' })],
    staff: [staffMember({ ID: 's1' })],
    contractStaff: [contractStaff({ id: 'cs1' })],
  };
  const all = ['contract-cs1', 'pr-review-g1', 'prop-review-p1', 'prop-sanction-p2', 'retire-s1'];
  const ids = (over: Partial<MyActionsInput>) => deriveMyActions({ ...input, ...over }).map(a => a.id).sort();

  it('keeps every task while nothing is known about the cover', () => {
    expect(ids({})).toEqual(all);
    expect(ids({ coveredRoles: [] })).toEqual(all);
  });

  it.each([
    ['PME', ['contract-cs1', 'pr-review-g1', 'retire-s1']],
    ['Director', ['contract-cs1', 'prop-review-p1', 'prop-sanction-p2']],
    ['HRAdmin', ['prop-review-p1', 'prop-sanction-p2']],
  ] as const)('leaves out the work of %s when that role is covered', (role, left) => {
    expect(ids({ coveredRoles: [role] })).toEqual(left);
  });

  it('leaves a data update to HR Admin, but not one that they asked for', () => {
    const contributions = [
      contribution({ id: 'k1', requestedBy: 'u5', assigneeId: 'u2', status: 'submitted' }),
      contribution({ id: 'k2', requestedBy: 'boss', assigneeId: 'u2', status: 'submitted' }),
    ];
    const own = { proposals: [], progressReports: [], staff: [], contractStaff: [], contributions };
    expect(ids(own)).toEqual(['cr-k1', 'cr-k2']);
    expect(ids({ ...own, coveredRoles: ['HRAdmin'] })).toEqual(['cr-k2']);
  });

  it('changes nothing for the person who has the role', () => {
    expect(ids({ role: 'PME', roles: ['PME'], coveredRoles: ['PME'] })).toEqual(['prop-review-p1', 'prop-sanction-p2']);
  });

  it('keeps a task of their own', () => {
    expect(ids({ proposals: [proposal({ id: 'p9', piUserId: 'boss', status: 'DRAFT' })], coveredRoles: ['PME', 'HRAdmin'] })).toEqual(['prop-p9']);
  });
});
