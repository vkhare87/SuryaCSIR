// @vitest-environment node
// Covers 20261225000109_integration_reconciliation_and_multilab.sql.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `a1a00000-0000-0000-0000-0000000000${n}`;
const U = {
  master: u('01'),
  sys: u('02'),
  hr: u('03'),
  sci: u('04'),
} as const;

const CORE_MULTILAB_TABLES = [
  'divisions', 'labs', 'user_roles', 'staff', 'projects', 'proposals',
  'project_staff', 'phd_students', 'equipment', 'scientific_outputs',
  'ip_intelligence', 'mous', 'tech_transfers', 'committees', 'meetings',
  'tickets', 'pms_reports', 'pms_awps', 'integration_inbox', 'notices',
  'calendar_events', 'holidays',
];

let db: PGlite;

beforeAll(async () => {
  db = await migratedDb();
  const users = Object.values(U).map(id => `('${id}', '${id.slice(-2)}@ent.local')`).join(', ');
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${users};
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role, lab_code) VALUES
      ('${U.master}', 'MasterAdmin', 'AMPRI'),
      ('${U.sys}', 'SystemAdmin', 'AMPRI'),
      ('${U.hr}', 'HRAdmin', 'AMPRI'),
      ('${U.sci}', 'Scientist', 'AMPRI');
    UPDATE public.user_profiles p
       SET active_role = (SELECT role FROM public.user_roles r WHERE r.user_id = p.user_id LIMIT 1);
  `);
}, 180000);

afterAll(async () => { await db?.close(); });

describe('Multi-lab lab_code readiness (20261225000109)', () => {
  it('ensures all 22 core operational tables carry NOT NULL lab_code defaulting to AMPRI', async () => {
    const r = await db.query<{ table_name: string; is_nullable: string; column_default: string }>(
      `SELECT table_name, is_nullable, column_default
         FROM information_schema.columns
        WHERE table_schema = 'public'
          AND column_name = 'lab_code'
          AND table_name = ANY($1::text[])
        ORDER BY table_name`,
      [CORE_MULTILAB_TABLES],
    );
    expect(r.rows.map(x => x.table_name)).toEqual([...CORE_MULTILAB_TABLES].sort());
    for (const row of r.rows) {
      expect(row.is_nullable).toBe('NO');
      // `labs` is the master directory table where lab_code is the lab's own key (no tenant default).
      if (row.table_name !== 'labs') {
        expect(row.column_default).toContain('AMPRI');
      }
    }

    const inLab = await as(db, U.sci, tx =>
      tx.query<{ ok: boolean }>(`SELECT public.caller_in_lab('AMPRI') AS ok`),
    );
    const otherLab = await as(db, U.sci, tx =>
      tx.query<{ ok: boolean }>(`SELECT public.caller_in_lab('NCL') AS ok`),
    );
    expect(inLab.rows[0].ok).toBe(true);
    expect(otherLab.rows[0].ok).toBe(false);
  });
});

describe('integration_inbox reconciliation & dead-letter/retry (20261225000109)', () => {
  it('blocks unauthorized callers and reconciles Pravesh/AHEAD+/eHRMS/PFMS feeds end-to-end', async () => {
    await expect(
      as(db, U.sci, tx =>
        tx.query(`SELECT public.integration_record_ingest('PRAVESH', 'candidate', 'C-1', '{"name":"A"}'::jsonb)`),
      ),
    ).rejects.toThrow(/Not authorized/i);

    await expect(
      as(db, U.sci, tx => tx.query(`SELECT public.integration_reconcile_batch()`)),
    ).rejects.toThrow(/Not authorized/i);

    // Stage 4 valid + 1 malformed PFMS record.
    await as(db, U.sys, async tx => {
      await tx.query(`SELECT public.integration_record_ingest('PRAVESH', 'candidate', 'P-1', '{"name":"Asha"}'::jsonb)`);
      await tx.query(`SELECT public.integration_record_ingest('AHEAD_PLUS', 'project', 'A-1', '{"project_no":"GAP-10"}'::jsonb)`);
      await tx.query(`SELECT public.integration_record_ingest('EHRMS', 'staff', 'E-1', '{"email":"e1@csir.res.in"}'::jsonb)`);
      await tx.query(`SELECT public.integration_record_ingest('PFMS', 'receipt', 'F-1', '{"project_no":"GAP-10","amount":50000}'::jsonb)`);
      await tx.query(`SELECT public.integration_record_ingest('PFMS', 'receipt', 'F-BAD', '{"project_no":"GAP-10","amount":-100}'::jsonb)`);
    });

    const batch = await as(db, U.master, tx =>
      tx.query<{ r: { processed: number; applied: number; failed: number } }>(
        `SELECT public.integration_reconcile_batch(NULL, 50) AS r`,
      ),
    );
    expect(batch.rows[0].r.processed).toBe(5);
    expect(batch.rows[0].r.applied).toBe(4);
    expect(batch.rows[0].r.failed).toBe(1);

    const badRow = (await db.query<{ id: string; status: string; error_message: string; lab_code: string }>(
      `SELECT id, status, error_message, lab_code FROM public.integration_inbox WHERE external_id = 'F-BAD'`,
    )).rows[0];
    expect(badRow.status).toBe('FAILED');
    expect(badRow.error_message).toMatch(/non-negative/i);
    expect(badRow.lab_code).toBe('AMPRI');

    // Retry queues back to PENDING and writes an audit log entry.
    await as(db, U.hr, tx =>
      tx.query(`SELECT public.integration_retry_entry($1)`, [badRow.id]),
    );
    const afterRetry = (await db.query<{ status: string }>(
      `SELECT status FROM public.integration_inbox WHERE id = $1`,
      [badRow.id],
    )).rows[0];
    expect(afterRetry.status).toBe('PENDING');

    const audit = await db.query<{ entity: string; action: string }>(
      `SELECT entity, action FROM public.platform_audit_log WHERE entity = 'integration_inbox' ORDER BY id DESC LIMIT 1`,
    );
    expect(audit.rows[0]).toEqual({ entity: 'integration_inbox', action: 'updated' });

    // Claim + mark APPLIED directly (as reconcile_worker.py does).
    const claimed = (await as(db, U.sys, tx =>
      tx.query<{ id: string; retry_count: number }>(`SELECT id, retry_count FROM public.integration_claim_next('PFMS')`),
    )).rows[0];
    expect(claimed.id).toBe(badRow.id);
    expect(claimed.retry_count).toBe(2);

    await as(db, U.sys, tx =>
      tx.query(`SELECT public.integration_mark_result($1, 'APPLIED', NULL)`, [claimed.id]),
    );
    const finalStatus = (await db.query<{ status: string }>(
      `SELECT status FROM public.integration_inbox WHERE id = $1`,
      [claimed.id],
    )).rows[0];
    expect(finalStatus.status).toBe('APPLIED');
  });

  it('allows service/superuser platform_health() read with zero tables missing RLS', async () => {
    const res = await db.query<{ h: { tables_without_rls: string[] } }>(
      `SELECT public.platform_health() AS h`,
    );
    expect(res.rows[0].h.tables_without_rls).toEqual([]);
  });
});
