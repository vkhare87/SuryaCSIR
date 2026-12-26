import type { ContractStaff, PhDStudent, ProjectStaff, StaffMember } from '../../types';
import { normalizePersonName } from '../../utils/analytics';
import { hasLeft } from '../people/contractStaff';

export interface ManpowerData {
  staff: StaffMember[];
  projectStaff: ProjectStaff[];
  phDStudents: PhDStudent[];
  contractStaff: ContractStaff[];
}

export interface Manpower {
  people: number; project: number; phd: number; contract: number;
  /** Scholars who are also regular or project staff here; `total` counts each of them once. */
  both: number;
  total: number;
}

/** True once a scholar has finished or stopped. */
export const scholarLeft = (s: Pick<PhDStudent, 'CurrentStatus'>) => /^(defended|awarded|discontinued)$/i.test(s.CurrentStatus.trim());

/** Everyone who works in each division now, by division code. Rows with no division go under ''. */
export function manpowerByDivision({ staff, projectStaff, phDStudents, contractStaff }: ManpowerData): Map<string, Manpower> {
  const out = new Map<string, Manpower>();
  const add = (code: string | null | undefined, kind: 'people' | 'project' | 'phd' | 'contract') => {
    const m = out.get(code || '') ?? { people: 0, project: 0, phd: 0, contract: 0, both: 0, total: 0 };
    m[kind]++;
    m.total++;
    out.set(code || '', m);
    return m;
  };
  const key = (code: string, name: string) => `${code}|${normalizePersonName(name)}`;
  // ponytail: same full name in the same division = same person; a shared person id would be exact.
  const employed = new Set([...projectStaff.map(p => key(p.DivisionCode, p.StaffName)), ...staff.map(s => key(s.Division, s.Name))]);
  for (const s of staff) add(s.Division, 'people');
  for (const p of projectStaff) add(p.DivisionCode, 'project');
  for (const c of contractStaff) if (!hasLeft(c)) add(c.Division, 'contract');
  for (const s of phDStudents) {
    if (scholarLeft(s)) continue;
    const m = add(s.DivisionCode, 'phd');
    if (employed.has(key(s.DivisionCode, s.StudentName))) { m.both++; m.total--; }
  }
  return out;
}
