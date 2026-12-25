// @vitest-environment node
// Earlier staff (20261225000300): people who left stay on record, off the counts, and their engagement ends.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const U = { hr: 'c6000000-0000-0000-0000-000000000001', sci: 'c6000000-0000-0000-0000-000000000002' } as const;
let db: PGlite;
const one = async (sql: string) => (await db.query<Record<string, unknown>>(sql)).rows[0];

beforeAll(async () => {
  db = await migratedDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${U.hr}', 'hr@c6'), ('${U.sci}', 'sci@c6');
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role) VALUES ('${U.hr}', 'HRAdmin'), ('${U.sci}', 'Scientist');
    INSERT INTO public.divisions ("divCode", "divName") VALUES ('C6', 'Div') ON CONFLICT DO NOTHING;
    INSERT INTO public.staff ("ID", "Name", "Division") VALUES ('C6-1', 'Stays', 'C6'), ('C6-2', 'Leaves', 'C6');
    INSERT INTO public.projects ("ProjectID", "ProjectNo", "ProjectName", "ProjectStatus") VALUES ('C6-P', 'GAP0999', 'P', 'Active');
    INSERT INTO public.project_staff (id, "StaffName", "Designation", "DateOfJoining", "DateOfProjectDuration", "ProjectNo")
      VALUES ('C6-PS', 'Asha', 'JRF', '2026-01-01', '2099-03-31', 'GAP0999');
    SELECT public.project_staff_backfill();`);
}, 180000);
afterAll(async () => { await db?.close(); });

describe('earlier staff', () => {
  it('HR marks a person as left: the row stays, the head count drops, and it can be undone', async () => {
    const count = () => one(`SELECT public.metric_staff_headcount('{"division":"C6"}') AS n, (SELECT staff_count FROM public.division_rollup() WHERE div_code = 'C6') AS r`);
    expect(Number((await count()).n)).toBe(2);
    await as(db, U.hr, tx => tx.query(`UPDATE public.staff SET archived_on = '2026-12-25', exit_reason = 'SUPERANNUATED', left_on = '2026-01-31' WHERE "ID" = 'C6-2'`));
    expect(Object.values(await count()).map(Number)).toEqual([1, 1]);
    expect((await one(`SELECT exit_reason FROM public.staff WHERE "ID" = 'C6-2'`)).exit_reason).toBe('SUPERANNUATED');
    await db.exec(`UPDATE public.staff SET archived_on = NULL, exit_reason = NULL, left_on = NULL WHERE "ID" = 'C6-2'`);
    expect(Number((await count()).n)).toBe(2);
  });

  it('a scientist cannot mark anybody as left', async () => {
    const res = await as(db, U.sci, tx => tx.query(`UPDATE public.project_staff SET archived_on = '2026-12-25' WHERE id = 'C6-PS' RETURNING id`));
    expect(res.rows).toHaveLength(0);
  });

  it('ends the engagement on the leaving date, and gives it back when undone', async () => {
    const to = async () => (await one(`SELECT to_on::text FROM public.project_engagements WHERE legacy_project_staff_id = 'C6-PS'`)).to_on;
    expect(await to()).toBe('2099-03-31');
    await db.exec(`UPDATE public.project_staff SET archived_on = '2026-12-25' WHERE id = 'C6-PS'`);
    expect(await to()).toBe('2026-12-25');
    await db.exec(`UPDATE public.project_staff SET left_on = '2026-06-30', exit_reason = 'RESIGNED' WHERE id = 'C6-PS'`);
    expect(await to()).toBe('2026-06-30');
    await db.exec(`UPDATE public.project_staff SET archived_on = NULL, left_on = NULL, exit_reason = NULL WHERE id = 'C6-PS'`);
    expect(await to()).toBe('2099-03-31');
  });

  it('refuses a reason for somebody who has not left, and an unknown reason', async () => {
    await expect(db.exec(`UPDATE public.staff SET exit_reason = 'RESIGNED' WHERE "ID" = 'C6-1'`)).rejects.toThrow(/staff_exit_check/);
    await expect(db.exec(`UPDATE public.staff SET archived_on = '2026-12-25', exit_reason = 'GONE' WHERE "ID" = 'C6-1'`)).rejects.toThrow(/staff_exit_check/);
  });
});
