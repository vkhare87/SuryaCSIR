import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import PostRegister from './PostRegister';

const api = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  saveCadrePost: vi.fn(),
  role: 'HRAdmin',
}));
vi.mock('../lib/people/api', () => ({
  loadPosts: async () => [], loadDivisionStrength: async () => [], loadCadreStrength: async () => [...api.rows],
  saveCadrePost: api.saveCadrePost, deleteCadrePost: vi.fn(),
  fillPost: vi.fn(), vacatePost: vi.fn(), setPostState: vi.fn(), importCareerEvents: vi.fn(),
}));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ hasPermission: (r: string[]) => r.includes(api.role) }) }));
vi.mock('../contexts/DataContext', () => ({ useData: () => ({ staff: [] }) }));
const push = vi.fn();
vi.mock('../contexts/ToastContext', () => ({ useToast: () => ({ push }) }));

const row = (sl_no: number, section: string, post: string, sanctioned: number, filled: number) =>
  ({ sl_no, section, post, sanctioned, filled, vacant: sanctioned - filled, remarks: null, as_on: '2026-07-09' });

beforeEach(() => {
  api.role = 'HRAdmin';
  api.rows = [row(1, 'Scientific', 'Scientist B', 42, 15), row(40, 'Isolated posts', 'Driver', 0, 0)];
  api.saveCadrePost.mockReset().mockImplementation(async (sl: number | null, x: { section: string; post: string; sanctioned: number; filled: number }) => {
    const next = row(sl ?? 41, x.section, x.post, x.sanctioned, x.filled);
    api.rows = sl === null ? [...api.rows, next] : api.rows.map(r => (r.sl_no === sl ? next : r));
  });
});

describe('Sanctioned Posts', () => {
  it('a new post appears under its group and the totals follow', async () => {
    render(<PostRegister />);
    fireEvent.click(await screen.findByRole('button', { name: /add post/i }));
    const form = within(screen.getByRole('dialog'));
    fireEvent.change(form.getByLabelText('Post'), { target: { value: 'Scientist H' } });
    fireEvent.change(form.getByLabelText('Group'), { target: { value: 'Scientific' } });
    fireEvent.change(form.getByLabelText('Sanctioned'), { target: { value: '3' } });
    fireEvent.click(form.getByRole('button', { name: 'Save' }));
    await screen.findByText('Scientist H');
    expect(api.saveCadrePost).toHaveBeenCalledWith(null, { post: 'Scientist H', section: 'Scientific', sanctioned: 3, filled: 0, remarks: null });
    const rows = screen.getAllByRole('row').slice(1).map(r => r.textContent);
    expect(rows[1]).toContain('Scientist H');
    expect(screen.getByText('45')).toBeInTheDocument();
  });

  it('an edit changes that row', async () => {
    render(<PostRegister />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Scientist B' }));
    fireEvent.change(screen.getByLabelText('Filled'), { target: { value: '16' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getAllByRole('row')[1].textContent).toContain('421626'));
    expect(api.saveCadrePost.mock.calls[0][0]).toBe(1);
  });

  it('a Director reads the list without the buttons', async () => {
    api.role = 'Director';
    render(<PostRegister />);
    await screen.findByText('Scientist B');
    expect(screen.queryByRole('button', { name: /add post|edit/i })).toBeNull();
  });
});
