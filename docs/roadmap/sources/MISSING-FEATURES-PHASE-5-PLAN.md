# Phase 5 — Operational Role Homes: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Scientists, PhD students, project staff and technicians do their daily tasks from their own home page, and the private records behind those homes are closed to everyone else.

**Architecture:** New migrations add the missing links (`phd_students.user_id`), the decide / confirm RPCs, and three small tables (`extension_answers`, `equipment_calibration`, `grievance_notes`). Each role view gets blocks that call `src/lib/homes/*Api.ts`. Officers are `module_desks` rows, as in Phase 4 (new desk: `grievance`).

**Tech Stack:** Postgres SECURITY DEFINER RPCs + RLS, PGlite DB tests, React 19 + TS, `downloadLetter` from Phase 4.

**Spec:** [`MISSING-FEATURES-PHASE-PLAN.md`](MISSING-FEATURES-PHASE-PLAN.md) §3 Phase 5. Checked against `feat/phase4-common-desk` on 2026-12-05. Branch: `feat/phase5-role-homes` (from the Phase 4 branch).

## What already exists (checked 2026-12-05)

- `supervisor_meetings` + `supervisor_meeting_log`: **any Scientist can read every student's meeting notes.** No supervisor confirmation.
- `project_leave_decide`: **any Scientist can approve any project-staff leave.**
- `private_grievances` + `private_grievance_submit`: only the Director and admins can read; no review step.
- `my_engagement()` already returns tenure used and the cap (`csir_rules` `project_staff.tenure_cap_years`, default 5 years).
- `phd_students` has `supervisor_staff_id`, `fellowship_end`, but no link to the student's login. `StudentView` matches by display name.
- `equipment_usage_log`, `equipment_in_charge`, `instrument_bookings`, `equipment_faults` exist. No calibration table, no "done & log usage" step.

## Global Constraints

- New migrations only: `supabase/migrations/202612050001NN_*.sql`.
- Every SECURITY DEFINER function opens with an auth block, pins `search_path = ''`, wraps nullable guards in `COALESCE(..., false)`; no one decides their own request.
- No `supabase.` in `src/pages/**`. Semantic tokens. `useMemo` for derived data.
- Gate: `npm run lint`, `npm run build`, `npm test`, `python scripts/check_security_definer.py`.

## Review Focus

1. A Scientist who does not supervise the student reads that student's meeting notes → no rows.
2. A Scientist who is not the PI or the HoD decides a project-staff leave → refused.
3. A grievance named against the reviewer is hidden from that reviewer, even if they hold the grievance desk.
4. Two `instrument_booking_complete` calls on one booking → one usage-log row.
5. A student with no linked PhD record sees plain text, never another student's record.

## Dropped or moved (with reason)

- **TS4 APAR builder, TS5 contribution visibility, equipment training certificates:** each is a module of its own; no owner has given the APAR format. Moved to Phase 7.
- **SH2 countdown rings, SH4 milestone track, SH5 hiring triggers, ST2 gate templates and `student_pace`, PJ4 open-post matcher:** presentation or rules not yet defined by an owner. Listed for later.

---

## Part A — Close the private records (do first)

### Task A1: Supervisor meetings are two-sided and private (ST3)
- Migration `20261205000101_role_homes_security.sql`: `phd_students.user_id uuid` (backfill where exactly one `staff` row has the same name and a user); `supervisor_meetings.enrollment_no`, `confirmed_by`, `confirmed_at`. Read policy: the student, the student's supervisor / co-supervisor (`caller_staff_id()`), Director, admins. `supervisor_meeting_log` fills `enrollment_no` and `supervisor_staff_id` from the caller's PhD record and refuses a caller with none. `supervisor_meeting_confirm(p_id)`: supervisor only, once.
- Test: an unrelated Scientist sees no rows; the student cannot confirm; the supervisor confirms once.

### Task A2: Project-staff leave goes to the PI or HoD (PJ2)
- Same migration: `project_leave_decide` allows the engagement project's PI (`projects.pi_staff_id`), the applicant's division HoD, Director, admins; never the applicant.
- Test: an unrelated Scientist → refused; the PI approves.

### Task A3: Grievance review inbox (ST4)
- Same migration: `module_desks` desk `grievance`; table `grievance_notes(grievance_id, author, note, at)`; `private_grievance_update(p_id, p_status, p_note)` for grievance desk officers, Director, admins — never the person named; read policy adds grievance officers except for grievances against them.
- Test: the named person holding the desk sees nothing and cannot update.

## Part B — Student home (ST1, ST3)

- `StudentView`: match by `phd_students.user_id`; "This week" from `myDayItems`; counters (papers, instrument hours this year from `equipment_usage_log` of the caller's staff id); fellowship countdown with a 12-month warning; one-click "Request bonafide" (`letter_request`) and "Book an instrument" (`/desk?tab=instruments`).
- Supervisor meetings block: log a meeting; list with "confirmed" marks; days since the last meeting (over 30 amber, over 60 red).
- Scientist side: "My students" block on `ScientistView` lists supervisees (by `supervisor_staff_id`) with days since last meeting and a Confirm button.

## Part C — Project staff home (PJ1–PJ4)

- `ProjectStaffView`: tenure clock "X years Y months left" from `my_engagement()`; leave balance (12 paid a year, 180 maternity, 15 paternity) from `project_staff_leave`; one-click Bonafide / Experience / NOC request and PDF when issued.
- Migration `20261205000102_extension_ladder.sql`: `extension_answers(engagement_id, answer EXTEND|END, note, answered_by, at)`; `extension_answer(p_engagement_id, p_answer, p_note)` for the project PI, HoD, Director; `extension_sweep()` daily: at 90, 60 and 30 days left with no answer, notify the PI; at 30 days also the HoD. Project staff see the answer on their home.
- Test: a stranger cannot answer; the sweep notifies once per day per threshold.

## Part D — Technician home (TS1–TS3)

- Migration `20261205000103_instrument_queue.sql`: `instrument_booking_complete(p_booking_id, p_hours)` — in-charge or admin; APPROVED → COMPLETED and one `equipment_usage_log` row; `equipment_calibration(equipment_id, due_on, done_on, done_by)` + `calibration_record(p_equipment_id, p_next_due)`; `equipment_fault_report` notifies users with upcoming approved bookings on that instrument when severity is `DOWN`.
- `TechnicianView`: "Today's queue" (bookings on instruments the user is in charge of) with Approve / Reject / Done & log hours; quick entry for usage and faults; calibration-due badges.
- Test: completing twice → one log row; a non-in-charge Technician cannot complete.

## Part E — Scientist (SH1, SH3)

- `ScientistView`: own projects by `pi_staff_id`, supervised PhDs by `supervisor_staff_id` (name match only as a fallback when the id is empty).
- `can_pin_priority`: also lets a PI pin for their project staff and a supervisor for their PhD students.

## As built (2026-12-05)

- Migrations `20261205000101_role_homes_security.sql` (Part A) and `20261205000102_instrument_queue_extension_ladder.sql` (Parts C, D); Part E needed no migration.
- A3: one `resolution` column on `private_grievances`, not a `grievance_notes` table. Add the table if reviewers need a history.
- C: leave shows days taken this year by type (the leave form uses CL / EL / MEDICAL / DUTY / OTHER, not PAID / MATERNITY / PATERNITY), so no fixed 12 / 180 / 15 balance. The sweep sends once per 90 / 60 / 30-day band, not once per day.
- D: `instrument_booking_decide` is now in-charge only. A DOWN alert goes out only when someone who runs the instrument reports it. No quick usage entry on the technician home: "Done & log" logs usage, and `equipment_log_usage` stays owner / PI / PME only.
- B: no separate "This week" block; the common desk's My Day already shows it.
- E: `can_pin_priority` not widened (not needed for any home block yet).

## Final gate

- [x] Lint, build, tests (210 files, 1,585 tests), security audit green; `api_spec.md` Phase 5 table. No access-map change, so `role_features.md` is unchanged.
