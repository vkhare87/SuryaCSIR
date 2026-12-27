import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ServiceRequestsPanel } from './ServiceRequestsPanel';

const transitionMock = vi.fn().mockResolvedValue(undefined);
const pushMock = vi.fn();

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    hasPermission: () => true,
  }),
}));

vi.mock('../../contexts/DataContext', () => ({
  useData: () => ({
    divisions: [{ divCode: 'D1', divName: 'Materials' }],
    staff: [{ ID: 'S1', Name: 'Dr. Lead' }],
  }),
}));

vi.mock('../../contexts/ToastContext', () => ({
  useToast: () => ({ push: pushMock }),
}));

vi.mock('@react-pdf/renderer', () => ({
  Document: ({ children }: { children: unknown }) => children,
  Page: ({ children }: { children: unknown }) => children,
  StyleSheet: { create: (s: unknown) => s },
  Text: ({ children }: { children: unknown }) => children,
  View: ({ children }: { children: unknown }) => children,
  pdf: () => ({ toBlob: () => Promise.resolve(new Blob()) }),
}));

vi.mock('../../lib/bd/crmApi', () => ({
  fetchBdOrganizations: () => Promise.resolve([]),
}));

vi.mock('../../lib/bd/commercializationApi', () => ({
  fetchServiceRequests: () => Promise.resolve([
    {
      id: 'sr-1',
      request_code: 'CNP-2026-0001',
      service_kind: 'CNP',
      title: 'Failure Analysis',
      organization_id: null,
      client_name: 'BHEL Bhopal',
      division_code: 'D1',
      lead_staff_id: 'S1',
      project_id: null,
      scope: 'Alloy testing',
      status: 'COSTED',
      direct_cost_inr: 100000,
      overhead_pct: 25,
      overhead_inr: 25000,
      subtotal_inr: 125000,
      gst_pct: 18,
      gst_inr: 22500,
      total_inr: 147500,
      quote_valid_until: null,
      work_order_ref: null,
      work_order_date: null,
      report_delivered_on: null,
      invoice_ref: null,
      payment_ref: null,
      paid_amount_inr: null,
      payment_confirmed_at: null,
    },
  ]),
  fetchServiceCostItems: () => Promise.resolve([
    {
      id: 'ci-1',
      service_request_id: 'sr-1',
      item_kind: 'MANPOWER',
      description: 'Scientist effort',
      quantity: 2,
      unit: 'days',
      unit_rate_inr: 50000,
      amount_inr: 100000,
      equipment_id: null,
    },
  ]),
  saveServiceRequest: vi.fn(),
  saveServiceCostItem: vi.fn(),
  deleteServiceCostItem: vi.fn(),
  transitionServiceRequest: (...args: unknown[]) => transitionMock(...args),
}));

describe('ServiceRequestsPanel', () => {
  it('renders cost sheet totals and triggers status transition', async () => {
    render(<ServiceRequestsPanel />);
    expect(await screen.findByText('BHEL Bhopal · D1')).toBeInTheDocument();
    expect(screen.getAllByText('₹1,47,500').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('₹25,000')).toBeInTheDocument();
    expect(screen.getByText('₹22,500')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Mark Quoted' }));
    await waitFor(() => expect(transitionMock).toHaveBeenCalledWith({
      service_id: 'sr-1',
      status: 'QUOTED',
      ref: null,
      paid_amount_inr: null,
    }));
  });
});
