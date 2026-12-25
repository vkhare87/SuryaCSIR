import { describe, it, expect } from 'vitest';
import { groupByDay } from './listView';
import type { CalEvent } from './types';

const ev = (id: string, date: Date) => ({ kind: 'custom', id, title: id, location: '', date, meta: '', source: {} }) as unknown as CalEvent;

describe('groupByDay', () => {
  it('groups by day in order and drops events outside the range', () => {
    const groups = groupByDay([
      ev('c', new Date(2026, 11, 7, 10)),
      ev('a', new Date(2026, 11, 5, 9)),
      ev('b', new Date(2026, 11, 6)),
      ev('a2', new Date(2026, 11, 5, 8)),
      ev('past', new Date(2026, 11, 1)),
      ev('bad', new Date('nope')),
    ], new Date(2026, 11, 5, 15), new Date(2026, 11, 31));
    expect(groups.map((g) => g.events.map((e) => e.id))).toEqual([['a2', 'a'], ['b'], ['c']]);
  });
});
