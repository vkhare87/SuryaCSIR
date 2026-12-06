import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { Card } from '../components/ui/Cards';
import { MfaEnrollmentCard } from '../components/auth/MfaEnrollmentCard';
import { ROLE_ROUTES } from '../constants/roleRoutes';
import { adminMfaStep, verifyTotp } from '../lib/auth/mfaGate';
import { friendlyError } from '../lib/errors';

// 7.4a: admins set up or pass a TOTP code before any page. A verified code raises the session to
// aal2; AuthContext re-reads it on MFA_CHALLENGE_VERIFIED and this page sends them on.
export default function MfaGate() {
  const { user, isAuthenticated, isLoading, logout } = useAuth();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (isLoading) return null;
  if (!isAuthenticated || !user) return <Navigate to="/login" replace />;
  const step = adminMfaStep(user.roles, user.aal, user.mfaEnrolled);
  if (step === 'ok') return <Navigate to={ROLE_ROUTES[user.activeRole]} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try { await verifyTotp(code); } catch (err) { setError(friendlyError(err)); setBusy(false); }
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-background p-4">
      <div className="w-full max-w-md space-y-4">
        <div className="text-center space-y-1">
          <ShieldCheck size={28} className="mx-auto text-terracotta" />
          <h1 className="text-2xl font-serif text-text">Two-step sign-in</h1>
          <p className="text-sm text-text-muted">
            Admin accounts need a code from an authenticator app.
            {step === 'enrol' ? ' Set one up now. You do this once.' : ' Type the 6-digit code from your app.'}
          </p>
        </div>
        {step === 'enrol' ? (
          <MfaEnrollmentCard />
        ) : (
          <Card className="p-4">
            <form onSubmit={submit} className="space-y-3">
              <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code"
                maxLength={6} placeholder="123456" aria-label="Authenticator code" autoFocus
                className="w-full px-3 py-2 rounded-lg border border-border bg-surface font-mono text-lg tracking-widest text-center text-text" />
              {error && <p className="text-xs text-danger">{error}</p>}
              <button type="submit" disabled={busy || code.trim().length !== 6}
                className="w-full px-3 py-2 rounded-lg bg-terracotta hover:bg-terracotta-hover text-ivory text-sm font-semibold disabled:opacity-50">
                Verify
              </button>
            </form>
          </Card>
        )}
        <p className="text-xs text-text-muted text-center">
          Lost your phone? Ask another admin to reset your authenticator in Control Plane.{' '}
          <button type="button" onClick={() => void logout()} className="underline hover:text-text">Sign out</button>
        </p>
      </div>
    </div>
  );
}
