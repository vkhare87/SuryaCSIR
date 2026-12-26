/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef, type ReactNode } from 'react';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import type { UserAccount, Role } from '../types';
import { supabase } from '../utils/supabaseClient';
import { isDevLogin } from '../lib/auth/devLogin';
import { IDLE_LIMIT_MS, idleMs, markActive } from '../lib/auth/idle';
import { mfaState, verifyMfaCode } from '../lib/auth/mfa';
import { primeDirectorThresholds } from '../hooks/useDirectorThresholds';

interface AuthContextType {
  user: UserAccount | null;
  isAuthenticated: boolean;
  role: Role | null;           // activeRole alias — backward-compat for all consumers
  roles: Role[];               // all assigned roles
  activeRole: Role | null;
  divisionCode: string | null;
  mustChangePassword: boolean;
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string; otpSent?: boolean }>;
  logout: () => Promise<void>;
  /** Password accepted, authenticator code still to come. `user` stays null until then. */
  mfaPending: boolean;
  verifyMfa: (code: string) => Promise<{ error?: string }>;
  /** Ends the session on this device after too long without activity. */
  expireSession: () => Promise<void>;
  idleSignedOut: boolean;
  clearMustChangePassword: () => Promise<{ error?: string }>;
  setActiveRole: (role: Role) => Promise<void>;
  isLoading: boolean;
  hasPermission: (allowedRoles: Role[]) => boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem('surya_session');
  }

  const [user, setUser] = useState<UserAccount | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [mfaPending, setMfaPending] = useState(false);
  const [idleSignedOut, setIdleSignedOut] = useState(false);
  const activeUserIdRef = useRef<string | null>(null);
  useEffect(() => {
    activeUserIdRef.current = user?.id ?? null;
  }, [user]);

  const expireSession = useCallback(async () => {
    setUser(null);
    setMfaPending(false);
    setIdleSignedOut(true);
    // Local: an idle office PC must not sign the same person out on other devices.
    await supabase?.auth.signOut({ scope: 'local' });
  }, []);

  const resolveUserRoles = useCallback(async (authUser: SupabaseUser): Promise<boolean> => {
    if (!supabase) return false;

    // Every way into the app passes here, so both sign-in rules are checked here:
    // a session left idle is over, and an enrolled account must enter its code.
    if (idleMs(authUser.last_sign_in_at) >= IDLE_LIMIT_MS) {
      await expireSession();
      return false;
    }
    if ((await mfaState()).codeNeeded) {
      setUser(null);
      setMfaPending(true);
      return true;
    }

    // Fetch roles and per-user profile concurrently. ORDER BY is load-bearing:
    // roles[0] is the fallback active role.
    const [{ data: roleRows, error: rolesError }, { data: profile, error: profileError }] = await Promise.all([
      supabase
        .from('user_roles')
        .select('role, division_code')
        .eq('user_id', authUser.id)
        .order('role'),
      supabase
        .from('user_profiles')
        .select('must_change_password, active_role, last_seen_at, preferences')
        .eq('user_id', authUser.id)
        .single(),
    ]);

    if (rolesError || !roleRows || roleRows.length === 0) {
      await supabase.auth.signOut();
      setUser(null);
      return false;
    }

    // Fail closed if user_profiles failed to load (network/RLS error) rather
    // than defaulting mustChangePassword to false and bypassing rotation.
    if (profileError && profileError.code !== 'PGRST116') {
      console.error('[auth] user_profiles load failed — signing out', profileError);
      await supabase.auth.signOut();
      setUser(null);
      return false;
    }

    const roles = roleRows.map(r => r.role as Role);

    // active_role: use saved preference if it's still a valid assigned role, else default to first
    const savedActive = profile?.active_role as Role | null;
    const activeRole: Role = (savedActive && roles.includes(savedActive)) ? savedActive : roles[0];

    // division_code: take from the active role's row
    const activeRow = roleRows.find(r => r.role === activeRole) ?? roleRows[0];
    const divisionCode = activeRow.division_code ?? null;

    const mustChangePassword = profile?.must_change_password ?? false;

    // The role queries above take time. If the user signed out (or another
    // account signed in) meanwhile, this answer is for nobody: drop it, or the
    // app shows a signed-in user with no session behind it.
    const { data: { session: current } } = await supabase.auth.getSession();
    if (current?.user.id !== authUser.id) return false;

    primeDirectorThresholds(authUser.id, (profile as { preferences?: unknown } | null)?.preferences);

    const email = authUser.email ?? '';
    setUser(prev => (
      prev &&
      prev.id === authUser.id &&
      prev.email === email &&
      prev.activeRole === activeRole &&
      prev.divisionCode === divisionCode &&
      prev.mustChangePassword === mustChangePassword &&
      prev.roles.join(',') === roles.join(',')
        ? prev
        : {
            id: authUser.id,
            email,
            roles,
            activeRole,
            divisionCode,
            mustChangePassword,
          }
    ));
    setMfaPending(false);

    // Debounce & fire-and-forget last_seen_at so login/refresh doesn't block on a write RTT
    const lastSeenMs = profile?.last_seen_at ? Date.parse(profile.last_seen_at) : 0;
    if (!lastSeenMs || Date.now() - lastSeenMs > 5 * 60_000) {
      void (async () => {
        try {
          const { error: seenError } = await supabase
            .from('user_profiles')
            .update({ last_seen_at: new Date().toISOString() })
            .eq('user_id', authUser.id);
          if (seenError) console.warn('[auth] last_seen_at update failed', seenError);
        } catch (err) {
          console.warn('[auth] last_seen_at update failed', err);
        }
      })();
    }

    return true;
  }, [expireSession]);

  useEffect(() => {
    if (!supabase) {
      setIsLoading(false);
      return;
    }

    // A throw in role resolution must not leave the app on its loading screen.
    supabase.auth.getSession()
      .then(async ({ data: { session } }) => {
        if (session?.user) await resolveUserRoles(session.user);
      })
      .catch(err => console.error('[auth] session restore failed', err))
      .finally(() => setIsLoading(false));

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (event === 'SIGNED_OUT' || !session) {
          setUser(null);
          setMfaPending(false);
          return;
        }
        // INITIAL_SESSION is already handled by getSession() above.
        // USER_UPDATED fires on password change. Nothing it touches affects
        // roles or the profile, and re-resolving here raced the
        // rotation-flag clear in ChangePassword — re-reading `true` after
        // the flag had already been cleared and bouncing the user back to
        // the form. Skip it; TOKEN_REFRESHED is likewise a no-op for roles.
        if (event === 'INITIAL_SESSION' || event === 'USER_UPDATED' || event === 'TOKEN_REFRESHED') return;
        // Re-authentication of the already-active user (e.g. ChangePassword
        // verifying the current password via signInWithPassword) emits SIGNED_IN,
        // and MFA_CHALLENGE_VERIFIED when the account also needs its code.
        // Re-resolving roles here races clearMustChangePassword() and can bounce
        // the user back into /change-password.
        if ((event === 'SIGNED_IN' || event === 'MFA_CHALLENGE_VERIFIED') && session.user && activeUserIdRef.current === session.user.id) return;
        // Deferred: gotrue holds its internal auth lock while it awaits this
        // callback, and resolveUserRoles' queries need that lock for the
        // access token — awaiting them here froze reloads on the loading screen.
        if (session.user) {
          const authUser = session.user;
          setTimeout(() => {
            resolveUserRoles(authUser).catch(err => console.error('[auth] role resolution failed', err));
          }, 0);
        }
      }
    );

    return () => subscription.unsubscribe();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const login = useCallback(async (email: string, password: string): Promise<{ success: boolean; error?: string; otpSent?: boolean }> => {
    setIdleSignedOut(false);
    if (isDevLogin(email, password)) {
      setUser({
        id: 'dev-admin',
        email,
        roles: ['SystemAdmin', 'MasterAdmin'],
        activeRole: 'SystemAdmin',
        divisionCode: null,
        mustChangePassword: false,
      });
      return { success: true };
    }
    if (!supabase) {
      return { success: false, error: 'Database not provisioned. Configure Supabase in Setup.' };
    }
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      // A 500 from GoTrue is the "Database error querying schema" case: offer a link instead.
      if (error.status === 500) {
        const { error: otpError } = await supabase.auth.signInWithOtp({
          email,
          options: { shouldCreateUser: false },
        });
        if (!otpError) {
          return { success: false, otpSent: true };
        }
        return { success: false, error: 'Login failed and a recovery link could not be sent. Please contact your administrator.' };
      }
      // The caller is not signed in yet: name only the case they can act on (SEC-06).
      return {
        success: false,
        error: error.code === 'invalid_credentials' || error.message === 'Invalid login credentials'
          ? 'Invalid login credentials'
          : 'Sign-in failed. Please try again or contact your administrator.',
      };
    }
    markActive();
    if (data.user) {
      const resolved = await resolveUserRoles(data.user);
      if (!resolved) {
        return { success: false, error: 'Your account has no assigned role. Please contact your system administrator.' };
      }
    }
    return { success: true };
  }, [resolveUserRoles]);

  const verifyMfa = useCallback(async (code: string): Promise<{ error?: string }> => {
    const codeError = await verifyMfaCode(code);
    if (codeError) return { error: codeError };
    const session = (await supabase?.auth.getSession())?.data.session;
    if (!session || !(await resolveUserRoles(session.user))) {
      return { error: 'Your sign-in has ended. Go back and sign in again.' };
    }
    return {};
  }, [resolveUserRoles]);

  const logout = useCallback(async () => {
    if (supabase) {
      // Leaving the code step has only a password behind it: end that session
      // alone, not the person's sessions on other devices.
      await supabase.auth.signOut({ scope: mfaPending ? 'local' : 'global' });
    }
    localStorage.removeItem('surya_session');
    setUser(null);
    setMfaPending(false);
  }, [mfaPending]);

  // must_change_password is no longer in the caller's column grant on
  // user_profiles (20260725000001) — clearing it goes through the RPC, and
  // only after the password actually changed. See ChangePassword.tsx.
  const clearMustChangePassword = useCallback(async (): Promise<{ error?: string }> => {
    if (!supabase || !user) return { error: 'Not connected to database.' };
    const { error } = await supabase.rpc('clear_must_change_password');
    if (error) {
      console.error('Failed to clear password-rotation flag:', error);
      return { error: error.message || 'Could not update password-rotation status. Please try again.' };
    }
    setUser((prev) => prev ? { ...prev, mustChangePassword: false } : prev);
    return {};
  }, [user]);

  const setActiveRole = useCallback(async (role: Role) => {
    if (!user || !user.roles.includes(role)) return;
    const previousRole = user.activeRole;
    const previousDivision = user.divisionCode;

    // Optimistic: switch immediately so nav/route guards see the new role
    // without waiting on the network. Clear divisionCode until fetched so
    // consumers never observe a mismatched role/division pair.
    setUser((prev) => prev ? { ...prev, activeRole: role, divisionCode: null } : prev);

    if (!supabase) return;

    try {
      const [{ data }, { error: persistError }] = await Promise.all([
        supabase.from('user_roles').select('division_code').eq('user_id', user.id).eq('role', role).single(),
        supabase.from('user_profiles').update({ active_role: role }).eq('user_id', user.id),
      ]);
      // A silently-dropped write meant the role reverted at next login with
      // no signal — roll the optimistic switch back instead.
      if (persistError) {
        console.error('Failed to persist active role:', persistError);
        setUser((prev) => (prev && prev.activeRole === role ? { ...prev, activeRole: previousRole, divisionCode: previousDivision } : prev));
        return;
      }
      setUser((prev) => (prev && prev.activeRole === role ? { ...prev, divisionCode: data?.division_code ?? null } : prev));
    } catch (err) {
      console.error('Failed to persist active role:', err);
      setUser((prev) => (prev && prev.activeRole === role ? { ...prev, activeRole: previousRole, divisionCode: previousDivision } : prev));
    }
  }, [user]);

  // Permission follows the ACTIVE role, matching ProtectedRoute in App.tsx.
  // Checking every assigned role meant a user acting as Scientist still saw
  // HRAdmin upload controls on pages the route guard would have denied.
  const hasPermission = useCallback((allowedRoles: Role[]) => {
    if (!user?.activeRole) return false;
    return allowedRoles.includes(user.activeRole);
  }, [user]);

  const value = useMemo(() => ({
    user,
    isAuthenticated: !!user,
    role: user?.activeRole ?? null,        // backward-compat alias
    roles: user?.roles ?? [],
    activeRole: user?.activeRole ?? null,
    divisionCode: user?.divisionCode ?? null,
    mustChangePassword: user?.mustChangePassword ?? false,
    login,
    logout,
    mfaPending,
    verifyMfa,
    expireSession,
    idleSignedOut,
    clearMustChangePassword,
    setActiveRole,
    isLoading,
    hasPermission,
  }), [user, isLoading, mfaPending, idleSignedOut, login, logout, verifyMfa, expireSession, clearMustChangePassword, setActiveRole, hasPermission]);

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
