import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import AparHub from './AparHub';

const pushMock = vi.fn();
const fetchAparCyclesMock = vi.fn();
const fetchAllVisibleAparReportsMock = vi.fn();
const fetchMyPendingRoReportIdsMock = vi.fn();
const fetchMyPendingRevoReportIdsMock = vi.fn();
const createOrGetAparReportMock = vi.fn();
const fetchAparBundleMock = vi.fn();
const downloadAparPdfMock = vi.fn();

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'emp-u1', activeRole: 'Technician' },
    hasPermission: () => false,
  }),
}));

vi.mock('../../contexts/DataContext', () => ({
  useData: () => ({
    currentStaff: { ID: 'EMP-G3', Name: 'A. Sharma', Group: 'Group III(3)' },
    staff: [],
  }),
}));

vi.mock('../../contexts/ToastContext', () => ({
  useToast: () => ({ push: pushMock }),
}));

vi.mock('../../lib/apar/api', () => ({
  fetchAparCycles: (...a: unknown[]) => fetchAparCyclesMock(...a),
  fetchAllVisibleAparReports: (...a: unknown[]) => fetchAllVisibleAparReportsMock(...a),
  fetchMyPendingRoReportIds: (...a: unknown[]) => fetchMyPendingRoReportIdsMock(...a),
  fetchMyPendingRevoReportIds: (...a: unknown[]) => fetchMyPendingRevoReportIdsMock(...a),
  createOrGetAparReport: (...a: unknown[]) => createOrGetAparReportMock(...a),
  fetchAparBundle: (...a: unknown[]) => fetchAparBundleMock(...a),
}));

vi.mock('../../lib/apar/downloadPdf', () => ({
  downloadAparPdf: (...a: unknown[]) => downloadAparPdfMock(...a),
}));

describe('AparHub', () => {
  beforeEach(() => {
    pushMock.mockReset();
    fetchAparCyclesMock.mockReset();
    fetchAllVisibleAparReportsMock.mockReset();
    fetchMyPendingRoReportIdsMock.mockReset();
    fetchMyPendingRevoReportIdsMock.mockReset();
    fetchMyPendingRoReportIdsMock.mockResolvedValue([]);
    fetchMyPendingRevoReportIdsMock.mockResolvedValue([]);
    createOrGetAparReportMock.mockReset();
    fetchAparBundleMock.mockReset();
    downloadAparPdfMock.mockReset();
  });

  it('renders open cycle, detected Group III cadre, and Start APAR action', async () => {
    fetchAparCyclesMock.mockResolvedValue([
      { id: 'c1', name: 'FY 2025-26', start_date: '2025-04-01', end_date: '2026-03-31', status: 'OPEN' },
    ]);
    fetchMyPendingRoReportIdsMock.mockResolvedValue(['r1']);
    fetchAllVisibleAparReportsMock.mockResolvedValue([]);

    render(
      <MemoryRouter>
        <AparHub />
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText('FY 2025-26')).toBeInTheDocument());
    expect(screen.getByText(/Detected cadre: Group III \(Technical Officer\)/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Start APAR/i })).toBeInTheDocument();
  });

  it('shows pending RO markings with 30-day SLA pill and manual-only notice', async () => {
    fetchAparCyclesMock.mockResolvedValue([
      { id: 'c1', name: 'FY 2025-26', start_date: '2025-04-01', end_date: '2026-03-31', status: 'OPEN' },
    ]);
    fetchMyPendingRoReportIdsMock.mockResolvedValue(['r1']);
    fetchAllVisibleAparReportsMock.mockResolvedValue([
      {
        id: 'r1',
        cycle_id: 'c1',
        mapping_id: null,
        staff_id: 'EMP-G2',
        employee_user_id: 'other-user',
        cadre_group: 'GROUP_II',
        period_from: '2025-04-01',
        period_to: '2026-03-31',
        status: 'SUBMITTED_TO_RO',
        ro_due_at: '2020-01-01T00:00:00Z',
        revo_due_at: null,
        representation_due_at: null,
        final_total_100: null,
        created_at: '2025-04-01T00:00:00Z',
        updated_at: '2025-04-01T00:00:00Z',
      },
    ]);

    render(
      <MemoryRouter>
        <AparHub />
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText(/Pending Reporting Officer Markings/i)).toBeInTheDocument());
    expect(screen.getByText(/RO window: overdue .* \(manual forward only\)/i)).toBeInTheDocument();
  });
});
