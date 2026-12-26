import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Divisions from './Divisions';

const div = (divCode: string, divName: string, divHoDID: string) =>
  ({ divCode, divName, divDescription: '', divResearchAreas: 'Alloys; Foams (Al; Zn)', divHoD: '', divHoDID, divSanctionedstrength: 0, divCurrentStrength: 0, divStatus: 'Active' });
const person = (ID: string, Name: string, Division: string) => ({ ID, Name, Division, Designation: 'Scientist-E', Group: 'Group-IV', DOJ: '' });
const data = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
data.value = {
  divisions: [div('AAA', 'Alpha Division', '1'), div('BBB', 'Beta Division', '3')],
  staff: [person('2', 'Second Person', 'AAA'), person('1', 'Head Person', 'AAA'), person('3', 'Beta Head', 'BBB')],
  projects: [{ ProjectID: 'P1', ProjectNo: 'GAP-1', ProjectName: 'Foam project', DivisionCode: 'BBB', PrincipalInvestigator: 'X', SponsorerName: 'Y', stage: 'ACTIVE' }],
  equipment: [], scientificOutputs: [], ipIntelligence: [], mous: [], techTransfers: [], phDStudents: [{ EnrollmentNo: 'E1', StudentName: 'Asha Rao', SupervisorName: 'Beta Head', CurrentStatus: 'DAC I', FellowshipDetails: '', DivisionCode: 'BBB' }],
  projectStaff: [{ id: 'ps1', StaffName: 'Asha Rao', Designation: 'JRF', ProjectNo: 'GAP-1', PIName: 'X', DateOfJoining: '2025-01-01', DateOfProjectDuration: '2027-01-01', DivisionCode: 'BBB' }],
  contractStaff: [{ id: 'c1', Name: 'Contract Helper', Division: 'BBB', unit: 'Canteen', service: 'Outsourced', contractor: 'M/s A', ContractEndDate: '' }, { id: 'c2', Name: 'Old Helper', Division: 'BBB', unit: '', service: '', contractor: '', ContractEndDate: '2020-01-01' }],
  isLoading: false, error: null,
};
vi.mock('../contexts/DataContext', () => ({ useData: () => data.value, useDataLoading: () => false }));
vi.mock('../contexts/UIContext', () => ({ useUI: () => ({ isMobile: false, isTablet: false }) }));
vi.mock('../contexts/FeatureControlContext', () => ({ useFeatureControls: () => ({ canAccess: () => data.value.access !== false }) }));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ hasPermission: () => data.value.head === true }) }));
vi.mock('../lib/permissions/canEdit', () => ({ useCanEdit: () => false }));
vi.mock('../lib/people/useDivisionStrength', () => ({ useDivisionStrength: () => ({ byDivision: new Map(), totals: { sanctioned: 0, filled: 0, vacant: 0 } }) }));

describe('Divisions', () => {
  it('shows the chosen division, and each number opens its list', () => {
    render(<MemoryRouter><Divisions /></MemoryRouter>);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Alpha Division');
    expect(screen.getByText('Foams (Al; Zn)')).toBeInTheDocument();
    expect(screen.getAllByRole('row')[1].textContent).toContain('Head Person');

    fireEvent.click(screen.getByRole('button', { name: /Beta Division, 3 people/ }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Beta Division');
    fireEvent.click(screen.getByRole('button', { name: /^Contract staff ?1/ }));
    expect(screen.getByText('Contract Helper')).toBeInTheDocument();
    expect(screen.queryByText('Old Helper')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Project staff ?1/ }));
    expect(screen.getByText('JRF')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^PhD scholars ?1/ }));
    expect(screen.getByText('DAC I')).toBeInTheDocument();
    expect(screen.getByText(/1 of the PhD scholars also works here as staff/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Projects/ }));
    expect(screen.getByText('Foam project')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Equipment/ }));
    expect(screen.getByText(/nothing is recorded for BBB/)).toBeInTheDocument();
  });

  it('hides contract staff from a person who may not open that list', () => {
    data.value.access = false;
    render(<MemoryRouter initialEntries={['/divisions?div=BBB&show=contract']}><Divisions /></MemoryRouter>);
    expect(screen.queryByRole('button', { name: /^Contract staff/ })).toBeNull();
    expect(screen.getAllByRole('row')[1].textContent).toContain('Beta Head');
    data.value.access = true;
  });

  it('does not show a false zero when a head opens another division', () => {
    data.value = { ...data.value, head: true, staff: [], phDStudents: [], projectStaff: [], contractStaff: [] };
    render(<MemoryRouter initialEntries={['/divisions?div=BBB']}><Divisions /></MemoryRouter>);
    expect(screen.getByText(/people of your own division only/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Regular staff ?— ?not shown to you/ })).toBeInTheDocument();
  });
});
