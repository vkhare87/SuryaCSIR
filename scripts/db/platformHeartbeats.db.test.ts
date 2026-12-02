// @vitest-environment node
// Master Admin control plane M3 — background service heartbeats (20261202000003).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `7d300000-0000-0000-0000-0000000000${n}`;
const U = { master: u('01'), sys: u('02'), sci: u('03') } as const;

let db: PGlite;

beforeAll(async () => {
  db = await migratedDb();
  const users = Object.values(U).map(id => `('${id}', '${id.slice(-2)}@h.local')`).join(', ');
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${users};
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role) VALUES
      ('${U.master}', 'MasterAdmin'), ('${U.sys}', 'SystemAdmin'), ('${U.sci}', 'Scientist');
  `);
}, 180000);

afterAll(async () => { await db?.close(); });

const asService = (sql: string) => db.transaction(async tx => {
  await tx.exec('SET LOCAL ROLE service_role');
  return tx.exec(sql);
});

describe('platform_heartbeats', () => {
  it('the worker (service role) writes and refreshes its row', async () => {
    const beat = `INSERT INTO platform_heartbeats (service, info) VALUES ('rag-worker', '{"processed":2}')
      ON CONFLICT (service) DO UPDATE SET seen_at = now(), info = EXCLUDED.info`;
    await asService(beat);
    await asService(beat);
    const rows = (await db.query(`SELECT service FROM platform_heartbeats`)).rows;
    expect(rows).toHaveLength(1);
  });

  it('admins read it; a scientist sees nothing and cannot write', async () => {
    const read = (id: string) => as(db, id, tx => tx.query(`SELECT * FROM platform_heartbeats`));
    expect((await read(U.master)).rows.length).toBeGreaterThan(0);
    expect((await read(U.sys)).rows.length).toBeGreaterThan(0);
    expect((await read(U.sci)).rows).toHaveLength(0);
    await expect(as(db, U.master, tx => tx.exec(`UPDATE platform_heartbeats SET info = '{}'`)))
      .rejects.toThrow(/permission denied/);
  });

  it('the database sets seen_at, whatever the service sends', async () => {
    await asService(`INSERT INTO platform_heartbeats (service, seen_at) VALUES ('rag-briefs', '2099-01-01')
      ON CONFLICT (service) DO UPDATE SET seen_at = EXCLUDED.seen_at`);
    const fresh = (await db.query<{ ok: boolean }>(
      `SELECT seen_at <= now() AS ok FROM platform_heartbeats WHERE service = 'rag-briefs'`)).rows[0];
    expect(fresh.ok).toBe(true);
  });

  it('only known services may report', async () => {
    await expect(asService(`INSERT INTO platform_heartbeats (service) VALUES ('anything')`)).rejects.toThrow(/check constraint/);
  });
});
