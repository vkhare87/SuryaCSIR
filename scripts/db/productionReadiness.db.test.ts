// @vitest-environment node
// Covers 20261225000101..02 and 20261225000103..05 security, production-readiness & analytics migrations.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `8d800000-0000-0000-0000-0000000000${n}`;
const U = {
  pme: u('01'),
  pi: u('02'),
  ps: u('03'),
  hod: u('04'),
  guest: u('05'),
  admin: u('06'),
} as const;

let db: PGlite;
let personId: string;
let engagementId: string;

beforeAll(async () => {
  db = await migratedDb();
  const users = Object.values(U).map(id => `('${id}', '${id.slice(-2)}@pr.local')`).join(', ');
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${users};
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role, division_code) VALUES
      ('${U.pme}', 'PME', NULL),
      ('${U.pi}', 'Scientist', 'D1'),
      ('${U.ps}', 'ProjectStaff', 'D1'),
      ('${U.hod}', 'HOD', 'D1'),
      ('${U.hod}', 'DefaultUser', NULL),
      ('${U.guest}', 'DefaultUser', NULL),
      ('${U.admin}', 'SystemAdmin', NULL);
    UPDATE public.user_profiles p
       SET active_role = (SELECT role FROM public.user_roles r WHERE r.user_id = p.user_id ORDER BY role LIMIT 1);
    INSERT INTO public.divisions ("divCode", "divName") VALUES ('D1', 'Materials') ON CONFLICT DO NOTHING;
    INSERT INTO public.staff ("ID", "Name", "Division", user_id, "DOJ") VALUES
      ('PR-PI', 'Dr. Priya PI', 'D1', '${U.pi}', '2020-04-01');
    INSERT INTO public.projects ("ProjectID", "ProjectNo", "ProjectName", "DivisionCode", pi_staff_id, "StartDate", "CompletioDate", "SanctionedCost", stage) VALUES
      ('PR-P1', 'GAP-901', 'Production Test Project', 'D1', 'PR-PI', '2026-01-01', '2028-12-31', '₹ 45.50', 'ACTIVE');
  `);

  const pRes = await db.query<{ id: string }>(
    `INSERT INTO public.project_staff_persons (name, born_on, category, user_id)
     VALUES ('Ravi JRF', '1999-05-01', 'GEN', $1) RETURNING id`,
    [U.ps],
  );
  personId = pRes.rows[0].id;

  const eRes = await db.query<{ id: string }>(
    `INSERT INTO public.project_engagements (person_id, project_id, position_code, from_on, to_on)
     VALUES ($1, 'PR-P1', 'JRF', '2026-01-01', '2026-12-31') RETURNING id`,
    [personId],
  );
  engagementId = eRes.rows[0].id;
}, 180000);

afterAll(async () => { await db?.close(); });

describe('Security hardening (20261225000101 & 20261225000102)', () => {
  it('blocks unverified callers from signature_attest', async () => {
    await expect(
      as(db, U.guest, (tx) =>
        tx.query(`SELECT public.signature_attest('generic', 'x', '12345678', 'ATTEST')`),
      ),
    ).rejects.toThrow(/Not authorized/i);
  });

  it('blocks inserting pre-approved access_requests', async () => {
    await expect(
      as(db, U.guest, (tx) =>
        tx.query(
          `INSERT INTO public.access_requests (user_id, email, requested_roles, status)
           VALUES ($1, '05@pr.local', ARRAY['Scientist'], 'APPROVED')`,
          [U.guest],
        ),
      ),
    ).rejects.toThrow();
  });

  it('allows verified HOD holding DefaultUser to match internal notices', async () => {
    const res = await as(db, U.hod, (tx) =>
      tx.query<{ ok: boolean }>(`SELECT public.notice_matches_caller('{"scope":"ALL"}'::jsonb) AS ok`),
    );
    expect(res.rows[0].ok).toBe(true);

    const guestRes = await as(db, U.guest, (tx) =>
      tx.query<{ ok: boolean }>(`SELECT public.notice_matches_caller('{"scope":"ALL"}'::jsonb) AS ok`),
    );
    expect(guestRes.rows[0].ok).toBe(false);
  });
});

describe('Production readiness workflows (20261225000103)', () => {
  it('syncs legacy string dates and sanctioned cost via triggers', async () => {
    const staffRow = await db.query<{ doj_date: string }>(`SELECT doj_date::text FROM public.staff WHERE "ID" = 'PR-PI'`);
    expect(staffRow.rows[0].doj_date).toBe('2020-04-01');

    const projRow = await db.query<{ start_date: string; end_date: string; sanctioned_cost: string }>(
      `SELECT start_date::text, end_date::text, sanctioned_cost::text FROM public.projects WHERE "ProjectID" = 'PR-P1'`,
    );
    expect(projRow.rows[0]).toEqual({
      start_date: '2026-01-01',
      end_date: '2028-12-31',
      sanctioned_cost: '45.50',
    });
  });

  it('enforces sanctioned project position headcount limits', async () => {
    await as(db, U.pme, (tx) =>
      tx.query(`SELECT public.project_sanctioned_position_save('PR-P1', 'JRF', 1, 37000, '2026-01-01', '2028-12-31', 'OM/2026/01')`),
    );

    const p2 = await db.query<{ id: string }>(
      `INSERT INTO public.project_staff_persons (name, born_on, category) VALUES ('Second JRF', '1999-06-01', 'GEN') RETURNING id`,
    );
    const checks = await as(db, U.pme, (tx) =>
      tx.query<{ rule: string; ok: boolean; detail: string }>(
        `SELECT rule, ok, detail FROM public.project_engagement_check($1, 'PR-P1', 'JRF', '2026-03-01', '2026-09-01', NULL)`,
        [p2.rows[0].id],
      ),
    );
    const hc = checks.rows.find(r => r.rule === 'sanctioned_headcount');
    expect(hc?.ok).toBe(false);
  });

  it('extends project staff engagements with order audit and blocks unauthorized callers', async () => {
    await expect(
      as(db, U.ps, (tx) =>
        tx.query(`SELECT public.project_engagement_extend($1, '2027-12-31', 'OM/EXT/1', '')`, [engagementId]),
      ),
    ).rejects.toThrow(/Only PME/i);

    await as(db, U.pme, (tx) =>
      tx.query(`SELECT public.project_engagement_extend($1, '2027-12-31', 'OM/EXT/1', 'Annual renewal')`, [engagementId]),
    );
    const eng = await db.query<{ to_on: string }>(`SELECT to_on::text FROM public.project_engagements WHERE id = $1`, [engagementId]);
    expect(eng.rows[0].to_on).toBe('2027-12-31');

    const exts = await db.query<{ order_ref: string }>(`SELECT order_ref FROM public.project_engagement_extensions WHERE engagement_id = $1`, [engagementId]);
    expect(exts.rows[0].order_ref).toBe('OM/EXT/1');
  });

  it('runs Project Staff work report draft -> submit -> PI review lifecycle', async () => {
    const repId = await as(db, U.ps, async (tx) => {
      const r = await tx.query<{ id: string }>(
        `SELECT public.project_staff_work_report_upsert($1, 'Q1 2026', '2026-01-01', '2026-03-31', 'Completed XRD characterization of 12 samples.', 'XRD dataset', '') AS id`,
        [engagementId],
      );
      await tx.query(`SELECT public.project_staff_work_report_submit($1)`, [r.rows[0].id]);
      return r.rows[0].id;
    });

    await as(db, U.pi, (tx) =>
      tx.query(`SELECT public.project_staff_work_report_review($1, 'REVIEWED', 'Good progress')`, [repId]),
    );

    const row = await db.query<{ status: string; pi_remarks: string }>(
      `SELECT status, pi_remarks FROM public.project_staff_work_reports WHERE id = $1`,
      [repId],
    );
    expect(row.rows[0]).toEqual({ status: 'REVIEWED', pi_remarks: 'Good progress' });
  });

  it('returns RLS-scoped institute_dashboard_summary and stages idempotent integration records', async () => {
    const summary = await as(db, U.pme, (tx) =>
      tx.query<{ s: { projects_total: number; projects_active: number } }>(`SELECT public.institute_dashboard_summary() AS s`),
    );
    expect(summary.rows[0].s.projects_active).toBeGreaterThanOrEqual(1);

    await expect(
      as(db, U.ps, (tx) =>
        tx.query(`SELECT public.integration_record_ingest('PRAVESH', 'candidate', 'C-1', '{"name":"A"}'::jsonb)`),
      ),
    ).rejects.toThrow(/Not authorized/i);

    const id1 = (await as(db, U.admin, (tx) =>
      tx.query<{ id: string }>(`SELECT public.integration_record_ingest('PRAVESH', 'candidate', 'C-1', '{"name":"A"}'::jsonb) AS id`),
    )).rows[0].id;
    const id2 = (await as(db, U.admin, (tx) =>
      tx.query<{ id: string }>(`SELECT public.integration_record_ingest('PRAVESH', 'candidate', 'C-1', '{"name":"A"}'::jsonb) AS id`),
    )).rows[0].id;
    expect(id2).toBe(id1);
  });

  it('refreshes materialized analytics views for admins and returns lab/RLS-scoped snapshots', async () => {
    const lab = await as(db, U.pme, (tx) =>
      tx.query<{ lab: string }>(`SELECT public.caller_lab_code() AS lab`),
    );
    expect(lab.rows[0].lab).toBe('AMPRI');

    await expect(
      as(db, U.ps, (tx) => tx.query(`SELECT public.refresh_analytics_views()`)),
    ).rejects.toThrow(/Not authorized/i);

    await as(db, U.admin, (tx) => tx.query(`SELECT public.refresh_analytics_views()`));

    await expect(
      as(db, U.guest, (tx) => tx.query(`SELECT * FROM public.division_metrics_snapshot()`)),
    ).rejects.toThrow(/Not authorized/i);

    const divs = await as(db, U.pme, (tx) =>
      tx.query<{ div_code: string; active_projects: number }>(`SELECT div_code, active_projects FROM public.division_metrics_snapshot()`),
    );
    expect(divs.rows.some((r) => r.div_code === 'D1' && r.active_projects >= 1)).toBe(true);

    const portfolio = await as(db, U.pme, (tx) =>
      tx.query<{ project_no: string; active_engagements: number }>(`SELECT project_no, active_engagements FROM public.portfolio_health_snapshot()`),
    );
    expect(portfolio.rows.some((r) => r.project_no === 'GAP-901' && r.active_engagements >= 1)).toBe(true);
  });

  it('claims pending documents once via rag_claim_next_document and skips dead-letter rows', async () => {
    const d1 = (await db.query<{ id: string }>(
      `INSERT INTO public.documents (entity_type, entity_id, doc_type, title, storage_bucket, storage_path, file_name, mime_type, ingest_status, ingest_attempts, owner_id, created_at)
       VALUES ('project', 'PR-P1', 'report', 'Claim Doc 1', 'documents', 'u/c1.pdf', 'c1.pdf', 'application/pdf', 'pending', 0, $1, now() - interval '3 minutes')
       RETURNING id`,
      [U.admin],
    )).rows[0].id;
    const d2 = (await db.query<{ id: string }>(
      `INSERT INTO public.documents (entity_type, entity_id, doc_type, title, storage_bucket, storage_path, file_name, mime_type, ingest_status, ingest_attempts, owner_id, created_at)
       VALUES ('project', 'PR-P1', 'report', 'Claim Doc 2', 'documents', 'u/c2.pdf', 'c2.pdf', 'application/pdf', 'pending', 0, $1, now() - interval '2 minutes')
       RETURNING id`,
      [U.admin],
    )).rows[0].id;
    await db.query(
      `INSERT INTO public.documents (entity_type, entity_id, doc_type, title, storage_bucket, storage_path, file_name, mime_type, ingest_status, ingest_attempts, owner_id, created_at)
       VALUES ('project', 'PR-P1', 'report', 'Dead Letter', 'documents', 'u/dead.pdf', 'dead.pdf', 'application/pdf', 'failed', 3, $1, now() - interval '1 minute')`,
      [U.admin],
    );

    const c1 = (await db.query<{ id: string }>(`SELECT id FROM public.rag_claim_next_document(3)`)).rows;
    const c2 = (await db.query<{ id: string }>(`SELECT id FROM public.rag_claim_next_document(3)`)).rows;
    const c3 = (await db.query<{ id: string }>(`SELECT id FROM public.rag_claim_next_document(3)`)).rows;

    expect(c1.map((r) => r.id)).toEqual([d1]);
    expect(c2.map((r) => r.id)).toEqual([d2]);
    expect(c3).toEqual([]);

    const states = (await db.query<{ id: string; ingest_status: string; started: boolean }>(
      `SELECT id, ingest_status, (processing_started_at IS NOT NULL) AS started
         FROM public.documents WHERE id IN ($1, $2) ORDER BY id`,
      [d1, d2],
    )).rows;
    expect(states.every((s) => s.ingest_status === 'processing' && s.started)).toBe(true);
  });
});
