// @vitest-environment node
// Entry level (20261226000008): kept apart from the staff row, read by MasterAdmin only.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `7c280000-0000-0000-0000-0000000000${n}`;
const U = { master: u('01'), hr: u('02'), dir: u('03'), sys: u('04'), own: u('05') } as const;
let db: PGlite;
const call = <T = Record<string, unknown>>(uid: string, sql: string) =>
  as(db, uid, async tx => (await tx.query<T>(sql)).rows);
const levels = (uid: string) => call<{ staff_id: string; level: string }>(uid, 'SELECT staff_id, level FROM staff_entry_level ORDER BY 1');

beforeAll(async () => {
  db = await migratedDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${Object.values(U).map(id => `('${id}', '${id.slice(-2)}@l.local')`).join(', ')};
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role) VALUES
      ('${U.master}', 'MasterAdmin'), ('${U.hr}', 'HRAdmin'), ('${U.dir}', 'Director'), ('${U.sys}', 'SystemAdmin'), ('${U.own}', 'Scientist');
    UPDATE public.user_profiles p SET active_role = r.role FROM public.user_roles r WHERE r.user_id = p.user_id;
    INSERT INTO public.staff ("ID", "Name", "Designation", "Level", user_id) VALUES ('E1', 'Asha', 'Scientist-F', '10', '${U.own}');
  `);
}, 180000);
afterAll(async () => { await db?.close(); });

describe('staff entry level', () => {
  it('only MasterAdmin reads it; the staff row no longer holds it', async () => {
    expect(await levels(U.master)).toEqual([{ staff_id: 'E1', level: '10' }]);
    for (const uid of [U.hr, U.dir, U.sys, U.own]) {
      expect(await levels(uid)).toEqual([]);
      expect(await call(uid, `SELECT "Name", "Level" FROM staff WHERE "ID" = 'E1'`)).toEqual([{ Name: 'Asha', Level: null }]);
    }
  });

  it('an HR upload stores it, and an empty value from the HR form does not wipe it', async () => {
    const upload = (level: string) => call(U.hr, `
      INSERT INTO staff ("ID", "Name", "Level") VALUES ('E1', 'Asha', ${level}), ('E2', 'Ravi', '6')
      ON CONFLICT ("ID") DO UPDATE SET "Name" = excluded."Name", "Level" = excluded."Level" RETURNING "Level"`);
    expect(await upload(`'11'`)).toEqual([{ Level: null }, { Level: null }]);
    await upload('NULL');
    await call(U.hr, `UPDATE staff SET "Level" = '', "Ext" = '12' WHERE "ID" = 'E1'`);
    expect(await levels(U.master)).toEqual([{ staff_id: 'E1', level: '11' }, { staff_id: 'E2', level: '6' }]);
  });

  it('nobody else changes the table, and it goes with the person', async () => {
    await expect(call(U.hr, `INSERT INTO staff_entry_level VALUES ('E1', '1')`)).rejects.toThrow(/row-level security/);
    await expect(call(U.own, `UPDATE staff SET "Level" = '15' WHERE "ID" = 'E1' RETURNING 1`)).resolves.toEqual([]);
    await call(U.master, `DELETE FROM staff_entry_level WHERE staff_id = 'E1'`);
    await call(U.hr, `DELETE FROM staff WHERE "ID" = 'E2'`);
    expect(await levels(U.master)).toEqual([]);
  });
});
