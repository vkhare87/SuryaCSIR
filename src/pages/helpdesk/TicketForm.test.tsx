import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import TicketForm from './TicketForm';
import { createTicket } from '../../lib/helpdesk/ticketRPCs';

vi.mock('../../lib/helpdesk/ticketRPCs', () => ({
  createTicket: vi.fn(async () => ({ success: true, data: { ticketId: 't1', token: 'AMPRI-1' } })),
  listRequestCatalog: vi.fn(async () => [
    { key: 'complaint', label: 'Confidential grievance / complaint', desk: 'Grievance Cell', category: 'HRGrievance' },
    { key: 'it', label: 'IT help', desk: 'IT Cell', category: 'EquipmentIT' },
  ]),
}));
vi.mock('../../components/helpdesk/ResolvedFaqPanel', () => ({ ResolvedFaqPanel: () => null }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
vi.mock('../../contexts/DataContext', () => ({
  useData: () => ({
    staff: [
      { ID: 'S1', user_id: 'u-boss', Name: 'Boss Person', Designation: 'Sci F' },
      { ID: 'S2', user_id: null, Name: 'No Login', Designation: 'Tech' },
      { ID: 'S3', user_id: 'me', Name: 'Myself', Designation: 'Sci B' },
    ],
    divisions: [],
    helpdeskRouting: [],
    refreshSlice: vi.fn(async () => {}),
  }),
}));

describe('TicketForm One-Door fields (CD3)', () => {
  it('sends the chosen request type, confidential flag and person', async () => {
    render(<MemoryRouter><TicketForm /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: /IT help/ }));
    fireEvent.click(screen.getByRole('button', { name: /Confidential grievance/ }));
    expect(screen.getByLabelText('Confidential')).toBeChecked();

    const picker = screen.getByLabelText('About a person (optional)');
    expect(screen.queryByRole('option', { name: /No Login/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Myself/ })).not.toBeInTheDocument();
    fireEvent.change(picker, { target: { value: 'S1' } });

    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Issue' } });
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Details' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Ticket' }));

    await waitFor(() => expect(createTicket).toHaveBeenCalledWith(expect.objectContaining({
      category: 'HRGrievance',
      request_key: 'complaint',
      is_confidential: true,
      against_user_id: 'u-boss',
    })));
  });
});
