export interface HealthJob {
  job: string;
  schedule: string;
  last_status: string | null;
  last_run: string | null;
}

export interface PlatformHealthSnapshot {
  checked_at: string;
  postgres_version: string;
  db_size_bytes: number;
  users: number;
  tables: number;
  tables_without_rls: string[];
  policies: number;
  storage: { bucket: string; objects: number; bytes: number }[];
  migrations: { applied: number; latest: string } | null;
  jobs: HealthJob[] | null;
}

export interface ServiceHeartbeat {
  service: 'rag-worker' | 'rag-briefs';
  seen_at: string;
  info: { model?: string; processed?: number; posted?: number; poll_s?: number; lab_code?: string };
}

export type RagPingState = { ok: true; model: string; ms: number } | { ok: false; why: string } | null;

// A worker polls every poll_s; three missed polls (at least 5 min) means it stopped.
// Briefs run hourly from the host scheduler, so allow two hours.
export const STALE_MS = {
  'rag-worker': (h: ServiceHeartbeat) => Math.max(3 * (h.info.poll_s ?? 60), 300) * 1000,
  'rag-briefs': () => 2 * 3600 * 1000,
};

export function formatAlertTimestamp(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString('en-IN') : 'never';
}

export function beatTile(
  h: ServiceHeartbeat | undefined,
  service: ServiceHeartbeat['service'],
  nowMs: number = Date.now(),
): { value: string; tone: 'ok' | 'warn' } {
  if (!h) return { value: 'Never reported', tone: 'warn' };
  const age = nowMs - new Date(h.seen_at).getTime();
  const what =
    service === 'rag-worker'
      ? `${h.info.processed ?? 0} doc(s) last pass`
      : `${h.info.posted ?? 0} brief(s) last run`;
  return {
    value: `${formatAlertTimestamp(h.seen_at)} · ${h.info.model ?? '?'} · ${what}`,
    tone: age > STALE_MS[service](h) ? 'warn' : 'ok',
  };
}

export interface OperationalAlertInput {
  health: Pick<PlatformHealthSnapshot, 'tables_without_rls' | 'jobs'> | null;
  beats: ServiceHeartbeat[];
  rag?: RagPingState;
  ragUrl?: string;
  nowMs?: number;
}

/**
 * Single source of truth for operational alerts surfaced in PlatformHealth
 * and mirrored in rag/alerts.py for outbound webhook/SMTP notifications.
 */
export function evaluateOperationalAlerts({
  health,
  beats,
  rag = null,
  ragUrl,
  nowMs = Date.now(),
}: OperationalAlertInput): string[] {
  const alerts: string[] = [];
  const worker = beatTile(beats.find((b) => b.service === 'rag-worker'), 'rag-worker', nowMs);
  if (worker.tone === 'warn') {
    alerts.push(`Document worker alert: ${worker.value}`);
  }
  if (ragUrl && rag && !rag.ok) {
    alerts.push(`Ask SURYA AI service unreachable: ${rag.why}`);
  }
  if (health) {
    const failedJobs = (health.jobs ?? []).filter((j) => j.last_status && j.last_status !== 'succeeded');
    for (const j of failedJobs) {
      alerts.push(`Scheduled job failed: ${j.job} (${j.last_status})`);
    }
    if (health.tables_without_rls.length > 0) {
      alerts.push(
        `Row-Level Security disabled on ${health.tables_without_rls.length} table(s): ${health.tables_without_rls.join(', ')}`,
      );
    }
  }
  return alerts;
}
