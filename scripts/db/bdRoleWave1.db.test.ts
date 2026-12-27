// @vitest-environment node
// Covers 20261227000001_bd_role_and_flexible_schemes.sql:
//   - BD role assignment, caller_is_bd(), separation of duties (not admin)
//   - BD write RLS on mous, tech_transfers, ip_intelligence
//   - BD institute-wide access to technologies and outside_threads via RPCs
//   - Seeded CSIR BD rules in csir_rules
//   - Flexible project_schemes & project_scheme_categories registry with justification
//   - proposals.category_code FK accepts newly added category codes
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `9b100000-0000-0000-0000-0000000000${n}`;
const U = {
  bd: u('01'),
  pme: u('02'),
  sci: u('03'),
  guest: u('04'),
  master: u('05'),
} as const;

let db: PGlite;

beforeAll(async () => {
  db = await migratedDb();
  const users = Object.values(U).map((id) => `('${id}', '${id.slice(-2)}@bd.local')`).join(', ');
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${users};
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role, division_code) VALUES
      ('${U.bd}', 'BD', NULL),
      ('${U.pme}', 'PME', NULL),
      ('${U.sci}', 'Scientist', 'D1'),
      ('${U.guest}', 'DefaultUser', NULL),
      ('${U.master}', 'MasterAdmin', NULL);
    UPDATE public.user_profiles p
       SET active_role = (SELECT role FROM public.user_roles r WHERE r.user_id = p.user_id ORDER BY role LIMIT 1);
    INSERT INTO public.divisions ("divCode", "divName") VALUES ('D1', 'Materials') ON CONFLICT DO NOTHING;
  `);
}, 180000);

afterAll(async () => {
  await db?.close();
});

describe('BD role foundation & separation of duties', () => {
  it('identifies BD via caller_is_bd() and excludes BD from admin helpers', async () => {
    const bdRes = await as(db, U.bd, (tx) =>
      tx.query<{ is_bd: boolean; is_admin: boolean; prop_admin: boolean; manages: boolean }>(
        `SELECT public.caller_is_bd() AS is_bd,
                public.caller_is_admin() AS is_admin,
                public.proposals_caller_is_admin() AS prop_admin,
                public.bd_caller_manages() AS manages`,
      ),
    );
    expect(bdRes.rows[0]).toEqual({ is_bd: true, is_admin: false, prop_admin: false, manages: true });

    const pmeRes = await as(db, U.pme, (tx) =>
      tx.query<{ is_bd: boolean; prop_admin: boolean }>(
        `SELECT public.caller_is_bd() AS is_bd,
                public.proposals_caller_is_admin() AS prop_admin`,
      ),
    );
    expect(pmeRes.rows[0]).toEqual({ is_bd: false, prop_admin: false });

    const sciRes = await as(db, U.sci, (tx) =>
      tx.query<{ is_bd: boolean }>(`SELECT public.caller_is_bd() AS is_bd`),
    );
    expect(sciRes.rows[0].is_bd).toBe(false);
  });

  it('allows BD to write mous, tech_transfers and ip_intelligence while blocking Scientist and DefaultUser', async () => {
    await as(db, U.bd, (tx) =>
      tx.query(
        `INSERT INTO public.mous (partner_name, partner_type, purpose, status)
         VALUES ('Acme Steel', 'Industry', 'Alloy testing', 'Active')`,
      ),
    );
    await as(db, U.bd, (tx) =>
      tx.query(
        `INSERT INTO public.tech_transfers (technology_title, licensee, licensee_type, agreement_type, value_lakhs, status)
         VALUES ('Nano Coating', 'Acme Steel', 'Industry', 'License', 12.5, 'Signed')`,
      ),
    );
    await as(db, U.bd, (tx) =>
      tx.query(
        `INSERT INTO public.ip_intelligence (id, title, type, status, filing_date, division_code)
         VALUES ('IP-BD-1', 'Green Cement', 'Patent', 'Filed', '2026-01-10', 'D1')`,
      ),
    );

    await expect(
      as(db, U.sci, (tx) =>
        tx.query(`INSERT INTO public.mous (partner_name, partner_type, purpose, status) VALUES ('X', 'Industry', 'P', 'Active')`),
      ),
    ).rejects.toThrow(/row-level security/i);

    await expect(
      as(db, U.guest, (tx) =>
        tx.query(`INSERT INTO public.tech_transfers (technology_title, licensee, licensee_type, agreement_type, status) VALUES ('X', 'Y', 'Industry', 'License', 'Signed')`),
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it('allows BD to create technologies and outside threads institute-wide', async () => {
    const techId = await as(db, U.bd, (tx) =>
      tx.query<{ id: string }>(`SELECT public.technology_create('Composite Panel', 'D1', NULL, 'Materials', 5) AS id`),
    );
    expect(techId.rows[0].id).toBeTruthy();

    const threadId = await as(db, U.bd, (tx) =>
      tx.query<{ id: string }>(`SELECT public.outside_thread_create('BHEL Bhopal', 'PSU', 'D1', 'Testing', 'Send NDA') AS id`),
    );
    expect(threadId.rows[0].id).toBeTruthy();

    await as(db, U.bd, (tx) =>
      tx.query(`SELECT public.outside_contact_log($1, 'CALL', 'Initial scoping call')`, [threadId.rows[0].id]),
    );
  });
});

describe('CSIR BD rules & flexible project scheme registry', () => {
  it('seeds CSIR-prescribed BD rules resolvable via csir_rule()', async () => {
    const res = await db.query<{ split: unknown; overhead: unknown; gst: unknown }>(
      `SELECT public.csir_rule('bd.revenue_split_pct', '2026-01-01') AS split,
              public.csir_rule('bd.overhead_pct', '2026-01-01') AS overhead,
              public.csir_rule('bd.gst_pct', '2026-01-01') AS gst`,
    );
    expect(res.rows[0].split).toBeTruthy();
    expect((res.rows[0].overhead as Record<string, number>).GAP).toBe(10);
    expect((res.rows[0].overhead as Record<string, number>).SSP).toBe(20);
    expect(res.rows[0].gst).toBe(18);
  });

  it('seeds standard schemes (GAP, SSP, CNP, CLP, TSP, ULIP, OLP, HQ, EFP) and HQ categories', async () => {
    const schemes = await db.query<{ code: string }>(`SELECT code FROM public.project_schemes ORDER BY code`);
    const codes = schemes.rows.map((r) => r.code);
    for (const expected of ['CLP', 'CNP', 'EFP', 'GAP', 'HQ', 'OLP', 'SSP', 'TSP', 'ULIP']) {
      expect(codes).toContain(expected);
    }

    const cats = await db.query<{ code: string }>(`SELECT code FROM public.project_scheme_categories ORDER BY code`);
    const catCodes = cats.rows.map((r) => r.code);
    for (const expected of ['FBR', 'FCP', 'FIR', 'FTC', 'FTT', 'HCP', 'IST', 'MMP', 'NCP']) {
      expect(catCodes).toContain(expected);
    }
  });

  it('allows PME and BD to add new schemes and categories with justification and use them on proposals', async () => {
    await expect(
      as(db, U.sci, (tx) =>
        tx.query(`SELECT public.project_scheme_save('NEW1', 'Bad', 'EXTERNAL_GRANT', 10, false, false, true, 'Valid long justification')`),
      ),
    ).rejects.toThrow(/Only PME, BD, Director, or MasterAdmin/i);

    await expect(
      as(db, U.pme, (tx) =>
        tx.query(`SELECT public.project_scheme_save('NEW1', 'Short Just', 'EXTERNAL_GRANT', 10, false, false, true, 'too short')`),
      ),
    ).rejects.toThrow(/justification/i);

    await as(db, U.bd, (tx) =>
      tx.query(`SELECT public.project_scheme_save('ANRF', 'ANRF Funded Scheme', 'EXTERNAL_GRANT', 10, false, false, true, 'Added per CSIR HQ OM 2026-12 for ANRF grants')`),
    );

    await as(db, U.pme, (tx) =>
      tx.query(`SELECT public.project_scheme_category_save('FTT2', 'HQ', 'Fast Track Translational v2', 12, 24, 'TRL 5-8', false, true, 'Updated HQ category code per circular 2026-12')`),
    );

    const prop = await as(db, U.sci, (tx) =>
      tx.query<{ category_code: string }>(
        `INSERT INTO public.proposals (title, pi_user_id, pi_name, created_by, status, track, category_code)
         VALUES ('Flexible category proposal', $1, 'Dr Sci', $1, 'DRAFT', 'HQ', 'FTT2')
         RETURNING category_code`,
        [U.sci],
      ),
    );
    expect(prop.rows[0].category_code).toBe('FTT2');
  });

  it('records scheme edits in platform_audit_log', async () => {
    const logs = await db.query<{ entity: string; entity_key: string; action: string }>(
      `SELECT entity, entity_key, action FROM public.platform_audit_log WHERE entity IN ('project_schemes', 'project_scheme_categories')`,
    );
    expect(logs.rows.some((r) => r.entity === 'project_schemes' && r.entity_key === 'ANRF')).toBe(true);
    expect(logs.rows.some((r) => r.entity === 'project_scheme_categories' && r.entity_key === 'FTT2')).toBe(true);
  });
});
