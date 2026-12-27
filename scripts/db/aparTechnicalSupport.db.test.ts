// @vitest-environment node
// End-to-end DB tests for Technical & Support Staff APAR (Groups I, II, III).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, migratedDb, type Tx } from './pgliteHarness';

const U = {
  hr: '81000000-0000-0000-0000-000000000001',
  dir: '81000000-0000-0000-0000-000000000002',
  ro1: '81000000-0000-0000-0000-000000000003',
  ro2: '81000000-0000-0000-0000-000000000004',
  revo: '81000000-0000-0000-0000-000000000005',
  g3: '81000000-0000-0000-0000-000000000006',
  g2: '81000000-0000-0000-0000-000000000007',
  g1: '81000000-0000-0000-0000-000000000008',
  g4: '81000000-0000-0000-0000-000000000009',
} as const;

const CYCLE = '82000000-0000-0000-0000-000000000001';

const rpc = async (tx: Tx, fn: string, args: unknown[]) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  return (await tx.query<Record<string, unknown>>(`SELECT * FROM public.${fn}(${ph})`, args)).rows;
};

let db: PGlite;

beforeAll(async () => {
  db = await migratedDb();
  const users = Object.values(U).map(id => `('${id}', '${id.slice(-2)}@apar.local')`).join(', ');
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ${users};
    INSERT INTO public.user_roles (user_id, role) VALUES
      ('${U.hr}', 'HRAdmin'),
      ('${U.dir}', 'Director'),
      ('${U.ro1}', 'Scientist'),
      ('${U.ro2}', 'Scientist'),
      ('${U.revo}', 'DivisionHead'),
      ('${U.g3}', 'Technician'),
      ('${U.g2}', 'Technician'),
      ('${U.g1}', 'Technician'),
      ('${U.g4}', 'Scientist');
    INSERT INTO public.staff ("ID", "Name", "Group", "Division", "Designation", "ReportingID", user_id) VALUES
      ('S-REVO', 'Dr RevO', 'Group IV', 'AMD', 'Chief Scientist', NULL, '${U.revo}'),
      ('S-RO1', 'Dr RO1', 'Group IV', 'AMD', 'Sr Pr Scientist', 'S-REVO', '${U.ro1}'),
      ('S-RO2', 'Dr RO2', 'Group IV', 'AMD', 'Pr Scientist', 'S-REVO', '${U.ro2}'),
      ('S-G3', 'Tech G3', 'Group III(3)', 'AMD', 'Technical Officer', 'S-RO1', '${U.g3}'),
      ('S-G2', 'Tech G2', 'Group II(2)', 'AMD', 'Technician', 'S-RO1', '${U.g2}'),
      ('S-G1', 'Staff G1', 'Group I', 'AMD', 'Support Staff', 'S-RO1', '${U.g1}'),
      ('S-G4', 'Sci G4', 'Group IV', 'AMD', 'Scientist', 'S-RO1', '${U.g4}');
    INSERT INTO public.appraisal_cycles (id, name, start_date, end_date, status)
      VALUES ('${CYCLE}', 'APAR Test Cycle', '2025-04-01', '2026-03-31', 'OPEN');
  `);
}, 180000);

afterAll(async () => { await db?.close(); });

describe('APAR Technical & Support Staff schema & RPCs', () => {
  it('bulk-initializes Group I–III only and skips Group IV', async () => {
    const [row] = await as(db, U.hr, tx => rpc(tx, 'apar_bulk_initialize_mappings', [CYCLE]));
    expect(Number(row.apar_bulk_initialize_mappings)).toBe(3);

    const maps = await db.query<{ staff_id: string; cadre_group: string }>(
      `SELECT staff_id, cadre_group FROM public.apar_officer_mappings WHERE cycle_id = $1 ORDER BY staff_id`,
      [CYCLE],
    );
    expect(maps.rows.map(r => `${r.staff_id}:${r.cadre_group}`)).toEqual([
      'S-G1:GROUP_I',
      'S-G2:GROUP_II',
      'S-G3:GROUP_III',
    ]);
  });

  it('enforces separation of duties on officer mappings', async () => {
    await expect(as(db, U.hr, tx => rpc(tx, 'apar_mapping_save', [
      CYCLE, 'S-G3', 'GROUP_III', 'S-REVO', ['S-G3'], 'self ro',
    ]))).rejects.toThrow(/own Reporting Officer/i);

    await expect(as(db, U.hr, tx => rpc(tx, 'apar_mapping_save', [
      CYCLE, 'S-G3', 'GROUP_III', 'S-RO1', ['S-RO1'], 'same ro revo',
    ]))).rejects.toThrow(/different persons/i);
  });

  it('handles multi-RO Group III arithmetic mean and Note III confidentiality redaction', async () => {
    // Map two ROs to S-G3
    await as(db, U.hr, tx => rpc(tx, 'apar_mapping_save', [
      CYCLE, 'S-G3', 'GROUP_III', 'S-REVO', ['S-RO1', 'S-RO2'], 'dual RO',
    ]));

    const [created] = await as(db, U.g3, tx => rpc(tx, 'apar_report_create_or_get', [CYCLE, 'S-G3']));
    const repId = String(created.apar_report_create_or_get);

    await as(db, U.g3, tx => rpc(tx, 'apar_section_save', [
      repId, 'annexure1', { rows: [{ task: 'XRD Calibration', outputCode: '20' }] },
    ]));
    await as(db, U.g3, tx => rpc(tx, 'apar_report_submit', [repId]));

    // RO1 scores OUTSTANDING (75) + behavioral 20 = 95
    await as(db, U.ro1, tx => rpc(tx, 'apar_ro_save', [
      repId,
      {
        grade_code: 'OUTSTANDING',
        behavioral_scores: {
          intelligence: { marks: 4 },
          creativity_motivation: { marks: 4 },
          teamwork: { marks: 4 },
          responsibility: { marks: 4 },
          leadership: { marks: 4 },
        },
        integrity_status: 'IMPECCABLE',
        integrity_remarks: 'Secret good note',
      },
      true,
    ]));

    // Still SUBMITTED_TO_RO until RO2 submits
    const mid = await db.query<{ status: string }>(`SELECT status FROM public.apar_reports WHERE id = $1`, [repId]);
    expect(mid.rows[0].status).toBe('SUBMITTED_TO_RO');

    // RO2 scores VERY_GOOD (56.25) + behavioral 22 = 78.25
    await as(db, U.ro2, tx => rpc(tx, 'apar_ro_save', [
      repId,
      {
        grade_code: 'VERY_GOOD',
        behavioral_scores: {
          intelligence: { marks: 5 },
          creativity_motivation: { marks: 4 },
          teamwork: { marks: 5 },
          responsibility: { marks: 4 },
          leadership: { marks: 4 },
        },
        integrity_status: 'IMPECCABLE',
      },
      true,
    ]));

    const afterRos = await db.query<{ status: string; ro_total_100: string }>(
      `SELECT status, ro_total_100 FROM public.apar_reports WHERE id = $1`,
      [repId],
    );
    expect(afterRos.rows[0].status).toBe('SUBMITTED_TO_REVO');
    // Mean of 95 and 78.25 = 86.63
    expect(Number(afterRos.rows[0].ro_total_100)).toBeCloseTo(86.63, 2);

    // RevO agrees with EXCELLENT
    await as(db, U.revo, tx => rpc(tx, 'apar_revo_save', [
      repId,
      { grade_code: 'EXCELLENT', agrees_with_ro: true, integrity_status: 'IMPECCABLE' },
      true,
    ]));
    await as(db, U.hr, tx => rpc(tx, 'apar_communicate', [repId]));

    // Employee bundle redacts behavioral marks & integrity remarks under Note III
    const [empBundle] = await as(db, U.g3, tx => rpc(tx, 'apar_get_report_bundle', [repId]));
    const b = empBundle.apar_get_report_bundle as { ro_appraisals: Array<{ behavioral_redacted: boolean; behavioral_total_25: number | null; integrity_remarks: string }> };
    expect(b.ro_appraisals[0].behavioral_redacted).toBe(true);
    expect(b.ro_appraisals[0].behavioral_total_25).toBeNull();
    expect(b.ro_appraisals[0].integrity_remarks).toBe('');

    // Employee cannot directly SELECT raw RO appraisals table
    const direct = await as(db, U.g3, tx => tx.query(`SELECT id FROM public.apar_ro_appraisals WHERE report_id = $1`, [repId]));
    expect(direct.rows).toHaveLength(0);
  });

  it('routes Group II difference of opinion to Director and discloses Poor (1) rating per Note III', async () => {
    const [created] = await as(db, U.g2, tx => rpc(tx, 'apar_report_create_or_get', [CYCLE, 'S-G2']));
    const repId = String(created.apar_report_create_or_get);
    await as(db, U.g2, tx => rpc(tx, 'apar_report_submit', [repId]));

    await as(db, U.ro1, tx => rpc(tx, 'apar_ro_save', [
      repId,
      {
        grade_code: 'GOOD',
        behavioral_scores: {
          intelligence: { marks: 3 },
          creativity_motivation: { marks: 3 },
          teamwork: { marks: 3 },
          responsibility: { marks: 3 },
          punctuality: { marks: 1 },
        },
        integrity_status: 'IMPECCABLE',
      },
      true,
    ]));

    // RevO disagrees -> routes to HEAD_OF_LAB_REVIEW
    await as(db, U.revo, tx => rpc(tx, 'apar_revo_save', [
      repId,
      { grade_code: 'VERY_GOOD', agrees_with_ro: false, exceptions_remarks: 'Better output than noted' },
      true,
    ]));

    const headState = await db.query<{ status: string; difference_of_opinion: boolean }>(
      `SELECT status, difference_of_opinion FROM public.apar_reports WHERE id = $1`,
      [repId],
    );
    expect(headState.rows[0].status).toBe('HEAD_OF_LAB_REVIEW');
    expect(headState.rows[0].difference_of_opinion).toBe(true);

    // Director decides -> REVIEWED_PENDING_DISCLOSURE -> HR communicates -> Employee represents -> Director resolves
    await as(db, U.dir, tx => rpc(tx, 'apar_head_decide', [repId, 'Agreed with RevO', 'VERY_GOOD', 75]));
    await as(db, U.hr, tx => rpc(tx, 'apar_communicate', [repId]));

    // Poor (1) behavioral mark IS disclosed to employee
    const [empBundle] = await as(db, U.g2, tx => rpc(tx, 'apar_get_report_bundle', [repId]));
    const b = empBundle.apar_get_report_bundle as { ro_appraisals: Array<{ behavioral_redacted: boolean; has_poor_behavioral: boolean }> };
    expect(b.ro_appraisals[0].behavioral_redacted).toBe(false);
    expect(b.ro_appraisals[0].has_poor_behavioral).toBe(true);

    await as(db, U.g2, tx => rpc(tx, 'apar_representation_submit', [repId, 'Punctuality record had approved medical leave.']));
    await as(db, U.dir, tx => rpc(tx, 'apar_head_decide', [repId, 'Verified leave record; upgraded.', 'EXCELLENT', 90]));

    const fin = await db.query<{ status: string; final_grade_code: string }>(
      `SELECT status, final_grade_code FROM public.apar_reports WHERE id = $1`,
      [repId],
    );
    expect(fin.rows[0].status).toBe('FINALIZED');
    expect(fin.rows[0].final_grade_code).toBe('EXCELLENT');
  });

  it('supports Group I HR-initiated APAR and manual HR forward requiring ≥10 char justification', async () => {
    const [created] = await as(db, U.hr, tx => rpc(tx, 'apar_report_create_or_get', [CYCLE, 'S-G1']));
    const repId = String(created.apar_report_create_or_get);
    await as(db, U.hr, tx => rpc(tx, 'apar_part1_verify', [repId]));
    await as(db, U.hr, tx => rpc(tx, 'apar_report_submit', [repId]));

    await expect(as(db, U.hr, tx => rpc(tx, 'apar_hr_forward_to_revo', [repId, 'too short'])))
      .rejects.toThrow(/10 characters/i);

    await as(db, U.hr, tx => rpc(tx, 'apar_hr_forward_to_revo', [repId, 'RO retired before submitting marks after 30 days.']));

    const st = await db.query<{ status: string }>(`SELECT status FROM public.apar_reports WHERE id = $1`, [repId]);
    expect(st.rows[0].status).toBe('SUBMITTED_TO_REVO');
  });
});
