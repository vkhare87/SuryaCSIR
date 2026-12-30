# One true to-do list: design

Date: 2026-12-30 · Status: waiting for the owner's approval

## Why

Scientists and HoDs must look in many places to find their work. The lists that exist are not
complete, so nobody can trust them. The owner asked to streamline the work flows of both roles,
and chose this part first.

Found in the code on 2026-12-30 (not checked in the running app):

| Fault | Where |
|---|---|
| The HoD list misses work plans, papers to clear and leave of project staff | `my_decisions()` |
| "See all" opens My Work, which holds data requests only | `WaitingOnMeBlock`, `MyActions`, the "Approvals" button in `Layout` |
| The side block shows decisions or tasks, never both | `WaitingOnMeBlock` |
| "Done" hides an item in this browser until tomorrow; the work stays open | `markDoneToday` in `HomeContext` |
| Committee tasks that are Verified or Dropped still show as open | `deriveMyActions` |
| A self-appraisal not yet started, and a work plan in draft or returned, are not tasks | `deriveMyActions` |
| A failed load looks like an empty list | `refreshHome` ignores the errors of its RPC calls |

## Goals

1. My Work shows everything in the table below that waits for the user, in one list.
2. The home page shows the top of the same list. "See all" opens the full list.
3. An item leaves the list only when the work is done, or until tomorrow with "Tomorrow".
4. If a part does not load, the page says so. It never says "nothing waits" in that case.

## Non-goals

- No new approval powers for HoDs, and no approve button in the list. "Open" goes to the work page.
- No menu change, no new page, no progress report prefill, no change to the leave forms. These come later.
- No new layout for the Director, HR, PME, BD or Finance home pages. Their shared side block and My Work do improve.
- Nothing about the job guide on home pages.

## What would make it a failure

- An item that the user cannot act on.
- The same work twice in the list.
- Work that waits for the user, is in the table below, and is not in the list.

## Approaches

| Way | Good | Bad |
|---|---|---|
| **Database (picked)** | One rule for "who decides". "Ask" works for the new items too, because `decision_ask()` reads the same function. | Needs a migration. A merge to `main` changes the live database. |
| Pages only | No database change. | A second copy of the rules, which can drift. |

The owner picked the database on 2026-12-30.

## What the user sees

```
MY WORK                                   7 open
[ To do ]  [ Data requests ]
Asked by my seniors
  Send fund statement           by 2 Jan   [Open]
Waits for my decision        (oldest first)
  Work plan: Dr. A              9 days     [Open]
  Paper to clear: "..."         4 days     [Open]
My own tasks                 (soonest first)
  Progress report HCP0054       late       [Open]  [Tomorrow]
```

- **To do** is the new list. An empty group is not shown.
- **Data requests** is the My Work page of today, with no change inside. A link to
  `/work?r=<id>` or `/work?tab=<name>` still opens it.
- **Scientist home:** "Do this next" can now be a decision. The "Quick wins" card becomes
  "Next in my list": the next five items and "See all". The "Done" button and the day ring go
  away, because the ring counted only that button.
- **HoD home:** "Waiting on your decision" shows decisions only, first six, with "See all".
  "Cleared today" goes away. The side block shows the other items, both decisions and tasks.
- **Top bar:** the "Approvals (n)" button becomes "To do (n)". It shows after the list has loaded once.

## What goes in the list

New rows in `my_decisions()`:

| Item | Who sees it | Opens |
|---|---|---|
| Work plan at the Reporting Officer | The Reporting Officer of that plan | `/pms/awp/inbox` |
| Work plan at the Reviewing Officer | The Reviewing Officer of that plan | `/pms/awp/inbox` |
| Work plan, or a change to one, at the Director | Director | `/pms/awp/inbox` |
| Paper at the ethics check | HoD or Division Head of that division, not for their own paper. The Director sees only papers whose owner is an HoD or Division Head | `/publication-files` |
| Consent to a paper (after the ethics check starts, before it is sent) | Each in-house author who has not agreed | `/publication-files` |
| Leave of project staff | The project leader and the head of the division, not for their own leave | `/desk?tab=leave` |
| Instrument booking | The person in charge of the instrument | `/desk?tab=instruments` |

New or corrected tasks in the app: self-appraisal not started, for Scientist, HOD and
DivisionHead; work plan in draft or returned; committee tasks without the closed ones, with a
link to the meeting.

**Left out on purpose**

- Letters to issue. Today every HoD, HR and the Director can issue any letter, so the item has no one owner.
- The Director and HR can also decide leave, but the item shows only to the two people above.
- The author's own later steps for a paper (record submission, acceptance, publication). They have no due date.

## Rules

- **Order:** priorities from seniors, then overdue items, then by due date, then the rest. A
  decision that waits more than 7 days counts as overdue (the limit at which the HoD is told of a late report).
- **No doubles:** some work is in both sources today (progress report review, proposal, project
  change, closure). Tasks get a subject key (type and id). When a decision has the same key,
  the task is dropped. Do not drop by kind: some roles have the task but no decision row.
- **Tomorrow:** the rule of today stays. Decisions do not get it.
- **Errors:** a source that fails adds one line, "Some items did not load", with "Try again".
  Items that did load still show.

## How it is built

- One new migration after `20261229000004`. It replaces `my_decisions()` from its latest version
  (`20261229000001`) with the same columns, and stays `SECURITY INVOKER`. No shipped file is edited.
- Leave: the project leader / division head part of `project_leave_caller_decides()` moves to
  its own helper. The old function calls the helper, so the rule stays in one place.
- `caller_runs_instrument()` is closed to users and includes admins. The list needs a small
  helper that returns only the pending bookings of the person in charge.
- New helpers follow `supabase/CLAUDE.md`: authorization first, no blanket grant.
- A pure function in `src/lib/home/` joins priorities, decisions and tasks. `HomeContext`
  gives the result to My Work, the home pages, the side block and the top bar.
- My Work calls `ensureLoaded()`, because the data loads only on the home page today.
- The Technician home already has a booking queue. It claims these rows, so that the side block does not repeat them.
- Remove what is left without use: `markDoneToday`, its browser storage and `today.ts`.
- Update the page text of `/work`, the job guide step if needed, `api_spec.md` and `database_design.md`.

## Checks

- Database test: each new row shows to the right person and not to another HoD, the owner of a
  paper, or the person who asks for leave. It goes away after the decision.
- Unit tests: order, no doubles, closed committee tasks, one failed source.
- Page test: My Work opens both tabs and the old `?r=` and `?tab=` links.
- `npm run build`, `npm run lint`, `npm test`, `python scripts/check_security_definer.py`.
- Look at it on the practice site as a Scientist and as an HoD, on a wide and a narrow screen.

## Release

Work on the branch `feat/one-todo-list`. A merge to `main` changes the live database, so ask
the owner first. Rebuild the office site right after the merge.
