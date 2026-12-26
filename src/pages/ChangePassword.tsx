import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, ArrowRight, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { SuryaMark } from '../components/ui/SuryaMark';
import { supabase } from '../utils/supabaseClient';
import { usePageTitle } from '../hooks/usePageTitle';
import { ROLE_ROUTES } from '../constants/roleRoutes';
import { validatePassword, MIN_PASSWORD_LENGTH } from '../lib/auth/passwordPolicy';
import { mfaState, verifyMfaCode } from '../lib/auth/mfa';
import { friendlyError } from '../lib/errors';

export default function ChangePassword() {
  const { user, clearMustChangePassword, role } = useAuth();
  const navigate = useNavigate();
  usePageTitle('Change password');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [hasMfa, setHasMfa] = useState(false);
  const [code, setCode] = useState('');

  useEffect(() => {
    mfaState().then(s => setHasMfa(s.enrolled), err => console.error('[auth] code check failed', err));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const policyError = validatePassword(newPassword);
    if (policyError) {
      setError(policyError);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    if (!supabase || !user) {
      setError('Not connected to database.');
      return;
    }

    if (!currentPassword) {
      setError('Enter your current password to confirm this change.');
      return;
    }

    setIsLoading(true);
    try {
      // Step 1: re-authenticate. Previously skipped whenever the field was
      // left blank, which turned any hijacked session into a permanent
      // account takeover. Users who genuinely have no password (magic-link
      // first login) set one via the recovery link, not this form.
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: currentPassword,
      });
      if (signInError) {
        setError('Current password is incorrect.');
        return;
      }

      // The password sign-in above starts a password-only session, and GoTrue
      // refuses a password change on it when the account has an authenticator app.
      if (hasMfa) {
        const codeError = await verifyMfaCode(code);
        if (codeError) {
          setError(codeError);
          return;
        }
      }

      // Step 2: update to the new password.
      const { error: updateError } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (updateError) {
        setError(friendlyError(updateError));
        return;
      }

      // Step 3: only now clear the rotation flag. Clearing it first meant a
      // failed update left the user un-prompted with the old password intact.
      const clearResult = await clearMustChangePassword();
      if (clearResult.error) {
        setError(clearResult.error);
        return;
      }

      // Step 4: navigate to role dashboard
      navigate(role ? ROLE_ROUTES[role] : '/');
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex flex-col lg:flex-row bg-parchment overflow-hidden font-sans">

      {/* Left Panel */}
      <div className="flex-1 relative overflow-hidden bg-near-black p-12 flex flex-col justify-between">
        <div className="absolute top-0 left-0 w-[500px] h-[500px] bg-ivory/5 rounded-full -translate-x-1/2 -translate-y-1/2 pointer-events-none border border-ivory/10" />
        <div className="absolute bottom-0 right-0 w-[300px] h-[300px] bg-terracotta/5 rounded-full translate-x-1/4 translate-y-1/4 pointer-events-none" />

        <div className="relative z-10 flex items-center gap-6">
          <div className="text-[10px] font-semibold text-coral tracking-widest uppercase">
            Digital Sun Initiative
          </div>
        </div>

        <div className="relative z-10 flex flex-col gap-4 py-20 lg:py-0">
          <div className="flex items-center gap-3 lg:gap-6">
            <SuryaMark alt="" className="h-16 w-16 rounded-xl p-1 lg:h-24 lg:w-24 lg:rounded-2xl lg:p-2" />
            <h1 className="text-7xl lg:text-[clamp(4.5rem,10vw,9rem)] font-[500] text-ivory tracking-tight font-serif">SURYA</h1>
          </div>
          <p className="text-warm-silver text-base max-w-md mt-4 leading-relaxed">
            Your account requires a password change before you can access the system.
            Choose a strong password you haven't used before.
          </p>
        </div>

        <div className="relative z-10 border-t border-ivory/10 pt-8">
          <div className="text-[10px] font-semibold text-warm-silver tracking-[0.4em] uppercase">
            CSIR-AMPRI — UNIFIED INSTITUTIONAL INTELLIGENCE
          </div>
        </div>
      </div>

      {/* Right Panel */}
      <div className="lg:w-[500px] bg-ivory flex flex-col items-center justify-center p-8 lg:p-16 relative">
        <div className="w-full max-w-sm space-y-10">

          <div className="flex flex-col items-center text-center">
            <div className="w-20 h-20 bg-ivory rounded-[16px] p-4 mb-6 shadow-[0px_0px_0px_1px_#f0eee6] flex items-center justify-center">
              <Lock size={36} className="text-terracotta" />
            </div>
            <h2 className="text-3xl font-[500] text-near-black tracking-tight mb-2 uppercase font-serif">
              Set New Password
            </h2>
            <div className="flex flex-col items-center">
              <span className="text-[10px] font-semibold tracking-[0.2em] text-stone-gray uppercase">
                First Login — Password Change Required
              </span>
              <div className="h-1 w-24 bg-terracotta mt-2 rounded-full" />
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Current Password */}
            <div className="space-y-2">
              <div className="flex items-center justify-between ml-1">
                <label className="text-[10px] font-semibold text-stone-gray uppercase tracking-widest">
                  Current Password
                </label>
                <span className="text-[10px] text-warm-silver italic">
                  Required to confirm this change
                </span>
              </div>
              <div className="relative group">
                <div className="absolute left-4 top-1/2 -translate-y-1/2 text-warm-silver group-focus-within:text-focus-blue transition-colors">
                  <Lock size={18} />
                </div>
                <input
                  type={showCurrent ? 'text' : 'password'}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full pl-12 pr-12 py-4 bg-parchment border border-border-cream rounded-[12px] focus:ring-2 focus:ring-focus-blue focus:border-focus-blue outline-none text-near-black font-medium transition-all placeholder:text-warm-silver"
                  placeholder="Your current password"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrent((v) => !v)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-warm-silver hover:text-near-black transition-colors"
                >
                  {showCurrent ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {/* New Password */}
            <div className="space-y-2">
              <label className="text-[10px] font-semibold text-stone-gray uppercase tracking-widest ml-1">
                New Password
              </label>
              <div className="relative group">
                <div className="absolute left-4 top-1/2 -translate-y-1/2 text-warm-silver group-focus-within:text-focus-blue transition-colors">
                  <Lock size={18} />
                </div>
                <input
                  type={showNew ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full pl-12 pr-12 py-4 bg-parchment border border-border-cream rounded-[12px] focus:ring-2 focus:ring-focus-blue focus:border-focus-blue outline-none text-near-black font-medium transition-all placeholder:text-warm-silver"
                  placeholder={`Min. ${MIN_PASSWORD_LENGTH} chars, mixed case, digit, symbol`}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowNew((v) => !v)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-warm-silver hover:text-near-black transition-colors"
                >
                  {showNew ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {/* Confirm Password */}
            <div className="space-y-2">
              <label className="text-[10px] font-semibold text-stone-gray uppercase tracking-widest ml-1">
                Confirm New Password
              </label>
              <div className="relative group">
                <div className="absolute left-4 top-1/2 -translate-y-1/2 text-warm-silver group-focus-within:text-focus-blue transition-colors">
                  <Lock size={18} />
                </div>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full pl-12 pr-4 py-4 bg-parchment border border-border-cream rounded-[12px] focus:ring-2 focus:ring-focus-blue focus:border-focus-blue outline-none text-near-black font-medium transition-all placeholder:text-warm-silver"
                  placeholder="Re-enter new password"
                  required
                />
              </div>
            </div>

            {hasMfa && (
              <div className="space-y-2">
                <label htmlFor="change-password-code" className="text-[10px] font-semibold text-stone-gray uppercase tracking-widest ml-1">
                  6-digit code from your authenticator app
                </label>
                <input
                  id="change-password-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  title="6 digits"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="w-full px-4 py-4 bg-parchment border border-border-cream rounded-[12px] focus:ring-2 focus:ring-focus-blue focus:border-focus-blue outline-none text-near-black font-mono tabular-nums"
                  required
                />
              </div>
            )}

            {error && (
              <div role="alert" className="text-xs text-error-crimson font-bold bg-badge-danger-bg p-4 rounded-xl border border-danger/30">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-4 bg-terracotta hover:bg-terracotta-hover text-ivory rounded-[8px] font-semibold text-sm uppercase tracking-widest flex items-center justify-center gap-3 shadow-[0px_0px_0px_1px_#c96442] transition-all active:scale-[0.98] disabled:opacity-70 group"
            >
              {isLoading ? 'Updating...' : 'Set New Password'}
              <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
