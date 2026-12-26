// @vitest-environment node
// vacancy_applications: candidates are people, posts are post definitions
// (BUG-09). Applicant personal data is HR-only.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, dbWith, migratedDb, migrationFiles, sqlFile } from './pgliteHarness';
import { STAGES } from '../../src/lib/recruitment/drives';

const HR = '90000000-0000-0000-0000-000000000001';
const SCI = '90000000-0000-0000-0000-000000000002';

let db: PGlite;

beforeAll(async () => {
  db = await migratedDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${HR}', 'hr@t.local'), ('${SCI}', 'sci@t.local');
    INSERT INTO user_roles (user_id, role) VALUES ('${HR}', 'HRAdmin');
    INSERT INTO vacancy_advertisements (id, title, status) VALUES ('ADV-1', 'Scientist posts 2026', 'Open');
    INSERT INTO vacancy_posts (id, advertisement_id, designation, no_of_positions) VALUES ('ADV-1-P1', 'ADV-1', 'Scientist', 3);
  `);
}, 180000);

afterAll(async () => { await db?.close(); });

describe('vacancy_advertisements', () => {
  it('refuses a second advertisement with the same number', async () => {
    const add = (id: string) => as(db, HR, tx => tx.query(
      `INSERT INTO vacancy_advertisements (id, advt_no, title) VALUES ('${id}', 'PROJ-09/2026', 'T')`));
    await add('ADV-2');
    await expect(add('ADV-3')).rejects.toThrow(/vacancy_advertisements_advt_no_key/);
  });
});

describe('cadre strength', () => {
  it('HR adds, edits and deletes a post, with a log of each change; a scientist sees no rows and cannot write', async () => {
    await db.exec(`INSERT INTO cadre_strength (sl_no, section, post, sanctioned, filled, as_on) VALUES (2, 'Scientific', 'Scientist C', 17, 28, '2026-07-09')`);
    const read = (uid: string) => as(db, uid, async tx => (await tx.query(`SELECT post, vacant FROM cadre_strength`)).rows);
    expect(await read(HR)).toEqual([{ post: 'Scientist C', vacant: -11 }]);
    expect(await read(SCI)).toEqual([]);
    const w = (uid: string, sql: string) => as(db, uid, async tx => (await tx.query<{ sl_no: number; vacant: number }>(sql)).rows);
    const [added] = await w(HR, `INSERT INTO cadre_strength (section, post, sanctioned, filled) VALUES ('Isolated posts', 'Receptionist', 2, 1) RETURNING sl_no, vacant`);
    expect(added).toEqual({ sl_no: 41, vacant: 1 });
    expect((await w(HR, `UPDATE cadre_strength SET filled = 2 WHERE sl_no = 41 RETURNING sl_no, vacant`))[0].vacant).toBe(0);
    await expect(w(HR, `INSERT INTO cadre_strength (section, post, sanctioned, filled) VALUES ('X', 'Receptionist', 1, 0)`)).rejects.toThrow(/cadre_strength_post_key/);
    await expect(w(SCI, `INSERT INTO cadre_strength (section, post, sanctioned, filled) VALUES ('X', 'Y', 1, 0)`)).rejects.toThrow(/row-level security/);
    expect(await w(SCI, `UPDATE cadre_strength SET filled = 0 RETURNING sl_no, vacant`)).toEqual([]);
    expect(await w(HR, `DELETE FROM cadre_strength WHERE sl_no = 41 RETURNING sl_no`)).toHaveLength(1);
    const log = await db.query<{ action: string }>(`SELECT action FROM platform_audit_log WHERE entity = 'cadre_strength' AND entity_key = '41' AND actor_id = '${HR}' ORDER BY id`);
    expect(log.rows.map(r => r.action)).toEqual(['created', 'updated', 'deleted']);
  });
});

describe('recruitment stages', () => {
  const advt = async (id: string) => (await db.query<{ drive_stage: string; status: string }>(
    `SELECT drive_stage, status FROM vacancy_advertisements WHERE id = '${id}'`)).rows[0];

  it('the database and the app hold the same lists', async () => {
    for (const c of ['Project', 'Permanent'] as const) {
      const r = await db.query<{ s: string[] }>(`SELECT recruitment_stages('${c}') s`);
      expect(r.rows[0].s).toEqual(STAGES[c]);
    }
  });

  it('a new drive starts at the first stage of its own list, and closing it closes the advertisement', async () => {
    await as(db, HR, tx => tx.query(`INSERT INTO vacancy_advertisements (id, title, staff_category, status)
      VALUES ('P-1', 'T', 'Project', 'Open'), ('R-1', 'T', 'Permanent', 'Open')`));
    expect(await advt('P-1')).toEqual({ drive_stage: 'Application', status: 'Open' });
    expect((await advt('R-1')).drive_stage).toBe('Application Started');
    await as(db, HR, tx => tx.query(`SELECT recruitment_advance('P-1', 'Closed')`));
    expect(await advt('P-1')).toEqual({ drive_stage: 'Closed', status: 'Closed' });
  });

  it('moves existing drives to the new lists and logs it', async () => {
    const files = migrationFiles();
    const at = files.findIndex(f => f.includes('recruitment_stage_lists'));
    const old = await dbWith(files.slice(0, at));
    await old.exec(`INSERT INTO vacancy_advertisements (id, title, staff_category, drive_stage)
      SELECT left(c, 2) || i, 'T', c, s FROM unnest(ARRAY['Project','Permanent']) c,
        unnest(ARRAY['Advertised','Applications Closed','Screening','Interviews','Selection','Offers Issued','Joined','Closed']) WITH ORDINALITY t(s, i)`);
    await old.exec(sqlFile(files[at]));
    const stages = async (c: string) => (await old.query<{ s: string }>(
      `SELECT drive_stage s FROM vacancy_advertisements WHERE staff_category = '${c}' ORDER BY id`)).rows.map(r => r.s);
    expect(await stages('Project')).toEqual(['Application', 'Application', 'Application', 'Walk-in Interview',
      'Walk-in Interview', 'Offer Letter Issued', 'Offer Letter Issued', 'Closed']);
    expect(await stages('Permanent')).toEqual(['Application Started', 'Application Closed', 'Screening', 'Written Test Due',
      'Document Verification Pending', 'Offer Letter Issued', 'Offer Letter Issued', 'Closed']);
    // 16 drives, less two already Closed and the one whose stage kept its name.
    expect((await old.query(`SELECT 1 FROM recruitment_events WHERE note = 'Stage list changed'`)).rows).toHaveLength(13);
    await old.close();
  }, 60000);
});

describe('vacancy_applications', () => {
  it('HR records an application against an advertisement and a post', async () => {
    await as(db, HR, tx => tx.query(
      `INSERT INTO vacancy_applications (advertisement_id, post_id, candidate_name, email, status)
       VALUES ('ADV-1', 'ADV-1-P1', 'A. Candidate', 'a@c.example', 'Shortlisted')`));
    const n = await as(db, HR, async tx => (await tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM vacancy_applications`)).rows[0].n);
    expect(n).toBe(1);
  });

  it('rejects a status the funnel does not know', async () => {
    await expect(as(db, HR, tx => tx.query(
      `INSERT INTO vacancy_applications (advertisement_id, candidate_name, status) VALUES ('ADV-1', 'B', 'Hired')`))).rejects.toThrow();
  });

  it('a non-HR user can neither read nor write applicant data', async () => {
    const n = await as(db, SCI, async tx => (await tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM vacancy_applications`)).rows[0].n);
    expect(n).toBe(0);
    await expect(as(db, SCI, tx => tx.query(
      `INSERT INTO vacancy_applications (advertisement_id, candidate_name) VALUES ('ADV-1', 'C')`))).rejects.toThrow();
  });
});
