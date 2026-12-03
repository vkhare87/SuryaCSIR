import type { CalEvent } from './types';

export interface DayGroup {
  day: Date;
  events: CalEvent[];
}

/** Events from the start of `from`'s day up to the end of `to`'s day, one group per day, in date order. */
export function groupByDay(events: CalEvent[], from: Date, to: Date): DayGroup[] {
  const start = new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime();
  const end = new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1).getTime();
  const byDay = new Map<number, CalEvent[]>();
  for (const e of events) {
    const t = e.date.getTime();
    if (Number.isNaN(t) || t < start || t >= end) continue;
    const key = new Date(e.date.getFullYear(), e.date.getMonth(), e.date.getDate()).getTime();
    byDay.set(key, [...(byDay.get(key) ?? []), e]);
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => a - b)
    .map(([k, evts]) => ({ day: new Date(k), events: evts.sort((a, b) => a.date.getTime() - b.date.getTime()) }));
}
