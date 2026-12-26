import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { featureAccessible } from '../../lib/access/featureControls';
import type { FeatureControl } from '../../types';

const { feature } = vi.hoisted(() => ({
  feature: { controls: [] as FeatureControl[], grants: new Set<string>() },
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ role: 'Scientist', logout: vi.fn() }),
}));

vi.mock('../../contexts/FeatureControlContext', () => ({
  useFeatureControls: () => ({
    canAccess: (path: string) => featureAccessible(path, 'Scientist', feature.controls, feature.grants),
  }),
}));

function renderSidebar(badges?: Record<string, number>, at = '/scientist', deviceType = 'desktop') {
  render(
    <MemoryRouter initialEntries={[at]}>
      <Sidebar
        isMobile={false}
        deviceType={deviceType}
        mobileOpen={false}
        badges={badges}
        onCloseMobile={vi.fn()}
        onOpenSettings={vi.fn()}
      />
    </MemoryRouter>,
  );
}
const area = (name: RegExp) => screen.getByRole('button', { name });
const page = (name: string | RegExp) => screen.queryByRole('link', { name });

describe('Sidebar: areas, then the pages of one area', () => {
  beforeEach(() => {
    feature.controls = [];
    feature.grants = new Set();
  });

  it('starts at Home with the pages a Scientist uses most', () => {
    renderSidebar({ '/pms': 3 });
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(page('Dashboard')).toHaveAttribute('href', '/scientist');
    expect(page('Dashboard')).toHaveAttribute('aria-current', 'page');
    const forYou = within(screen.getByRole('region', { name: 'For you' }));
    expect(forYou.getAllByRole('link').map(a => a.textContent)).toEqual(['Performance Mgmt3', 'Projects', 'Progress Reports']);
    expect(page('PhD Tracker')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Admin' })).toBeNull();
  });

  it('an area shows all of its pages, and the text of the page the user points at', () => {
    renderSidebar();
    fireEvent.click(area(/^People/));
    expect(area(/^People/)).toHaveAttribute('aria-pressed', 'true');
    expect(page('PhD Tracker')).toBeInTheDocument();
    expect(page('Performance Mgmt')).toBeInTheDocument();
    expect(page('Human Capital')).toBeNull();
    fireEvent.mouseEnter(page('PhD Tracker')!);
    expect(screen.getByText(/from registration to thesis/)).toBeInTheDocument();
  });

  it('follows the page: a link in Home stays in Home, another page opens its own area', () => {
    renderSidebar();
    fireEvent.click(page('Projects')!);
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(page('Projects')).toHaveAttribute('aria-current', 'page');
    cleanup();
    renderSidebar({}, '/projects/P1');
    expect(screen.getByRole('heading', { name: 'Research' })).toBeInTheDocument();
    expect(page('Projects')).toHaveAttribute('aria-current', 'page');
  });

  it('marks one page only when one path begins with another', () => {
    feature.grants = new Set(['/staff', '/staff/project']);
    renderSidebar({}, '/staff/project');
    expect(screen.getAllByRole('link', { current: 'page' }).map(a => a.textContent)).toEqual(['Project Staff']);
  });

  it('on a tablet the pages open over the page and close after a choice', () => {
    renderSidebar({}, '/scientist', 'tablet');
    expect(screen.queryByRole('link')).toBeNull();
    fireEvent.click(area(/^Research/));
    fireEvent.click(page('Proposals')!);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('hides a page that Feature Controls switched off, and shows one granted to this user', () => {
    feature.controls = [{
      feature_key: '/pms', enabled: false, disabled_roles: [], note: null, updated_by: null, updated_at: '',
    }];
    feature.grants = new Set(['/intelligence']);
    renderSidebar();
    expect(page('Performance Mgmt')).toBeNull();
    fireEvent.click(area(/^Discover/));
    expect(page('Intelligence')).toBeInTheDocument();
  });
});
