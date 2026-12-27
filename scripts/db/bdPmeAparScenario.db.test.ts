// @vitest-environment node
// Runs the whole made-up story (scripts/demo/bdPmeAparScenario.ts) through the
// real RPCs and checks every number against EXPECTED, worked out by hand.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';
import {
  CONSULT, CYCLE, DIV, EXPECTED, GRANT, PEOPLE, runApars, runBusiness, runProjects, seedPeople, type Driver, type Who,
} from '../demo/bdPmeAparScenario';

type Row = Record<string, unknown>;
const WHO = Object.keys(PEOPLE) as Who[];
const U = Object.fromEntries(WHO.map((w, i) => [w, `de100000-0000-4000-8000-0000000000${String(i + 10)}`])) as Record<Who, string>;

let db: PGlite;
let uc: Awaited<ReturnType<typeof runProjects>>;
let bd: Awaited<ReturnType<typeof runBusiness>>;
let apar: Awaited<ReturnType<typeof runApars>>;

const insertSql = (table: string, row: Row) => {
  const cols = Object.keys(row);
  return `INSERT INTO public.${table} (${cols.map(c => `"${c}"`).join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`;
};
const driver: Driver = {
  async admin(table, rows) { for (const r of rows) await db.query(insertSql(table, r), Object.values(r)); },
  rpc: (who, fn, args) => as(db, U[who], async tx => {
    const names = Object.keys(args);
    const res = await tx.query<{ v: unknown }>(`SELECT public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) AS v`, Object.values(args));
    return res.rows[0]?.v;
  }).catch(e => { throw new Error(`${who} ${fn}: ${(e as Error).message}`); }),
  insert: (who, table, row) => as(db, U[who], async tx =>
    (await tx.query<{ id: string }>(`${insertSql(table, row)} RETURNING id`, Object.values(row))).rows[0].id),
};
const one = async (sql: string, args: unknown[] = []) => (await db.query<Row>(sql, args)).rows[0];
const n = (r: Row, k: string) => Number(r[k]);

beforeAll(async () => {
  db = await migratedDb();
  for (const w of WHO) {
    await db.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2)`, [U[w], PEOPLE[w].email]);
    await db.query(`DELETE FROM public.user_roles WHERE user_id = $1`, [U[w]]);
    await db.query(`INSERT INTO public.user_roles (user_id, role, division_code) VALUES ($1, $2, $3)`, [U[w], PEOPLE[w].role, PEOPLE[w].staffId ? DIV : null]);
    await db.query(`UPDATE public.user_profiles SET active_role = $2 WHERE user_id = $1`, [U[w], PEOPLE[w].role]);
  }
  await seedPeople(driver, U);
  uc = await runProjects(driver);
  bd = await runBusiness(driver);
  apar = await runApars(driver);
}, 240000);

afterAll(async () => { await db?.close(); });

describe('project money', () => {
  it.each([['grant', GRANT], ['consult', CONSULT]] as const)('%s: sanction, money in and money out', async (key, id) => {
    const r = await one(`SELECT (SELECT sum(amount) FROM project_budget_lines WHERE project_id = $1) AS sanctioned,
      (SELECT sum(amount) FROM project_fund_receipts WHERE project_id = $1) AS received,
      (SELECT sum(amount) FROM project_expenditure WHERE project_id = $1) AS spent`, [id]);
    expect([n(r, 'sanctioned'), n(r, 'received'), n(r, 'spent')]).toEqual([EXPECTED[key].sanctioned, EXPECTED[key].received, EXPECTED[key].spent]);
  });

  it('counts only the unpaid part of open orders as promised', async () => {
    const r = await one(`SELECT sum(committed_amount - settled_amount) AS open FROM project_commitments WHERE project_id = $1 AND status NOT IN ('SETTLED', 'CANCELLED')`, [GRANT]);
    expect(n(r, 'open')).toBe(EXPECTED.grant.promised);
  });

  it('refuses money entries from anyone but PME', async () => {
    for (const who of ['ro', 'fin', 'bd'] as const) {
      await expect(driver.rpc(who, 'project_record_expenditure', { p_project_id: GRANT, p_fiscal_year: '2026-27', p_period: 'Q3', p_head: 'CONSUMABLES', p_amount: 1, p_document_id: null })).rejects.toThrow(/Only PME/);
    }
  });

  it('first year use certificate', async () => {
    const r = await one(`SELECT * FROM project_uc_se WHERE id = $1`, [uc.uc2526]);
    const e = EXPECTED.uc2526;
    expect([n(r, 'opening_balance'), n(r, 'grants_received'), n(r, 'interest_earned'), n(r, 'expenditure'), n(r, 'closing_balance')]).toEqual([e.opening, e.grants, e.interest, e.spent, e.closing]);
    expect(r.status).toBe('SENT_TO_SPONSOR');
  });
});

describe('business development money', () => {
  it.each(['cnp', 'tsp'] as const)('%s cost sheet', async key => {
    const r = await one(`SELECT * FROM bd_service_requests WHERE id = $1`, [bd[key]]);
    const e = EXPECTED[key];
    expect([n(r, 'direct_cost_inr'), n(r, 'overhead_inr'), n(r, 'subtotal_inr'), n(r, 'gst_inr'), n(r, 'total_inr')]).toEqual([e.direct, e.overhead, e.subtotal, e.gst, e.total]);
  });

  it('shares the licence fee and the consultancy fee', async () => {
    const l = await one(`SELECT * FROM bd_revenue_distributions WHERE id = $1`, [bd.licence]);
    expect([n(l, 'lab_share_inr'), n(l, 'csir_hq_share_inr'), n(l, 'team_pool_inr'), l.status]).toEqual([EXPECTED.licence.lab, EXPECTED.licence.hq, EXPECTED.licence.team, 'DISBURSED']);
    const people = await db.query<Row>(`SELECT amount_inr FROM bd_revenue_beneficiaries WHERE distribution_id = $1 ORDER BY amount_inr DESC`, [bd.licence]);
    expect(people.rows.map(r => n(r, 'amount_inr'))).toEqual(EXPECTED.licence.people);
    const c = await one(`SELECT * FROM bd_revenue_distributions WHERE id = $1`, [bd.consultancy]);
    const e = EXPECTED.consultancySplit;
    expect([n(c, 'distributable_inr'), n(c, 'lab_share_inr'), n(c, 'csir_hq_share_inr'), n(c, 'team_pool_inr')]).toEqual([e.distributable, e.lab, e.hq, e.team]);
  });

  it('analytics: quotes, pipeline and the waiting lists', async () => {
    const s = await driver.rpc('fin', 'bd_ecf_summary', { p_fy: '2026-27' }) as Row;
    expect(s).toMatchObject({
      service_quoted_inr: EXPECTED.tsp.total, service_received_inr: EXPECTED.cnp.total, licensing_pipeline_inr: EXPECTED.licencePipeline,
      grant_receipts_fy_inr: 2_100_000, revenue_distributed_fy_inr: 575_000, revenue_pending_approvals: 1, pending_uc_finance: 1,
      pending_service_payments: 1, pending_milestone_receipts: 1, open_idfs: 1,
    });
  });

  it('the invention that was filed is now in the patent list', async () => {
    const r = await one(`SELECT * FROM ip_intelligence WHERE id = $1`, [bd.patent]);
    expect(r).toMatchObject({ title: 'Demo panel casting method', project_id: GRANT });
  });
});

describe('APAR marks for Groups III, II and I', () => {
  it.each(['g3', 'g2', 'g1'] as const)('%s ends finalized with the expected marks', async key => {
    const r = await one(`SELECT * FROM apar_reports WHERE id = $1`, [apar[key]]);
    const e = EXPECTED.apar[key];
    expect([r.status, n(r, 'ro_total_100'), n(r, 'revo_total_100'), n(r, 'final_total_100'), r.final_grade_code]).toEqual(['FINALIZED', e.ro, e.revo, e.final, e.grade]);
    expect([n(r, 'final_performance_marks_75'), n(r, 'final_behavioral_marks_25')]).toEqual([e.perf, e.beh]);
  });

  it('only the named officer can mark, and nothing changes after it is final', async () => {
    await expect(driver.rpc('ro2', 'apar_ro_save', { p_report_id: apar.g3, p_payload: {}, p_submit: false })).rejects.toThrow();
    await expect(driver.rpc('revo', 'apar_revo_save', { p_report_id: apar.g3, p_payload: {}, p_submit: false })).rejects.toThrow(/SUBMITTED_TO_REVO/);
    await expect(driver.rpc('dir', 'apar_head_decide', { p_report_id: apar.g3, p_remarks: 'again' })).rejects.toThrow(/not awaiting/);
  });

  it('one employee cannot open the APAR of another', async () => {
    await expect(driver.rpc('emp1', 'apar_get_report_bundle', { p_report_id: apar.g3 })).rejects.toThrow(/Not authorized/);
  });
});

// Each check states the RIGHT behaviour. Fixed by 20261228000002 and 20261228000003.
describe('faults found on 2026-12-27', () => {
  it('F1 money spent shows on a project that was added directly', async () => {
    const r = await one(`SELECT "UtilizedAmount" AS v FROM projects WHERE "ProjectID" = $1`, [GRANT]);
    expect(n(r, 'v')).toBe(EXPECTED.grant.spent);
  });
  it('F2 the yearly total holds only that year', async () => {
    const s = await driver.rpc('fin', 'bd_ecf_summary', { p_fy: '2026-27' }) as Row;
    expect(n(s, 'total_ecf_received_inr')).toBe(EXPECTED.ecf2627);
  });
  it('F3 the next use certificate opens with last year\'s closing balance', async () => {
    const r = await one(`SELECT * FROM project_uc_se WHERE id = $1`, [uc.uc2627]);
    expect([n(r, 'opening_balance'), n(r, 'closing_balance')]).toEqual([EXPECTED.uc2627.opening, EXPECTED.uc2627.closing]);
  });
  it('F4 the two parts add up to the final mark after the Director changes it', async () => {
    const r = await one(`SELECT * FROM apar_reports WHERE id = $1`, [apar.g1]);
    const e = EXPECTED.apar.g1;
    expect([n(r, 'final_performance_marks_75'), n(r, 'final_behavioral_marks_25')]).toEqual([e.perf, e.beh]);
  });

  describe('a second cycle, still open', () => {
    const C2 = CYCLE.replace(/1$/, '2');
    let rep: string;
    beforeAll(async () => {
      await db.query(`INSERT INTO appraisal_cycles (id, name, start_date, end_date, status) VALUES ($1, 'second', '2024-04-01', '2025-03-31', 'CLOSED')`, [C2]);
      await driver.rpc('hr', 'apar_mapping_save', { p_cycle_id: C2, p_staff_id: 'DEMO-G1', p_cadre_group: 'GROUP_I', p_revo_staff_id: null, p_ro_staff_ids: ['DEMO-RO'] });
      rep = String(await driver.rpc('emp1', 'apar_report_create_or_get', { p_cycle_id: C2 }));
      await driver.rpc('emp1', 'apar_report_submit', { p_report_id: rep });
      const scores = Object.fromEntries(['intelligence', 'creativity_motivation', 'teamwork', 'responsibility', 'punctuality'].map(k => [k, { marks: 3 }]));
      await driver.rpc('ro', 'apar_ro_save', { p_report_id: rep, p_submit: true, p_payload: { grade_code: 'GOOD', behavioral_scores: scores } });
    });

    it('F5 the employee cannot read marks before they are given to them', async () => {
      const seen = await as(db, U.emp1, tx => tx.query<Row>(`SELECT ro_total_100, ro_grade_code FROM apar_reports WHERE id = $1`, [rep]));
      expect(seen.rows.map(r => r.ro_total_100).filter(v => v !== null)).toEqual([]);
    });
    it('F6 HR can add the missing Reviewing Officer after the first marking', async () => {
      await driver.rpc('hr', 'apar_mapping_save', { p_cycle_id: C2, p_staff_id: 'DEMO-G1', p_cadre_group: 'GROUP_I', p_revo_staff_id: 'DEMO-REVO', p_ro_staff_ids: ['DEMO-RO'] });
      await driver.rpc('revo', 'apar_revo_save', { p_report_id: rep, p_submit: false, p_payload: { grade_code: 'GOOD' } });
    });
  });

  it('F7 the Director cannot give more than 100 marks', async () => {
    await db.query(`UPDATE apar_reports SET status = 'HEAD_OF_LAB_REVIEW' WHERE id = $1`, [apar.g3]);
    try {
      await expect(driver.rpc('dir', 'apar_head_decide', { p_report_id: apar.g3, p_remarks: 'test', p_final_grade_code: 'POOR', p_final_total_100: 150 })).rejects.toThrow();
    } finally {
      await db.query(`UPDATE apar_reports SET status = 'FINALIZED', final_total_100 = 88.5, final_grade_code = 'EXCELLENT' WHERE id = $1`, [apar.g3]);
    }
  });
  it('F8 staff cannot open the signed APAR scan of another person', async () => {
    await db.query(`INSERT INTO storage.objects (bucket_id, name) VALUES ('apar-documents', $1)`, [`${apar.g3}/scan.pdf`]);
    const seen = await as(db, U.emp1, tx => tx.query(`SELECT name FROM storage.objects WHERE bucket_id = 'apar-documents'`));
    expect(seen.rows).toHaveLength(0);
  });
  it('F9 hidden behaviour marks cannot be worked out from the other marks', async () => {
    const b = await driver.rpc('emp2', 'apar_get_report_bundle', { p_report_id: apar.g2 }) as { report: Row };
    expect(b.report.final_behavioral_marks_25).toBeNull();
    expect(b.report.final_total_100 !== null && b.report.final_performance_marks_75 !== null).toBe(false);
  });
  it('F10 staff cannot change the invention record of another person', async () => {
    const idf = await one(`SELECT id FROM ip_disclosures WHERE title = 'Demo slag brick mix'`);
    await expect(driver.rpc('emp1', 'ip_disclosure_save', { p_id: idf.id, p_title: 'Changed by a stranger', p_division_code: DIV })).rejects.toThrow();
  });
  it('F11 the cost sheet is locked after the bill is sent', async () => {
    await expect(driver.rpc('bd', 'bd_service_cost_item_save', { p_id: null, p_service_request_id: bd.tsp, p_item_kind: 'OTHER', p_description: 'late extra', p_quantity: 1, p_unit_rate_inr: 100 })).rejects.toThrow();
  });
  it('F12 the same licence fee cannot be shared two times', async () => {
    const m = await one(`SELECT transfer_milestone_id AS id FROM bd_revenue_distributions WHERE id = $1`, [bd.licence]);
    await expect(driver.rpc('bd', 'bd_revenue_distribution_create', { p_source_kind: 'LICENSING', p_fiscal_year: '2026-27', p_gross_receipt_inr: 900_000, p_transfer_milestone_id: m.id })).rejects.toThrow();
  });
  it('F13 staff outside business development cannot read clients and money shares', async () => {
    const seen = await as(db, U.emp1, async tx => {
      const count = async (t: string) => (await tx.query(`SELECT 1 FROM ${t}`)).rows.length;
      return { contacts: await count('bd_contacts'), services: await count('bd_service_requests'), shares: await count('bd_revenue_beneficiaries'), inventions: await count('ip_disclosures') };
    });
    expect(seen).toEqual({ contacts: 0, services: 0, shares: 0, inventions: 0 });
  });
  it('F14 a draft MoU is not counted as active', async () => {
    const id = await driver.rpc('bd', 'bd_mou_save', { p_id: null, p_partner_name: 'Draft Co', p_partner_type: 'Industry', p_division_code: DIV });
    const r = await one(`SELECT workflow_status, status FROM mous WHERE id = $1`, [id]);
    expect(r).toEqual({ workflow_status: 'DRAFT', status: expect.not.stringMatching(/^Active$/) });
  });
  it('F15 a job cannot jump from new to paid', async () => {
    const id = await driver.rpc('bd', 'bd_service_request_save', { p_id: null, p_service_kind: 'TSP', p_title: 'jump', p_client_name: 'X', p_division_code: DIV });
    await expect(driver.rpc('fin', 'bd_service_transition', { p_service_id: id, p_status: 'PAID', p_paid_amount_inr: 999 })).rejects.toThrow();
  });
  it('F16 the old PI loses access when the PI changes', async () => {
    await driver.rpc('pme', 'project_update_metadata', { p_project_id: CONSULT, p_patch: { pi_staff_id: 'DEMO-RO' } });
    expect(await driver.rpc('ro2', 'project_caller_is_party', { p_project_id: CONSULT })).toBe(false);
    const sees = async (who: Who) => (await as(db, U[who], tx => tx.query(`SELECT 1 FROM projects WHERE "ProjectID" = $1`, [CONSULT]))).rows.length;
    expect([await sees('ro2'), await sees('ro')]).toEqual([0, 1]);
    expect(await driver.rpc('ro', 'project_caller_is_pi', { p_project_id: CONSULT })).toBe(true);
  });
  it('F17 HR can open the APAR register (officer tables)', async () => {
    const seen = await as(db, U.hr, tx => tx.query(`SELECT staff_id FROM apar_officer_mappings WHERE cycle_id = $1`, [CYCLE]));
    expect(seen.rows).toHaveLength(3);
  });
  it('F18 HR cannot finalize an APAR that the employee has not seen', async () => {
    await db.query(`UPDATE apar_reports SET status = 'REVIEWED_PENDING_DISCLOSURE' WHERE id = $1`, [apar.g2]);
    try {
      await expect(driver.rpc('hr', 'apar_finalize', { p_report_id: apar.g2 })).rejects.toThrow();
    } finally {
      await db.query(`UPDATE apar_reports SET status = 'FINALIZED' WHERE id = $1`, [apar.g2]);
    }
  });

  it('the APAR list hides marks from the employee and shows them to HR', async () => {
    const list = async (who: Who) => new Map((await driver.rpc(who, 'apar_reports_visible', { p_cycle_id: CYCLE }) as Row[]).map(r => [r.id, r]));
    const mine = await list('emp2');
    expect([...mine.keys()]).toEqual([apar.g2]);
    expect(mine.get(apar.g2)).toMatchObject({ status: 'FINALIZED', final_total_100: null, final_performance_marks_75: 67.5, final_behavioral_marks_25: null });
    const all = await list('hr');
    expect(all.size).toBe(3);
    expect(all.get(apar.g2)).toMatchObject({ final_total_100: 87.5, final_behavioral_marks_25: 20 });
    expect((await list('bd')).size).toBe(0);
  });
  it('the people of an APAR can open its signed scan, and only they can add one', async () => {
    const add = (who: Who, name: string) => as(db, U[who], tx => tx.query(`INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ('apar-documents', $1, $2)`, [name, U[who]]));
    const opens = async (who: Who) => (await as(db, U[who], tx => tx.query(`SELECT 1 FROM storage.objects WHERE name = $1`, [`${apar.g3}/scan.pdf`]))).rows.length;
    for (const who of ['emp3', 'ro', 'revo', 'hr'] as const) expect(await opens(who)).toBe(1);
    await add('emp3', `${apar.g3}/own.pdf`);
    await expect(add('emp1', `${apar.g3}/stranger.pdf`)).rejects.toThrow(/row-level security/);
    await db.query(`UPDATE apar_reports SET status = 'SUBMITTED_TO_REVO' WHERE id = $1`, [apar.g3]);
    try {
      expect(await opens('emp3')).toBe(0);
    } finally {
      await db.query(`UPDATE apar_reports SET status = 'FINALIZED' WHERE id = $1`, [apar.g3]);
    }
  });
  it('an officer sees only the mappings that name that officer', async () => {
    const seen = async (who: Who) => (await as(db, U[who], tx => tx.query<Row>(`SELECT staff_id FROM apar_officer_mappings WHERE cycle_id = $1 ORDER BY 1`, [CYCLE]))).rows.map(r => r.staff_id);
    expect(await seen('ro2')).toEqual(['DEMO-G2']);
    expect(await seen('emp1')).toEqual(['DEMO-G1']);
    expect(await seen('bd')).toEqual([]);
  });
  it('the figure of an Excel project that was not brought in stays as it is', async () => {
    await db.query(`INSERT INTO projects ("ProjectID", "ProjectNo", "ProjectName", "UtilizedAmount", stage) VALUES ('XL-1', 'XL-1', 'From Excel', '12.5', 'ACTIVE')`);
    await db.query(`INSERT INTO project_expenditure (project_id, fiscal_year, period, head, amount, recorded_by) VALUES ('XL-1', '2026-27', 'Q1', 'CONSUMABLES', 100, $1)`, [U.pme]);
    expect((await one(`SELECT "UtilizedAmount" AS v FROM projects WHERE "ProjectID" = 'XL-1'`)).v).toBe('12.5');
  });
  it('no mark given to the employee gives away the behaviour marks', async () => {
    const b = await driver.rpc('emp1', 'apar_get_report_bundle', { p_report_id: apar.g1 }) as Record<string, Row & Row[]>;
    expect(b.ro_appraisals.map(r => r.total_marks_100)).toEqual([null]);
    expect(b.revo_appraisal.total_marks_100).toBeNull();
    expect(b.representations.map(r => r.revised_total_100)).toEqual([null]);
    expect(b.report).toMatchObject({ final_grade_code: 'VERY_GOOD', final_performance_marks_75: 56.25 });
  });
  it('people named in a record can still read it', async () => {
    const count = async (who: Who, t: string) => (await as(db, U[who], tx => tx.query(`SELECT 1 FROM ${t}`))).rows.length;
    expect(await count('ro2', 'bd_service_requests')).toBeGreaterThan(0); // leads the jobs
    expect(await count('ro', 'ip_disclosures')).toBe(1);
    expect(await count('hr', 'bd_contacts')).toBe(0);
    expect(await count('fin', 'bd_revenue_beneficiaries')).toBeGreaterThan(0);
  });
  it('a sent bill can be taken back and corrected, a paid job cannot move', async () => {
    const move = (who: Who, id: unknown, to: string) => driver.rpc(who, 'bd_service_transition', { p_service_id: id, p_status: to });
    await expect(move('bd', bd.cnp, 'QUOTED')).rejects.toThrow(/cannot be moved/);
    await move('bd', bd.tsp, 'REPORT_DELIVERED');
    await driver.rpc('bd', 'bd_service_cost_item_save', { p_id: null, p_service_request_id: bd.tsp, p_item_kind: 'OTHER', p_description: 'late extra', p_quantity: 1, p_unit_rate_inr: 100 });
    await move('bd', bd.tsp, 'INVOICED');
  });
});
