// @vitest-environment node
// Phase 4 Part C: six-desk no-dues (CD12), campus request decisions (CD15), visitors (CD17).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `c4000000-0000-0000-0000-0000000000${n}`;
const U = {
  app: u('01'), hod: u('02'), lib: u('03'), sto: u('04'), acc: u('05'), it: u('06'), hos: u('07'),
  gate: u('08'), campus: u('09'), other: u('10'),
} as const;

const q = <T = Record<string, unknown>>(db: PGlite, uid: string, sql: string) =>
  as(db, uid, (tx) => tx.query<T>(sql));

let db: PGlite;

beforeAll(async () => {
  db = await migratedDb();
  const ids = Object.values(U);
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${ids.map((id, i) => `('${id}', 'c4-${i}@x')`).join(', ')};
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role, division_code) VALUES
      ${ids.map((id) => `('${id}', '${id === U.hod ? 'HOD' : 'Scientist'}', 'D1')`).join(', ')};
    INSERT INTO public.divisions ("divCode", "divName", "divHoDID") VALUES ('D1', 'Div 1', 'C4-HOD')
      ON CONFLICT ("divCode") DO UPDATE SET "divHoDID" = EXCLUDED."divHoDID";
    INSERT INTO public.staff ("ID", "Name", "Division", user_id) VALUES
      ('C4-APP', 'Applicant', 'D1', '${U.app}'), ('C4-HOD', 'Hod', 'D1', '${U.hod}');
    INSERT INTO public.module_desks (desk, user_id) VALUES
      ('library', '${U.lib}'), ('stores', '${U.sto}'), ('accounts', '${U.acc}'), ('it', '${U.it}'),
      ('hostel', '${U.hos}'), ('gate', '${U.gate}'), ('campus', '${U.campus}');
  `);
}, 180000);

afterAll(async () => { await db?.close(); });

describe('no-dues (CD12)', () => {
  it('needs each desk officer, then clears with a certificate code', async () => {
    const id = (await q<{ id: string }>(db, U.app, `SELECT public.no_dues_request() AS id`)).rows[0].id;
    await expect(q(db, U.app, `SELECT public.no_dues_request()`)).rejects.toThrow(/already have/);
    await expect(q(db, U.sto, `SELECT public.no_dues_signoff('${id}', 'LIBRARY')`)).rejects.toThrow(/library desk officer/);
    await expect(q(db, U.other, `SELECT public.no_dues_signoff('${id}', 'DIVISION')`)).rejects.toThrow(/division head/);

    const signers: [string, string][] = [[U.lib, 'LIBRARY'], [U.sto, 'STORES'], [U.acc, 'ACCOUNTS'], [U.it, 'IT'], [U.hos, 'HOSTEL']];
    for (const [who, desk] of signers) await q(db, who, `SELECT public.no_dues_signoff('${id}', '${desk}')`);
    await expect(q(db, U.lib, `SELECT public.no_dues_signoff('${id}', 'LIBRARY')`)).rejects.toThrow(/already signed/);
    let row = (await db.query<{ status: string }>(`SELECT status FROM public.no_dues_clearances WHERE id = '${id}'`)).rows[0];
    expect(row.status).toBe('IN_PROGRESS');

    await q(db, U.hod, `SELECT public.no_dues_signoff('${id}', 'DIVISION')`);
    const done = (await db.query<{ status: string; certificate_code: string }>(
      `SELECT status, certificate_code FROM public.no_dues_clearances WHERE id = '${id}'`)).rows[0];
    expect(done.status).toBe('CLEARED');
    const v = await q<{ subject_type: string }>(db, U.other, `SELECT subject_type FROM public.signature_verify('${done.certificate_code}')`);
    expect(v.rows[0].subject_type).toBe('no_dues');
    row = (await db.query<{ status: string }>(`SELECT count(*)::text AS status FROM public.signatures WHERE subject_id = '${id}'`)).rows[0];
    expect(row.status).toBe('6');
  });
});

describe('campus requests (CD15)', () => {
  it('refuses past dates and non-officers; notifies on a decision', async () => {
    await expect(q(db, U.app, `SELECT public.campus_request_create('VEHICLE', public.ist_today() - 1, 'x')`)).rejects.toThrow(/past/);
    const id = (await q<{ id: string }>(db, U.app, `SELECT public.campus_request_create('VEHICLE', public.ist_today() + 1, 'Airport') AS id`)).rows[0].id;
    await expect(q(db, U.other, `SELECT public.campus_request_decide('${id}', 'APPROVED')`)).rejects.toThrow(/campus desk/);
    const own = (await q<{ id: string }>(db, U.campus, `SELECT public.campus_request_create('GUEST_ROOM', public.ist_today() + 2, 'Mine') AS id`)).rows[0].id;
    await expect(q(db, U.campus, `SELECT public.campus_request_decide('${own}', 'APPROVED')`)).rejects.toThrow(/your own request/);
    await q(db, U.campus, `SELECT public.campus_request_decide('${id}', 'APPROVED', 'Car 2 at 9:00')`);
    const n = await db.query(`SELECT 1 FROM public.notifications WHERE user_id = '${U.app}' AND dedupe_key = 'campus-decided:${id}'`);
    expect(n.rows.length).toBe(1);
  });
});

describe('visitors (CD17)', () => {
  it('only the gate checks in and out, in order; others cannot see the visit', async () => {
    const id = (await q<{ id: string }>(db, U.app, `SELECT public.visitor_register('Dr. Guest', 'IIT', 'Talk', public.ist_today()) AS id`)).rows[0].id;
    await expect(q(db, U.other, `SELECT public.visitor_move('${id}', 'IN')`)).rejects.toThrow(/gate desk/);
    await expect(q(db, U.gate, `SELECT public.visitor_move('${id}', 'OUT')`)).rejects.toThrow(/Cannot move/);
    expect((await q(db, U.other, `SELECT 1 FROM public.visitors WHERE id = '${id}'`)).rows.length).toBe(0);
    expect((await q(db, U.gate, `SELECT 1 FROM public.visitors WHERE id = '${id}'`)).rows.length).toBe(1);
    await q(db, U.gate, `SELECT public.visitor_move('${id}', 'IN')`);
    await expect(q(db, U.app, `SELECT public.visitor_move('${id}', 'CANCELLED')`)).rejects.toThrow(/already arrived/);
    await q(db, U.gate, `SELECT public.visitor_move('${id}', 'OUT')`);
    const n = await db.query(`SELECT 1 FROM public.notifications WHERE user_id = '${U.app}' AND dedupe_key = 'visitor:${id}'`);
    expect(n.rows.length).toBe(1);
  });
});
