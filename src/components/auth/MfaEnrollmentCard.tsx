import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import { supabase } from '../../utils/supabaseClient';
import { useAuth } from '../../contexts/AuthContext';
import { Card, Badge } from '../ui/Cards';
import { Button } from '../ui/Button';
import { friendlyError } from '../../lib/errors';

interface MfaFactor {
  id: string;
  friendly_name?: string;
  status: string;
}

interface MfaPolicyStatus {
  aal: string;
  is_aal2: boolean;
  is_privileged: boolean;
  enforcement_enabled: boolean;
  compliant: boolean;
}

interface MfaEnrollmentCardProps {
  /** When true, displays the institute-wide privileged MFA enforcement policy (ControlPlane). */
  showPolicyControl?: boolean;
}

export function MfaEnrollmentCard({ showPolicyControl = false }: MfaEnrollmentCardProps) {
  const { hasPermission } = useAuth();
  const isMasterAdmin = hasPermission(['MasterAdmin']);

  const [factors, setFactors] = useState<MfaFactor[]>([]);
  const [currentAal, setCurrentAal] = useState<string>('aal1');
  const [status, setStatus] = useState<MfaPolicyStatus | null>(null);
  const [qrSvg, setQrSvg] = useState<string | null>(null);
  const [manualSecret, setManualSecret] = useState<string | null>(null);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [confirmEnableAal1, setConfirmEnableAal1] = useState(false);

  const load = useCallback(async () => {
    if (!supabase) return;
    const mfa = supabase.auth?.mfa;
    const [factorsRes, aalRes, statusRes] = await Promise.all([
      mfa ? mfa.listFactors() : Promise.resolve({ data: null, error: null }),
      mfa?.getAuthenticatorAssuranceLevel
        ? mfa.getAuthenticatorAssuranceLevel()
        : Promise.resolve({ data: null, error: null }),
      supabase.rpc('caller_mfa_status'),
    ]);

    const verified = (factorsRes.data?.totp ?? []).filter((f) => f.status === 'verified');
    setFactors(verified as MfaFactor[]);

    const policy = !statusRes.error && statusRes.data ? (statusRes.data as MfaPolicyStatus) : null;
    setStatus(policy);

    const aal = aalRes.data?.currentLevel ?? policy?.aal ?? 'aal1';
    setCurrentAal(aal);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const startEnroll = async () => {
    if (!supabase?.auth?.mfa) return;
    setErr(null);
    setMsg(null);
    setBusy(true);
    try {
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'SURYA Authenticator',
      });
      if (error) {
        setErr(error.message);
        return;
      }
      setFactorId(data.id);
      setQrSvg(data.totp.qr_code);
      setManualSecret(data.totp.secret ?? null);
    } finally {
      setBusy(false);
    }
  };

  const cancelEnroll = () => {
    setQrSvg(null);
    setManualSecret(null);
    setFactorId(null);
    setCode('');
    setErr(null);
  };

  const verifyCode = async () => {
    if (!supabase?.auth?.mfa || !factorId || !code.trim()) return;
    setErr(null);
    setMsg(null);
    setBusy(true);
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
      if (error) {
        setErr(error.message);
        return;
      }
      setQrSvg(null);
      setManualSecret(null);
      setFactorId(null);
      setCode('');
      setMsg('TOTP 2FA enabled and session upgraded to AAL2.');
      await load();
    } finally {
      setBusy(false);
    }
  };

  const unenroll = async (id: string) => {
    if (!supabase?.auth?.mfa) return;
    setErr(null);
    setMsg(null);
    setBusy(true);
    try {
      const { error } = await supabase.auth.mfa.unenroll({ factorId: id });
      if (error) {
        setErr(error.message);
        return;
      }
      setMsg('Authenticator factor removed.');
      await load();
    } finally {
      setBusy(false);
    }
  };

  const toggleEnforcement = async (nextEnabled: boolean) => {
    if (!supabase) return;
    if (nextEnabled && currentAal !== 'aal2' && !confirmEnableAal1) {
      setConfirmEnableAal1(true);
      return;
    }
    setErr(null);
    setMsg(null);
    setBusy(true);
    try {
      const { error } = await supabase.rpc('platform_set_mfa_enforcement', { p_enabled: nextEnabled });
      if (error) {
        setErr(friendlyError(error));
        return;
      }
      setConfirmEnableAal1(false);
      setMsg(
        nextEnabled
          ? 'Privileged MFA enforcement enabled (AAL2 required).'
          : 'Privileged MFA enforcement disabled (optional mode).',
      );
      await load();
    } finally {
      setBusy(false);
    }
  };

  const isAal2 = currentAal === 'aal2' || Boolean(status?.is_aal2);
  const needsUpgrade = Boolean(status?.is_privileged && status?.enforcement_enabled && !status?.compliant);

  return (
    <Card className="p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
          <ShieldCheck size={14} aria-hidden="true" /> Two-Factor Authentication (TOTP)
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {status?.is_privileged && <Badge variant="info">Privileged role</Badge>}
          <Badge variant={isAal2 ? 'success' : 'warning'}>
            {isAal2 ? 'AAL2 Verified' : 'AAL1 — Password only'}
          </Badge>
          <span className="text-xs font-mono text-text-muted">
            {factors.length > 0 ? `${factors.length} active` : 'Not enrolled'}
          </span>
        </div>
      </div>

      {needsUpgrade && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-danger/30 bg-badge-warning-bg px-3 py-2 text-xs text-badge-warning-fg"
        >
          <ShieldAlert size={14} className="shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            MFA enforcement is active for privileged roles. Enroll and verify an authenticator app to
            upgrade this session to <strong>AAL2</strong> before running sensitive admin actions.
          </span>
        </div>
      )}

      {err && <p role="alert" className="text-xs text-danger">{err}</p>}
      {msg && <p role="status" className="text-xs text-archive-green">{msg}</p>}

      {factors.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border bg-surface-hover/50">
          {factors.map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
              <div className="min-w-0">
                <span className="font-medium text-text">{f.friendly_name || 'Authenticator App'}</span>
                <span className="ml-2 font-mono text-text-muted">{f.id.slice(0, 8)}</span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => void unenroll(f.id)}
                className="text-text-muted hover:text-danger"
              >
                <Trash2 size={13} className="mr-1" aria-hidden="true" /> Unenroll
              </Button>
            </li>
          ))}
        </ul>
      )}

      {!qrSvg ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => void startEnroll()}>
            Enroll authenticator app
          </Button>
        </div>
      ) : (
        <div className="space-y-3 rounded-lg border border-border bg-surface-hover p-3">
          <div className="flex flex-col sm:flex-row gap-4 items-start">
            <img
              src={qrSvg}
              alt="Scan TOTP QR code"
              className="w-36 h-36 rounded border border-border bg-ivory p-1 shrink-0"
            />
            <div className="space-y-2 text-xs text-text-muted min-w-0">
              <p className="text-text font-medium">Scan this QR code with your authenticator app.</p>
              {manualSecret && (
                <div>
                  <span className="block">Manual entry secret:</span>
                  <code className="block mt-0.5 break-all rounded bg-surface px-2 py-1 font-mono text-[11px] text-text border border-border">
                    {manualSecret}
                  </code>
                </div>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  aria-label="6-digit TOTP code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="6-digit code"
                  className="px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-mono text-text focus:outline-none focus:ring-2 focus:ring-terracotta/40"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={busy || code.trim().length < 6}
                  onClick={() => void verifyCode()}
                >
                  Verify &amp; activate
                </Button>
                <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={cancelEnroll}>
                  Cancel
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showPolicyControl && status && (
        <div className="pt-3 border-t border-border space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Privileged MFA Policy
              </div>
              <p className="text-xs text-text-muted">
                Applies to Director, MasterAdmin, SystemAdmin, FinanceAdmin, and HRAdmin.
              </p>
            </div>
            <Badge variant={status.enforcement_enabled ? 'success' : 'neutral'}>
              {status.enforcement_enabled ? 'Enforced (AAL2 required)' : 'Optional (dev/onboarding)'}
            </Badge>
          </div>

          {confirmEnableAal1 && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-border bg-badge-warning-bg px-3 py-2 text-xs text-badge-warning-fg"
            >
              <AlertTriangle size={14} className="shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1.5">
                <p>
                  Your current session is <strong>AAL1</strong>. Enabling enforcement now will block
                  secret-management RPCs until you verify a TOTP factor. Continue?
                </p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={() => void toggleEnforcement(true)}
                  >
                    Confirm &amp; enforce
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => setConfirmEnableAal1(false)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            </div>
          )}

          {isMasterAdmin && !confirmEnableAal1 && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => void toggleEnforcement(!status.enforcement_enabled)}
            >
              {status.enforcement_enabled ? 'Disable enforcement (optional)' : 'Require AAL2 for privileged roles'}
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}
