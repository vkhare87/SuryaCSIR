import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ACCESS_MAP, FEATURE_LABELS } from '../constants/access';
import { FEATURE_SECTIONS } from '../constants/guide';
import type { Role } from '../types';
import Features from './Features';
import RoleGuide from './RoleGuide';

let role: Role = 'Scientist';
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ role }) }));
vi.mock('../contexts/FeatureControlContext', () => ({
  useFeatureControls: () => ({
    canAccess: (p: keyof typeof ACCESS_MAP) => p !== '/phd' && (ACCESS_MAP[p] as Role[]).includes(role),
  }),
}));

const guide = (search = '') =>
  render(<MemoryRouter initialEntries={[`/guide${search}`]}><RoleGuide /></MemoryRouter>);
const features = () => render(<MemoryRouter><Features /></MemoryRouter>);

describe('FEATURE_SECTIONS', () => {
  it('holds every page once, except the Features page itself', () => {
    const listed = FEATURE_SECTIONS.flatMap(s => s.features.map(f => f.path));
    expect([...listed].sort()).toEqual(Object.keys(ACCESS_MAP).filter(p => p !== '/features').sort());
  });
});

describe('Role guide', () => {
  it('lists the pages the chosen role can open, and no others', () => {
    guide('?role=Technician');
    expect(screen.getByRole('heading', { level: 2, name: 'Technician' })).toBeInTheDocument();
    expect(screen.getByText(FEATURE_LABELS['/facilities'])).toBeInTheDocument();
    expect(screen.queryByText(FEATURE_LABELS['/projects'])).toBeNull();
  });

  it('is public, so admin roles and admin pages stay out of the lists', () => {
    for (const r of ['HRAdmin', 'FinanceAdmin', 'SystemAdmin', 'MasterAdmin']) {
      const { unmount } = guide(`?role=${r}`);
      expect(screen.queryByText('Pages you can open')).toBeNull();
      unmount();
    }
    guide('?role=Director');
    expect(screen.getByText('Pages you can open')).toBeInTheDocument();
    expect(screen.queryByText(FEATURE_LABELS['/admin/setup'])).toBeNull();
  });

  it('falls back to Scientist for an unknown role', () => {
    guide('?role=Nobody');
    expect(screen.getByRole('heading', { level: 2, name: 'Scientist' })).toBeInTheDocument();
  });
});

describe('Features page', () => {
  it('links what the user can open, and says who can open the rest', () => {
    role = 'Scientist';
    features();
    expect(screen.getByRole('link', { name: 'Open Projects' })).toHaveAttribute('href', '/projects');
    expect(screen.queryByRole('link', { name: 'Open Recruitment' })).toBeNull();
    expect(screen.getAllByText('Who can open it: HR Admin, Master Admin').length).toBeGreaterThan(0);
    expect(screen.getByText('Switched off by the administrator.')).toBeInTheDocument();
  });

  it('hides the admin tools from people who wait for a role', () => {
    role = 'DefaultUser';
    const { unmount } = features();
    expect(screen.queryByRole('heading', { name: 'Admin' })).toBeNull();
    unmount();
    role = 'Scientist';
    features();
    expect(screen.getByRole('heading', { name: 'Admin' })).toBeInTheDocument();
  });
});
