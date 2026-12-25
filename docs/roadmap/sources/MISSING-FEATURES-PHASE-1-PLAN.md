# Phase 1 — Wiring Fixes, One-Door & PMS 2026 Closure: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the shipped committee, decision-queue, home, helpdesk and PMS flows behave truthfully, before any Phase 2+ UI is added.

**Architecture:** One new timestamped migration per part (never edit a shipped file), each redefining only the functions or policies it fixes, each with a PGlite test in `scripts/db/`. Front-end changes go through `src/lib/*` wrappers, never `supabase` from a page.

**Tech Stack:** Postgres/Supabase (plpgsql, RLS), React 19 + TS, Vitest + PGlite harness (`scripts/db/pgliteHarness.ts`: `migratedDb()`, `as(db, userId, fn)`).

**Spec:** [`MISSING-FEATURES-PHASE-PLAN.md`](MISSING-FEATURES-PHASE-PLAN.md) §3 Phase 1. Each item was checked against `main` at `4c127e83` (2026-12-03). The spec's claims that turned out stale are listed under "Dropped from the spec".

## Global Constraints

- Migrations: `supabase/migrations/2026120300000N_<name>.sql`, after `20261202000003`. One part = one migration file.
- Every `SECURITY DEFINER` function opens with an auth block; `SET search_path = ''`; passes `python scripts/check_security_definer.py`.
- `CREATE OR REPLACE` cannot change a parameter list or return type. Changing either means `DROP FUNCTION` + create + re-`GRANT EXECUTE ... TO authenticated`.
- Pages use `useData()` / `src/lib/*` wrappers. No `supabase.` in `src/pages/**`.
- Semantic Tailwind tokens only (see `DESIGN.md`).
- Gate per part: `npm run lint`, `npm run build`, `npm test`, `python scripts/check_security_definer.py`.
- Sync `docs/engineering/api_spec.md` for every RPC whose signature changes.

## Review Focus

1. **Old notifications keep the broken link.** Rows already in `notifications` with `/committees/meetings/<id>` must be rewritten by the migration, not only new rows. Test in Task A1.
2. **A confidential ticket must stay hidden from the person it is against**, even when that person is an admin or the Director. Test in Task C1.
3. **Snooze across devices.** A snooze made on a phone must hide the item on the desktop the same day, and must not hide it tomorrow. Test in Task A5.
4. **Late draft after May 15** must be creatable, but must still be unsubmittable unless condoned. Test in Task D1.
5. **A requester answering a question** must not be able to answer a question asked to someone else. Test in Task A3.

## Dropped from the spec (already done or not a bug)

- `Part1Panel` "absent from the wizard": it renders above `ReportWizard` in `src/pages/pms/ReportEdit.tsx:56` and in `ReportView.tsx`. No work.
- "Tighten `private_grievances` RLS for supervisor + admin": policy in `20261121000015:184` already hides a grievance from the `against_user_id` person, admin or not. No work.
- "Tighten `pms_pen_picture_items` SELECT": the table is the 15-item reference list (labels only), so `USING (true)` is correct. No work.
- "Redirect module-backed requests in `TicketForm`": every seeded `request_catalog` row has `handler = 'ticket'`. Skipped until a non-ticket handler is seeded.
- "Wire real data into HoD pre-checks": the inputs (readiness %, late milestones, clash) are not returned by `my_decisions()`. Phase 1 stops the false "not connected yet" text (Task A3). Real inputs move to Phase 6 `HH3`.

---

## Part A — Wiring fixes (one PR)

Migration: `supabase/migrations/20261203000001_phase1_wiring_fixes.sql`. Test file: `scripts/db/phase1Wiring.db.test.ts`.

### Task A1: Meeting deep links

**Files:**
- Modify: `src/components/committees/MeetingLivePanel.tsx:276`
- Create: migration above (section 1)
- Test: `scripts/db/phase1Wiring.db.test.ts`

- [ ] **Step 1: Write failing tests**
  - `agenda_circulate writes /committees/<committee_id>/meetings/<meeting_id>`: seed a committee with one member who has a `user_id`, a meeting, call `agenda_circulate` as the committee secretary, assert the member's new `notifications.link` equals `'/committees/' || committee_id || '/meetings/' || meeting_id`.
  - `old agenda links are rewritten`: insert a notification with `kind='AGENDA_CIRCULATED'`, `link='/committees/meetings/<meeting_id>'` before migrating is not possible in PGlite, so insert it after `migratedDb()` and re-run the migration's `UPDATE` statement; assert the new link form.
- [ ] **Step 2: Run** `npx vitest run scripts/db/phase1Wiring.db.test.ts` → FAIL.
- [ ] **Step 3: Implement.** Copy `agenda_circulate` from `20261121000012:1206` unchanged except the link line → `'/committees/' || v_committee_id::text || '/meetings/' || p_meeting_id::text`. Add:
  ```sql
  UPDATE public.notifications n SET link = '/committees/' || m.committee_id::text || '/meetings/' || m.id::text
    FROM public.meetings m
   WHERE n.link = '/committees/meetings/' || m.id::text;
  ```
  In `MeetingLivePanel.tsx:276` navigate to `` `/committees/${committee.id}/meetings/${newId}` `` (the `committee` prop is already in scope).
- [ ] **Step 4: Run** the test → PASS.
- [ ] **Step 5: Commit** `fix(committees): meeting links use the /committees/:id/meetings/:meetId route`.

### Task A2: Room and hospitality bookings reach the decision queue

**Files:** migration (section 2); same test file.

- [ ] **Step 1: Failing test** `my_decisions lists REQUESTED room bookings and hospitality`: as a user with `caller_is_committee_authority()` (or `MasterAdmin`), insert one `room_bookings` row and one `hospitality_requests` row with default status (`'REQUESTED'`); assert `my_decisions()` returns kinds `ROOM_BOOKING` and `HOSPITALITY`. Also assert a `CONFIRMED` booking is **not** returned.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** `CREATE OR REPLACE FUNCTION public.my_decisions()` copied from `20261121000012:558`, with `rb.status = 'REQUESTED'` and `hr.status = 'REQUESTED'`. Return type is unchanged, so no `DROP`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `fix(home): my_decisions matches REQUESTED bookings`.

### Task A3: Truthful pre-checks and requester answers

**Files:**
- Modify: `src/pages/dashboards/HoDView.tsx:230-240`
- Modify: `src/lib/home/stage3Api.ts` (add two wrappers)
- Create: `src/components/home/common/QuestionsForMeBlock.tsx`
- Modify: `src/components/home/CommonDesk.tsx` (mount the block)
- Test: `src/components/home/common/QuestionsForMeBlock.test.tsx`, `scripts/db/phase1Wiring.db.test.ts`

**Interfaces — Produces:**
- `listOpenQuestionsForMe(): Promise<{ id: string; subject_type: string; subject_id: string; question: string; asked_at: string }[]>` — selects `decision_questions` where `asked_to = me` and `answered_at IS NULL` (RLS already allows the asked-to party).
- `answerDecisionQuestion(id: string, answer: string): Promise<void>` — calls `decision_answer(p_id, p_answer)`.

- [ ] **Step 1: Failing DB test** `decision_answer refuses a question asked to someone else`: user A asks user B; user C calls `decision_answer` → rejects `/not found for caller/`; user B succeeds and `answered_at` is set.
- [ ] **Step 2: Failing UI test** `QuestionsForMeBlock`: renders nothing with an empty list; with one question, typing an answer and pressing "Send answer" calls `answerDecisionQuestion(id, text)` and removes the row.
- [ ] **Step 3: Run both** → FAIL (DB test may already pass; the UI test fails).
- [ ] **Step 4: Implement.** In `HoDView.tsx` show `pre.summary` only when `pre.status !== 'NOT_CONNECTED'`. Add the two wrappers and the block (absent from the DOM when empty, matching `WaitingOnMeBlock` rule 3). Mount it in `CommonDesk.tsx` next to `WaitingOnMeBlock`. Check the exact column names (`question`, `asked_at`) in `20261121000012` before writing the select.
- [ ] **Step 5: Run** → PASS. **Commit** `feat(home): requester can answer decision questions; hide unconnected pre-checks`.

### Task A4: "Waiting on me" does not repeat items shown above it (`CD6`)

**Files:** `src/components/home/common/WaitingOnMeBlock.tsx`, `src/pages/dashboards/HoDView.tsx:135`, `src/pages/dashboards/DirectorView.tsx:75`; test `src/components/home/CommonDesk.test.tsx`.

- [ ] **Step 1: Failing test** `WaitingOnMeBlock hides decisions already claimed`: `useHome` mock with two decisions and `claimedKeys = new Set(['decision:room_booking:<id1>'])`; assert only the second title renders and the count reads `(1)`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Key = `` `decision:${d.subject_type}:${d.subject_id}` ``. In `WaitingOnMeBlock` pass `decisions` through `filterUnclaimed` with that key. In `HoDView` and `DirectorView`, add the keys of the decisions they render (`decisions.slice(0, 6)`) to `registerClaimedKeys(...)`, keeping the existing `topDecision.id`.
- [ ] **Step 4: Run** → PASS. **Commit** `fix(home): waiting-on-me skips decisions shown on the role home`.

### Task A5: Snooze is stored on the server

**Files:** `src/contexts/HomeContext.tsx:168-187,418-426`; `src/lib/home/stage3Api.ts` (add `listSnoozedKeys`); test `scripts/db/phase1Wiring.db.test.ts` + `src/lib/home/stage3.test.ts`.

**Interfaces — Produces:** `listSnoozedKeys(): Promise<string[]>` — `home_snoozes` rows for the caller with `until > ist_today()` (RLS already scopes to `user_id = auth.uid()`). Consumes existing `homeSnoozeTomorrow(itemKey, dueDate)`.

- [ ] **Step 1: Failing DB test** `a snooze hides today and expires tomorrow`: call `home_snooze_tomorrow('task:1')`; assert one row with `until = ist_today() + 1`; assert `priority:1` is rejected.
- [ ] **Step 2: Run** → PASS or FAIL; either way keep it (it pins behaviour).
- [ ] **Step 3: Implement.** `snoozedIds` initial state: empty set; on mount (and when `userId` changes) load `listSnoozedKeys()`. `snoozeTomorrow` updates the set optimistically, then calls `homeSnoozeTomorrow(action.id, action.due ?? null)`; on error, roll back and `console.error`. Delete the `surya.home.snooze.*` `localStorage` reads and writes. Leave `markDoneToday` on `localStorage` (no server table for it).
- [ ] **Step 4: Run** `npm test -- src/lib/home src/components/home` → PASS. **Commit** `fix(home): snooze is stored per user on the server`.

### Task A6: `/depth` page stops calling Supabase directly

**Files:** Create `src/lib/home/stage6Api.ts`; modify `src/pages/depth/RoleDepthHub.tsx:40-43,143,183,196`.

**Interfaces — Produces** (move the existing queries unchanged):
- `loadDepthHub(): Promise<{ techs: TechRow[]; threads: ThreadRow[]; faults: FaultRow[]; noDues: NoDuesRow[] }>` (move the four row interfaces into this file and export them)
- `reportEquipmentFault(args)`, `requestNoDues()`, `submitPrivateGrievance(args)` — same RPC arguments as today.

- [ ] **Step 1:** Move code. No behaviour change.
- [ ] **Step 2: Verify** `grep -rn "supabase\." src/pages/depth` → no output; `npm run build` → OK.
- [ ] **Step 3: Commit** `refactor(depth): move RoleDepthHub queries to src/lib/home/stage6Api`.

**Part A gate:** full gate from Global Constraints. Open PR "Phase 1A: wiring fixes".

---

## Part B — Delegation dial in approval RPCs (`DH3`) — **deferred (owner decision, 2026-12-03)**

> **Decision 2026-12-03:** not built now. HoDs hold little approval power in the CSIR system, so a dial that hands them approvals is not worth designing yet. When an HoD is on leave, the item goes to the **Director** (not the acting HoD). The list of target approval steps is still open. Revisit only if CSIR rules give HoDs more approval power.

Today `decision_record()` (`20261121000013:574`) is called by nothing, and `my_decisions()` ignores `delegation_rules`. Wiring it changes who may approve real work, so three answers are needed before tasks can be written:

1. **Scope.** Seeded kinds are `PROPOSAL_APPROVAL` and `CLOSURE_APPROVAL` (Director only), `PROGRESS_REPORT`, `HIRING_EXTENSION`, `LEAVE_TOUR` (`HEAD_TELL`), `PROJECT_CHANGE` (`HEAD_FLAGS`, ₹10 lakh cap). Should a HoD actually gain approval power for the `HEAD_*` kinds now, or should Phase 1 only *record* each decision in `decision_audit_log` (no change in who approves)?
2. **Target RPCs.** Candidates found on `main`: `project_report_review`, `project_leave_decide`, `project_change_record_step`, `recruitment_advance`, and the proposal step RPC. Confirm the list.
3. **Acting head.** Who approves when the HoD is on leave — the existing acting-head field, or the Director?

Recommended default if no answer: option "record only" — call `decision_record()` from each target RPC after its own checks pass. It changes no permissions and starts filling the audit trail. One task per RPC, one PGlite test each.

---

## Part C — One-Door ticket payload (`CD3`)

Migration: `supabase/migrations/20261203000002_helpdesk_one_door_payload.sql`. Test: `scripts/db/helpdeskOneDoor.db.test.ts`.

### Task C1: `helpdesk_create_ticket` accepts and protects the One-Door fields

**Interfaces — Produces:** `helpdesk_create_ticket(p_subject text, p_category text, p_urgency text, p_description text, p_submitted_by uuid, p_request_key text DEFAULT NULL, p_is_confidential boolean DEFAULT false, p_against_user_id uuid DEFAULT NULL) RETURNS uuid`.

- [ ] **Step 1: Failing tests**
  - `stores request_key, is_confidential, against_user_id`.
  - `rejects an unknown request_key` (FK error).
  - `rejects against_user_id without is_confidential` → `/against_user_id needs a confidential ticket/`.
  - `rejects against_user_id = caller`.
  - `the person a confidential ticket is against cannot read it, even as admin`: ticket against a `SystemAdmin`; that admin's `SELECT` on `tickets` returns 0 rows; the submitter still sees it.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** `DROP FUNCTION public.helpdesk_create_ticket(text,text,text,text,uuid)`; recreate with the body from `20261121000008:1930` plus the three columns and the two checks above; re-grant `EXECUTE` to `authenticated`. Replace `tickets_select` with the current `USING` clause `AND NOT (is_confidential AND against_user_id = (SELECT auth.uid()))`. Check that no existing `tickets_*` policy for UPDATE leaks the row the same way; if one does, add the same clause.
- [ ] **Step 4: Run** → PASS; `python scripts/check_security_definer.py` → OK.
- [ ] **Step 5: Commit** `feat(helpdesk): One-Door request key and confidential tickets`.

### Task C2: Ticket form sends the fields

**Files:** `src/lib/helpdesk/ticketRPCs.ts:43-49` (`CreateTicketParams` gains `request_key?: string | null; is_confidential?: boolean; against_user_id?: string | null`); `src/pages/helpdesk/TicketForm.tsx`; test `src/pages/helpdesk/TicketForm.test.tsx` (create if absent).

- [ ] **Step 1: Failing test** `TicketForm sends the chosen request type and confidential flag`: pick a catalog entry, tick "Confidential", pick a person; assert `createTicket` is called with `request_key`, `is_confidential: true`, `against_user_id`.
- [ ] **Step 2: Implement.** Add `listRequestCatalog()` to `ticketRPCs.ts` (`request_catalog` where `active`, ordered by `sort_order`). The form shows a "Request type" select (sets `category` from the catalog row), a "Confidential" checkbox, and — only when confidential — a "About a person (optional)" staff picker that maps a staff row to its `user_id`.
- [ ] **Step 3: Run** → PASS. **Commit** `feat(helpdesk): ticket form sends One-Door fields`.

Update `docs/engineering/api_spec.md` for the new signature.

---

## Part D — PMS 2026 closure

Migration (Tasks D4, D5 only): `supabase/migrations/20261203000003_pms_2026_closure.sql`. Read `.claude/skills/pms-data-model/SKILL.md` first.

### Task D1: Late draft for condonation

**Files:** `src/pages/pms/ReportNew.tsx:33-36`; test `src/pages/pms/ReportNew.test.tsx`.

- [ ] **Step 1: Failing test** `after May 15 a draft is still created and the page says submission needs condonation`: mock `isPastSelfAppraisalDeadline` → true; assert `createReport` was called and the navigation goes to `/pms/reports/<id>/edit`.
- [ ] **Step 2: Implement.** Remove the block; after creating, pass `state: { late: true }` and show on the edit page: "The May 15 deadline has passed. You can fill in your report, but you can submit it only if the Director condones the delay." Server side is already correct: `pms_submit_report` (`20261121000008:4832`) refuses a late submit unless condoned.
- [ ] **Step 3: DB pin test** in `scripts/db/` (or an existing PMS DB test): a late, non-condoned `pms_submit_report` rejects; after `pms_condone_delay` it succeeds.
- [ ] **Step 4: Run** → PASS. **Commit** `fix(pms): allow a late draft so the Director can condone it`.

### Task D2: Show the panel score and Empowered action after disclosure

**Files:** `src/pages/pms/ReportView.tsx`, `src/components/pms/ReportPDF.tsx`; consumes existing `src/lib/pms/assessment2026Api.ts:51` (panel score read) and the `ec_action` column on `pms_committee_decisions`.

- [ ] **Step 1: Failing test** `ReportView shows panel score and CONCUR/UPGRADE/DOWNGRADE once finalized`: finalized report with a panel score of 82 and `ec_action = 'UPGRADE'` → text "Evaluation Committee: 82" and "Empowered Committee: upgraded". A `DRAFT` report shows neither.
- [ ] **Step 2: Implement.** Use the same visibility condition the page already uses for the final score. Add the same two lines to `ReportPDF`.
- [ ] **Step 3: Run** → PASS. **Commit** `feat(pms): show 2026 panel score and Empowered action`.

### Task D3: Annexure size cap

**Files:** `src/components/pms/AnnexureUpload.tsx`; constant `MAX_ANNEXURE_BYTES = 10 * 1024 * 1024` in `src/lib/pms/constants.ts`; test next to the component.

- [ ] **Step 1: Failing test** `a 10 MB + 1 byte file is refused with "Files must be 10 MB or smaller."` and no upload call is made.
- [ ] **Step 2: Implement** the check before upload. Also set `file_size_limit` on the `annexures` bucket in the Part D migration if the bucket is created in SQL (check `20261121000008` for `storage.buckets`); if it is not, note it in `supabase/ops/README.md`.
- [ ] **Step 3: Commit** `fix(pms): cap annexure uploads at 10 MB`.

### Task D4: Signed Part III / Part IV scan

**Files:** `src/lib/pms/assessment2026Api.ts:70` (stop hard-coding `p_signed_scan_path: null`), the Part III/IV form in `src/components/pms/Assessment2026Forms.tsx`.

- [ ] **Step 1: Verify first.** Read `pms_record_panel_score` and the Part IV RPC: confirm they store `p_signed_scan_path` and which bucket/prefix the path must be in. Write the result into this task before coding.
- [ ] **Step 2: Failing test** `the panel form uploads a signed scan and passes its path`.
- [ ] **Step 3: Implement** by reusing the `SignatureUpload.tsx` / `AnnexureUpload.tsx` upload helper (no new upload code).
- [ ] **Step 4: Commit** `feat(pms): attach the signed Part III/IV scan`.

### Task D5: Empowered chairman is the Director; observations and mala-fide on representations

**Files:** migration above; `src/pages/pms/Grievance.tsx`; test `scripts/db/pms2026Closure.db.test.ts`.

- [ ] **Step 1: Verify first.** Find the RPC that sets the Empowered Committee chairman (search `pms_committee` in `20261121000008`) and the `pms_representations` columns. Record names here.
- [ ] **Step 2: Failing tests**
  - `an Empowered Committee whose chairman lacks the Director role is invalid` (rule §: Director as Chairman).
  - `EC and Empowered members can add an observation on a representation; others cannot`.
  - `the GRC resolution can record mala_fide = true with reasons; mala_fide without reasons is rejected`.
- [ ] **Step 3: Implement.** Columns on `pms_representations`: `ec_observation text`, `empowered_observation text`, `mala_fide boolean NOT NULL DEFAULT false`, `mala_fide_reasons text`. One RPC `pms_add_representation_observation(p_representation_id uuid, p_body text)` that writes the slot matching the caller's committee; extend `pms_resolve_representation` via `DROP` + recreate with `p_mala_fide boolean DEFAULT false, p_mala_fide_reasons text DEFAULT NULL`.
- [ ] **Step 4:** UI fields in `Grievance.tsx`. **Commit** `feat(pms): Empowered chairman rule, observations and mala-fide finding`.

Skipped from 1.4: external/sister-lab EC evaluators without a SURYA login. It needs an identity design (guest accounts vs paper upload). Move to Phase 3 with the committee `external_members` work.

**Part D gate:** full gate; update `docs/engineering/api_spec.md` and `.claude/skills/pms-data-model/SKILL.md`.

---

## Order and size

| Part | PR | Depends on | Size |
|---|---|---|---|
| A | Wiring fixes | — | M (6 tasks) |
| C | One-Door payload | — | S (2 tasks) |
| D | PMS 2026 closure | — | M (5 tasks) |
| B | Delegation dial | owner answers | S–M once decided |

A, C and D touch different files and can run in parallel.
