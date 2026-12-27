import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DealPipelinePanel } from './DealPipelinePanel';

const convertMock = vi.fn().mockResolvedValue('mou-1');

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    hasPermission: () => true,
  }),
}));

vi.mock('../../contexts/DataContext', () => ({
  useData: () => ({
    divisions: [{ divCode: 'D1', divName: 'Materials' }],
  }),
}));

vi.mock('../../contexts/ToastContext', () => ({
  useToast: () => ({ push: vi.fn() }),
}));

vi.mock('../../lib/bd/crmApi', () => ({
  fetchBdDeals: () => Promise.resolve([
    {
      id: 'd1',
      partner_name: 'Tata Advanced',
      partner_type: 'Industry',
      division_code: 'D1',
      organization_id: null,
      deal_kind: 'SSP',
      stage: 'TALKS',
      purpose: 'Alloy testing',
      next_step: 'Send quote',
      next_step_by: 'US',
      next_step_due: null,
      last_contact_on: '2026-01-01',
      estimated_value_inr: 1000000,
      probability_pct: 50,
      expected_close_date: null,
      converted_mou_id: null,
      converted_transfer_id: null,
      status: 'OPEN',
    },
  ]),
  fetchBdOrganizations: () => Promise.resolve([]),
  saveBdDeal: vi.fn(),
  advanceBdDealStage: vi.fn(),
  convertDealToMou: (...args: unknown[]) => convertMock(...args),
  convertDealToTransfer: vi.fn(),
}));

describe('DealPipelinePanel', () => {
  it('computes open and weighted pipeline values and converts deal to MoU', async () => {
    render(<DealPipelinePanel />);
    expect(await screen.findByText('Tata Advanced')).toBeInTheDocument();
    expect(screen.getAllByText('₹10,00,000').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('₹5,00,000')).toBeInTheDocument();
    expect(screen.getAllByText('Idle 21d+').length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole('button', { name: 'MoU' }));
    await waitFor(() => expect(convertMock).toHaveBeenCalledWith('d1', 'MOU'));
  });
});
