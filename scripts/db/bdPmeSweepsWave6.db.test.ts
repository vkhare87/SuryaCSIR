// @vitest-environment node
// Covers 20261227000006_bd_pme_sweeps_and_snapshots.sql:
//   - bd_expiry_and_deadline_sweep() (MoU expiry, overdue obligations, annuities, idle deals, overdue milestones)
//   - pme_execution_sweep() (overdue tasks, overdue deliverables, stale UC/SE approvals)
//   - bd_ecf_summary() ECF aggregation
//   - my_decisions() integration for BD, PME, FinanceAdmin and Director
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `9d600000-0000-0000-0000-0000000000${n}`;
const U = {
  bd: u('01'),
  pme: u('02'),
  fin: u('03'),
  dir: u('04'),
  sci: u('05'),
} as const;

let db: PGlite;

beforeAll(async () => {
  db = await migratedDb();
  const users = Object.values(U).map((id) => `('${id}', '${id.slice(-2)}@w6.local')`).join(', ');
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${users};
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role, division_code) VALUES
      ('${U.bd}', 'BD', NULL),
      ('${U.pme}', 'PME', NULL),
      ('${U.fin}', 'FinanceAdmin', NULL),
      ('${U.dir}', 'Director', NULL),
      ('${U.sci}', 'Scientist', 'D1');
    UPDATE public.user_profiles p
       SET active_role = (SELECT role FROM public.user_roles r WHERE r.user_id = p.user_id ORDER BY role LIMIT 1);
    INSERT INTO public.divisions ("divCode", "divName") VALUES ('D1', 'Materials') ON CONFLICT DO NOTHING;
    INSERT INTO public.staff ("ID", "Name", "Division", user_id) VALUES ('W6-SCI', 'Dr. Lead', 'D1', '${U.sci}');
    INSERT INTO public.projects ("ProjectID", "ProjectNo", "ProjectName", "DivisionCode", "PrincipalInvestigator", pi_staff_id, "SanctionedCost")
      VALUES ('W6-PRJ', 'GAP-W6', 'Wave 6 Project', 'D1', 'Dr. Lead', 'W6-SCI', '2500000');
  `);
}, 180000);

afterAll(async () => {
  await db?.close();
});

describe('bd_expiry_and_deadline_sweep()', () => {
  it('blocks non-MasterAdmin callers, updates statuses, sends notifications, and is idempotent', async () => {
    // Non-MasterAdmin blocked
    await expect(
      as(db, U.bd, (tx) => tx.query(`SELECT public.bd_expiry_and_deadline_sweep('2026-12-27')`)),
    ).rejects.toThrow(/permission denied|MasterAdmin/i);

    const mouRes = await db.query<{ id: string }>(
      `INSERT INTO public.mous (partner_name, partner_type, status, valid_until)
       VALUES ('Expiring Corp', 'Industry', 'Active', '2027-01-16') RETURNING id`,
    );
    await db.query(
      `INSERT INTO public.mou_obligations (mou_id, title, due_date, status)
       VALUES ($1, 'Quarterly Report', '2026-12-22', 'OPEN')`,
      [mouRes.rows[0].id],
    );

    await db.exec(`
      INSERT INTO public.ip_intelligence (id, title, type, status, filing_date, division_code)
      VALUES ('IP-W6-1', 'Wave 6 Patent', 'Patent', 'Granted', '2022-01-01', 'D1');
      INSERT INTO public.ip_annuities (ip_id, jurisdiction, annuity_year, due_date, fee_inr, status)
      VALUES ('IP-W6-1', 'IN', 4, '2027-01-16', 12000, 'UPCOMING');
    `);

    await db.exec(`
      INSERT INTO public.outside_threads (partner_name, partner_type, division_code, last_contact_on, status)
      VALUES ('Idle Co', 'Industry', 'D1', '2026-11-27', 'OPEN');
    `);

    const ttRes = await db.query<{ id: string }>(
      `INSERT INTO public.tech_transfers (technology_title, licensee, status, division_code)
       VALUES ('W6 Coating', 'Acme Labs', 'Signed', 'D1') RETURNING id`,
    );
    await db.query(
      `INSERT INTO public.bd_transfer_milestones (transfer_id, milestone_kind, title, due_date, expected_amount_inr, status)
       VALUES ($1, 'ROYALTY', 'Annual Royalty', '2026-12-17', 250000, 'DUE')`,
      [ttRes.rows[0].id],
    );

    const first = await db.query<{ n: number }>(`SELECT public.bd_expiry_and_deadline_sweep('2026-12-27') AS n`);
    expect(first.rows[0].n).toBeGreaterThan(0);

    const ob = await db.query<{ status: string }>(`SELECT status FROM public.mou_obligations WHERE mou_id = $1`, [mouRes.rows[0].id]);
    expect(ob.rows[0].status).toBe('OVERDUE');

    const ann = await db.query<{ status: string }>(`SELECT status FROM public.ip_annuities WHERE ip_id = 'IP-W6-1'`);
    expect(ann.rows[0].status).toBe('DUE');

    const ms = await db.query<{ status: string }>(`SELECT status FROM public.bd_transfer_milestones WHERE transfer_id = $1`, [ttRes.rows[0].id]);
    expect(ms.rows[0].status).toBe('OVERDUE');

    const second = await db.query<{ n: number }>(`SELECT public.bd_expiry_and_deadline_sweep('2026-12-27') AS n`);
    expect(second.rows[0].n).toBe(0);
  });
});

describe('pme_execution_sweep()', () => {
  it('notifies PME, assignee/PI, and FinanceAdmin on overdue items and stale UC/SE idempotently', async () => {
    await db.exec(`
      INSERT INTO public.project_tasks (project_id, title, assignee_staff_id, status, due_date)
      VALUES ('W6-PRJ', 'Prepare samples', 'W6-SCI', 'IN_PROGRESS', '2026-12-15');
      INSERT INTO public.project_deliverables (project_id, title, status, due_date)
      VALUES ('W6-PRJ', 'Interim Report', 'DRAFT', '2026-12-10');
      INSERT INTO public.project_uc_se (project_id, fiscal_year, kind, status, created_at)
      VALUES ('W6-PRJ', '2026-27', 'GFR_12A', 'PME_VERIFIED', '2026-12-01T00:00:00Z');
    `);

    const first = await db.query<{ n: number }>(`SELECT public.pme_execution_sweep('2026-12-27') AS n`);
    expect(first.rows[0].n).toBeGreaterThanOrEqual(5);

    const finNotif = await db.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM public.notifications WHERE user_id = $1 AND kind = 'pme-uc-pending'`,
      [U.fin],
    );
    expect(Number(finNotif.rows[0].c)).toBe(1);

    const second = await db.query<{ n: number }>(`SELECT public.pme_execution_sweep('2026-12-27') AS n`);
    expect(second.rows[0].n).toBe(0);
  });
});

describe('bd_ecf_summary() & my_decisions()', () => {
  it('aggregates ECF totals and surfaces BD / FinanceAdmin decision queues', async () => {
    // Seed paid CNP (100k) + invoiced TSP
    await db.query(`
      INSERT INTO public.bd_service_requests (request_code, service_kind, title, client_name, division_code, status, total_inr, paid_amount_inr)
      VALUES
        ('CNP-W6-0001', 'CNP', 'Paid Consultancy', 'BHEL', 'D1', 'PAID', 100000, 100000),
        ('TSP-W6-0002', 'TSP', 'Invoiced Testing', 'HAL', 'D1', 'INVOICED', 50000, NULL);
    `);
    // Seed received transfer milestone (500k)
    await db.query(`
      INSERT INTO public.bd_transfer_milestones (transfer_id, milestone_kind, title, expected_amount_inr, received_amount_inr, status)
      SELECT id, 'UPFRONT', 'Upfront Fee', 500000, 500000, 'RECEIVED' FROM public.tech_transfers LIMIT 1;
    `);
    // Seed grant receipt FY 2026-27 (400k)
    await db.query(`
      INSERT INTO public.project_fund_receipts (project_id, received_on, fiscal_year, amount, recorded_by)
      VALUES ('W6-PRJ', '2026-06-01', '2026-27', 400000, '${U.fin}');
    `);
    // Seed DRAFT revenue distribution + SUBMITTED IDF
    await db.exec(`
      INSERT INTO public.bd_revenue_distributions (source_kind, fiscal_year, gross_receipt_inr, distributable_inr, rule_snapshot, status)
      VALUES ('LICENSING', '2026-27', 500000, 500000, '{"lab_pct":40,"csir_hq_pct":20,"team_pool_pct":40}'::jsonb, 'DRAFT');
      INSERT INTO public.ip_disclosures (idf_code, title, division_code, ip_kind, status, submitted_by)
      VALUES ('IDF-W6-0001', 'Wave 6 Alloy', 'D1', 'Patent', 'SUBMITTED', '${U.sci}');
    `);
    // Seed pending BD_VETTING proposal review step
    const propRes = await db.query<{ id: string }>(
      `INSERT INTO public.proposals (
         title, pi_user_id, pi_name, created_by, status, track,
         abstract, problem_statement, domain_theme, objectives, expected_outcomes,
         project_category, proposed_start_date, proposed_duration_months,
         division_code, requested_budget, fund_type, sponsor_type, sponsor_name
       ) VALUES (
         'Wave 6 SSP Proposal', '${U.sci}', 'Dr. Lead', '${U.sci}', 'SUBMITTED', 'SSP',
         'a', 'p', 'Materials', 'o', 'e',
         'Sponsored Project', '2027-04-01', 24,
         'D1', 500000, 'External', 'Industry', 'Acme Ltd'
       ) RETURNING id`,
    );
    await db.query(
      `INSERT INTO public.proposal_review_steps (proposal_id, round, seq, kind)
       VALUES ($1, 1, 1, 'BD_VETTING')`,
      [propRes.rows[0].id],
    );

    const ecfRes = await as(db, U.fin, (tx) =>
      tx.query<{ summary: Record<string, unknown> }>(`SELECT public.bd_ecf_summary('2026-27') AS summary`),
    );
    const s = ecfRes.rows[0].summary;
    expect(Number(s.service_received_inr)).toBe(100000);
    expect(Number(s.licensing_received_inr)).toBe(500000);
    expect(Number(s.grant_receipts_fy_inr)).toBe(400000);
    expect(Number(s.total_ecf_received_inr)).toBe(1000000);
    expect(Number(s.pending_uc_finance)).toBe(1);
    expect(Number(s.pending_service_payments)).toBe(1);
    expect(Number(s.open_idfs)).toBe(1);

    const bdDec = await as(db, U.bd, (tx) => tx.query<{ kind: string }>(`SELECT kind FROM public.my_decisions()`));
    const bdKinds = bdDec.rows.map((r) => r.kind);
    expect(bdKinds).toContain('BD_VETTING');
    expect(bdKinds).toContain('REVENUE_BD_VERIFY');
    expect(bdKinds).toContain('IP_DISCLOSURE');

    const finDec = await as(db, U.fin, (tx) => tx.query<{ kind: string }>(`SELECT kind FROM public.my_decisions()`));
    const finKinds = finDec.rows.map((r) => r.kind);
    expect(finKinds).toContain('UC_SE_FINANCE');
    expect(finKinds).toContain('SERVICE_PAYMENT');
  });
});
