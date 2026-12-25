// @vitest-environment node
// Master Admin control plane M2 — AI model settings and encrypted API keys
// (20261202000002). The database only ever holds ciphertext; these tests check
// who can write it, who can read it back, and that the log keeps last4 only.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `7d200000-0000-0000-0000-0000000000${n}`;
const U = { master: u('01'), sys: u('02'), sci: u('03'), guest: u('04') } as const;

let db: PGlite;

beforeAll(async () => {
  db = await migratedDb();
  const users = Object.values(U).map(id => `('${id}', '${id.slice(-2)}@a.local')`).join(', ');
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${users};
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role) VALUES
      ('${U.master}', 'MasterAdmin'), ('${U.sys}', 'SystemAdmin'), ('${U.sci}', 'Scientist'), ('${U.guest}', 'Guest');
  `);
}, 180000);

afterAll(async () => { await db?.close(); });

const ASK = `'{"provider":"deepseek","model":"deepseek-v4-flash","base_url":""}'`;

describe('platform_settings', () => {
  it('MasterAdmin sets the model for a use, and the change is logged', async () => {
    await as(db, U.master, tx => tx.exec(`INSERT INTO platform_settings (key, value) VALUES ('llm.ask', ${ASK})`));
    const log = (await db.query<{ entity_key: string; actor_id: string }>(
      `SELECT entity_key, actor_id FROM platform_audit_log WHERE entity = 'platform_settings' ORDER BY id DESC LIMIT 1`)).rows[0];
    expect(log).toEqual({ entity_key: 'llm.ask', actor_id: U.master });
  });

  it('SystemAdmin reads but cannot change; a scientist sees nothing', async () => {
    const read = (id: string) => as(db, id, tx => tx.query(`SELECT * FROM platform_settings WHERE key = 'llm.ask'`));
    expect((await read(U.sys)).rows).toHaveLength(1);
    expect((await read(U.sci)).rows).toHaveLength(0);
    await expect(as(db, U.sys, tx => tx.exec(`INSERT INTO platform_settings (key, value) VALUES ('llm.ingest', ${ASK})`)))
      .rejects.toThrow(/row-level security/);
  });
});

describe('platform_secrets', () => {
  it('no client can read the table, not even MasterAdmin', async () => {
    await expect(as(db, U.master, tx => tx.query(`SELECT * FROM platform_secrets`))).rejects.toThrow(/permission denied/);
  });

  it('MasterAdmin stores a key; status shows only last4; the log has no ciphertext', async () => {
    await as(db, U.master, tx => tx.query(`SELECT platform_set_secret('llm.deepseek', 'gAAAA-cipher', 'a92f')`));
    const status = (await as(db, U.sys, tx => tx.query(`SELECT * FROM platform_secret_status()`))).rows;
    expect(status).toEqual([expect.objectContaining({ name: 'llm.deepseek', last4: 'a92f' })]);
    expect(Object.keys(status[0] as object)).not.toContain('ciphertext');
    const log = (await db.query<{ after: unknown }>(
      `SELECT after FROM platform_audit_log WHERE entity = 'platform_secrets' ORDER BY id DESC LIMIT 1`)).rows[0];
    expect(log.after).toEqual({ last4: 'a92f' });
  });

  it('only MasterAdmin may set, clear or list keys', async () => {
    await expect(as(db, U.sys, tx => tx.query(`SELECT platform_set_secret('llm.x', 'c', '1234')`))).rejects.toThrow(/MasterAdmin only/);
    await expect(as(db, U.sys, tx => tx.query(`SELECT platform_clear_secret('llm.deepseek')`))).rejects.toThrow(/MasterAdmin only/);
    await expect(as(db, U.sci, tx => tx.query(`SELECT * FROM platform_secret_status()`))).rejects.toThrow(/MasterAdmin or SystemAdmin only/);
  });
});

describe('platform_llm_config', () => {
  it('gives an Ask SURYA user the model and the ciphertext, never a plain key', async () => {
    const cfg = (await as(db, U.sci, tx => tx.query<{ c: Record<string, string> }>(`SELECT platform_llm_config('ask') c`))).rows[0].c;
    expect(cfg).toEqual({ provider: 'deepseek', model: 'deepseek-v4-flash', base_url: '', api_key_ciphertext: 'gAAAA-cipher' });
  });

  it('returns NULL when nothing is set, so the service falls back to its env file', async () => {
    const cfg = (await as(db, U.sci, tx => tx.query<{ c: unknown }>(`SELECT platform_llm_config('ingest') c`))).rows[0].c;
    expect(cfg).toBeNull();
  });

  it('refuses a user who may not use Ask SURYA', async () => {
    await expect(as(db, U.guest, tx => tx.query(`SELECT platform_llm_config('ask')`))).rejects.toThrow(/not allowed/);
  });

  it('a cleared key is gone and logged', async () => {
    await as(db, U.master, tx => tx.query(`SELECT platform_clear_secret('llm.deepseek')`));
    const cfg = (await as(db, U.sci, tx => tx.query<{ c: Record<string, string | null> }>(`SELECT platform_llm_config('ask') c`))).rows[0].c;
    expect(cfg.api_key_ciphertext).toBeNull();
    const log = (await db.query<{ action: string }>(
      `SELECT action FROM platform_audit_log WHERE entity = 'platform_secrets' ORDER BY id DESC LIMIT 1`)).rows[0];
    expect(log.action).toBe('deleted');
  });
});

describe('caller_is_master_admin', () => {
  it('is the Ask SURYA admin-endpoint gate', async () => {
    const gate = (id: string) => as(db, id, tx => tx.query<{ g: boolean }>(`SELECT caller_is_master_admin() g`));
    expect((await gate(U.master)).rows[0].g).toBe(true);
    expect((await gate(U.sys)).rows[0].g).toBe(false);
  });
});
