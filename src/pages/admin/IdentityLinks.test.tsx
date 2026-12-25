import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import IdentityLinks from './IdentityLinks';

const { data } = vi.hoisted(() => {
  const gap = (recordId: string, name: string) => ({ kind: 'phd_students.SupervisorName', recordId, pos: null, name });
  return { data: {
    staff: [{ ID: 'S1', Name: 'Asha Rao', Division: 'A' }, { ID: 'S2', Name: 'Vikram Sen', Division: 'B' }],
    scientificOutputs: [], ipIntelligence: [],
    identityLinkGaps: async () => [gap('P1', 'Unknown One'), gap('P2', 'Unknown Two')],
    setIdentityLink: vi.fn(async () => {}), runIdentityAutolink: async () => 0,
  } };
});
vi.mock('../../contexts/DataContext', () => ({ useData: () => data }));
vi.mock('../../contexts/ToastContext', () => ({ useToast: () => ({ push: vi.fn() }) }));

describe('IdentityLinks', () => {
  it('lists all staff only in the box in use, and links the person chosen', async () => {
    render(<IdentityLinks />);
    const box = await screen.findByLabelText('Staff member for Unknown One');
    expect(screen.queryAllByRole('option', { name: /Vikram Sen/ })).toHaveLength(0);
    fireEvent.focus(box);
    expect(screen.getAllByRole('option', { name: /Vikram Sen/ })).toHaveLength(1);
    fireEvent.change(box, { target: { value: 'S2' } });
    expect(data.setIdentityLink).toHaveBeenCalledWith('phd_students.SupervisorName', 'P1', null, 'S2');
  });
});
