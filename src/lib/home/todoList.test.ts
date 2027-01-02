import { describe, it, expect } from 'vitest';
import type { MyAction } from '../dashboard/myActions';
import { classifyAction } from './classify';
import type { DecisionRow, WorkPriority } from './stage3Api';
import { buildTodoList } from './todoList';

const todayIso = '2026-12-31';

const task = (over: Partial<MyAction>) => classifyAction({
  id: 'a1', kind: 'ticket', label: 'Task', detail: 'Detail', due: null, link: '/helpdesk/1', ...over,
});
const decision = (over: Partial<DecisionRow>): DecisionRow => ({
  kind: 'WORK_PLAN_RO', subject_type: 'work_plan', subject_id: 'w1', title: 'Work plan: Dr. A', requester_user_id: 'u9',
  waiting_since: '', quick: false, link: '/pms/awp/inbox', days_waiting: 0, open_question: false, ...over,
});
const priority = (over: Partial<WorkPriority>): WorkPriority => ({
  id: 'p1', assignee_user_id: 'u1', asked_by: 'u2', title: 'Send fund statement', reason: 'Audit', wanted_by: '2027-01-02',
  link: '/projects', subject_type: null, subject_id: null, status: 'OPEN', seen_at: null, pushback_reason: null,
  pushback_date: null, pushback_at: null, pushback_answer: null, done_at: null, created_at: '', ...over,
});
const build = (over: Partial<Parameters<typeof buildTodoList>[0]>) =>
  buildTodoList({ priorities: [], decisions: [], actions: [], snoozedIds: new Set(), todayIso, ...over });
const ids = (over: Partial<Parameters<typeof buildTodoList>[0]>) => build(over).map((i) => i.id);

describe('buildTodoList', () => {
  it('orders priorities, late items, due dates, then the rest', () => {
    expect(ids({
      actions: [
        task({ id: 'no-date' }),
        task({ id: 'due-later', due: '2027-02-01' }),
        task({ id: 'due-soon', due: '2027-01-05' }),
        task({ id: 'late-task', due: '2026-12-30' }),
      ],
      decisions: [decision({ subject_id: 'new', days_waiting: 7 }), decision({ subject_id: 'old', days_waiting: 20 })],
      priorities: [priority({})],
    })).toEqual(['priority:p1', 'decision:work_plan:old', 'late-task', 'due-soon', 'due-later', 'decision:work_plan:new', 'no-date']);
  });

  it('puts a task that is late for longer before a decision', () => {
    expect(ids({
      actions: [task({ id: 'very-late', due: '2026-12-01' })],
      decisions: [decision({ days_waiting: 20 })],
    })).toEqual(['very-late', 'decision:work_plan:w1']);
  });

  it('a decision is late after 7 days, not on day 7', () => {
    const [eight, seven] = build({ decisions: [decision({ subject_id: 'a', days_waiting: 7 }), decision({ subject_id: 'b', days_waiting: 8 })] });
    expect(eight).toMatchObject({ id: 'decision:work_plan:b', late: true, daysWaiting: 8, due: null, group: 'decision' });
    expect(seven).toMatchObject({ late: false, daysWaiting: 7 });
  });

  it('a task that is due today is not late', () => {
    expect(build({ actions: [task({ due: todayIso })] })[0]).toMatchObject({ late: false, group: 'task', due: todayIso });
  });

  it('drops a task when a decision has the same subject', () => {
    expect(ids({
      actions: [task({ id: 'pr-review-r1', kind: 'progress-report', subjectKey: 'project_report:r1' })],
      decisions: [decision({ subject_type: 'project_report', subject_id: 'r1' })],
    })).toEqual(['decision:project_report:r1']);
  });

  it('drops a completion task when a decision opens the same project tab', () => {
    const actions = [task({ id: 'closure-step-s1', kind: 'project-closure', link: '/projects/P%201?tab=closure' })];
    expect(ids({
      actions, decisions: [decision({ subject_type: 'project_completion', subject_id: 'c1', link: '/projects/P 1?tab=closure' })],
    })).toEqual(['decision:project_completion:c1']);
    expect(ids({
      actions, decisions: [decision({ subject_type: 'project_completion', subject_id: 'c1', link: '/projects/P 2?tab=closure' })],
    })).toHaveLength(2);
  });

  it('keeps the task when there is no decision for it', () => {
    expect(ids({
      actions: [task({ id: 'pr-review-r1', subjectKey: 'project_report:r1' })],
      decisions: [decision({ subject_type: 'project_report', subject_id: 'r2' })],
    })).toContain('pr-review-r1');
  });

  it('shows one row for a subject with two open steps, with the longest wait', () => {
    const out = build({ decisions: [decision({ days_waiting: 2 }), decision({ days_waiting: 9 })] });
    expect(out.map((i) => i.daysWaiting)).toEqual([9]);
  });

  it('hides a snoozed task, but not a snoozed task that is due today', () => {
    expect(ids({
      actions: [task({ id: 'later', due: '2027-01-05' }), task({ id: 'today', due: todayIso })],
      snoozedIds: new Set(['later', 'today']),
    })).toEqual(['today']);
  });
});
