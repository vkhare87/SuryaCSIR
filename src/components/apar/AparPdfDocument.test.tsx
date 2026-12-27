// @vitest-environment node
import { createElement } from 'react';
import { renderToBuffer } from '@react-pdf/renderer';
import { describe, expect, it } from 'vitest';
import { AparPdfDocument } from './AparPdfDocument';
import type { AparCadreGroup, AparReportBundle } from '../../types/apar';

function makeBundle(cadre: AparCadreGroup, redacted = false): AparReportBundle {
  return {
    report: {
      id: `00000000-0000-0000-0000-${cadre.length}00000000001`,
      cycle_id: 'c1',
      mapping_id: 'm1',
      staff_id: `EMP-${cadre}`,
      employee_user_id: 'u-emp',
      cadre_group: cadre,
      period_from: '2025-04-01',
      period_to: '2026-03-31',
      status: 'COMMUNICATED',
      part1_verified_by: 'u-hr',
      part1_verified_at: '2026-04-05T10:00:00Z',
      submitted_at: '2026-04-10T10:00:00Z',
      ro_due_at: '2026-05-10T10:00:00Z',
      ro_completed_at: '2026-04-20T10:00:00Z',
      revo_due_at: '2026-05-20T10:00:00Z',
      revo_completed_at: '2026-04-25T10:00:00Z',
      communicated_at: '2026-04-28T10:00:00Z',
      representation_due_at: '2026-05-26T10:00:00Z',
      finalized_at: null,
      signed_pdf_path: null,
      difference_of_opinion: false,
      ro_performance_marks_75: 67.5,
      ro_behavioral_marks_25: redacted ? null : 21,
      ro_total_100: redacted ? null : 88.5,
      ro_grade_code: 'EXCELLENT',
      revo_performance_marks_75: 67.5,
      revo_behavioral_marks_25: redacted ? null : 21,
      revo_total_100: redacted ? null : 88.5,
      revo_grade_code: 'EXCELLENT',
      final_performance_marks_75: 67.5,
      final_behavioral_marks_25: redacted ? null : 21,
      final_total_100: redacted ? null : 88.5,
      final_grade_code: 'EXCELLENT',
      head_remarks: null,
      head_decided_at: null,
      created_at: '2026-04-01T10:00:00Z',
      updated_at: '2026-04-28T10:00:00Z',
    },
    sections: [
      {
        report_id: 'r1',
        section_key: 'part1',
        data: {
          name: 'Rakesh Verma',
          codeNumber: `EMP-${cadre}`,
          division: 'AMD',
          designation: 'Technical Officer',
          qualifications: [{ degree: 'M.Tech', year: '2014', subject: 'Materials', specialization: 'XRD' }],
          societies: [{ society: 'MRSI', class: 'Life' }],
          leaveRecord: 'EL: 5 days',
        },
      },
      {
        report_id: 'r1',
        section_key: 'part2a_programmes',
        data: { programmes: [{ title: 'XRD Lab', role: 'Support' }], timeDevoted: { testing_months: '12' } },
      },
      {
        report_id: 'r1',
        section_key: 'annexure1',
        data: { rows: [{ programme: 'XRD', task: 'Calibration', expectedOutput: '400 scans', outputCode: '20', targetDate: '2026-03-31' }] },
      },
      {
        report_id: 'r1',
        section_key: 'annexure2',
        data: { rows: [{ task: 'Calibration', workDone: '420 scans', distributedDate: '2026-03-31', revisedDate: '2026-03-25', constraints: 'Nil', outputCode: '20' }] },
      },
      {
        report_id: 'r1',
        section_key: 'part2_tasks',
        data: { generalTasks: [{ programme: 'Lab', task: 'Maintenance', expectedOutput: 'Uptime', assignedDate: '2025-04-01', plannedDate: '2026-03-31', role: 'Operator' }] },
      },
      {
        report_id: 'r1',
        section_key: 'part3_self',
        data: { generalAppraisal: [{ task: 'Maintenance', workDone: 'Completed', actualDate: '2026-03-28', remarks: 'Verified' }] },
      },
      {
        report_id: 'r1',
        section_key: 'part1_notes',
        data: { workSummary: 'Maintained workshop tools and supported lab operations.' },
      },
    ],
    ro_appraisals: [
      {
        id: 'ro1',
        report_id: 'r1',
        ro_staff_id: 'EMP-RO',
        ro_user_id: 'u-ro',
        ro_name: 'Dr. Vikram Nair',
        ro_designation: 'Sr Pr Scientist',
        status: 'SUBMITTED',
        work_assigned_summary: 'Lab upkeep',
        work_completed_summary: 'All done',
        distinguished_service_remarks: 'Reliable',
        task_remarks: {},
        key_strengths: 'Punctual',
        areas_of_development: 'None',
        critical_appraisal: 'Strong performer',
        grade_code: 'EXCELLENT',
        grade_marks_100: 90,
        performance_marks_75: 67.5,
        behavioral_scores: redacted ? {} : { intelligence: { marks: 4, remarks: '' }, leadership: { marks: 4, remarks: '' } },
        behavioral_total_25: redacted ? null : 21,
        total_marks_100: redacted ? null : 88.5,
        has_poor_behavioral: false,
        integrity_status: 'IMPECCABLE',
        integrity_remarks: '',
        pen_picture: 'Dependable',
        submitted_at: '2026-04-20T10:00:00Z',
        behavioral_redacted: redacted,
      },
    ],
    revo_appraisal: {
      id: 'rv1',
      report_id: 'r1',
      revo_staff_id: 'EMP-REVO',
      revo_user_id: 'u-revo',
      revo_name: 'Dr. Ananya Rao',
      revo_designation: 'Chief Scientist',
      status: 'SUBMITTED',
      agrees_with_ro: true,
      exceptions_remarks: '',
      task_remarks: {},
      distinguished_service_remarks: '',
      key_strengths: '',
      areas_of_development: '',
      grade_code: 'EXCELLENT',
      grade_marks_100: 90,
      performance_marks_75: 67.5,
      behavioral_scores: {},
      behavioral_total_25: redacted ? null : 21,
      total_marks_100: redacted ? null : 88.5,
      has_poor_behavioral: false,
      integrity_status: 'IMPECCABLE',
      integrity_remarks: '',
      pen_picture: '',
      submitted_at: '2026-04-25T10:00:00Z',
      behavioral_redacted: redacted,
    },
    representations: [],
    caller_role_on_report: redacted ? 'EMPLOYEE' : 'ADMIN',
  };
}

describe('AparPdfDocument real PDF rendering', () => {
  it.each<[AparCadreGroup, boolean]>([
    ['GROUP_III', false],
    ['GROUP_III', true],
    ['GROUP_II', false],
    ['GROUP_I', false],
  ])('renders a valid PDF buffer for %s (redacted=%s)', async (cadre, redacted) => {
    const buf = await renderToBuffer(createElement(AparPdfDocument, { bundle: makeBundle(cadre, redacted) }) as never);
    expect(buf.byteLength).toBeGreaterThan(1024);
    expect(buf.subarray(0, 5).toString('utf8')).toBe('%PDF-');
  });
});
