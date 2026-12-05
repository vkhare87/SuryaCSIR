// @vitest-environment node
// Phase 5 Part A: supervisor meetings (ST3), project-staff leave (PJ2), grievance review (ST4).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb } from './pgliteHarness';

const u = (n: string) => `d5000000-0000-0000-0000-0000000000${n}`;
const U = { stu: u('01'), sup: u('02'), sci: u('03'), pi: u('04'), ps: u('05'), hod: u('06'), rev: u('07') } as const;

const q = <T = Record<string, unknown>>(db: PGlite, uid: string, sql: string) =>
  as(db, uid, (tx) => tx.query<T>(sql));

let db: PGlite;

beforeAll(async () => {
  db = await migratedDb();
  const ids = Object.values(U);
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${ids.map((id, i) => `('${id}', 'd5-${i}@x')`).join(', ')};
    DELETE FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, role, division_code) VALUES
      ('${U.stu}', 'Student', 'D1'), ('${U.sup}', 'Scientist', 'D1'), ('${U.sci}', 'Scientist', 'D2'),
      ('${U.pi}', 'Scientist', 'D2'), ('${U.ps}', 'ProjectStaff', 'D2'), ('${U.hod}', 'HOD', 'D2'), ('${U.rev}', 'Scientist', 'D2');
    INSERT INTO public.divisions ("divCode", "divName", "divHoDID") VALUES ('D1', 'Div 1', NULL), ('D2', 'Div 2', 'D5-HOD')
      ON CONFLICT ("divCode") DO UPDATE SET "divHoDID" = EXCLUDED."divHoDID";
    INSERT INTO public.staff ("ID", "Name", "Division", user_id) VALUES
      ('D5-SUP', 'Sup', 'D1', '${U.sup}'), ('D5-SCI', 'Sci', 'D2', '${U.sci}'), ('D5-PI', 'Pi', 'D2', '${U.pi}'),
      ('D5-HOD', 'Hod', 'D2', '${U.hod}'), ('D5-REV', 'Rev', 'D2', '${U.rev}');
    INSERT INTO public.phd_students ("EnrollmentNo", "StudentName", "DivisionCode", supervisor_staff_id, user_id)
      VALUES ('PHD-D5', 'Stu', 'D1', 'D5-SUP', '${U.stu}');
    INSERT INTO public.projects ("ProjectID", pi_staff_id, "DivisionCode") VALUES ('D5-P1', 'D5-PI', 'D2');
    INSERT INTO public.project_staff_persons (id, name, user_id) VALUES ('d5000000-0000-0000-0000-00000000aaaa', 'Ps', '${U.ps}');
    INSERT INTO public.project_engagements (person_id, project_id, position_code, from_on, to_on)
      VALUES ('d5000000-0000-0000-0000-00000000aaaa', 'D5-P1', 'JRF', '2026-01-01', '2027-12-31');
    INSERT INTO public.module_desks (desk, user_id) VALUES ('grievance', '${U.rev}');
  `);
}, 180000);

afterAll(async () => { await db?.close(); });

describe('supervisor meetings (ST3)', () => {
  it('only the student and supervisor see notes; only the supervisor confirms, once', async () => {
    const id = (await q<{ id: string }>(db, U.stu, `SELECT public.supervisor_meeting_log(public.ist_today(), 'Chapter 2 plan') AS id`)).rows[0].id;
    await expect(q(db, U.sci, `SELECT public.supervisor_meeting_log(public.ist_today(), 'x')`)).rejects.toThrow(/not linked/);
    expect((await q(db, U.sci, `SELECT 1 FROM public.supervisor_meetings`)).rows.length).toBe(0);
    expect((await q(db, U.sup, `SELECT 1 FROM public.supervisor_meetings WHERE id = '${id}'`)).rows.length).toBe(1);
    await expect(q(db, U.stu, `SELECT public.supervisor_meeting_confirm('${id}')`)).rejects.toThrow(/Only the supervisor/);
    await q(db, U.sup, `SELECT public.supervisor_meeting_confirm('${id}')`);
    await expect(q(db, U.sup, `SELECT public.supervisor_meeting_confirm('${id}')`)).rejects.toThrow(/unconfirmed/);
  });
});

describe('project-staff leave (PJ2)', () => {
  it('refuses an unrelated Scientist; the PI decides and the applicant is told', async () => {
    const id = (await q<{ id: string }>(db, U.ps, `SELECT public.project_leave_apply('CL', public.ist_today() + 1, public.ist_today() + 2) AS id`)).rows[0].id;
    expect((await q(db, U.sci, `SELECT 1 FROM public.project_leave_requests WHERE id = '${id}'`)).rows.length).toBe(0);
    await expect(q(db, U.sci, `SELECT public.project_leave_decide('${id}', 'APPROVED')`)).rejects.toThrow(/project PI/);
    await expect(q(db, U.ps, `SELECT public.project_leave_decide('${id}', 'APPROVED')`)).rejects.toThrow(/project PI/);
    expect((await q(db, U.hod, `SELECT 1 FROM public.project_leave_requests WHERE id = '${id}'`)).rows.length).toBe(1);
    await q(db, U.pi, `SELECT public.project_leave_decide('${id}', 'APPROVED')`);
    expect((await db.query(`SELECT 1 FROM public.notifications WHERE user_id = '${U.ps}' AND dedupe_key = 'pleave:${id}'`)).rows.length).toBe(1);
  });
});

describe('grievance review (ST4)', () => {
  it('hides a grievance from the named reviewer; another officer resolves with a note', async () => {
    const g = (await q<{ id: string }>(db, U.stu, `SELECT public.private_grievance_submit('Academic', 'Supervisor is never available', '${U.rev}') AS id`)).rows[0].id;
    expect((await q(db, U.rev, `SELECT 1 FROM public.private_grievances WHERE id = '${g}'`)).rows.length).toBe(0);
    await expect(q(db, U.rev, `SELECT public.private_grievance_update('${g}', 'IN_REVIEW')`)).rejects.toThrow(/names you/);
    await expect(q(db, U.sci, `SELECT public.private_grievance_update('${g}', 'IN_REVIEW')`)).rejects.toThrow(/grievance desk/);
    await db.exec(`INSERT INTO public.module_desks (desk, user_id) VALUES ('grievance', '${U.sci}')`);
    await expect(q(db, U.sci, `SELECT public.private_grievance_update('${g}', 'RESOLVED')`)).rejects.toThrow(/how it was resolved/);
    await q(db, U.sci, `SELECT public.private_grievance_update('${g}', 'RESOLVED', 'Weekly slot agreed')`);
    const r = await q<{ status: string; resolution: string }>(db, U.stu, `SELECT status, resolution FROM public.private_grievances WHERE id = '${g}'`);
    expect(r.rows[0]).toEqual({ status: 'RESOLVED', resolution: 'Weekly slot agreed' });
  });
});
