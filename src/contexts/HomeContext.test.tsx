import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HomeProvider, useHome } from './HomeContext';

const h = vi.hoisted(() => {
  type Res = { data: unknown; error: { message: string } | null };
  const s = {
    user: { id: 'u1', roles: ['Scientist'], activeRole: 'Scientist' },
    rpc: {} as Record<string, Res | Promise<Res>>,
    tables: {} as Record<string, Res>,
    calls: [] as string[],
    pms: { reports: [], evaluations: [], cycles: [] as unknown[], isLoading: false, error: null as string | null, refreshData: vi.fn() },
    awp: { awps: [], isLoading: false, error: null as string | null, refresh: vi.fn() },
    proposals: { proposals: [], isLoading: false, error: null as string | null, refresh: vi.fn() },
    reports: { reports: [], isLoading: false, error: null as string | null, refresh: vi.fn() },
    data: {
      currentStaff: null, staff: [], actionItems: [], meetings: [], contractStaff: [], contributionRequests: [], dataStewards: [],
      tickets: [{ id: 't1', subject: 'AC not working', assigned_to: 'u1', submitted_by: 'u9', status: 'Open' }],
      isLoading: false, refreshData: vi.fn(),
    },
    loadFailed: false,
  };
  const toast = { push: vi.fn(), dismiss: vi.fn() };
  const empty = { data: [], error: null };
  const supabase = {
    rpc: (fn: string) => { s.calls.push(fn); return Promise.resolve(s.rpc[fn] ?? empty); },
    from: (table: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'order', 'limit', 'gte', 'gt', 'delete']) b[m] = () => b;
      b.then = (ok: (v: unknown) => unknown) => Promise.resolve(s.tables[table] ?? empty).then(ok);
      return b;
    },
  };
  return { s, supabase, toast };
});

vi.mock('../utils/supabaseClient', () => ({ supabase: h.supabase, isProvisioned: () => true }));
vi.mock('./AuthContext', () => ({ useAuth: () => ({ user: h.s.user, activeRole: h.s.user.activeRole }) }));
vi.mock('./DataContext', () => ({ useData: () => h.s.data, useDataLoadFailed: () => h.s.loadFailed }));
vi.mock('./PMSContext', () => ({ usePMS: () => h.s.pms }));
vi.mock('./AWPContext', () => ({ useAWP: () => h.s.awp }));
vi.mock('./ProposalsContext', () => ({ useProposals: () => h.s.proposals }));
vi.mock('./ProjectReportsContext', () => ({ useProjectReports: () => h.s.reports }));
vi.mock('./ToastContext', () => ({ useToast: () => h.toast }));

const decision = { kind: 'WORK_PLAN_RO', subject_type: 'work_plan', subject_id: 'w1', title: 'Work plan: Dr. A', days_waiting: 3, link: '/pms/awp/inbox' };
const priority = { id: 'p1', assignee_user_id: 'u1', asked_by: 'u2', title: 'Send fund statement', reason: '', wanted_by: '2099-01-02', link: '/projects', status: 'OPEN' };
const failed = { data: null, error: { message: 'down' } };

const setup = () => renderHook(() => useHome(), { wrapper: HomeProvider });
const ids = (r: { current: ReturnType<typeof useHome> }) => r.current.todo.map((i) => i.id);

const dataAtStart = h.s.data;

describe('HomeContext: one to-do list', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    h.s.user = { id: 'u1', roles: ['Scientist'], activeRole: 'Scientist' };
    h.s.rpc = { my_decisions: { data: [decision], error: null } };
    h.s.tables = { work_priorities: { data: [priority], error: null } };
    h.s.calls = [];
    h.s.pms = { ...h.s.pms, cycles: [], isLoading: false, error: null };
    h.s.proposals = { ...h.s.proposals, error: null };
    h.s.awp = { ...h.s.awp, error: null };
    h.s.loadFailed = false;
    h.s.data = dataAtStart;
    h.toast.push.mockClear();
    h.toast.dismiss.mockClear();
  });

  it('joins a priority, a decision and a task after ensureLoaded', async () => {
    const { result } = setup();
    expect(result.current.todoReady).toBe(false);
    act(() => result.current.ensureLoaded());
    await waitFor(() => expect(result.current.todoReady).toBe(true));
    expect(ids(result)).toEqual(['priority:p1', 'decision:work_plan:w1', 'tk-t1']);
    expect(result.current.doNext?.id).toBe('decision:work_plan:w1');
    expect(result.current.nextUp.map((i) => i.id)).toEqual(['tk-t1']);
    expect(result.current.todoIncomplete).toBe(false);
  });

  it.each(['my_decisions', 'my_due_project_slots', 'my_change_steps', 'my_closure_items'])(
    'says that the list is incomplete when %s fails, and keeps the task', async (fn) => {
      h.s.rpc[fn] = failed;
      const { result } = setup();
      act(() => result.current.ensureLoaded());
      await waitFor(() => expect(result.current.todoIncomplete).toBe(true));
      expect(ids(result)).toContain('tk-t1');
    });

  it('says that the list is incomplete when the priorities or another provider fail', async () => {
    h.s.tables.work_priorities = failed;
    const first = setup();
    act(() => first.result.current.ensureLoaded());
    await waitFor(() => expect(first.result.current.todoIncomplete).toBe(true));

    h.s.tables.work_priorities = { data: [], error: null };
    h.s.proposals = { ...h.s.proposals, error: 'down' };
    const { result } = setup();
    expect(result.current.todoIncomplete).toBe(false); // nothing asked for the list yet
    act(() => result.current.ensureLoaded());
    await waitFor(() => expect(result.current.todoReady).toBe(true));
    expect(result.current.todoIncomplete).toBe(true);
    await act(() => result.current.refreshHome());
    expect(h.s.proposals.refresh).toHaveBeenCalled();
    expect(h.s.awp.refresh).not.toHaveBeenCalled();
  });

  it('keeps the last decisions when a later load fails', async () => {
    const { result } = setup();
    act(() => result.current.ensureLoaded());
    await waitFor(() => expect(result.current.todoReady).toBe(true));
    h.s.rpc.my_decisions = failed;
    await act(() => result.current.refreshHome());
    expect(result.current.todoIncomplete).toBe(true);
    expect(ids(result)).toContain('decision:work_plan:w1');
  });

  it('asks for the cover of the roles only for an active MasterAdmin', async () => {
    const { result, rerender } = setup();
    act(() => result.current.ensureLoaded());
    await waitFor(() => expect(result.current.todoReady).toBe(true));
    expect(h.s.calls).not.toContain('admin_role_cover');
    expect(result.current.roleCover).toBeNull();

    h.s.rpc.admin_role_cover = { data: [{ role: 'PME', holders: 1, covered: true }], error: null };
    h.s.user = { ...h.s.user, roles: ['Scientist', 'MasterAdmin'], activeRole: 'MasterAdmin' };
    rerender();
    await waitFor(() => expect(result.current.roleCover).toEqual([{ role: 'PME', holders: 1, covered: true }]));

    h.s.user = { ...h.s.user, activeRole: 'Scientist' };
    rerender();
    await waitFor(() => expect(result.current.roleCover).toBeNull());
  });

  it('keeps the tasks and says so when the cover cannot be read', async () => {
    h.s.user = { id: 'u1', roles: ['MasterAdmin'], activeRole: 'MasterAdmin' };
    h.s.rpc.admin_role_cover = failed;
    const { result } = setup();
    act(() => result.current.ensureLoaded());
    await waitFor(() => expect(result.current.todoIncomplete).toBe(true));
    expect(result.current.roleCover).toBeNull();
    expect(ids(result)).toContain('tk-t1');
  });

  it('loads again each time a page opens the list, so finished work leaves it', async () => {
    const { result } = setup();
    act(() => result.current.ensureLoaded());
    await waitFor(() => expect(result.current.todoReady).toBe(true));
    const { ensureLoaded } = result.current;
    const before = h.s.calls.filter((c) => c === 'my_decisions').length;
    h.s.rpc.my_decisions = { data: [], error: null };
    act(() => ensureLoaded());
    await waitFor(() => expect(ids(result)).not.toContain('decision:work_plan:w1'));
    expect(h.s.calls.filter((c) => c === 'my_decisions')).toHaveLength(before + 1);
    expect(result.current.ensureLoaded).toBe(ensureLoaded);
    expect(result.current.todoReady).toBe(true);
  });

  it('does not show the list of the first user to the second user', async () => {
    const { result, rerender } = setup();
    act(() => result.current.ensureLoaded());
    await waitFor(() => expect(result.current.todoReady).toBe(true));

    let answer: (v: { data: unknown; error: null }) => void = () => {};
    h.s.rpc.my_decisions = new Promise((ok) => { answer = ok; });
    h.s.tables.work_priorities = { data: [], error: null };
    h.s.user = { id: 'u2', roles: ['Scientist'], activeRole: 'Scientist' };
    rerender();
    expect(result.current.todoReady).toBe(false);
    expect(ids(result)).toEqual([]);
    await act(async () => answer({ data: [], error: null }));
    await waitFor(() => expect(result.current.todoReady).toBe(true));
    expect(ids(result)).toEqual([]);
  });

  it('ignores an answer for the first user that comes after the change of user', async () => {
    let answer: (v: { data: unknown; error: null }) => void = () => {};
    h.s.rpc.my_decisions = new Promise((ok) => { answer = ok; });
    const { result, rerender } = setup();
    act(() => result.current.ensureLoaded());
    await waitFor(() => expect(h.s.calls).toContain('my_decisions'));
    h.s.rpc.my_decisions = { data: [], error: null };
    h.s.tables.work_priorities = { data: [], error: null };
    h.s.user = { id: 'u2', roles: ['Scientist'], activeRole: 'Scientist' };
    rerender();
    await waitFor(() => expect(result.current.todoReady).toBe(true));
    await act(async () => answer({ data: [decision], error: null }));
    expect(ids(result)).toEqual([]);
  });

  it('loads the proposals again when a page opens the list again', async () => {
    const { result } = setup();
    act(() => result.current.ensureLoaded());
    await waitFor(() => expect(result.current.todoReady).toBe(true));
    h.s.proposals.refresh.mockClear();
    act(() => result.current.ensureLoaded());
    await waitFor(() => expect(h.s.proposals.refresh).toHaveBeenCalledTimes(1));
  });

  it('does not say in the greeting that nothing waits before the list has loaded in full', async () => {
    h.s.data = { ...h.s.data, tickets: [], currentStaff: { ID: 'S1', Name: 'Dr. A', user_id: 'u1' } as never };
    h.s.tables.work_priorities = { data: [], error: null };
    h.s.rpc.my_decisions = failed;
    const { result } = setup();
    expect(result.current.greeting).toMatch(/, Dr\. A\.$/);
    act(() => result.current.ensureLoaded());
    await waitFor(() => expect(result.current.todoReady).toBe(true));
    expect(result.current.todoIncomplete).toBe(true);
    expect(result.current.greeting).toMatch(/, Dr\. A\.$/);
    h.s.rpc.my_decisions = { data: [], error: null };
    await act(() => result.current.refreshHome());
    expect(result.current.greeting).toMatch(/Nothing is waiting on you/);
  });

  it('does not say "Self-appraisal not started" while the PMS data loads or after it failed', async () => {
    const cycles = [{ id: 'c1', name: '2026', status: 'OPEN', endDate: '2099-01-31' }];
    for (const state of [{ isLoading: true, error: null }, { isLoading: false, error: 'down' }]) {
      h.s.pms = { ...h.s.pms, cycles, ...state };
      const { result, unmount } = setup();
      act(() => result.current.ensureLoaded());
      await waitFor(() => expect(ids(result)).toContain('decision:work_plan:w1'));
      expect(ids(result)).not.toContain('pms-start-c1');
      unmount();
    }
    h.s.pms = { ...h.s.pms, cycles, isLoading: false, error: null };
    const { result } = setup();
    act(() => result.current.ensureLoaded());
    await waitFor(() => expect(ids(result)).toContain('pms-start-c1'));
  });

  it('puts a task off, then Undo brings it back', async () => {
    h.s.rpc.home_snooze_tomorrow = { data: '2099-01-01', error: null };
    const { result } = setup();
    act(() => result.current.ensureLoaded());
    await waitFor(() => expect(result.current.todoReady).toBe(true));
    const item = result.current.todo.find((i) => i.action)!;
    act(() => result.current.snoozeTomorrow(item.action!));
    expect(ids(result)).not.toContain(item.id);
    await waitFor(() => expect(h.toast.push).toHaveBeenCalledWith(`Moved to tomorrow: ${item.action!.label} · ${item.action!.detail}`, 'info', expect.objectContaining({ label: 'Undo' })));
    const action = h.toast.push.mock.calls[0][2] as { label: string; onClick: () => void };
    h.s.tables.home_snoozes = { data: [{ item_key: item.id }], error: null };
    act(() => action.onClick());
    await waitFor(() => expect(ids(result)).toContain(item.id));
  });

  it('brings the item back and says so when the save fails', async () => {
    h.s.rpc.home_snooze_tomorrow = failed;
    const { result } = setup();
    act(() => result.current.ensureLoaded());
    await waitFor(() => expect(result.current.todoReady).toBe(true));
    const item = result.current.todo.find((i) => i.action)!;
    act(() => result.current.snoozeTomorrow(item.action!));
    await waitFor(() => expect(h.toast.push).toHaveBeenCalledWith('Could not move it to tomorrow. Try again.', 'error'));
    expect(ids(result)).toContain(item.id);
    expect(h.toast.push).not.toHaveBeenCalledWith(expect.stringContaining('Moved to tomorrow'), 'info', expect.anything());
  });

  it('keeps the item hidden and says so when Undo fails', async () => {
    h.s.rpc.home_snooze_tomorrow = { data: '2099-01-01', error: null };
    const { result } = setup();
    act(() => result.current.ensureLoaded());
    await waitFor(() => expect(result.current.todoReady).toBe(true));
    const item = result.current.todo.find((i) => i.action)!;
    act(() => result.current.snoozeTomorrow(item.action!));
    await waitFor(() => expect(h.toast.push).toHaveBeenCalledWith(`Moved to tomorrow: ${item.action!.label} · ${item.action!.detail}`, 'info', expect.objectContaining({ label: 'Undo' })));
    const action = h.toast.push.mock.calls[0][2] as { label: string; onClick: () => void };
    h.s.tables.home_snoozes = failed;
    act(() => action.onClick());
    await waitFor(() => expect(h.toast.push).toHaveBeenCalledWith('Could not undo. The item comes back tomorrow.', 'error'));
    expect(ids(result)).not.toContain(item.id);
  });
});
