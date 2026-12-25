// @vitest-environment node
// Priority ranking 2026-12-25, items 3, 4, 5, 7 and 8 (20261225000001–04).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `7e250000-0000-0000-0000-0000000000${n}`;
const U = { master: u('01'), hr: u('02'), hod: u('03'), hod2: u('04'), pi: u('05'), pme: u('06'), jrf: u('07') } as const;

let db: PGlite;
const q = async <T,>(sql: string, args: unknown[] = []) => (await db.query<T>(sql, args)).rows;
const call = <T,>(uid: string, sql: string, args: unknown[] = []) =>
  as(db, uid, async tx => (await tx.query<T>(sql, args)).rows);

beforeAll(async () => {
  db = await migratedDb();
  const users = Object.values(U).map(id => `('${id}', '${id.slice(-2)}@p.local')`).join(', ');
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${users};
    DELETE FROM public.user_roles;
    INSERT INTO public.divisions ("divCode", "divName") VALUES ('D1', 'Materials'), ('D2', 'Energy') ON CONFLICT DO NOTHING;
    INSERT INTO public.user_roles (user_id, role, division_code) VALUES
      ('${U.master}', 'MasterAdmin', NULL), ('${U.hr}', 'HRAdmin', NULL), ('${U.hod}', 'HOD', 'D1'),
      ('${U.hod2}', 'HOD', 'D2'), ('${U.pi}', 'Scientist', 'D1'), ('${U.pme}', 'PME', NULL), ('${U.jrf}', 'ProjectStaff', NULL);
    UPDATE public.user_profiles p SET active_role = (SELECT role FROM public.user_roles r WHERE r.user_id = p.user_id LIMIT 1);
    INSERT INTO public.staff ("ID", "Name", "Division", user_id, "DOB") VALUES
      ('PR-PI', 'Pia Investigator', 'D1', '${U.pi}', to_char(public.ist_today() - interval '60 years' + interval '3 months', 'YYYY-MM-DD'));
    INSERT INTO public.projects ("ProjectID", "ProjectNo", "ProjectName", "DivisionCode", pi_staff_id) VALUES ('PR-P1', 'PR-1', 'Foam', 'D1', 'PR-PI');
    UPDATE public.projects SET stage = 'ACTIVE' WHERE "ProjectID" = 'PR-P1';
    INSERT INTO public.contract_staff (id, "Name", "Designation", "Division", "ContractEndDate") VALUES
      ('C-150', 'Chitra', 'Project Associate', 'D1', to_char(public.ist_today() + 150, 'YYYY-MM-DD')),
      ('C-120', 'Dev', 'Driver', 'D2', to_char(public.ist_today() + 120, 'YYYY-MM-DD')),
      ('C-30',  'Esha', 'Project Associate', 'D1', to_char(public.ist_today() + 30, 'YYYY-MM-DD')),
      ('C-300', 'Farid', 'Project Associate', 'D1', to_char(public.ist_today() + 300, 'YYYY-MM-DD'));
    INSERT INTO public.project_staff_persons (id, name, user_id) VALUES ('${u('a1')}', 'Gita', '${U.jrf}'), ('${u('a2')}', 'Hari', NULL);
    INSERT INTO public.project_engagements (id, person_id, project_id, position_code, from_on, to_on) VALUES
      ('${u('e1')}', '${u('a1')}', 'PR-P1', 'JRF', public.ist_today() - 200, public.ist_today() + 100),
      ('${u('e2')}', '${u('a2')}', 'PR-P1', 'JRF', public.ist_today() - 200, public.ist_today() + 100),
      ('${u('e3')}', '${u('a2')}', 'PR-P1', 'JRF', public.ist_today() + 101, public.ist_today() + 400);
    INSERT INTO public.vacancy_advertisements (id, title, advt_no, status, closing_date) VALUES
      ('A1', 'Associates', 'ADV-7', 'Published', public.ist_today() + 10),
      ('A2', 'Old round', 'ADV-6', 'Published', public.ist_today() - 10);
    INSERT INTO public.vacancy_posts (id, advertisement_id, designation, status) VALUES
      ('V1', 'A1', ' project associate', 'Open'), ('V2', 'A2', 'Project Associate', 'Open'), ('V3', 'A1', 'JRF', 'Open');
  `);
}, 180000);

afterAll(async () => { await db?.close(); });

describe('notice report', () => {
  it('stamps the rule version and counts what readers dismiss', async () => {
    const add = (key: string) => db.query(
      `INSERT INTO notifications (user_id, kind, title, dedupe_key) VALUES ($1, 'demo-rule', 't', $2)`, [U.pi, key]);
    await add('a'); await add('b');
    await db.exec(`INSERT INTO notification_rules (kind, version) VALUES ('demo-rule', 2)`);
    await add('c');
    await call(U.pi, `UPDATE notifications SET status = 'dismissed' WHERE dedupe_key = 'a'`);
    const rows = await call<{ rule_version: number; sent: number; dismissed: number; dismiss_pct: string }>(
      U.master, `SELECT rule_version, sent, dismissed, dismiss_pct FROM notification_rule_report() WHERE kind = 'demo-rule' ORDER BY 1`);
    expect(rows.map(r => ({ ...r, dismiss_pct: Number(r.dismiss_pct) }))).toEqual([
      { rule_version: 1, sent: 2, dismissed: 1, dismiss_pct: 50 },
      { rule_version: 2, sent: 1, dismissed: 0, dismiss_pct: 0 },
    ]);
  });

  it('is closed to everyone but platform admins, and a reader cannot restamp a notice', async () => {
    await expect(call(U.pi, `SELECT * FROM notification_rule_report()`)).rejects.toThrow(/platform admin/);
    await expect(call(U.pi, `UPDATE notifications SET rule_version = 9`)).rejects.toThrow(/permission denied/);
    expect(await call(U.pi, `SELECT * FROM notification_rules`)).toEqual([]);
  });
});

describe('quiet digest', () => {
  const digest = async () => {
    await db.exec(`DELETE FROM notifications WHERE kind = 'metric-digest'`);
    await db.query(`SELECT metric_digest_run()`);
    return (await q<{ title: string; severity: string; body: string; rule_version: number }>(
      `SELECT title, severity, body, rule_version FROM notifications WHERE kind = 'metric-digest' AND user_id = $1`, [U.master]))[0];
  };
  const history = (sql: string, months: number) => db.exec(`
    DELETE FROM metric_snapshots WHERE metric_key = 'staff_headcount';
    INSERT INTO metric_snapshots (metric_key, scope, as_on, value)
    SELECT 'staff_headcount', '{}', (date_trunc('month', public.ist_today()) - make_interval(months => i))::date, ${sql}
      FROM generate_series(1, ${months}) i`);

  it('says the history is too short below 12 months', async () => {
    await history('500', 11);
    const d = await digest();
    expect(d.body).toMatch(/^History too short to judge: .*Staff 1\b/);
    expect(d).toMatchObject({ severity: 'info', title: 'Weekly numbers', rule_version: 2 });
  });

  it('keeps a number quiet inside its usual range', async () => {
    await history('1 + i % 2', 12);   // 1,2,1,2: a move of 1 is normal
    const d = await digest();
    expect(d.body).toMatch(/Within normal range: Staff 1\b/);
    expect(d.severity).toBe('info');
  });

  it('puts a number outside its range first, and says which way', async () => {
    await history('100 + i % 2', 12);
    const d = await digest();
    expect(d.body).toMatch(/^Outside normal range: Staff 1 \(low\)/);
    expect(d).toMatchObject({ severity: 'warning', title: 'Weekly numbers · 1 to look at' });
  });
});

describe('milestone dates', () => {
  const dates = (id: string) => q<{ d: string; source: string; reason: string }>(
    `SELECT forecast_date::text d, source, reason FROM project_milestone_forecasts WHERE milestone_id = $1 ORDER BY created_at`, [id]);
  const target = async (id: string) => (await q<{ d: string }>(`SELECT target_date::text d FROM project_milestones WHERE id = $1`, [id]))[0].d;

  it('team moves a proposal, forecasts an agreed date, and PME moves the agreed date', async () => {
    await call(U.pi, `SELECT project_milestone_add('PR-P1', 'Pilot run', '2027-03-01')`);
    const { id } = (await q<{ id: string }>(`SELECT id FROM project_milestones WHERE title = 'Pilot run'`))[0];
    const move = async (uid: string, on: string, why: string) =>
      (await call<{ r: string }>(uid, `SELECT project_milestone_set_date($1, $2, $3) r`, [id, on, why]))[0].r;

    expect(await move(U.pi, '2027-04-01', 'Furnace late')).toBe('TARGET');
    await call(U.pme, `SELECT project_milestone_decide($1, 'ACCEPT', '')`, [id]);
    expect(await move(U.pi, '2027-06-01', 'Supplier slipped')).toBe('FORECAST');
    expect(await target(id)).toBe('2027-04-01');
    expect(await move(U.pme, '2027-06-15', 'Agreed at review')).toBe('TARGET');
    expect(await target(id)).toBe('2027-06-15');
    expect(await dates(id)).toEqual([
      { d: '2027-03-01', source: 'BASELINE', reason: '' },
      { d: '2027-04-01', source: 'TARGET', reason: 'Furnace late' },
      { d: '2027-06-01', source: 'FORECAST', reason: 'Supplier slipped' },
      { d: '2027-06-15', source: 'TARGET', reason: 'Agreed at review' },
    ]);
    await expect(move(U.pme, '2027-07-01', ' ')).rejects.toThrow(/say why/);
    await expect(move(U.hod2, '2027-07-01', 'x')).rejects.toThrow(/Only PME or the project team/);
    await expect(call(U.pi, `DELETE FROM project_milestone_forecasts`)).rejects.toThrow(/permission denied/);
  });

  it('an unknown milestone is refused', async () => {
    await expect(call(U.hr, `SELECT project_milestone_set_date($1, '2027-01-01', 'x')`, [u('99')])).rejects.toThrow(/Only PME/);
  });
});

describe('contract notice at 180 days', () => {
  it('tells HR, MasterAdmin and that division head once, with live matching posts', async () => {
    await db.query(`SELECT contract_notice_sweep()`);
    const rows = await q<{ user_id: string; title: string; body: string }>(
      `SELECT user_id, title, body FROM notifications WHERE kind = 'contract-notice' ORDER BY title, user_id`);
    const forPerson = (name: string) => rows.filter(r => r.title.endsWith(name));
    expect(forPerson('Chitra').map(r => r.user_id)).toEqual([U.master, U.hr, U.hod]);
    expect(forPerson('Dev').map(r => r.user_id)).toEqual([U.master, U.hr, U.hod2]);
    expect(forPerson('Gita').map(r => r.user_id)).toEqual([U.master, U.hr]);
    expect(rows.filter(r => r.user_id === U.jrf)).toEqual([
      expect.objectContaining({ title: 'Your engagement ends in 100 days', body: expect.stringMatching(/Open posts: ADV-7$/) }),
    ]);
    // Hari has a later engagement; Esha is inside 60 days; Farid is past 180.
    expect(rows).toHaveLength(9);
    expect(forPerson('Chitra')[0].body).toMatch(/Open posts: ADV-7$/);
    expect(forPerson('Dev')[0].body).toMatch(/No open post/);
    expect((await q<{ n: number }>(`SELECT contract_notice_sweep() n`))[0].n).toBe(0);
    await expect(call(U.hr, `SELECT contract_notice_sweep()`)).rejects.toThrow(/permission denied/);
  });
});

describe('leavers', () => {
  interface Row { ref: string; items: number | null; no_dues: string; desks_pending: string[] }
  const list = (uid: string) => call<Row>(uid, `SELECT ref, items, no_dues, desks_pending FROM leavers(6)`);

  it('puts retirements and contract ends on one list, with no-dues progress', async () => {
    expect((await list(U.hr)).map(r => r.ref)).toEqual(['contract:C-30', 'staff:PR-PI', `engagement:${u('e1')}`, 'contract:C-120', 'contract:C-150']);
    const pi = async () => (await list(U.hr)).find(r => r.ref === 'staff:PR-PI')!;
    expect(await pi()).toMatchObject({ items: 1, no_dues: 'NOT_STARTED', desks_pending: [] });
    await db.exec(`INSERT INTO no_dues_clearances (applicant_user_id, library_ok, it_ok) VALUES ('${U.pi}', true, true)`);
    expect(await pi()).toMatchObject({ no_dues: 'IN_PROGRESS', desks_pending: ['Stores', 'Accounts', 'Hostel', 'Division'] });
  });

  it('a contract or project person shows unknown holdings, never zero', async () => {
    expect((await list(U.hr)).find(r => r.ref.startsWith('engagement:'))).toMatchObject({ items: null, no_dues: 'NOT_STARTED' });
    expect((await list(U.hr)).find(r => r.ref === 'contract:C-30')).toMatchObject({ items: null, no_dues: 'NO_LOGIN' });
  });

  it('a division head sees only the own division', async () => {
    expect((await list(U.hod2)).map(r => r.ref)).toEqual(['contract:C-120']);
  });
});
