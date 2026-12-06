// @vitest-environment node
// Phase 7.2: query_log.doc_nodes and verified answers.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `f7a00000-0000-0000-0000-0000000000${n}`;
const U = { adm: u('01'), hr: u('02'), sci: u('03'), out: u('04') } as const;
const q = <T = Record<string, unknown>>(db: PGlite, uid: string, sql: string, claims = {}) =>
  as(db, uid, (tx) => tx.query<T>(sql), claims);

let db: PGlite;
let docOpen: string;
let docOwn: string;

beforeAll(async () => {
  db = await migratedDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${U.adm}', 'a@x'), ('${U.hr}', 'h@x'), ('${U.sci}', 's@x'), ('${U.out}', 'o@x');
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role) VALUES
      ('${U.adm}', 'SystemAdmin'), ('${U.hr}', 'HRAdmin'), ('${U.sci}', 'Scientist'), ('${U.out}', 'Scientist');`);
  const ins = async (tier: string, path: string) => (await db.query<{ id: string }>(`
    INSERT INTO public.documents (entity_type, entity_id, doc_type, title, storage_bucket, storage_path, file_name, owner_id, access_tier)
    VALUES ('rules', 'x', 'pdf', 'Rule', 'documents', '${path}', 'r.pdf', '${U.out}', '${tier}') RETURNING id`)).rows[0].id;
  docOpen = await ins('institute', 'p/open.pdf');
  docOwn = await ins('owner', 'p/own.pdf');
}, 180000);

afterAll(async () => { await db?.close(); });

const logRow = async (cites: string[], extra = '') => (await db.query<{ id: string }>(`
  INSERT INTO public.query_log (user_id, question, mode, answer, citations, doc_nodes ${extra ? ', refusal_reason' : ''})
  VALUES ('${U.adm}', 'What is the  TA rule?', 'document', 'Up to 3 days.',
          '${JSON.stringify(cites.map((id) => ({ document_id: id, title: 'Rule', node_title: 'TA', page_start: 2, page_end: 2 })))}',
          '[{"document_id":"x","node_title":"TA"}]' ${extra ? `, '${extra}'` : ''}) RETURNING id`)).rows[0].id;

describe('verified answers', () => {
  it('only a 2FA platform admin promotes a cited document answer', async () => {
    const id = await logRow([docOpen]);
    const exp = `public.ist_today() + 90`;
    await expect(q(db, U.hr, `SELECT public.verified_answer_promote('${id}', ${exp})`)).rejects.toThrow(/platform admin/);
    await expect(q(db, U.adm, `SELECT public.verified_answer_promote('${id}', ${exp})`, { aal: 'aal1' })).rejects.toThrow(/platform admin/);
    await expect(q(db, U.adm, `SELECT public.verified_answer_promote('${id}', public.ist_today())`)).rejects.toThrow(/expiry/);
    const refused = await logRow([docOpen], 'no_grounded_answer');
    await expect(q(db, U.adm, `SELECT public.verified_answer_promote('${refused}', ${exp})`)).rejects.toThrow(/with citations/);

    await q(db, U.adm, `SELECT public.verified_answer_promote('${id}', ${exp})`);
    const norm = (await db.query<{ n: string }>(`SELECT question_norm AS n FROM public.verified_answers`)).rows[0].n;
    expect(norm).toBe('what is the ta rule');
    expect((await q(db, U.sci, `SELECT 1 FROM public.verified_answers WHERE question_norm = 'what is the ta rule'`)).rows.length).toBe(1);
    await expect(q(db, U.sci, `INSERT INTO public.verified_answers (question, answer, citations, verified_by, expires_on)
      VALUES ('x', 'y', '[{}]', '${U.sci}', public.ist_today() + 1)`)).rejects.toThrow(/permission denied/);
  });

  it('is hidden from a caller who cannot read a cited document, and once expired', async () => {
    const id = (await db.query<{ id: string }>(`
      INSERT INTO public.query_log (user_id, question, mode, answer, citations)
      VALUES ('${U.adm}', 'Secret?', 'document', 'Hidden.', '[{"document_id":"${docOwn}"}]') RETURNING id`)).rows[0].id;
    await q(db, U.adm, `SELECT public.verified_answer_promote('${id}', public.ist_today() + 30)`);
    expect((await q(db, U.sci, `SELECT 1 FROM public.verified_answers WHERE question_norm = 'secret'`)).rows.length).toBe(0);
    expect((await q(db, U.out, `SELECT 1 FROM public.verified_answers WHERE question_norm = 'secret'`)).rows.length).toBe(1);

    await db.exec(`UPDATE public.verified_answers SET expires_on = public.ist_today() - 1 WHERE question_norm = 'secret'`);
    expect((await q(db, U.out, `SELECT 1 FROM public.verified_answers WHERE question_norm = 'secret'`)).rows.length).toBe(0);
    expect((await q(db, U.adm, `SELECT 1 FROM public.verified_answers WHERE question_norm = 'secret'`)).rows.length).toBe(1);
  });
});
