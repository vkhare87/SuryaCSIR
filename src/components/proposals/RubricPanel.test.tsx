import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { RubricPanel } from './RubricPanel';

const api = vi.hoisted(() => ({ list: vi.fn(), score: vi.fn() }));

vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me', roles: ['Director'] } }) }));
vi.mock('../../contexts/DataContext', () => ({
  useData: () => ({ staff: [{ user_id: 'u1', Name: 'Dr A' }, { user_id: 'u2', Name: 'Dr B' }] }),
}));
vi.mock('../../lib/proposals/rubricApi', async (orig) => ({
  ...(await orig<typeof import('../../lib/proposals/rubricApi')>()),
  listRubricScores: api.list,
  scoreProposal: api.score,
}));

const P = { id: 'p1', status: 'UNDER_REVIEW', piUserId: 'pi', createdBy: 'pi', coPIs: [] } as const;

const fill =(n: string, f: string, i: string) => {
  fireEvent.change(screen.getByLabelText('Novelty'), { target: { value: n } });
  fireEvent.change(screen.getByLabelText('Feasibility'), { target: { value: f } });
  fireEvent.change(screen.getByLabelText('Impact'), { target: { value: i } });
  fireEvent.submit(screen.getByRole('button', { name: 'Save my score' }));
};

describe('RubricPanel', () => {
  beforeEach(() => {
    api.list.mockReset().mockResolvedValue([
      { evaluatorUserId: 'u1', novelty: 8, feasibility: 6, impact: 9, notes: '', createdAt: '' },
      { evaluatorUserId: 'u2', novelty: 6, feasibility: 7, impact: 6, notes: 'ok', createdAt: '' },
    ]);
    api.score.mockReset().mockResolvedValue(undefined);
  });

  it('shows each evaluator and the mean of each column', async () => {
    render(<RubricPanel proposal={P} />);
    expect(await screen.findByText('Dr A')).toBeInTheDocument();
    const mean = screen.getByText('Mean').closest('tr')!;
    expect(mean.textContent).toContain('7.0');
    expect(mean.textContent).toContain('6.5');
    expect(mean.textContent).toContain('7.5');
  });

  it('refuses a score outside 1–10 without calling the RPC', async () => {
    render(<RubricPanel proposal={P} />);
    await screen.findByText('Dr A');
    fill('11', '5', '5');
    expect(await screen.findByRole('alert')).toHaveTextContent('Scores are whole numbers from 1 to 10.');
    expect(api.score).not.toHaveBeenCalled();
  });

  it('saves a valid score', async () => {
    render(<RubricPanel proposal={P} />);
    await screen.findByText('Dr A');
    fill('7', '8', '9');
    await waitFor(() => expect(api.score).toHaveBeenCalledWith('p1', { novelty: 7, feasibility: 8, impact: 9, notes: '' }));
  });

  it('hides the form from the PI and on a draft', async () => {
    const { unmount } = render(<RubricPanel proposal={{ ...P, piUserId: 'me' }} />);
    await screen.findByText('Dr A');
    expect(screen.queryByRole('button', { name: 'Save my score' })).toBeNull();
    unmount();
    render(<RubricPanel proposal={{ ...P, status: 'DRAFT' }} />);
    await screen.findByText('Dr A');
    expect(screen.queryByRole('button', { name: 'Save my score' })).toBeNull();
  });
});
