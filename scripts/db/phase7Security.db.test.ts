// @vitest-environment node
// Phase 7: admin aal2 (7.4a), the four security gaps, and the DOWN-fault working status.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `f7000000-0000-0000-0000-0000000000${n}`;
const U = {
  adm: u('01'), adm2: u('02'), hod1: u('03'), hod2: u('04'), app: u('05'), desk: u('06'),
  rep: u('07'), tech: u('08'), other: u('09'),
} as const;

const q = <T = Record<string, unknown>>(db: PGlite, uid: string, sql: string, claims = {}) =>
  as(db, uid, (tx) => tx.query<T>(sql), claims);

let db: PGlite;

beforeAll(async () => {
  db = await migratedDb();
  const ids = Object.values(U);
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${ids.map((id, i) => `('${id}', 'f7-${i}@x')`).join(', ')};
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role, division_code) VALUES
      ('${U.adm}', 'SystemAdmin', NULL), ('${U.adm2}', 'MasterAdmin', NULL),
      ('${U.hod1}', 'HOD', 'D1'), ('${U.hod2}', 'HOD', 'D2'), ('${U.app}', 'Scientist', 'D1'),
      ('${U.desk}', 'Scientist', 'D2'), ('${U.rep}', 'Scientist', 'D1'), ('${U.tech}', 'Technician', 'D1'),
      ('${U.other}', 'Scientist', 'D2');
    INSERT INTO public.divisions ("divCode", "divName", "divHoDID") VALUES ('D1', 'Div 1', 'F7-HOD1'), ('D2', 'Div 2', 'F7-HOD2')
      ON CONFLICT ("divCode") DO UPDATE SET "divHoDID" = EXCLUDED."divHoDID";
    INSERT INTO public.staff ("ID", "Name", "Division", user_id) VALUES
      ('F7-HOD1', 'Hod One', 'D1', '${U.hod1}'), ('F7-HOD2', 'Hod Two', 'D2', '${U.hod2}'),
      ('F7-APP', 'Applicant', 'D1', '${U.app}'), ('F7-TECH', 'Tech', 'D1', '${U.tech}');
    INSERT INTO public.module_desks (desk, user_id) VALUES ('safety', '${U.desk}');
    INSERT INTO auth.mfa_factors (user_id) VALUES ('${U.adm2}');
  `);
}, 180000);

afterAll(async () => { await db?.close(); });

describe('admin 2FA (7.4a)', () => {
  it('an aal1 admin is not an admin; an aal2 admin is', async () => {
    const isAdmin = async (claims: object) =>
      (await q<{ a: boolean }>(db, U.adm, `SELECT public.caller_is_admin() AS a`, claims)).rows[0].a;
    expect(await isAdmin({ aal: 'aal1' })).toBe(false);
    expect(await isAdmin({ aal: 'aal2' })).toBe(true);
  });

  it('another aal2 admin resets a lost factor; aal1 and self-reset are refused', async () => {
    await expect(q(db, U.adm, `SELECT public.admin_mfa_reset('F7-1@x')`, { aal: 'aal1' })).rejects.toThrow(/signed in with 2FA/);
    await expect(q(db, U.other, `SELECT public.admin_mfa_reset('F7-1@x')`)).rejects.toThrow(/signed in with 2FA/);
    await expect(q(db, U.adm2, `SELECT public.admin_mfa_reset('F7-1@x')`)).rejects.toThrow(/another admin/);
    await expect(q(db, U.adm, `SELECT public.admin_mfa_reset('nobody@x')`)).rejects.toThrow(/No user/);
    const n = (await q<{ n: number }>(db, U.adm, `SELECT public.admin_mfa_reset('F7-1@x') AS n`)).rows[0].n;
    expect(n).toBe(1);
    expect((await db.query(`SELECT 1 FROM auth.mfa_factors WHERE user_id = '${U.adm2}'`)).rows.length).toBe(0);
    expect((await db.query(`SELECT 1 FROM public.platform_audit_log WHERE entity = 'mfa_factors'`)).rows.length).toBe(1);
  });
});

describe('signature chain', () => {
  it('each new signature chains to the newest one, whatever the caller computed', async () => {
    await db.exec(`
      INSERT INTO public.signatures (subject_type, subject_id, signer_user_id, payload_hash, prev_hash, chain_hash, verification_code)
      VALUES ('t', 'a', '${U.app}', 'h1', 'GENESIS', 'stale', 'F7-C1'),
             ('t', 'b', '${U.rep}', 'h2', 'GENESIS', 'stale', 'F7-C2');`);
    const r = (await db.query<{ code: string; prev_hash: string; chain_hash: string }>(
      `SELECT verification_code AS code, prev_hash, chain_hash FROM public.signatures WHERE verification_code LIKE 'F7-%' ORDER BY signed_at`)).rows;
    expect(r[1].prev_hash).toBe(r[0].chain_hash);
    expect(r[0].chain_hash).not.toBe('stale');
  });
});

describe('no-dues read scope', () => {
  it('a HoD reads only their own division applicants', async () => {
    await db.exec(`INSERT INTO public.no_dues_clearances (applicant_user_id) VALUES ('${U.app}')`);
    expect((await q(db, U.hod1, `SELECT 1 FROM public.no_dues_clearances`)).rows.length).toBe(1);
    expect((await q(db, U.hod2, `SELECT 1 FROM public.no_dues_clearances`)).rows.length).toBe(0);
  });
});

describe('safety photo', () => {
  it('the safety desk reads the photo of an incident it can see; others cannot', async () => {
    const doc = (await db.query<{ id: string }>(`
      INSERT INTO public.documents (entity_type, entity_id, doc_type, title, storage_bucket, storage_path, file_name, owner_id, access_tier)
      VALUES ('safety', 'x', 'photo', 'Spill', 'documents', '${U.rep}/spill.jpg', 'spill.jpg', '${U.rep}', 'owner') RETURNING id`)).rows[0].id;
    await db.exec(`
      INSERT INTO storage.buckets (id, name) VALUES ('documents', 'documents') ON CONFLICT DO NOTHING;
      INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('documents', '${U.rep}/spill.jpg', '${U.rep}');`);
    expect((await q(db, U.desk, `SELECT 1 FROM public.documents WHERE id = '${doc}'`)).rows.length).toBe(0);
    await q(db, U.rep, `SELECT public.safety_incident_report('Lab 3', 'MINOR', 'Acid spill', 'D1', '${doc}')`);
    expect((await q(db, U.desk, `SELECT 1 FROM public.documents WHERE id = '${doc}'`)).rows.length).toBe(1);
    expect((await q(db, U.desk, `SELECT 1 FROM storage.objects WHERE name = '${U.rep}/spill.jpg'`)).rows.length).toBe(1);
    expect((await q(db, U.other, `SELECT 1 FROM public.documents WHERE id = '${doc}'`)).rows.length).toBe(0);
    expect((await q(db, U.other, `SELECT 1 FROM storage.objects WHERE name = '${U.rep}/spill.jpg'`)).rows.length).toBe(0);
  });
});

describe('decision_ask', () => {
  it('refuses a target who is not the requester of an item the caller decides', async () => {
    await expect(q(db, U.other, `SELECT public.decision_ask('project_report', 'nope', '${U.adm}', 'Hello')`))
      .rejects.toThrow(/requester of an item waiting on your decision/);
    expect((await db.query(`SELECT 1 FROM public.notifications WHERE user_id = '${U.adm}' AND kind = 'DECISION_QUESTION'`)).rows.length).toBe(0);
  });
});

describe('DOWN fault and fault fixed', () => {
  it('the in-charge marks it down, then fixed restores the old status', async () => {
    await db.exec(`
      INSERT INTO public.equipment ("UInsID", "Division", "WorkingStatus") VALUES ('F7-EQ', 'D1', 'Working, no AMC');
      INSERT INTO public.equipment_in_charge (equipment_id, staff_id, from_on) VALUES ('F7-EQ', 'F7-TECH', public.ist_today() - 1);`);
    const status = async () => (await db.query<{ s: string }>(`SELECT "WorkingStatus" AS s FROM public.equipment WHERE "UInsID" = 'F7-EQ'`)).rows[0].s;

    await q(db, U.other, `SELECT public.equipment_fault_report('F7-EQ', 'Smoke', 'DOWN')`);
    expect(await status()).toBe('Working, no AMC');

    const f1 = (await q<{ id: string }>(db, U.tech, `SELECT public.equipment_fault_report('F7-EQ', 'Pump dead', 'DOWN') AS id`)).rows[0].id;
    const f2 = (await q<{ id: string }>(db, U.tech, `SELECT public.equipment_fault_report('F7-EQ', 'Also the chiller', 'DOWN') AS id`)).rows[0].id;
    expect(await status()).toMatch(/^Not working \(fault reported/);

    await expect(q(db, U.other, `SELECT public.equipment_fault_resolve('${f1}')`)).rejects.toThrow(/in-charge/);
    await q(db, U.tech, `SELECT public.equipment_fault_resolve('${f1}')`);
    expect(await status()).toMatch(/^Not working/);
    await expect(q(db, U.tech, `SELECT public.equipment_fault_resolve('${f1}')`)).rejects.toThrow(/Open fault not found/);
    await db.exec(`UPDATE public.equipment_faults SET status = 'RESOLVED' WHERE reported_by = '${U.other}'`);
    await q(db, U.tech, `SELECT public.equipment_fault_resolve('${f2}')`);
    expect(await status()).toBe('Working, no AMC');
  });
});
