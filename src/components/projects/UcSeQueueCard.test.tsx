import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { UcSeQueueCard } from './UcSeQueueCard';

const advanceMock = vi.fn().mockResolvedValue(undefined);

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    hasPermission: (roles: string[]) => roles.includes('FinanceAdmin'),
  }),
}));

vi.mock('../../contexts/DataContext', () => ({
  useData: () => ({
    projects: [{ ProjectID: 'P1', ProjectNo: 'GAP-001', ProjectName: 'Green Alloy' }],
  }),
}));

vi.mock('../../contexts/ToastContext', () => ({
  useToast: () => ({ push: vi.fn() }),
}));

vi.mock('../../lib/projects/workbenchApi', () => ({
  fetchAllUcSe: () => Promise.resolve([
    {
      id: 'uc-1',
      project_id: 'P1',
      fiscal_year: '2026-27',
      kind: 'GFR_12A',
      opening_balance: 0,
      grants_received: 500000,
      interest_earned: 0,
      total_available: 500000,
      expenditure: 300000,
      unspent_refunded: 0,
      closing_balance: 200000,
      head_breakdown: [],
      status: 'PME_VERIFIED',
    },
    {
      id: 'uc-2',
      project_id: 'P1',
      fiscal_year: '2025-26',
      kind: 'SE_ANNUAL',
      opening_balance: 0,
      grants_received: 100000,
      interest_earned: 0,
      total_available: 100000,
      expenditure: 100000,
      unspent_refunded: 0,
      closing_balance: 0,
      head_breakdown: [],
      status: 'DRAFT',
    },
  ]),
  advanceProjectUcSe: (...a: unknown[]) => advanceMock(...a),
}));

describe('UcSeQueueCard', () => {
  it('shows actionable UC/SE for FinanceAdmin and supports inline verify', async () => {
    render(<MemoryRouter><UcSeQueueCard /></MemoryRouter>);

    expect(await screen.findByText('GAP-001 — Green Alloy')).toBeInTheDocument();
    expect(screen.getByText('Actionable (1)')).toBeInTheDocument();
    expect(screen.getByText('All (2)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Finance Verify' }));
    await waitFor(() => expect(advanceMock).toHaveBeenCalledWith('uc-1', 'FINANCE_VERIFY', ''));
  });
});
