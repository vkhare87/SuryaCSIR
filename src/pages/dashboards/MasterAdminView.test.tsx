import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MasterAdminView } from './MasterAdminView';
import { WorkAs } from '../../components/home/WorkAs';
import type { Role } from '../../types';
import type { RoleCover } from '../../lib/access/roleCover';

const s = vi.hoisted(() => ({
  roles: [] as string[], activeRole: 'MasterAdmin', setActiveRole: vi.fn(),
  cover: null as unknown, provisioned: true, error: null as string | null,
}));
vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1' }, roles: s.roles, role: s.activeRole, activeRole: s.activeRole, setActiveRole: s.setActiveRole }),
}));
vi.mock('../../contexts/HomeContext', () => ({ useHome: () => ({ roleCover: s.cover }) }));
vi.mock('../../contexts/DataContext', () => ({ useData: () => ({ isBackendProvisioned: s.provisioned, error: s.error }) }));

const cover = (role: Role, holders: number, covered: boolean): RoleCover => ({ role, holders, covered });
const show = (ui = <MasterAdminView />) => render(
  <MemoryRouter initialEntries={['/master-admin']}>
    <Routes><Route path="/master-admin" element={ui} /><Route path="*" element={<p>other page</p>} /></Routes>
  </MemoryRouter>,
);

beforeEach(() => {
  Object.assign(s, { roles: ['MasterAdmin', 'HRAdmin', 'SystemAdmin'], activeRole: 'MasterAdmin', cover: null, provisioned: true, error: null });
  s.setActiveRole.mockReset();
});

describe('MasterAdmin home', () => {
  it('names each office role that nobody covers, with a link to give it', () => {
    s.cover = [cover('HRAdmin', 0, false), cover('SystemAdmin', 1, false), cover('PME', 1, true)];
    show();
    expect(screen.getByText('Nobody is HR Admin')).toBeInTheDocument();
    expect(screen.getByText('IT Admin has not signed in yet')).toBeInTheDocument();
    expect(screen.queryByText(/PME/)).toBeNull();
    const links = screen.getAllByRole('link', { name: /Give role/ });
    expect(links.map((l) => l.getAttribute('href'))).toEqual(Array(2).fill('/admin/access-requests?tab=users'));
  });

  it('says so when every office role has a person', () => {
    s.cover = [cover('HRAdmin', 1, true)];
    show();
    expect(screen.getByText('Every office role has a person.')).toBeInTheDocument();
  });

  it('claims nothing while the cover is not known', () => {
    show();
    expect(screen.queryByText('Every office role has a person.')).toBeNull();
    expect(screen.queryByText(/Nobody is/)).toBeNull();
  });

  it('has no number cards, and keeps the two notes', () => {
    Object.assign(s, { provisioned: false, error: 'staff table down' });
    show();
    expect(screen.queryByText('Total Staff')).toBeNull();
    expect(screen.getByText(/Demo mode/)).toBeInTheDocument();
    expect(screen.getByText(/staff table down/)).toBeInTheDocument();
  });
});

describe('Work as', () => {
  it('switches the role and opens its home page', () => {
    show(<WorkAs />);
    expect(screen.getByRole('button', { name: 'Everything' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'IT Admin' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'HR Admin' }));
    expect(s.setActiveRole).toHaveBeenCalledWith('HRAdmin');
    expect(screen.getByText('other page')).toBeInTheDocument();
  });

  it('is there to go back while working as HR Admin', () => {
    s.activeRole = 'HRAdmin';
    show(<WorkAs />);
    expect(screen.getByRole('button', { name: 'HR Admin' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('is not there for a person who is only HR Admin', () => {
    Object.assign(s, { roles: ['HRAdmin'], activeRole: 'HRAdmin' });
    show(<WorkAs />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
