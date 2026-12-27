import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ProjectFormModal } from './ProjectFormModal';

const onboardMock = vi.fn().mockResolvedValue('PRJ-1');

vi.mock('../contexts/DataContext', () => ({
  useData: () => ({
    divisions: [{ divCode: 'D1', divName: 'Materials' }],
    staff: [{ ID: 'S-101', Name: 'Dr. Meera Scientist', Division: 'D1' }],
    mous: [{ id: 'mou-1', partnerName: 'Acme Steel', status: 'Active' }],
    refreshSlice: vi.fn().mockResolvedValue(undefined),
  }),
}));

vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({
    hasPermission: () => true,
  }),
}));

vi.mock('../lib/bd/schemesApi', () => ({
  fetchProjectSchemes: () => Promise.resolve([
    {
      code: 'SSP',
      name: 'Sponsored Project (SSP)',
      leader_user_id: null,
      scheme_group: 'COMMERCIAL_BD',
      default_overhead_pct: 20,
      requires_bd_vetting: true,
      requires_mou: true,
      active: true,
      justification: 'Seeded SSP scheme',
    },
  ]),
}));

vi.mock('../lib/projects/onboardingApi', () => ({
  projectOnboardDirect: (...args: unknown[]) => onboardMock(...args),
  projectUpdateMetadata: vi.fn(),
  projectCancelOrArchive: vi.fn(),
}));

describe('ProjectFormModal onboarding wizard', () => {
  it('submits pi_staff_id cleanly without writing raw staff ID into PrincipalInvestigator', async () => {
    const onClose = vi.fn();
    render(<ProjectFormModal isOpen onClose={onClose} />);

    fireEvent.change(screen.getByPlaceholderText('GAP-2026-001'), { target: { value: 'SSP-2026-01' } });
    fireEvent.change(screen.getByPlaceholderText('Internal ID'), { target: { value: 'PRJ-1' } });
    const textboxes = screen.getAllByRole('textbox');
    fireEvent.change(textboxes[2], { target: { value: 'Sponsored Alloy Study' } });

    const piSelect = screen.getAllByRole('combobox').find((el) => el.textContent?.includes('Dr. Meera Scientist'));
    if (piSelect) fireEvent.change(piSelect, { target: { value: 'S-101' } });

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Onboard Project' }));

    await waitFor(() => expect(onboardMock).toHaveBeenCalledTimes(1));
    const [payload] = onboardMock.mock.calls[0] as [Record<string, unknown>];
    expect(payload.pi_staff_id).toBe('S-101');
    expect(payload.pi_name).toBeNull();
    expect(payload.project_id).toBe('PRJ-1');
  });
});
