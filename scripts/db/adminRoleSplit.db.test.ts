// @vitest-environment node
// HR Admin and IT Admin do the daily work; MasterAdmin gets a task only while nobody else covers the role.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb, sqlFile } from './pgliteHarness';

const u = (n: string) => `f8000000-0000-0000-0000-0000000000${n}`;
const U = { master: u('01'), hr: u('02'), it: u('03'), sci: u('04'), acting: u('05'), dir: u('06'), fin: u('07'), pme: u('08'), bd: u('09') } as const;

let db: PGlite;

/** Only these people hold roles; everyone has signed in unless named in `neverSignedIn`. */
async function people(roles: Partial<Record<keyof typeof U, string[]>>, neverSignedIn: (keyof typeof U)[] = []) {
  await db.exec(`DELETE FROM public.user_roles; DELETE FROM public.acting_assignments;
    UPDATE public.staff SET archived_on = NULL WHERE "ID" = 'F8-HR';
    UPDATE public.user_profiles SET last_seen_at = now()`);
  for (const [who, list] of Object.entries(roles)) {
    for (const role of list) {
      await db.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, $2)`, [U[who as keyof typeof U], role]);
    }
  }
  for (const who of neverSignedIn) {
    await db.query(`UPDATE public.user_profiles SET last_seen_at = NULL WHERE user_id = $1`, [U[who]]);
  }
}
const MASTER = ['MasterAdmin', 'HRAdmin', 'SystemAdmin'];
const onDuty = async (who: keyof typeof U, ...roles: string[]) =>
  (await as(db, U[who], (tx) => tx.query<{ d: boolean }>(`SELECT public.caller_on_duty($1::text[]) AS d`, [roles]))).rows[0].d;

beforeAll(async () => {
  db = await migratedDb();
  const ids = Object.values(U);
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${ids.map((id, i) => `('${id}', 'f8-${i}@x')`).join(', ')};
    INSERT INTO public.user_profiles (user_id, active_role) VALUES ${ids.map((id) => `('${id}', 'DefaultUser')`).join(', ')}
      ON CONFLICT (user_id) DO NOTHING;
    INSERT INTO public.divisions ("divCode", "divName") VALUES ('D1', 'Div 1') ON CONFLICT DO NOTHING;
    INSERT INTO public.staff ("ID", "Name", "Division", user_id) VALUES ('F8-HR', 'Hr', 'D1', '${U.hr}'), ('F8-SCI', 'Sci', 'D1', '${U.sci}');`);
}, 120_000);

afterAll(async () => { await db?.close(); });

describe('the "covered" rule', () => {
  it('gives the work to MasterAdmin when nobody has the role', async () => {
    await people({ master: MASTER, sci: ['Scientist'] });
    expect(await onDuty('master', 'HRAdmin')).toBe(true);
    expect(await onDuty('sci', 'HRAdmin')).toBe(false);
  });

  it('gives it to both while the holder has never signed in', async () => {
    await people({ master: MASTER, hr: ['HRAdmin'] }, ['hr']);
    expect([await onDuty('master', 'HRAdmin'), await onDuty('hr', 'HRAdmin')]).toEqual([true, true]);
  });

  it('gives it to the holder only, once they have signed in', async () => {
    await people({ master: MASTER, hr: ['HRAdmin'] });
    expect([await onDuty('master', 'HRAdmin'), await onDuty('hr', 'HRAdmin')]).toEqual([false, true]);
  });

  it('does not count a person who has left', async () => {
    await people({ master: MASTER, hr: ['HRAdmin'] });
    await db.exec(`UPDATE public.staff SET archived_on = '2026-12-01' WHERE "ID" = 'F8-HR'`);
    expect(await onDuty('master', 'HRAdmin')).toBe(true);
  });

  it('counts an acting Director for the days of the charge', async () => {
    await people({ master: MASTER, acting: ['Scientist'] });
    await db.exec(`INSERT INTO public.acting_assignments (role, acting_user_id, from_on, to_on, order_ref)
      VALUES ('Director', '${U.acting}', public.ist_today(), public.ist_today(), 'O1')`);
    expect([await onDuty('master', 'Director'), await onDuty('acting', 'Director')]).toEqual([false, true]);
    await db.exec(`UPDATE public.acting_assignments SET from_on = public.ist_today() - 9, to_on = public.ist_today() - 1`);
    expect([await onDuty('master', 'Director'), await onDuty('acting', 'Director')]).toEqual([true, false]);
  });

  it('needs only one of several roles to be covered', async () => {
    await people({ master: MASTER, hr: ['HRAdmin'] });
    expect(await onDuty('master', 'HRAdmin', 'Director')).toBe(false);
    expect(await onDuty('hr', 'HRAdmin', 'Director')).toBe(true);
  });

  it('keeps a role that MasterAdmin was given on purpose', async () => {
    await people({ master: [...MASTER, 'PME'] });
    expect(await onDuty('master', 'PME')).toBe(true);
  });

  it('does not list the holders to a signed-in person', async () => {
    await people({ sci: ['Scientist'] });
    await expect(as(db, U.sci, (tx) => tx.query(`SELECT * FROM public.duty_holders(ARRAY['HRAdmin'])`))).rejects.toThrow(/permission denied/i);
  });

  it('shows the cover of the office roles to MasterAdmin only', async () => {
    await people({ master: MASTER, hr: ['HRAdmin'], pme: ['PME'] }, ['pme']);
    const q = `SELECT role, holders, covered FROM public.admin_role_cover() ORDER BY role`;
    await expect(as(db, U.hr, (tx) => tx.query(q))).rejects.toThrow(/not authorized/i);
    expect((await as(db, U.master, (tx) => tx.query(q))).rows).toEqual([
      { role: 'BD', holders: 0, covered: false },
      { role: 'Director', holders: 0, covered: false },
      { role: 'FinanceAdmin', holders: 0, covered: false },
      { role: 'HRAdmin', holders: 1, covered: true },
      { role: 'PME', holders: 1, covered: false },
      { role: 'SystemAdmin', holders: 0, covered: false },
    ]);
  });
});

describe('giving roles', () => {
  const setRoles = (who: keyof typeof U, target: string, roles: string[], division: string | null = null) =>
    as(db, U[who], (tx) => tx.query(`SELECT public.admin_set_user_roles($1, $2::text[], $3, $4)`, [target, roles, roles[0], division]));
  const rolesOf = async (id: string) =>
    (await db.query<{ role: string }>(`SELECT role FROM public.user_roles WHERE user_id = $1 ORDER BY role`, [id])).rows.map((r) => r.role);

  it('IT Admin cannot give or remove an admin role or the Director role', async () => {
    await people({ master: MASTER, it: ['SystemAdmin'], dir: ['Director', 'Scientist'], sci: ['Scientist'] });
    await expect(setRoles('it', U.it, ['SystemAdmin', 'MasterAdmin'])).rejects.toThrow(/only a MasterAdmin can give or remove this role: MasterAdmin/);
    for (const role of ['Director', 'HRAdmin', 'FinanceAdmin', 'SystemAdmin']) {
      await expect(setRoles('it', U.sci, ['Scientist', role])).rejects.toThrow(new RegExp(`only a MasterAdmin .*: ${role}`));
    }
    await expect(setRoles('it', U.dir, ['Scientist'])).rejects.toThrow(/only a MasterAdmin .*: Director/);
    expect([await rolesOf(U.it), await rolesOf(U.sci), await rolesOf(U.dir)]).toEqual([['SystemAdmin'], ['Scientist'], ['Director', 'Scientist']]);
  });

  it('IT Admin gives other roles, and edits the division of a person with an admin role', async () => {
    await people({ master: MASTER, it: ['SystemAdmin'], sci: ['Scientist'], fin: ['Scientist', 'FinanceAdmin'] });
    await setRoles('it', U.sci, ['HOD'], 'D1');
    expect(await rolesOf(U.sci)).toEqual(['HOD']);
    await setRoles('it', U.fin, ['Scientist', 'FinanceAdmin'], 'D1');
    expect((await db.query(`SELECT DISTINCT division_code FROM public.user_roles WHERE user_id = '${U.fin}'`)).rows).toEqual([{ division_code: 'D1' }]);
  });

  it('IT Admin cannot approve a request for an admin role', async () => {
    await people({ master: MASTER, it: ['SystemAdmin'], sci: ['DefaultUser'] });
    const id = (await db.query<{ id: string }>(`INSERT INTO public.access_requests (user_id, email, requested_roles)
      VALUES ('${U.sci}', 'f8-3@x', ARRAY['HRAdmin','Scientist']) RETURNING id`)).rows[0].id;
    const approve = (who: keyof typeof U, roles: string[]) =>
      as(db, U[who], (tx) => tx.query(`SELECT public.approve_access_request($1, $2::text[], NULL)`, [id, roles]));
    await expect(approve('it', ['HRAdmin'])).rejects.toThrow(/only a MasterAdmin .*: HRAdmin/);
    expect((await db.query(`SELECT status FROM public.access_requests WHERE id = '${id}'`)).rows).toEqual([{ status: 'PENDING' }]);
    // The admin role that was asked for still waits for a MasterAdmin.
    await approve('it', ['Scientist']);
    expect(await rolesOf(U.sci)).toEqual(['Scientist']);
    const request = async () => (await db.query(`SELECT status, requested_roles FROM public.access_requests WHERE id = '${id}'`)).rows;
    expect(await request()).toEqual([{ status: 'PENDING', requested_roles: ['HRAdmin'] }]);
    await approve('master', ['HRAdmin']);
    expect(await rolesOf(U.sci)).toEqual(['HRAdmin', 'Scientist']);
    expect(await request()).toEqual([{ status: 'APPROVED', requested_roles: ['HRAdmin'] }]);
  });

  it('a new MasterAdmin also gets HR Admin and IT Admin', async () => {
    await people({ master: MASTER, sci: ['Scientist'] });
    await setRoles('master', U.sci, ['Scientist', 'MasterAdmin']);
    expect(await rolesOf(U.sci)).toEqual(['HRAdmin', 'MasterAdmin', 'Scientist', 'SystemAdmin']);
  });

  it('MasterAdmin can give Business Development', async () => {
    await people({ master: MASTER, sci: ['Scientist'] });
    await setRoles('master', U.sci, ['BD']);
    expect(await rolesOf(U.sci)).toEqual(['BD']);
  });

  it('a MasterAdmin always remains', async () => {
    await people({ master: MASTER, it: ['SystemAdmin'] });
    await expect(setRoles('master', U.master, ['HRAdmin', 'SystemAdmin'])).rejects.toThrow(/cannot remove your own MasterAdmin role/);
    expect(await rolesOf(U.master)).toEqual(['HRAdmin', 'MasterAdmin', 'SystemAdmin']);
  });
});

describe('the migration on existing data', () => {
  it('gives HR Admin and IT Admin to a MasterAdmin who is there already', async () => {
    await people({ master: ['MasterAdmin'] });
    const sql = sqlFile('supabase/migrations/20270102000001_admin_role_split.sql');
    await db.exec(sql);
    await db.exec(sql); // harmless when it runs twice
    expect((await db.query(`SELECT role FROM public.user_roles ORDER BY role`)).rows).toEqual([{ role: 'HRAdmin' }, { role: 'MasterAdmin' }, { role: 'SystemAdmin' }]);
  });
});

describe('holidays', () => {
  it('HR Admin keeps the list; a scientist cannot', async () => {
    await people({ hr: ['HRAdmin'], sci: ['Scientist'] });
    const add = (who: keyof typeof U, day: string) => as(db, U[who], (tx) =>
      tx.query(`INSERT INTO public.holidays (holiday_date, name, holiday_type, year) VALUES ('${day}', 'Test', 'Institute', 2031)`));
    await add('hr', '2031-01-06');
    const n = await as(db, U.hr, (tx) => tx.query(`UPDATE public.holidays SET name = 'Test 2' WHERE holiday_date = '2031-01-06' RETURNING 1`));
    expect(n.rows).toHaveLength(1);
    await expect(add('sci', '2031-01-07')).rejects.toThrow(/row-level security/i);
    const d = await as(db, U.hr, (tx) => tx.query(`DELETE FROM public.holidays WHERE holiday_date = '2031-01-06' RETURNING 1`));
    expect(d.rows).toHaveLength(1);
  });
});

describe('work goes to the person who has the role', () => {
  const [proposal, change, task] = [u('a1'), u('a2'), u('a3')];
  const everyone = { master: MASTER, hr: ['HRAdmin'], it: ['SystemAdmin'], dir: ['Director'], fin: ['FinanceAdmin'], pme: ['PME'], bd: ['BD'], sci: ['Scientist'] };
  const without = (who: keyof typeof everyone) => Object.fromEntries(Object.entries(everyone).filter(([k]) => k !== who));
  const name = Object.fromEntries(Object.entries(U).map(([k, v]) => [v, k]));

  const decides = async (who: keyof typeof U, subject: string) =>
    (await as(db, U[who], (tx) => tx.query(`SELECT 1 FROM public.my_decisions() WHERE subject_id = '${subject}'`))).rows.length;
  const steps = async (who: keyof typeof U) =>
    (await as(db, U[who], (tx) => tx.query(`SELECT 1 FROM public.my_change_steps()`))).rows.length;
  /** Runs the reminders and says who got the ones with this key. */
  const told = async (key: string, ...sweeps: string[]) => {
    await db.exec(`DELETE FROM public.notifications`);
    for (const s of sweeps) await db.exec(`SELECT public.${s}()`);
    return (await db.query<{ user_id: string }>(
      `SELECT DISTINCT user_id FROM public.notifications WHERE dedupe_key LIKE '${key}%'`)).rows.map((r) => name[r.user_id]).sort();
  };
  const ticketFor = async (category: string) =>
    name[(await db.query<{ id: string }>(`SELECT public.route_ticket('${category}', '${U.bd}') AS id`)).rows[0].id];

  beforeAll(async () => {
    await db.exec(`
      INSERT INTO public.projects ("ProjectID", "ProjectNo", "DivisionCode") VALUES ('F8-P', 'F8-P', 'D1');
      INSERT INTO public.proposals (id, title, pi_user_id, pi_name, created_by, status, division_code)
        VALUES ('${proposal}', 'P', '${U.sci}', 'Sci', '${U.sci}', 'SUBMITTED', 'D1');
      INSERT INTO public.proposal_review_steps (proposal_id, round, seq, kind) VALUES ('${proposal}', 1, 1, 'PME_VETTING');
      INSERT INTO public.project_change_requests (id, project_id, kind, status, round, created_by)
        VALUES ('${change}', 'F8-P', 'REPHASING', 'UNDER_REVIEW', 1, '${U.sci}');
      INSERT INTO public.project_change_steps (change_id, round, seq, kind) VALUES ('${change}', 1, 1, 'FINANCE');
      INSERT INTO public.project_tasks (id, project_id, title, status, due_date) VALUES ('${task}', 'F8-P', 'T', 'TODO', public.ist_today() - 3);
      INSERT INTO public.contract_staff (id, "Name", "Division", "ContractEndDate") VALUES
        ('F8-C1', 'Soon', 'D1', to_char(public.ist_today() + 20, 'YYYY-MM-DD')),
        ('F8-C2', 'Later', 'D1', to_char(public.ist_today() + 100, 'YYYY-MM-DD'));
      INSERT INTO public.helpdesk_routing (category, target_type, target_id) VALUES ('Infrastructure', 'role', 'HRAdmin')`);
  });

  it('MasterAdmin gets nothing while every role is covered', async () => {
    await people(everyone);
    expect([await decides('pme', proposal), await decides('master', proposal)]).toEqual([1, 0]);
    expect([await decides('fin', change), await decides('master', change)]).toEqual([1, 0]);
    expect([await steps('fin'), await steps('master')]).toEqual([1, 0]);
    expect(await told('contract-end:F8-C1', 'notifications_sweep')).toEqual(['hr']);
    expect(await told('contract-notice:F8-C2', 'contract_notice_sweep')).toEqual(['hr']);
    expect(await told('proposal-desk:', 'notifications_sweep')).toEqual(['pme']);
    expect(await told('change-step:', 'notifications_sweep')).toEqual(['fin']);
    expect(await told('pme-task-overdue:', 'pme_execution_sweep')).toEqual(['pme']);
    expect(await ticketFor('Infrastructure')).toBe('hr');
  });

  it('MasterAdmin gets the work of a role that nobody has', async () => {
    await people(without('fin'));
    expect([await decides('master', change), await steps('master')]).toEqual([1, 1]);
    expect(await told('change-step:', 'notifications_sweep')).toEqual(['master']);
    await people(without('hr'));
    expect(await told('contract-end:F8-C1', 'notifications_sweep')).toEqual(['master']);
    expect(await told('contract-notice:F8-C2', 'contract_notice_sweep')).toEqual(['master']);
    expect(await ticketFor('Infrastructure')).toBe('master');
    await people(without('pme'));
    expect(await decides('master', proposal)).toBe(1);
    expect(await told('pme-task-overdue:', 'pme_execution_sweep')).toEqual(['master']);
  });

  it('a ticket does not wait with an HR Admin who never signed in', async () => {
    await people(everyone, ['hr']);
    expect(await ticketFor('Infrastructure')).toBe('master');
    expect(await told('contract-end:F8-C1', 'notifications_sweep')).toEqual(['hr', 'master']);
  });

  it('MasterAdmin still gets every number in the weekly digest, as the Director does', async () => {
    await people(everyone);
    await db.exec(`DELETE FROM public.notifications; SELECT public.metric_digest_run()`);
    const body = async (who: keyof typeof U) => (await db.query<{ body: string }>(
      `SELECT body FROM public.notifications WHERE kind = 'metric-digest' AND user_id = $1`, [U[who]])).rows[0].body;
    expect(await body('master')).toBe(await body('dir'));
    expect(await body('master')).not.toBe(await body('hr'));
  });

  it('a person who takes part does not cover the step, because they may not record it', async () => {
    // The PME leads the proposal and the finance person is in the project team: both steps are for somebody else.
    await people(everyone);
    await db.exec(`UPDATE public.proposals SET pi_user_id = '${U.pme}' WHERE id = '${proposal}';
      INSERT INTO public.staff ("ID", "Name", "Division", user_id) VALUES ('F8-FIN', 'Fin', 'D1', '${U.fin}');
      INSERT INTO public.project_team_members (project_id, staff_id, role_in_project) VALUES ('F8-P', 'F8-FIN', 'CO_PI')`);
    try {
      expect([await decides('pme', proposal), await decides('master', proposal)]).toEqual([0, 1]);
      expect([await decides('fin', change), await decides('master', change)]).toEqual([0, 1]);
      expect([await steps('fin'), await steps('master')]).toEqual([0, 1]);
      expect(await told('proposal-desk:', 'notifications_sweep')).toEqual(['master']);
      expect(await told('change-step:', 'notifications_sweep')).toEqual(['master']);
      await db.exec(`UPDATE public.proposals SET pi_user_id = '${U.dir}', status = 'RECOMMENDED', track = 'ULIP' WHERE id = '${proposal}';
        UPDATE public.proposal_review_steps SET kind = 'DIRECTOR_APPROVAL' WHERE proposal_id = '${proposal}'`);
      expect([await decides('dir', proposal), await decides('master', proposal)]).toEqual([0, 1]);
      expect(await told('proposal-desk:', 'notifications_sweep')).toEqual(['master']);
      await db.exec(`UPDATE public.proposals SET pi_user_id = '${U.sci}' WHERE id = '${proposal}'`);
      expect([await decides('dir', proposal), await decides('master', proposal)]).toEqual([1, 0]);
    } finally {
      await db.exec(`UPDATE public.proposals SET pi_user_id = '${U.sci}', status = 'SUBMITTED', track = NULL WHERE id = '${proposal}';
        UPDATE public.proposal_review_steps SET kind = 'PME_VETTING' WHERE proposal_id = '${proposal}';
        DELETE FROM public.project_team_members WHERE project_id = 'F8-P'; DELETE FROM public.staff WHERE "ID" = 'F8-FIN'`);
    }
  });

  it('BD reminders, outside experts and repeated Ask SURYA misuse follow the same rule', async () => {
    await db.exec(`INSERT INTO public.mous (id, partner_name, status, valid_until) VALUES ('${u('a5')}', 'M', 'Active', public.ist_today() + 20);
      INSERT INTO public.query_log (user_id, question, answer, mode, refusal_reason, created_at)
        SELECT '${U.sci}', 'q', 'a', 'ask', 'out_of_scope', now() - interval '1 day' FROM generate_series(1, 7)`);
    await people(everyone);
    expect(await told('bd-mou-exp:', 'bd_expiry_and_deadline_sweep')).toEqual(['bd', 'dir']);
    expect(await told('mou-expiry:', 'notifications_sweep')).toEqual(['dir']);
    expect(await told('ask-scope:', 'ask_scope_sweep')).toEqual(['hr']);
    await people(without('hr'));
    expect(await told('ask-scope:', 'ask_scope_sweep')).toEqual(['master']);
  });
});
