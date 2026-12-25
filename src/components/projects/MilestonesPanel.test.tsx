import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MilestonesPanel } from './MilestonesPanel';
import type { ProjectInfo } from '../../types';
import type { ProjectMilestone } from '../../types/projectFile';

const { setMilestoneDate } = vi.hoisted(() => ({ setMilestoneDate: vi.fn(async () => 'FORECAST') }));
vi.mock('../../lib/projects/projectFileApi', () => ({
  addMilestone: vi.fn(), decideMilestone: vi.fn(), reportMilestone: vi.fn(), uploadProjectDocument: vi.fn(), setMilestoneDate,
}));

const milestone = {
  id: 'm1', projectId: 'P/1', title: 'Pilot batch', targetDate: '2027-03-01', status: 'PLANNED',
  dates: [
    { id: 'd1', date: '2027-01-01', source: 'BASELINE', reportedOn: '2026-06-01', reason: null },
    { id: 'd2', date: '2027-03-01', source: 'TARGET', reportedOn: '2026-10-01', reason: 'Furnace repair' },
    { id: 'd3', date: '2027-04-15', source: 'FORECAST', reportedOn: '2026-12-01', reason: 'Late powder' },
  ],
} as unknown as ProjectMilestone;

const show = (who: { isOffice: boolean; isParty: boolean }, onChanged = vi.fn(async () => {})) => {
  render(<MilestonesPanel project={{ ProjectID: 'P/1' } as ProjectInfo} startDate={null} milestones={[milestone]} onChanged={onChanged} {...who} />);
  return onChanged;
};

describe('MilestonesPanel dates', () => {
  beforeEach(() => setMilestoneDate.mockClear());

  it('shows every date the milestone had and what the team expects', () => {
    show({ isOffice: false, isParty: false });
    expect(screen.getByText('Date history (3)')).toBeInTheDocument();
    expect(screen.getByText(/Team expects 2027-04-15 · Late powder/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /date|delay/i })).toBeNull();
  });

  it('asks the team for a reason, then saves and reloads', async () => {
    const onChanged = show({ isOffice: false, isParty: true });
    fireEvent.click(screen.getByRole('button', { name: 'Report a delay' }));
    fireEvent.change(screen.getByLabelText('Expected date'), { target: { value: '2027-05-01' } });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Vendor slip' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(setMilestoneDate).toHaveBeenCalledWith('m1', '2027-05-01', 'Vendor slip');
  });

  it('lets the office change the agreed date', () => {
    show({ isOffice: true, isParty: false });
    expect(screen.getByRole('button', { name: 'Change date' })).toBeInTheDocument();
  });
});
