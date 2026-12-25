// @vitest-environment node
// Phase 1 Part C: One-Door fields on helpdesk_create_ticket, and a confidential
// ticket stays hidden from the person it is against (20261203000002).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const SUB = '61000000-0000-0000-0000-000000000001';
const ADMIN = '61000000-0000-0000-0000-000000000002';
const OTHER_ADMIN = '61000000-0000-0000-0000-000000000003';

let db: PGlite;

beforeAll(async () => {
  db = await migratedDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${SUB}', 'sub@t.local'), ('${ADMIN}', 'adm@t.local'), ('${OTHER_ADMIN}', 'adm2@t.local');
    INSERT INTO public.user_roles (user_id, role) VALUES ('${ADMIN}', 'SystemAdmin'), ('${OTHER_ADMIN}', 'SystemAdmin')
      ON CONFLICT DO NOTHING;
  `);
}, 180000);

afterAll(async () => { await db?.close(); });

const create = (key: string | null, confidential: boolean, against: string | null, caller = SUB) =>
  as(db, caller, async tx => (await tx.query<{ id: string }>(
    `SELECT public.helpdesk_create_ticket('Subject', 'HRGrievance', 'Low', 'Body', $1, $2, $3, $4) AS id`,
    [caller, key, confidential, against])).rows[0].id);

const visible = (user: string, id: string) =>
  as(db, user, async tx => (await tx.query(`SELECT 1 FROM public.tickets WHERE id = $1`, [id])).rows.length);

describe('helpdesk_create_ticket One-Door fields (CD3)', () => {
  it('stores request_key, is_confidential and against_user_id', async () => {
    const id = await create('complaint', true, ADMIN);
    const row = (await db.query<{ request_key: string; is_confidential: boolean; against_user_id: string }>(
      `SELECT request_key, is_confidential, against_user_id FROM public.tickets WHERE id = $1`, [id])).rows[0];
    expect(row).toEqual({ request_key: 'complaint', is_confidential: true, against_user_id: ADMIN });
  });

  it('still works with the old five arguments', async () => {
    const id = await as(db, SUB, async tx => (await tx.query<{ id: string }>(
      `SELECT public.helpdesk_create_ticket('Fan', 'Infrastructure', 'Low', 'Lab', $1) AS id`, [SUB])).rows[0].id);
    expect(id).toBeTruthy();
  });

  it('rejects an unknown request_key', async () => {
    await expect(create('no-such-key', false, null)).rejects.toThrow(/foreign key/);
  });

  it('rejects against_user_id without is_confidential', async () => {
    await expect(create('complaint', false, ADMIN)).rejects.toThrow(/against_user_id needs a confidential ticket/);
  });

  it('rejects a ticket against its own submitter', async () => {
    await expect(create('complaint', true, SUB)).rejects.toThrow(/cannot be against its submitter/);
  });
});

describe('confidential ticket visibility (CD3)', () => {
  it('the person it is against cannot read it, even as admin; the submitter can', async () => {
    const id = await create('complaint', true, ADMIN);
    expect(await visible(ADMIN, id)).toBe(0);
    expect(await visible(SUB, id)).toBe(1);
    const events = await as(db, ADMIN, async tx =>
      (await tx.query(`SELECT 1 FROM public.ticket_events WHERE ticket_id = $1`, [id])).rows.length);
    expect(events).toBe(0);
  });

  it('the admin still reads a confidential ticket that is not about them', async () => {
    const id = await create('complaint', true, null);
    expect(await visible(ADMIN, id)).toBe(1);
  });
});

describe('the subject cannot act on the ticket or read its audit trail', () => {
  let id: string;
  beforeAll(async () => { id = await create('complaint', true, ADMIN); });

  it('definer RPCs refuse the subject with "Ticket not found"', async () => {
    const run = (sql: string) => as(db, ADMIN, tx => tx.query(sql, [id, ADMIN]));
    await expect(run(`SELECT public.helpdesk_update_status($1, 'InProgress', $2)`)).rejects.toThrow(/Ticket not found/);
    await expect(run(`SELECT public.helpdesk_assign_ticket($1, $2, $2)`)).rejects.toThrow(/Ticket not found/);
    await expect(run(`SELECT public.helpdesk_add_response($1, $2, 'hello')`)).rejects.toThrow(/Ticket not found/);
  });

  it('nobody can reassign it to the person it is about', async () => {
    await expect(as(db, OTHER_ADMIN, tx => tx.query(
      `SELECT public.helpdesk_assign_ticket($1, $2, $3)`, [id, ADMIN, OTHER_ADMIN])))
      .rejects.toThrow(/cannot be assigned to the person it is about/);
  });

  it('another admin can still act on it and sees its audit rows; the subject sees none', async () => {
    await as(db, OTHER_ADMIN, tx => tx.query(`SELECT public.helpdesk_add_response($1, $2, 'noted')`, [id, OTHER_ADMIN]));
    const audit = (user: string) => as(db, user, async tx => (await tx.query(
      `SELECT 1 FROM public.audit_log
        WHERE (entity_type = 'ticket' AND entity_id = $1)
           OR (entity_type = 'ticket_response' AND changes ->> 'ticket_id' = $1::text)`, [id])).rows.length);
    expect(await audit(OTHER_ADMIN)).toBeGreaterThanOrEqual(2);
    expect(await audit(ADMIN)).toBe(0);
  });
});
