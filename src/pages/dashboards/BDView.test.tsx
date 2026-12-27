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

describe('BDView', () => {
  it('renders KPIs, prescribed CSIR rules, and BD hub links', async () => {
    render(<MemoryRouter><BDView /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'Business Development Desk' })).toBeInTheDocument();
    expect(screen.getByText('₹15 L')).toBeInTheDocument();
    expect(screen.getByText('40/40/20')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open BD Hub' })).toHaveAttribute('href', '/bd');
  });
});
