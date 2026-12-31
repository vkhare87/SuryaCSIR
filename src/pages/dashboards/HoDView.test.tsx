import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HoDView } from './HoDView';

const home = vi.hoisted(() => ({
  ownStaff: { Name: 'Dr. Hod' }, ownStaffId: 'S1', todayIso: '2026-12-31', registerClaimedKeys: vi.fn(), refreshHome: vi.fn(),
  decisions: [] as unknown[], todo: [] as unknown[], todoReady: true, todoIncomplete: false, answerTime: null, askedPriorities: [],
}));
vi.mock('../../contexts/HomeContext', () => ({ useHome: () => home }));
vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1', email: 'h@x', divisionCode: 'D1' }, activeRole: 'HOD' }),
}));
vi.mock('../../contexts/DataContext', () => ({
  useData: () => ({ staff: [], projects: [], equipment: [], meetings: [], committeeMembers: [] }),
}));
vi.mock('../../utils/supabaseClient', () => ({ supabase: null }));
vi.mock('./ScientistView', () => ({ ScientistView: () => null }));
vi.mock('../../components/home/common/DoFirstStrip', () => ({ DoFirstStrip: () => null }));
vi.mock('../../components/dashboard/InstituteSummaryStrip', () => ({ InstituteSummaryStrip: () => null }));
vi.mock('../../components/home/stage5/Stage5Cards', () => ({ DivisionUpwardReportCard: () => null }));
vi.mock('../../components/ExplainButton', () => ({ ExplainButton: () => null }));
vi.mock('../../components/home/leaders/DivisionPeopleBlock', () => ({ DivisionPeopleBlock: () => null }));
vi.mock('../../components/home/leaders/TechnologiesBlock', () => ({ TechnologiesBlock: () => null }));
vi.mock('../../components/home/leaders/OutsideThreadsBlock', () => ({ OutsideThreadsBlock: () => null }));

const task = { id: 'tk-1', group: 'task', label: 'A helpdesk task', detail: '', due: null, late: false, link: '/helpdesk/1' };
const decision = (i: number) => ({
  kind: 'WORK_PLAN_RO', subject_type: 'work_plan', subject_id: `w${i}`, title: `Work plan ${i}`, requester_user_id: null,
  waiting_since: '', quick: false, link: '/pms/awp/inbox', days_waiting: 2, open_question: false,
});
const show = () => render(<MemoryRouter><HoDView /></MemoryRouter>);
const card = () => within(screen.getByRole('region', { name: 'Waiting on your decision' }));

describe('HoDView: waiting on your decision', () => {
  beforeEach(() => { home.decisions = []; home.todo = [task]; home.todoReady = true; home.todoIncomplete = false; });

  it('shows decisions only', () => {
    show();
    expect(card().getByText('No approvals or reviews are waiting on you right now.')).toBeInTheDocument();
    expect(card().getByText('0 open')).toBeInTheDocument();
    expect(screen.queryByText('A helpdesk task')).not.toBeInTheDocument();
    expect(screen.queryByText(/cleared today/)).not.toBeInTheDocument();
    expect(card().getByRole('link', { name: 'See all' })).toHaveAttribute('href', '/work');
    expect(home.registerClaimedKeys).toHaveBeenLastCalledWith([]);
  });

  it('shows and claims the first six decisions', () => {
    home.decisions = Array.from({ length: 8 }, (_, i) => decision(i));
    show();
    expect(card().getAllByRole('listitem')).toHaveLength(6);
    expect(card().getByText('8 open')).toBeInTheDocument();
    expect(home.registerClaimedKeys).toHaveBeenLastCalledWith([0, 1, 2, 3, 4, 5].map((i) => `decision:work_plan:w${i}`));
  });

  it('does not say that nothing waits when the list did not load', () => {
    home.todoIncomplete = true;
    const { unmount } = show();
    expect(card().queryByText(/No approvals or reviews/)).not.toBeInTheDocument();
    expect(card().getByText('Some items did not load')).toBeInTheDocument();
    expect(screen.queryByText(/is on track today/)).not.toBeInTheDocument();
    unmount();
    home.todoIncomplete = false;
    home.todoReady = false;
    show();
    expect(card().queryByText(/No approvals or reviews/)).not.toBeInTheDocument();
  });
});
