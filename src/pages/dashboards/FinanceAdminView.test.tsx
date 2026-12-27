import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { FinanceAdminView } from './FinanceAdminView';

vi.mock('../../contexts/DataContext', () => ({
  useDataLoading: () => false,
  useData: () => ({
    projects: [
      {
        ProjectID: 'P1',
        ProjectNo: 'GAP-1',
        ProjectName: 'Active Alloy Project',
        DivisionCode: 'D1',
        FundType: 'External',
        SponsorerName: 'DST',
        SanctionedCost: '₹25,00,000',
        UtilizedAmount: '₹5,00,000',
        StartDate: '2026-01-01',
        CompletioDate: '2028-01-01',
        Status: 'Active',
      },
      {
        ProjectID: 'P2',
        ProjectNo: 'OLP-2',
        ProjectName: 'Seed Study',
        DivisionCode: 'D1',
        FundType: 'Internal',
        SponsorerName: 'CSIR',
        SanctionedCost: '',
        UtilizedAmount: '',
        StartDate: '2026-01-01',
        CompletioDate: '2027-01-01',
        Status: 'Active',
      },
    ],
  }),
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u-fin', activeRole: 'FinanceAdmin' },
    hasPermission: (roles: string[]) => roles.includes('FinanceAdmin'),
  }),
}));

vi.mock('../../contexts/ToastContext', () => ({
  useToast: () => ({ push: vi.fn() }),
}));

vi.mock('../../lib/projects/workbenchApi', () => ({
  fetchAllUcSe: () => Promise.resolve([]),
  advanceProjectUcSe: vi.fn(),
}));

vi.mock('../../lib/bd/commercializationApi', () => ({
  fetchBdEcfSummary: () => Promise.resolve({
    fiscal_year: '2026-27',
    service_quoted_inr: 150000,
    service_received_inr: 100000,
    licensing_received_inr: 500000,
    licensing_pipeline_inr: 250000,
    grant_receipts_fy_inr: 400000,
    total_ecf_received_inr: 1000000,
    revenue_distributed_fy_inr: 500000,
    revenue_pending_approvals: 2,
    pending_uc_finance: 1,
    pending_service_payments: 3,
    pending_milestone_receipts: 1,
    open_idfs: 2,
    annuities_due_90d: 1,
  }),
}));

describe('FinanceAdminView', () => {
  it('parses formatted and empty SanctionedCost safely and renders Finance queues', async () => {
    render(<MemoryRouter><FinanceAdminView /></MemoryRouter>);

    expect(screen.queryByText('N/A')).not.toBeInTheDocument();
    expect(await screen.findByText('External Cash Flow (ECF) Snapshot · FY 2026-27')).toBeInTheDocument();

    const revLink = screen.getByRole('link', { name: /Revenue-sharing distributions pending/i });
    expect(revLink).toHaveAttribute('href', '/bd?tab=revenue');
    const srvLink = screen.getByRole('link', { name: /Invoiced consultancy & testing awaiting payment/i });
    expect(srvLink).toHaveAttribute('href', '/bd?tab=services');
  });
});
