import { describe, it, expect } from 'vitest';
import { addDaysIso, daysBetween, gapTone, yearsMonths } from './roleHomesApi';

describe('role home helpers', () => {
  it('counts days and moves dates', () => {
    expect(daysBetween('2026-12-01', '2027-01-30')).toBe(60);
    expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('colours the meeting gap at 30 and 60 days', () => {
    expect(gapTone(30)).toBe('text-archive-green');
    expect(gapTone(31)).toBe('text-turmeric');
    expect(gapTone(61)).toBe('text-danger');
    expect(gapTone(null)).toBe('text-danger');
  });
  it('reads a tenure in years and months, never negative', () => {
    expect(yearsMonths(365 + 95)).toBe('1 year 3 months');
    expect(yearsMonths(-5)).toBe('0 years 0 months');
  });
});
