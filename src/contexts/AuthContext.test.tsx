import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import type { AuthChangeEvent, Session } from '@supabase/supabase-js';
import { AuthProvider, useAuth } from './AuthContext';

const { mockSupabase, state, fire, fromCalls } = vi.hoisted(() => {
  const now = new Date().toISOString();
  const defaultSession = { user: { id: 'u1', email: 'dir@ampri.res.in', last_sign_in_at: now } } as unknown as Session;
  const state = {
    currentSession: defaultSession as Session | null,
    authCallback: null as ((event: AuthChangeEvent, session: Session | null) => void) | null,
    calls: {} as Record<string, number>,
    mustChangePassword: false,
    aal: { currentLevel: 'aal1', nextLevel: 'aal1' },
    rolesByUser: {
      u1: [
        { role: 'Director', division_code: null },
        { role: 'Scientist', division_code: 'MSE' },
      ],
      u2: [{ role: 'Scientist', division_code: 'CMD' }],
    } as Record<string, { role: string; division_code: string | null }[]>,
    activeRoleByUser: {
      u1: 'Director',
      u2: 'Scientist',
    } as Record<string, string>,
  };

  const fromCalls = (table: string) => state.calls[table] ?? 0;

  const fire = (event: AuthChangeEvent, session: Session | null) => {
    state.currentSession = session;
    state.authCallback?.(event, session);
  };

  const mockSupabase = {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: state.currentSession } })),
      signOut: vi.fn(async () => {
        state.currentSession = null;
      }),
      signInWithPassword: vi.fn(async () => {
        state.currentSession = defaultSession;
        return { data: { user: defaultSession.user }, error: null };
      }),
      mfa: {
        getAuthenticatorAssuranceLevel: vi.fn(async () => ({ data: state.aal, error: null as Error | null })),
        listFactors: vi.fn(async () => ({ data: { totp: [{ id: 'f1' }] }, error: null })),
        challengeAndVerify: vi.fn(async ({ code }: { factorId: string; code: string }) => {
          if (code !== '123456') return { error: new Error('Invalid TOTP code entered') };
          state.aal = { currentLevel: 'aal2', nextLevel: 'aal2' };
          return { error: null };
        }),
      },
      onAuthStateChange: vi.fn((cb: (event: AuthChangeEvent, session: Session | null) => void) => {
        state.authCallback = cb;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      }),
    },
    rpc: vi.fn(async () => ({ data: null, error: null })),
    from: vi.fn((table: string) => {
      state.calls[table] = (state.calls[table] ?? 0) + 1;
      let userIdFilter = 'u1';
      let roleFilter: string | null = null;

      const queryBuilder = {
        select: () => queryBuilder,
        eq: (col: string, val: string) => {
          if (col === 'user_id') userIdFilter = val;
          if (col === 'role') roleFilter = val;
          return queryBuilder;
        },
        order: async () => ({
          data: state.rolesByUser[userIdFilter] ?? [],
          error: null,
        }),
        single: async () => {
          if (table === 'user_roles') {
            const rows = state.rolesByUser[userIdFilter] ?? [];
            const match = rows.find(r => r.role === roleFilter) ?? rows[0];
            return { data: { division_code: match?.division_code ?? null }, error: null };
          }
          return {
            data: {
              must_change_password: state.mustChangePassword,
              active_role: state.activeRoleByUser[userIdFilter] ?? null,
              last_seen_at: new Date().toISOString(),
            },
            error: null,
          };
        },
        update: () => ({
          eq: async () => ({ data: null, error: null }),
        }),
      };

      return queryBuilder;
    }),
  };

  return { mockSupabase, state, fire, fromCalls };
});

vi.mock('../utils/supabaseClient', () => ({ supabase: mockSupabase }));
vi.mock('../lib/auth/devLogin', () => ({ isDevLogin: () => false }));

const last_sign_in_at = new Date().toISOString();
const session = { user: { id: 'u1', email: 'dir@ampri.res.in', last_sign_in_at } } as unknown as Session;
const otherSession = { user: { id: 'u2', email: 'other@ampri.res.in', last_sign_in_at } } as unknown as Session;

describe('AuthContext', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.currentSession = session;
    state.authCallback = null;
    state.calls = {};
    state.mustChangePassword = false;
    state.aal = { currentLevel: 'aal1', nextLevel: 'aal1' };
    localStorage.clear();
  });

  it('reads roles once when getSession and INITIAL_SESSION both report the same session', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await act(async () => {
      fire('INITIAL_SESSION', session);
      await new Promise(r => setTimeout(r, 10));
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(fromCalls('user_roles')).toBe(1);
    expect(fromCalls('user_profiles')).toBe(1);
  });

  it('keeps the same user object and skips redundant role refetch when SIGNED_IN repeats for the active user', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    const first = result.current.user;
    await act(async () => {
      fire('SIGNED_IN', session);
      await new Promise(r => setTimeout(r, 10));
    });
    expect(fromCalls('user_roles')).toBe(1);
    expect(result.current.user).toBe(first);
  });

  it('resolves the new account when SIGNED_IN carries a different user id', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    act(() => {
      fire('SIGNED_IN', otherSession);
    });
    await waitFor(() => expect(result.current.user?.id).toBe(otherSession.user.id));
  });

  it('gives a new user object when setActiveRole changes activeRole', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    const first = result.current.user;
    await act(() => result.current.setActiveRole('Scientist'));
    expect(result.current.user).not.toBe(first);
    expect(result.current.user?.activeRole).toBe('Scientist');
    expect(result.current.user?.divisionCode).toBe('MSE');
  });

  it('gives a new user object when clearMustChangePassword clears the flag', async () => {
    state.mustChangePassword = true;
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    const first = result.current.user;
    expect(first?.mustChangePassword).toBe(true);
    await act(() => result.current.clearMustChangePassword());
    expect(result.current.user).not.toBe(first);
    expect(result.current.user?.mustChangePassword).toBe(false);
  });

  describe('authenticator code', () => {
    const settled = async () => {
      const hook = renderHook(() => useAuth(), { wrapper: AuthProvider });
      await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
      return hook.result;
    };

    it('a password alone does not sign in an enrolled account, and the right code does', async () => {
      state.currentSession = null;
      state.aal = { currentLevel: 'aal1', nextLevel: 'aal2' };
      const result = await settled();
      await act(async () => { await result.current.login('dir@ampri.res.in', 'pw'); });
      expect(result.current.isAuthenticated).toBe(false);
      expect(result.current.mfaPending).toBe(true);
      expect(fromCalls('user_roles')).toBe(0);

      let answer: { error?: string } = {};
      await act(async () => { answer = await result.current.verifyMfa('000000'); });
      expect(answer.error).toMatch(/did not work/);
      expect(result.current.isAuthenticated).toBe(false);

      await act(async () => { answer = await result.current.verifyMfa('123456'); });
      expect(answer.error).toBeUndefined();
      expect(result.current.user?.activeRole).toBe('Director');
      expect(result.current.mfaPending).toBe(false);
    });

    it('a page reload does not skip the code', async () => {
      state.aal = { currentLevel: 'aal1', nextLevel: 'aal2' };
      const result = await settled();
      expect(result.current.isAuthenticated).toBe(false);
      expect(result.current.mfaPending).toBe(true);
    });

    it('stays signed out when the level cannot be read', async () => {
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
      mockSupabase.auth.mfa.getAuthenticatorAssuranceLevel.mockResolvedValueOnce({ data: state.aal, error: new Error('x') });
      const result = await settled();
      expect(result.current.isAuthenticated).toBe(false);
      quiet.mockRestore();
    });

    it('leaving the code step ends only this session', async () => {
      state.aal = { currentLevel: 'aal1', nextLevel: 'aal2' };
      const result = await settled();
      await act(() => result.current.logout());
      expect(mockSupabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
      expect(result.current.mfaPending).toBe(false);
    });

    it('does not re-read roles when a signed-in user confirms a code (password change)', async () => {
      await settled();
      await act(async () => {
        fire('MFA_CHALLENGE_VERIFIED', session);
        await new Promise(r => setTimeout(r, 10));
      });
      expect(fromCalls('user_roles')).toBe(1);
    });
  });

  describe('a session left idle', () => {
    const old = new Date(Date.now() - 16 * 60_000);
    const oldSession = { user: { id: 'u1', email: 'dir@ampri.res.in', last_sign_in_at: old.toISOString() } } as unknown as Session;

    it('is not restored after 15 minutes', async () => {
      state.currentSession = oldSession;
      localStorage.setItem('surya_last_activity', String(old.getTime()));
      const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.isAuthenticated).toBe(false);
      expect(result.current.idleSignedOut).toBe(true);
      expect(mockSupabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    });

    it('is restored when another tab was active', async () => {
      state.currentSession = oldSession;
      localStorage.setItem('surya_last_activity', String(Date.now() - 60_000));
      const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
      await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
    });
  });
});
