import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ACCESS_MAP, type AccessPath } from '../constants/access';
import type { Role } from '../types';
import { useJobGuide } from './useJobGuide';

let role: Role = 'Scientist';
let userId = 'u1';
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ role, user: { id: userId } }) }));
vi.mock('../contexts/FeatureControlContext', () => ({
  useFeatureControls: () => ({ canAccess: (p: string) => (ACCESS_MAP[p as AccessPath] as Role[]).includes(role) }),
}));

const KEY = 'surya_job_guide';
const start = (at: string) => renderHook(() => useJobGuide(), {
  wrapper: ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={[at]}>{children}</MemoryRouter>,
});
const opened = (at = '/proposals/new') => {
  const hook = start(at);
  act(() => { hook.result.current.setOpen(true); hook.result.current.showJob('run-project'); });
  act(() => hook.result.current.startStep(0));
  return hook;
};

describe('useJobGuide', () => {
  beforeEach(() => { sessionStorage.clear(); role = 'Scientist'; userId = 'u1'; });

  it('has no step until the user opens one', () => {
    const { result } = start('/proposals');
    act(() => result.current.showJob('run-project'));
    expect(result.current.job?.id).toBe('run-project');
    expect(result.current.step).toBeNull();
  });

  it('gives the step after startStep, and closes the panel', () => {
    const { result } = opened();
    expect(result.current.step).toBe(0);
    expect(result.current.open).toBe(false);
  });

  it('gives no step on a page that is not in the job', () => {
    expect(opened('/calendar').result.current.step).toBeNull();
  });

  it('keeps the job and step after a reload', () => {
    opened().unmount();
    const { result } = start('/proposals/new');
    expect(result.current.job?.id).toBe('run-project');
    expect(result.current.step).toBe(0);
  });

  it('starts clean for another user', () => {
    opened().unmount();
    userId = 'u2';
    expect(start('/proposals/new').result.current.job).toBeNull();
  });

  it('starts clean after a role change', () => {
    const { result, rerender } = opened();
    role = 'HOD';
    rerender();
    expect(result.current.job).toBeNull();
    expect(result.current.step).toBeNull();
  });

  it.each(['{bad', 'null', '5', JSON.stringify({ userId: 'u1', role: 'Scientist', jobId: 'gone', opened: 0 })])(
    'starts clean on broken storage: %s', (text) => {
      sessionStorage.setItem(KEY, text);
      expect(start('/proposals').result.current.job).toBeNull();
    });

  it('forgets the step when the user goes back to all jobs', () => {
    const { result } = opened();
    act(() => result.current.showJob(null));
    expect(result.current.job).toBeNull();
    act(() => result.current.showJob('run-project'));
    expect(result.current.step).toBeNull();
  });
});
