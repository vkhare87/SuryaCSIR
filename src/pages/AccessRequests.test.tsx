import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AccessRequests from './AccessRequests';

const h = vi.hoisted(() => ({ activeRole: 'SystemAdmin', roles: undefined as string[] | undefined, rpc: vi.fn(), push: vi.fn() }));
vi.mock('../utils/supabaseClient', () => {
  const row = {
    id: 'r1', email: 'new@x', created_at: '2027-01-01T05:00:00Z', requested_roles: ['Scientist', 'HRAdmin'],
    requested_division: null, justification: '', status: 'PENDING',
  };
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'eq']) q[m] = () => q;
  q.order = () => Promise.resolve({ data: [row], error: null });
  return { supabase: { from: () => q, rpc: h.rpc } };
});
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ activeRole: h.activeRole, roles: h.roles ?? [h.activeRole] }) }));
vi.mock('../contexts/DataContext', () => {
  const data = { staff: [], divisions: [] };
  return { useData: () => data };
});
vi.mock('../contexts/ToastContext', () => {
  const toast = { push: h.push };
  return { useToast: () => toast };
});
vi.mock('../components/admin/ManageUsersTab', () => ({ ManageUsersTab: () => <p>the user list</p> }));

const show = (at = '/admin/access-requests') => render(<MemoryRouter initialEntries={[at]}><AccessRequests /></MemoryRouter>);

beforeEach(() => {
  h.activeRole = 'SystemAdmin';
  h.roles = undefined;
  h.rpc.mockReset().mockResolvedValue({ data: null, error: null });
});

describe('AccessRequests', () => {
  it('opens Manage Users from the link on the MasterAdmin home', async () => {
    show('/admin/access-requests?tab=users');
    expect(screen.getByText('the user list')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pending Requests' }));
    expect(await screen.findByText('new@x')).toBeInTheDocument();
  });

  it('IT Admin grants the other roles; the admin role stays unticked', async () => {
    show();
    const hr = await screen.findByRole('checkbox', { name: 'HR Admin' });
    expect(hr).toBeDisabled();
    expect(hr).not.toBeChecked();
    expect(screen.getByText('Only the Master Admin can give or remove these roles.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Approve/ }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('approve_access_request', expect.objectContaining({ p_roles: ['Scientist'] })));
    await waitFor(() => expect(h.push).toHaveBeenCalledWith('Access granted. The other roles wait for the Master Admin.', 'success'));
  });

  it('a Master Admin who works as IT Admin still grants every role, so none is lost', async () => {
    h.roles = ['MasterAdmin', 'HRAdmin', 'SystemAdmin'];
    show();
    expect(await screen.findByRole('checkbox', { name: 'HR Admin' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: /Approve/ }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('approve_access_request', expect.objectContaining({ p_roles: ['Scientist', 'HRAdmin'] })));
  });

  it('Master Admin can grant all requested roles', async () => {
    h.activeRole = 'MasterAdmin';
    show();
    expect(await screen.findByRole('checkbox', { name: 'HR Admin' })).toBeChecked();
    expect(screen.queryByText('Only the Master Admin can give or remove these roles.')).toBeNull();
  });
});
