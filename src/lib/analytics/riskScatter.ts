import type { PortfolioRow } from '../../types/projectFile';

export interface RiskPoint {
  id: string;
  name: string;
  elapsedPct: number;
  utilisedPct: number;
  sanctioned: number;
}

/** One point per project with a known time-elapsed and a positive sanctioned cost; others are skipped, never plotted at 0. */
export function riskScatterPoints(rows: PortfolioRow[]): RiskPoint[] {
  return rows.flatMap((r) =>
    r.elapsedPct == null || !Number.isFinite(r.elapsedPct) || !r.sanctionedCost || r.sanctionedCost <= 0
      ? []
      : [{
          id: r.projectId,
          name: r.projectNo,
          elapsedPct: Math.round(r.elapsedPct),
          utilisedPct: Math.round((100 * r.spent) / r.sanctionedCost),
          sanctioned: r.sanctionedCost,
        }],
  );
}
