import { supabase } from '../../utils/supabaseClient';

/** Whether the account has an authenticator app, and whether this session still has to use it. */
export async function mfaState(): Promise<{ enrolled: boolean; codeNeeded: boolean }> {
  if (!supabase) return { enrolled: false, codeNeeded: false };
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  // Fail closed: an unknown level must not count as "no code needed".
  if (error) throw error;
  const enrolled = data.nextLevel === 'aal2';
  return { enrolled, codeNeeded: enrolled && data.currentLevel !== 'aal2' };
}

/** Upgrades the session with a code from the authenticator app. Returns an error message, or null. */
export async function verifyMfaCode(code: string): Promise<string | null> {
  if (!supabase) return 'Not connected to database.';
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) return 'Could not check the code. Please try again.';
  for (const factor of data.totp) {
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    if (!verifyError) return null;
  }
  return 'That code did not work. Wait for a new code in your app, then try again.';
}
