import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ProceedingsEditor } from './ProceedingsEditor';
import type { AgendaItem } from '../../types';

const api = vi.hoisted(() => ({ fetch: vi.fn(), save: vi.fn() }));
vi.mock('../../lib/committees/meetingLiveApi', () => ({ fetchProceedings: api.fetch, saveProceeding: api.save }));

const items = [
  { id: 'a1', meeting_id: 'm1', sequence: 1, description: 'Budget', proposed_by: '', status: 'Pending' },
] as AgendaItem[];

describe('ProceedingsEditor', () => {
  beforeEach(() => {
    api.fetch.mockReset().mockResolvedValue([]);
    api.save.mockReset().mockResolvedValue(undefined);
  });

  it('saves one item once with its id', async () => {
    render(<ProceedingsEditor meetingId="m1" items={items} canEdit locked={false} />);
    await waitFor(() => expect(api.fetch).toHaveBeenCalled());
    fireEvent.change(screen.getByLabelText('Decision for item 1'), { target: { value: 'Approved as tabled' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save item 1' }));
    await waitFor(() => expect(api.save).toHaveBeenCalledTimes(1));
    expect(api.save).toHaveBeenCalledWith('m1', 'a1', expect.objectContaining({ decisionText: 'Approved as tabled' }));
  });

  it('is read-only once minutes are signed', async () => {
    render(<ProceedingsEditor meetingId="m1" items={items} canEdit locked />);
    await waitFor(() => expect(api.fetch).toHaveBeenCalled());
    expect(screen.getByLabelText('Decision for item 1')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save item 1' })).toBeNull();
  });
});
