import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { WaitingOnMeBlock } from './WaitingOnMeBlock';

const row = (id: string, title: string) => ({
  kind: 'ROOM_BOOKING', subject_type: 'room_booking', subject_id: id, title,
  requester_user_id: null, waiting_since: '2026-12-01', quick: true, link: '/rooms',
  days_waiting: 2, open_question: false,
});

vi.mock('../../../contexts/HomeContext', () => ({
  useHome: () => ({
    decisions: [row('b1', 'Shown on the left'), row('b2', 'Only here')],
    rankedActions: [],
    claimedKeys: new Set(['decision:room_booking:b1']),
  }),
}));

describe('WaitingOnMeBlock', () => {
  it('hides decisions the role home already shows', () => {
    render(<MemoryRouter><WaitingOnMeBlock /></MemoryRouter>);
    expect(screen.queryByText('Shown on the left')).not.toBeInTheDocument();
    expect(screen.getByText('Only here')).toBeInTheDocument();
    expect(screen.getByText('(1)')).toBeInTheDocument();
  });
});
