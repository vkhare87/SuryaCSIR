// @vitest-environment node
// Phase 4 Part A: wider My day (CD1), wider My requests with Remind / Withdraw (CD2), notice fan-out (CD4).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `a4000000-0000-0000-0000-0000000000${n}`;
const U = { me: u('01'), other: u('02'), guest: u('03'), desk: u('04'), hod: u('05'), dir: u('06') } as const;

const q = <T = Record<string, unknown>>(db: PGlite, uid: string, sql: string) =>
  as(db, uid, (tx) => tx.query<T>(sql));

let db: PGlite;

beforeAll(async () => {
  db = await migratedDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${U.me}', 'me@a4'), ('${U.other}', 'o@a4'), ('${U.guest}', 'g@a4'),
      ('${U.desk}', 'd@a4'), ('${U.hod}', 'h@a4'), ('${U.dir}', 'dir@a4');
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role, division_code) VALUES
      ('${U.me}', 'Scientist', 'D1'), ('${U.other}', 'Scientist', 'D2'), ('${U.guest}', 'DefaultUser', NULL),
      ('${U.desk}', 'Technician', 'D1'), ('${U.hod}', 'HOD', 'D1'), ('${U.dir}', 'Director', NULL);
    INSERT INTO public.divisions ("divCode", "divName", "divHoDID") VALUES ('D1', 'Div 1', 'A4-HOD'), ('D2', 'Div 2', NULL)
      ON CONFLICT ("divCode") DO UPDATE SET "divHoDID" = EXCLUDED."divHoDID";
    INSERT INTO public.staff ("ID", "Name", "Division", user_id) VALUES
      ('A4-ME', 'Me', 'D1', '${U.me}'), ('A4-OT', 'Other', 'D2', '${U.other}'),
      ('A4-DK', 'Desk', 'D1', '${U.desk}'), ('A4-HOD', 'Hod', 'D1', '${U.hod}');
    INSERT INTO public.module_desks (desk, user_id) VALUES ('rooms', '${U.desk}');
  `);
}, 180000);

afterAll(async () => { await db?.close(); });

describe('My day (CD1)', () => {
  it('adds meetings, bookings, leave and priorities, only the caller\'s own', async () => {
    const room = (await db.query<{ id: string }>(`INSERT INTO public.rooms (name) VALUES ('Hall A') RETURNING id`)).rows[0].id;
    await db.exec(`
      INSERT INTO public.general_meetings (title, meeting_date, starts_at, created_by)
        VALUES ('Town hall', public.ist_today() + 1, now() + interval '1 day', '${U.dir}');
      INSERT INTO public.instrument_bookings (equipment_id, requested_by, starts_at, ends_at, purpose, status)
        VALUES ('EQ-1', '${U.me}', now() + interval '2 days', now() + interval '2 days 2 hours', 'SEM', 'APPROVED');
      INSERT INTO public.room_bookings (room_id, booked_by, starts_at, ends_at, purpose, status)
        VALUES ('${room}', '${U.me}', now() + interval '3 days', now() + interval '3 days 1 hour', 'Review', 'CONFIRMED');
      INSERT INTO public.project_leave_requests (user_id, leave_type, from_on, to_on, status)
        VALUES ('${U.me}', 'CL', public.ist_today() + 4, public.ist_today() + 4, 'APPROVED');
      INSERT INTO public.work_priorities (assignee_user_id, asked_by, title, reason, wanted_by)
        VALUES ('${U.me}', '${U.hod}', 'Send the data', 'Needed for the review', public.ist_today() + 5);
    `);
    const mine = await q<{ kind: string; starts_at: string | null }>(db, U.me, `SELECT kind, starts_at FROM public.my_day()`);
    const kinds = mine.rows.map((r) => r.kind);
    for (const k of ['GENERAL_MEETING', 'INSTRUMENT', 'ROOM', 'LEAVE', 'PRIORITY_DUE']) expect(kinds).toContain(k);
    expect(mine.rows.find((r) => r.kind === 'ROOM')?.starts_at).toBeTruthy();
    const theirs = await q<{ kind: string }>(db, U.other, `SELECT kind FROM public.my_day()`);
    expect(theirs.rows.map((r) => r.kind).filter((k) => ['INSTRUMENT', 'ROOM', 'LEAVE', 'PRIORITY_DUE'].includes(k))).toEqual([]);
  });
});

describe('My requests (CD2)', () => {
  it('lists the new kinds; withdraw and remind are guarded', async () => {
    const room = (await db.query<{ id: string }>(`INSERT INTO public.rooms (name) VALUES ('Hall B') RETURNING id`)).rows[0].id;
    const rb = (await db.query<{ id: string }>(`
      INSERT INTO public.room_bookings (room_id, booked_by, starts_at, ends_at, purpose)
      VALUES ('${room}', '${U.me}', now() + interval '6 days', now() + interval '6 days 1 hour', 'Talk') RETURNING id`)).rows[0].id;
    const cq = (await db.query<{ id: string }>(`
      INSERT INTO public.campus_requests (kind, requested_by, needed_on, details, status)
      VALUES ('VEHICLE', '${U.me}', public.ist_today() + 2, 'Airport', 'APPROVED') RETURNING id`)).rows[0].id;

    const list = await q<{ kind: string; can_withdraw: boolean }>(db, U.me, `SELECT kind, can_withdraw FROM public.my_requests()`);
    expect(list.rows.find((r) => r.kind === 'room')?.can_withdraw).toBe(true);
    expect((await q(db, U.other, `SELECT 1 FROM public.my_requests() WHERE kind = 'room'`)).rows.length).toBe(0);

    await expect(q(db, U.other, `SELECT public.request_withdraw('room_booking', '${rb}')`)).rejects.toThrow(/Not your request/);
    await expect(q(db, U.me, `SELECT public.request_withdraw('campus_request', '${cq}')`)).rejects.toThrow(/no longer be withdrawn/);

    const first = await q<{ r: boolean }>(db, U.me, `SELECT public.request_remind('room_booking', '${rb}') AS r`);
    const second = await q<{ r: boolean }>(db, U.me, `SELECT public.request_remind('room_booking', '${rb}') AS r`);
    expect([first.rows[0].r, second.rows[0].r]).toEqual([true, false]);
    const sent = await db.query(`SELECT 1 FROM public.notifications WHERE user_id = '${U.desk}' AND dedupe_key LIKE 'remind:room_booking:${rb}:%'`);
    expect(sent.rows.length).toBe(1);

    await q(db, U.me, `SELECT public.request_withdraw('room_booking', '${rb}')`);
    const st = await db.query<{ status: string }>(`SELECT status FROM public.room_bookings WHERE id = '${rb}'`);
    expect(st.rows[0].status).toBe('CANCELLED');
  });
});

describe('Notices (CD4)', () => {
  it('notifies only the audience and gives the issuer read counts', async () => {
    const d1 = (await q<{ id: string }>(db, U.dir, `
      SELECT public.notice_issue('N-A4-1', 'CIRCULAR', 'D1 only', 'x', '{"scope":"DIVISIONS","divisions":["D1"]}'::jsonb, true) AS id`)).rows[0].id;
    const got = async (uid: string, id: string) =>
      (await db.query(`SELECT 1 FROM public.notifications WHERE user_id = '${uid}' AND dedupe_key = 'notice:${id}'`)).rows.length;
    expect(await got(U.me, d1)).toBe(1);
    expect(await got(U.other, d1)).toBe(0);
    expect(await got(U.dir, d1)).toBe(0);

    const all = (await q<{ id: string }>(db, U.dir, `SELECT public.notice_issue('N-A4-2', 'NOTICE', 'All staff', 'x') AS id`)).rows[0].id;
    const pub = (await q<{ id: string }>(db, U.dir, `
      SELECT public.notice_issue('N-A4-3', 'NOTICE', 'Public', 'x', '{"scope":"PUBLIC"}'::jsonb) AS id`)).rows[0].id;
    expect(await got(U.guest, all)).toBe(0);
    expect(await got(U.guest, pub)).toBe(1);

    await expect(q(db, U.me, `SELECT * FROM public.notice_read_counts('${d1}')`)).rejects.toThrow(/Only the issuer/);
    await q(db, U.me, `SELECT public.notice_mark_read('${d1}', true)`);
    const c = await q<{ audience: number; read: number; acked: number }>(db, U.dir, `SELECT * FROM public.notice_read_counts('${d1}')`);
    expect(c.rows[0]).toEqual({ audience: 3, read: 1, acked: 1 });
  });
});
