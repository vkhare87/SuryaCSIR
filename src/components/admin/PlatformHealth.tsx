import { useCallback, useEffect, useState } from 'react';
import { Activity, Cpu, Database, HardDrive, Mail, RefreshCw, Shield, Sparkles } from 'lucide-react';
import { supabase, getSupabaseUrl } from '../../utils/supabaseClient';
import { Card, Badge } from '../ui/Cards';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { friendlyError } from '../../lib/errors';

interface Health {
  checked_at: string;
  postgres_version: string;
  db_size_bytes: number;
  users: number;
  tables: number;
  tables_without_rls: string[];
  policies: number;
  storage: { bucket: string; objects: number; bytes: number }[];
  migrations: { applied: number; latest: string } | null;
  jobs: { job: string; schedule: string; last_status: string | null; last_run: string | null }[] | null;
}

interface Heartbeat { service: 'rag-worker' | 'rag-briefs'; seen_at: string; info: { model?: string; processed?: number; posted?: number; poll_s?: number } }
interface NoticeRule { kind: string; rule_version: number; sent: number; unopened: number; dismissed: number; dismiss_pct: number }
type RagState = { ok: true; model: string; ms: number } | { ok: false; why: string } | null;

// A worker polls every poll_s; three missed polls (at least 5 min) means it stopped.
// Briefs run hourly from the host scheduler, so allow two hours.
const STALE_MS = { 'rag-worker': (h: Heartbeat) => Math.max(3 * (h.info.poll_s ?? 60), 300) * 1000, 'rag-briefs': () => 2 * 3600 * 1000 };

async function pingRag(base: string): Promise<RagState> {
  const started = performance.now();
  try {
    const res = await fetch(`${base}/health`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return { ok: false, why: `answered ${res.status}` };
    const body = (await res.json()) as { env_model?: string };
    return { ok: true, model: body.env_model ?? '?', ms: Math.round(performance.now() - started) };
  } catch {
    return { ok: false, why: 'not reachable' };
  }
}

function beatTile(h: Heartbeat | undefined, service: Heartbeat['service']): { value: string; tone: 'ok' | 'warn' } {
  if (!h) return { value: 'Never reported', tone: 'warn' };
  const age = Date.now() - new Date(h.seen_at).getTime();
  const what = service === 'rag-worker' ? `${h.info.processed ?? 0} doc(s) last pass` : `${h.info.posted ?? 0} brief(s) last run`;
  return { value: `${when(h.seen_at)} · ${h.info.model ?? '?'} · ${what}`, tone: age > STALE_MS[service](h) ? 'warn' : 'ok' };
}

const mb = (b: number) => `${(b / 1048576).toFixed(1)} MB`;
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN') : 'never');

// The URL is public (it ships in the bundle); only the kind of host is shown.
function databaseHost(): string {
  const url = getSupabaseUrl();
  if (!url) return 'Not connected (mock data)';
  const host = new URL(url).host;
  if (host.endsWith('.supabase.co')) return 'Supabase Cloud';
  if (host === window.location.host) return 'Self-hosted, on this server';
  return `Self-hosted (${host})`;
}

function Tile({ icon: Icon, label, value, tone = 'ok' }: { icon: typeof Database; label: string; value: string; tone?: 'ok' | 'warn' }) {
  return (
    <div className="flex items-center gap-3 p-3 rounded-lg border border-border bg-surface-hover">
      <Icon size={18} className={tone === 'ok' ? 'text-archive-green' : 'text-terracotta'} />
      <div>
        <div className="font-semibold text-text text-sm">{label}</div>
        <div className="text-[11px] text-text-muted">{value}</div>
      </div>
    </div>
  );
}

export function PlatformHealth() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [beats, setBeats] = useState<Heartbeat[]>([]);
  const [rag, setRag] = useState<RagState>(null);
  const [notices, setNotices] = useState<NoticeRule[]>([]);
  const ragUrl = import.meta.env.VITE_RAG_URL;

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const [{ data, error: err }, hb, ping, nr] = await Promise.all([
      supabase.rpc('platform_health'),
      supabase.from('platform_heartbeats').select('service, seen_at, info'),
      ragUrl ? pingRag(ragUrl) : Promise.resolve(null),
      supabase.rpc('notification_rule_report', { p_days: 90 }),
    ]);
    if (err) setError(friendlyError(err));
    else { setHealth(data as Health); setError(''); }
    setBeats((hb.data ?? []) as Heartbeat[]);
    setRag(ping);
    setNotices((nr.data ?? []) as NoticeRule[]);
    setLoading(false);
  }, [ragUrl]);

  useEffect(() => { void load(); }, [load]);

  const worker = beatTile(beats.find(b => b.service === 'rag-worker'), 'rag-worker');
  const briefs = beatTile(beats.find(b => b.service === 'rag-briefs'), 'rag-briefs');
  const alerts: string[] = [];
  if (worker.tone === 'warn') alerts.push(`Document worker alert: ${worker.value}`);
  if (ragUrl && rag && !rag.ok) alerts.push(`Ask SURYA AI service unreachable: ${rag.why}`);
  if (health && health.tables_without_rls.length > 0) {
    alerts.push(`Row-Level Security disabled on ${health.tables_without_rls.length} table(s): ${health.tables_without_rls.join(', ')}`);
  }

  return (
    <div className="space-y-6">
      {alerts.length > 0 && (
        <div
          role="alert"
          className="rounded-lg border border-danger/30 bg-badge-danger-bg px-4 py-3 text-xs text-badge-danger-fg space-y-1"
        >
          <div className="font-semibold uppercase tracking-wide">Operational Alerts</div>
          <ul className="list-disc pl-4 space-y-0.5">
            {alerts.map((msg) => <li key={msg}>{msg}</li>)}
          </ul>
        </div>
      )}
      <Card className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-text-muted uppercase tracking-wide">Environment</h2>
          <Button variant="secondary" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Check again
          </Button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Tile icon={Database} label="Database" value={databaseHost()} tone={getSupabaseUrl() ? 'ok' : 'warn'} />
          <Tile icon={Sparkles} label="Ask SURYA service"
            value={!ragUrl ? 'Off in this build' : !rag ? 'Checking…' : rag.ok ? `Up · ${rag.model} · ${rag.ms} ms` : `Down (${rag.why})`}
            tone={rag?.ok ? 'ok' : 'warn'} />
          <Tile icon={Activity} label="App build" value={import.meta.env.PROD ? 'Production' : 'Development'} />
          <Tile icon={Cpu} label="Document worker" value={worker.value} tone={worker.tone} />
          <Tile icon={Mail} label="Scheduled briefs" value={briefs.value} tone={briefs.tone} />
        </div>
        <p className="text-xs text-text-muted">
          The database and AI service are fixed when the app is built. To move to another host, the server
          operator re-runs the install (deploy/pilot/README.md). They are not changed from this screen.
        </p>
      </Card>

      {error && <Card><EmptyState variant="error" icon={Shield} title="Could not read health" description={error} /></Card>}

      {health && (
        <>
          <Card className="space-y-3">
            <h2 className="text-base font-semibold text-text-muted uppercase tracking-wide">Database</h2>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <Tile icon={Database} label="Size" value={`${mb(health.db_size_bytes)} · Postgres ${health.postgres_version}`} />
              <Tile icon={Activity} label="Accounts" value={`${health.users} users`} />
              <Tile icon={Shield} label="Row security"
                value={health.tables_without_rls.length === 0
                  ? `All ${health.tables} tables · ${health.policies} policies`
                  : `${health.tables_without_rls.length} table(s) without RLS`}
                tone={health.tables_without_rls.length === 0 ? 'ok' : 'warn'} />
              <Tile icon={Activity} label="Migrations"
                value={health.migrations ? `${health.migrations.applied} applied · latest ${health.migrations.latest}` : 'Not tracked here'}
                tone={health.migrations ? 'ok' : 'warn'} />
            </div>
            {health.tables_without_rls.length > 0 && (
              <p className="text-xs text-terracotta">Tables without RLS: {health.tables_without_rls.join(', ')}</p>
            )}
            <p className="text-[11px] text-text-muted">Checked {when(health.checked_at)}</p>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="space-y-3">
              <h2 className="text-base font-semibold text-text-muted uppercase tracking-wide flex items-center gap-2">
                <HardDrive size={16} /> File storage
              </h2>
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-text-muted"><th className="py-1">Bucket</th><th>Files</th><th>Size</th></tr></thead>
                <tbody>
                  {health.storage.map(s => (
                    <tr key={s.bucket} className="border-t border-border">
                      <td className="py-1.5 text-text">{s.bucket}</td><td>{s.objects}</td><td>{mb(s.bytes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>

            <Card className="space-y-3">
              <h2 className="text-base font-semibold text-text-muted uppercase tracking-wide">Scheduled jobs</h2>
              {health.jobs === null ? (
                <p className="text-sm text-text-muted">Job history is not readable on this database.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-text-muted"><th className="py-1">Job</th><th>Last run</th><th>Result</th></tr></thead>
                  <tbody>
                    {health.jobs.map(j => (
                      <tr key={j.job} className="border-t border-border">
                        <td className="py-1.5 text-text">{j.job}</td>
                        <td className="text-xs">{when(j.last_run)}</td>
                        <td>
                          <Badge variant={j.last_status === 'succeeded' ? 'success' : j.last_status ? 'danger' : 'neutral'}>
                            {j.last_status ?? 'not yet'}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          </div>
        </>
      )}

      {notices.length > 0 && (
        <Card className="space-y-3">
          <h2 className="text-base font-semibold text-text-muted uppercase tracking-wide">Notices people ignore · last 90 days</h2>
          <p className="text-xs text-text-muted">A rule that people often dismiss needs a change or must stop. Each new version of a rule gets its own line.</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-text-muted"><th className="py-1">Notice</th><th>Version</th><th>Sent</th><th>Not opened</th><th>Dismissed</th></tr></thead>
              <tbody>
                {notices.map(r => (
                  <tr key={`${r.kind}:${r.rule_version}`} className="border-t border-border">
                    <td className="py-1.5 text-text">{r.kind}</td><td>{r.rule_version}</td><td>{r.sent}</td><td>{r.unopened}</td>
                    <td>{r.dismissed} ({r.dismiss_pct}%)</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
