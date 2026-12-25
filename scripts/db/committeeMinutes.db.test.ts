// @vitest-environment node
// Phase 3 Part A: who may sign and approve minutes, who may read drafts, and signed text is frozen.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `a3000000-0000-0000-0000-0000000000${n}`;
const U = { chair: u('01'), sec: u('02'), mem: u('03'), out: u('04') } as const;
const HASH = 'abcdef0123456789abcdef0123456789';

const q = <T = Record<string, unknown>>(db: PGlite, uid: string, sql: string) =>
  as(db, uid, (tx) => tx.query<T>(sql));

let db: PGlite;
let committeeId: string;
let meetingId: string;

async function approvedVersion(): Promise<string> {
  const d = await q<{ id: string }>(db, U.sec, `SELECT public.minutes_draft_create('${meetingId}', 'Body') AS id`);
  await q(db, U.chair, `SELECT public.minutes_approve('${d.rows[0].id}')`);
  return d.rows[0].id;
}
const status = async (id: string) =>
  (await db.query<{ status: string }>(`SELECT status FROM public.minutes_versions WHERE id = '${id}'`)).rows[0].status;
const sign = (uid: string, id: string, hash = HASH) =>
  q(db, uid, `SELECT public.signature_attest('minutes_version', '${id}', '${hash}', 'ATTEST')`);

beforeAll(async () => {
  db = await migratedDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES
      ('${U.chair}', 'chair@a3'), ('${U.sec}', 'sec@a3'), ('${U.mem}', 'mem@a3'), ('${U.out}', 'out@a3');
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role, division_code) VALUES
      ('${U.chair}', 'Scientist', 'D1'), ('${U.sec}', 'Scientist', 'D1'),
      ('${U.mem}', 'Scientist', 'D1'), ('${U.out}', 'Scientist', 'D1');
    INSERT INTO public.staff ("ID", "Name", "Division", user_id) VALUES
      ('A3-CH', 'Chair', 'D1', '${U.chair}'), ('A3-SE', 'Secretary', 'D1', '${U.sec}'),
      ('A3-ME', 'Member', 'D1', '${U.mem}'), ('A3-OU', 'Outsider', 'D1', '${U.out}');
  `);
  const c = await db.query<{ id: string }>(`
    INSERT INTO public.committees (name, committee_type, chairperson_id, secretary_id, status, confidentiality, sign_policy)
    VALUES ('A3 Committee', 'Review', 'A3-CH', 'A3-SE', 'Active', 'institute', 'CHAIR_SECRETARY') RETURNING id`);
  committeeId = c.rows[0].id;
  const t = await db.query<{ id: string }>(`
    INSERT INTO public.committee_terms (committee_id, term_no, from_on, status)
    VALUES ('${committeeId}', 1, CURRENT_DATE - 30, 'ACTIVE') RETURNING id`);
  await db.exec(`
    INSERT INTO public.committee_memberships (committee_id, term_id, staff_id, seat) VALUES
      ('${committeeId}', '${t.rows[0].id}', 'A3-CH', 'CHAIRPERSON'),
      ('${committeeId}', '${t.rows[0].id}', 'A3-SE', 'MEMBER_SECRETARY'),
      ('${committeeId}', '${t.rows[0].id}', 'A3-ME', 'MEMBER');`);
  const m = await db.query<{ id: string }>(`
    INSERT INTO public.meetings (committee_id, term_id, meeting_date, title, status, stage)
    VALUES ('${committeeId}', '${t.rows[0].id}', CURRENT_DATE, 'A3 Meeting', 'Scheduled', 'HELD') RETURNING id`);
  meetingId = m.rows[0].id;
  await db.exec(`
    INSERT INTO public.meeting_attendance (meeting_id, person_key, staff_id, seat, status) VALUES
      ('${meetingId}', 'A3-CH', 'A3-CH', 'CHAIRPERSON', 'PRESENT'),
      ('${meetingId}', 'A3-SE', 'A3-SE', 'MEMBER_SECRETARY', 'PRESENT'),
      ('${meetingId}', 'A3-ME', 'A3-ME', 'MEMBER', 'ONLINE');`);
}, 180000);

afterAll(async () => { await db?.close(); });

describe('committee minutes guards', () => {
  it('only the chair approves', async () => {
    const d = await q<{ id: string }>(db, U.sec, `SELECT public.minutes_draft_create('${meetingId}', 'x') AS id`);
    await expect(q(db, U.sec, `SELECT public.minutes_approve('${d.rows[0].id}')`)).rejects.toThrow(/Only the chair/);
    await q(db, U.chair, `SELECT public.minutes_approve('${d.rows[0].id}')`);
    expect(await status(d.rows[0].id)).toBe('APPROVED');
  });

  it('refuses outsiders, plain members, unapproved minutes and unknown subjects', async () => {
    const d = await q<{ id: string }>(db, U.sec, `SELECT public.minutes_draft_create('${meetingId}', 'y') AS id`);
    await expect(sign(U.chair, d.rows[0].id)).rejects.toThrow(/Only approved/);
    const v = await approvedVersion();
    await expect(sign(U.out, v)).rejects.toThrow(/chair and the member secretary/);
    await expect(sign(U.mem, v)).rejects.toThrow(/chair and the member secretary/);
    await expect(q(db, U.out, `SELECT public.signature_attest('anything', 'x', '${HASH}')`)).rejects.toThrow(/Unknown signature subject/);
    expect(await status(v)).toBe('APPROVED');
  });

  it('needs both chair and secretary, on the same text, once each', async () => {
    const v = await approvedVersion();
    // A policy change after approval must not change who signs this version.
    await db.exec(`UPDATE public.committees SET sign_policy = 'ALL_PRESENT' WHERE id = '${committeeId}'`);
    await sign(U.chair, v);
    expect(await status(v)).toBe('APPROVED');
    await expect(sign(U.chair, v)).rejects.toThrow(/already signed/);
    await expect(sign(U.sec, v, 'ffffffff00000000ffffffff00000000')).rejects.toThrow(/differ from the text/);
    await sign(U.sec, v);
    expect(await status(v)).toBe('SIGNED');
    await db.exec(`UPDATE public.committees SET sign_policy = 'CHAIR_SECRETARY' WHERE id = '${committeeId}'`);
    await expect(db.query(`UPDATE public.minutes_versions SET body_markdown = 'tampered' WHERE id = '${v}'`))
      .rejects.toThrow(/cannot be changed/);
  });

  it('ALL_PRESENT needs every present member and refuses absentees', async () => {
    await db.exec(`UPDATE public.committees SET sign_policy = 'ALL_PRESENT' WHERE id = '${committeeId}'`);
    const v = await approvedVersion();
    await expect(sign(U.out, v)).rejects.toThrow(/present at the meeting/);
    await sign(U.chair, v);
    await sign(U.sec, v);
    expect(await status(v)).toBe('APPROVED');
    await expect(db.query(`UPDATE public.meeting_attendance SET status = 'ABSENT' WHERE meeting_id = '${meetingId}' AND staff_id = 'A3-ME'`))
      .rejects.toThrow(/Attendance is locked/);
    await sign(U.mem, v);
    expect(await status(v)).toBe('SIGNED');
    await db.exec(`UPDATE public.committees SET sign_policy = 'CHAIR_SECRETARY' WHERE id = '${committeeId}'`);
  });

  it('a reader without a seat sees only signed minutes and cannot comment', async () => {
    const d = await q<{ id: string }>(db, U.sec, `SELECT public.minutes_draft_create('${meetingId}', 'secret draft') AS id`);
    const seen = await q<{ status: string }>(db, U.out, `SELECT status FROM public.minutes_versions WHERE meeting_id = '${meetingId}'`);
    expect(seen.rows.length).toBeGreaterThan(0);
    expect(seen.rows.every((r) => ['SIGNED', 'ISSUED', 'CONFIRMED'].includes(r.status))).toBe(true);
    const member = await q(db, U.mem, `SELECT id FROM public.minutes_versions WHERE id = '${d.rows[0].id}'`);
    expect(member.rows.length).toBe(1);
    await expect(q(db, U.out, `SELECT public.minutes_comment_add('${d.rows[0].id}', 'hi')`)).rejects.toThrow(/Not authorized/);
  });
});

describe('minutes lifecycle', () => {
  const meeting = async (no: number, stage: string) => (await db.query<{ id: string }>(`
    INSERT INTO public.meetings (committee_id, meeting_date, title, status, stage, meeting_no)
    VALUES ('${committeeId}', CURRENT_DATE + ${no}, 'A3 Meeting ${no}', 'Scheduled', '${stage}', ${no}) RETURNING id`)).rows[0].id;
  const body = async (id: string) =>
    (await db.query<{ body_markdown: string }>(`SELECT body_markdown FROM public.minutes_versions WHERE id = '${id}'`)).rows[0].body_markdown;

  it('edits only drafts, resolves comments, issues, confirms at N+1 and corrects', async () => {
    await db.exec(`UPDATE public.meetings SET meeting_no = 1 WHERE id = '${meetingId}'`);
    const next = await meeting(2, 'PLANNED');
    const later = await meeting(3, 'HELD');

    const d = (await q<{ id: string }>(db, U.sec, `SELECT public.minutes_draft_create('${meetingId}', 'v1') AS id`)).rows[0].id;
    await expect(q(db, U.mem, `SELECT public.minutes_update_draft('${d}', 'x')`)).rejects.toThrow(/Not authorized/);
    await q(db, U.sec, `SELECT public.minutes_update_draft('${d}', 'Final text')`);
    expect(await body(d)).toBe('Final text');
    const c = (await q<{ id: string }>(db, U.mem, `SELECT public.minutes_comment_add('${d}', 'typo') AS id`)).rows[0].id;
    await q(db, U.sec, `SELECT public.minutes_resolve_comment('${c}', 'fixed')`);
    await q(db, U.sec, `SELECT public.minutes_circulate('${d}')`);
    await expect(q(db, U.sec, `SELECT public.minutes_update_draft('${d}', 'late')`)).rejects.toThrow(/Only DRAFT/);

    await q(db, U.chair, `SELECT public.minutes_approve('${d}')`);
    await expect(q(db, U.sec, `SELECT public.minutes_issue('${d}')`)).rejects.toThrow(/Only signed/);
    await sign(U.chair, d);
    await sign(U.sec, d);
    await q(db, U.sec, `SELECT public.minutes_issue('${d}')`);
    expect(await status(d)).toBe('ISSUED');
    const notes = await db.query(`SELECT 1 FROM public.notifications WHERE dedupe_key = 'minutes-issued:${d}'`);
    expect(notes.rows.length).toBe(3);

    await expect(q(db, U.sec, `SELECT public.minutes_confirm('${d}', '${later}')`)).rejects.toThrow(/next meeting/);
    await expect(q(db, U.sec, `SELECT public.minutes_confirm('${d}', '${next}')`)).rejects.toThrow(/must be held/);
    await db.exec(`UPDATE public.meetings SET stage = 'HELD' WHERE id = '${next}'`);
    await q(db, U.sec, `SELECT public.minutes_confirm('${d}', '${next}')`);
    expect(await status(d)).toBe('CONFIRMED');

    await expect(q(db, U.sec, `SELECT public.minutes_corrigendum('${d}', '')`)).rejects.toThrow(/reason/);
    const fix = (await q<{ id: string }>(db, U.sec, `SELECT public.minutes_corrigendum('${d}', 'wrong date') AS id`)).rows[0].id;
    expect(await status(fix)).toBe('DRAFT');
    expect(await body(d)).toBe('Final text');
    expect(await status(d)).toBe('CONFIRMED');
  });
});
