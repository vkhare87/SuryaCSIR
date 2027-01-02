// @vitest-environment node
// my_decisions(): work plans, papers, project-staff leave, instrument bookings, and steps only at their turn.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `f7000000-0000-0000-0000-0000000000${n}`;
const U = {
  dir: u('01'), hodA: u('02'), hodB: u('03'), sciA: u('04'), piA: u('05'),
  projStaff: u('06'), incharge: u('07'), unlinked: u('08'), pme: u('09'),
} as const;

const PERSON = u('a0');
const awp = u('b1');
const awpWithoutOfficer = u('b2');
const revision = u('b3');
const paperOfSci = u('c1');
const paperOfHodA = u('c2');
const paperOfDivisionWithoutHead = u('c3');
const draftPaper = u('c4');
const leave = u('d1');
const leave2 = u('d2');
const booking = u('e1');
const ownBooking = u('e2');
const pastBooking = u('e3');
const proposal = u('f1');
const change = u('f2');
const completion = u('f3');
const progressReport = u('f4');

let db: PGlite;

const kinds = async (uid: string, subjectId: string) =>
  (await as(db, uid, (tx) => tx.query<{ kind: string }>(
    `SELECT kind FROM public.my_decisions() WHERE subject_id = '${subjectId}'`))).rows.map((r) => r.kind);
const row = async (uid: string, subjectId: string) =>
  (await as(db, uid, (tx) => tx.query<Record<string, unknown>>(
    `SELECT title, link, quick, requester_user_id FROM public.my_decisions() WHERE subject_id = '${subjectId}'`))).rows[0];

beforeAll(async () => {
  db = await migratedDb();
  const ids = Object.values(U);
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${ids.map((id, i) => `('${id}', 'f7-${i}@x')`).join(', ')};
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role, division_code) VALUES
      ('${U.dir}', 'Director', NULL), ('${U.hodA}', 'HOD', 'D1'), ('${U.hodB}', 'HOD', 'D2'),
      ('${U.sciA}', 'Scientist', 'D1'), ('${U.piA}', 'Scientist', 'D1'), ('${U.projStaff}', 'ProjectStaff', 'D1'),
      ('${U.incharge}', 'Technician', 'D1'), ('${U.unlinked}', 'Scientist', 'D1'), ('${U.pme}', 'PME', NULL);
    INSERT INTO public.user_profiles (user_id, active_role)
      SELECT user_id, role FROM public.user_roles
      ON CONFLICT (user_id) DO UPDATE SET active_role = EXCLUDED.active_role;
    INSERT INTO public.divisions ("divCode", "divName", "divHoDID") VALUES
      ('D1', 'Div 1', 'F7-HA'), ('D2', 'Div 2', 'F7-HB'), ('D3', 'Div 3', NULL)
      ON CONFLICT ("divCode") DO UPDATE SET "divHoDID" = EXCLUDED."divHoDID";
    INSERT INTO public.staff ("ID", "Name", "Division", user_id) VALUES
      ('F7-DIR', 'Dir', 'DIR', '${U.dir}'), ('F7-HA', 'Hod A', 'D1', '${U.hodA}'), ('F7-HB', 'Hod B', 'D2', '${U.hodB}'),
      ('F7-SA', 'Sci A', 'D1', '${U.sciA}'), ('F7-PI', 'Pi A', 'D1', '${U.piA}'), ('F7-IC', 'In Charge', 'D1', '${U.incharge}');

    INSERT INTO public.pms_awps (id, staff_id, scientist_user_id, reporting_year, status, part_a, reporting_officer_id, reviewing_officer_id, submitted_at) VALUES
      ('${awp}', 'F7-SA', '${U.sciA}', '2026-27', 'WITH_RO', '{"name":"Sci A"}', 'F7-HA', 'F7-HB', now()),
      ('${awpWithoutOfficer}', 'F7-PI', '${U.piA}', '2026-27', 'WITH_RO', '{}', NULL, NULL, now());
    INSERT INTO public.pms_awp_revisions (id, awp_id, initiated_by, reasons, before, after) VALUES
      ('${revision}', '${awp}', '${U.sciA}', 'The sponsor changed the scope.', '{}', '{}');

    INSERT INTO public.publication_files (id, title, division_code, status, created_by) VALUES
      ('${paperOfSci}', 'Sci paper', 'D1', 'ETHICS_CHECK', '${U.sciA}'),
      ('${paperOfHodA}', 'HoD paper', 'D1', 'ETHICS_CHECK', '${U.hodA}'),
      ('${paperOfDivisionWithoutHead}', 'Loose paper', 'D3', 'ETHICS_CHECK', '${U.sciA}'),
      ('${draftPaper}', 'Draft paper', 'D1', 'DRAFT', '${U.sciA}');
    INSERT INTO public.publication_author_consents (file_id, pos, name, staff_id) VALUES
      ('${paperOfSci}', 1, 'Pi A', 'F7-PI'), ('${paperOfSci}', 2, 'Outside author', NULL),
      ('${draftPaper}', 1, 'Pi A', 'F7-PI');

    INSERT INTO public.projects ("ProjectID", "ProjectNo", pi_staff_id, "DivisionCode") VALUES ('F7-P1', 'F7-P1', 'F7-PI', 'D1');
    INSERT INTO public.project_staff_persons (id, name, user_id) VALUES ('${PERSON}', 'Ps One', '${U.projStaff}');
    INSERT INTO public.project_engagements (person_id, project_id, position_code, from_on, to_on)
      VALUES ('${PERSON}', 'F7-P1', 'JRF', '2026-01-01', '2027-12-31');
    INSERT INTO public.project_leave_requests (id, person_id, user_id, leave_type, from_on, to_on) VALUES
      ('${leave}', '${PERSON}', '${U.projStaff}', 'CL', '2027-01-04', '2027-01-05'),
      ('${leave2}', '${PERSON}', '${U.projStaff}', 'CL', '2027-02-04', '2027-02-05');

    INSERT INTO public.equipment ("UInsID", "Name") VALUES ('EQ-F7', 'XRD');
    INSERT INTO public.equipment_in_charge (equipment_id, staff_id, from_on) VALUES ('EQ-F7', 'F7-IC', public.ist_today() - 1);
    INSERT INTO public.instrument_bookings (id, equipment_id, requested_by, starts_at, ends_at, purpose) VALUES
      ('${booking}', 'EQ-F7', '${U.sciA}', now() + interval '1 day', now() + interval '25 hours', 'Phase check'),
      ('${ownBooking}', 'EQ-F7', '${U.incharge}', now() + interval '2 days', now() + interval '49 hours', 'Own run'),
      ('${pastBooking}', 'EQ-F7', '${U.sciA}', now() - interval '2 days', now() - interval '47 hours', 'Old run');

    INSERT INTO public.proposals (id, title, pi_user_id, pi_name, created_by, status, division_code)
      VALUES ('${proposal}', 'Prop', '${U.sciA}', 'Sci A', '${U.sciA}', 'UNDER_REVIEW', 'D1');
    INSERT INTO public.project_change_requests (id, project_id, kind, status, round, created_by)
      VALUES ('${change}', 'F7-P1', 'REPHASING', 'UNDER_REVIEW', 1, '${U.piA}');
    INSERT INTO public.project_completion_reports (id, project_id, status, round, created_by)
      VALUES ('${completion}', 'F7-P1', 'UNDER_REVIEW', 1, '${U.piA}');
    INSERT INTO public.proposal_review_steps (proposal_id, round, seq, kind) VALUES
      ('${proposal}', 1, 1, 'PME_VETTING'), ('${proposal}', 1, 2, 'DIRECTOR_APPROVAL');
    INSERT INTO public.project_change_steps (change_id, round, seq, kind) VALUES
      ('${change}', 1, 1, 'PME_VETTING'), ('${change}', 1, 2, 'DIRECTOR_APPROVAL');
    INSERT INTO public.project_completion_steps (report_id, round, seq, kind) VALUES
      ('${completion}', 1, 1, 'PME_VETTING'), ('${completion}', 1, 2, 'DIRECTOR_APPROVAL');
    INSERT INTO public.project_reports (id, project_no, project_name, division_code, period_label, status, submitted_by, project_id)
      VALUES ('${progressReport}', 'F7-P1', 'P One', 'D1', 'Q3', 'SUBMITTED', '${U.piA}', 'F7-P1');
  `);
}, 180000);

afterAll(async () => { await db?.close(); });

describe('my_decisions: every item that waits for the caller', () => {
  it('a login without a staff record sees no rows', async () => {
    const r = await as(db, U.unlinked, (tx) => tx.query(`SELECT 1 FROM public.my_decisions()`));
    expect(r.rows).toHaveLength(0);
  });

  it('decision_ask works for a new item and is refused to another HoD', async () => {
    const ask = `SELECT public.decision_ask('publication_file', '${paperOfSci}', '${U.sciA}', 'Which journal?')`;
    await as(db, U.hodA, (tx) => tx.query(ask));
    for (const x of [U.hodB, U.unlinked]) {
      await expect(as(db, x, (tx) => tx.query(ask))).rejects.toThrow(/waiting on your decision/);
    }
  });

  it('work plan follows RO, RvO, Director', async () => {
    expect(await kinds(U.hodA, awp)).toEqual(['WORK_PLAN_RO']);
    expect(await row(U.hodA, awp)).toEqual({
      title: 'Work plan: Sci A (2026-27)', link: '/pms/awp/inbox', quick: false, requester_user_id: U.sciA });
    expect(await kinds(U.hodB, awp)).toEqual([]);
    await db.exec(`UPDATE public.pms_awps SET status = 'WITH_RVO', ro_at = now() WHERE id = '${awp}'`);
    expect(await kinds(U.hodB, awp)).toEqual(['WORK_PLAN_RVO']);
    expect((await row(U.hodB, awp)).title).toBe('Work plan: Sci A (2026-27)');
    expect(await kinds(U.hodA, awp)).toEqual([]);
    await db.exec(`UPDATE public.pms_awps SET status = 'WITH_DIRECTOR', rvo_at = now() WHERE id = '${awp}'`);
    expect(await kinds(U.dir, awp)).toEqual(['WORK_PLAN_DIRECTOR']);
    expect(await kinds(U.hodB, awp)).toEqual([]);
    expect(await kinds(U.dir, revision)).toEqual(['WORK_PLAN_CHANGE']);
    expect(await kinds(U.hodA, revision)).toEqual([]);
  });

  it('an acting Director does not see work plans, because only the Director can decide them', async () => {
    await db.exec(`INSERT INTO public.acting_assignments (role, acting_user_id, from_on, to_on, order_ref, created_by)
      VALUES ('Director', '${U.incharge}', public.ist_today(), public.ist_today() + 5, 'Tour', '${U.dir}')`);
    const r = await as(db, U.incharge, (tx) => tx.query(`SELECT 1 FROM public.my_decisions() WHERE kind LIKE 'WORK_PLAN%'`));
    expect(r.rows).toHaveLength(0);
    await db.exec(`DELETE FROM public.acting_assignments WHERE acting_user_id = '${U.incharge}'`);
  });

  it('a paper goes to the head of its division; the owner never clears it', async () => {
    expect(await kinds(U.hodA, paperOfSci)).toEqual(['PAPER_CLEARANCE']);
    expect(await row(U.hodA, paperOfSci)).toEqual({
      title: 'Paper to clear: Sci paper', link: '/publication-files', quick: false, requester_user_id: U.sciA });
    expect(await kinds(U.hodB, paperOfSci)).toEqual([]);
    expect(await kinds(U.dir, paperOfSci)).toEqual([]);
    expect(await kinds(U.hodA, paperOfHodA)).toEqual([]);
    expect(await kinds(U.dir, paperOfHodA)).toEqual(['PAPER_CLEARANCE']);
    expect(await kinds(U.dir, paperOfDivisionWithoutHead)).toEqual(['PAPER_CLEARANCE']);
  });

  it('consent shows to an in-house author until given', async () => {
    expect(await kinds(U.piA, paperOfSci)).toEqual(['PAPER_CONSENT']);
    expect((await row(U.piA, paperOfSci)).quick).toBe(true);
    await as(db, U.piA, (tx) => tx.query(`SELECT public.publication_consent('${paperOfSci}', 'Analysis')`));
    expect(await kinds(U.piA, paperOfSci)).toEqual([]);
    expect(await kinds(U.piA, draftPaper)).toEqual([]);
  });

  it('consent does not show to a login that is matched by email only, because it cannot consent', async () => {
    await db.exec(`UPDATE public.staff SET user_id = NULL, "Email" = 'f7-4@x' WHERE "ID" = 'F7-PI';
      UPDATE public.publication_author_consents SET consented_at = NULL WHERE file_id = '${paperOfSci}'`);
    const byEmail = await as(db, U.piA, (tx) => tx.query<{ kind: string }>(
      `SELECT kind FROM public.my_decisions() WHERE subject_id = '${paperOfSci}'`), { email: 'f7-4@x' });
    expect(byEmail.rows).toEqual([]);
    await db.exec(`UPDATE public.staff SET user_id = '${U.piA}' WHERE "ID" = 'F7-PI'`);
    expect(await kinds(U.piA, paperOfSci)).toEqual(['PAPER_CONSENT']);
  });

  it('leave shows to the project leader and the division head only', async () => {
    expect(await kinds(U.piA, leave)).toEqual(['STAFF_LEAVE']);
    expect(await kinds(U.hodA, leave)).toEqual(['STAFF_LEAVE']);
    expect(await row(U.hodA, leave)).toEqual({
      title: 'Leave: Ps One, 2027-01-04 to 2027-01-05', link: '/desk?tab=leave', quick: true, requester_user_id: U.projStaff });
    for (const x of [U.projStaff, U.hodB, U.dir]) expect(await kinds(x, leave)).toEqual([]);
    const nameFor = async (uid: string) => (await as(db, uid, (tx) => tx.query<{ n: string | null }>(
      `SELECT public.project_leave_person_name('${leave}') AS n`))).rows[0].n;
    expect([await nameFor(U.hodA), await nameFor(U.hodB)]).toEqual(['Ps One', null]);
    await as(db, U.piA, (tx) => tx.query(`SELECT public.project_leave_decide('${leave}', 'APPROVED')`));
    expect(await kinds(U.hodA, leave)).toEqual([]);
  });

  it('the Director can still decide leave on the desk page', async () => {
    await as(db, U.dir, (tx) => tx.query(`SELECT public.project_leave_decide('${leave2}', 'APPROVED')`));
    const r = await db.query<{ status: string }>(`SELECT status FROM public.project_leave_requests WHERE id = '${leave2}'`);
    expect(r.rows[0].status).toBe('APPROVED');
  });

  it('a booking shows to the person in charge, not for an own or past booking', async () => {
    expect(await kinds(U.incharge, booking)).toEqual(['INSTRUMENT_BOOKING']);
    expect(await row(U.incharge, booking)).toMatchObject({ link: '/desk?tab=instruments', quick: true, requester_user_id: U.sciA });
    expect(await kinds(U.dir, booking)).toEqual([]);
    expect(await kinds(U.incharge, ownBooking)).toEqual([]);
    expect(await kinds(U.incharge, pastBooking)).toEqual([]);
    await as(db, U.incharge, (tx) => tx.query(`SELECT public.instrument_booking_decide('${booking}', 'APPROVED')`));
    expect(await kinds(U.incharge, booking)).toEqual([]);
  });

  it('a step shows only when it is its turn', async () => {
    const subjects = [proposal, change, completion];
    for (const s of subjects) {
      expect(await kinds(U.dir, s)).toEqual([]);
      expect(await kinds(U.pme, s)).toEqual(['PME_VETTING']);
    }
    for (const t of ['proposal_review_steps', 'project_change_steps', 'project_completion_steps']) {
      await db.exec(`UPDATE public.${t} SET status = 'DONE' WHERE seq = 1`);
    }
    for (const s of subjects) expect(await kinds(U.dir, s)).toEqual(['DIRECTOR_APPROVAL']);
    expect((await row(U.dir, change)).link).toBe('/projects/F7-P1?tab=changes');
    expect((await row(U.dir, completion)).link).toBe('/projects/F7-P1?tab=closure');
    await db.exec(`UPDATE public.proposals SET status = 'REJECTED' WHERE id = '${proposal}';
      UPDATE public.project_change_requests SET status = 'REJECTED' WHERE id = '${change}';
      UPDATE public.project_completion_reports SET status = 'RETURNED' WHERE id = '${completion}'`);
    for (const s of subjects) expect(await kinds(U.dir, s)).toEqual([]);
  });

  it('a step does not show to a person who is a party to the proposal or project', async () => {
    const [ownProposal, ownChange, ownCompletion] = [u('f5'), u('f6'), u('f7')];
    await db.exec(`
      INSERT INTO public.projects ("ProjectID", "ProjectNo", pi_staff_id, "DivisionCode") VALUES ('F7-P2', 'F7-P2', 'F7-DIR', 'D1');
      INSERT INTO public.proposals (id, title, pi_user_id, pi_name, created_by, status, division_code)
        VALUES ('${ownProposal}', 'Own', '${U.dir}', 'Dir', '${U.dir}', 'UNDER_REVIEW', 'D1');
      INSERT INTO public.project_change_requests (id, project_id, kind, status, round, created_by)
        VALUES ('${ownChange}', 'F7-P2', 'REPHASING', 'UNDER_REVIEW', 1, '${U.dir}');
      INSERT INTO public.project_completion_reports (id, project_id, status, round, created_by)
        VALUES ('${ownCompletion}', 'F7-P2', 'UNDER_REVIEW', 1, '${U.dir}');
      INSERT INTO public.proposal_review_steps (proposal_id, round, seq, kind) VALUES ('${ownProposal}', 1, 1, 'DIRECTOR_APPROVAL');
      INSERT INTO public.project_change_steps (change_id, round, seq, kind) VALUES ('${ownChange}', 1, 1, 'DIRECTOR_APPROVAL');
      INSERT INTO public.project_completion_steps (report_id, round, seq, kind) VALUES ('${ownCompletion}', 1, 1, 'DIRECTOR_APPROVAL')`);
    for (const s of [ownProposal, ownChange, ownCompletion]) expect(await kinds(U.dir, s)).toEqual([]);
  });

  it('a progress report goes to the head and the Director, not to PME', async () => {
    expect(await kinds(U.hodA, progressReport)).toEqual(['PROGRESS_REPORT']);
    expect(await kinds(U.dir, progressReport)).toEqual(['PROGRESS_REPORT']);
    expect(await kinds(U.pme, progressReport)).toEqual([]);
    // The page with the review buttons; /edit is for the author only.
    expect((await row(U.hodA, progressReport)).link).toBe(`/reports/${progressReport}`);
  });
});
