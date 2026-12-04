// @vitest-environment node
// Phase 3 Part B: meeting numbering + standing items, RSVP, transcript privacy.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `b3000000-0000-0000-0000-0000000000${n}`;
const U = { chair: u('01'), sec: u('02'), out: u('03') } as const;

const q = <T = Record<string, unknown>>(db: PGlite, uid: string, sql: string) =>
  as(db, uid, (tx) => tx.query<T>(sql));

let db: PGlite;
let committeeId: string;

const schedule = (day: number) => q<{ id: string }>(db, U.sec, `
  SELECT public.meeting_schedule('${committeeId}', 'Meeting ${day}',
    (CURRENT_DATE + ${day})::timestamptz + interval '10 hours', (CURRENT_DATE + ${day})::timestamptz + interval '12 hours') AS id`);

beforeAll(async () => {
  db = await migratedDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${U.chair}', 'c@b3'), ('${U.sec}', 's@b3'), ('${U.out}', 'o@b3');
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role, division_code) VALUES
      ('${U.chair}', 'Scientist', 'D1'), ('${U.sec}', 'Scientist', 'D1'), ('${U.out}', 'Scientist', 'D1');
    INSERT INTO public.staff ("ID", "Name", "Division", user_id) VALUES
      ('B3-CH', 'Chair', 'D1', '${U.chair}'), ('B3-SE', 'Sec', 'D1', '${U.sec}'), ('B3-OU', 'Out', 'D1', '${U.out}');
  `);
  const c = await db.query<{ id: string }>(`
    INSERT INTO public.committees (name, committee_type, chairperson_id, secretary_id, status)
    VALUES ('B3 Committee', 'Review', 'B3-CH', 'B3-SE', 'Active') RETURNING id`);
  committeeId = c.rows[0].id;
  const t = await db.query<{ id: string }>(`
    INSERT INTO public.committee_terms (committee_id, term_no, from_on, status)
    VALUES ('${committeeId}', 1, CURRENT_DATE - 30, 'ACTIVE') RETURNING id`);
  await db.exec(`
    INSERT INTO public.committee_memberships (committee_id, term_id, staff_id, seat) VALUES
      ('${committeeId}', '${t.rows[0].id}', 'B3-CH', 'CHAIRPERSON'),
      ('${committeeId}', '${t.rows[0].id}', 'B3-SE', 'MEMBER_SECRETARY');`);
}, 180000);

afterAll(async () => { await db?.close(); });

describe('meetings', () => {
  it('numbers meetings and adds standing items from meeting 2', async () => {
    const first = (await schedule(1)).rows[0].id;
    const second = (await schedule(8)).rows[0].id;
    const nos = await db.query<{ id: string; meeting_no: number }>(`SELECT id, meeting_no FROM public.meetings WHERE committee_id = '${committeeId}'`);
    expect(nos.rows.find((r) => r.id === first)?.meeting_no).toBe(1);
    expect(nos.rows.find((r) => r.id === second)?.meeting_no).toBe(2);
    const items = (id: string) => db.query<{ title: string }>(`SELECT title FROM public.agenda_items WHERE meeting_id = '${id}' ORDER BY sequence`);
    expect((await items(first)).rows).toEqual([]);
    expect((await items(second)).rows.map((r) => r.title)).toEqual(['Confirmation of minutes', 'Action taken report']);
  });

  it('only members RSVP; runners see replies', async () => {
    const id = (await schedule(15)).rows[0].id;
    await expect(q(db, U.out, `SELECT public.meeting_rsvp('${id}', 'YES')`)).rejects.toThrow(/Only committee members/);
    await q(db, U.chair, `SELECT public.meeting_rsvp('${id}', 'NO', 'travelling')`);
    const seen = await q(db, U.sec, `SELECT reply FROM public.meeting_rsvps WHERE meeting_id = '${id}'`);
    expect(seen.rows).toEqual([{ reply: 'NO' }]);
  });

  it('transcripts are for seat holders only', async () => {
    const id = (await schedule(22)).rows[0].id;
    await q(db, U.sec, `SELECT public.meeting_transcript_save('${id}', 'TEXT', 'raw talk')`);
    expect((await q(db, U.chair, `SELECT content FROM public.meeting_transcripts WHERE meeting_id = '${id}'`)).rows.length).toBe(1);
    expect((await q(db, U.out, `SELECT content FROM public.meeting_transcripts WHERE meeting_id = '${id}'`)).rows.length).toBe(0);
  });
});
