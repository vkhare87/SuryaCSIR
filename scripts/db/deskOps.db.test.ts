// @vitest-environment node
// Phase 4 Part B: dak chain (CD8), versioned forms (CD9), general meetings (CD10), safety close-out (CD16).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `b4000000-0000-0000-0000-0000000000${n}`;
const U = { dir: u('01'), hod: u('02'), sci: u('03'), safe: u('04'), d2: u('05') } as const;

const q = <T = Record<string, unknown>>(db: PGlite, uid: string, sql: string) =>
  as(db, uid, (tx) => tx.query<T>(sql));
const one = async <T,>(db: PGlite, uid: string, sql: string) => (await q<{ v: T }>(db, uid, sql)).rows[0].v;

let db: PGlite;

const doc = async (owner: string) => (await db.query<{ id: string }>(`
  INSERT INTO public.documents (entity_type, entity_id, doc_type, title, storage_bucket, storage_path, file_name, owner_id)
  VALUES ('desk', 'x', 'form', 'f.pdf', 'documents', '${owner}/desk/x/' || gen_random_uuid(), 'f.pdf', '${owner}') RETURNING id`)).rows[0].id;

beforeAll(async () => {
  db = await migratedDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${U.dir}', 'dir@b4'), ('${U.hod}', 'h@b4'), ('${U.sci}', 's@b4'),
      ('${U.safe}', 'sf@b4'), ('${U.d2}', 'd2@b4');
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role, division_code) VALUES
      ('${U.dir}', 'Director', NULL), ('${U.hod}', 'HOD', 'D1'), ('${U.sci}', 'Scientist', 'D1'),
      ('${U.safe}', 'Technician', 'D1'), ('${U.d2}', 'Scientist', 'D2');
    INSERT INTO public.divisions ("divCode", "divName", "divHoDID") VALUES ('D1', 'Div 1', 'B4-HOD'), ('D2', 'Div 2', NULL)
      ON CONFLICT ("divCode") DO UPDATE SET "divHoDID" = EXCLUDED."divHoDID";
    INSERT INTO public.staff ("ID", "Name", "Division", user_id) VALUES
      ('B4-HOD', 'Hod', 'D1', '${U.hod}'), ('B4-SCI', 'Sci', 'D1', '${U.sci}'),
      ('B4-SF', 'Safe', 'D1', '${U.safe}'), ('B4-D2', 'Two', 'D2', '${U.d2}');
    INSERT INTO public.module_desks (desk, user_id) VALUES ('safety', '${U.safe}');
  `);
}, 180000);

afterAll(async () => { await db?.close(); });

describe('dak chain (CD8)', () => {
  it('numbers letters per year, forwards only by the holder, closes on reply', async () => {
    const a = await one<string>(db, U.hod, `SELECT public.dak_letter_log('R-1', 'INWARD', 'HQ', 'First') AS v`);
    const b = await one<string>(db, U.hod, `SELECT public.dak_letter_log(NULL, 'INWARD', 'HQ', 'Second', false, NULL, '${U.sci}', public.ist_today() + 7) AS v`);
    const nos = await db.query<{ diary_no: string }>(`SELECT diary_no FROM public.dak_letters WHERE id IN ('${a}', '${b}') ORDER BY diary_no`);
    const yr = new Date().getFullYear();
    expect(nos.rows.map((r) => r.diary_no)).toEqual([`IN/${yr}/0001`, `IN/${yr}/0002`]);

    await expect(q(db, U.d2, `SELECT public.dak_letter_forward('${b}', '${U.hod}')`)).rejects.toThrow(/Only the holder/);
    await q(db, U.sci, `SELECT public.dak_letter_forward('${b}', '${U.safe}', 'please draft')`);
    const fwd = await db.query(`SELECT 1 FROM public.notifications WHERE user_id = '${U.safe}' AND kind = 'dak-assigned'`);
    expect(fwd.rows.length).toBe(1);

    await q(db, U.safe, `SELECT public.dak_letter_log(NULL, 'OUTWARD', 'HQ', 'Reply', false, NULL, NULL, NULL, '${b}')`);
    const st = await db.query<{ status: string }>(`SELECT status FROM public.dak_letters WHERE id = '${b}'`);
    expect(st.rows[0].status).toBe('CLOSED');
    const trail = await db.query<{ action: string }>(`SELECT action FROM public.correspondence_events WHERE dak_id = '${b}' ORDER BY at`);
    expect(trail.rows.map((r) => r.action)).toEqual(['LOGGED', 'FORWARDED', 'REPLIED']);
  });
});

describe('forms (CD9)', () => {
  it('keeps the old version and refuses non-admins', async () => {
    const d1 = await doc(U.dir);
    await expect(q(db, U.sci, `SELECT public.form_publish('LEAVE_APP', 'Leave', 'HR', '', '${d1}')`)).rejects.toThrow(/Only an admin/);
    await db.exec(`INSERT INTO public.user_roles (user_id, role) VALUES ('${U.dir}', 'MasterAdmin')`);
    await q(db, U.dir, `SELECT public.form_publish('LEAVE_APP', 'Leave v2', 'HR', '', '${d1}')`);
    const rows = await db.query<{ key: string; active: boolean; version: number; superseded_by: string | null }>(
      `SELECT key, active, version, superseded_by FROM public.forms_shelf WHERE key LIKE 'LEAVE_APP%' ORDER BY key`);
    expect(rows.rows).toEqual([
      { key: 'LEAVE_APP', active: true, version: 2, superseded_by: null },
      { key: 'LEAVE_APP@v1', active: false, version: 1, superseded_by: 'LEAVE_APP' },
    ]);
  });
});

describe('general meetings (CD10)', () => {
  it('books the room, refuses clashes, outsiders and strangers', async () => {
    const room = (await db.query<{ id: string }>(`INSERT INTO public.rooms (name) VALUES ('Auditorium') RETURNING id`)).rows[0].id;
    const at = `public.ist_today() + 3`;
    const gm = await one<string>(db, U.hod, `
      SELECT public.general_meeting_schedule('Division meet', ${at}, '', '', '{"scope":"DIVISIONS","divisions":["D1"]}'::jsonb,
        now() + interval '3 days', now() + interval '3 days 1 hour', '${room}') AS v`);
    await expect(q(db, U.hod, `
      SELECT public.general_meeting_schedule('Clash', ${at}, '', '', '{"scope":"ALL"}'::jsonb,
        now() + interval '3 days 30 minutes', now() + interval '3 days 2 hours', '${room}')`)).rejects.toThrow(/already booked/);
    expect((await db.query(`SELECT 1 FROM public.general_meetings WHERE title = 'Clash'`)).rows.length).toBe(0);

    await expect(q(db, U.d2, `SELECT public.general_meeting_rsvp('${gm}', 'YES')`)).rejects.toThrow(/not invited/);
    await q(db, U.sci, `SELECT public.general_meeting_rsvp('${gm}', 'YES')`);
    expect((await db.query(`SELECT 1 FROM public.notifications WHERE user_id = '${U.sci}' AND dedupe_key = 'gmeeting:${gm}'`)).rows.length).toBe(1);

    await expect(q(db, U.sci, `SELECT public.general_meeting_cancel('${gm}')`)).rejects.toThrow(/Only the organiser/);
    await q(db, U.hod, `SELECT public.general_meeting_cancel('${gm}')`);
    const rb = await db.query<{ status: string }>(`SELECT rb.status FROM public.room_bookings rb JOIN public.general_meetings g ON g.room_booking_id = rb.id WHERE g.id = '${gm}'`);
    expect(rb.rows[0].status).toBe('CANCELLED');
  });
});

describe('safety (CD16)', () => {
  it('alerts the officer and HoD; only the officer closes, with a mitigation', async () => {
    await expect(q(db, U.sci, `SELECT public.safety_incident_report('Lab 2', 'MINOR', 'Spill', NULL, '${await doc(U.d2)}')`))
      .rejects.toThrow(/file you uploaded/);
    const id = await one<string>(db, U.sci, `SELECT public.safety_incident_report('Lab 2', 'MINOR', 'Acid spill', NULL, NULL, 'EQ-9') AS v`);
    for (const who of [U.safe, U.hod]) {
      expect((await db.query(`SELECT 1 FROM public.notifications WHERE user_id = '${who}' AND dedupe_key = 'safety:${id}'`)).rows.length).toBe(1);
    }
    expect((await db.query(`SELECT 1 FROM public.equipment_faults WHERE equipment_id = 'EQ-9'`)).rows.length).toBe(1);
    await expect(q(db, U.sci, `SELECT public.safety_incident_update('${id}', 'CLOSED', 'done')`)).rejects.toThrow(/Only the safety officer/);
    await expect(q(db, U.safe, `SELECT public.safety_incident_update('${id}', 'CLOSED')`)).rejects.toThrow(/Say what was done/);
    const own = await one<string>(db, U.safe, `SELECT public.safety_incident_report('Lab 3', 'NEAR_MISS', 'Loose cable') AS v`);
    await expect(q(db, U.safe, `SELECT public.safety_incident_update('${own}', 'CLOSED', 'fixed')`)).rejects.toThrow(/you reported/);
    await q(db, U.safe, `SELECT public.safety_incident_update('${id}', 'CLOSED', 'Neutralised and cleaned')`);
    const st = await db.query<{ status: string }>(`SELECT status FROM public.safety_incidents WHERE id = '${id}'`);
    expect(st.rows[0].status).toBe('CLOSED');
  });
});
