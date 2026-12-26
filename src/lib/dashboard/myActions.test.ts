import { describe, it, expect } from 'vitest';
import { deriveMyActions, dueUrgency, type MyActionsInput } from './myActions';
import type { PMSReport, PMSEvaluation } from '../../types/pms';
import type { Proposal } from '../../types/proposal';
import type { ProjectReport } from '../../types/projectReport';
import type { ActionItem, Ticket, StaffMember, ContractStaff, ContributionRequest } from '../../types';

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
