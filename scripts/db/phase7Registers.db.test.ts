// @vitest-environment node
// Phase 7.3: recruitment case file link (EH2) and the outsourcing / retired-expert register (EP11).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `f7b00000-0000-0000-0000-0000000000${n}`;
const U = { hr: u('01'), hod: u('02'), sci: u('03'), out: u('04') } as const;
const q = <T = Record<string, unknown>>(db: PGlite, uid: string, sql: string, claims = {}) =>
  as(db, uid, (tx) => tx.query<T>(sql), claims);

let db: PGlite;

beforeAll(async () => {
  db = await migratedDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${U.hr}', 'hr@x'), ('${U.hod}', 'hod@x'), ('${U.sci}', 's@x'), ('${U.out}', 'o@x');
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role, division_code) VALUES
      ('${U.hr}', 'HRAdmin', NULL), ('${U.hod}', 'HOD', 'D1'), ('${U.sci}', 'Scientist', 'D1'), ('${U.out}', 'Scientist', 'D2');
    UPDATE public.user_profiles SET active_role = 'HOD' WHERE user_id = '${U.hod}';
    INSERT INTO public.divisions ("divCode", "divName", "divHoDID") VALUES ('D1', 'Div 1', 'F7B-HOD'), ('D2', 'Div 2', NULL)
      ON CONFLICT ("divCode") DO UPDATE SET "divHoDID" = EXCLUDED."divHoDID";
    INSERT INTO public.staff ("ID", "Name", "Division", user_id) VALUES
      ('F7B-HOD', 'Hod', 'D1', '${U.hod}'), ('F7B-SCI', 'Sci', 'D1', '${U.sci}'), ('F7B-OUT', 'Out', 'D2', '${U.out}');`);
}, 180000);

afterAll(async () => { await db?.close(); });

const rec = (to: string) => `SELECT public.outside_engagement_record('RETIRED_EXPERT', 'Dr Old', 'D1', 'XRD training',
  public.ist_today() - 100, ${to}, 'O/123', NULL, 50000) AS id`;

describe('outside engagements (EP11)', () => {
  it('HR with 2FA records; others and aal1 are refused; at most 6 months', async () => {
    await expect(q(db, U.sci, rec('public.ist_today() + 20'))).rejects.toThrow(/Only HR/);
    await expect(q(db, U.hr, rec('public.ist_today() + 20'), { aal: 'aal1' })).rejects.toThrow(/Only HR/);
    await expect(q(db, U.hr, rec('public.ist_today() + 200'))).rejects.toThrow(/check constraint/);
    await q(db, U.hr, rec('public.ist_today() + 20'));
    expect((await q(db, U.hod, `SELECT 1 FROM public.outside_engagements`)).rows.length).toBe(1);
    expect((await q(db, U.out, `SELECT 1 FROM public.outside_engagements`)).rows.length).toBe(0);
  });

  it('the sweep reminds HR, brings in the HoD at 30 days, once; renewal stops it', async () => {
    await db.query(`SELECT public.outside_engagement_sweep()`);
    await db.query(`SELECT public.outside_engagement_sweep()`);
    const who = async () => (await db.query<{ user_id: string }>(
      `SELECT user_id FROM public.notifications WHERE kind = 'outside-engagement-due' ORDER BY user_id`)).rows.map((r) => r.user_id);
    expect(await who()).toEqual([U.hr, U.hod].sort());
    await expect(q(db, U.sci, `SELECT public.outside_engagement_sweep()`)).rejects.toThrow(/Not authorized/);

    const id = (await db.query<{ id: string }>(`SELECT id FROM public.outside_engagements`)).rows[0].id;
    const next = (await q<{ id: string }>(db, U.hr,
      `SELECT public.outside_engagement_renew('${id}', public.ist_today() + 150, 'O/124') AS id`)).rows[0].id;
    await expect(q(db, U.hr, `SELECT public.outside_engagement_renew('${id}', public.ist_today() + 150, 'O/125')`))
      .rejects.toThrow(/already renewed/);
    const r = (await db.query<{ from_on: string; renewed_from: string }>(
      `SELECT from_on::text, renewed_from FROM public.outside_engagements WHERE id = '${next}'`)).rows[0];
    expect(r.renewed_from).toBe(id);
    await db.exec(`DELETE FROM public.notifications WHERE kind = 'outside-engagement-due'`);
    await db.query(`SELECT public.outside_engagement_sweep()`);
    expect(await who()).toEqual([]);
  });
});

describe('recruitment case file link (EH2)', () => {
  it('HR links a drive to its selection meeting', async () => {
    await db.exec(`
      INSERT INTO public.committees (id, name, committee_type, chairperson_id, secretary_id)
        VALUES ('f7b00000-0000-0000-0000-0000000000c1', 'Selection', 'AdHoc', 'F7B-HOD', 'F7B-SCI');
      INSERT INTO public.meetings (id, committee_id, meeting_date, title)
        VALUES ('f7b00000-0000-0000-0000-0000000000e1', 'f7b00000-0000-0000-0000-0000000000c1', public.ist_today(), 'Interviews');
      INSERT INTO public.vacancy_advertisements (id, title) VALUES ('ADV-1', 'Scientist posts');`);
    await q(db, U.hr, `UPDATE public.vacancy_advertisements SET selection_meeting_id = 'f7b00000-0000-0000-0000-0000000000e1' WHERE id = 'ADV-1'`);
    await q(db, U.sci, `UPDATE public.vacancy_advertisements SET selection_meeting_id = NULL WHERE id = 'ADV-1'`);
    const r = (await db.query<{ m: string }>(`SELECT selection_meeting_id AS m FROM public.vacancy_advertisements WHERE id = 'ADV-1'`)).rows[0];
    expect(r.m).toBe('f7b00000-0000-0000-0000-0000000000e1');
  });
});
