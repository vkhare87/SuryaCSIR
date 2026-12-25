import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LettersToAnswerBlock } from './LettersToAnswerBlock';

const letters = vi.hoisted(() => ({ rows: [] as unknown[] }));

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('../../../contexts/HomeContext', () => ({ useHome: () => ({ todayIso: '2026-12-05' }) }));
vi.mock('../../../lib/desk/deskApi', () => ({ fetchLettersToAnswer: () => Promise.resolve(letters.rows) }));

const show = () => render(<MemoryRouter><LettersToAnswerBlock /></MemoryRouter>);

describe('LettersToAnswerBlock', () => {
  it('is absent when no letter waits on the user', async () => {
    letters.rows = [];
    const { container } = show();
    await waitFor(() => expect(container.querySelector('section')).toBeNull());
  });

  it('lists open letters and marks an overdue one', async () => {
    letters.rows = [{ id: 'd1', diary_no: 'IN/2026/0001', subject: 'Budget query', from_or_to: 'HQ', due_on: '2026-12-01' }];
    show();
    expect(await screen.findByText('Budget query')).toBeTruthy();
    expect(screen.getByText('due 2026-12-01').className).toContain('text-error-crimson');
  });
});
