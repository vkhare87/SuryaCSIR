// @vitest-environment node
// Go-live gaps (20261225000200): bookable instruments, signed-out access, who may write agendas and actions.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `c5000000-0000-0000-0000-0000000000${n}`;
const U = { sec: u('01'), sci: u('02'), guest: u('03') } as const;
let db: PGlite;
let meeting = '';

const run = (uid: string, sql: string) => as(db, uid, (tx) => tx.query<Record<string, unknown>>(sql));

beforeAll(async () => {
  db = await migratedDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${U.sec}', 'sec@c5'), ('${U.sci}', 'sci@c5'), ('${U.guest}', 'g@c5');
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role) VALUES
      ('${U.sec}', 'Scientist'), ('${U.sci}', 'Scientist'), ('${U.guest}', 'Guest');
    INSERT INTO public.divisions ("divCode", "divName") VALUES ('C5', 'Div') ON CONFLICT DO NOTHING;
    INSERT INTO public.staff ("ID", "Name", "Division", user_id) VALUES
      ('C5-SEC', 'Sec', 'C5', '${U.sec}'), ('C5-SCI', 'Sci', 'C5', '${U.sci}');
    INSERT INTO public.equipment ("UInsID", "Name", "Division") VALUES ('C5-EQ', 'Microscope', 'C5');
  `);
  const c = await db.query<{ id: string }>(`
    INSERT INTO public.committees (name, committee_type, chairperson_id, secretary_id)
    VALUES ('C5', 'Standing', 'C5-SEC', 'C5-SEC') RETURNING id`);
  const m = await db.query<{ id: string }>(`
    INSERT INTO public.meetings (committee_id, title, meeting_date, venue) VALUES ('${c.rows[0].id}', 'M1', '2026-12-30', 'Hall') RETURNING id`);
  meeting = m.rows[0].id;
  await db.exec(`
    INSERT INTO public.committee_terms (committee_id, term_no, from_on, status) VALUES ('${c.rows[0].id}', 1, '2026-01-01', 'ACTIVE') ON CONFLICT DO NOTHING;
    INSERT INTO public.committee_memberships (committee_id, term_id, staff_id, seat)
      SELECT committee_id, id, 'C5-SEC', 'MEMBER_SECRETARY' FROM public.committee_terms WHERE committee_id = '${c.rows[0].id}' AND status = 'ACTIVE';`);
}, 180000);
afterAll(async () => { await db?.close(); });

const agenda = () => `INSERT INTO public.agenda_items (meeting_id, sequence, description, proposed_by)
  VALUES ('${meeting}', 1, 'Item', '') RETURNING id`;
const action = () => `INSERT INTO public.action_items (meeting_id, task, assigned_to, deadline)
  VALUES ('${meeting}', 'Do', 'C5-SCI', '2027-01-10') RETURNING id`;

describe('go-live gaps', () => {
  it('lets every verified user see what can be booked, and nobody else', async () => {
    expect((await run(U.sci, 'SELECT * FROM public.bookable_instruments()')).rows[0].name).toBe('Microscope');
    expect((await run(U.sci, 'SELECT * FROM public.equipment')).rows).toHaveLength(0);
    await expect(run(U.guest, 'SELECT * FROM public.bookable_instruments()')).rejects.toThrow(/not authorized/);
  });

  it('leaves no SECURITY DEFINER function open to a signed-out client', async () => {
    const open = await db.query(`SELECT p.oid::regprocedure FROM pg_proc p
      WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef AND has_function_privilege('anon', p.oid, 'EXECUTE')`);
    expect(open.rows).toEqual([]);
  });

  it('lets the secretary write the agenda and actions; a bystander may not', async () => {
    expect((await run(U.sec, agenda())).rows).toHaveLength(1);
    expect((await run(U.sec, action())).rows).toHaveLength(1);
    await expect(run(U.sci, agenda())).rejects.toThrow(/row-level security/);
    await expect(run(U.sci, action())).rejects.toThrow(/row-level security/);
  });

  it('names the people of a readable committee only', async () => {
    const names = () => run(U.sci, 'SELECT "Name" FROM public.committee_people() ORDER BY 1');
    expect((await names()).rows).toEqual([{ Name: 'Sci' }, { Name: 'Sec' }]);
    await db.exec(`UPDATE public.committees SET confidentiality = 'members' WHERE name = 'C5'`);
    expect((await names()).rows).toEqual([]);
    await expect(run(U.guest, 'SELECT * FROM public.committee_people()')).rejects.toThrow(/not authorized/);
  });

  it('names an appraisee to those who may read the report, not to others', async () => {
    const names = (uid: string) => run(uid, 'SELECT name FROM public.pms_people()');
    await db.exec(`
      INSERT INTO public.appraisal_cycles (id, name, start_date, end_date, status)
        VALUES ('c5000000-0000-0000-0000-0000000000c1', 'C5', '2026-04-01', '2027-03-31', 'CLOSED');
      INSERT INTO public.pms_reports (cycle_id, scientist_id) VALUES ('c5000000-0000-0000-0000-0000000000c1', '${U.sci}');`);
    expect((await names(U.sci)).rows).toEqual([{ name: 'Sci' }]);
    expect((await names(U.sec)).rows).toEqual([]);
    await db.exec(`INSERT INTO public.pms_empowered_committee_members (cycle_id, user_id)
      VALUES ('c5000000-0000-0000-0000-0000000000c1', '${U.sec}')`);
    expect((await names(U.sec)).rows).toEqual([{ name: 'Sci' }]);
  });

  it('locks the agenda once the minutes are signed', async () => {
    await db.exec(`INSERT INTO public.minutes_versions (meeting_id, version_no, status, created_by) VALUES ('${meeting}', 1, 'SIGNED', '${U.sec}')`);
    await expect(run(U.sec, agenda())).rejects.toThrow(/row-level security/);
    expect((await run(U.sec, `DELETE FROM public.agenda_items WHERE meeting_id = '${meeting}' RETURNING id`)).rows).toHaveLength(0);
  });
});
