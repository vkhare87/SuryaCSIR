import { describe, it, expect } from 'vitest';
import { timeMoneyPct } from './division';
import type { Project } from '../../types';

const p = (over: Partial<Project>) => ({
  StartDate: '2026-01-01', CompletioDate: '2026-12-31', SanctionedCost: '100', UtilizedAmount: '75', ...over,
}) as Project;

describe('timeMoneyPct', () => {
  it('gives the share of time gone and money spent', () => {
    expect(timeMoneyPct(p({}), '2026-07-02')).toEqual({ time: 50, money: 75 });
  });
  it('clamps to 0-100 and returns null when dates or cost are missing', () => {
    expect(timeMoneyPct(p({ UtilizedAmount: '250' }), '2027-06-01')).toEqual({ time: 100, money: 100 });
    expect(timeMoneyPct(p({ StartDate: '', SanctionedCost: '' }), '2026-07-02')).toEqual({ time: null, money: null });
  });
});
