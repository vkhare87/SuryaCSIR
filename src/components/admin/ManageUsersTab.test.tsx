import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ManageUsersTab } from './ManageUsersTab';

const h = vi.hoisted(() => ({ activeRole: 'MasterAdmin', roles: undefined as string[] | undefined, rpc: vi.fn(), push: vi.fn(), users: [] as unknown[] }));
vi.mock('../../utils/supabaseClient', () => ({ supabase: { rpc: h.rpc } }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ activeRole: h.activeRole, roles: h.roles ?? [h.activeRole] }) }));
vi.mock('../../contexts/DataContext', () => {
  const data = { staff: [], divisions: [] };
  return { useData: () => data };
});
vi.mock('../../contexts/ToastContext', () => ({ useToast: () => ({ push: h.push }) }));

const NOTE = 'Only the Master Admin can give or remove these roles.';
const user = (roles: string[], over = {}) => ({
  user_id: 'u9', email: 'nine@x', active_role: roles[0], roles, division_code: null, last_seen_at: null, must_change_password: false, ...over,
});
const open = async () => {
  render(<ManageUsersTab />);
  fireEvent.click(await screen.findByRole('button', { name: /nine@x/ }));
};
const box = (name: string) => screen.getByRole('checkbox', { name });
const savedRoles = () => h.rpc.mock.calls.find(([fn]) => fn === 'admin_set_user_roles')?.[1].p_roles;

beforeEach(() => {
  h.activeRole = 'MasterAdmin';
  h.roles = undefined;
  h.users = [user(['Scientist'])];
  h.push.mockReset();
  h.rpc.mockReset();
  h.rpc.mockImplementation((fn: string) => Promise.resolve({ data: fn === 'admin_list_users' ? h.users : null, error: null }));
});

describe('ManageUsersTab', () => {
  it('shows role names that people know, with Business Development', async () => {
    await open();
    for (const name of ['HR Admin', 'IT Admin', 'Business Development']) expect(box(name)).toBeEnabled();
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it('IT Admin cannot tick the admin roles or Director', async () => {
    h.activeRole = 'SystemAdmin';
    await open();
    for (const name of ['Director', 'HR Admin', 'Finance Admin', 'IT Admin', 'Master Admin']) expect(box(name)).toBeDisabled();
    expect(box('HOD')).toBeEnabled();
    expect(screen.getByText(NOTE)).toBeInTheDocument();
  });

  it('a Master Admin who works as IT Admin can still tick the admin roles', async () => {
    h.activeRole = 'SystemAdmin';
    h.roles = ['MasterAdmin', 'HRAdmin', 'SystemAdmin'];
    await open();
    expect(box('Director')).toBeEnabled();
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it('Master Admin brings HR Admin and IT Admin, and takes them away', async () => {
    await open();
    fireEvent.click(box('Master Admin'));
    for (const name of ['HR Admin', 'IT Admin']) {
      expect(box(name)).toBeChecked();
      expect(box(name)).toBeDisabled();
    }
    fireEvent.click(box('Master Admin'));
    for (const name of ['Master Admin', 'HR Admin', 'IT Admin']) expect(box(name)).not.toBeChecked();
    expect(box('HR Admin')).toBeEnabled();
    fireEvent.click(box('Master Admin'));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(savedRoles()).toEqual(['Scientist', 'MasterAdmin', 'HRAdmin', 'SystemAdmin']));
  });

  it('shows the last sign-in and asks for a new password at the next login', async () => {
    h.users = [user(['Scientist'], { last_seen_at: '2026-12-30T05:00:00Z' })];
    await open();
    expect(within(screen.getByRole('button', { name: /nine@x/ })).getByText(/Last sign-in: .*2026/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reset password at next login' }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('admin_force_password_reset', { p_user_id: 'u9' }));
    expect(h.push).toHaveBeenCalledWith(expect.stringMatching(/next login/), 'success');
  });

  it('says when a person has never signed in', async () => {
    await open();
    expect(screen.getByText('Last sign-in: never')).toBeInTheDocument();
  });
});
