import { describe, it, expect } from 'vitest';
import {
  expertiseCoverage,
  fellowshipMonthsRemaining,
  isThreadIdle,
  portfolioHealthScore,
} from './stage6';
import type { Project } from '../../types';

describe('Stage 6 helpers (HH6, ST2, C1, B1, F5)', () => {
  it('flags outside threads idle at 21+ days', () => {
    expect(isThreadIdle('2026-10-01', '2026-10-25')).toBe(true);
    expect(isThreadIdle('2026-10-20', '2026-10-25')).toBe(false);
  });

  it('computes fellowship months remaining from 60-month cap', () => {
    expect(fellowshipMonthsRemaining('2024-11-01', '2026-11-22')).toBe(36);
  });

  it('scores active portfolio health', () => {
    const projects = [
      { ProjectStatus: 'Active', CompletioDate: '2026-12-31', SanctionedCost: '100', UtilizedAmount: '50' },
      { ProjectStatus: 'Active', CompletioDate: '2026-01-01', SanctionedCost: '100', UtilizedAmount: '150' },
    ] as Project[];
    expect(portfolioHealthScore(projects, '2026-11-22')).toBe(63);
  });

  it('counts confirmed expertise per division for the top terms', () => {
    const staff = [{ ID: 's1', Division: 'D1' }, { ID: 's2', Division: 'D1' }, { ID: 's3', Division: 'D2' }, { ID: 's4', Division: '' }];
    const terms = [{ id: 'a', label: 'Alloys' }, { id: 'b', label: 'Ceramics' }, { id: 'c', label: 'Coatings' }];
    const tag = (staff_id: string, term_id: string, confirmed = true) => ({ staff_id, term_id, confirmed_at: confirmed ? '2026-01-01' : null });
    const out = expertiseCoverage(staff, [
      tag('s1', 'a'), tag('s2', 'a'), tag('s3', 'a'),
      tag('s1', 'b'), tag('s4', 'b'),
      tag('s3', 'c'), tag('s2', 'c', false),
    ], terms, 3);
    expect(out.terms).toEqual(['Alloys', 'Ceramics', 'Coatings']);
    expect(out.rows).toEqual([
      { division: 'D1', counts: [2, 1, 0] },
      { division: 'D2', counts: [1, 0, 1] },
      { division: 'Unassigned', counts: [0, 1, 0] },
    ]);
  });
});
