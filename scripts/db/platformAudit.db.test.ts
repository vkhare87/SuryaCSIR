// @vitest-environment node
// Master Admin control plane M1 — admin changes are logged, the log cannot be
// changed, and the health numbers are for admins only (20261202000001).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `7d100000-0000-0000-0000-0000000000${n}`;
const U = { master: u('01'), sys: u('02'), sci: u('03') } as const;

let db: PGlite;

beforeAll(async () => {
  db = await migratedDb();
  const users = Object.values(U).map(id => `('${id}', '${id.slice(-2)}@a.local')`).join(', ');
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${users};
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role) VALUES
      ('${U.master}', 'MasterAdmin'), ('${U.sys}', 'SystemAdmin'), ('${U.sci}', 'Scientist');
  `);
}, 180000);

afterAll(async () => { await db?.close(); });

const lastEntry = async (entity: string) => (await db.query<{
  actor_id: string | null; entity_key: string; action: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null;
}>(`SELECT actor_id, entity_key, action, before, after FROM platform_audit_log
     WHERE entity = $1 ORDER BY id DESC LIMIT 1`, [entity])).rows[0];

describe('platform_audit_log', () => {
  it('records who turned a feature off, with the row before and after', async () => {
    await as(db, U.master, tx => tx.exec(
      `INSERT INTO feature_controls (feature_key, enabled) VALUES ('/ask', true)`));
    await as(db, U.master, tx => tx.exec(
      `UPDATE feature_controls SET enabled = false WHERE feature_key = '/ask'`));
    const e = await lastEntry('feature_controls');
    expect(e).toMatchObject({ actor_id: U.master, entity_key: '/ask', action: 'updated' });
    expect(e.before?.enabled).toBe(true);
    expect(e.after?.enabled).toBe(false);
  });

  it('records role grants and removals, including ones made by server scripts', async () => {
    await db.exec(`INSERT INTO user_roles (user_id, role) VALUES ('${U.sci}', 'HOD')`);
    expect(await lastEntry('user_roles')).toMatchObject({ actor_id: null, entity_key: `${U.sci}:HOD`, action: 'created' });
    await db.exec(`DELETE FROM user_roles WHERE user_id = '${U.sci}' AND role = 'HOD'`);
    const e = await lastEntry('user_roles');
    expect(e).toMatchObject({ action: 'deleted', after: null });
    expect(e.before?.role).toBe('HOD');
  });

  it('records CSIR rule changes', async () => {
    await db.exec(`INSERT INTO csir_rules (rule_key, value, effective_from, source_ref) VALUES ('test.rule', '5', '2026-01-01', 'test')`);
    expect(await lastEntry('csir_rules')).toMatchObject({ entity_key: 'test.rule:2026-01-01', action: 'created' });
  });

  it('is readable by MasterAdmin and SystemAdmin only', async () => {
    const count = (id: string) => as(db, id, tx => tx.query<{ n: number }>(`SELECT count(*)::int n FROM platform_audit_log`));
    expect((await count(U.master)).rows[0].n).toBeGreaterThan(0);
    expect((await count(U.sys)).rows[0].n).toBeGreaterThan(0);
    expect((await count(U.sci)).rows[0].n).toBe(0);
  });

  it('cannot be written, changed or deleted by a client', async () => {
    await expect(as(db, U.master, tx => tx.exec(
      `INSERT INTO platform_audit_log (actor_role, entity, entity_key, action) VALUES ('x', 'x', 'x', 'created')`,
    ))).rejects.toThrow(/permission denied/);
    await expect(as(db, U.master, tx => tx.exec(`UPDATE platform_audit_log SET entity_key = 'x'`))).rejects.toThrow(/permission denied/);
    await expect(as(db, U.master, tx => tx.exec(`DELETE FROM platform_audit_log`))).rejects.toThrow(/permission denied/);
  });

  it('cannot be changed even by the table owner', async () => {
    await expect(db.exec(`UPDATE platform_audit_log SET entity_key = 'x'`)).rejects.toThrow(/append-only/);
    await expect(db.exec(`DELETE FROM platform_audit_log`)).rejects.toThrow(/append-only/);
  });
});

describe('platform_health', () => {
  it('gives admins live numbers', async () => {
    const h = (await as(db, U.sys, tx => tx.query<{ h: Record<string, unknown> }>(`SELECT platform_health() h`))).rows[0].h;
    expect(h.db_size_bytes).toEqual(expect.any(Number));
    expect(h.tables).toEqual(expect.any(Number));
    expect(h.policies).toEqual(expect.any(Number));
    expect(h.tables_without_rls).toEqual([]);
    expect(h.storage).toEqual(expect.any(Array));
    expect(h).toHaveProperty('migrations');
    expect(h).toHaveProperty('jobs');
  });

  it('refuses everyone else', async () => {
    await expect(as(db, U.sci, tx => tx.query(`SELECT platform_health()`))).rejects.toThrow(/MasterAdmin or SystemAdmin only/);
  });
});
