import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { Card } from '../ui/Cards';
import { resetUserMfa } from '../../lib/auth/mfaGate';
import { friendlyError } from '../../lib/errors';

/** 7.4a recovery: an admin removes another user's lost authenticator so they can set it up again. */
export function MfaResetCard() {
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const reset = async () => {
    if (!window.confirm(`Remove the authenticator for ${email}? They must set up a new one at their next sign-in.`)) return;
    setBusy(true);
    setMsg('');
    try {
      const n = await resetUserMfa(email);
      setMsg(n > 0 ? `Removed. ${email} sets up a new authenticator at next sign-in.` : `${email} had no authenticator.`);
      setEmail('');
    } catch (e) { setMsg(friendlyError(e)); } finally { setBusy(false); }
  };

  return (
    <Card className="p-4 space-y-2">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
        <KeyRound size={14} /> Reset a lost authenticator
      </h2>
      <div className="flex flex-wrap gap-2">
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="user@ampri.res.in" aria-label="User email"
          className="flex-1 min-w-48 px-2 py-1 rounded-lg border border-border bg-surface text-sm text-text" />
        <button type="button" disabled={busy || !email.includes('@')} onClick={() => void reset()}
          className="px-3 py-1 rounded-lg border border-border text-sm text-text hover:bg-surface-hover disabled:opacity-50">Reset</button>
      </div>
      {msg && <p className="text-xs text-text-muted">{msg}</p>}
    </Card>
  );
}
