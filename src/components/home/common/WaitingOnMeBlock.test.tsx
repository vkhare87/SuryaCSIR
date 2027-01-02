import { beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { TodoItem } from '../../../lib/home/todoList';
import { WaitingOnMeBlock } from './WaitingOnMeBlock';

const item = (over: Partial<TodoItem>): TodoItem => ({
  id: 'x', group: 'task', label: 'Item', detail: '', due: null, late: false, link: '/work', ...over,
});
const home = vi.hoisted(() => ({
  todo: [] as unknown[], todoIncomplete: false, claimedKeys: new Set<string>(), refreshHome: vi.fn(),
}));
vi.mock('../../../contexts/HomeContext', () => ({ useHome: () => home }));

const show = () => render(<MemoryRouter><WaitingOnMeBlock /></MemoryRouter>);

describe('WaitingOnMeBlock', () => {
  beforeEach(() => { home.todo = []; home.todoIncomplete = false; home.claimedKeys = new Set(); });

  it('shows decisions and tasks together, without the items on the left and without priorities', () => {
    home.todo = [
      item({ id: 'priority:p1', group: 'senior', label: 'A priority' }),
      item({ id: 'decision:room_booking:b1', group: 'decision', label: 'Shown on the left', daysWaiting: 2 }),
      item({ id: 'decision:room_booking:b2', group: 'decision', label: 'Only here', daysWaiting: 3 }),
      item({ id: 'tk-1', label: 'A task', due: '2027-01-02' }),
    ];
    home.claimedKeys = new Set(['decision:room_booking:b1']);
    show();
    expect(screen.queryByText('Shown on the left')).not.toBeInTheDocument();
    expect(screen.queryByText('A priority')).not.toBeInTheDocument();
    expect(screen.getByText('Only here')).toBeInTheDocument();
    expect(screen.getByText('A task')).toBeInTheDocument();
    expect(screen.getByText('3d')).toBeInTheDocument();
    expect(screen.getByText('2027-01-02')).toBeInTheDocument();
    expect(screen.getByText('(2)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See all' })).toHaveAttribute('href', '/work');
  });

  it('shows five items at most and counts all of them', () => {
    home.todo = Array.from({ length: 7 }, (_, i) => item({ id: `t${i}`, label: `Task ${i}` }));
    show();
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
    expect(screen.getByText('(7)')).toBeInTheDocument();
  });

  it('is absent when nothing waits, but says when some items did not load', () => {
    const { container, unmount } = show();
    expect(container).toBeEmptyDOMElement();
    unmount();
    home.todoIncomplete = true;
    show();
    expect(screen.getByRole('status')).toHaveTextContent('Some items did not load');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(home.refreshHome).toHaveBeenCalled();
  });
});
