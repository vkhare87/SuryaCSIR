import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { BDView } from './BDView';

vi.mock('../../contexts/DataContext', () => ({
  useDataLoading: () => false,
  useData: () => ({
    mous: [
      { id: '1', partnerName: 'Acme Steel', partnerType: 'Industry', purpose: 'Testing', signedDate: '2025-01-01', validUntil: '2027-01-15', status: 'Active', divisionCode: 'D1' },
    ],
    techTransfers: [
      { id: 't1', technologyTitle: 'Nano Coating', licensee: 'Acme Steel', licenseeType: 'Industry', agreementType: 'License', agreementDate: '2026-01-01', valueLakhs: 15, status: 'Signed', divisionCode: 'D1' },
    ],
    ipIntelligence: [
      { id: 'ip1', title: 'Green Cement', type: 'Patent', status: 'Granted', filingDate: '2024-01-01', inventors: [], divisionCode: 'D1' },
    ],
  }),
}));

vi.mock('../../contexts/RulesContext', () => ({
  useRules: () => ({
    rules: [
      {
        id: 'r1',
        ruleKey: 'bd.revenue_split_pct',
        value: { licensing: { lab_pct: 40, csir_hq_pct: 20, inventor_pool_pct: 40 } },
        unit: 'pct',
        effectiveFrom: '2025-04-01',
        effectiveTo: null,
        sourceRef: 'CSIR CTT',
        verified: false,
        note: null,
      },
    ],
  }),
}));

vi.mock('../../lib/bd/schemesApi', () => ({
  fetchAllTechnologies: () => Promise.resolve([]),
  fetchAllOpenThreads: () => Promise.resolve([]),
}));

vi.mock('../../lib/bd/commercializationApi', () => ({
  fetchBdEcfSummary: () => Promise.resolve({
    fiscal_year: '2026-27',
    service_quoted_inr: 200000,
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
    open_idfs: 4,
    annuities_due_90d: 1,
  }),
}));

describe('BDView', () => {
  it('renders KPIs, live queue counts, prescribed CSIR rules, and BD hub links', async () => {
    render(<MemoryRouter><BDView /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'Business Development Desk' })).toBeInTheDocument();
    expect(screen.getByText('₹15 L')).toBeInTheDocument();
    expect(screen.getByText('40/40/20')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open BD Hub' })).toHaveAttribute('href', '/bd');
    expect(await screen.findByText(/4 open IDF\(s\) · 1 annuity due within 90d/i)).toBeInTheDocument();
    expect(screen.getByText(/3 invoiced awaiting payment/i)).toBeInTheDocument();
  });
});
