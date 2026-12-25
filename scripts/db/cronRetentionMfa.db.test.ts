// @vitest-environment node
// Covers 20261225000107_cron_and_log_retention.sql and 20261225000108_privileged_mfa_readiness.sql.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `9e900000-0000-0000-0000-0000000000${n}`;
const U = {
  master: u('01'),
  sys: u('02'),
  director: u('03'),
  finance: u('04'),
  hr: u('05'),
  scientist: u('06'),
} as const;

let db: PGlite;

beforeAll(async () => {
  db = await migratedDb();
  const users = Object.values(U).map(id => `('${id}', '${id.slice(-2)}@mfa.local')`).join(', ');
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${users};
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role) VALUES
      ('${U.master}', 'MasterAdmin'),
      ('${U.sys}', 'SystemAdmin'),
      ('${U.director}', 'Director'),
      ('${U.finance}', 'FinanceAdmin'),
      ('${U.hr}', 'HRAdmin'),
      ('${U.scientist}', 'Scientist');
    UPDATE public.user_profiles p
       SET active_role = (SELECT role FROM public.user_roles r WHERE r.user_id = p.user_id LIMIT 1);
  `);
}, 180000);

afterAll(async () => { await db?.close(); });

describe('Analytics refresh & log retention archival (20261225000107)', () => {
  it('allows cron/superuser, MasterAdmin, and SystemAdmin to refresh analytics views, blocks others', async () => {
    await db.exec(`SELECT public.refresh_analytics_views()`);
    await as(db, U.master, tx => tx.query(`SELECT public.refresh_analytics_views()`));
    await as(db, U.sys, tx => tx.query(`SELECT public.refresh_analytics_views()`));
    await expect(
      as(db, U.scientist, tx => tx.query(`SELECT public.refresh_analytics_views()`)),
    ).rejects.toThrow(/Not authorized/i);
  });

  it('archives aged audit logs non-destructively, handles idempotency, enforces immutability, and isolates RLS', async () => {
    const oldAuditTs = '2025-02-15T10:00:00Z';
    const recentAuditTs = '2026-12-20T10:00:00Z';
    const oldNotifId = '9f000000-0000-0000-0000-000000000001';
    const oldOpenNotifId = '9f000000-0000-0000-0000-000000000002';
    const otherNotifId = '9f000000-0000-0000-0000-000000000003';
    const pmsOldId = '9f100000-0000-0000-0000-000000000001';
    const pmsEntityId = '9f100000-0000-0000-0000-000000000009';

    await db.exec(`
      INSERT INTO public.platform_audit_log (actor_id, actor_role, entity, entity_key, action, created_at) VALUES
        ('${U.master}', 'authenticated', 'csir_rules', 'old_rule', 'updated', '${oldAuditTs}'),
        ('${U.master}', 'authenticated', 'csir_rules', 'new_rule', 'updated', '${recentAuditTs}');

      INSERT INTO public.pms_audit_logs (id, user_id, action, entity_type, entity_id, details, created_at) VALUES
        ('${pmsOldId}', '${U.hr}', 'REPORT_FINALIZED', 'pms_report', '${pmsEntityId}', '{}'::jsonb, '${oldAuditTs}');

      INSERT INTO public.notifications (id, user_id, kind, severity, title, dedupe_key, status, created_at) VALUES
        ('${oldNotifId}', '${U.scientist}', 'reminder', 'info', 'Old closed', 'old-closed', 'read', '2025-03-01T00:00:00Z'),
        ('${oldOpenNotifId}', '${U.scientist}', 'reminder', 'info', 'Old open', 'old-open', 'open', '2025-03-01T00:00:00Z'),
        ('${otherNotifId}', '${U.hr}', 'reminder', 'info', 'Other closed', 'other-closed', 'dismissed', '2025-03-01T00:00:00Z');
    `);

    // Scientist cannot invoke archive helper.
    await expect(
      as(db, U.scientist, tx => tx.query(`SELECT public.archive_operational_logs()`)),
    ).rejects.toThrow(/Not authorized/i);

    // Non-destructive default run copies aged rows and prunes nothing.
    const r1 = await db.query<{ res: Record<string, number | string> }>(
      `SELECT public.archive_operational_logs(interval '1 year', interval '180 days', false) AS res`,
    );
    expect(Number(r1.rows[0].res.platform_audit_copied)).toBeGreaterThanOrEqual(1);
    expect(Number(r1.rows[0].res.pms_audit_copied)).toBe(1);
    expect(Number(r1.rows[0].res.notifications_copied)).toBe(2);
    expect(Number(r1.rows[0].res.notifications_pruned)).toBe(0);

    // Hot audit tables are never deleted from.
    const hotAuditCount = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM public.platform_audit_log WHERE entity_key = 'old_rule'`,
    );
    expect(hotAuditCount.rows[0].n).toBe(1);

    // Re-running is idempotent (0 new rows copied).
    const r2 = await db.query<{ res: Record<string, number | string> }>(
      `SELECT public.archive_operational_logs(interval '1 year', interval '180 days', false) AS res`,
    );
    expect(Number(r2.rows[0].res.platform_audit_copied)).toBe(0);
    expect(Number(r2.rows[0].res.pms_audit_copied)).toBe(0);
    expect(Number(r2.rows[0].res.notifications_copied)).toBe(0);

    // Opt-in pruning deletes only archived closed notifications, preserving open ones.
    const r3 = await db.query<{ res: Record<string, number | string> }>(
      `SELECT public.archive_operational_logs(interval '1 year', interval '180 days', true) AS res`,
    );
    expect(Number(r3.rows[0].res.notifications_pruned)).toBe(2);
    const remaining = await db.query<{ id: string }>(`SELECT id FROM public.notifications ORDER BY id`);
    expect(remaining.rows.map(r => r.id)).toEqual([oldOpenNotifId]);

    // Archive tables are immutable.
    await expect(
      db.exec(`DELETE FROM public.platform_audit_log_archive`),
    ).rejects.toThrow(/append-only/i);
    await expect(
      db.exec(`UPDATE public.pms_audit_logs_archive SET action = 'TAMPERED'`),
    ).rejects.toThrow(/append-only/i);

    // RLS isolation on archive tables.
    const sciPlatArchive = await as(db, U.scientist, tx =>
      tx.query(`SELECT * FROM public.platform_audit_log_archive`),
    );
    expect(sciPlatArchive.rows).toHaveLength(0);

    const sciPmsArchive = await as(db, U.scientist, tx =>
      tx.query(`SELECT * FROM public.pms_audit_logs_archive`),
    );
    expect(sciPmsArchive.rows).toHaveLength(0);

    const hrPmsArchive = await as(db, U.hr, tx =>
      tx.query(`SELECT * FROM public.pms_audit_logs_archive`),
    );
    expect(hrPmsArchive.rows).toHaveLength(1);

    const sciNotifArchive = await as(db, U.scientist, tx =>
      tx.query<{ id: string }>(`SELECT id FROM public.notifications_archive`),
    );
    expect(sciNotifArchive.rows.map(r => r.id)).toEqual([oldNotifId]);

    // platform_health reports zero tables without RLS (including partitions).
    const health = await as(db, U.master, tx =>
      tx.query<{ h: { tables_without_rls: string[] } }>(`SELECT public.platform_health() AS h`),
    );
    expect(health.rows[0].h.tables_without_rls).toEqual([]);
  });
});

describe('Privileged role TOTP MFA (aal2) readiness (20261225000108)', () => {
  it('defaults to disabled so local dev is never locked out', async () => {
    for (const userId of [U.master, U.sys, U.director, U.finance, U.hr, U.scientist]) {
      const res = await as(db, userId, tx =>
        tx.query<{ ok: boolean }>(`SELECT public.caller_meets_mfa_requirement() AS ok`),
        { aal: 'aal1' },
      );
      expect(res.rows[0].ok).toBe(true);
    }

    const status = await as(db, U.director, tx =>
      tx.query<{ s: { aal: string; is_aal2: boolean; is_privileged: boolean; enforcement_enabled: boolean; compliant: boolean } }>(
        `SELECT public.caller_mfa_status() AS s`,
      ),
      { aal: 'aal1' },
    );
    expect(status.rows[0].s).toEqual({
      aal: 'aal1',
      is_aal2: false,
      is_privileged: true,
      enforcement_enabled: false,
      compliant: true,
    });
  });

  it('allows only MasterAdmin to toggle enforcement and logs the change to platform_audit_log', async () => {
    await expect(
      as(db, U.sys, tx => tx.query(`SELECT public.platform_set_mfa_enforcement(true)`)),
    ).rejects.toThrow(/MasterAdmin only/i);

    await as(db, U.master, tx =>
      tx.query(`SELECT public.platform_set_mfa_enforcement(true)`),
      { aal: 'aal2' },
    );

    const audit = await db.query<{ entity_key: string; after: { value: { enabled: boolean } } }>(
      `SELECT entity_key, after FROM public.platform_audit_log
        WHERE entity = 'platform_settings' AND entity_key = 'security.require_mfa_privileged'
        ORDER BY id DESC LIMIT 1`,
    );
    expect(audit.rows[0].after.value.enabled).toBe(true);
  });

  it('blocks aal1 and allows aal2 for all 5 privileged roles while leaving non-privileged roles unaffected', async () => {
    // Ensure enforcement is on.
    await db.query(
      `UPDATE public.platform_settings SET value = '{"enabled": true}'::jsonb WHERE key = 'security.require_mfa_privileged'`,
    );

    for (const userId of [U.master, U.sys, U.director, U.finance, U.hr]) {
      const aal1 = await as(db, userId, tx =>
        tx.query<{ ok: boolean }>(`SELECT public.caller_meets_mfa_requirement() AS ok`),
        { aal: 'aal1' },
      );
      expect(aal1.rows[0].ok).toBe(false);

      await expect(
        as(db, userId, tx => tx.query(`SELECT public.assert_privileged_mfa()`), { aal: 'aal1' }),
      ).rejects.toThrow(/aal2/i);

      const aal2 = await as(db, userId, tx =>
        tx.query<{ ok: boolean }>(`SELECT public.caller_meets_mfa_requirement() AS ok`),
        { aal: 'aal2' },
      );
      expect(aal2.rows[0].ok).toBe(true);
    }

    // Non-privileged Scientist remains unaffected on aal1.
    const sci = await as(db, U.scientist, tx =>
      tx.query<{ ok: boolean }>(`SELECT public.caller_meets_mfa_requirement() AS ok`),
      { aal: 'aal1' },
    );
    expect(sci.rows[0].ok).toBe(true);

    // platform_set_secret and platform_clear_secret enforce aal2 when enabled.
    await expect(
      as(db, U.master, tx =>
        tx.query(`SELECT public.platform_set_secret('llm.test', 'cipher', '1234')`),
        { aal: 'aal1' },
      ),
    ).rejects.toThrow(/aal2/i);

    await as(db, U.master, tx =>
      tx.query(`SELECT public.platform_set_secret('llm.test', 'cipher', '1234')`),
      { aal: 'aal2' },
    );

    await expect(
      as(db, U.master, tx =>
        tx.query(`SELECT public.platform_clear_secret('llm.test')`),
        { aal: 'aal1' },
      ),
    ).rejects.toThrow(/aal2/i);

    await as(db, U.master, tx =>
      tx.query(`SELECT public.platform_clear_secret('llm.test')`),
      { aal: 'aal2' },
    );

    // Disabling restores aal1 access cleanly.
    await as(db, U.master, tx =>
      tx.query(`SELECT public.platform_set_mfa_enforcement(false)`),
      { aal: 'aal2' },
    );
    const restored = await as(db, U.master, tx =>
      tx.query<{ ok: boolean }>(`SELECT public.caller_meets_mfa_requirement() AS ok`),
      { aal: 'aal1' },
    );
    expect(restored.rows[0].ok).toBe(true);
  });
});
