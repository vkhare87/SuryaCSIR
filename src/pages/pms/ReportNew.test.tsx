import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import ReportNew from './ReportNew';

const createReport = vi.fn(async () => ({ id: 'r1' }));
// Cycle ended two years ago: its May 15 deadline is long past.
const endDate = `${new Date().getFullYear() - 2}-03-31`;
vi.mock('../../contexts/PMSContext', () => ({
  usePMS: () => ({ cycles: [{ id: 'c1', status: 'OPEN', endDate }], createReport }),
}));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', email: 'a@b', activeRole: 'Scientist' } }) }));
vi.mock('../../contexts/DataContext', () => ({ useData: () => ({ staff: [] }) }));

describe('ReportNew after May 15 (PMS 2026, P0 #4b)', () => {
  it('still creates a draft so the Director can condone the delay', async () => {
    render(
      <MemoryRouter initialEntries={['/pms/reports/new']}>
        <Routes>
          <Route path="/pms/reports/new" element={<ReportNew />} />
          <Route path="/pms/reports/:id/edit" element={<p>edit page</p>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText('edit page')).toBeInTheDocument();
    expect(createReport).toHaveBeenCalledWith('c1');
  });
});
