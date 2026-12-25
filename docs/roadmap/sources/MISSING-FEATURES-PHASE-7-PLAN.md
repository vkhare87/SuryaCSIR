# Phase 7 — Pending Plan List (built 2026-12-06)

> Status: **built** in migrations `20261206000002`–`000005`; the open items need outside inputs and are listed in [`../EXECUTION-PLAN.md`](../EXECUTION-PLAN.md) Stages 7–8. The list below is the original.
> Original status: **pending.** Written 2026-12-05, checked against `feat/phase6-leaders` (PR #43). Nothing below is built yet.
> Turn this list into a task-level plan (writing-plans skill) at the start of the Phase 7 session.

**Spec:** [`MISSING-FEATURES-PHASE-PLAN.md`](MISSING-FEATURES-PHASE-PLAN.md) §3 Phase 7.
**Branch:** cut `feat/phase7-enterprise` from `main` after PR #43 merges (or from `feat/phase6-leaders` if it has not).

## Before you start

- [ ] Merge PR #43 (Phases 2–6) and run `supabase db push` from `main`. Migrations not on live yet: `20261203000002`–`000003`, `20261204000001`–`000008`, `20261205000001`–`000006`, `20261205000101`–`000102`, `20261205000201`–`000202`.
- [ ] Go-live data: admin adds `module_desks` officer rows (incl. the `grievance` desk); HR links `phd_students.user_id`; the Empowered Committee chair holds the Director role.
- [ ] Browser-check the Phase 3–6 pages on live (never done: migrations were not live).

## Live click-through (2026-12-05)

Seven TEST logins (`*@surya.test`) on live, set up by `supabase/ops/live-test-users-setup.sql`. Remove them with `supabase/ops/live-test-users-cleanup.sql` (dry run on live passed).

Fixed in PR #43: duplicate project Timeline tab (shell tab is now History); desk tabs ignored `?tab=`; HoD could not read their division's project staff contracts (migration `20261205000301`, **needs `db push`**); "Division report" label for staff; student "Talk to someone, in private" opened a normal helpdesk ticket (now the private grievance form); Student / Project Staff saw "not linked to a staff record".

Found, not fixed:
- [x] A DOWN fault does not change `equipment."WorkingStatus"`, so the HoD "down instruments" list never shows it. Needs a "fault fixed" step too. The fault form ticks "Down" by default.
- [ ] Technician home reads only `equipment_in_charge` (0 rows on live); `caller_runs_instrument` also accepts `equipment.owner_user_id`. Fill `equipment_in_charge` at go-live.
- [ ] 14 committee seats point to staff ids that do not exist (`S040`, `S045` …); some May / June 2026 meetings still say SCHEDULED.
- [x] HoD report card does not refresh "N of M inputs" when the HoD marks their own input (reload shows it).
- [x] "Pin to PI" defaults "wanted by" to today.
- [x] Scientist "My team" counts project staff from the legacy `project_staff` table, not `project_engagements`.
- [ ] Not clicked: hand-over pack PDF (download), creating committees / meetings (live data), supervisor meeting confirm, booking queue (needs a booking).

## What already exists (checked 2026-12-05)

- `query_log` already has decision-trace columns: `route`, `function_name`, `function_params`, `refusal_reason`, `catalog_version`. Missing: `doc_nodes` (which index nodes were read). `RagMonitor.tsx` exists.
- `rag/analytics.py` has 18 typed functions behind `run_analytics`.
- `rag/eval/gold_citations.jsonl` has 14 rows; `gold_duplication.jsonl` has 5.
- `MfaEnrollmentCard` (enrol only; no `aal2` check at login anywhere).
- Recruitment tables: `vacancy_posts`, `vacancy_advertisements`, `vacancy_applications`, `sanctioned_posts`, `sanctioned_post_events`, `recruitment_events`, `coi_declarations`.
- Lifecycle tables: `proposals` (+ versions, reviews, evaluations), `projects`, `tech_transfers`, `project_engagements`, `project_budget_lines`, `project_fund_receipts`.
- No tables yet for: verified answers, Laboratory Reserve Fund, outsourcing / retired experts, promotion dossiers, opportunity intake, saved home views.

## Can be built in code (do these)

### 7.4a Mandatory admin 2FA (do first — security)
- [ ] At login, `MasterAdmin`, `SystemAdmin`, `HRAdmin`, `FinanceAdmin` must pass a TOTP challenge (`supabase.auth.mfa.getAuthenticatorAssuranceLevel()` → `aal2`). Not enrolled → send to enrolment before any admin page. — **Not built:** owner chose not to require 2FA now (2026-12-06).
- [ ] Server side: admin-only RPCs refuse when `auth.jwt()->>'aal' <> 'aal2'` (start with `caller_is_admin()`; check the PGlite shim can set the claim).
- [ ] Recovery path for a lost phone (another admin resets the factor). Test: an `aal1` admin is refused.

### 7.2 AI layer
- [x] `query_log.doc_nodes jsonb`; show route / function / params / nodes / refusal in `RagMonitor`.
- [x] `verified_answers` table (question, answer, citations, verified_by, verified_at, expires_on) + RLS; `/query` short-circuits on a match; "Promote to verified" button in `RagMonitor` with a freshness stamp.
- [x] 12+ more typed functions in `rag/analytics.py`: equipment utilisation and AMC horizon, recruitment funnel, PMS submission counts per cycle, committee action and helpdesk ageing, year-on-year outputs and projects. Each with a pytest.
- [x] `AskDrawer` ("Explain this") on `DirectorView` and `HoDView` KPI cards, passing `{page, metric, filters, currentValue, period}`.

### 7.3 CSIR registers
- [x] Recruitment case file (EH2): one dossier per vacancy — sanctioned post, committee seats, COI declarations, orders.
- [ ] Laboratory Reserve Fund register (EP8): 5% HQ share, 1/3 floor, ceiling guards. **Get the exact rule text from Finance before building.** — **Skipped:** waits for the Finance rule text.
- [x] Outsourcing and retired-expert register (EP11): 6-month engagements with renewal alerts (reuse the Phase 5 extension ladder pattern).
- [ ] Assessment-promotion dossier compiler (ES5): PDF from PMS reports, outputs, projects. **Needs the CSIR assessment format from HR.** — **Skipped:** waits for the HR format.
- [ ] Opportunity intake → proposal → project → tech transfer chain in one view, keeping declined / deferred reasons (OM Phase 2/3). — **Partly done:** proposal → project → tech transfer chain with declined / deferred reasons is on `/portfolio`. Opportunity intake waits for an owner decision on who may decline or defer.
- [x] User-set home card order and saved views (F7).
- [ ] Typed HR twin columns (EA2) — coordinate with the HR casing tech debt in `CLAUDE.md`. — **Skipped:** tied to the HR casing tech-debt decision.

### 7.4b Performance
- [ ] Split `DataContext.tsx` wave 2 into lazy, route-triggered slices; login loads wave 1 only. — **Deferred:** home pages read wave-2 arrays (equipment, meetings, tickets); needs its own PR.
- [ ] Move heavy analytics aggregation into `SECURITY INVOKER` SQL views. — **Deferred:** with the wave-2 split.

## Needs people or hardware (cannot be done in code)

- [ ] **7.1 Gold set:** 35–50 scientist-checked `{question, expected_citation}` rows and more duplication labels; then make `rag/eval/run_eval.py` a release gate.
- [ ] **GPU host:** Windows Server + GPU Ollama per `deploy/README.md`; WDAC policy that lets the native DLLs run.
- [ ] **Worker health:** JSON worker logs and a dead-worker alert (code part can be done; needs the host to prove it).
- [ ] **Backup drill:** rehearsed `pg_dump` + Storage backup and restore.
- [ ] **OCR prefill (EI7)** for sanction orders and signed minutes: needs the GPU host.

## Carried over from Phases 5 and 6

- TS4 APAR builder, TS5 contribution visibility, equipment training certificates (no APAR format from owner).
- SH2 countdown rings, SH4 milestone track, SH5 hiring triggers, ST2 gate templates / `student_pace`, PJ4 open-post matcher (rules not defined).
- HoD "Forward to Director" on decision rows; per-HoD queue depth and median answer time on the Director home (needs its own read); idle instruments; `briefing_matters` sweep; AI reply drafts for HQ letters (needs the RAG host).

## Known security gaps found earlier (not fixed yet)

- [x] `signature_attest` chain race (two signers at once).
- [x] Every HoD can read every no-dues row. (Fixed in `20261206000002`.)
- [x] Safety photos are owner-tier only.
- [x] `decision_ask` does not restrict `asked_to`.

## Exit gate (from the spec)

`rag/preflight.py --worker --api` and `run_eval.py` pass on the GPU host; admin `aal2` TOTP enforced; login network payload is wave 1 only; backup restore verified.
