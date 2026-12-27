import { describe, expect, it } from 'vitest';
import {
  BEHAVIORAL_ATTRIBUTES,
  GROUP3_OUTPUT_CODES,
  SEVEN_POINT_SCALE,
  computeAparScores,
  daysRemaining,
  detectCadreFromGroup,
  shouldDiscloseBehavioralToEmployee,
} from './scoring';

describe('APAR scoring & cadre utilities', () => {
  it('defines the 7-point CSIR scale correctly', () => {
    expect(SEVEN_POINT_SCALE).toHaveLength(7);
    expect(SEVEN_POINT_SCALE[0]).toMatchObject({ code: 'OUTSTANDING', marks100: 100, marks75: 75 });
    expect(SEVEN_POINT_SCALE[6]).toMatchObject({ code: 'POOR', marks100: 20, marks75: 15 });
  });

  it('uses Leadership for Group III and Punctuality for Groups I & II', () => {
    expect(BEHAVIORAL_ATTRIBUTES.GROUP_III.map((a) => a.key)).toContain('leadership');
    expect(BEHAVIORAL_ATTRIBUTES.GROUP_II.map((a) => a.key)).toContain('punctuality');
    expect(BEHAVIORAL_ATTRIBUTES.GROUP_I.map((a) => a.key)).toContain('punctuality');
    expect(GROUP3_OUTPUT_CODES).toHaveLength(28);
  });

  it('computes 75 + 25 = 100 totals and flags Poor (1) behavioral rating', () => {
    const good = computeAparScores('EXCELLENT', {
      intelligence: { marks: 4, remarks: '' },
      creativity_motivation: { marks: 4, remarks: '' },
      teamwork: { marks: 5, remarks: '' },
      responsibility: { marks: 4, remarks: '' },
      leadership: { marks: 4, remarks: '' },
    });
    expect(good.gradeMarks100).toBe(90);
    expect(good.performanceMarks75).toBe(67.5);
    expect(good.behavioralTotal25).toBe(21);
    expect(good.totalMarks100).toBe(88.5);
    expect(good.hasPoorBehavioral).toBe(false);

    const poor = computeAparScores('FAIR', {
      intelligence: { marks: 2, remarks: '' },
      creativity_motivation: { marks: 2, remarks: '' },
      teamwork: { marks: 1, remarks: 'Needs improvement' },
      responsibility: { marks: 2, remarks: '' },
      leadership: { marks: 2, remarks: '' },
    });
    expect(poor.hasPoorBehavioral).toBe(true);
    expect(poor.totalMarks100).toBe(26.25 + 9);
  });

  it('detects cadre from staff Group strings (Roman, Arabic, Gr./Grp) and ignores Group IV/4', () => {
    expect(detectCadreFromGroup('Group III(3)')).toBe('GROUP_III');
    expect(detectCadreFromGroup('Group 3')).toBe('GROUP_III');
    expect(detectCadreFromGroup('Gr. III')).toBe('GROUP_III');
    expect(detectCadreFromGroup('Grp-3(2)')).toBe('GROUP_III');
    expect(detectCadreFromGroup('Group-II(2)')).toBe('GROUP_II');
    expect(detectCadreFromGroup('Gr. II')).toBe('GROUP_II');
    expect(detectCadreFromGroup('Group 2')).toBe('GROUP_II');
    expect(detectCadreFromGroup('Group I')).toBe('GROUP_I');
    expect(detectCadreFromGroup('Grp-1')).toBe('GROUP_I');
    expect(detectCadreFromGroup('Gr. 1(a)')).toBe('GROUP_I');
    expect(detectCadreFromGroup('Group IV')).toBeNull();
    expect(detectCadreFromGroup('Group 4')).toBeNull();
    expect(detectCadreFromGroup('Group 10')).toBeNull();
    expect(detectCadreFromGroup('')).toBeNull();
  });

  it('calculates daysRemaining accurately', () => {
    const now = Date.parse('2026-04-01T00:00:00Z');
    expect(daysRemaining('2026-04-11T00:00:00Z', now)).toBe(10);
    expect(daysRemaining('2026-03-27T00:00:00Z', now)).toBe(-5);
    expect(daysRemaining(null, now)).toBeNull();
  });

  it('enforces CSIR Note III disclosure rule', () => {
    expect(shouldDiscloseBehavioralToEmployee(false, 'IMPECCABLE')).toBe(false);
    expect(shouldDiscloseBehavioralToEmployee(true, 'IMPECCABLE')).toBe(true);
    expect(shouldDiscloseBehavioralToEmployee(false, 'TO_BE_MONITORED')).toBe(true);
  });
});
