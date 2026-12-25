// @vitest-environment node
// Phase 6: division records (HH5, HH6), division report inputs (HH4), Director reads (DH8, DH9, DH13).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `f6000000-0000-0000-0000-0000000000${n}`;
const U = { dir: u('01'), hod: u('02'), sci: u('03'), out: u('04') } as const;

const q = <T = Record<string, unknown>>(db: PGlite, uid: string, sql: string) =>
  as(db, uid, (tx) => tx.query<T>(sql));
const count = async (sql: string) => (await db.query(sql)).rows.length;

let db: PGlite;

beforeAll(async () => {
  db = await migratedDb();
  const ids = Object.values(U);
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${ids.map((id, i) => `('${id}', 'f6-${i}@x')`).join(', ')};
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role, division_code) VALUES
      ('${U.dir}', 'Director', NULL), ('${U.hod}', 'HOD', 'D1'), ('${U.sci}', 'Scientist', 'D1'), ('${U.out}', 'Scientist', 'D2');
    INSERT INTO public.divisions ("divCode", "divName", "divHoDID") VALUES ('D1', 'Div 1', 'F6-HOD'), ('D2', 'Div 2', NULL)
      ON CONFLICT ("divCode") DO UPDATE SET "divHoDID" = EXCLUDED."divHoDID";
    INSERT INTO public.staff ("ID", "Name", "Division", user_id, "CoreArea", "DOB") VALUES
      ('F6-DIR', 'Dir', 'D0', '${U.dir}', NULL, NULL),
      ('F6-HOD', 'Hod', 'D1', '${U.hod}', 'Ceramics', NULL),
      ('F6-SCI', 'Sci', 'D1', '${U.sci}', 'Rare Polymers', to_char(public.ist_today() - interval '60 years' + interval '100 days', 'YYYY-MM-DD')),
      ('F6-OUT', 'Out', 'D2', '${U.out}', NULL, NULL);
  `);
}, 180000);

afterAll(async () => { await db?.close(); });

describe('division records (HH5, HH6)', () => {
  it('only the division writes; contact notes stay in the division', async () => {
    await expect(q(db, U.out, `SELECT public.technology_create('Fly-ash brick', 'D1')`)).rejects.toThrow(/division/);
    const t = (await q<{ id: string }>(db, U.sci, `SELECT public.technology_create('Fly-ash brick', 'D1', 'F6-SCI', 'Waste', 3) AS id`)).rows[0].id;
    await expect(q(db, U.out, `SELECT public.technology_log_step('${t}', 'DEMO', 'x')`)).rejects.toThrow(/division/);
    await q(db, U.hod, `SELECT public.technology_log_step('${t}', 'DEMO', 'Shown to BHEL')`);

    await expect(q(db, U.out, `SELECT public.outside_thread_create('BHEL', 'PSU', 'D1')`)).rejects.toThrow(/division/);
    const th = (await q<{ id: string }>(db, U.sci, `SELECT public.outside_thread_create('BHEL', 'PSU', 'D1', 'Bricks', 'Send samples') AS id`)).rows[0].id;
    await expect(q(db, U.out, `SELECT public.outside_contact_log('${th}', 'CALL', 'x')`)).rejects.toThrow(/division/);
    await q(db, U.sci, `SELECT public.outside_contact_log('${th}', 'CALL', 'Price discussed')`);
    expect((await q(db, U.out, `SELECT 1 FROM public.outside_contacts`)).rows.length).toBe(0);
    expect((await q(db, U.hod, `SELECT 1 FROM public.outside_contacts`)).rows.length).toBe(1);
    await q(db, U.hod, `SELECT public.outside_thread_update('${th}', 'TALKS', 'Draft MoU', 'THEM')`);
    await expect(q(db, U.out, `INSERT INTO public.technologies (title, division_code) VALUES ('x', 'D1')`)).rejects.toThrow(/permission denied/);
    await expect(q(db, U.sci, `UPDATE public.outside_threads SET stage = 'SIGNED' WHERE id = '${th}'`)).rejects.toThrow(/permission denied/);
    expect((await db.query<{ stage: string }>(`SELECT stage FROM public.outside_threads WHERE id = '${th}'`)).rows[0].stage).toBe('TALKS');
  });
});

describe('HoD people exceptions (HH1)', () => {
  it('the division head lists ending contracts in their division only, without the person record', async () => {
    await db.exec(`
      INSERT INTO public.projects ("ProjectID", "DivisionCode") VALUES ('F6-P1', 'D1'), ('F6-P2', 'D2');
      INSERT INTO public.project_staff_persons (id, name) VALUES
        ('f6000000-0000-0000-0000-0000000000a1', 'Ending One'), ('f6000000-0000-0000-0000-0000000000a2', 'Other Div');
      INSERT INTO public.project_engagements (person_id, project_id, position_code, from_on, to_on) VALUES
        ('f6000000-0000-0000-0000-0000000000a1', 'F6-P1', 'PA-I', '2025-01-01', public.ist_today() + 40),
        ('f6000000-0000-0000-0000-0000000000a2', 'F6-P2', 'PA-I', '2025-01-01', public.ist_today() + 40);
      UPDATE public.user_profiles SET active_role = 'HOD' WHERE user_id = '${U.hod}';`);
    const seen = await q<{ name: string }>(db, U.hod, `SELECT name FROM public.division_ending_contracts(90)`);
    expect(seen.rows.map((r) => r.name)).toEqual(['Ending One']);
    expect((await q(db, U.hod, `SELECT 1 FROM public.project_staff_persons WHERE name = 'Ending One'`)).rows.length).toBe(0);
    await expect(q(db, U.out, `SELECT * FROM public.division_ending_contracts(90)`)).rejects.toThrow(/division head/);
  });
});

describe('division report inputs (HH4)', () => {
  it('asks the division staff, nudges once a day, and counts the period', async () => {
    const r = (await q<{ id: string }>(db, U.hod, `
      SELECT public.division_report_assemble('D1', 'MONTHLY', public.ist_today() - 30, public.ist_today()) AS id`)).rows[0].id;
    const body = (await db.query<{ body_markdown: string }>(`SELECT body_markdown FROM public.division_reports WHERE id = '${r}'`)).rows[0].body_markdown;
    expect(body).toContain('Technology steps in the period:** 1');
    expect(body).toContain('Outside contacts in the period:** 1');
    expect(await count(`SELECT 1 FROM public.division_report_inputs WHERE report_id = '${r}'`)).toBe(2);

    await q(db, U.sci, `SELECT public.division_report_input_done('${r}')`);
    await expect(q(db, U.out, `SELECT public.division_report_nudge('${r}')`)).rejects.toThrow(/division head/);
    await q(db, U.hod, `SELECT public.division_report_nudge('${r}')`);
    await q(db, U.hod, `SELECT public.division_report_nudge('${r}')`);
    expect(await count(`SELECT 1 FROM public.notifications WHERE kind = 'report-input' AND user_id = '${U.hod}'`)).toBe(1);
    expect(await count(`SELECT 1 FROM public.notifications WHERE kind = 'report-input' AND user_id = '${U.sci}'`)).toBe(0);
  });
});

describe('Director reads (DH8, DH9, DH13)', () => {
  it('refuses others; flags a retirement with no successor; briefing lists HQ letters', async () => {
    await expect(q(db, U.hod, `SELECT * FROM public.director_look_ahead(12)`)).rejects.toThrow(/Only the Director/);
    await expect(q(db, U.hod, `SELECT * FROM public.director_briefing(public.ist_today() - 7)`)).rejects.toThrow(/Only the Director/);
    await expect(q(db, U.hod, `SELECT public.succession_note_set('F6-SCI', 'F6-HOD')`)).rejects.toThrow(/Director or HR/);

    type Row = { kind: string; ref: string; flags: string[] };
    let rows = (await q<Row>(db, U.dir, `SELECT kind, ref, flags FROM public.director_look_ahead(12) WHERE kind = 'RETIREMENT'`)).rows;
    expect(rows).toEqual([{ kind: 'RETIREMENT', ref: 'F6-SCI', flags: ['SOLE_EXPERT', 'NO_SUCCESSOR'] }]);
    await q(db, U.dir, `SELECT public.succession_note_set('F6-SCI', 'F6-HOD', 'Trained on the line')`);
    rows = (await q<Row>(db, U.dir, `SELECT kind, ref, flags FROM public.director_look_ahead(12) WHERE kind = 'RETIREMENT'`)).rows;
    expect(rows[0].flags).toEqual(['SOLE_EXPERT']);

    await q(db, U.dir, `SELECT public.dak_letter_log('HQ/1', 'INWARD', 'CSIR HQ', 'Budget call', true, NULL, NULL, public.ist_today() + 10)`);
    const b = (await q<{ kind: string }>(db, U.dir, `SELECT kind FROM public.director_briefing(public.ist_today() - 1)`)).rows;
    expect(b.map((x) => x.kind)).toContain('HQ_LETTER');

    const w = (await q<{ id: string }>(db, U.dir, `SELECT public.director_watch_pin('PROJECT', 'project', 'P1', 'Watch P1') AS id`)).rows[0].id;
    await expect(q(db, U.hod, `SELECT public.director_watch_unpin('${w}')`)).rejects.toThrow(/Only Director/);
    await q(db, U.dir, `SELECT public.director_watch_unpin('${w}')`);
    expect((await db.query<{ active: boolean }>(`SELECT active FROM public.director_watch_items WHERE id = '${w}'`)).rows[0].active).toBe(false);
  });
});
