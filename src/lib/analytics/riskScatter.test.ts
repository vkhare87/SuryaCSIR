import { describe, it, expect } from 'vitest';
import { riskScatterPoints } from './riskScatter';
import type { PortfolioRow } from '../../types/projectFile';

const row = (projectId: string, elapsedPct: number | null, sanctionedCost: number | null, spent: number) =>
  ({ projectId, projectNo: projectId, elapsedPct, sanctionedCost, spent }) as PortfolioRow;

describe('riskScatterPoints', () => {
  it('computes percentages and skips rows it cannot place', () => {
    expect(riskScatterPoints([
      row('ok', 50.4, 200, 150),
      row('no-cost', 40, null, 10),
      row('zero-cost', 40, 0, 10),
      row('no-dates', null, 100, 10),
    ])).toEqual([{ id: 'ok', name: 'ok', elapsedPct: 50, utilisedPct: 75, sanctioned: 200 }]);
  });
});
