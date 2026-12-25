import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import OperationsDesk from './OperationsDesk';

const { fetchDesk } = vi.hoisted(() => ({ fetchDesk: vi.fn() }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' }, activeRole: 'Student' }) }));
vi.mock('../../contexts/DataContext', () => ({ useData: () => ({ equipment: [], staff: [], projects: [], divisions: [] }), useDataLoading: () => false }));
vi.mock('../../contexts/HomeContext', () => ({ useHome: () => ({ todayIso: '2026-12-25', ownStaff: null }) }));
vi.mock('../../lib/home/stage5Api', async orig => ({ ...await orig<object>(), fetchOperationsDeskData: fetchDesk, fetchMyDesks: async () => [] }));

const show = () => render(<MemoryRouter><OperationsDesk /></MemoryRouter>);

describe('OperationsDesk', () => {
  it('says the shelf is empty only after the desk has loaded', async () => {
    let finish: (d: object) => void = () => {};
    fetchDesk.mockReturnValueOnce(new Promise(r => { finish = r; }));
    show();
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    expect(screen.queryByText(/No forms on the shelf/)).toBeNull();
    finish({ bookings: [], leaves: [], letters: [], dak: [], forms: [], safety: [] });
    expect(await screen.findByText(/No forms on the shelf/)).toBeInTheDocument();
  });

  it('says so when the desk does not load', async () => {
    fetchDesk.mockRejectedValueOnce(new Error('down'));
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent('did not load');
    expect(screen.queryByText(/No forms on the shelf/)).toBeNull();
  });
});
