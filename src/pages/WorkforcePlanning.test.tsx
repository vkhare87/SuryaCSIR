import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import WorkforcePlanning from './WorkforcePlanning';

const { loadOutlook, push } = vi.hoisted(() => ({ loadOutlook: vi.fn(), push: vi.fn() }));
vi.mock('../contexts/ToastContext', () => ({ useToast: () => ({ push }) }));
vi.mock('../components/LeaverList', () => ({ LeaverList: () => null }));
vi.mock('../lib/people/api', () => ({ loadOutlook, loadWorkload: async () => [] }));

describe('WorkforcePlanning outlook', () => {
  it('says "Nothing" only after the list has loaded', async () => {
    let finish: (rows: never[]) => void = () => {};
    loadOutlook.mockReturnValueOnce(new Promise(r => { finish = r; }));
    render(<WorkforcePlanning />);
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    finish([]);
    expect(await screen.findByText('Nothing in this window.')).toBeInTheDocument();
  });

  it('says the list did not load when the request fails', async () => {
    loadOutlook.mockRejectedValueOnce(new Error('down'));
    render(<WorkforcePlanning />);
    expect(await screen.findByText(/did not load/)).toBeInTheDocument();
  });
});
