import { expect, it } from 'vitest';
import { manpowerByDivision, type ManpowerData } from './manpower';

it('counts everyone who works in a division now, and a person in two lists once', () => {
  const m = manpowerByDivision({
    staff: [{ Division: 'AAA', Name: 'Dr. Mira Sen' }, { Division: 'BBB', Name: 'Tara Das' }],
    projectStaff: [{ DivisionCode: 'AAA', StaffName: 'Ms. Asha Rao' }, { DivisionCode: 'BBB', StaffName: 'Ravi Jain' }],
    phDStudents: [
      { DivisionCode: 'AAA', StudentName: 'Asha Rao', CurrentStatus: 'Coursework' },
      { DivisionCode: 'AAA', StudentName: 'Ravi Jain', CurrentStatus: 'DAC I' },
      { DivisionCode: 'AAA', StudentName: 'Mira Sen', CurrentStatus: 'DAC I' },
      { DivisionCode: 'AAA', StudentName: 'Old Scholar', CurrentStatus: 'Awarded' },
    ],
    contractStaff: [{ Division: '', ContractEndDate: '' }, { Division: 'AAA', ContractEndDate: '2020-01-01' }],
  } as unknown as ManpowerData);
  expect(m.get('AAA')).toEqual({ people: 1, project: 1, phd: 3, contract: 0, both: 2, total: 3 });
  expect(m.get('BBB')?.total).toBe(2);
  expect(m.get('')?.contract).toBe(1);
});
