import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import AparEdit from './AparEdit';
import AparView from './AparView';
import { AparOfficerMarkingForm } from '../../components/apar/AparOfficerMarkingForm';

const hasPermissionMock = vi.fn(() => false);
const pushMock = vi.fn();
const fetchAparBundleMock = vi.fn();
const saveAparSectionMock = vi.fn();
const submitAparReportMock = vi.fn();
const downloadAparPdfMock = vi.fn();
const getAparSignedPdfUrlMock = vi.fn();

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u-emp', activeRole: 'Technician' },
    hasPermission: () => hasPermissionMock(),
  }),
}));

vi.mock('../../contexts/ToastContext', () => ({
  useToast: () => ({ push: pushMock }),
}));

vi.mock('../../lib/apar/api', () => ({
  fetchAparBundle: (...a: unknown[]) => fetchAparBundleMock(...a),
  saveAparSection: (...a: unknown[]) => saveAparSectionMock(...a),
  submitAparReport: (...a: unknown[]) => submitAparReportMock(...a),
  getAparSignedPdfUrl: (...a: unknown[]) => getAparSignedPdfUrlMock(...a),
  communicateApar: vi.fn(),
  finalizeApar: vi.fn(),
  headDecideApar: vi.fn(),
  hrForwardAparToRevo: vi.fn(),
  saveAparRevoAppraisal: vi.fn(),
  saveAparRoAppraisal: vi.fn(),
  submitAparRepresentation: vi.fn(),
  uploadAparSignedPdf: vi.fn(),
  verifyAparPart1: vi.fn(),
}));

vi.mock('../../lib/apar/downloadPdf', () => ({
  downloadAparPdf: (...a: unknown[]) => downloadAparPdfMock(...a),
}));

const baseReport = {
  id: 'rep-e2e',
  cycle_id: 'c1',
  mapping_id: 'm1',
  staff_id: 'EMP-TO-01',
  employee_user_id: 'u-emp',
  cadre_group: 'GROUP_III' as const,
  period_from: '2025-04-01',
  period_to: '2026-03-31',
  status: 'DRAFT' as const,
  part1_verified_by: null,
  part1_verified_at: null,
  submitted_at: null,
  ro_due_at: null,
  ro_completed_at: null,
  revo_due_at: null,
  revo_completed_at: null,
  communicated_at: null,
  representation_due_at: null,
  finalized_at: null,
  signed_pdf_path: 'rep-e2e/signed.pdf',
  difference_of_opinion: false,
  ro_performance_marks_75: null,
  ro_behavioral_marks_25: null,
  ro_total_100: null,
  ro_grade_code: null,
  revo_performance_marks_75: null,
  revo_behavioral_marks_25: null,
  revo_total_100: null,
  revo_grade_code: null,
  final_performance_marks_75: null,
  final_behavioral_marks_25: null,
  final_total_100: null,
  final_grade_code: null,
  head_remarks: null,
  head_decided_at: null,
  created_at: '2025-04-01T00:00:00Z',
  updated_at: '2025-04-01T00:00:00Z',
};

describe('APAR employee & officer flow regressions', () => {
  beforeEach(() => {
    pushMock.mockReset();
    fetchAparBundleMock.mockReset();
    saveAparSectionMock.mockReset();
    submitAparReportMock.mockReset();
    downloadAparPdfMock.mockReset();
    getAparSignedPdfUrlMock.mockReset();
  });

  it('auto-saves dirty step on navigation and saves modified sections before submit', async () => {
    fetchAparBundleMock.mockResolvedValue({
      report: baseReport,
      sections: [
        { report_id: 'rep-e2e', section_key: 'part1', data: { name: 'Rakesh Verma', codeNumber: 'EMP-TO-01' } },
      ],
      ro_appraisals: [],
      revo_appraisal: null,
      representations: [],
      caller_role_on_report: 'EMPLOYEE',
    });
    saveAparSectionMock.mockResolvedValue(undefined);
    submitAparReportMock.mockResolvedValue(undefined);

    render(
      <MemoryRouter initialEntries={['/apar/rep-e2e/edit']}>
        <Routes>
          <Route path="/apar/:id/edit" element={<AparEdit />} />
          <Route path="/apar/:id" element={<div>Dossier View</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByDisplayValue('Rakesh Verma')).toBeInTheDocument());
    fireEvent.change(screen.getByDisplayValue('Rakesh Verma'), { target: { value: 'Rakesh K. Verma' } });

    // Navigate to Next Step -> must auto-save part1
    fireEvent.click(screen.getByRole('button', { name: /Next Step/i }));
    await waitFor(() => expect(saveAparSectionMock).toHaveBeenCalledWith('rep-e2e', 'part1', expect.objectContaining({ name: 'Rakesh K. Verma' })));

    // Edit step 2 and submit -> must save part2a_programmes before submitAparReport
    const rdInput = await screen.findByLabelText(/Research & Development/i);
    fireEvent.change(rdInput, { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: /Submit to Reporting Officer/i }));

    await waitFor(() => expect(saveAparSectionMock).toHaveBeenCalledWith('rep-e2e', 'part2a_programmes', expect.objectContaining({
      timeDevoted: { rd_months: '8' },
    })));
    await waitFor(() => expect(submitAparReportMock).toHaveBeenCalledWith('rep-e2e'));
  });

  it('renders structured table rows and Download Signed Copy button in AparView, hiding scores pre-disclosure', async () => {
    fetchAparBundleMock.mockResolvedValue({
      report: { ...baseReport, status: 'SUBMITTED_TO_RO' },
      sections: [
        { report_id: 'rep-e2e', section_key: 'part1', data: { name: 'Rakesh Verma', codeNumber: 'EMP-TO-01' } },
        {
          report_id: 'rep-e2e',
          section_key: 'annexure1',
          data: { rows: [{ programme: 'XRD Lab', task: 'Operate XRD diffractometer', expectedOutput: '400 scans', outputCode: '20', targetDate: '2026-03-15' }] },
        },
      ],
      ro_appraisals: [],
      revo_appraisal: null,
      representations: [],
      caller_role_on_report: 'EMPLOYEE',
    });

    render(
      <MemoryRouter initialEntries={['/apar/rep-e2e']}>
        <Routes>
          <Route path="/apar/:id" element={<AparView />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText('Operate XRD diffractometer')).toBeInTheDocument());
    expect(screen.queryByText(/1 row\(s\)/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Download Signed Copy/i })).toBeInTheDocument();
    expect(screen.queryByText(/RO Score \(mean\)/i)).not.toBeInTheDocument();
  });

  it.each([
    ['2099-01-01T00:00:00Z', false],
    ['2020-01-01T00:00:00Z', true],
  ])('HR can finalize only after the time to object is over (%s)', async (due, canFinalize) => {
    hasPermissionMock.mockReturnValue(true);
    fetchAparBundleMock.mockResolvedValue({
      report: { ...baseReport, status: 'COMMUNICATED', representation_due_at: due },
      sections: [], ro_appraisals: [], revo_appraisal: null, representations: [], caller_role_on_report: 'HR',
    });
    render(
      <MemoryRouter initialEntries={['/apar/rep-e2e']}>
        <Routes><Route path="/apar/:id" element={<AparView />} /></Routes>
      </MemoryRouter>,
    );
    await screen.findByText('HR Admin Controls');
    expect(screen.queryAllByRole('button', { name: 'Finalize APAR' })).toHaveLength(canFinalize ? 1 : 0);
    expect(screen.queryAllByText(/The employee can object until/)).toHaveLength(canFinalize ? 0 : 1);
    hasPermissionMock.mockReturnValue(false);
  });

  it('strips unscored marks: 0 when saving a draft in AparOfficerMarkingForm', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <AparOfficerMarkingForm
        mode="RO"
        cadre="GROUP_III"
        busy={false}
        onSave={onSave}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Save Draft/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const payload = onSave.mock.calls[0][0] as { behavioral_scores: Record<string, unknown> };
    expect(payload.behavioral_scores).toEqual({});
    expect(onSave.mock.calls[0][1]).toBe(false);
  });
});
