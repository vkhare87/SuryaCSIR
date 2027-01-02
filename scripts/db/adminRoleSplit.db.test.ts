// @vitest-environment node
// HR Admin and IT Admin do the daily work; MasterAdmin gets a task only while nobody else covers the role.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb, sqlFile } from './pgliteHarness';

const u = (n: string) => `f8000000-0000-0000-0000-0000000000${n}`;
const U = { master: u('01'), hr: u('02'), it: u('03'), sci: u('04'), acting: u('05'), dir: u('06'), fin: u('07'), pme: u('08'), bd: u('09') } as const;

let db: PGlite;

/** Only these people hold roles; everyone has signed in unless named in `neverSignedIn`. */
async function people(roles: Partial<Record<keyof typeof U, string[]>>, neverSignedIn: (keyof typeof U)[] = []) {
  await db.exec(`DELETE FROM public.user_roles; DELETE FROM public.acting_assignments;
    UPDATE public.staff SET archived_on = NULL WHERE "ID" = 'F8-HR';
    UPDATE public.user_profiles SET last_seen_at = now()`);
  for (const [who, list] of Object.entries(roles)) {
    for (const role of list) {
      await db.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, $2)`, [U[who as keyof typeof U], role]);
    }
  }
  for (const who of neverSignedIn) {
    await db.query(`UPDATE public.user_profiles SET last_seen_at = NULL WHERE user_id = $1`, [U[who]]);
  }
}
const MASTER = ['MasterAdmin', 'HRAdmin', 'SystemAdmin'];
const onDuty = async (who: keyof typeof U, ...roles: string[]) =>
  (await as(db, U[who], (tx) => tx.query<{ d: boolean }>(`SELECT public.caller_on_duty($1::text[]) AS d`, [roles]))).rows[0].d;

beforeAll(async () => {
  db = await migratedDb();
  const ids = Object.values(U);
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${ids.map((id, i) => `('${id}', 'f8-${i}@x')`).join(', ')};
    INSERT INTO public.user_profiles (user_id, active_role) VALUES ${ids.map((id) => `('${id}', 'DefaultUser')`).join(', ')}
      ON CONFLICT (user_id) DO NOTHING;
    INSERT INTO public.divisions ("divCode", "divName") VALUES ('D1', 'Div 1') ON CONFLICT DO NOTHING;
    INSERT INTO public.staff ("ID", "Name", "Division", user_id) VALUES ('F8-HR', 'Hr', 'D1', '${U.hr}'), ('F8-SCI', 'Sci', 'D1', '${U.sci}');`);
}, 120_000);

afterAll(async () => { await db?.close(); });

describe('the "covered" rule', () => {
  it('gives the work to MasterAdmin when nobody has the role', async () => {
    await people({ master: MASTER, sci: ['Scientist'] });
    expect(await onDuty('master', 'HRAdmin')).toBe(true);
    expect(await onDuty('sci', 'HRAdmin')).toBe(false);
  });

  it('gives it to both while the holder has never signed in', async () => {
    await people({ master: MASTER, hr: ['HRAdmin'] }, ['hr']);
    expect([await onDuty('master', 'HRAdmin'), await onDuty('hr', 'HRAdmin')]).toEqual([true, true]);
  });

  it('gives it to the holder only, once they have signed in', async () => {
    await people({ master: MASTER, hr: ['HRAdmin'] });
    expect([await onDuty('master', 'HRAdmin'), await onDuty('hr', 'HRAdmin')]).toEqual([false, true]);
  });

  it('does not count a person who has left', async () => {
    await people({ master: MASTER, hr: ['HRAdmin'] });
    await db.exec(`UPDATE public.staff SET archived_on = '2026-12-01' WHERE "ID" = 'F8-HR'`);
    expect(await onDuty('master', 'HRAdmin')).toBe(true);
  });

  it('counts an acting Director for the days of the charge', async () => {
    await people({ master: MASTER, acting: ['Scientist'] });
    await db.exec(`INSERT INTO public.acting_assignments (role, acting_user_id, from_on, to_on, order_ref)
      VALUES ('Director', '${U.acting}', public.ist_today(), public.ist_today(), 'O1')`);
    expect([await onDuty('master', 'Director'), await onDuty('acting', 'Director')]).toEqual([false, true]);
    await db.exec(`UPDATE public.acting_assignments SET from_on = public.ist_today() - 9, to_on = public.ist_today() - 1`);
    expect([await onDuty('master', 'Director'), await onDuty('acting', 'Director')]).toEqual([true, false]);
  });

  it('needs only one of several roles to be covered', async () => {
    await people({ master: MASTER, hr: ['HRAdmin'] });
    expect(await onDuty('master', 'HRAdmin', 'Director')).toBe(false);
    expect(await onDuty('hr', 'HRAdmin', 'Director')).toBe(true);
  });

  it('keeps a role that MasterAdmin was given on purpose', async () => {
    await people({ master: [...MASTER, 'PME'] });
    expect(await onDuty('master', 'PME')).toBe(true);
  });

  it('does not list the holders to a signed-in person', async () => {
    await people({ sci: ['Scientist'] });
    await expect(as(db, U.sci, (tx) => tx.query(`SELECT * FROM public.duty_holders(ARRAY['HRAdmin'])`))).rejects.toThrow(/permission denied/i);
  });

  it('shows the cover of the office roles to MasterAdmin only', async () => {
    await people({ master: MASTER, hr: ['HRAdmin'], pme: ['PME'] }, ['pme']);
    const q = `SELECT role, holders, covered FROM public.admin_role_cover() ORDER BY role`;
    await expect(as(db, U.hr, (tx) => tx.query(q))).rejects.toThrow(/not authorized/i);
    expect((await as(db, U.master, (tx) => tx.query(q))).rows).toEqual([
      { role: 'BD', holders: 0, covered: false },
      { role: 'Director', holders: 0, covered: false },
      { role: 'FinanceAdmin', holders: 0, covered: false },
      { role: 'HRAdmin', holders: 1, covered: true },
      { role: 'PME', holders: 1, covered: false },
      { role: 'SystemAdmin', holders: 0, covered: false },
    ]);
  });
});

describe('giving roles', () => {
  const setRoles = (who: keyof typeof U, target: string, roles: string[], division: string | null = null) =>
    as(db, U[who], (tx) => tx.query(`SELECT public.admin_set_user_roles($1, $2::text[], $3, $4)`, [target, roles, roles[0], division]));
  const rolesOf = async (id: string) =>
    (await db.query<{ role: string }>(`SELECT role FROM public.user_roles WHERE user_id = $1 ORDER BY role`, [id])).rows.map((r) => r.role);

  it('IT Admin cannot give or remove an admin role or the Director role', async () => {
    await people({ master: MASTER, it: ['SystemAdmin'], dir: ['Director', 'Scientist'], sci: ['Scientist'] });
    await expect(setRoles('it', U.it, ['SystemAdmin', 'MasterAdmin'])).rejects.toThrow(/only a MasterAdmin can give or remove this role: MasterAdmin/);
    for (const role of ['Director', 'HRAdmin', 'FinanceAdmin', 'SystemAdmin']) {
      await expect(setRoles('it', U.sci, ['Scientist', role])).rejects.toThrow(new RegExp(`only a MasterAdmin .*: ${role}`));
    }
    await expect(setRoles('it', U.dir, ['Scientist'])).rejects.toThrow(/only a MasterAdmin .*: Director/);
    expect([await rolesOf(U.it), await rolesOf(U.sci), await rolesOf(U.dir)]).toEqual([['SystemAdmin'], ['Scientist'], ['Director', 'Scientist']]);
  });

  it('IT Admin gives other roles, and edits the division of a person with an admin role', async () => {
    await people({ master: MASTER, it: ['SystemAdmin'], sci: ['Scientist'], fin: ['Scientist', 'FinanceAdmin'] });
    await setRoles('it', U.sci, ['HOD'], 'D1');
    expect(await rolesOf(U.sci)).toEqual(['HOD']);
    await setRoles('it', U.fin, ['Scientist', 'FinanceAdmin'], 'D1');
    expect((await db.query(`SELECT DISTINCT division_code FROM public.user_roles WHERE user_id = '${U.fin}'`)).rows).toEqual([{ division_code: 'D1' }]);
  });

  it('IT Admin cannot approve a request for an admin role', async () => {
    await people({ master: MASTER, it: ['SystemAdmin'], sci: ['DefaultUser'] });
    const id = (await db.query<{ id: string }>(`INSERT INTO public.access_requests (user_id, email, requested_roles)
      VALUES ('${U.sci}', 'f8-3@x', ARRAY['HRAdmin','Scientist']) RETURNING id`)).rows[0].id;
    const approve = (who: keyof typeof U, roles: string[]) =>
      as(db, U[who], (tx) => tx.query(`SELECT public.approve_access_request($1, $2::text[], NULL)`, [id, roles]));
    await expect(approve('it', ['HRAdmin'])).rejects.toThrow(/only a MasterAdmin .*: HRAdmin/);
    expect((await db.query(`SELECT status FROM public.access_requests WHERE id = '${id}'`)).rows).toEqual([{ status: 'PENDING' }]);
    await approve('it', ['Scientist']);
    expect(await rolesOf(U.sci)).toEqual(['Scientist']);
  });

  it('a new MasterAdmin also gets HR Admin and IT Admin', async () => {
    await people({ master: MASTER, sci: ['Scientist'] });
    await setRoles('master', U.sci, ['Scientist', 'MasterAdmin']);
    expect(await rolesOf(U.sci)).toEqual(['HRAdmin', 'MasterAdmin', 'Scientist', 'SystemAdmin']);
  });

  it('MasterAdmin can give Business Development', async () => {
    await people({ master: MASTER, sci: ['Scientist'] });
    await setRoles('master', U.sci, ['BD']);
    expect(await rolesOf(U.sci)).toEqual(['BD']);
  });

  it('a MasterAdmin always remains', async () => {
    await people({ master: MASTER, it: ['SystemAdmin'] });
    await expect(setRoles('master', U.master, ['HRAdmin', 'SystemAdmin'])).rejects.toThrow(/cannot remove your own MasterAdmin role/);
    expect(await rolesOf(U.master)).toEqual(['HRAdmin', 'MasterAdmin', 'SystemAdmin']);
  });
});

describe('the migration on existing data', () => {
  it('gives HR Admin and IT Admin to a MasterAdmin who is there already', async () => {
    await people({ master: ['MasterAdmin'] });
    const sql = sqlFile('supabase/migrations/20270102000001_admin_role_split.sql');
    await db.exec(sql);
    await db.exec(sql); // harmless when it runs twice
    expect((await db.query(`SELECT role FROM public.user_roles ORDER BY role`)).rows).toEqual([{ role: 'HRAdmin' }, { role: 'MasterAdmin' }, { role: 'SystemAdmin' }]);
  });
});

describe('holidays', () => {
  it('HR Admin keeps the list; a scientist cannot', async () => {
    await people({ hr: ['HRAdmin'], sci: ['Scientist'] });
    const add = (who: keyof typeof U, day: string) => as(db, U[who], (tx) =>
      tx.query(`INSERT INTO public.holidays (holiday_date, name, holiday_type, year) VALUES ('${day}', 'Test', 'Institute', 2031)`));
    await add('hr', '2031-01-06');
    const n = await as(db, U.hr, (tx) => tx.query(`UPDATE public.holidays SET name = 'Test 2' WHERE holiday_date = '2031-01-06' RETURNING 1`));
    expect(n.rows).toHaveLength(1);
    await expect(add('sci', '2031-01-07')).rejects.toThrow(/row-level security/i);
    const d = await as(db, U.hr, (tx) => tx.query(`DELETE FROM public.holidays WHERE holiday_date = '2031-01-06' RETURNING 1`));
    expect(d.rows).toHaveLength(1);
  });
});
