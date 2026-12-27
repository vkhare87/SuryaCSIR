import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TechnicianView } from './TechnicianView';

const logUsageMock = vi.fn().mockResolvedValue(undefined);
const reportFaultMock = vi.fn().mockResolvedValue(undefined);
const recordCalibrationMock = vi.fn().mockResolvedValue(undefined);

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u-tech', divisionCode: 'AMD' } }),
}));

vi.mock('../../contexts/DataContext', () => ({
  useData: () => ({
    equipment: [{ UInsID: 'EQ-1', Name: 'XRD Diffractometer', Division: 'AMD', WorkingStatus: 'Operational', amc_end_date: null }],
    refreshSlice: vi.fn().mockResolvedValue(undefined),
  }),
}));

vi.mock('../../contexts/HomeContext', () => ({
  useHome: () => ({
    ownStaffId: 'S-TECH',
    greeting: 'Good morning',
    doNext: null,
    todayIso: '2026-12-27',
    registerClaimedKeys: vi.fn(),
  }),
}));

vi.mock('../../contexts/ToastContext', () => ({
  useToast: () => ({ push: vi.fn() }),
}));

vi.mock('../../lib/compliance/api', () => ({
  logUsage: (...a: unknown[]) => logUsageMock(...a),
}));

vi.mock('../../lib/home/roleHomesApi', () => ({
  addDaysIso: () => '2027-06-25',
  fetchInChargeIds: () => Promise.resolve([]),
  fetchInstrumentQueue: () => Promise.resolve({ bookings: [], calibrations: [] }),
  fetchOpenFaults: () => Promise.resolve([]),
  recordCalibration: (...a: unknown[]) => recordCalibrationMock(...a),
  reportFault: (...a: unknown[]) => reportFaultMock(...a),
  resolveFault: vi.fn(),
}));

vi.mock('../../components/home/common/DoFirstStrip', () => ({
  DoFirstStrip: () => null,
}));

describe('TechnicianView', () => {
  beforeEach(() => {
    logUsageMock.mockClear();
    reportFaultMock.mockClear();
    recordCalibrationMock.mockClear();
  });

  it('opens inline bench quick-entry drawers and shows in-charge notice when unassigned', async () => {
    render(<MemoryRouter><TechnicianView /></MemoryRouter>);

    expect(await screen.findByText(/No instruments currently list you as in-charge/i)).toBeInTheDocument();

    // Log use drawer
    fireEvent.click(screen.getByRole('button', { name: 'Log instrument use' }));
    fireEvent.change(screen.getByLabelText('Purpose'), { target: { value: 'Powder scan' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Log Entry' }));
    await waitFor(() => expect(logUsageMock).toHaveBeenCalledWith('EQ-1', '2026-12-27', 1, 'S-TECH', 'Powder scan'));

    // Report fault drawer
    fireEvent.click(screen.getByRole('button', { name: 'Report a fault' }));
    fireEvent.change(screen.getByLabelText('Fault summary'), { target: { value: 'Cooling fan rattle' } });
    fireEvent.click(screen.getByRole('button', { name: 'Report Fault' }));
    await waitFor(() => expect(reportFaultMock).toHaveBeenCalledWith('EQ-1', 'Cooling fan rattle', 'MINOR'));
  });
});
