import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { CommonDesk } from './CommonDesk';
import { ScientistView } from '../../pages/dashboards/ScientistView';

const mockState = {
  user: { id: 'u-sci', email: 'rao@ampri.res.in', roles: ['Scientist'], activeRole: 'Scientist' },
  staff: [
    {
      ID: 'ST-RAO', Name: 'Dr. A. Rao', Division: 'MSE', Email: 'rao@ampri.res.in',
      Designation: 'Principal Scientist', user_id: 'u-sci',
    },
  ],
  tickets: [
    { id: 't1', subject: 'AC Repair', submitted_by: 'u-sci', assigned_to: null, status: 'Open' },
  ],
  contributionRequests: [],
  calendarEvents: [],
  holidays: [],
  meetings: [],
  committeeMembers: [],
  actionItems: [],
  projects: [],
  projectStaff: [],
  phDStudents: [],
  proposals: [],
  home: {
    ownStaff: null as unknown,
    ownStaffId: 'ST-RAO',
    todayIso: '2026-11-22',
    actions: [],
    todo: [] as unknown[],
    todoReady: true,
    todoIncomplete: false,
    refreshHome: vi.fn(),
    doNext: null as unknown,
    nextUp: [] as unknown[],
    groupCounts: { research: 0, admin: 0, committee: 0 },
    greeting: 'Good morning, Dr. A. Rao. 1 thing waits for you.',
    snoozeTomorrow: vi.fn(),
    claimedKeys: new Set<string>(),
    registerClaimedKeys: vi.fn(),
    commonDeskCollapsed: false,
    toggleCommonDesk: vi.fn(),
    coPiProposalIds: new Set<string>(),
    milestonesByProject: {},
    reportTimers: [],
    myDayItems: [],
    myRequestsItems: [],
    requestCatalog: [],
  },
};

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: mockState.user, activeRole: 'Scientist' }),
}));
vi.mock('../../contexts/DataContext', () => ({
  useData: () => ({
    staff: mockState.staff,
    tickets: mockState.tickets,
    contributionRequests: mockState.contributionRequests,
    calendarEvents: mockState.calendarEvents,
    holidays: mockState.holidays,
    meetings: mockState.meetings,
    committeeMembers: mockState.committeeMembers,
    actionItems: mockState.actionItems,
    projects: mockState.projects,
    projectStaff: mockState.projectStaff,
    phDStudents: mockState.phDStudents,
  }),
}));
vi.mock('../../contexts/ProposalsContext', () => ({
  useProposals: () => ({ proposals: mockState.proposals }),
}));
vi.mock('../../contexts/HomeContext', () => ({
  useHome: () => mockState.home,
}));

describe('CommonDesk (CD0)', () => {
  beforeEach(() => {
    mockState.home.claimedKeys = new Set();
    mockState.home.todo = [];
    mockState.home.commonDeskCollapsed = false;
  });

  it('renders the four always-blocks and omits empty conditional blocks from the DOM', () => {
    render(<MemoryRouter><CommonDesk /></MemoryRouter>);
    expect(screen.getByRole('region', { name: 'My day' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'My requests' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Notices' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'People' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Waiting on me' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'My committees' })).toBeNull();
  });

  it('omits claimed items from right-column blocks (One item, one place)', () => {
    mockState.home.claimedKeys = new Set(['ticket-t1', 'act-1']);
    mockState.home.todo = [
      { id: 'act-1', group: 'task', label: 'Claimed item', detail: '', due: null, late: false, link: '/work' },
      { id: 'act-2', group: 'task', label: 'Unclaimed item', detail: '', due: '2026-11-25', late: false, link: '/work' },
    ];

    render(<MemoryRouter><CommonDesk /></MemoryRouter>);
    expect(screen.getByText('+1 on the left.')).toBeTruthy();
    expect(screen.queryByText('Claimed item')).toBeNull();
    expect(screen.getByText('Unclaimed item')).toBeTruthy();
  });
});

const taskItem = (over: Record<string, unknown> = {}) => {
  const action = {
    id: 'pr-1', kind: 'progress-report', label: 'Send progress report GAP-01', detail: 'Q3 due', due: '2026-11-28', link: '/reports/new',
    group: 'research', minutes: 15, consequence: 'At 7 days overdue, the HoD is notified.', ...over,
  };
  return { id: action.id, group: 'task', label: action.label, detail: action.detail, due: action.due, late: false, link: action.link, action };
};

describe('ScientistView (SH1)', () => {
  const show = () => render(<MemoryRouter><ScientistView /></MemoryRouter>);
  beforeEach(() => {
    mockState.home.doNext = null;
    mockState.home.nextUp = [];
    mockState.home.todoIncomplete = false;
    mockState.home.todoReady = true;
  });

  it('renders the unlinked sentence, the next items and "See all", and has no "Done" button', () => {
    mockState.home.ownStaff = null;
    mockState.home.greeting = 'Good morning. Your login is not linked to a staff record yet — ask an administrator to link it under People Links.';
    mockState.home.doNext = taskItem();
    mockState.home.nextUp = [taskItem({ id: 'qw-1', label: 'Confirm lab checklist' })];
    show();
    expect(screen.getByText(/not linked to a staff record/)).toBeTruthy();
    expect(screen.getByText('Send progress report GAP-01')).toBeTruthy();
    const card = screen.getByRole('region', { name: 'Next in my list' });
    expect(within(card).getByRole('link', { name: 'Confirm lab checklist' })).toBeTruthy();
    expect(within(card).getByRole('link', { name: 'See all' })).toHaveAttribute('href', '/work');
    expect(screen.queryByRole('button', { name: /done/i })).toBeNull();
    expect(screen.queryByLabelText(/Today progress/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tomorrow' }));
    expect(mockState.home.snoozeTomorrow).toHaveBeenCalledWith(expect.objectContaining({ id: 'pr-1' }));
  });

  it('can put a decision first, without "Tomorrow"', () => {
    mockState.home.doNext = {
      id: 'decision:project_leave:l1', group: 'decision', label: 'Leave: Ps One', detail: '', due: null, late: true, link: '/desk?tab=leave', daysWaiting: 9,
    };
    show();
    expect(screen.getByText('Leave: Ps One')).toBeTruthy();
    expect(screen.getByText(/9 days/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Tomorrow' })).toBeNull();
  });

  it('says "caught up" only when the list loaded in full', () => {
    const { unmount } = show();
    expect(screen.getByText(/You are caught up/)).toBeTruthy();
    unmount();
    mockState.home.todoIncomplete = true;
    const second = show();
    expect(screen.queryByText(/You are caught up/)).toBeNull();
    expect(screen.getByText(/Some items did not load/)).toBeTruthy();
    second.unmount();
    mockState.home.todoIncomplete = false;
    mockState.home.todoReady = false;
    show();
    expect(screen.queryByText(/You are caught up/)).toBeNull();
  });
});
