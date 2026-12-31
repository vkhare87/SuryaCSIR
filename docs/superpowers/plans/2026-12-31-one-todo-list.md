# One True To-Do List Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** My Work shows everything that waits for the user in one list, and the home pages show the top of that same list.

**Architecture:** A new migration adds the missing deciders to `my_decisions()`. A pure function `buildTodoList()` joins priorities, decisions and tasks, removes doubles and sorts. `HomeContext` gives the result to My Work, the home pages, the side block, `MyActions` and the top bar.

**Tech Stack:** React + TypeScript strict, Tailwind 4 tokens, Supabase Postgres, Vitest, PGlite.

**Spec:** `docs/superpowers/specs/2026-12-30-one-todo-list-design.md`

## Global Constraints

- Branch `feat/one-todo-list`. No merge and no push without the owner's yes. A merge changes the live database.
- Never edit a shipped migration. Read `supabase/CLAUDE.md` before Task 1 and `DESIGN.md` before Tasks 4 and 5.
- No approve button in any list. "Open" goes to the work page. No new HoD powers.
- Semantic Tailwind tokens only. Only one terracotta button on a page.
- A decision that waits more than 7 days is late. "Tomorrow" is never shown for a decision, a priority, or a task that is due today or late.
- Exact words: "My Work", "To do", "Data requests", "Asked by my seniors", "Waits for my decision", "My own tasks", "Next in my list", "Some items did not load", "Try again", "See all".
- Commit by path. End each message with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Found while planning (small additions to the spec)

- `my_decisions()` shows proposal, change and completion steps before it is the reader's turn. `my_change_steps()` and `my_closure_items()` already check this. Task 1 adds the same check, because an item that the user cannot act on is a failure in the spec.
- `my_decisions()` shows progress reports to PME, but `project_reports_can_review()` does not let PME decide. Task 1 removes PME there.
- A paper from a division with no other head would reach nobody. The Director sees that paper too.
- `ensureLoaded()` loads once only, so a finished item would stay until the page is reloaded. Task 3 loads again each time a home page or My Work opens.
- `MyActions` builds its own copy of the task list. It switches to the shared list.

## Review Focus

1. The user finishes an item on another page and comes back: the item is gone without a page reload. (Task 3)
2. The decision list fails but tasks load: the tasks show, with "Some items did not load". It never says that nothing waits. (Tasks 3, 4)
3. PMS data is still loading or failed: "Self-appraisal not started" does not show. (Task 2)
4. Another user signs in on the same browser: the first user's count does not show in the top bar. (Task 3)
5. A login with no linked staff record: no row appears through a NULL match, and the list opens. (Task 1)

---

### Task 1: Missing deciders in `my_decisions()`

**Files:**
- Create: `supabase/migrations/20261231000001_one_todo_list.sql`
- Create: `scripts/db/oneTodoList.db.test.ts`
- Modify: `docs/engineering/api_spec.md`, `docs/engineering/database_design.md`

**Interfaces:**
- Produces: `my_decisions()` with the same ten columns and these new rows:

| kind | subject_type | subject_id | title | requester | waiting_since | link |
|---|---|---|---|---|---|---|
| `WORK_PLAN_RO`, `WORK_PLAN_RVO`, `WORK_PLAN_DIRECTOR` | `work_plan` | `pms_awps.id` | `Work plan: <staff name> (<reporting_year>)` | `scientist_user_id` | RO: `submitted_at`; RvO: `ro_at`; Director: `rvo_at`; each falls back to `updated_at` | `/pms/awp/inbox` |
| `WORK_PLAN_CHANGE` | `work_plan_revision` | `pms_awp_revisions.id` | `Change to work plan: <staff name> (<reporting_year>)` | `initiated_by` | `created_at` | `/pms/awp/inbox` |
| `PAPER_CLEARANCE` | `publication_file` | `publication_files.id` | `Paper to clear: <title>` | `created_by` | `created_at` | `/publication-files` |
| `PAPER_CONSENT` | `publication_consent` | `publication_files.id` | `Your consent to a paper: <title>` | `NULLIF(created_by, auth.uid())` | `created_at` | `/publication-files` |
| `STAFF_LEAVE` | `project_leave` | `project_leave_requests.id` | `Leave: <person name>, <from_on> to <to_on>` | `user_id` | `created_at` | `/desk?tab=leave` |
| `INSTRUMENT_BOOKING` | `instrument_booking` | `instrument_bookings.id` | `Instrument booking: <equipment name> — <purpose>` | `requested_by` | `created_at` | `/desk?tab=instruments` |

`quick` is true for `PAPER_CONSENT`, `STAFF_LEAVE` and `INSTRUMENT_BOOKING`, false for the rest. Missing names fall back to the id.

- [ ] **Step 1: Write the failing tests.** Copy the user, division and project setup of `scripts/db/roleHomesSecurity.db.test.ts` and `scripts/db/awp.db.test.ts`. Users: director, hodA (head of D1), hodB (head of D2), sciA and piA (D1), projStaff, incharge, unlinked (Scientist role, no staff row). Helper:

```ts
const kinds = async (uid: string, subjectId: string) =>
  (await as(db, uid, (tx) => tx.query<{ kind: string }>(
    `SELECT kind FROM public.my_decisions() WHERE subject_id = '${subjectId}'`))).rows.map((r) => r.kind);
```

Tests and assertions:

```ts
it('work plan follows RO, RvO, Director', async () => {
  // status set by UPDATE as owner between the three checks
  expect(await kinds(U.hodA, awp)).toEqual(['WORK_PLAN_RO']);
  expect(await kinds(U.hodB, awp)).toEqual([]);
  expect(await kinds(U.hodB, awp)).toEqual(['WORK_PLAN_RVO']);      // after WITH_RVO, hodB is the RvO
  expect(await kinds(U.hodA, awp)).toEqual([]);
  expect(await kinds(U.dir, awp)).toEqual(['WORK_PLAN_DIRECTOR']);  // after WITH_DIRECTOR
  expect(await kinds(U.dir, revision)).toEqual(['WORK_PLAN_CHANGE']);
});
it('a paper goes to the head of its division; the owner never clears it', async () => {
  expect(await kinds(U.hodA, paperOfSci)).toEqual(['PAPER_CLEARANCE']);
  expect(await kinds(U.hodB, paperOfSci)).toEqual([]);
  expect(await kinds(U.dir, paperOfSci)).toEqual([]);
  expect(await kinds(U.hodA, paperOfHodA)).toEqual([]);
  expect(await kinds(U.dir, paperOfHodA)).toEqual(['PAPER_CLEARANCE']);
  expect(await kinds(U.dir, paperOfDivisionWithoutHead)).toEqual(['PAPER_CLEARANCE']);
});
it('consent shows to an in-house author until given', async () => {
  expect(await kinds(U.piA, paperOfSci)).toEqual(['PAPER_CONSENT']);
  await as(db, U.piA, (tx) => tx.query(`SELECT public.publication_consent('${paperOfSci}', 'Analysis')`));
  expect(await kinds(U.piA, paperOfSci)).toEqual([]);
  expect(await kinds(U.piA, draftPaper)).toEqual([]);
});
it('leave shows to the project leader and the division head only', async () => {
  expect(await kinds(U.piA, leave)).toEqual(['STAFF_LEAVE']);
  expect(await kinds(U.hodA, leave)).toEqual(['STAFF_LEAVE']);
  for (const x of [U.projStaff, U.hodB, U.dir]) expect(await kinds(x, leave)).toEqual([]);
  await as(db, U.piA, (tx) => tx.query(`SELECT public.project_leave_decide('${leave}', 'APPROVED')`));
  expect(await kinds(U.hodA, leave)).toEqual([]);
});
it('the Director can still decide leave on the desk page', async () => {
  await as(db, U.dir, (tx) => tx.query(`SELECT public.project_leave_decide('${leave2}', 'APPROVED')`));
});
it('a booking shows to the person in charge, not for an own or past booking', async () => {
  expect(await kinds(U.incharge, booking)).toEqual(['INSTRUMENT_BOOKING']);
  expect(await kinds(U.dir, booking)).toEqual([]);
  expect(await kinds(U.incharge, ownBooking)).toEqual([]);
  expect(await kinds(U.incharge, pastBooking)).toEqual([]);
});
it('a step shows only when it is its turn', async () => {
  // PME_VETTING seq 1 and DIRECTOR_APPROVAL seq 2, both PENDING, on a proposal, a change and a completion report
  for (const s of [proposal, change, completion]) expect(await kinds(U.dir, s)).toEqual([]);
  // after seq 1 is DONE
  for (const s of [proposal, change, completion]) expect(await kinds(U.dir, s)).toEqual(['DIRECTOR_APPROVAL']);
});
it('a login without a staff record sees no rows', async () => {
  // one WITH_RO plan has reporting_officer_id NULL; one consent has staff_id NULL
  const r = await as(db, U.unlinked, (tx) => tx.query(`SELECT 1 FROM public.my_decisions()`));
  expect(r.rows).toHaveLength(0);
});
it('decision_ask works for a new item', async () => {
  await as(db, U.hodA, (tx) => tx.query(
    `SELECT public.decision_ask('publication_file', '${paperOfSci}', '${U.sciA}', 'Which journal?')`));
});
```

- [ ] **Step 2: Run them.** `npx vitest run scripts/db/oneTodoList.db.test.ts` — expected: FAIL, rows missing.

- [ ] **Step 3: Write the migration.** `decision_ask()` runs `my_decisions()` as the owner, so row security does not apply there. **Every new row needs its own caller filter in the SQL.** Contents:

  1. `project_leave_caller_heads(p_user_id uuid, p_person_id uuid) RETURNS boolean`, `STABLE SECURITY DEFINER SET search_path = ''`: `p_user_id IS DISTINCT FROM auth.uid()` and the `EXISTS (...)` part of `project_leave_caller_decides()` (`20261205000101`), unchanged. Recreate `project_leave_caller_decides()` with the same signature: not own, and (Director, HRAdmin, admin, or `project_leave_caller_heads()`).
  2. `caller_in_charge_of_instrument(p_equipment_id text) RETURNS boolean`, `STABLE SECURITY DEFINER SET search_path = ''`: the two `EXISTS` parts of `caller_runs_instrument()` (`20261205000102`). Recreate `caller_runs_instrument()` to call it. It stays revoked from `authenticated`.
  3. `publication_needs_director(p_division text, p_owner uuid) RETURNS boolean`, `STABLE SECURITY DEFINER SET search_path = ''`: false unless `caller_has_role('Director')`; then true when the owner holds HOD or DivisionHead in `user_roles`, or no other user holds one of them with `division_code = p_division`.
  4. For each helper: start with `auth.uid() IS NOT NULL AND`, `REVOKE ALL ... FROM PUBLIC, anon`, `GRANT EXECUTE ... TO authenticated, service_role`.
  5. `CREATE OR REPLACE FUNCTION public.my_decisions()`: copy from `20261229000001`, still `SECURITY INVOKER`. Changes to old parts:
     - Parts 1, 3 and 4: join on the current round (`s.round = r.round` for changes and completions, the highest round for proposals) and add `NOT EXISTS` an earlier `PENDING` step of the same subject and round (`e.seq < s.seq`). Also check the parent status, as the record functions do: `IN ('SUBMITTED', 'UNDER_REVIEW')` for changes and completions, `IN ('SUBMITTED', 'UNDER_REVIEW', 'RECOMMENDED')` for proposals.
     - Part 2: remove `'PME'` from the role list.
     - Part 3 link `'/projects/' || project_id || '?tab=changes'`; part 4 link `... || '?tab=closure'`.
  6. Add the new rows of the table above. Filters: work plans use `caller_staff_id()` against the officer columns, or `caller_has_role('Director')`; papers `status = 'ETHICS_CHECK' AND created_by <> auth.uid()` and (HOD or DivisionHead role with `caller_in_division(division_code)`, or `publication_needs_director(division_code, created_by)`); consent `status IN ('ETHICS_CHECK', 'CLEARED')`, own `staff_id`, `consented_at IS NULL`; leave `PENDING` and `project_leave_caller_heads(user_id, person_id)`; bookings `PENDING`, `ends_at > now()`, `requested_by <> auth.uid()` and `caller_in_charge_of_instrument(equipment_id)`.

- [ ] **Step 4: Run the new test and the old ones that use the function.** Expected: all PASS.
  `npx vitest run scripts/db/oneTodoList scripts/db/stage3 scripts/db/bdPme scripts/db/aparSingle scripts/db/roleHomesSecurity scripts/db/instrumentQueue scripts/db/awp scripts/db/stage5`
  and `python scripts/check_security_definer.py`. If an old test expects PME to see progress reports, stop and tell the owner.

- [ ] **Step 5: Add the new rows and three helpers to the two docs, then commit:** `feat(db): add work plans, papers, leave and bookings to my_decisions`

### Task 2: Complete tasks and the joined list

**Files:**
- Create: `src/lib/home/todoList.ts`, `src/lib/home/todoList.test.ts`
- Modify: `src/lib/dashboard/myActions.ts` (+ test), `src/lib/home/classify.ts`, `src/components/MyActions.tsx` (`KIND_BADGE` only)

**Interfaces:**
- Consumes: `decisionKey(d)` from `claimedKeys.ts`; `canSnoozeForTomorrow` from `doNext.ts`.
- Produces:

```ts
export const DECISION_LATE_DAYS = 7;
export type TodoGroup = 'senior' | 'decision' | 'task';
export interface TodoItem {
  id: string;            // decisionKey(d) | action.id | `priority:${p.id}`, so that claims keep working
  group: TodoGroup;
  label: string;
  detail: string;
  due: string | null;    // null for decisions
  late: boolean;
  link: string;
  daysWaiting?: number;  // decisions only
  action?: HomeAction;   // tasks only
}
export function buildTodoList(input: {
  priorities: WorkPriority[]; decisions: DecisionRow[]; actions: HomeAction[];
  snoozedIds: ReadonlySet<string>; todayIso: string;
}): TodoItem[];
```

  - `MyAction` gets `subjectKey?: string` and the kind `'work-plan'`. `MyActionsInput` gets `cycles?: AppraisalCycle[]`, `workPlans?: PMSAWP[]`, `ownStaffId?: string`.

- [ ] **Step 1: Write failing tests in `todoList.test.ts`:**

```ts
it('orders priorities, late items, due dates, then the rest', () => {
  expect(ids).toEqual(['priority:p1', 'decision:work_plan:old', 'late-task', 'due-soon', 'due-later',
    'decision:work_plan:new', 'no-date']);
  // today 2026-12-31; old waits 20 days (since 12-11); late-task due 12-30; new waits 7 days
});
it('a decision is late after 7 days, not on day 7', () => { /* 7 → late false, 8 → late true */ });
it('drops a task when a decision has the same subject', () => {
  // subjectKey 'project_report:r1'; decision subject_type project_report, id r1 → only 'decision:project_report:r1'
});
it('drops a completion task when a decision opens the same project tab', () => {
  // kind project-closure, link '/projects/P%201?tab=closure'; decision project_completion, link '/projects/P 1?tab=closure'
});
it('keeps the task when there is no decision for it', () => {});
it('shows one row for a subject with two open steps', () => {});
it('hides a snoozed task, but not a snoozed task that is due today', () => {});
```

  Late items sort by date: a task by `due`, a decision by its waiting date plus 7 days. In "the rest", decisions come first, oldest first, then tasks without a date by `minutes`, then `label`.

- [ ] **Step 2: Write failing tests in `myActions.test.ts`:**
  - `Completed`, `Verified` and `Dropped` committee tasks do not show. A `Blocked` one does.
  - The task link is `/committees/c1/meetings/m1` when `meeting_id` is set and the meeting is known, else `/committees`. Add `meetings?: Meeting[]` to the input for this.
  - An `OPEN` cycle and no own report gives id `pms-start-c1`, kind `pms-draft`, label `Self-appraisal not started`, link `/pms/reports/new`, due = cycle `endDate`. It shows for the active roles Scientist, HOD and DivisionHead only. It does not show when the user has a report of any status in that cycle, or when `cycles` is not given.
  - An own work plan in `DRAFT` gives `Work plan not sent yet`; `RETURNED` gives `Work plan came back for changes`. Id `awp-<id>`, kind `work-plan`, link `/pms/awp`, due null. Another person's plan does not show, also when `ownStaffId` is empty.
  - A due progress slot is dropped when the user has a `DRAFT` or `REVISION_REQUESTED` report with the same project number and period label.
  - `subjectKey`: `prop-review-*` → `proposal:<id>`; `pr-review-*` → `project_report:<id>`; `change-*` → `project_change:<changeId>`. No key on the user's own drafts or on `prop-sanction-*`.

- [ ] **Step 3: Run.** `npx vitest run src/lib/home src/lib/dashboard` — expected: FAIL.
- [ ] **Step 4: Implement.** `classify.ts`: `'work-plan'` = group `admin`, 15 minutes, consequence `Your Reporting Officer cannot review it until you send it.` `KIND_BADGE`: label `Work plan`, variant `warning`.
- [ ] **Step 5: Run again** — expected: PASS. Then commit: `feat(home): one joined to-do list without doubles`

### Task 3: `HomeContext` gives one list to everyone

**Files:**
- Modify: `src/contexts/HomeContext.tsx`, `src/lib/projects/projectFileApi.ts`, `src/lib/home/greeting.ts`, `src/lib/home/doNext.ts`, `src/lib/home/classify.ts`, `src/lib/home/home.test.ts`
- Delete: `src/lib/home/today.ts`
- Create: `src/contexts/HomeContext.test.tsx`

**Interfaces:**
- Consumes: Task 2; `useAWP()` (`awps`, `error`, `ensureLoaded`); `usePMS()` (`cycles`, `isLoading`, `error`); `useDataLoadFailed()`.
- Produces on `useHome()`: `todo: TodoItem[]`, `todoReady: boolean`, `todoIncomplete: boolean`, `doNext: TodoItem | null` (first item that is not `senior`), `nextUp: TodoItem[]` (the next five after `doNext`, no `senior`). `snoozeTomorrow(action: HomeAction)` stays.
- Removed: `rankedActions`, `quickWins`, `todayProgress`, `doneTodayIds`, `markDoneToday`, `rankHomeActions`, `pickDoNext`, `HomeAction.quickWin`, and the third argument (`doneTodayCount`) of `buildGreetingSentence`.

- [ ] **Step 1: Write failing tests** with mocked contexts and a mocked `supabase.rpc`:
  - `todo` holds one priority, one decision and one task after `ensureLoaded()`; `todoReady` is false before and true after.
  - `my_decisions` returns an error: `todoIncomplete` is true, and the task is still in `todo`.
  - `my_due_project_slots` returns an error: `todoIncomplete` is true.
  - A second `ensureLoaded()` calls `my_decisions` again, and a row that is no longer returned leaves `todo`.
  - The user id changes: `todoReady` is false and `todo` has no row of the first user before the new load ends.
  - PMS `isLoading` is true: no `pms-start-*` item.
- [ ] **Step 2: Run.** `npx vitest run src/contexts/HomeContext.test.tsx` — expected: FAIL.
- [ ] **Step 3: Implement.**
  - `myDueSlots`, `myChangeSteps` and `myClosureItems` throw on error in place of `[]`. Both other callers already catch this.
  - `refreshHome` sets a failed flag when the slots, steps, closures, `work_priorities` or `my_decisions` call fails. A failed source keeps its last rows. `todoIncomplete` is this flag, or an error from PMS, AWP, proposals or progress reports, or `useDataLoadFailed()`; the last five count only after activation.
  - `ensureLoaded` keeps a stable identity (read `refreshHome` through a ref) and calls it again when the first load is already done. It also calls the `ensureLoaded` of AWP.
  - Pass `cycles` only when PMS is not loading and has no error. Pass `meetings` only after activation, as for the other heavy tables.
  - The greeting counts `todo.length`.
  - Keep the `HOSPITALITY` and `/edit` link rewrites as they are.
- [ ] **Step 4: Run** `npx vitest run src/contexts src/lib/home` — expected: PASS. The build is still red until Task 4, because pages use the removed names.
- [ ] **Step 5: Commit** together with Task 4, so that no commit has a broken build.

### Task 4: Home pages, side block and top bar

**Files:**
- Modify: `src/pages/dashboards/ScientistView.tsx`, `HoDView.tsx`, `DirectorView.tsx`, `TechnicianView.tsx`, `src/components/home/CommonDesk.tsx`, `src/components/home/common/WaitingOnMeBlock.tsx`, `src/components/home/roles/InstrumentQueueBlock.tsx`, `src/components/MyActions.tsx`, `src/hooks/useNavBadges.ts`, `src/components/layout/Layout.tsx`
- Create: `src/components/home/common/TodoIncomplete.tsx`
- Test: `WaitingOnMeBlock.test.tsx`, `CommonDesk.test.tsx`, `TechnicianView.test.tsx`; create `src/pages/dashboards/HoDView.test.tsx`

**Interfaces:**
- Consumes: Task 3.
- Produces: `TodoIncomplete()` — nothing when `todoIncomplete` is false; else a line with `role="status"`, "Some items did not load" and a "Try again" button that calls `refreshHome`. `InstrumentQueueBlock` gets `onPending?: (ids: string[]) => void`.

- [ ] **Step 1: Write failing tests:**
  - Side block: shows an unclaimed decision and an unclaimed task together, no `senior` items, five at most. The count is all unclaimed items. When the list is empty and `todoIncomplete` is true, the block shows the "Some items did not load" line.
  - Scientist: no "Done" button and no day ring. The card "Next in my list" shows `nextUp` and a "See all" link to `/work`. "Tomorrow" is not shown when `doNext` is a decision.
  - Scientist: with no `doNext` and `todoIncomplete` true, "You are caught up" does not show.
  - HoD: with no decisions and one task, the card "Waiting on your decision" says that no approvals wait and does not show the task. "cleared today" is gone. The card has a "See all" link.
  - Technician: a pending booking in the queue is claimed as `decision:instrument_booking:<id>`. A booking outside the shown 7 days is not claimed.
- [ ] **Step 2: Run** `npx vitest run src/components/home src/pages/dashboards` — expected: FAIL.
- [ ] **Step 3: Implement.**
  - HoD claims the first six decisions only. Its greeting counts `decisions.length`.
  - Director: "Waiting on your decision" uses `todo` without `senior`, same layout. It claims the rows of the page that shows.
  - `MyActions` uses `useHome()` and shows `todo`; delete its own loading and `deriveMyActions` call. Badge for a decision: `Decision`, `info`. For a priority: `Priority`, `warning`.
  - `useNavBadges`: `counts['/work'] = todo.length`, only when `todoReady`; remove the data request count. `Layout`: `pendingCount = navBadges['/work'] ?? 0`; text `To do`; title `Open my to-do list`. The PMS count stays on its own menu item.
- [ ] **Step 4: Run** `npx vitest run src/components src/pages src/contexts src/hooks` and `npm run build` — expected: PASS, no type errors.
- [ ] **Step 5: Commit** Tasks 3 and 4: `feat(home): show one to-do list on every home page`

### Task 5: My Work page

**Files:**
- Create: `src/components/work/TodoList.tsx`, `src/components/work/DataRequests.tsx`
- Modify: `src/pages/MyWork.tsx`, `src/pages/MyWork.test.tsx`, `src/constants/guide.ts`, `src/constants/jobs.ts`, `docs/engineering/FEATURES.md`

**Interfaces:**
- Consumes: `useHome()` from Task 3; `TodoIncomplete` from Task 4; `canSnoozeForTomorrow`.
- Produces: `TodoList()` and `DataRequests()`, both named exports without props.

- [ ] **Step 1: Write failing tests** (mock `useHome`):
  - `/work` opens "To do" with the count, and the three group headings in the order senior, decision, task. An empty group has no heading.
  - A decision row shows `9 days`, a late task shows `late`, a priority shows `by 2 Jan`. Each has an "Open" link to its page.
  - "Tomorrow" shows only for a task that `canSnoozeForTomorrow` allows, and calls `snoozeTomorrow` with its `action`.
  - An empty list with `todoIncomplete` false shows "Nothing waits for you". With true it shows "Some items did not load" and not "Nothing waits for you". Before `todoReady` it shows neither.
  - `/work?r=r1` and `/work?tab=unowned` open "Data requests". All old tests in this file pass unchanged, except that a plain `/work` in them becomes `/work?tab=todo`.
  - The page calls `ensureLoaded` when it opens.
- [ ] **Step 2: Run** `npx vitest run src/pages/MyWork.test.tsx` — expected: FAIL.
- [ ] **Step 3: Implement.** Move the present page body, with no change inside, to `DataRequests.tsx`. `MyWork` keeps the title and the two outer tabs. The outer tab is "Data requests" when `r` or `tab` is in the address, and a click on "To do" clears both. "Open" is a plain bordered link; only the first row uses terracotta. Rows wrap on a narrow screen.
- [ ] **Step 4: Update the texts.** `guide.ts` `/work`: `Everything that waits for you, in one list. Data requests are in the second tab.` `jobs.ts` `clear-work`: add a first step `{ title: 'See everything that waits', to: '/work' }`. Update the decision queue line in `FEATURES.md`.
- [ ] **Step 5: Run** `npx vitest run src/pages src/constants src/components src/lib/access` — expected: PASS. Commit: `feat(work): My Work shows the full to-do list`

### Task 6: Full check

- [ ] **Step 1:** Run at the same time: `npm run build`, `npm run lint`, `npm test`, `python scripts/check_security_definer.py`. Expected: all pass. If `npm test` is slow, split it: `npx vitest run scripts` and `npx vitest run src`.
- [ ] **Step 2:** Look at it on the practice site (port 5180, local database only) as a Scientist and as an HoD, on a wide screen and at 375 px. Check: home, "See all", both tabs, "Tomorrow", the top bar number. Finish one item and go back: it must be gone.
- [ ] **Step 3:** Search for left-overs: `grep -rnE "markDoneToday|doneTodayIds|todayProgress|rankedActions|quickWin" src` — expected: no result.
- [ ] **Step 4:** Report to the owner and ask before any push or merge. After a merge, rebuild the office site (`deploy/office/README.md`).
