import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import MyWork from './MyWork';
import { actOnContributionRequest } from '../lib/contributions/api';
import { updateEntityRecord } from '../lib/data/entityWrite';
import type { ContributionRequest, Role } from '../types';

vi.mock('../lib/contributions/api', () => ({
  actOnContributionRequest: vi.fn(async () => ({ ok: true })),
  listRequestEvents: vi.fn(async () => []),
}));
vi.mock('../lib/data/entityWrite', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/data/entityWrite')>()),
  updateEntityRecord: vi.fn(async () => ({ ok: true })),
}));
vi.mock('../components/ui/UserPicker', () => ({ UserPicker: () => <div>picker</div> }));
const push = vi.fn();
vi.mock('../contexts/ToastContext', () => ({ useToast: () => ({ push }) }));

let isMobile = false;
vi.mock('../contexts/UIContext', () => ({ useUI: () => ({ isMobile }) }));

let roles: Role[] = ['Scientist'];
vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1', roles, activeRole: roles[0] } }),
}));

const base: ContributionRequest = {
  id: 'r1', domain: 'equipment', recordRef: 'UI-1', divisionCode: 'IMD',
  title: 'Confirm SEM status', reason: 'Status looks stale', link: '/facilities/UI-1',
  requestedBy: 'u9', assigneeId: 'u1', delegateId: null, status: 'open', dueDate: null,
  prefill: { WorkingStatus: 'Working', amc_end_date: null }, response: null,
  createdAt: '2026-10-30T00:00:00Z', resolvedAt: null,
};
let requests: ContributionRequest[] = [];
const refreshContributions = vi.fn(async () => {});
vi.mock('../contexts/DataContext', () => ({
  useData: () => ({ contributionRequests: requests, dataStewards: [], staff: [], refreshContributions }),
  useDataLoading: () => false,
  useDataLoadFailed: () => false,
}));

const home = vi.hoisted(() => ({
  todayIso: '2026-12-31', todo: [] as unknown[], todoReady: true, todoIncomplete: false,
  ensureLoaded: vi.fn(), refreshHome: vi.fn(), snoozeTomorrow: vi.fn(),
}));
vi.mock('../contexts/HomeContext', () => ({ useHome: () => home }));

function renderAt(path: string) {
  render(<MemoryRouter initialEntries={[path]}><MyWork /></MemoryRouter>);
}

describe('MyWork', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isMobile = false;
    roles = ['Scientist'];
    requests = [
      base,
      { ...base, id: 'r2', title: 'Someone else', assigneeId: 'u7', requestedBy: 'u8' },
      {
        ...base, id: 'r4', title: 'Review SEM update', requestedBy: 'u1', assigneeId: 'u7',
        status: 'submitted', response: { WorkingStatus: 'Down' },
      },
    ];
  });

  it('shows only To do items for an assignee and opens ?r=<id>', () => {
    renderAt('/work?r=r1');
    expect(screen.getAllByText('Confirm SEM status').length).toBeGreaterThan(0);
    expect(screen.queryByText('Someone else')).not.toBeInTheDocument();
    expect(screen.queryByText('Review SEM update')).not.toBeInTheDocument();
    expect(screen.getByText('Status looks stale')).toBeInTheDocument();
  });

  it('submit sends only changed fields as response', async () => {
    renderAt('/work?r=r1');
    fireEvent.change(screen.getByLabelText('New Working Status'), { target: { value: 'Down' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit update' }));
    await waitFor(() => expect(actOnContributionRequest).toHaveBeenCalledWith(
      'r1', 'submit', { response: { WorkingStatus: 'Down' } }));
    expect(refreshContributions).toHaveBeenCalled();
  });

  it('accept writes the record then resolves the request', async () => {
    renderAt('/work?r=r4');
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(actOnContributionRequest).toHaveBeenCalledTimes(1));
    expect(vi.mocked(actOnContributionRequest).mock.calls[0].slice(0, 2)).toEqual(['r4', 'accept']);
    expect(updateEntityRecord).toHaveBeenCalledWith('equipment', 'UI-1', { WorkingStatus: 'Down' });
    expect(vi.mocked(updateEntityRecord).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(actOnContributionRequest).mock.invocationCallOrder[0]);
  });

  it('accept does not resolve when the record write fails', async () => {
    vi.mocked(updateEntityRecord).mockResolvedValueOnce({ ok: false, error: 'permission denied' });
    renderAt('/work?r=r4');
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(await screen.findByText(/permission denied/)).toBeInTheDocument();
    expect(actOnContributionRequest).not.toHaveBeenCalled();
  });

  it('accept refreshes state and explains partial completion when resolve fails after record write', async () => {
    vi.mocked(actOnContributionRequest).mockResolvedValueOnce({ ok: false, error: 'network timeout' });
    renderAt('/work?r=r4');
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(await screen.findByText(/Record updated, but could not mark request accepted: network timeout/)).toBeInTheDocument();
    expect(updateEntityRecord).toHaveBeenCalledTimes(1);
    expect(refreshContributions).toHaveBeenCalledTimes(1);
  });

  it('accept patches only allowed prefill fields, never the PK or extra columns', async () => {
    requests = [{
      ...base, id: 'r5', domain: 'projects', recordRef: 'P-1', requestedBy: 'u1', assigneeId: 'u7',
      status: 'submitted', prefill: { ProjectName: 'Old', ProjectID: 'P-1' },
      response: { ProjectName: 'New', ProjectID: 'P-2', owner_user_id: 'u666' },
    }];
    renderAt('/work?r=r5');
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(actOnContributionRequest).toHaveBeenCalledTimes(1));
    expect(updateEntityRecord).toHaveBeenCalledWith('projects', 'P-1', { ProjectName: 'New' });
  });

  it('submit form omits the PK even if it is in the prefill', () => {
    requests = [{ ...base, prefill: { ...base.prefill, UInsID: 'UI-1' } }];
    renderAt('/work?r=r1');
    expect(screen.queryByLabelText('New Instrument ID')).not.toBeInTheDocument();
    expect(screen.getByLabelText('New Working Status')).toBeInTheDocument();
  });

  it('without a record ref, accept only resolves and says so', async () => {
    requests = [{ ...requests[2], recordRef: null }];
    renderAt('/work?r=r4');
    expect(screen.getByText("These changes can't be applied automatically — update the records, then accept.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(actOnContributionRequest).toHaveBeenCalledTimes(1));
    expect(updateEntityRecord).not.toHaveBeenCalled();
  });

  it('hides the Unowned tab for a plain scientist', () => {
    renderAt('/work?tab=todo');
    expect(screen.queryByRole('tab', { name: /unowned/i })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /to do/i })).toBeInTheDocument();
  });

  it('requires a note before asking for clarification', async () => {
    renderAt('/work?r=r1');
    fireEvent.click(screen.getByRole('button', { name: 'Ask for clarification' }));
    expect(await screen.findByText('A note is required')).toBeInTheDocument();
    expect(actOnContributionRequest).not.toHaveBeenCalled();
  });

  it('shows not-found for an unknown id', () => {
    renderAt('/work?r=nope');
    expect(screen.getByText('Request not found or not shared with you')).toBeInTheDocument();
  });
});

describe('MyWork: the to-do list', () => {
  const task = (id: string, label: string, due: string | null, late = false) => {
    const action = { id, kind: 'ticket', label, detail: '', due, link: `/helpdesk/${id}`, group: 'admin', minutes: 5, consequence: '' };
    return { id, group: 'task', label, detail: '', due, late, link: action.link, action };
  };
  const senior = { id: 'priority:p1', group: 'senior', label: 'Send the budget', detail: 'The Director asks', due: '2027-01-02', late: false, link: '/' };
  const decision = { id: 'decision:project_leave:l1', group: 'decision', label: 'Leave: Ps One', detail: '', due: null, late: true, link: '/desk?tab=leave', daysWaiting: 9 };
  const names = () => screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent);
  const rowOf = (label: string) => within(screen.getByText(label).closest('li')!);

  beforeEach(() => {
    vi.clearAllMocks();
    isMobile = false;
    requests = [base];
    Object.assign(home, { todo: [senior, decision, task('t1', 'Late task', '2026-12-20', true), task('t2', 'Next month', '2027-01-20')], todoReady: true, todoIncomplete: false });
  });

  it('opens with the count, the three groups in order, and loads the list', () => {
    renderAt('/work');
    expect(screen.getByRole('tab', { name: 'To do 4' })).toHaveAttribute('aria-selected', 'true');
    expect(names()).toEqual(['Asked by my seniors 1', 'Waits for my decision 1', 'My own tasks 2']);
    expect(home.ensureLoaded).toHaveBeenCalled();
    expect(screen.queryByText('Confirm SEM status')).not.toBeInTheDocument();
  });

  it('has no heading for an empty group', () => {
    home.todo = [decision];
    renderAt('/work');
    expect(names()).toEqual(['Waits for my decision 1']);
  });

  it('shows why each row is urgent and opens its page', () => {
    renderAt('/work');
    expect(rowOf('Send the budget').getByText('by 2 Jan')).toBeInTheDocument();
    expect(rowOf('Leave: Ps One').getByText('9 days')).toBeInTheDocument();
    expect(rowOf('Late task').getByText(/late/)).toBeInTheDocument();
    expect(rowOf('Leave: Ps One').getByRole('link', { name: 'Open Leave: Ps One' })).toHaveAttribute('href', '/desk?tab=leave');
    expect(screen.queryByRole('button', { name: /approve/i })).not.toBeInTheDocument();
  });

  it('adds the year to a date of a past year', () => {
    home.todo = [task('t3', 'Very late', '2025-10-15', true), task('t4', 'This year', '2026-10-15', true)];
    renderAt('/work');
    expect(rowOf('Very late').getByText('by 15 Oct 2025 · late')).toBeInTheDocument();
    expect(rowOf('This year').getByText('by 15 Oct · late')).toBeInTheDocument();
  });

  it('offers "Tomorrow" only for a task that can wait', () => {
    renderAt('/work');
    const buttons = screen.getAllByRole('button', { name: /^Tomorrow/ });
    expect(buttons).toHaveLength(1);
    expect(rowOf('Next month').getByRole('button', { name: /^Tomorrow/ })).toBe(buttons[0]);
    fireEvent.click(buttons[0]);
    expect(home.snoozeTomorrow).toHaveBeenCalledWith(expect.objectContaining({ id: 't2', kind: 'ticket' }));
  });

  it('says that nothing waits only when all items loaded', () => {
    home.todo = [];
    renderAt('/work');
    expect(screen.getByText('Nothing waits for you')).toBeInTheDocument();
    cleanup();
    home.todoIncomplete = true;
    renderAt('/work');
    expect(screen.queryByText('Nothing waits for you')).not.toBeInTheDocument();
    expect(screen.getByText('Some items did not load')).toBeInTheDocument();
    cleanup();
    Object.assign(home, { todoReady: false, todoIncomplete: false });
    renderAt('/work');
    expect(screen.queryByText('Nothing waits for you')).not.toBeInTheDocument();
    expect(screen.queryByText('Some items did not load')).not.toBeInTheDocument();
  });

  it('opens "Data requests" for its links, and "To do" goes back', () => {
    for (const path of ['/work?r=r1', '/work?tab=unowned']) {
      renderAt(path);
      expect(screen.getByRole('tab', { name: 'Data requests' })).toHaveAttribute('aria-selected', 'true');
      cleanup();
    }
    renderAt('/work?r=r1');
    fireEvent.click(screen.getByRole('tab', { name: 'To do 4' }));
    expect(screen.getByText('Late task')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Data requests' }));
    expect(screen.getByText('Confirm SEM status')).toBeInTheDocument();
    expect(screen.queryByText('Late task')).not.toBeInTheDocument();
  });

  it('on a phone keeps the buttons, and Tomorrow only on a task that can wait', () => {
    isMobile = true;
    renderAt('/work');
    expect(screen.getAllByTestId('swipe-row')).toHaveLength(4);
    expect(screen.getAllByRole('link', { name: /^Open / })).toHaveLength(4);
    expect(screen.getAllByRole('button', { name: /^Tomorrow/ })).toHaveLength(1);
  });

  it('has no swipe rows on a computer', () => {
    renderAt('/work');
    expect(screen.queryByTestId('swipe-row')).not.toBeInTheDocument();
  });
});
