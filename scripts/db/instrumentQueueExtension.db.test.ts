// @vitest-environment node
// Phase 5 Parts C and D: instrument queue + calibration + fault alerts (TS1-TS3), extension ladder (PJ4).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `e5000000-0000-0000-0000-0000000000${n}`;
const U = { tech: u('01'), tech2: u('02'), user: u('03'), pi: u('04'), ps: u('05'), hod: u('06') } as const;
const PERSON = 'e5000000-0000-0000-0000-00000000aaaa';

const q = <T = Record<string, unknown>>(db: PGlite, uid: string, sql: string) =>
  as(db, uid, (tx) => tx.query<T>(sql));
const count = async (sql: string) => (await db.query(sql)).rows.length;

let db: PGlite;

beforeAll(async () => {
  db = await migratedDb();
  const ids = Object.values(U);
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${ids.map((id, i) => `('${id}', 'e5-${i}@x')`).join(', ')};
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role, division_code) VALUES
      ('${U.tech}', 'Technician', 'D1'), ('${U.tech2}', 'Technician', 'D1'), ('${U.user}', 'Scientist', 'D1'),
      ('${U.pi}', 'Scientist', 'D1'), ('${U.ps}', 'ProjectStaff', 'D1'), ('${U.hod}', 'HOD', 'D1');
    INSERT INTO public.divisions ("divCode", "divName", "divHoDID") VALUES ('D1', 'Div 1', 'E5-HOD')
      ON CONFLICT ("divCode") DO UPDATE SET "divHoDID" = EXCLUDED."divHoDID";
    INSERT INTO public.staff ("ID", "Name", "Division", user_id) VALUES
      ('E5-T', 'Tech', 'D1', '${U.tech}'), ('E5-T2', 'Tech2', 'D1', '${U.tech2}'), ('E5-U', 'User', 'D1', '${U.user}'),
      ('E5-PI', 'Pi', 'D1', '${U.pi}'), ('E5-HOD', 'Hod', 'D1', '${U.hod}');
    INSERT INTO public.equipment ("UInsID") VALUES ('EQ-E5');
    INSERT INTO public.equipment_in_charge (equipment_id, staff_id, from_on) VALUES ('EQ-E5', 'E5-T', public.ist_today() - 1);
    INSERT INTO public.projects ("ProjectID", pi_staff_id, "DivisionCode") VALUES ('E5-P1', 'E5-PI', 'D1');
    INSERT INTO public.project_staff_persons (id, name, user_id) VALUES ('${PERSON}', 'Ps', '${U.ps}');
  `);
}, 180000);

afterAll(async () => { await db?.close(); });

describe('instrument queue (TS1-TS3)', () => {
  it('only the in-charge decides and completes; completing twice logs once', async () => {
    const b = (await q<{ id: string }>(db, U.user, `
      SELECT public.instrument_book('EQ-E5', now() + interval '1 day', now() + interval '1 day 2 hours', 'XRD', 'E5-P1') AS id`)).rows[0].id;
    await expect(q(db, U.tech2, `SELECT public.instrument_booking_decide('${b}', 'APPROVED')`)).rejects.toThrow(/in-charge/);
    await expect(q(db, U.tech, `SELECT public.instrument_booking_decide('${b}', 'COMPLETED')`)).rejects.toThrow(/APPROVED or REJECTED/);
    await q(db, U.tech, `SELECT public.instrument_booking_decide('${b}', 'APPROVED')`);
    expect(await count(`SELECT 1 FROM public.notifications WHERE user_id = '${U.user}' AND dedupe_key = 'booking:${b}'`)).toBe(1);

    await q(db, U.tech2, `SELECT public.equipment_fault_report('EQ-E5', 'Spam text', 'DOWN')`);
    expect(await count(`SELECT 1 FROM public.notifications WHERE user_id = '${U.user}' AND kind = 'instrument-down'`)).toBe(0);
    await q(db, U.tech, `SELECT public.equipment_fault_report('EQ-E5', 'Tube failed', 'DOWN')`);
    expect(await count(`SELECT 1 FROM public.notifications WHERE user_id = '${U.user}' AND kind = 'instrument-down'`)).toBe(1);

    await expect(q(db, U.tech2, `SELECT public.instrument_booking_complete('${b}')`)).rejects.toThrow(/in-charge/);
    await q(db, U.tech, `SELECT public.instrument_booking_complete('${b}')`);
    await expect(q(db, U.tech, `SELECT public.instrument_booking_complete('${b}')`)).rejects.toThrow(/Approved booking not found/);
    const log = await db.query<{ hours: string; user_staff_id: string; project_id: string }>(
      `SELECT hours::text, user_staff_id, project_id FROM public.equipment_usage_log WHERE equipment_id = 'EQ-E5'`);
    expect(log.rows).toEqual([{ hours: '2.00', user_staff_id: 'E5-U', project_id: 'E5-P1' }]);
  });

  it('calibration: in-charge only, future due date', async () => {
    await expect(q(db, U.tech2, `SELECT public.calibration_record('EQ-E5', public.ist_today() + 180)`)).rejects.toThrow(/in-charge/);
    await expect(q(db, U.tech, `SELECT public.calibration_record('EQ-E5', public.ist_today())`)).rejects.toThrow(/after today/);
    await q(db, U.tech, `SELECT public.calibration_record('EQ-E5', public.ist_today() + 180)`);
    expect(await count(`SELECT 1 FROM public.equipment_calibration WHERE equipment_id = 'EQ-E5'`)).toBe(1);
  });
});

describe('extension ladder (PJ4)', () => {
  it('asks the PI, then the HoD at 30 days, once per band; a stranger cannot answer', async () => {
    const e = (await db.query<{ id: string }>(`
      INSERT INTO public.project_engagements (person_id, project_id, position_code, from_on, to_on)
      VALUES ('${PERSON}', 'E5-P1', 'JRF', '2025-01-01', public.ist_today() + 50) RETURNING id`)).rows[0].id;
    await db.query(`SELECT public.extension_sweep()`);
    await db.query(`SELECT public.extension_sweep()`);
    expect(await count(`SELECT 1 FROM public.notifications WHERE user_id = '${U.pi}' AND kind = 'extension-due'`)).toBe(1);
    expect(await count(`SELECT 1 FROM public.notifications WHERE user_id = '${U.hod}' AND kind = 'extension-due'`)).toBe(0);

    await db.query(`UPDATE public.project_engagements SET to_on = public.ist_today() + 20 WHERE id = '${e}'`);
    await db.query(`SELECT public.extension_sweep()`);
    expect(await count(`SELECT 1 FROM public.notifications WHERE user_id = '${U.hod}' AND kind = 'extension-due'`)).toBe(1);

    await expect(q(db, U.tech, `SELECT public.extension_sweep()`)).rejects.toThrow(/Not authorized/);
    await expect(q(db, U.user, `SELECT public.extension_answer('${e}', 'EXTEND')`)).rejects.toThrow(/project PI/);
    await expect(q(db, U.ps, `SELECT public.extension_answer('${e}', 'EXTEND')`)).rejects.toThrow(/project PI/);
    await db.exec(`INSERT INTO public.projects ("ProjectID", pi_staff_id, "DivisionCode") VALUES ('E5-P2', 'E5-T2', 'D9');
      INSERT INTO public.project_engagements (person_id, project_id, position_code, from_on, to_on)
      VALUES ('${PERSON}', 'E5-P2', 'JRF', '2025-01-01', '2025-12-31')`);
    await expect(q(db, U.tech2, `SELECT public.extension_answer('${e}', 'EXTEND')`)).rejects.toThrow(/project PI/);
    await q(db, U.pi, `SELECT public.extension_answer('${e}', 'EXTEND', 'Another year')`);
    expect((await q(db, U.ps, `SELECT answer FROM public.extension_answers WHERE engagement_id = '${e}'`)).rows).toEqual([{ answer: 'EXTEND' }]);
    expect((await q(db, U.user, `SELECT 1 FROM public.extension_answers`)).rows.length).toBe(0);

    const before = await count(`SELECT 1 FROM public.notifications WHERE kind = 'extension-due'`);
    await db.query(`SELECT public.extension_sweep()`);
    expect(await count(`SELECT 1 FROM public.notifications WHERE kind = 'extension-due'`)).toBe(before);
  });
});
