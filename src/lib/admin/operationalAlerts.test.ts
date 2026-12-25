import { describe, it, expect } from 'vitest';
import { beatTile, evaluateOperationalAlerts, type ServiceHeartbeat } from './operationalAlerts';

const NOW = Date.parse('2026-12-25T12:00:00Z');

describe('evaluateOperationalAlerts', () => {
  const healthyBeat: ServiceHeartbeat = {
    service: 'rag-worker',
    seen_at: new Date(NOW - 60_000).toISOString(),
    info: { model: 'qwen', processed: 2, poll_s: 60 },
  };

  it('returns no alerts when worker is fresh, jobs succeeded, and all tables have RLS', () => {
    const alerts = evaluateOperationalAlerts({
      health: {
        tables_without_rls: [],
        jobs: [{ job: 'refresh-analytics-views', schedule: '*/15 * * * *', last_status: 'succeeded', last_run: healthyBeat.seen_at }],
      },
      beats: [healthyBeat],
      nowMs: NOW,
    });
    expect(alerts).toEqual([]);
  });

  it('flags missing or stale rag-worker heartbeat after 3 missed polls (min 300s)', () => {
    const staleBeat: ServiceHeartbeat = {
      service: 'rag-worker',
      seen_at: new Date(NOW - 301_000).toISOString(),
      info: { model: 'qwen', processed: 0, poll_s: 60 },
    };
    expect(beatTile(staleBeat, 'rag-worker', NOW).tone).toBe('warn');
    expect(
      evaluateOperationalAlerts({ health: null, beats: [staleBeat], nowMs: NOW }),
    ).toEqual([expect.stringContaining('Document worker alert:')]);

    expect(
      evaluateOperationalAlerts({ health: null, beats: [], nowMs: NOW }),
    ).toEqual(['Document worker alert: Never reported']);
  });

  it('flags failed scheduled jobs and tables without RLS', () => {
    const alerts = evaluateOperationalAlerts({
      health: {
        tables_without_rls: ['legacy_temp'],
        jobs: [
          { job: 'archive-operational-logs', schedule: '0 3 1 * *', last_status: 'failed', last_run: null },
          { job: 'refresh-analytics-views', schedule: '*/15 * * * *', last_status: null, last_run: null },
        ],
      },
      beats: [healthyBeat],
      ragUrl: 'https://rag.local',
      rag: { ok: false, why: 'not reachable' },
      nowMs: NOW,
    });
    expect(alerts).toEqual([
      'Ask SURYA AI service unreachable: not reachable',
      'Scheduled job failed: archive-operational-logs (failed)',
      'Row-Level Security disabled on 1 table(s): legacy_temp',
    ]);
  });
});
