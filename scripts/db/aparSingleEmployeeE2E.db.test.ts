// @vitest-environment node
// Full single-employee E2E lifecycle test for Technical & Support Staff APAR (Group III).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb, type Tx } from './pgliteHarness';

const U = {
  hr: '91000000-0000-0000-0000-000000000001',
  dir: '91000000-0000-0000-0000-000000000002',
  ro: '91000000-0000-0000-0000-000000000003',
  revo: '91000000-0000-0000-0000-000000000004',
  emp: '91000000-0000-0000-0000-000000000005',
} as const;

const CYCLE = '92000000-0000-0000-0000-000000000001';

const rpc = async (tx: Tx, fn: string, args: unknown[]) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  return (await tx.query<Record<string, unknown>>(`SELECT * FROM public.${fn}(${ph})`, args)).rows;
};

let db: PGlite;

beforeAll(async () => {
  db = await migratedDb();
  const users = Object.values(U).map(id => `('${id}', '${id.slice(-2)}@e2e.local')`).join(', ');
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${users};
    INSERT INTO public.user_roles (user_id, role) VALUES
      ('${U.hr}', 'HRAdmin'),
      ('${U.dir}', 'Director'),
      ('${U.ro}', 'Scientist'),
      ('${U.revo}', 'DivisionHead'),
      ('${U.emp}', 'Technician');
    INSERT INTO public.staff ("ID", "Name", "Group", "Division", "Designation", "Level", "DOB", "DOJ", "DoAPP", "HighestQualification", "CoreArea", "ReportingID", user_id) VALUES
      ('EMP-REVO', 'Dr. Ananya Rao', 'Group IV', 'AMD', 'Chief Scientist', '14', '1970-05-12', '1998-07-01', '2020-01-01', 'Ph.D.', 'Metallurgy', NULL, '${U.revo}'),
      ('EMP-RO', 'Dr. Vikram Nair', 'Group IV', 'AMD', 'Sr Pr Scientist', '13A', '1978-08-20', '2005-03-10', '2019-04-01', 'Ph.D.', 'Characterization', 'EMP-REVO', '${U.ro}'),
      ('EMP-TO-01', 'Rakesh Verma', 'Group III(3)', 'AMD', 'Technical Officer', '8', '1989-11-04', '2016-06-15', '2021-06-15', 'M.Tech.', 'XRD & SEM Lab', 'EMP-RO', '${U.emp}');
    INSERT INTO public.appraisal_cycles (id, name, start_date, end_date, status)
      VALUES ('${CYCLE}', 'FY 2025-26 E2E', '2025-04-01', '2026-03-31', 'OPEN');
  `);
}, 180000);

afterAll(async () => { await db?.close(); });

describe('Single-employee Group III APAR end-to-end lifecycle', () => {
  it('runs EMP-TO-01 through every stage with Note III privacy, draft marks:0 safety, my_decisions, and representation', async () => {
    // 1. HR bulk-initializes mappings
    const [initRow] = await as(db, U.hr, tx => rpc(tx, 'apar_bulk_initialize_mappings', [CYCLE]));
    expect(Number(initRow.apar_bulk_initialize_mappings)).toBe(1);

    // 2. Employee creates report and verifies Part I prefill
    const [created] = await as(db, U.emp, tx => rpc(tx, 'apar_report_create_or_get', [CYCLE, null]));
    const repId = String(created.apar_report_create_or_get);
    const [draftBundleRow] = await as(db, U.emp, tx => rpc(tx, 'apar_get_report_bundle', [repId]));
    const draftBundle = draftBundleRow.apar_get_report_bundle as {
      sections: Array<{ section_key: string; data: Record<string, unknown> }>;
      caller_role_on_report: string;
    };
    expect(draftBundle.caller_role_on_report).toBe('EMPLOYEE');
    const p1 = draftBundle.sections.find(s => s.section_key === 'part1')?.data;
    expect(p1?.name).toBe('Rakesh Verma');
    expect(p1?.codeNumber).toBe('EMP-TO-01');
    expect(p1?.reportingOfficers).toBe('Dr. Vikram Nair');

    // 3. HR verifies Part I
    await as(db, U.hr, tx => rpc(tx, 'apar_part1_verify', [repId]));

    // 4. Employee saves all 7 Group III sections + attaches signed PDF scan
    const sections: Array<[string, Record<string, unknown>]> = [
      ['part1', { ...p1, leaveRecord: 'EL: 5 days (Aug 2025)', societies: [{ society: 'MRSI', class: 'Life Member' }] }],
      ['part2a_programmes', { programmes: [{ title: 'Advanced XRD Facility', role: 'Tech Support' }], timeDevoted: { testing_months: '9', st_services_months: '3' } }],
      ['annexure1', { rows: [{ programme: 'XRD', task: 'Operate XRD & maintain uptime', expectedOutput: '400 samples', outputCode: '20', targetDate: '2026-03-15' }] }],
      ['annexure2', { rows: [{ task: 'Operate XRD & maintain uptime', workDone: 'Analyzed 425 samples, 99% uptime', distributedDate: '2026-03-15', revisedDate: '2026-03-10', constraints: 'Nil', outputCode: '20' }] }],
      ['outputs_6_1', { items: [{ category: '6.1(c)', item: 'Test report generation (120 external samples)', teamMembers: 'Rakesh Verma' }] }],
      ['outputs_6_2_3_4', { publications: [{ category: 'Report', item: 'Annual XRD Calibration Report 2025', authors: 'R. Verma' }], techSupport: 'Maintained cooling tower & UPS', otherStServices: 'Trained 6 PhD scholars' }],
      ['part2a_misc', { honours: 'Best Lab Support 2025', training: 'Advanced Rietveld Workshop', aipr: { aiprFiledOnTime: 'YES' } }],
    ];
    for (const [key, data] of sections) {
      await as(db, U.emp, tx => rpc(tx, 'apar_section_save', [repId, key, data]));
    }
    await as(db, U.emp, tx => rpc(tx, 'apar_attach_signed_pdf', [repId, `${repId}/signed_copy.pdf`]));

    // 5. Employee submits to RO -> 30-day window, notification, my_decisions()
    await as(db, U.emp, tx => rpc(tx, 'apar_report_submit', [repId]));
    const submitted = await db.query<{ status: string; ro_due_at: string; submitted_at: string }>(
      `SELECT status, ro_due_at, submitted_at FROM public.apar_reports WHERE id = $1`,
      [repId],
    );
    expect(submitted.rows[0].status).toBe('SUBMITTED_TO_RO');
    const dueDiffDays = (Date.parse(submitted.rows[0].ro_due_at) - Date.parse(submitted.rows[0].submitted_at)) / 86_400_000;
    expect(dueDiffDays).toBeCloseTo(30, 0);

    const notif = await db.query(`SELECT id FROM public.notifications WHERE user_id = $1 AND kind = 'apar-ro-assigned'`, [U.ro]);
    expect(notif.rows).toHaveLength(1);

    const roDec = await as(db, U.ro, tx => tx.query<{ kind: string; subject_id: string }>(`SELECT kind, subject_id FROM public.my_decisions()`));
    expect(roDec.rows.some(r => r.kind === 'APAR_RO_MARKING' && r.subject_id === repId)).toBe(true);

    // 6. RO saves partial draft with marks: 0 (regression test) — must NOT crash
    await as(db, U.ro, tx => rpc(tx, 'apar_ro_save', [
      repId,
      {
        grade_code: 'VERY_GOOD',
        critical_appraisal: 'Initial draft notes',
        behavioral_scores: {
          intelligence: { marks: 0, remarks: '' },
          creativity_motivation: { marks: 4, remarks: 'Good' },
          teamwork: { marks: 0, remarks: '' },
          responsibility: { marks: 0, remarks: '' },
          leadership: { marks: 0, remarks: '' },
        },
      },
      false,
    ]));

    // 7. RO submits full marks (OUTSTANDING 75 + 21 = 96)
    await as(db, U.ro, tx => rpc(tx, 'apar_ro_save', [
      repId,
      {
        grade_code: 'OUTSTANDING',
        critical_appraisal: 'Zero downtime achieved throughout FY.',
        key_strengths: 'Precision and reliability',
        areas_of_development: 'Automation scripting',
        behavioral_scores: {
          intelligence: { marks: 4, remarks: '' },
          creativity_motivation: { marks: 4, remarks: '' },
          teamwork: { marks: 5, remarks: '' },
          responsibility: { marks: 4, remarks: '' },
          leadership: { marks: 4, remarks: '' },
        },
        integrity_status: 'IMPECCABLE',
        integrity_remarks: 'Internal confidential positive remark',
        pen_picture: 'Highly dependable technical officer.',
      },
      true,
    ]));

    // Employee MUST NOT see RO scores/grades pre-disclosure
    const [preBundleRow] = await as(db, U.emp, tx => rpc(tx, 'apar_get_report_bundle', [repId]));
    const preBundle = preBundleRow.apar_get_report_bundle as { report: Record<string, unknown>; ro_appraisals: unknown[] };
    expect(preBundle.report.ro_total_100).toBeNull();
    expect(preBundle.report.ro_grade_code).toBeNull();
    expect(preBundle.report.ro_behavioral_marks_25).toBeNull();
    expect(preBundle.ro_appraisals).toHaveLength(0);

    // my_decisions moves from RO to RevO
    const roDecAfter = await as(db, U.ro, tx => tx.query<{ kind: string }>(`SELECT kind FROM public.my_decisions()`));
    expect(roDecAfter.rows.some(r => r.kind === 'APAR_RO_MARKING')).toBe(false);
    const revoDec = await as(db, U.revo, tx => tx.query<{ kind: string; subject_id: string }>(`SELECT kind, subject_id FROM public.my_decisions()`));
    expect(revoDec.rows.some(r => r.kind === 'APAR_REVO_MARKING' && r.subject_id === repId)).toBe(true);

    // 8. RevO saves draft with marks: 0 (must succeed), fails disagreeing without exceptions, then submits disagreement
    await as(db, U.revo, tx => rpc(tx, 'apar_revo_save', [
      repId,
      { grade_code: 'EXCELLENT', agrees_with_ro: true, behavioral_scores: { intelligence: { marks: 0 } } },
      false,
    ]));

    await expect(as(db, U.revo, tx => rpc(tx, 'apar_revo_save', [
      repId,
      { grade_code: 'EXCELLENT', agrees_with_ro: false, exceptions_remarks: '' },
      true,
    ]))).rejects.toThrow(/exceptions\/reasons/i);

    await as(db, U.revo, tx => rpc(tx, 'apar_revo_save', [
      repId,
      {
        grade_code: 'EXCELLENT',
        agrees_with_ro: false,
        exceptions_remarks: 'Moderated slightly pending peer lab audit',
        behavioral_scores: {}, // inherit RO mean (21)
        integrity_status: 'IMPECCABLE',
      },
      true,
    ]));

    // 9. Director sees APAR_HEAD_DECISION and decides
    const dirDec = await as(db, U.dir, tx => tx.query<{ kind: string; subject_id: string }>(`SELECT kind, subject_id FROM public.my_decisions()`));
    expect(dirDec.rows.some(r => r.kind === 'APAR_HEAD_DECISION' && r.subject_id === repId)).toBe(true);

    await as(db, U.dir, tx => rpc(tx, 'apar_head_decide', [repId, 'Endorsed Reviewing Officer assessment.', 'EXCELLENT', 88.5]));

    const dirDecAfter = await as(db, U.dir, tx => tx.query<{ kind: string }>(`SELECT kind FROM public.my_decisions()`));
    expect(dirDecAfter.rows.some(r => r.kind === 'APAR_HEAD_DECISION')).toBe(false);

    // 10. HR communicates (28-day window) -> Note III redaction verified on BOTH report AND appraisal rows
    await as(db, U.hr, tx => rpc(tx, 'apar_communicate', [repId]));

    const [empCommRow] = await as(db, U.emp, tx => rpc(tx, 'apar_get_report_bundle', [repId]));
    const empComm = empCommRow.apar_get_report_bundle as {
      report: Record<string, unknown>;
      ro_appraisals: Array<{ behavioral_redacted: boolean; behavioral_total_25: number | null; integrity_remarks: string }>;
      revo_appraisal: { behavioral_redacted: boolean; behavioral_total_25: number | null } | null;
    };
    expect(empComm.report.ro_behavioral_marks_25).toBeNull();
    expect(empComm.report.revo_behavioral_marks_25).toBeNull();
    expect(empComm.report.final_behavioral_marks_25).toBeNull();
    expect(empComm.report.final_grade_code).toBe('EXCELLENT');
    expect(empComm.ro_appraisals[0].behavioral_redacted).toBe(true);
    expect(empComm.ro_appraisals[0].behavioral_total_25).toBeNull();
    expect(empComm.ro_appraisals[0].integrity_remarks).toBe('');
    expect(empComm.revo_appraisal?.behavioral_redacted).toBe(true);

    const directRo = await as(db, U.emp, tx => tx.query(`SELECT id FROM public.apar_ro_appraisals WHERE report_id = $1`, [repId]));
    expect(directRo.rows).toHaveLength(0);

    // 11. Employee files representation -> Director resolves -> FINALIZED
    await as(db, U.emp, tx => rpc(tx, 'apar_representation_submit', [repId, 'Uptime logs verify 99% availability exceeding target.']));
    await as(db, U.dir, tx => rpc(tx, 'apar_head_decide', [repId, 'Logs verified; upgraded back to Outstanding.', 'OUTSTANDING', 96]));

    const fin = await db.query<{ status: string; final_grade_code: string; finalized_at: string | null }>(
      `SELECT status, final_grade_code, finalized_at FROM public.apar_reports WHERE id = $1`,
      [repId],
    );
    expect(fin.rows[0].status).toBe('FINALIZED');
    expect(fin.rows[0].final_grade_code).toBe('OUTSTANDING');
    expect(fin.rows[0].finalized_at).not.toBeNull();
  });
});
