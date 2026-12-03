import type { Project, StaffMember } from '../../types';
import { parseCost } from '../../utils/parseCost';
import type { ExpertiseTerm, StaffTag } from '../expertise/api';

export function isThreadIdle(lastContactOn: string, todayIso: string, thresholdDays = 21): boolean {
  const last = Date.parse(lastContactOn);
  const today = Date.parse(todayIso);
  if (Number.isNaN(last) || Number.isNaN(today)) return false;
  const diffDays = Math.floor((today - last) / 86_400_000);
  return diffDays >= thresholdDays;
}

export function fellowshipMonthsRemaining(joinedOn: string, todayIso: string, maxMonths = 60): number | null {
  const start = new Date(joinedOn);
  const today = new Date(todayIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(today.getTime())) return null;
  const elapsed = (today.getUTCFullYear() - start.getUTCFullYear()) * 12 + (today.getUTCMonth() - start.getUTCMonth());
  return Math.max(0, maxMonths - Math.max(0, elapsed));
}

export function portfolioHealthScore(projects: Project[], todayIso: string): number {
  const active = projects.filter((p) => p.ProjectStatus === 'Active');
  if (active.length === 0) return 100;
  let score = 0;
  for (const p of active) {
    let item = 100;
    if (p.CompletioDate && p.CompletioDate < todayIso) item -= 40;
    const sanctioned = parseCost(p.SanctionedCost);
    const utilized = parseCost(p.UtilizedAmount);
    if (sanctioned > 0 && utilized > sanctioned) item -= 35;
    score += Math.max(0, item);
  }
  return Math.round(score / active.length);
}

export interface ExpertiseCoverage {
  terms: string[];
  rows: { division: string; counts: number[] }[];
}

/** People per division holding each of the topN most-tagged terms. Confirmed tags only. */
export function expertiseCoverage(
  staff: Pick<StaffMember, 'ID' | 'Division'>[],
  tags: Pick<StaffTag, 'staff_id' | 'term_id' | 'confirmed_at'>[],
  terms: Pick<ExpertiseTerm, 'id' | 'label'>[],
  topN = 12,
): ExpertiseCoverage {
  const divOf = new Map(staff.map((s) => [s.ID, s.Division || 'Unassigned']));
  const label = new Map(terms.map((t) => [t.id, t.label]));
  const confirmed = tags.filter((t) => t.confirmed_at && label.has(t.term_id) && divOf.has(t.staff_id));
  const total = new Map<string, number>();
  for (const t of confirmed) total.set(t.term_id, (total.get(t.term_id) ?? 0) + 1);
  const top = [...total.entries()]
    .sort((a, b) => b[1] - a[1] || label.get(a[0])!.localeCompare(label.get(b[0])!))
    .slice(0, topN)
    .map(([id]) => id);
  const col = new Map(top.map((id, i) => [id, i]));
  const byDiv = new Map<string, number[]>();
  for (const t of confirmed) {
    const i = col.get(t.term_id);
    if (i === undefined) continue;
    const div = divOf.get(t.staff_id)!;
    const row = byDiv.get(div) ?? Array<number>(top.length).fill(0);
    row[i]++;
    byDiv.set(div, row);
  }
  return {
    terms: top.map((id) => label.get(id)!),
    rows: [...byDiv.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([division, counts]) => ({ division, counts })),
  };
}
