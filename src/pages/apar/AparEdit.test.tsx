import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import AparEdit from './AparEdit';

const pushMock = vi.fn();
const fetchAparBundleMock = vi.fn();
const saveAparSectionMock = vi.fn();
const submitAparReportMock = vi.fn();
const downloadAparPdfMock = vi.fn();

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', activeRole: 'Technician' },
    hasPermission: () => false,
  }),
}));

vi.mock('../../contexts/ToastContext', () => ({
  useToast: () => ({ push: pushMock }),
}));

vi.mock('../../lib/apar/api', () => ({
  fetchAparBundle: (...a: unknown[]) => fetchAparBundleMock(...a),
  saveAparSection: (...a: unknown[]) => saveAparSectionMock(...a),
  submitAparReport: (...a: unknown[]) => submitAparReportMock(...a),
}));

vi.mock('../../lib/apar/downloadPdf', () => ({
  downloadAparPdf: (...a: unknown[]) => downloadAparPdfMock(...a),
}));

describe('AparEdit', () => {
  beforeEach(() => {
    pushMock.mockReset();
    fetchAparBundleMock.mockReset();
    saveAparSectionMock.mockReset();
    submitAparReportMock.mockReset();
    downloadAparPdfMock.mockReset();
  });

  it('loads prefilled flat Part I details and invokes downloadAparPdf with live entries', async () => {
    fetchAparBundleMock.mockResolvedValue({
      report: {
        id: 'rep-1',
        cycle_id: 'c1',
        mapping_id: null,
        staff_id: 'EMP-G3',
        employee_user_id: 'u1',
        cadre_group: 'GROUP_III',
        period_from: '2025-04-01',
        period_to: '2026-03-31',
        status: 'DRAFT',
        created_at: '2025-04-01T00:00:00Z',
        updated_at: '2025-04-01T00:00:00Z',
      },
      sections: [
        {
          report_id: 'rep-1',
          section_key: 'part1',
          data: { name: 'R. Verma', codeNumber: 'EMP-G3', division: 'AMD' },
        },
      ],
      ro_appraisals: [],
      revo_appraisal: null,
      representations: [],
      caller_role_on_report: 'EMPLOYEE',
    });
    downloadAparPdfMock.mockResolvedValue(undefined);

    render(
      <MemoryRouter initialEntries={['/apar/rep-1/edit']}>
        <Routes>
          <Route path="/apar/:id/edit" element={<AparEdit />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByDisplayValue('R. Verma')).toBeInTheDocument());

    fireEvent.change(screen.getByDisplayValue('R. Verma'), { target: { value: 'R. K. Verma' } });
    fireEvent.click(screen.getByRole('button', { name: /Download Filled PDF/i }));

    await waitFor(() => expect(downloadAparPdfMock).toHaveBeenCalledTimes(1));
    const arg = downloadAparPdfMock.mock.calls[0][0];
    const p1 = arg.sections.find((s: { section_key: string }) => s.section_key === 'part1');
    expect(p1.data.name).toBe('R. K. Verma');
  });

  it('recovers a local draft without auto-overwriting the server before user action and lets user discard it', async () => {
    window.localStorage.setItem(
      'surya.apar.draft.rep-2',
      JSON.stringify({
        sectionMap: { part1: { name: 'Recovered Draft Name', codeNumber: 'EMP-G3', division: 'AMD' } },
        dirty: ['part1'],
        savedAt: Date.now(),
      }),
    );
    fetchAparBundleMock.mockResolvedValue({
      report: {
        id: 'rep-2',
        cycle_id: 'c1',
        mapping_id: null,
        staff_id: 'EMP-G3',
        employee_user_id: 'u1',
        cadre_group: 'GROUP_III',
        period_from: '2025-04-01',
        period_to: '2026-03-31',
        status: 'DRAFT',
        created_at: '2025-04-01T00:00:00Z',
        updated_at: '2025-04-01T00:00:00Z',
      },
      sections: [
        {
          report_id: 'rep-2',
          section_key: 'part1',
          data: { name: 'Server Name', codeNumber: 'EMP-G3', division: 'AMD' },
        },
      ],
      ro_appraisals: [],
      revo_appraisal: null,
      representations: [],
      caller_role_on_report: 'EMPLOYEE',
    });

    render(
      <MemoryRouter initialEntries={['/apar/rep-2/edit']}>
        <Routes>
          <Route path="/apar/:id/edit" element={<AparEdit />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText(/Recovered unsaved local draft changes/i)).toBeInTheDocument();
    expect(screen.getByDisplayValue('Recovered Draft Name')).toBeInTheDocument();

    // Wait past the 2.5s autosave interval to confirm recovered draft is NOT auto-saved
    await new Promise((resolve) => setTimeout(resolve, 2700));
    expect(saveAparSectionMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Discard local draft/i }));
    await waitFor(() => expect(screen.getByDisplayValue('Server Name')).toBeInTheDocument());
    expect(window.localStorage.getItem('surya.apar.draft.rep-2')).toBeNull();
  }, 10000);
});
