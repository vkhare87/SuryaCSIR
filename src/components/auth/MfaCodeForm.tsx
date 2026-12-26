import { useState, type FormEvent } from 'react';
import { ArrowRight } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';

/** Second sign-in step on the login page, for accounts with an authenticator app. */
export function MfaCodeForm() {
  const { verifyMfa, logout } = useAuth();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { error: verifyError } = await verifyMfa(code);
      if (verifyError) {
        setError(verifyError);
        setCode('');
      }
    } catch (err) {
      console.error('[auth] code check failed', err);
      setError('Connection error. Please check your network and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={e => void submit(e)} className="space-y-6">
      <div className="space-y-2">
        <label htmlFor="login-code" className="text-sm font-semibold text-near-black">Enter your 6-digit code</label>
        <p id="login-code-help" className="text-xs text-stone-gray leading-relaxed">
          Open the authenticator app on your phone and type the code for SURYA.
        </p>
        <input
          id="login-code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          required
          value={code}
          onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          pattern="[0-9]{6}"
          title="6 digits"
          aria-describedby="login-code-help"
          className="w-full px-4 py-4 bg-parchment border border-border-cream rounded-[12px] focus:ring-2 focus:ring-terracotta focus:border-terracotta outline-none font-mono tabular-nums text-lg tracking-[0.3em] text-center text-near-black"
        />
      </div>

      {error && (
        <div role="alert" className="text-xs text-error-crimson font-bold bg-badge-danger-bg p-4 rounded-xl border border-danger/30">
          {error}
        </div>
      )}

      <button
        type="submit"
        disabled={busy}
        className="w-full py-4 [background:var(--gradient-brand)] hover:brightness-105 text-ivory rounded-lg font-semibold text-sm uppercase tracking-widest flex items-center justify-center gap-3 transition-all disabled:opacity-60"
      >
        {busy ? 'Checking…' : 'Continue'}
        <ArrowRight size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={() => void logout()}
        className="w-full py-3 border border-border rounded-[8px] text-xs font-semibold text-stone-gray uppercase tracking-widest hover:bg-parchment transition-colors"
      >
        Back to login
      </button>
      <p className="text-xs text-stone-gray text-center">Lost your phone? Ask your administrator to reset the code.</p>
    </form>
  );
}
