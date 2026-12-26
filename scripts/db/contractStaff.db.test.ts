// @vitest-environment node
// Contract staff register (20261226000007): who reads and saves which half of a record.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `7c260000-0000-0000-0000-0000000000${n}`;
const U = { hr: u('01'), hod: u('02'), sci: u('03'), dir: u('04'), sys: u('05') } as const;
let db: PGlite;
const call = <T = Record<string, unknown>>(uid: string, sql: string, args: unknown[] = []) =>
  as(db, uid, async tx => (await tx.query<T>(sql, args)).rows);
const save = (uid: string, id: string | null, person: object, priv: object = {}) =>
  call<{ id: string }>(uid, 'SELECT contract_staff_save($1, $2::jsonb, $3::jsonb) id', [id, JSON.stringify(person), JSON.stringify(priv)]).then(r => r[0].id);

beforeAll(async () => {
  db = await migratedDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${Object.values(U).map(id => `('${id}', '${id.slice(-2)}@c.local')`).join(', ')};
    DELETE FROM public.user_roles;
    INSERT INTO public.divisions ("divCode", "divName") VALUES ('D1', 'Materials'), ('D2', 'Energy') ON CONFLICT DO NOTHING;
    INSERT INTO public.user_roles (user_id, role, division_code) VALUES
      ('${U.hr}', 'HRAdmin', NULL), ('${U.hod}', 'HOD', 'D1'), ('${U.sci}', 'Scientist', 'D1'), ('${U.dir}', 'Director', NULL), ('${U.sys}', 'SystemAdmin', NULL);
    UPDATE public.user_profiles p SET active_role = r.role FROM public.user_roles r WHERE r.user_id = p.user_id;
  `);
}, 180000);
afterAll(async () => { await db?.close(); });

describe('contract staff register', () => {
  it('HR adds, edits and deletes a person with their details', async () => {
    const id = await save(U.hr, null, { Name: ' Raju ', Division: 'D1', service: 'Security', ContractEndDate: '2027-03-31' }, { mobile: '9000000001', aadhaar_last4: '1234' });
    await db.query(`UPDATE contract_staff SET "LabCode" = 'AMP' WHERE id = $1`, [id]);
    await save(U.hr, id, { Name: 'Raju', Division: 'D2', service: 'Security', unit: 'Gate' }, { mobile: '9000000002' });
    expect(await call(U.hr, `SELECT "Name", "Division", unit, "LabCode", ends_on, mobile, aadhaar_last4 FROM contract_staff c JOIN contract_staff_private p ON p.contract_staff_id = c.id`))
      .toEqual([{ Name: 'Raju', Division: 'D2', unit: 'Gate', LabCode: 'AMP', ends_on: null, mobile: '9000000002', aadhaar_last4: null }]);
    await call(U.hr, 'DELETE FROM contract_staff WHERE id = $1', [id]);
    expect((await db.query('SELECT 1 FROM contract_staff_private')).rows).toEqual([]);
    const log = await db.query<{ n: number }>(`SELECT count(*)::int n FROM platform_audit_log WHERE entity = 'contract_staff' AND entity_key = $1`, [id]);
    expect(log.rows[0].n).toBeGreaterThanOrEqual(3);
  });

  it('a head reads the people of the division but not their details; others read nothing', async () => {
    await save(U.hr, null, { Name: 'One', Division: 'D1' }, { mobile: '9' });
    const two = await save(U.hr, null, { Name: 'Two', Division: 'D2' }, { mobile: '8' });
    const names = async (uid: string) => (await call<{ Name: string }>(uid, 'SELECT "Name" FROM contract_staff ORDER BY 1')).map(r => r.Name);
    const details = async (uid: string) => (await call(uid, 'SELECT 1 FROM contract_staff_private')).length;
    expect([await names(U.hr), await details(U.hr)]).toEqual([['One', 'Two'], 2]);
    expect([await names(U.hod), await details(U.hod)]).toEqual([['One'], 0]);
    expect([await names(U.dir), await details(U.dir)]).toEqual([['One', 'Two'], 0]);
    expect([await names(U.sci), await details(U.sci)]).toEqual([[], 0]);
    expect(await details(U.sys)).toBe(0);
    await expect(save(U.hod, null, { Name: 'X', Division: 'D1' })).rejects.toThrow(/row-level security/);
    await expect(save(U.hod, two, { Name: 'X' })).rejects.toThrow(/Nothing was saved/);
  });

  it('refuses a full Aadhaar number and an empty name', async () => {
    await expect(save(U.hr, null, { Name: 'A' }, { aadhaar_last4: '123412341234' })).rejects.toThrow(/aadhaar_last4/);
    await expect(save(U.hr, null, { Name: ' ' })).rejects.toThrow(/Name is required/);
  });
});
