/** CERT-In Guidelines for Government Entities §5.6.1: end a session after 15 minutes without activity. */
export const IDLE_LIMIT_MS = 15 * 60_000;
/** The warning opens this long before the end (WCAG 2.2.1 asks for at least 20 seconds). */
export const IDLE_WARNING_MS = 2 * 60_000;

// localStorage, so work in one tab keeps the other tabs signed in, and a
// session left behind in a closed browser is still judged by its real age.
const KEY = 'surya_last_activity';

export function markActive() {
  localStorage.setItem(KEY, String(Date.now()));
}

/** Milliseconds since the last activity or sign-in, whichever is later. */
export function idleMs(lastSignInAt?: string): number {
  const stamp = Number(localStorage.getItem(KEY)) || 0;
  const signIn = lastSignInAt ? Date.parse(lastSignInAt) || 0 : 0;
  return Date.now() - Math.max(stamp, signIn);
}
