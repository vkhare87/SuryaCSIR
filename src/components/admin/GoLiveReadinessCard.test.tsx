import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { GoLiveReadinessCard } from './GoLiveReadinessCard';

vi.mock('../../lib/admin/readinessApi', () => ({
  fetchGoLiveReadinessSummary: () => Promise.resolve({
    staff_total: 10,
    staff_unlinked_login: 2,
    desks_total: 11,
    desks_missing_officers: 0,
    active_rooms_count: 3,
    equipment_total: 8,
    equipment_without_in_charge: 1,
    unverified_csir_rules_count: 0,
    open_appraisal_cycles_count: 1,
    apar_eligible_staff_count: 5,
    apar_mapped_in_open_cycle_count: 5,
    data_stewards_count: 4,
    pending_access_requests_count: 0,
  }),
}));

describe('GoLiveReadinessCard', () => {
  it('renders ready/needs-setup status counts and fix links', async () => {
    render(<MemoryRouter><GoLiveReadinessCard /></MemoryRouter>);

    expect(await screen.findByText('7 / 9 ready')).toBeInTheDocument();
    expect(screen.getByText('2 of 10 active staff missing a portal login')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Link people/i })).toHaveAttribute('href', '/data/links');
    expect(screen.getByRole('link', { name: /Assign in-charge/i })).toHaveAttribute('href', '/facilities');
  });
});
