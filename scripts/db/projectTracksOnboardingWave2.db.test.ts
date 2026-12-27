// @vitest-environment node
// Covers 20261227000002_project_tracks_and_onboarding.sql:
//   - Dynamic proposal_step_kinds() for GAP, SSP, CLP, CNP, TSP & custom schemes
//   - BD_VETTING step authorization & separation of duties from PME
//   - BD read access to non-draft proposals & projects (not private drafts)
//   - OVERHEAD and GST_TAXES budget heads
//   - Governed project_onboard_direct(), project_update_metadata(), project_cancel_or_archive()
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `9b200000-0000-0000-0000-0000000000${n}`;
const U = {
  bd: u('01'),
  pme: u('02'),
  fin: u('03'),
  dir: u('04'),
  pi: u('05'),
  master: u('06'),
} as const;

let db: PGlite;

beforeAll(async () => {
  db = await migratedDb();
  const users = Object.values(U).map((id) => `('${id}', '${id.slice(-2)}@w2.local')`).join(', ');
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${users};
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role, division_code) VALUES
      ('${U.bd}', 'BD', NULL),
      ('${U.pme}', 'PME', NULL),
      ('${U.fin}', 'FinanceAdmin', NULL),
      ('${U.dir}', 'Director', NULL),
      ('${U.pi}', 'Scientist', 'D1'),
      ('${U.master}', 'MasterAdmin', NULL);
    UPDATE public.user_profiles p
       SET active_role = (SELECT role FROM public.user_roles r WHERE r.user_id = p.user_id ORDER BY role LIMIT 1);
    INSERT INTO public.divisions ("divCode", "divName") VALUES ('D1', 'Materials') ON CONFLICT DO NOTHING;
    INSERT INTO public.staff ("ID", "Name", "Division", user_id) VALUES
      ('W2-PI', 'Dr. Meera Scientist', 'D1', '${U.pi}');
  `);
}, 180000);

afterAll(async () => {
  await db?.close();
});

describe('Dynamic proposal review chains & BD_VETTING', () => {
  it('returns expected step chains for standard and custom schemes', async () => {
    const q = async (track: string) =>
      (await db.query<{ k: string[] }>(`SELECT public.proposal_step_kinds($1) AS k`, [track])).rows[0].k;

    expect(await q('GAP')).toEqual(['PME_VETTING', 'FINANCE', 'DIRECTOR_FORWARD', 'COMPETENT_AUTHORITY']);
    expect(await q('SSP')).toEqual(['BD_VETTING', 'PME_VETTING', 'FINANCE', 'DIRECTOR_APPROVAL']);
    expect(await q('CLP')).toEqual(['BD_VETTING', 'PME_VETTING', 'FINANCE', 'DIRECTOR_APPROVAL']);
    expect(await q('CNP')).toEqual(['BD_VETTING', 'FINANCE', 'DIRECTOR_APPROVAL']);
    expect(await q('TSP')).toEqual(['BD_VETTING', 'FINANCE', 'DIRECTOR_APPROVAL']);

    await as(db, U.pme, (tx) =>
      tx.query(`SELECT public.project_scheme_save('INDX', 'Industry Exchange', 'COMMERCIAL_BD', 22, true, false, true, 'Custom commercial scheme per OM 2026')`),
    );
    expect(await q('INDX')).toEqual(['BD_VETTING', 'PME_VETTING', 'FINANCE', 'DIRECTOR_APPROVAL']);
  });

  it('enforces BD_VETTING separation of duties and hides private drafts from BD', async () => {
    const prop = await as(db, U.pi, (tx) =>
      tx.query<{ id: string }>(
        `INSERT INTO public.proposals (
           title, pi_user_id, pi_name, created_by, status, track,
           abstract, problem_statement, domain_theme, objectives, expected_outcomes,
           project_category, proposed_start_date, proposed_duration_months,
           division_code, requested_budget, fund_type, sponsor_type, sponsor_name
         ) VALUES (
           'Industry Sponsored Alloy', $1, 'Dr. Meera Scientist', $1, 'DRAFT', 'SSP',
           'a', 'p', 'Advanced Materials', 'o', 'e',
           'Sponsored Project', '2027-04-01', 24,
           'D1', 500000, 'External', 'Industry', 'Acme Ltd'
         ) RETURNING id`,
        [U.pi],
      ),
    );
    const id = prop.rows[0].id;

    // Draft stays private from BD
    const draftVisible = await as(db, U.bd, (tx) =>
      tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM public.proposals WHERE id = $1`, [id]),
    );
    expect(draftVisible.rows[0].n).toBe(0);

    // Supports OVERHEAD & GST_TAXES budget heads
    await as(db, U.pi, (tx) =>
      tx.query(
        `INSERT INTO public.proposal_budget_lines (proposal_id, fiscal_year, head, item, amount) VALUES
         ($1, '2027-28', 'OVERHEAD', 'CSIR overhead', 100000),
         ($1, '2027-28', 'GST_TAXES', 'GST 18%', 90000)`,
        [id],
      ),
    );

    // Submit proposal
    await db.exec(`
      INSERT INTO public.proposal_documents (proposal_id, doc_type, storage_path, file_name, uploaded_by)
      VALUES ('${id}', 'signed_proposal', '${id}/signed_proposal/s.pdf', 's.pdf', '${U.pi}')
    `);
    await as(db, U.pi, (tx) => tx.query(`SELECT public.proposal_submit($1)`, [id]));

    // Now visible to BD and opens BD_VETTING step first
    const steps = await as(db, U.bd, (tx) =>
      tx.query<{ id: string; kind: string }>(
        `SELECT id, kind FROM public.proposal_review_steps WHERE proposal_id = $1 ORDER BY seq`,
        [id],
      ),
    );
    expect(steps.rows.map((s) => s.kind)).toEqual(['BD_VETTING', 'PME_VETTING', 'FINANCE', 'DIRECTOR_APPROVAL']);

    const bdStepId = steps.rows[0].id;
    const pmeStepId = steps.rows[1].id;

    // PME cannot execute BD_VETTING; BD cannot execute PME_VETTING
    const mayPmeDoBd = await as(db, U.pme, (tx) =>
      tx.query<{ ok: boolean }>(`SELECT public.proposal_caller_may_act(p, 'BD_VETTING') AS ok FROM public.proposals p WHERE id = $1`, [id]),
    );
    expect(mayPmeDoBd.rows[0].ok).toBe(false);

    const mayBdDoPme = await as(db, U.bd, (tx) =>
      tx.query<{ ok: boolean }>(`SELECT public.proposal_caller_may_act(p, 'PME_VETTING') AS ok FROM public.proposals p WHERE id = $1`, [id]),
    );
    expect(mayBdDoPme.rows[0].ok).toBe(false);

    // BD approves BD_VETTING step with signed scan
    const doc = await db.query<{ id: string }>(
      `INSERT INTO public.proposal_documents (proposal_id, doc_type, storage_path, file_name, uploaded_by)
       VALUES ($1, 'step_scan', $2, 'bd.pdf', $3) RETURNING id`,
      [id, `${id}/step_scan/bd.pdf`, U.bd],
    );
    await as(db, U.bd, (tx) =>
      tx.query(`SELECT public.proposal_record_step($1, 'APPROVE', 'Commercial terms vetted', $2)`, [bdStepId, doc.rows[0].id]),
    );
    expect(pmeStepId).toBeTruthy();
  });
});

describe('Governed project onboarding, metadata edit & archive RPCs', () => {
  it('onboards a project with resolved PI name, budget lines and sanctioned positions', async () => {
    const pid = await as(db, U.bd, (tx) =>
      tx.query<{ id: string }>(
        `SELECT public.project_onboard_direct(
           jsonb_build_object(
             'project_id', 'W2-SSP-01',
             'project_no', 'SSP-2026-01',
             'project_name', 'Sponsored Coating Trial',
             'track', 'SSP',
             'division_code', 'D1',
             'pi_staff_id', 'W2-PI',
             'start_date', '2026-04-01',
             'end_date', '2027-03-31',
             'sanctioned_cost', 1200000,
             'overhead_pct', 20,
             'gst_applicable', true
           ),
           '[{"fiscal_year":"2026-27","head":"OVERHEAD","item":"OH","amount":200000},{"fiscal_year":"2026-27","head":"CONSUMABLES","item":"Chem","amount":1000000}]'::jsonb,
           '[{"position_code":"PA-I","sanctioned_count":2,"monthly_emoluments":25000}]'::jsonb
         ) AS id`,
      ),
    );
    expect(pid.rows[0].id).toBe('W2-SSP-01');

    const proj = await db.query<{ pi_staff_id: string; pi_name: string; track: string; gst: boolean }>(
      `SELECT pi_staff_id, "PrincipalInvestigator" AS pi_name, track, gst_applicable AS gst
         FROM public.projects WHERE "ProjectID" = 'W2-SSP-01'`,
    );
    expect(proj.rows[0]).toEqual({
      pi_staff_id: 'W2-PI',
      pi_name: 'Dr. Meera Scientist',
      track: 'SSP',
      gst: true,
    });

    const pos = await db.query<{ sanctioned_count: number }>(
      `SELECT sanctioned_count FROM public.project_sanctioned_positions WHERE project_id = 'W2-SSP-01' AND position_code = 'PA-I'`,
    );
    expect(pos.rows[0].sanctioned_count).toBe(2);

    const team = await db.query<{ role_in_project: string; active: boolean }>(
      `SELECT role_in_project, active FROM public.project_team_members WHERE project_id = 'W2-SSP-01' AND staff_id = 'W2-PI'`,
    );
    expect(team.rows[0]).toEqual({ role_in_project: 'PI', active: true });
  });

  it('prevents BD from onboarding internal ULIP projects, reclassifying SSP -> ULIP, and enforces archive reason', async () => {
    await expect(
      as(db, U.bd, (tx) =>
        tx.query(
          `SELECT public.project_onboard_direct(
             '{"project_id":"W2-ULIP-01","project_no":"ULIP-1","project_name":"Internal","track":"ULIP"}'::jsonb
           )`,
        ),
      ),
    ).rejects.toThrow(/commercial\/BD-vetted/i);

    await expect(
      as(db, U.bd, (tx) =>
        tx.query(
          `SELECT public.project_update_metadata('W2-SSP-01', '{"track":"ULIP"}'::jsonb)`,
        ),
      ),
    ).rejects.toThrow(/commercial\/BD-vetted/i);

    await expect(
      as(db, U.pme, (tx) =>
        tx.query(`SELECT public.project_cancel_or_archive('W2-SSP-01', 'ON_HOLD', 'short')`),
      ),
    ).rejects.toThrow(/10 characters/i);

    await as(db, U.pme, (tx) =>
      tx.query(`SELECT public.project_cancel_or_archive('W2-SSP-01', 'ON_HOLD', 'Paused pending client clearance letter')`),
    );

    const st = await db.query<{ stage: string }>(`SELECT stage FROM public.projects WHERE "ProjectID" = 'W2-SSP-01'`);
    expect(st.rows[0].stage).toBe('ON_HOLD');
  });
});
