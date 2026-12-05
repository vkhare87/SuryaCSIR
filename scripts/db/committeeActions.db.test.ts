// @vitest-environment node
// Phase 3 Part E: action progress, verification, and the daily committees sweep.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `e3000000-0000-0000-0000-0000000000${n}`;
const U = { chair: u('01'), sec: u('02'), doer: u('03'), out: u('04') } as const;

const q = <T = Record<string, unknown>>(db: PGlite, uid: string, sql: string) =>
  as(db, uid, (tx) => tx.query<T>(sql));

let db: PGlite;
let meetingId: string;

const action = async (deadlineOffset: number) => (await db.query<{ id: string }>(`
  INSERT INTO public.action_items (meeting_id, task, assigned_to, assigned_staff_id, deadline, status)
  VALUES ('${meetingId}', 'Do the thing', 'Doer', 'E3-DO', public.ist_today() + ${deadlineOffset}, 'Pending') RETURNING id`)).rows[0].id;
const statusOf = async (id: string) =>
  (await db.query<{ status: string }>(`SELECT status FROM public.action_items WHERE id = '${id}'`)).rows[0].status;

beforeAll(async () => {
  db = await migratedDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${U.chair}', 'c@e3'), ('${U.sec}', 's@e3'), ('${U.doer}', 'd@e3'), ('${U.out}', 'o@e3');
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role, division_code) VALUES
      ('${U.chair}', 'Scientist', 'D1'), ('${U.sec}', 'Scientist', 'D1'), ('${U.doer}', 'Scientist', 'D1'), ('${U.out}', 'Scientist', 'D1');
    INSERT INTO public.staff ("ID", "Name", "Division", user_id) VALUES
      ('E3-CH', 'Chair', 'D1', '${U.chair}'), ('E3-SE', 'Sec', 'D1', '${U.sec}'),
      ('E3-DO', 'Doer', 'D1', '${U.doer}'), ('E3-OU', 'Out', 'D1', '${U.out}');
  `);
  const c = (await db.query<{ id: string }>(`
    INSERT INTO public.committees (name, committee_type, chairperson_id, secretary_id, status)
    VALUES ('E3 Committee', 'Review', 'E3-CH', 'E3-SE', 'Active') RETURNING id`)).rows[0].id;
  const t = (await db.query<{ id: string }>(`
    INSERT INTO public.committee_terms (committee_id, term_no, from_on, status) VALUES ('${c}', 1, CURRENT_DATE - 60, 'ACTIVE') RETURNING id`)).rows[0].id;
  await db.exec(`
    INSERT INTO public.committee_memberships (committee_id, term_id, staff_id, seat) VALUES
      ('${c}', '${t}', 'E3-CH', 'CHAIRPERSON'), ('${c}', '${t}', 'E3-SE', 'MEMBER_SECRETARY');`);
  meetingId = (await db.query<{ id: string }>(`
    INSERT INTO public.meetings (committee_id, term_id, meeting_date, title, status, stage)
    VALUES ('${c}', '${t}', public.ist_today() - 30, 'E3 Meeting', 'Scheduled', 'HELD') RETURNING id`)).rows[0].id;
}, 180000);

afterAll(async () => { await db?.close(); });

describe('committee actions', () => {
  it('lets the assignee log progress and finish; only runners verify', async () => {
    const id = await action(10);
    await expect(q(db, U.out, `SELECT public.action_item_update_add('${id}', 'meddling')`)).rejects.toThrow(/Only the person assigned/);
    await expect(q(db, U.doer, `SELECT public.action_item_update_add('${id}', 'x', gen_random_uuid())`)).rejects.toThrow(/you uploaded/);
    await q(db, U.doer, `SELECT public.action_item_update_add('${id}', 'started')`);
    expect(await statusOf(id)).toBe('InProgress');
    await expect(q(db, U.sec, `SELECT public.action_item_verify('${id}')`)).rejects.toThrow(/Only completed/);
    await q(db, U.doer, `SELECT public.action_item_update_add('${id}', 'done', NULL, true)`);
    await expect(q(db, U.doer, `SELECT public.action_item_verify('${id}')`)).rejects.toThrow(/Not authorized/);
    await db.exec(`UPDATE public.action_items SET assigned_staff_id = 'E3-SE' WHERE id = '${id}'`);
    await expect(q(db, U.sec, `SELECT public.action_item_verify('${id}')`)).rejects.toThrow(/person assigned/);
    await db.exec(`UPDATE public.action_items SET assigned_staff_id = 'E3-DO' WHERE id = '${id}'`);
    await q(db, U.sec, `SELECT public.action_item_verify('${id}')`);
    expect(await statusOf(id)).toBe('Verified');
    const log = await q(db, U.chair, `SELECT note FROM public.action_item_updates WHERE action_id = '${id}'`);
    expect(log.rows.length).toBe(2);
  });

  it('sweeps once a day: overdue action to the assignee, late minutes to the secretary', async () => {
    const id = await action(-7);
    await expect(q(db, U.out, `SELECT public.committees_sweep()`)).rejects.toThrow(/Not authorized/);
    await db.query(`SELECT public.committees_sweep()`);
    await db.query(`SELECT public.committees_sweep()`);
    const overdue = await db.query(`SELECT 1 FROM public.notifications WHERE user_id = '${U.doer}' AND dedupe_key LIKE 'action-overdue:${id}:%'`);
    expect(overdue.rows.length).toBe(1);
    const late = await db.query(`SELECT 1 FROM public.notifications WHERE user_id = '${U.sec}' AND dedupe_key LIKE 'minutes-late:${meetingId}:%'`);
    expect(late.rows.length).toBe(1);
  });
});
