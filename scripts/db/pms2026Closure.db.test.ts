// @vitest-environment node
// Phase 1 Part D (20261203000003): late draft + condonation, signed Part III
// scan upload, Director as Empowered chairman, observations and mala-fide.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb, type Tx } from './pgliteHarness';

const u = (n: string) => `7d000000-0000-0000-0000-0000000000${n}`;
const U = {
  sci: u('01'), ro: u('02'), ecm: u('03'), emp: u('04'), chair: u('05'),
  dir: u('06'), grc: u('07'), outsider: u('08'), emp2: u('09'), emp3: u('0a'),
} as const;
const CYCLE = '7d100000-0000-0000-0000-000000000001';
const COMMITTEE = '7d100000-0000-0000-0000-000000000002';
const REPORT = '7d100000-0000-0000-0000-000000000003';
const REP = '7d100000-0000-0000-0000-000000000004';
// Next year's cycle; "today" is pinned to 1 June of it: past May 15, before the Nov 30 lock.
const Y = new Date().getFullYear() + 1;

let db: PGlite;
const q = async (tx: Tx | PGlite, sql: string, args: unknown[] = []) => (await tx.query<Record<string, unknown>>(sql, args)).rows;

beforeAll(async () => {
  db = await migratedDb();
  const users = Object.values(U).map(id => `('${id}', '${id.slice(-2)}@d.local')`).join(', ');
  await db.exec(`
    CREATE OR REPLACE FUNCTION public.ist_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT '${Y}-06-01'::date $$;
    INSERT INTO auth.users (id, email) VALUES ${users};
    INSERT INTO public.user_roles (user_id, role) VALUES ('${U.dir}', 'Director') ON CONFLICT DO NOTHING;
    INSERT INTO public.appraisal_cycles (id, name, start_date, end_date, status)
      VALUES ('${CYCLE}', 'Closure', '${Y - 1}-04-01', '${Y}-03-31', 'OPEN');
    INSERT INTO public.pms_evaluation_committees (id, name, cycle_id, tier) VALUES ('${COMMITTEE}', 'Tier I', '${CYCLE}', 'I');
    INSERT INTO public.pms_evaluation_committee_members (committee_id, user_id, role) VALUES
      ('${COMMITTEE}', '${U.ro}', 'REPORTING_OFFICER'), ('${COMMITTEE}', '${U.ecm}', 'EC_MEMBER');
    INSERT INTO public.pms_empowered_committee_members (cycle_id, user_id, is_chairman) VALUES
      ('${CYCLE}', '${U.emp}', false), ('${CYCLE}', '${U.emp2}', false), ('${CYCLE}', '${U.emp3}', false),
      ('${CYCLE}', '${U.chair}', true);
    INSERT INTO public.pms_grievance_members (cycle_id, user_id) VALUES ('${CYCLE}', '${U.grc}');
    INSERT INTO public.pms_reports (id, cycle_id, scientist_id, status, committee_id)
      VALUES ('${REPORT}', '${CYCLE}', '${U.sci}', 'UNDER_GRIEVANCE_REVIEW', '${COMMITTEE}');
    INSERT INTO public.pms_representations (id, report_id, scientist_id, grounds)
      VALUES ('${REP}', '${REPORT}', '${U.sci}', 'The score ignores two patents filed this year.');
  `);
}, 180000);

afterAll(async () => { await db?.close(); });

describe('late draft and condonation (D1)', () => {
  it('a late draft can be created, cannot be submitted, and can be after the Director condones', async () => {
    const id = await as(db, U.outsider, async tx => (await q(tx,
      `INSERT INTO pms_reports (cycle_id, scientist_id, period_from, period_to) VALUES ($1, $2, $3, $4) RETURNING id`,
      [CYCLE, U.outsider, `${Y - 1}-04-01`, `${Y}-03-31`]))[0].id as string);
    await expect(as(db, U.outsider, tx => q(tx, `SELECT public.pms_submit_report($1)`, [id])))
      .rejects.toThrow(/deadline \(May 15\) has passed/);
    await as(db, U.dir, tx => q(tx, `SELECT public.pms_condone_delay($1, $2, $3)`,
      [id, `${Y}-06-10`, 'Field work in a remote site through May.']));
    await as(db, U.outsider, tx => q(tx, `SELECT public.pms_submit_report($1)`, [id]));
    expect((await q(db, `SELECT status FROM pms_reports WHERE id = $1`, [id]))[0].status).toBe('SUBMITTED');
  });
});

describe('signed Part III scan (D4)', () => {
  const put = (user: string, name: string) => as(db, user, tx =>
    q(tx, `INSERT INTO storage.objects (bucket_id, name) VALUES ('annexures', $1)`, [name]));

  it('the Reporting Officer may upload <report>/panel_scan_*', async () => {
    await expect(put(U.ro, `${REPORT}/panel_scan_1.pdf`)).resolves.toBeDefined();
  });
  it('another committee member may not, nor may the RO write other names', async () => {
    await expect(put(U.ecm, `${REPORT}/panel_scan_2.pdf`)).rejects.toThrow(/row-level security/);
    await expect(put(U.ro, `${REPORT}/other.pdf`)).rejects.toThrow(/row-level security/);
  });
  it('the annexures bucket caps files at 10 MB', async () => {
    expect((await q(db, `SELECT file_size_limit FROM storage.buckets WHERE id = 'annexures'`))[0].file_size_limit)
      .toBe(10 * 1024 * 1024);
  });
});

describe('Empowered Committee chairman (D5)', () => {
  const valid = async () => (await q(db, `SELECT public.pms_empowered_committee_valid($1) AS v`, [CYCLE]))[0].v;

  it('is invalid while the chairman lacks the Director role, valid once they hold it', async () => {
    expect(await valid()).toBe(false);
    await db.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'Director')`, [U.chair]);
    expect(await valid()).toBe(true);
  });
});

describe('observations and mala-fide on a representation (D5)', () => {
  const observe = (user: string, body = 'The panel did weigh the patents under Section II.') =>
    as(db, user, tx => q(tx, `SELECT public.pms_add_representation_observation($1, $2) AS slot`, [REP, body]));
  const rep = async () => (await q(db, `SELECT * FROM pms_representations WHERE id = $1`, [REP]))[0];

  it('EC and Empowered members write their own slot; others cannot', async () => {
    expect((await observe(U.ecm))[0].slot).toBe('EC');
    expect((await observe(U.emp))[0].slot).toBe('EMPOWERED');
    await expect(observe(U.outsider)).rejects.toThrow(/Only the Evaluation or Empowered Committee/);
    const r = await rep();
    expect(r.ec_observation).toMatch(/patents/);
    expect(r.empowered_observation).toMatch(/patents/);
  });

  it('committee members can read the representation they answer', async () => {
    const seen = await as(db, U.ecm, tx => q(tx, `SELECT 1 FROM pms_representations WHERE id = $1`, [REP]));
    expect(seen).toHaveLength(1);
  });

  it('mala-fide needs reasons; with reasons it is recorded', async () => {
    const resolve = (malaFide: boolean, reasons: string | null) => as(db, U.grc, tx => q(tx,
      `SELECT public.pms_resolve_representation($1, $2, NULL, NULL, NULL, NULL, $3, $4)`,
      [REPORT, 'Upheld after hearing both committees.', malaFide, reasons]));
    await expect(resolve(true, null)).rejects.toThrow(/mala-fide finding needs reasons/);
    await resolve(true, 'The representation repeats a settled claim to delay the cycle.');
    const r = await rep();
    expect(r.status).toBe('RESOLVED');
    expect(r.mala_fide).toBe(true);
    expect(r.mala_fide_reasons).toMatch(/settled claim/);
  });
});
