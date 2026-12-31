import type { HomeAction } from './classify';
import { decisionKey } from './claimedKeys';
import { canSnoozeForTomorrow } from './doNext';
import type { DecisionRow, WorkPriority } from './stage3Api';

/** A decision that waits longer than this is late (the limit at which the HoD is told of a late report). */
export const DECISION_LATE_DAYS = 7;

export type TodoGroup = 'senior' | 'decision' | 'task';

export interface TodoItem {
  /** decisionKey(d), action.id or `priority:<id>`, so that the claims of the home pages keep working. */
  id: string;
  group: TodoGroup;
  label: string;
  detail: string;
  /** null for decisions. */
  due: string | null;
  late: boolean;
  link: string;
  /** Decisions only. */
  daysWaiting?: number;
  /** Tasks only. */
  action?: HomeAction;
}

/** The ISO date `days` after `iso`. */
function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Joins priorities, decisions and tasks into one list without doubles, most urgent first. */
export function buildTodoList({ priorities, decisions, actions, snoozedIds, todayIso }: {
  priorities: WorkPriority[];
  decisions: DecisionRow[];
  actions: HomeAction[];
  snoozedIds: ReadonlySet<string>;
  todayIso: string;
}): TodoItem[] {
  const senior = [...priorities]
    .sort((a, b) => a.wanted_by.localeCompare(b.wanted_by))
    .map((p): TodoItem => ({
      id: `priority:${p.id}`, group: 'senior', label: p.title, detail: p.reason,
      due: p.wanted_by, late: p.wanted_by < todayIso, link: p.link,
    }));

  const byKey = new Map<string, TodoItem & { daysWaiting: number }>();
  for (const d of [...decisions].sort((a, b) => b.days_waiting - a.days_waiting)) {
    const id = decisionKey(d);
    if (byKey.has(id)) continue;
    byKey.set(id, {
      id, group: 'decision', label: d.title, detail: d.open_question ? 'Your question has no answer yet' : '',
      due: null, late: d.days_waiting > DECISION_LATE_DAYS, link: d.link, daysWaiting: d.days_waiting,
    });
  }
  const waiting = [...byKey.values()];

  // A completion task has no report id, so it matches its decision by the project tab that both open.
  const closureLinks = new Set(decisions.filter((d) => d.subject_type === 'project_completion').map((d) => d.link));
  const tasks = actions
    .filter((a) => !snoozedIds.has(a.id) || !canSnoozeForTomorrow(a, todayIso))
    .filter((a) => !(a.subjectKey && byKey.has(`decision:${a.subjectKey}`)))
    .filter((a) => !(a.kind === 'project-closure' && closureLinks.has(decodeURIComponent(a.link))))
    .sort((a, b) => a.minutes - b.minutes || a.label.localeCompare(b.label))
    .map((a): TodoItem => ({
      id: a.id, group: 'task', label: a.label, detail: a.detail,
      due: a.due, late: a.due !== null && a.due < todayIso, link: a.link, action: a,
    }));

  const lateSince = (i: TodoItem) => i.due ?? addDays(todayIso, DECISION_LATE_DAYS - (i.daysWaiting ?? 0));
  return [
    ...senior,
    ...[...waiting, ...tasks].filter((i) => i.late).sort((a, b) => lateSince(a).localeCompare(lateSince(b))),
    ...tasks.filter((i) => i.due && !i.late).sort((a, b) => (a.due ?? '').localeCompare(b.due ?? '')),
    ...waiting.filter((i) => !i.late),
    ...tasks.filter((i) => !i.due),
  ];
}
