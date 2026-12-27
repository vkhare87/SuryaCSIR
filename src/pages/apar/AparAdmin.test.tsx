import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AparAdmin from './AparAdmin';

const pushMock = vi.fn();
const bulkInitiateMock = vi.fn().mockResolvedValue(1);
const bulkCommunicateMock = vi.fn().mockResolvedValue(1);
const bulkFinalizeMock = vi.fn().mockResolvedValue(1);
const saveMappingMock = vi.fn().mockResolvedValue('m1');

vi.mock('../../contexts/DataContext', () => ({
  useData: () => ({
    staff: [
      { ID: 'EMP-1', Name: 'Asha Technician', Division: 'AMD', Designation: 'Tech Officer' },
      { ID: 'RO-1', Name: 'Dr. Ramesh RO', Division: 'AMD', Designation: 'Principal Scientist' },
      { ID: 'REVO-1', Name: 'Dr. Sunita RevO', Division: 'AMD', Designation: 'Chief Scientist' },
    ],
  }),
}));

vi.mock('../../contexts/ToastContext', () => ({
  useToast: () => ({ push: pushMock }),
}));

vi.mock('../../lib/apar/api', () => ({
  fetchAparCycles: () => Promise.resolve([{ id: 'c1', name: '2026-27', start_date: '2026-04-01', end_date: '2027-03-31', status: 'OPEN' }]),
  fetchAparMappings: () => Promise.resolve([
    {
      id: 'm1',
      cycle_id: 'c1',
      staff_id: 'EMP-1',
      employee_user_id: 'u1',
      cadre_group: 'GROUP_III',
      reviewing_officer_staff_id: 'REVO-1',
      reviewing_officer_user_id: 'u-revo',
      part1_verified_at: null,
      notes: '',
      reporting_officers: [{ id: 'ro-row', mapping_id: 'm1', ro_staff_id: 'RO-1', ro_user_id: 'u-ro', period_from: null, period_to: null, is_primary: true }],
    },
    {
      id: 'm2',
      cycle_id: 'c1',
      staff_id: 'EMP-2',
      employee_user_id: null,
      cadre_group: 'GROUP_I',
      reviewing_officer_staff_id: null,
      reviewing_officer_user_id: null,
      part1_verified_at: null,
      notes: '',
      reporting_officers: [],
    },
  ]),
  fetchAparReportsForCycle: () => Promise.resolve([
    {
      id: 'r1',
      cycle_id: 'c1',
      mapping_id: 'm1',
      staff_id: 'EMP-1',
      cadre_group: 'GROUP_III',
      status: 'REVIEWED_PENDING_DISCLOSURE',
      ro_due_at: null,
      representation_due_at: null,
      final_total_100: 88,
    },
  ]),
  bulkInitAparMappings: vi.fn().mockResolvedValue(0),
  bulkInitiateAparReports: (...a: unknown[]) => bulkInitiateMock(...a),
  bulkCommunicateAparReports: (...a: unknown[]) => bulkCommunicateMock(...a),
  bulkFinalizeExpiredAparReports: (...a: unknown[]) => bulkFinalizeMock(...a),
  createOrGetAparReport: vi.fn(),
  hrForwardAparToRevo: vi.fn(),
  saveAparMapping: (...a: unknown[]) => saveMappingMock(...a),
}));

describe('AparAdmin', () => {
  beforeEach(() => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    pushMock.mockReset();
    bulkInitiateMock.mockClear();
    bulkCommunicateMock.mockClear();
    bulkFinalizeMock.mockClear();
    saveMappingMock.mockClear();
  });

  it('shows officer names, supports bulk actions, and uses searchable StaffPicker in mapping modal', async () => {
    render(<MemoryRouter><AparAdmin /></MemoryRouter>);

    await waitFor(() => expect(screen.getByText('Asha Technician')).toBeInTheDocument());
    expect(screen.getByText('Dr. Ramesh RO')).toBeInTheDocument();
    expect(screen.getByText('Dr. Sunita RevO')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Initiate All Drafts \(1\)/i }));
    await waitFor(() => expect(bulkInitiateMock).toHaveBeenCalledWith('c1'));

    fireEvent.click(screen.getByRole('button', { name: /Communicate Ready \(1\)/i }));
    await waitFor(() => expect(bulkCommunicateMock).toHaveBeenCalledWith('c1'));

    // Open mapping modal and verify picker chips instead of raw ID textbox
    fireEvent.click(screen.getAllByRole('button', { name: /^Map$/ })[0]);
    expect(screen.getByRole('button', { name: /Remove Dr\. Ramesh RO/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Clear Dr\. Sunita RevO/i })).toBeInTheDocument();
  });
});
