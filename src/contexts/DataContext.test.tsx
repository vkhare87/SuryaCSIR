import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useEffect } from 'react';
import { render, renderHook, screen, waitFor, act } from '@testing-library/react';
import { DataProvider, useData, useDataLoadFailed } from './DataContext';

const { from, auth, push, tableRows, queryCalls } = vi.hoisted(() => {
  const tableRows: Record<string, (ctx?: { eqs: Array<[string, unknown]>; range: [number, number] }) => Promise<{ data: unknown[]; error: { message: string; code?: string } | null }>> = {};
  const queryCalls: Array<{ table: string; eqs: Array<[string, unknown]>; range: [number, number] }> = [];
  const from = vi.fn((table: string) => {
    const eqs: Array<[string, unknown]> = [];
    const builder: Record<string, unknown> = {};
    for (const m of ['select', 'order', 'neq', 'not', 'limit', 'upsert']) builder[m] = () => builder;
    builder.eq = (col: string, val: unknown) => {
      eqs.push([col, val]);
      return builder;
    };
    builder.range = async (fromIdx: number, toIdx: number) => {
      queryCalls.push({ table, eqs: [...eqs], range: [fromIdx, toIdx] });
      return tableRows[table] ? tableRows[table]({ eqs, range: [fromIdx, toIdx] }) : { data: [], error: null };
    };
    return builder;
  });
  return {
    from,
    tableRows,
    queryCalls,
    // The real push is a stable useCallback; a fresh vi.fn per render would reload forever.
    push: vi.fn(),
    auth: {
      current: {
        user: null as { id: string } | null,
        isAuthenticated: false,
        role: null as string | null,
        roles: [] as string[],
        divisionCode: null as string | null,
      },
    },
  };
});

vi.mock('../utils/supabaseClient', () => ({ supabase: { from }, isProvisioned: () => true }));
vi.mock('./AuthContext', () => ({ useAuth: () => auth.current }));
vi.mock('./ToastContext', () => ({ useToast: () => ({ push }) }));
vi.mock('./FeatureControlContext', () => ({ useFeatureControls: () => ({ canAccess: () => false }) }));

function Probe({ onReady }: { onReady?: (ctx: ReturnType<typeof useData>) => void }) {
  const ctx = useData();
  onReady?.(ctx);
  return (
    <div>
      <div data-testid="staff">{ctx.staff.map(s => s.ID).join(',')}</div>
      <div data-testid="projects">{ctx.projects.map(p => p.ProjectID).join(',')}</div>
      <div data-testid="equipment">{ctx.equipment.map(e => e.UInsID).join(',')}</div>
      <div data-testid="vacancies">{ctx.vacancyAdvertisements.map(v => v.id).join(',')}</div>
      <div data-testid="milestones">{ctx.phdMilestones.map(m => m.id).join(',')}</div>
    </div>
  );
}

describe('DataProvider boot load and scoping (BUG-12)', () => {
  beforeEach(() => {
    from.mockClear();
    queryCalls.length = 0;
    for (const k of Object.keys(tableRows)) delete tableRows[k];
    auth.current = { user: null, isAuthenticated: false, role: null, roles: [], divisionCode: null };
  });

  it('sends no request before auth resolves, scopes divisions in-memory, and preserves multi-role access', async () => {
    tableRows.staff = async () => ({
      data: [
        { ID: 'S1', Name: 'A', Division: 'MSE' },
        { ID: 'S2', Name: 'B', Division: 'CMD' },
      ],
      error: null,
    });
    tableRows.projects = async () => ({
      data: [
        { ProjectID: 'P1', ProjectNo: 'GAP-1', DivisionCode: 'MSE' },
        { ProjectID: 'P2', ProjectNo: 'GAP-2', DivisionCode: 'CMD' },
      ],
      error: null,
    });
    tableRows.equipment = async () => ({
      data: [
        { UInsID: 'E1', Name: 'SEM', Division: 'MSE' },
        { UInsID: 'E2', Name: 'XRD', Division: 'CMD' },
      ],
      error: null,
    });
    tableRows.vacancy_advertisements = async () => ({
      data: [{ id: 'VA-1', title: 'Scientist B', status: 'Open', drive_stage: 'Application Started' }],
      error: null,
    });

    const { rerender } = render(<DataProvider><Probe /></DataProvider>);
    await new Promise(r => setTimeout(r, 0));
    expect(from).not.toHaveBeenCalled();

    // User has both Director and DivisionHead assigned; starts as DivisionHead for MSE.
    auth.current = {
      user: { id: 'u1' },
      isAuthenticated: true,
      role: 'DivisionHead',
      roles: ['Director', 'DivisionHead'],
      divisionCode: 'MSE',
    };
    rerender(<DataProvider><Probe /></DataProvider>);
    await waitFor(() => expect(screen.getByTestId('staff').textContent).toBe('S1'));
    expect(screen.getByTestId('projects').textContent).toBe('P1');
    expect(screen.getByTestId('equipment').textContent).toBe('E1');
    expect(screen.getByTestId('vacancies').textContent).toBe('VA-1');

    const perRound = from.mock.calls.length;
    await new Promise(r => setTimeout(r, 0));
    expect(from).toHaveBeenCalledTimes(perRound);

    // Switching division updates visible scoped records without additional requests.
    auth.current = {
      user: { id: 'u1' },
      isAuthenticated: true,
      role: 'DivisionHead',
      roles: ['Director', 'DivisionHead'],
      divisionCode: 'CMD',
    };
    rerender(<DataProvider><Probe /></DataProvider>);
    await waitFor(() => expect(screen.getByTestId('staff').textContent).toBe('S2'));
    expect(screen.getByTestId('projects').textContent).toBe('P2');
    expect(screen.getByTestId('equipment').textContent).toBe('E2');
    expect(from).toHaveBeenCalledTimes(perRound);

    // Switching active role back to Director restores institute-wide view and retains vacancy data.
    auth.current = {
      user: { id: 'u1' },
      isAuthenticated: true,
      role: 'Director',
      roles: ['Director', 'DivisionHead'],
      divisionCode: null,
    };
    rerender(<DataProvider><Probe /></DataProvider>);
    await waitFor(() => expect(screen.getByTestId('staff').textContent).toBe('S1,S2'));
    expect(screen.getByTestId('projects').textContent).toBe('P1,P2');
    expect(screen.getByTestId('equipment').textContent).toBe('E1,E2');
    expect(screen.getByTestId('vacancies').textContent).toBe('VA-1');
    expect(from).toHaveBeenCalledTimes(perRound);
  });

  it('drops stale overlapping refreshSlice results and stale user refreshes across identity switches', async () => {
    let ctxRef: ReturnType<typeof useData> | null = null;
    tableRows.phd_milestones = async () => ({ data: [{ id: 'M-init' }], error: null });

    auth.current = {
      user: { id: 'user-a' },
      isAuthenticated: true,
      role: 'Scientist',
      roles: ['Scientist'],
      divisionCode: null,
    };
    const { rerender } = render(<DataProvider><Probe onReady={(c) => { ctxRef = c; }} /></DataProvider>);
    await waitFor(() => expect(screen.getByTestId('milestones').textContent).toBe('M-init'));

    let resolveFirst!: (val: { data: unknown[]; error: null }) => void;
    let resolveSecond!: (val: { data: unknown[]; error: null }) => void;
    let call = 0;
    tableRows.phd_milestones = () => new Promise(res => {
      call += 1;
      if (call === 1) resolveFirst = res;
      else resolveSecond = res;
    });

    let p1!: Promise<void>;
    let p2!: Promise<void>;
    await act(async () => {
      p1 = ctxRef!.refreshSlice('phd');
      p2 = ctxRef!.refreshSlice('phd');
    });

    // Second refresh finishes first with newer state; first refresh finishes last and must be ignored.
    await act(async () => {
      resolveSecond({ data: [{ id: 'M-new' }], error: null });
      await p2;
    });
    expect(screen.getByTestId('milestones').textContent).toBe('M-new');

    await act(async () => {
      resolveFirst({ data: [{ id: 'M-stale' }], error: null });
      await p1;
    });
    expect(screen.getByTestId('milestones').textContent).toBe('M-new');

    // Now start a refresh for user-a, then switch to user-b before it resolves.
    let resolveUserARefresh!: (val: { data: unknown[]; error: null }) => void;
    tableRows.phd_milestones = () => new Promise(res => { resolveUserARefresh = res; });
    let userAPromise!: Promise<void>;
    await act(async () => {
      userAPromise = ctxRef!.refreshSlice('phd');
    });

    tableRows.phd_milestones = async () => ({ data: [{ id: 'M-user-b' }], error: null });
    auth.current = {
      user: { id: 'user-b' },
      isAuthenticated: true,
      role: 'Scientist',
      roles: ['Scientist'],
      divisionCode: null,
    };
    rerender(<DataProvider><Probe onReady={(c) => { ctxRef = c; }} /></DataProvider>);
    await waitFor(() => expect(screen.getByTestId('milestones').textContent).toBe('M-user-b'));

    await act(async () => {
      resolveUserARefresh({ data: [{ id: 'M-user-a-leaked' }], error: null });
      await userAPromise;
    });
    expect(screen.getByTestId('milestones').textContent).toBe('M-user-b');
  });
});

describe('DataProvider on-demand loading', () => {
  const pushToast = push;
  const held = new Map<string, { resolve: (v: { data: unknown[]; error: null }) => void; fallback: () => Promise<{ data: unknown[]; error: { message: string; code?: string } | null }> }>();

  const requested = (table: string) => from.mock.calls.some(([t]) => t === table);

  const hold = (table: string) => {
    const prev = tableRows[table];
    let first = true;
    tableRows[table] = () => {
      if (first) {
        first = false;
        return new Promise(resolve => {
          held.set(table, {
            resolve,
            fallback: prev ?? (async () => ({ data: [], error: null })),
          });
        });
      }
      return Promise.resolve({ data: [], error: null });
    };
  };

  const release = (table: string) => {
    const entry = held.get(table);
    if (!entry) return;
    held.delete(table);
    void entry.fallback().then(res => entry.resolve({ data: res.data, error: null }));
  };

  const failTable = (table: string, message: string) => {
    tableRows[table] = async () => ({ data: [], error: { message } });
  };

  const switchAccount = (id: string, rerender: () => void) => {
    for (const k of Object.keys(tableRows)) delete tableRows[k];
    auth.current = { ...auth.current, user: { id } };
    rerender();
  };

  beforeEach(() => {
    from.mockClear();
    push.mockClear();
    held.clear();
    queryCalls.length = 0;
    for (const k of Object.keys(tableRows)) delete tableRows[k];
    auth.current = {
      user: { id: 'u1' },
      isAuthenticated: true,
      role: 'Director',
      roles: ['Director'],
      divisionCode: null,
    };
    tableRows.divisions = async () => ({
      data: [
        { divCode: 'MSE', divName: 'MSE' },
        { divCode: 'CMD', divName: 'CMD' },
      ],
      error: null,
    });
    tableRows.holidays = async () => ({
      data: [{ id: 'H1', holiday_date: '2026-01-26', name: 'Republic Day' }],
      error: null,
    });
    tableRows.staff = async (ctx) => {
      if (ctx?.eqs.some(([c, v]) => c === 'user_id' && v === 'u1')) {
        return { data: [{ ID: 'S1', Name: 'A', Division: 'MSE', user_id: 'u1' }], error: null };
      }
      return { data: [{ ID: 'S1', Name: 'A', Division: 'MSE', user_id: 'u1' }], error: null };
    };
    tableRows.projects = async () => ({
      data: [{ ProjectID: 'P1', ProjectNo: 'GAP-1', DivisionCode: 'MSE' }],
      error: null,
    });
    tableRows.committees = async () => ({
      data: [{ id: 'C1', name: 'RC' }],
      error: null,
    });
    tableRows.scientific_outputs = async () => ({
      data: [{ id: 'SO1', title: 'Initial Paper', authors: [], journal: 'J', year: 2026, division_code: 'MSE' }],
      error: null,
    });
  });

  // Reads the core startup dictionaries plus committees, as a committee page does.
  const useCommitteePage = () => {
    const { isLoading, divisions, holidays, committees } = useData();
    return { isLoading, divisions, holidays, committees };
  };

  it('loads only tiny startup dictionaries eagerly at login (divisions, holidays, own staff row)', async () => {
    const { result } = renderHook(() => {
      const { isLoading, divisions, holidays, currentStaff } = useData();
      return { isLoading, divisions, holidays, currentStaff };
    }, { wrapper: DataProvider });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.divisions.length).toBe(2);
    expect(result.current.holidays.length).toBe(1);
    expect(result.current.currentStaff?.ID).toBe('S1');

    // Only caller's own staff row was requested (eq user_id = u1, single-row range 0..0).
    const staffCalls = queryCalls.filter(c => c.table === 'staff');
    expect(staffCalls).toHaveLength(1);
    expect(staffCalls[0].eqs).toEqual([['user_id', 'u1']]);
    expect(staffCalls[0].range).toEqual([0, 0]);

    for (const heavy of [
      'projects', 'project_staff', 'contract_staff', 'committees', 'tickets',
      'phd_students', 'scientific_outputs', 'mous', 'tech_transfers', 'import_events',
    ]) {
      expect(requested(heavy)).toBe(false);
    }
  });

  it('shows the core lists while a slice the page reads is still loading', async () => {
    hold('committees');
    const { result } = renderHook(useCommitteePage, { wrapper: DataProvider });
    await waitFor(() => expect(result.current.divisions.length).toBe(2));
    expect(result.current.holidays.length).toBe(1);
    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(requested('committees')).toBe(true));
    release('committees');
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.committees.length).toBe(1);
  });

  it('never requests a slice nobody reads', async () => {
    const { result } = renderHook(() => {
      const { isLoading, divisions } = useData();
      return { isLoading, divisions };
    }, { wrapper: DataProvider });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    for (const t of [
      'projects', 'project_staff', 'contract_staff', 'committees', 'tickets',
      'phd_students', 'scientific_outputs', 'equipment', 'mous', 'tech_transfers',
      'calendar_events', 'import_events',
    ]) {
      expect(requested(t)).toBe(false);
    }
  });

  it('loads a slice first read after boot, with isLoading true and no empty flash', async () => {
    const committeeFrames: { isLoading: boolean; rows: number }[] = [];
    const { result, rerender } = renderHook(({ open }: { open: boolean }) => {
      const data = useData();
      const isLoading = data.isLoading;
      const rows = open ? data.committees.length : 0;
      useEffect(() => { if (open) committeeFrames.push({ isLoading, rows }); });
      return { isLoading, rows };
    }, { wrapper: DataProvider, initialProps: { open: false } });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(requested('committees')).toBe(false);
    rerender({ open: true });
    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current).toEqual({ isLoading: false, rows: 1 }));
    // Only the render that discovers the read may be unflagged; it is replaced before paint.
    expect(committeeFrames.slice(1).some(f => !f.isLoading && f.rows === 0)).toBe(false);
    expect(from.mock.calls.filter(c => c[0] === 'committees')).toHaveLength(1);
  });

  it('does not request page slices until the core has answered', async () => {
    hold('divisions');
    const { result } = renderHook(useCommitteePage, { wrapper: DataProvider });
    await waitFor(() => expect(requested('divisions')).toBe(true));
    expect(requested('committees')).toBe(false);
    release('divisions');
    await waitFor(() => expect(requested('committees')).toBe(true));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
  });

  it('still loads page slices and ends loading when a core table errors', async () => {
    failTable('divisions', 'boom');
    const { result } = renderHook(() => ({ ...useCommitteePage(), failed: useDataLoadFailed() }), { wrapper: DataProvider });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.failed).toBe(true);
    expect(requested('committees')).toBe(true);
    expect(pushToast).toHaveBeenCalledWith(expect.stringContaining('1 table(s) failed'), 'warning');
  });

  it('drops page-slice rows when the account changes mid-load', async () => {
    hold('committees');
    const { result, rerender } = renderHook(useCommitteePage, { wrapper: DataProvider });
    await waitFor(() => expect(result.current.divisions.length).toBe(2));
    switchAccount('other-user', rerender);
    release('committees');
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.committees).toEqual([]);
  });

  it('deduplicates concurrent ensureSliceLoaded calls and skips settled slices', async () => {
    const { result } = renderHook(() => useData(), { wrapper: DataProvider });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(requested('committees')).toBe(false);

    hold('committees');
    let p1!: Promise<void>;
    let p2!: Promise<void>;
    await act(async () => {
      p1 = result.current.ensureSliceLoaded('committees');
      p2 = result.current.ensureSliceLoaded('committees');
    });
    expect(from.mock.calls.filter(c => c[0] === 'committees')).toHaveLength(1);

    release('committees');
    await act(async () => {
      await Promise.all([p1, p2]);
    });
    await waitFor(() => expect(result.current.committees).toHaveLength(1));

    // Calling again after settlement must be a no-op.
    await act(async () => {
      await result.current.ensureSliceLoaded('committees');
    });
    expect(from.mock.calls.filter(c => c[0] === 'committees')).toHaveLength(1);
  });

  it('guards ensureSliceLoaded against stale overlapping refreshes and account switches', async () => {
    const { result, rerender } = renderHook(() => useData(), { wrapper: DataProvider });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    let resolveEnsure!: (v: { data: unknown[]; error: null }) => void;
    let resolveRefresh!: (v: { data: unknown[]; error: null }) => void;
    let call = 0;
    tableRows.scientific_outputs = () => new Promise(res => {
      call += 1;
      if (call === 1) resolveEnsure = res;
      else resolveRefresh = res;
    });

    let pEnsure!: Promise<void>;
    let pRefresh!: Promise<void>;
    await act(async () => {
      pEnsure = result.current.ensureSliceLoaded('outputs');
      pRefresh = result.current.refreshSlice('outputs');
    });

    await act(async () => {
      resolveRefresh({ data: [{ id: 'SO-fresh', title: 'Fresh', authors: [], journal: 'J', year: 2026, division_code: 'MSE' }], error: null });
      await pRefresh;
    });
    await waitFor(() => expect(result.current.scientificOutputs.map(o => o.id)).toEqual(['SO-fresh']));

    await act(async () => {
      resolveEnsure({ data: [{ id: 'SO-stale', title: 'Stale', authors: [], journal: 'J', year: 2025, division_code: 'MSE' }], error: null });
      await pEnsure;
    });
    expect(result.current.scientificOutputs.map(o => o.id)).toEqual(['SO-fresh']);

    // Account switch mid-load drops in-flight ensureSliceLoaded results from prior account.
    let resolveOldUser!: (v: { data: unknown[]; error: null }) => void;
    tableRows.mous = () => new Promise(res => { resolveOldUser = res; });
    let oldUserPromise!: Promise<void>;
    await act(async () => {
      oldUserPromise = result.current.ensureSliceLoaded('partnerships');
    });

    switchAccount('user-2', rerender);
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      resolveOldUser({ data: [{ id: 'MOU-leaked', title: 'Leaked' }], error: null });
      await oldUserPromise;
    });
    expect(result.current.scientificOutputs).toEqual([]);
    expect(result.current.mous).toEqual([]);
  });
});
