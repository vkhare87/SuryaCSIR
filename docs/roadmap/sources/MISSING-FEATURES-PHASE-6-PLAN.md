# Phase 6 — HoD & Director Leadership Depth: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The HoD runs the division from `HoDView` (exceptions, technologies, outside threads, the division report), and the Director sees what needs them (HQ letters, briefing, 12-month look-ahead, hand-over pack) on `DirectorView`. `RoleDepthHub` is retired.

**Architecture:** One migration closes the open technology / outside-thread writes and adds the create RPCs; a second adds the Director reads (`director_briefing`, `director_look_ahead`) and `succession_notes`. New blocks live in `src/components/home/leaders/` and call `src/lib/home/leadersApi.ts`.

**Tech Stack:** Postgres SECURITY DEFINER RPCs + RLS, PGlite DB tests, React 19 + TS, `downloadLetter` for PDFs.

**Spec:** [`MISSING-FEATURES-PHASE-PLAN.md`](MISSING-FEATURES-PHASE-PLAN.md) §3 Phase 6. Checked against `feat/phase5-role-homes` on 2026-12-05. Branch: `feat/phase6-leaders` (from the Phase 5 branch).

## Owner decision (2026-12-05)

Skip HH2 inline Approve / Return / Approve-all and DH2 / DH4 signed delegation orders. In CSIR, HoDs hold little approval power (see the Phase 1 delegation deferral). Decision rows keep Open and Ask.

## What already exists (checked 2026-12-05)

- `technologies`, `technology_events`, `outside_threads`, `outside_contacts` with `technology_log_step` and `outside_contact_log`. **Any Scientist can log a step on any division's technology; every outside contact note is readable by everyone; there is no create RPC for either.**
- `division_reports` + `division_report_inputs` + `division_report_assemble` (counts projects and outputs only); inputs are never filled.
- `director_watch_items` + `director_watch_pin` (no unpin, no pin button anywhere).
- `workforce_outlook(p_years)` already lists retirements, sole-expert flags and vacant posts.
- `dak_letters.is_hq` + `due_on` (Phase 4) hold the letters from CSIR HQ.

## Global Constraints

- New migrations only: `supabase/migrations/202612050002NN_*.sql`.
- SECURITY DEFINER functions open with an auth block, pin `search_path = ''`, wrap nullable guards in `COALESCE(..., false)`.
- No `supabase.` in `src/pages/**`. Semantic tokens. `useMemo` for derived data.
- Gate: `npm run lint`, `npm run build`, `npm test`, `python scripts/check_security_definer.py`.

## Review Focus

1. A Scientist from another division logs a TRL step or a contact on this division's record → refused.
2. A staff member outside the division reads an outside-contact note → no rows.
3. A non-Director calls `director_briefing` or `director_look_ahead` → refused.
4. A division report nudge twice in one day → one notice per missing staff member.
5. A retirement within 12 months with no successor note shows "No successor".

---

## Part A — Division records (HH5, HH6)

Migration `20261205000201_division_records.sql`:
- Helper `caller_is_in_division(p_div)` (INVOKER, revoked): HoD of that division (`caller_division_codes()`), a staff member of that division, Director, PME, admin.
- `technology_create(p_title, p_division, p_lead_staff_id, p_thrust, p_trl)`; `technology_log_step` now needs `caller_is_in_division`; TRL steps still need evidence.
- `outside_thread_create(p_partner, p_type, p_division, p_purpose, p_next_step, p_next_step_by, p_due)`; `outside_thread_update(p_id, p_stage, p_next_step, p_next_step_by, p_due)`; `outside_contact_log` needs `caller_is_in_division` of the thread and moves `last_contact_on`.
- `outside_contacts` read: same scope. Threads stay readable by everyone (partner and stage only).
- Test: stranger refused on each write; stranger reads no contact notes.

## Part B — Division report inputs (HH4)

Same migration:
- `division_report_assemble` adds counts for the period: project reports submitted, technology events, outside contacts. It fills `division_report_inputs` with the division's staff.
- `division_report_input_done(p_report_id)`: the staff member marks their own input in.
- `division_report_nudge(p_report_id)`: HoD / Director; one notice per day to each staff member not in.
- PDF from the report body through `downloadLetter`.
- Test: nudge twice → one notice each; a stranger cannot nudge.

## Part C — HoD home (HH1, HH5, HH6)

- People tile → exception list: project staff ending within 90 days, vacant posts, scientists leading more than 4 active projects.
- Instruments tile → the down instruments by name.
- Division project rows: time-used vs money-used bars, and "Pin to PI" (existing `priority_pin`).
- Technologies block (create, log step with evidence upload) and Outside threads block (create, update stage, log contact, idle 21+ days).
- `RoleDepthHub`: `/depth` redirects to `/`. Its blocks move: technologies and threads → HoD home; faults → technician home (Phase 5); no-dues → desk Services; private grievance → desk Services; expertise heat map → Director home; MFA card → `/me`.

## Part D — Director home (DH1, DH5, DH7, DH8, DH9, DH13)

Migration `20261205000202_director_reads.sql`:
- `director_watch_unpin(p_id)`; a Watch button on project and staff dossier pages.
- `director_briefing(p_since)` (Director / admin): rows of `(kind, title, at, link)` since the date — HQ letters logged, projects that passed their end date, safety incidents, new grievances (count only), decisions older than 7 days.
- `succession_notes(staff_id PK, successor_staff_id, note, updated_by, updated_at)` + `succession_note_set(...)` (Director / admin / HRAdmin).
- `director_look_ahead(p_months)` (Director / admin): project closures, scheduled committee meetings, retirements with sole-expert and successor flags.
- UI: "From CSIR HQ" block (open HQ letters, days left, Assign to HoD as priority), Briefing block (since last look / 7d / 14d), 12-month look-ahead block, Hand-over pack PDF.
- Test: non-Director refused; a retirement without a successor is flagged.

## Dropped or moved (with reason)

- **HH2, DH2, DH4:** owner decision above.
- **HoD acting-head prompt:** an HoD on leave goes to the Director (owner, 2026-12-03).
- **Grounded RAG reply drafts for HQ letters (DH5):** the RAG host is not up.
- **Per-HoD queue depth and median answer time on the Director home (DH1):** `my_decisions` is caller-scoped; needs its own read. Later.
- **Idle instruments, `briefing_matters` nightly sweep:** the briefing reads live data; no sweep needed yet.

## As built (2026-12-05)

- Migrations `20261205000201_division_records.sql` (Parts A, B) and `20261205000202_director_reads.sql` (Part D). Write grants on the four technology / outside-thread tables were revoked as well.
- Staff can now read their own `division_report_inputs` rows, and mark them in from a "Division report inputs" block on the common desk.
- The briefing does not list decisions older than 7 days: the Director's decisions are already on the home page.
- Time-used vs money-used bars use `StartDate` / `CompletioDate` and the cost text columns (`timeMoneyPct` in `src/lib/home/division.ts`).
- `/depth` redirects to `/`. The private grievance form moved to the desk Services tab; the expertise heat map already lives on Divisions Analytics.

## Final gate

- [x] Lint, build, tests (212 files, 1,588 tests), security audit green; `role_features.md` regenerated (Role Depth Hub removed); `api_spec.md` Phase 6 table.
