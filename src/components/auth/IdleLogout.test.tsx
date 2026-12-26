import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IdleLogout } from './IdleLogout';

const { auth } = vi.hoisted(() => ({
  auth: { isAuthenticated: true, expireSession: vi.fn(async () => {}), logout: vi.fn(async () => {}) },
}));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => auth }));

const MIN = 60_000;
const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const warning = () => screen.queryByRole('dialog', { name: 'Are you still there?' });

describe('IdleLogout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    localStorage.clear();
    auth.isAuthenticated = true;
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('warns at 13 minutes and signs out at 15', () => {
    render(<IdleLogout />);
    pass(12 * MIN);
    expect(warning()).toBeNull();
    pass(MIN + 1000);
    expect(warning()).not.toBeNull();
    expect(auth.expireSession).not.toHaveBeenCalled();
    pass(2 * MIN);
    expect(auth.expireSession).toHaveBeenCalled();
  });

  it('activity restarts the clock', () => {
    render(<IdleLogout />);
    pass(12 * MIN);
    fireEvent.keyDown(window, { key: 'a' });
    pass(12 * MIN);
    expect(warning()).toBeNull();
  });

  it('during the warning a mouse move does nothing and the button keeps the session', () => {
    render(<IdleLogout />);
    pass(14 * MIN);
    fireEvent.pointerMove(window);
    pass(1000);
    expect(warning()).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Stay signed in' }));
    expect(warning()).toBeNull();
    pass(12 * MIN);
    expect(auth.expireSession).not.toHaveBeenCalled();
  });

  it('activity in another tab closes the warning', () => {
    render(<IdleLogout />);
    pass(14 * MIN);
    localStorage.setItem('surya_last_activity', String(Date.now()));
    pass(1000);
    expect(warning()).toBeNull();
  });

  it('after a long sleep neither a mouse move nor the button revives the session', () => {
    render(<IdleLogout />);
    pass(14 * MIN);
    vi.setSystemTime(Date.now() + 60 * MIN);
    fireEvent.pointerMove(window);
    fireEvent.click(screen.getByRole('button', { name: 'Stay signed in' }));
    expect(auth.expireSession).toHaveBeenCalled();
  });

  it('does nothing when signed out', () => {
    auth.isAuthenticated = false;
    render(<IdleLogout />);
    pass(20 * MIN);
    expect(auth.expireSession).not.toHaveBeenCalled();
  });
});
