// @vitest-environment node
// Phase 3 Part D: constitute, reconstitute, change and dissolve committees.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `d3000000-0000-0000-0000-0000000000${n}`;
const U = { dir: u('01'), a: u('02'), b: u('03'), c: u('04') } as const;

const q = <T = Record<string, unknown>>(db: PGlite, uid: string, sql: string) =>
  as(db, uid, (tx) => tx.query<T>(sql));

let db: PGlite;

const members = (chair: string, sec: string, extra = '') =>
  `'[{"staff_id":"${chair}","seat":"CHAIRPERSON"},{"staff_id":"${sec}","seat":"MEMBER_SECRETARY"}${extra}]'::jsonb`;
const constitute = (uid: string, m: string) => q<{ id: string }>(db, uid, `
  SELECT public.committee_constitute('D3 Committee', 'Standing', 'institute', 'CHAIR_SECRETARY',
    CURRENT_DATE - 100, NULL, 'Order 1', 'ToR', 2, true, 3, ${m}) AS id`);
const canRun = async (uid: string, id: string) =>
  (await q<{ ok: boolean }>(db, uid, `SELECT public.committee_can_run('${id}') AS ok`)).rows[0].ok;

beforeAll(async () => {
  db = await migratedDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${U.dir}', 'd@d3'), ('${U.a}', 'a@d3'), ('${U.b}', 'b@d3'), ('${U.c}', 'c@d3');
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role, division_code) VALUES
      ('${U.dir}', 'Director', NULL), ('${U.a}', 'Scientist', 'D1'), ('${U.b}', 'Scientist', 'D1'), ('${U.c}', 'Scientist', 'D1');
    INSERT INTO public.staff ("ID", "Name", "Division", user_id) VALUES
      ('D3-A', 'A', 'D1', '${U.a}'), ('D3-B', 'B', 'D1', '${U.b}'), ('D3-C', 'C', 'D1', '${U.c}');
  `);
}, 180000);

afterAll(async () => { await db?.close(); });

describe('committee constitution', () => {
  it('refuses non-authority and two chairs', async () => {
    await expect(constitute(U.a, members('D3-A', 'D3-B'))).rejects.toThrow(/Only the Director/);
    await expect(q(db, U.dir, `SELECT public.committee_constitute('X', 'Standing', 'institute', 'CHAIR_SECRETARY',
      CURRENT_DATE + 30, NULL, 'o', '', 1, false, NULL, ${members('D3-A', 'D3-B')})`)).rejects.toThrow(/future/);
    await expect(constitute(U.dir, members('D3-A', 'D3-B', ',{"staff_id":"D3-C","seat":"CHAIRPERSON"}')))
      .rejects.toThrow(/exactly one chairperson/);
  });

  it('constitutes, reconstitutes to term 2, changes members and dissolves', async () => {
    const id = (await constitute(U.dir, members('D3-A', 'D3-B', ',{"staff_id":"D3-C","seat":"MEMBER"}'))).rows[0].id;
    const c = await db.query<{ chairperson_id: string; secretary_id: string }>(`SELECT chairperson_id, secretary_id FROM public.committees WHERE id = '${id}'`);
    expect(c.rows[0]).toEqual({ chairperson_id: 'D3-A', secretary_id: 'D3-B' });
    expect((await db.query(`SELECT 1 FROM public.committee_members WHERE committee_id = '${id}' AND staff_id = 'D3-C'`)).rows.length).toBe(1);
    expect(await canRun(U.a, id)).toBe(true);

    await q(db, U.dir, `SELECT public.committee_reconstitute('${id}', CURRENT_DATE - 10, NULL, 'Order 2', NULL, NULL, NULL, NULL,
      ${members('D3-C', 'D3-B')})`);
    const terms = await db.query<{ term_no: number; status: string }>(`SELECT term_no, status FROM public.committee_terms WHERE committee_id = '${id}' ORDER BY term_no`);
    expect(terms.rows).toEqual([{ term_no: 1, status: 'SUPERSEDED' }, { term_no: 2, status: 'ACTIVE' }]);
    expect(await canRun(U.a, id)).toBe(false);
    expect(await canRun(U.c, id)).toBe(true);

    const sec = await db.query<{ id: string }>(`SELECT m.id FROM public.committee_memberships m JOIN public.committee_terms t ON t.id = m.term_id
      WHERE t.committee_id = '${id}' AND t.status = 'ACTIVE' AND m.seat = 'MEMBER_SECRETARY'`);
    await expect(q(db, U.dir, `SELECT public.committee_member_change('${id}', '[]'::jsonb, ARRAY['${sec.rows[0].id}']::uuid[], 'left')`))
      .rejects.toThrow(/exactly one/);
    await q(db, U.dir, `SELECT public.committee_member_change('${id}', '[{"staff_id":"D3-A","seat":"MEMBER_SECRETARY"}]'::jsonb,
      ARRAY['${sec.rows[0].id}']::uuid[], 'transferred')`);
    expect(await canRun(U.b, id)).toBe(false);
    expect(await canRun(U.a, id)).toBe(true);

    await q(db, U.dir, `SELECT public.committee_dissolve('${id}', 'Order 3')`);
    expect(await canRun(U.c, id)).toBe(false);
    const ev = await db.query<{ event_type: string }>(`SELECT event_type FROM public.committee_events WHERE committee_id = '${id}' ORDER BY created_at`);
    expect(ev.rows.map((r) => r.event_type)).toEqual(['CONSTITUTED', 'RECONSTITUTED', 'MEMBERS_CHANGED', 'DISSOLVED']);
  });
});
