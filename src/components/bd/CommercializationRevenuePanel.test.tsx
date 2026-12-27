import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CommercializationRevenuePanel } from './CommercializationRevenuePanel';

const advanceMock = vi.fn().mockResolvedValue(undefined);
const createMock = vi.fn().mockResolvedValue('dist-2');
const pushMock = vi.fn();

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    hasPermission: () => true,
  }),
}));

vi.mock('../../contexts/DataContext', () => ({
  useData: () => ({
    staff: [{ ID: 'S1', Name: 'Dr. Inventor' }],
  }),
}));

vi.mock('../../contexts/ToastContext', () => ({
  useToast: () => ({ push: pushMock }),
}));

vi.mock('../../lib/bd/crmApi', () => ({
  fetchBdOrganizations: () => Promise.resolve([]),
}));

vi.mock('../../lib/bd/schemesApi', () => ({
  fetchAllTechnologies: () => Promise.resolve([]),
}));

vi.mock('../../lib/bd/commercializationApi', () => ({
  fetchTechTransfersDetailed: () => Promise.resolve([]),
  fetchTransferMilestones: () => Promise.resolve([]),
  createTechTransfer: vi.fn().mockResolvedValue('tt-1'),
  fetchRevenueDistributions: () => Promise.resolve([
    {
      id: 'dist-1',
      source_kind: 'LICENSING',
      transfer_id: null,
      transfer_milestone_id: null,
      service_request_id: null,
      fiscal_year: '2026-27',
      gross_receipt_inr: 1000000,
      deductions_inr: 0,
      distributable_inr: 1000000,
      rule_snapshot: { lab_pct: 40, csir_hq_pct: 20, team_pool_pct: 40 },
      lab_share_inr: 400000,
      csir_hq_share_inr: 200000,
      team_pool_inr: 400000,
      status: 'DRAFT',
      disbursement_ref: null,
      remarks: null,
      created_at: '2026-12-27T00:00:00Z',
    },
  ]),
  fetchRevenueBeneficiaries: () => Promise.resolve([
    { id: 'b1', distribution_id: 'dist-1', staff_id: 'S1', beneficiary_name: 'Dr. Inventor', role_label: 'Inventor', share_pct: 100, amount_inr: 400000 },
  ]),
  saveTransferMilestone: vi.fn(),
  recordMilestoneReceipt: vi.fn(),
  fetchServiceRequests: () => Promise.resolve([
    { id: 'job-1', service_kind: 'CNP', status: 'PAID', request_code: 'CNP-1', title: 'Advice', paid_amount_inr: 88500, total_inr: 88500, gst_inr: 13500 },
    { id: 'job-2', service_kind: 'CNP', status: 'INVOICED', request_code: 'CNP-2', title: 'Not paid', paid_amount_inr: null, total_inr: 100, gst_inr: 0 },
  ]),
  createRevenueDistribution: (...args: unknown[]) => createMock(...args),
  setRevenueBeneficiaries: vi.fn(),
  advanceRevenueDistribution: (...args: unknown[]) => advanceMock(...args),
}));

describe('CommercializationRevenuePanel', () => {
  it('displays CSIR revenue shares and invokes BD_VERIFY advance action', async () => {
    render(<CommercializationRevenuePanel />);
    expect(await screen.findByText('LICENSING · FY 2026-27')).toBeInTheDocument();
    expect(screen.getAllByText('₹4,00,000').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('₹2,00,000')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Verify (BD)' }));
    await waitFor(() => expect(advanceMock).toHaveBeenCalledWith('dist-1', 'BD_VERIFY', null));
  });

  it('shares a chosen payment, with GST taken off', async () => {
    render(<CommercializationRevenuePanel />);
    await screen.findByText('LICENSING · FY 2026-27');
    fireEvent.change(screen.getAllByDisplayValue('LICENSING')[0], { target: { value: 'CONSULTANCY' } });
    const payment = screen.getByLabelText('Payment to share');
    expect(payment).not.toHaveTextContent('Not paid');
    fireEvent.change(payment, { target: { value: 'job-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Calculate Distribution' }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith(expect.objectContaining({
      source_kind: 'CONSULTANCY', service_request_id: 'job-1', transfer_milestone_id: null, gross_receipt_inr: 88500, deductions_inr: 13500,
    })));
  });
});
