// @vitest-environment node
// Covers 20261227000004_bd_crm_mous_technologies.sql:
//   - CRM organizations & contacts (auto org_code, RBAC)
//   - BD deal pipeline + conversion to MoU and Tech Transfer
//   - Full MoU/NDA/MTA lifecycle, transition (syncs legacy status), renewal & obligations
//   - Institute-wide Technology Catalog extensions
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `9b400000-0000-0000-0000-0000000000${n}`;
const U = {
  bd: u('01'),
  pme: u('02'),
  sci: u('03'),
} as const;

let db: PGlite;
let orgId: string;
let dealId: string;
let mouId: string;

beforeAll(async () => {
  db = await migratedDb();
  const users = Object.values(U).map((id) => `('${id}', '${id.slice(-2)}@w4.local')`).join(', ');
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${users};
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role, division_code) VALUES
      ('${U.bd}', 'BD', NULL),
      ('${U.pme}', 'PME', NULL),
      ('${U.sci}', 'Scientist', 'D1');
    UPDATE public.user_profiles p
       SET active_role = (SELECT role FROM public.user_roles r WHERE r.user_id = p.user_id ORDER BY role LIMIT 1);
    INSERT INTO public.divisions ("divCode", "divName") VALUES ('D1', 'Materials') ON CONFLICT DO NOTHING;
    INSERT INTO public.staff ("ID", "Name", "Division", user_id) VALUES ('W4-SCI', 'Dr. Sci', 'D1', '${U.sci}');
  `);
}, 180000);

afterAll(async () => {
  await db?.close();
});

describe('CRM organizations & contacts', () => {
  it('creates an organization with auto org_code and contacts, blocking Scientist', async () => {
    await expect(
      as(db, U.sci, (tx) => tx.query(`SELECT public.bd_organization_save(NULL, 'Blocked Co')`)),
    ).rejects.toThrow(/Not authorized/i);

    const o = await as(db, U.bd, (tx) =>
      tx.query<{ id: string }>(`SELECT public.bd_organization_save(NULL, 'Tata Advanced', 'INDUSTRY', 'Metallurgy', '27AAACT1234F1Z5', NULL, NULL, 'Mumbai', 'MH') AS id`),
    );
    orgId = o.rows[0].id;

    const code = await db.query<{ org_code: string }>(`SELECT org_code FROM public.bd_organizations WHERE id = $1`, [orgId]);
    expect(code.rows[0].org_code).toMatch(/^ORG-\d{4}$/);

    const c = await as(db, U.bd, (tx) =>
      tx.query<{ id: string }>(`SELECT public.bd_contact_save(NULL, $1, 'R. Sharma', 'VP R&D', 'r@tata.test', '9999999999', true) AS id`, [orgId]),
    );
    expect(c.rows[0].id).toBeTruthy();
  });
});

describe('Deal pipeline & conversions', () => {
  it('saves a deal and converts it to both an MoU and a Tech Transfer', async () => {
    const d = await as(db, U.bd, (tx) =>
      tx.query<{ id: string }>(
        `SELECT public.bd_deal_save(NULL, 'Tata Advanced', 'Industry', 'D1', $1, 'SSP', 2500000, 60, '2027-03-31', 'Joint alloy R&D', 'Send draft MoU') AS id`,
        [orgId],
      ),
    );
    dealId = d.rows[0].id;

    const m = await as(db, U.bd, (tx) =>
      tx.query<{ id: string }>(`SELECT public.bd_deal_convert_to_mou($1, 'MOU', '2026-12-01', '2028-11-30') AS id`, [dealId]),
    );
    mouId = m.rows[0].id;

    const tt = await as(db, U.bd, (tx) =>
      tx.query<{ id: string }>(`SELECT public.bd_deal_convert_to_transfer($1, 'High-Strength Alloy Process', 'License', 25) AS id`, [dealId]),
    );

    const dealRow = await db.query<{ converted_mou_id: string; converted_transfer_id: string; stage: string }>(
      `SELECT converted_mou_id, converted_transfer_id, stage FROM public.outside_threads WHERE id = $1`,
      [dealId],
    );
    expect(dealRow.rows[0]).toEqual({
      converted_mou_id: mouId,
      converted_transfer_id: tt.rows[0].id,
      stage: 'SIGNED',
    });
  });
});

describe('MoU lifecycle, renewal & obligations', () => {
  it('transitions workflow_status in sync with legacy status, tracks obligations, and renews', async () => {
    await as(db, U.bd, (tx) =>
      tx.query(`SELECT public.bd_mou_transition($1, 'UNDER_RENEWAL')`, [mouId]),
    );
    const leg = await db.query<{ status: string; workflow_status: string }>(
      `SELECT status, workflow_status FROM public.mous WHERE id = $1`,
      [mouId],
    );
    expect(leg.rows[0]).toEqual({ status: 'Under Renewal', workflow_status: 'UNDER_RENEWAL' });

    const ob = await as(db, U.bd, (tx) =>
      tx.query<{ id: string }>(`SELECT public.bd_mou_obligation_save(NULL, $1, 'Deliver sample batch', 'CSIR', '2027-02-01') AS id`, [mouId]),
    );
    await as(db, U.bd, (tx) => tx.query(`SELECT public.bd_mou_obligation_toggle($1, 'DONE')`, [ob.rows[0].id]));

    const renewed = await as(db, U.bd, (tx) =>
      tx.query<{ id: string }>(`SELECT public.bd_mou_renew($1, '2030-11-30') AS id`, [mouId]),
    );
    const newMou = await db.query<{ renewal_of_mou_id: string; status: string }>(
      `SELECT renewal_of_mou_id, status FROM public.mous WHERE id = $1`,
      [renewed.rows[0].id],
    );
    expect(newMou.rows[0]).toEqual({ renewal_of_mou_id: mouId, status: 'Active' });

    const oldMou = await db.query<{ status: string }>(`SELECT status FROM public.mous WHERE id = $1`, [mouId]);
    expect(oldMou.rows[0].status).toBe('Expired');
  });
});

describe('Technology Catalog', () => {
  it('creates a catalog entry with tech_code, sectors and commercial fee', async () => {
    const t = await as(db, U.bd, (tx) =>
      tx.query<{ id: string }>(
        `SELECT public.bd_technology_save(NULL, 'Geo-Polymer Bricks', 'D1', 'W4-SCI', 'Green Construction', 7, 'Low-carbon brick process', ARRAY['Construction','MSME'], NULL, 'READY_FOR_TRANSFER', 500000) AS id`,
      ),
    );
    const row = await db.query<{ tech_code: string; trl: number; commercial_status: string; indicative_fee_inr: string }>(
      `SELECT tech_code, trl, commercial_status, indicative_fee_inr::text FROM public.technologies WHERE id = $1`,
      [t.rows[0].id],
    );
    expect(row.rows[0].tech_code).toMatch(/^TECH-\d{4}-\d{4}$/);
    expect(row.rows[0].trl).toBe(7);
    expect(row.rows[0].commercial_status).toBe('READY_FOR_TRANSFER');
    expect(row.rows[0].indicative_fee_inr).toBe('500000.00');
  });
});
