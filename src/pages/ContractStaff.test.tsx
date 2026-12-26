import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ContractStaff from './ContractStaff';

const s = vi.hoisted(() => ({ role: 'HRAdmin', people: [] as unknown[], save: vi.fn(), del: vi.fn(), details: vi.fn(), refresh: vi.fn() }));
vi.mock('../lib/people/contractStaff', async orig => ({
  ...await orig<object>(), loadContractPrivate: s.details, saveContractStaff: s.save, deleteContractStaff: s.del,
}));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ hasPermission: (r: string[]) => r.includes(s.role) }) }));
vi.mock('../contexts/DataContext', () => ({
  useData: () => ({ contractStaff: s.people, divisions: [{ divCode: 'Facility', divName: 'Facility Group' }, { divCode: 'FMCD', divName: 'Materials' }], refreshData: s.refresh }),
  useDataLoading: () => false,
}));
vi.mock('../contexts/UIContext', () => ({ useUI: () => ({ isMobile: false, isTablet: false }) }));
vi.mock('../contexts/ToastContext', () => ({ useToast: () => ({ push: vi.fn() }) }));

const person = (id: string, Name: string, Division: string, service: string, over = {}) =>
  ({ id, Name, Division, service, contractor: 'M/s A', unit: '', Designation: '', DateOfJoining: '', ContractEndDate: '', LabCode: '', DateOfBirth: '', AttachedToStaffID: '', ...over });
const open = (at = '/staff/contract') => render(<MemoryRouter initialEntries={[at]}><ContractStaff /></MemoryRouter>);
const names = () => screen.getAllByRole('row').slice(1).map(r => r.querySelector('td')!.textContent);

beforeEach(() => {
  s.role = 'HRAdmin';
  s.people = [person('1', 'Guard', 'Facility', 'Security'), person('2', 'Helper', 'FMCD', 'Outsourced', { unit: 'Lab' }),
    person('3', 'Lost', 'IMD', 'Outsourced'), person('4', 'Gone', 'FMCD', 'Security', { ContractEndDate: '2020-01-01' })];
  s.details.mockReset().mockResolvedValue(new Map([['2', { mobile: '9000000001', father_name: 'F', aadhaar_last4: '1234' }]]));
  s.save.mockReset().mockResolvedValue(undefined);
  s.del.mockReset().mockResolvedValue(undefined);
});

describe('Contract Staff', () => {
  it('filters by division, by service and by ended contracts', () => {
    open('/staff/contract?div=FMCD');
    expect(names()).toEqual(['Helper']);
    fireEvent.change(screen.getByLabelText('Division'), { target: { value: 'none' } });
    expect(names()).toEqual(['Lost']);
    fireEvent.change(screen.getByLabelText('Division'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Security' }));
    expect(names()).toEqual(['Guard']);
    fireEvent.click(screen.getByRole('button', { name: /Contract ended/ }));
    expect(names()).toEqual(['Gone']);
  });

  it('an edit moves the person to another division and keeps the personal details', async () => {
    open();
    const edit = screen.getByRole('button', { name: 'Edit Helper' });
    expect(edit).toBeDisabled();
    await waitFor(() => expect(edit).toBeEnabled());
    expect(screen.getByText('9000000001')).toBeInTheDocument();
    fireEvent.click(edit);
    const form = within(screen.getByRole('dialog'));
    fireEvent.change(form.getByLabelText('Division'), { target: { value: 'Facility' } });
    fireEvent.click(form.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(s.refresh).toHaveBeenCalled());
    expect(s.save).toHaveBeenCalledWith('2', expect.objectContaining({ Name: 'Helper', Division: 'Facility', unit: 'Lab' }),
      expect.objectContaining({ mobile: '9000000001', father_name: 'F', aadhaar_last4: '1234' }));
  });

  it('adds a person, and deletes only after a yes', async () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: /add person/i }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'New One' } });
    fireEvent.change(screen.getByLabelText('Service'), { target: { value: 'Security' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(s.save).toHaveBeenCalledWith(null, expect.objectContaining({ Name: 'New One' }), expect.anything()));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Guard' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(s.del).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(s.del).toHaveBeenCalledWith('1'));
    confirm.mockRestore();
  });

  it('a head reads the list without the buttons and without asking for personal details', () => {
    s.role = 'HOD';
    open();
    expect(names()).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /add person|edit/i })).toBeNull();
    expect(screen.queryByText('Mobile')).toBeNull();
    expect(s.details).not.toHaveBeenCalled();
  });
});
