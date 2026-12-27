// @vitest-environment node
// Covers 20261227000005_bd_commercialization_ip_revenue.sql:
//   - CNP/TSP service requests, cost sheets (CSIR overhead + GST rules), Finance-gated payment
//   - Tech transfer terms, payment milestones & CSIR revenue-sharing distribution ledger
//   - IP disclosures (IDF -> auto ip_intelligence on FILED), prosecution events & patent annuities
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `9c500000-0000-0000-0000-0000000000${n}`;
const U = {
  bd: u('01'),
  fin: u('02'),
  dir: u('03'),
  sci: u('04'),
} as const;

let db: PGlite;

beforeAll(async () => {
  db = await migratedDb();
  const users = Object.values(U).map((id) => `('${id}', '${id.slice(-2)}@w5.local')`).join(', ');
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${users};
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role, division_code) VALUES
      ('${U.bd}', 'BD', NULL),
      ('${U.fin}', 'FinanceAdmin', NULL),
      ('${U.dir}', 'Director', NULL),
      ('${U.sci}', 'Scientist', 'D1');
    UPDATE public.user_profiles p
       SET active_role = (SELECT role FROM public.user_roles r WHERE r.user_id = p.user_id ORDER BY role LIMIT 1);
    INSERT INTO public.divisions ("divCode", "divName") VALUES ('D1', 'Materials') ON CONFLICT DO NOTHING;
    INSERT INTO public.staff ("ID", "Name", "Division", user_id) VALUES ('W5-SCI', 'Dr. Inventor', 'D1', '${U.sci}');
  `);
}, 180000);

afterAll(async () => {
  await db?.close();
});

describe('CNP/TSP service requests & cost sheet builder', () => {
  it('computes overhead & GST from csir_rules and gates PAID to FinanceAdmin', async () => {
    const req = await as(db, U.bd, (tx) =>
      tx.query<{ id: string }>(
        `SELECT public.bd_service_request_save(NULL, 'CNP', 'Alloy Failure Analysis', 'BHEL Bhopal', 'D1', NULL, 'W5-SCI', NULL, 'Root-cause analysis') AS id`,
      ),
    );
    const reqId = req.rows[0].id;

    const head = await db.query<{ request_code: string; overhead_pct: string; gst_pct: string; status: string }>(
      `SELECT request_code, overhead_pct::text, gst_pct::text, status FROM public.bd_service_requests WHERE id = $1`,
      [reqId],
    );
    expect(head.rows[0].request_code).toMatch(/^CNP-\d{4}-\d{4}$/);
    expect(Number(head.rows[0].overhead_pct)).toBe(25);
    expect(Number(head.rows[0].gst_pct)).toBe(18);
    expect(head.rows[0].status).toBe('INTAKE');

    await as(db, U.bd, (tx) =>
      tx.query(`SELECT public.bd_service_cost_item_save(NULL, $1, 'MANPOWER', 'Scientist effort', 2, 'days', 30000)`, [reqId]),
    );
    await as(db, U.bd, (tx) =>
      tx.query(`SELECT public.bd_service_cost_item_save(NULL, $1, 'TESTING_SAMPLE', 'SEM imaging', 4, 'sample', 10000)`, [reqId]),
    );

    const totals = await db.query<{
      direct_cost_inr: string; overhead_inr: string; subtotal_inr: string; gst_inr: string; total_inr: string; status: string;
    }>(
      `SELECT direct_cost_inr::text, overhead_inr::text, subtotal_inr::text, gst_inr::text, total_inr::text, status FROM public.bd_service_requests WHERE id = $1`,
      [reqId],
    );
    // Direct = 60k + 40k = 100k; Overhead 25% = 25k; Subtotal = 125k; GST 18% = 22.5k; Total = 147.5k
    expect(Number(totals.rows[0].direct_cost_inr)).toBe(100000);
    expect(Number(totals.rows[0].overhead_inr)).toBe(25000);
    expect(Number(totals.rows[0].subtotal_inr)).toBe(125000);
    expect(Number(totals.rows[0].gst_inr)).toBe(22500);
    expect(Number(totals.rows[0].total_inr)).toBe(147500);
    expect(totals.rows[0].status).toBe('COSTED');

    await as(db, U.bd, (tx) => tx.query(`SELECT public.bd_service_transition($1, 'QUOTED', NULL, '2027-02-01')`, [reqId]));
    await as(db, U.bd, (tx) => tx.query(`SELECT public.bd_service_transition($1, 'WORK_ORDER_ISSUED', 'WO-101')`, [reqId]));
    await as(db, U.bd, (tx) => tx.query(`SELECT public.bd_service_transition($1, 'INVOICED', 'INV-101')`, [reqId]));

    // BD must NOT confirm payment
    await expect(
      as(db, U.bd, (tx) => tx.query(`SELECT public.bd_service_transition($1, 'PAID', 'UTR-1')`, [reqId])),
    ).rejects.toThrow(/FinanceAdmin/i);

    await as(db, U.fin, (tx) => tx.query(`SELECT public.bd_service_transition($1, 'PAID', 'UTR-1')`, [reqId]));
    const paid = await db.query<{ status: string; payment_ref: string; paid_amount_inr: string; payment_confirmed_by: string }>(
      `SELECT status, payment_ref, paid_amount_inr::text, payment_confirmed_by FROM public.bd_service_requests WHERE id = $1`,
      [reqId],
    );
    expect(paid.rows[0]).toEqual({
      status: 'PAID',
      payment_ref: 'UTR-1',
      paid_amount_inr: '147500.00',
      payment_confirmed_by: U.fin,
    });
  });
});

describe('Tech transfer milestones & CSIR revenue-sharing ledger', () => {
  it('gates receipts to FinanceAdmin, splits per csir_rules, validates 100% beneficiaries, and enforces approval chain', async () => {
    const ttRes = await db.query<{ id: string }>(
      `INSERT INTO public.tech_transfers (technology_title, licensee, status, division_code)
       VALUES ('Nano Coating', 'EcoCoat Pvt Ltd', 'Signed', 'D1') RETURNING id`,
    );
    const ttId = ttRes.rows[0].id;

    const msRes = await as(db, U.bd, (tx) =>
      tx.query<{ id: string }>(
        `SELECT public.bd_transfer_milestone_save(NULL, $1, 'UPFRONT', 'Upfront License Fee', '2026-12-31', 1000000) AS id`,
        [ttId],
      ),
    );
    const msId = msRes.rows[0].id;

    await expect(
      as(db, U.bd, (tx) => tx.query(`SELECT public.bd_transfer_milestone_record_receipt($1, 1000000, '2026-12-27', 'UTR-TT')`, [msId])),
    ).rejects.toThrow(/FinanceAdmin/i);

    await as(db, U.fin, (tx) =>
      tx.query(`SELECT public.bd_transfer_milestone_record_receipt($1, 1000000, '2026-12-27', 'UTR-TT')`, [msId]),
    );

    const distRes = await as(db, U.bd, (tx) =>
      tx.query<{ id: string }>(
        `SELECT public.bd_revenue_distribution_create('LICENSING', '2026-27', 1000000, 0, $1, $2, NULL, 'Upfront split') AS id`,
        [ttId, msId],
      ),
    );
    const distId = distRes.rows[0].id;

    const dist = await db.query<{ lab_share_inr: string; csir_hq_share_inr: string; team_pool_inr: string }>(
      `SELECT lab_share_inr::text, csir_hq_share_inr::text, team_pool_inr::text FROM public.bd_revenue_distributions WHERE id = $1`,
      [distId],
    );
    // Seeded LICENSING rule: 40% lab / 20% CSIR HQ / 40% inventor pool
    expect(Number(dist.rows[0].lab_share_inr)).toBe(400000);
    expect(Number(dist.rows[0].csir_hq_share_inr)).toBe(200000);
    expect(Number(dist.rows[0].team_pool_inr)).toBe(400000);

    // Reject split != 100%
    await expect(
      as(db, U.bd, (tx) =>
        tx.query(`SELECT public.bd_revenue_beneficiaries_set($1, $2::jsonb)`, [
          distId,
          JSON.stringify([{ beneficiary_name: 'Dr. Inventor', share_pct: 50 }]),
        ]),
      ),
    ).rejects.toThrow(/100%/);

    await as(db, U.bd, (tx) =>
      tx.query(`SELECT public.bd_revenue_beneficiaries_set($1, $2::jsonb)`, [
        distId,
        JSON.stringify([
          { staff_id: 'W5-SCI', beneficiary_name: 'Dr. Inventor', share_pct: 60 },
          { beneficiary_name: 'Dr. Co-Inventor', share_pct: 40 },
        ]),
      ]),
    );

    // Role-gated approval chain: BD -> Finance -> Director -> Finance (Disburse)
    await expect(
      as(db, U.fin, (tx) => tx.query(`SELECT public.bd_revenue_distribution_advance($1, 'BD_VERIFY')`, [distId])),
    ).rejects.toThrow(/BD or MasterAdmin/i);
    await as(db, U.bd, (tx) => tx.query(`SELECT public.bd_revenue_distribution_advance($1, 'BD_VERIFY')`, [distId]));

    await expect(
      as(db, U.bd, (tx) => tx.query(`SELECT public.bd_revenue_distribution_advance($1, 'FINANCE_APPROVE')`, [distId])),
    ).rejects.toThrow(/FinanceAdmin/i);
    await as(db, U.fin, (tx) => tx.query(`SELECT public.bd_revenue_distribution_advance($1, 'FINANCE_APPROVE')`, [distId]));

    await expect(
      as(db, U.fin, (tx) => tx.query(`SELECT public.bd_revenue_distribution_advance($1, 'DIRECTOR_APPROVE')`, [distId])),
    ).rejects.toThrow(/Director/i);
    await as(db, U.dir, (tx) => tx.query(`SELECT public.bd_revenue_distribution_advance($1, 'DIRECTOR_APPROVE')`, [distId]));

    await expect(
      as(db, U.dir, (tx) => tx.query(`SELECT public.bd_revenue_distribution_advance($1, 'DISBURSE', 'TXN-9')`, [distId])),
    ).rejects.toThrow(/FinanceAdmin/i);
    await as(db, U.fin, (tx) => tx.query(`SELECT public.bd_revenue_distribution_advance($1, 'DISBURSE', 'TXN-9')`, [distId]));

    const final = await db.query<{ status: string; disbursement_ref: string }>(
      `SELECT status, disbursement_ref FROM public.bd_revenue_distributions WHERE id = $1`,
      [distId],
    );
    expect(final.rows[0]).toEqual({ status: 'DISBURSED', disbursement_ref: 'TXN-9' });
  });
});

describe('IP disclosures (IDF), prosecution events & patent annuities', () => {
  it('auto-creates ip_intelligence on FILED, syncs Granted status, and tracks paid annuities', async () => {
    const idf = await as(db, U.sci, (tx) =>
      tx.query<{ id: string }>(
        `SELECT public.ip_disclosure_save(NULL, 'Smart Bamboo Composite', 'D1', 'Patent', 'Bio-composite', NULL, 'W5-SCI', ARRAY['Dr. Co'], '', 'High', true) AS id`,
      ),
    );
    const idfId = idf.rows[0].id;

    const filed = await as(db, U.bd, (tx) =>
      tx.query<{ ip_id: string }>(`SELECT public.ip_disclosure_review($1, 'FILED', 'Approved by IPC', '2026-12-01') AS ip_id`, [idfId]),
    );
    const ipId = filed.rows[0].ip_id;
    expect(ipId).toMatch(/^IP-IDF-\d{4}-\d{4}$/);

    const ipRow = await db.query<{ status: string; inventors: string[] }>(
      `SELECT status, inventors FROM public.ip_intelligence WHERE id = $1`,
      [ipId],
    );
    expect(ipRow.rows[0].status).toBe('Filed');
    expect(ipRow.rows[0].inventors).toContain('Dr. Inventor');

    const evs = await db.query<{ event_kind: string }>(`SELECT event_kind FROM public.ip_prosecution_events WHERE ip_id = $1`, [ipId]);
    expect(evs.rows.map((r) => r.event_kind)).toContain('PROVISIONAL_FILED');

    await as(db, U.bd, (tx) =>
      tx.query(`SELECT public.ip_prosecution_event_add($1, 'GRANTED', 'IN', 'IN-999111', '2027-06-15')`, [ipId]),
    );
    const granted = await db.query<{ status: string; grant_date: string }>(
      `SELECT status, grant_date FROM public.ip_intelligence WHERE id = $1`,
      [ipId],
    );
    expect(granted.rows[0]).toEqual({ status: 'Granted', grant_date: '2027-06-15' });

    const ann = await as(db, U.bd, (tx) =>
      tx.query<{ id: string }>(`SELECT public.ip_annuity_save(NULL, $1, 'IN', 3, '2029-12-01', 8000) AS id`, [ipId]),
    );
    await as(db, U.fin, (tx) =>
      tx.query(`SELECT public.ip_annuity_mark_paid($1, '2029-11-20', 'CHQ-77', 8000)`, [ann.rows[0].id]),
    );
    const paidAnn = await db.query<{ status: string; payment_ref: string }>(
      `SELECT status, payment_ref FROM public.ip_annuities WHERE id = $1`,
      [ann.rows[0].id],
    );
    expect(paidAnn.rows[0]).toEqual({ status: 'PAID', payment_ref: 'CHQ-77' });
  });
});
