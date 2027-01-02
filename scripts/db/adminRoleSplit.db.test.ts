// @vitest-environment node
// HR Admin and IT Admin do the daily work; MasterAdmin gets a task only while nobody else covers the role.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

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
