// @vitest-environment node
// Covers 20261227000003_project_execution_workbench.sql:
//   - project_team_members & project_caller_is_party() integration
//   - WBS work packages, tasks & deliverables (including BD/PME acceptance gating)
//   - Risks & issues register
//   - Procurement commitments (partial/full settle, over-settle guard, cancel guard)
//   - GFR 12A/12C UC & SE calculation + PME -> Finance -> Director -> Sent workflow
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `9b300000-0000-0000-0000-0000000000${n}`;
const U = {
  pme: u('01'),
  bd: u('02'),
  fin: u('03'),
  dir: u('04'),
  pi: u('05'),
  copi: u('06'),
} as const;

let db: PGlite;
const PID = 'W3-P1';

beforeAll(async () => {
  db = await migratedDb();
  const users = Object.values(U).map((id) => `('${id}', '${id.slice(-2)}@w3.local')`).join(', ');
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${users};
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role, division_code) VALUES
      ('${U.pme}', 'PME', NULL),
      ('${U.bd}', 'BD', NULL),
      ('${U.fin}', 'FinanceAdmin', NULL),
      ('${U.dir}', 'Director', NULL),
      ('${U.pi}', 'Scientist', 'D1'),
      ('${U.copi}', 'Scientist', 'D1');
    UPDATE public.user_profiles p
       SET active_role = (SELECT role FROM public.user_roles r WHERE r.user_id = p.user_id ORDER BY role LIMIT 1);
    INSERT INTO public.divisions ("divCode", "divName") VALUES ('D1', 'Materials') ON CONFLICT DO NOTHING;
    INSERT INTO public.staff ("ID", "Name", "Division", user_id) VALUES
      ('W3-PI', 'Dr. PI', 'D1', '${U.pi}'),
      ('W3-CO', 'Dr. CoPI', 'D1', '${U.copi}');
    INSERT INTO public.projects ("ProjectID", "ProjectNo", "ProjectName", "DivisionCode", pi_staff_id, track, stage, "StartDate", "CompletioDate") VALUES
      ('${PID}', 'SSP-W3-01', 'Wave 3 Workbench Project', 'D1', 'W3-PI', 'SSP', 'ACTIVE', '2025-04-01', '2027-03-31');
    INSERT INTO public.project_budget_lines (project_id, fiscal_year, head, amount) VALUES
      ('${PID}', '2025-26', 'CONSUMABLES', 400000),
      ('${PID}', '2026-27', 'CONSUMABLES', 600000);
    INSERT INTO public.project_fund_receipts (project_id, received_on, fiscal_year, amount, recorded_by) VALUES
      ('${PID}', '2025-05-01', '2025-26', 500000, '${U.pme}'),
      ('${PID}', '2026-05-01', '2026-27', 300000, '${U.pme}');
    INSERT INTO public.project_expenditure (project_id, fiscal_year, period, head, amount, recorded_by) VALUES
      ('${PID}', '2025-26', 'FY', 'CONSUMABLES', 200000, '${U.pme}'),
      ('${PID}', '2026-27', 'Q1', 'CONSUMABLES', 150000, '${U.pme}');
  `);
}, 180000);

afterAll(async () => {
  await db?.close();
});

describe('Project team & WBS/Deliverables/Risks', () => {
  it('adds a Co-PI and grants them project_caller_is_party() access', async () => {
    const before = await as(db, U.copi, (tx) =>
      tx.query<{ ok: boolean }>(`SELECT public.project_caller_is_party($1) AS ok`, [PID]),
    );
    expect(before.rows[0].ok).toBe(false);

    await as(db, U.pi, (tx) =>
      tx.query(`SELECT public.project_team_member_save($1, 'W3-CO', 'CO_PI', 20)`, [PID]),
    );

    const after = await as(db, U.copi, (tx) =>
      tx.query<{ ok: boolean }>(`SELECT public.project_caller_is_party($1) AS ok`, [PID]),
    );
    expect(after.rows[0].ok).toBe(true);
  });

  it('supports work packages, tasks, deliverables (with BD signoff gating), and risks', async () => {
    const wp = await as(db, U.copi, (tx) =>
      tx.query<{ id: string }>(`SELECT public.project_wp_save(NULL, $1, 'WP1', 'Synthesis', 'W3-CO', '2025-04-01', '2026-03-31', 50, 'ACTIVE') AS id`, [PID]),
    );
    const task = await as(db, U.copi, (tx) =>
      tx.query<{ id: string }>(`SELECT public.project_task_save(NULL, $1, 'Batch trials', $2, NULL, 'W3-CO', NULL, 'HIGH', 'IN_PROGRESS', 40) AS id`, [PID, wp.rows[0].id]),
    );
    await as(db, U.copi, (tx) =>
      tx.query(`SELECT public.project_task_set_progress($1, 'DONE', 100)`, [task.rows[0].id]),
    );

    const del = await as(db, U.pi, (tx) =>
      tx.query<{ id: string }>(`SELECT public.project_deliverable_save(NULL, $1, 'Phase 1 Test Report', 'TEST_REPORT', NULL, '2026-06-30', 'SUBMITTED') AS id`, [PID]),
    );

    await expect(
      as(db, U.pi, (tx) => tx.query(`SELECT public.project_deliverable_decide($1, 'CLIENT_ACCEPTED', 'ACK-1')`, [del.rows[0].id])),
    ).rejects.toThrow(/Only PME, BD, Director, or MasterAdmin/i);

    await as(db, U.bd, (tx) =>
      tx.query(`SELECT public.project_deliverable_decide($1, 'CLIENT_ACCEPTED', 'CLIENT-SIGN-2026')`, [del.rows[0].id]),
    );

    const risk = await as(db, U.pi, (tx) =>
      tx.query<{ id: string }>(`SELECT public.project_risk_save(NULL, $1, 'RISK', 'Import lead time', 'PROCUREMENT', 4, 4, 'Order alternate vendor') AS id`, [PID]),
    );
    await as(db, U.pi, (tx) =>
      tx.query(`SELECT public.project_risk_set_status($1, 'MITIGATING')`, [risk.rows[0].id]),
    );
  });
});

describe('Commitments & GFR 12A UC/SE workflow', () => {
  it('enforces settlement bounds and blocks cancelling partially paid commitments', async () => {
    const c = await as(db, U.pi, (tx) =>
      tx.query<{ id: string }>(
        `SELECT public.project_commitment_save(NULL, $1, '2026-27', 'CONSUMABLES', 'PO-2026-77', 'LabSupply Co', 'Reagents', 100000) AS id`,
        [PID],
      ),
    );
    const id = c.rows[0].id;

    await as(db, U.fin, (tx) => tx.query(`SELECT public.project_commitment_settle($1, 40000)`, [id]));

    await expect(
      as(db, U.fin, (tx) => tx.query(`SELECT public.project_commitment_settle($1, 80000)`, [id])),
    ).rejects.toThrow(/exceeds committed/i);

    await expect(
      as(db, U.fin, (tx) => tx.query(`SELECT public.project_commitment_cancel($1, 'No longer needed')`, [id])),
    ).rejects.toThrow(/partial or full payments/i);

    await as(db, U.pme, (tx) => tx.query(`SELECT public.project_commitment_settle($1, 60000)`, [id]));
    const st = await db.query<{ status: string }>(`SELECT status FROM public.project_commitments WHERE id = $1`, [id]);
    expect(st.rows[0].status).toBe('SETTLED');
  });

  it('computes accurate multi-FY UC figures and enforces PME -> Finance -> Director -> Sent', async () => {
    const ucRes = await as(db, U.pi, (tx) =>
      tx.query<{ id: string }>(`SELECT public.project_uc_generate($1, '2026-27', 'GFR_12A', 10000, 0, 'Draft UC') AS id`, [PID]),
    );
    const ucId = ucRes.rows[0].id;

    // 2025-26: 500k - 200k = 300k opening. 2026-27: +300k grants + 10k interest = 610k avail - 150k exp = 460k closing.
    const row = await db.query<{ opening_balance: string; grants_received: string; total_available: string; expenditure: string; closing_balance: string }>(
      `SELECT opening_balance::text, grants_received::text, total_available::text, expenditure::text, closing_balance::text
         FROM public.project_uc_se WHERE id = $1`,
      [ucId],
    );
    expect(row.rows[0]).toEqual({
      opening_balance: '300000.00',
      grants_received: '300000.00',
      total_available: '610000.00',
      expenditure: '150000.00',
      closing_balance: '460000.00',
    });

    // Wrong role rejected
    await expect(
      as(db, U.fin, (tx) => tx.query(`SELECT public.project_uc_advance($1, 'PME_VERIFY')`, [ucId])),
    ).rejects.toThrow(/Only PME/i);

    await as(db, U.pme, (tx) => tx.query(`SELECT public.project_uc_advance($1, 'PME_VERIFY')`, [ucId]));
    await as(db, U.fin, (tx) => tx.query(`SELECT public.project_uc_advance($1, 'FINANCE_VERIFY')`, [ucId]));
    await as(db, U.dir, (tx) => tx.query(`SELECT public.project_uc_advance($1, 'DIRECTOR_SIGN')`, [ucId]));
    await as(db, U.bd, (tx) => tx.query(`SELECT public.project_uc_advance($1, 'MARK_SENT')`, [ucId]));

    const final = await db.query<{ status: string; verification_code: string }>(
      `SELECT status, verification_code FROM public.project_uc_se WHERE id = $1`,
      [ucId],
    );
    expect(final.rows[0].status).toBe('SENT_TO_SPONSOR');
    expect(final.rows[0].verification_code).toMatch(/^UC-[A-F0-9]{10}$/);
  });
});
