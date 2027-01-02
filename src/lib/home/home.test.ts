import { describe, it, expect } from 'vitest';
import type { MyAction } from '../dashboard/myActions';
import { classifyAction, summarizeByGroup } from './classify';
import { canSnoozeForTomorrow } from './doNext';
import { buildGreetingSentence } from './greeting';
import { filterUnclaimed } from './claimedKeys';

const base = (over: Partial<MyAction>): MyAction => ({
  id: 'a1',
  kind: 'ticket',
  label: 'Test',
  detail: 'Detail',
  due: null,
  link: '/work',
  ...over,
});

describe('home/classify', () => {
  it('groups action kinds', () => {
    const cls = classifyAction(base({ kind: 'action-item' }));
    expect(cls.group).toBe('committee');
    expect(cls.minutes).toBe(2);

    const prog = classifyAction(base({ kind: 'progress-report' }));
    expect(prog.group).toBe('research');

    expect(summarizeByGroup([cls, prog])).toEqual({ research: 1, admin: 0, committee: 1 });
  });
});

describe('home/doNext', () => {
  it('allows snoozing future non-priority items but refuses overdue, due-today, and priority items', () => {
    const today = '2026-11-22';
    const future = classifyAction(base({ id: 'f', due: '2026-11-25' }));
    const dueToday = classifyAction(base({ id: 't', due: '2026-11-22' }));
    const pri = { ...future, id: 'p', priority: true };

    expect(canSnoozeForTomorrow(future, today)).toBe(true);
    expect(canSnoozeForTomorrow(dueToday, today)).toBe(false);
    expect(canSnoozeForTomorrow(pri, today)).toBe(false);
  });
});

describe('home/greeting', () => {
  it('builds natural sentence with unlinked staff fallback', () => {
    const morning = new Date(2026, 10, 22, 9, 0, 0);
    expect(buildGreetingSentence(null, 0, morning)).toMatch(/not linked to a staff record/);
    expect(buildGreetingSentence('Dr. Rao', 3, morning)).toBe('Good morning, Dr. Rao. 3 things wait for you.');
    expect(buildGreetingSentence('Dr. Rao', null, morning)).toBe('Good morning, Dr. Rao.');
    expect(buildGreetingSentence('Dr. Rao', 0, morning)).toBe('Good morning, Dr. Rao. Nothing is waiting on you right now.');
  });
});

describe('home/claimedKeys', () => {
  it('omits items already shown in the role half and reports hiddenCount', () => {
    const res = filterUnclaimed(
      [{ id: '1' }, { id: '2' }, { id: '3' }],
      (x) => x.id,
      new Set(['1', '3']),
    );
    expect(res.visible).toEqual([{ id: '2' }]);
    expect(res.hiddenCount).toBe(2);
  });
});
