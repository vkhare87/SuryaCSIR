import { supabase } from '../../utils/supabaseClient';
import type { Role } from '../../types';

/** Roles that must pass a TOTP challenge (aal2) before any page. The server enforces the same
 * for caller_is_admin() (HRAdmin, SystemAdmin, MasterAdmin): 20261206000001_admin_aal2.sql. */
export const ADMIN_MFA_ROLES: readonly Role[] = ['MasterAdmin', 'SystemAdmin', 'HRAdmin', 'FinanceAdmin'];

export type MfaStep = 'ok' | 'enrol' | 'challenge';

/** Any held admin role counts, not only the active one: the server checks the roles held. */
export function adminMfaStep(roles: readonly Role[], aal: string | undefined, enrolled: boolean | undefined): MfaStep {
  if (!roles.some((r) => ADMIN_MFA_ROLES.includes(r))) return 'ok';
  if (aal === 'aal2') return 'ok';
  return enrolled ? 'challenge' : 'enrol';
}

/** Reads the session JWT only (no network): current level and whether a verified factor exists. */
export async function readAssurance(): Promise<{ aal: string; enrolled: boolean }> {
  const res = await supabase?.auth?.mfa?.getAuthenticatorAssuranceLevel?.();
  return { aal: res?.data?.currentLevel ?? 'aal1', enrolled: res?.data?.nextLevel === 'aal2' };
}

/** Challenge the first verified TOTP factor with a 6-digit code. Raises the session to aal2. */
export async function verifyTotp(code: string): Promise<void> {
  if (!supabase) throw new Error('Supabase client is not configured');
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) throw error;
  const factor = data?.totp?.find((f) => f.status === 'verified');
  if (!factor) throw new Error('No authenticator is set up for this account');
  const res = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() });
  if (res.error) throw res.error;
}

/** Another aal2 admin removes a lost phone's factor. Returns how many factors were removed. */
export async function resetUserMfa(email: string): Promise<number> {
  if (!supabase) throw new Error('Supabase client is not configured');
  const { data, error } = await supabase.rpc('admin_mfa_reset', { p_email: email.trim() });
  if (error) throw error;
  return Number(data ?? 0);
}
