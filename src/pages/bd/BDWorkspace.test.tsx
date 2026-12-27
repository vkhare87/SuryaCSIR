import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import BDWorkspace from './BDWorkspace';

vi.mock('../../contexts/DataContext', () => ({
  useData: () => ({
    mous: [],
    techTransfers: [],
    ipIntelligence: [],
    projects: [],
  }),
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    hasPermission: () => true,
  }),
}));

vi.mock('../../contexts/ToastContext', () => ({
  useToast: () => ({ push: vi.fn() }),
}));

vi.mock('../../contexts/RulesContext', () => ({
  useRules: () => ({ rules: [] }),
}));

vi.mock('../../lib/proposals/chain', () => ({
  fetchChainProposals: () => Promise.resolve([]),
  buildChains: () => [],
}));

vi.mock('../../lib/bd/schemesApi', () => ({
  fetchAllTechnologies: () => Promise.resolve([]),
  fetchAllOpenThreads: () => Promise.resolve([]),
  fetchProjectSchemes: () => Promise.resolve([
    {
      code: 'GAP',
      name: 'Grant-in-Aid Project (GAP)',
      leader_user_id: null,
      scheme_group: 'EXTERNAL_GRANT',
      default_overhead_pct: 10,
      requires_bd_vetting: false,
      requires_mou: false,
      active: true,
      justification: 'Seeded standard GAP scheme',
    },
  ]),
  fetchProjectSchemeCategories: () => Promise.resolve([
    {
      code: 'FTT',
      scheme_code: 'HQ',
      name: 'Fast Track Translational (FTT)',
      min_months: 12,
      max_months: 24,
      target_trl: 'TRL 4–7',
      allows_works_head: false,
      active: true,
      justification: 'Seeded standard CSIR HQ category',
    },
  ]),
  saveProjectScheme: vi.fn(),
  saveProjectSchemeCategory: vi.fn(),
}));

describe('BDWorkspace', () => {
  it('renders BD hub tabs and loads flexible schemes/categories', async () => {
    render(<MemoryRouter><BDWorkspace /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'Business Development Hub' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Schemes & CSIR Rules' }));
    expect(await screen.findByText('Grant-in-Aid Project (GAP)')).toBeInTheDocument();
    expect(await screen.findByText('Fast Track Translational (FTT)')).toBeInTheDocument();
  });
});
