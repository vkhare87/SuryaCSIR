# Phase 3 — Committee Module End-to-End: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the security holes in committee minutes, then finish the physical-minutes-book replacement: constitute a committee, schedule and run a meeting, take minutes through circulate → approve → sign → issue → confirm, track actions, and watch every committee from one monitor.

**Architecture:** About half the database side already exists (`committee_terms`, `committee_memberships`, `external_members`, `committee_events`, `meeting_proceedings`, `minutes_versions`, `minutes_comments`, `signatures`, `meeting_schedule`, `meeting_postpone`, `meeting_proceeding_upsert`, `minutes_draft_create/circulate/comment_add/approve`, `signature_attest/verify`, `action_item_verify`, `meeting_transcript_save`, `hospitality_request_create`). Most of it has no UI. This plan adds the missing RPCs in new migrations, wires the pages to them, and removes direct table writes from committee pages.

**Tech Stack:** Postgres SECURITY DEFINER RPCs + RLS, PGlite DB tests, React 19 + TS, `@react-pdf/renderer` (dynamic import), new dependency `qrcode` (QR image in the signed PDF).

**Spec:** [`MISSING-FEATURES-PHASE-PLAN.md`](MISSING-FEATURES-PHASE-PLAN.md) §3 Phase 3, and [`COMMITTEE-MODULE-PLAN.md`](../../history/plans/COMMITTEE-MODULE-PLAN.md) for CM0–CM8. Checked against `feat/phase2-quick-wins` on 2026-12-04. Branch: `feat/phase3-committees` (from the Phase 2 branch).

## Global Constraints

- New migrations only: `supabase/migrations/202612040000NN_*.sql`. Never edit a shipped file.
- Every SECURITY DEFINER function opens with an auth block, pins `search_path = ''`, and wraps nullable guards in `COALESCE(..., false)`. `python scripts/check_security_definer.py` stays green.
- "Runs the committee" = `committee_can_run(committee_id)` (Director/admin, or CHAIRPERSON / MEMBER_SECRETARY / CONVENER seat). "Chair" = `committee_seat(committee_id) = 'CHAIRPERSON'` or Director.
- No `supabase.` in `src/pages/**`; committee calls go through `src/lib/committees/*Api.ts`.
- Semantic Tailwind tokens only; `useMemo` for derived page data; one test per new pure helper.
- Gate: `npm run lint`, `npm run build`, `npm test`, `python scripts/check_security_definer.py`.

## Review Focus

1. **Signing by an outsider.** A user with no seat calls `signature_attest('minutes_version', …)` → refused; the version stays APPROVED.
2. **Unsigned minutes leak.** A verified staff member with no seat on an `institute` committee sees only SIGNED / ISSUED / CONFIRMED versions, never DRAFT or CIRCULATED.
3. **Editing after signing.** Any UPDATE of `body_markdown` on a SIGNED+ version fails, even for the Director.
4. **Confirming at the wrong meeting.** `minutes_confirm` from meeting N+2, or from a meeting not yet HELD → refused.
5. **Empty states.** Monitor with no committees, tasks with no actions, minutes book with no issued minutes: plain text, never a blank card or `NaN`.

## Dropped or moved

- `CM7` "Draft minutes from transcript" (AI) and RAG indexing of issued minutes: need the LLM / RAG host. Moved to Phase 7. The transcript **upload** stays (Task B4).
- Pending-business picker (due project reviews / proposals) and member agenda proposals: large, and no owner has asked. Listed for later.
- `meeting_issue_notice`: `agenda_circulate` already records the circulation; the notice PDF is generated on circulate (Task B5).

## Needs an owner decision (not in this plan)

- **Password re-entry before ATTEST.** A client-side re-login prompt is only a speed bump; a real check needs a server step. Is the hash-chained, audited ATTEST record enough?
- **SCAN signatures** (`signature_attach_scan`): who uploads the wet-signed sheet — the secretary, or each signer?

---

## Part A — Close the holes (do first; own PR)

### Task A1: Guard signing and approval

**Files:** Create `supabase/migrations/20261204000002_committee_minutes_guards.sql`; test `scripts/db/committeeMinutes.db.test.ts`.

**Produces (SQL):**
- `signature_attest` (replace): when `p_subject_type = 'minutes_version'`, the version must be APPROVED and the caller must hold a seat on its committee (`committee_seat` IS NOT NULL) or be Director; under `sign_policy = 'CHAIR_SECRETARY'` only CHAIRPERSON / MEMBER_SECRETARY may sign; under `'ALL_PRESENT'` only people marked PRESENT/ONLINE in `meeting_attendance`. One signature per person per version. The version becomes SIGNED only when the policy is met (chair **and** secretary; or every present member).
- `minutes_approve` (replace): Chair only.
- `minutes_versions_read` / `minutes_comments_read` (replace): readers without a seat see only `status IN ('SIGNED','ISSUED','CONFIRMED')`.
- Trigger `minutes_versions_lock`: BEFORE UPDATE, refuse a change to `body_markdown` when `OLD.status` is SIGNED, ISSUED or CONFIRMED.

- [ ] Tests: outsider sign refused; member-not-secretary sign refused under CHAIR_SECRETARY; chair alone → still APPROVED, chair + secretary → SIGNED; ALL_PRESENT needs every present member; secretary approve refused, chair approve OK; seatless verified reader sees no DRAFT; body edit after SIGNED fails.
- [ ] Update `.claude/skills/` notes if any, and `docs/engineering/api_spec.md` rows. Commit `fix(committees): only seat holders sign minutes, chair approves, drafts stay private`.

### Task A2: Retire the legacy minutes editor

**Files:** `src/pages/committees/MeetingDetail.tsx`, delete `src/components/committees/MinutesEditor.tsx`.

- [ ] Remove `MinutesEditor` and its client call to `unlock_meeting_minutes`. Show old `meetings` minutes text (if any) read-only under "Minutes before versioning". `MinutesWorkflowPanel` is the only minutes path. Build OK. Commit `refactor(committees): one minutes path`.

---

## Part B — Schedule and run a meeting (`CM1`–`CM3`)

### Task B1: Schedule through the RPC, with room and refreshments

**Files:** migration `…000003_meeting_numbering.sql`; `src/lib/committees/meetingsApi.ts` (create); `src/components/committees/MeetingFormModal.tsx`; DB test `scripts/db/committeeMeetings.db.test.ts`.

**Produces:** `meeting_schedule` (replace) also sets `meeting_no = coalesce(max(meeting_no), 0) + 1` per committee and adds two standing agenda items when a previous meeting exists: "Confirmation of the minutes of meeting N−1" and "Action taken report". `scheduleMeeting(input: { committeeId; title; startsAt; endsAt; venue; mode; roomId: string | null }): Promise<string>`; `postponeMeeting(id, startsAt, endsAt)`; `requestHospitality(meetingId, headcount, note)` (wraps `hospitality_request_create`).

- [ ] DB test: second meeting gets `meeting_no = 2` and both standing items; first gets neither.
- [ ] Modal: new meetings call `scheduleMeeting` (room picker from `roomsApi`, optional "Refreshments for N people"); editing keeps the current path but no longer deletes and re-inserts agenda items. Commit `feat(committees): schedule meetings with numbering, room and refreshments (CM1)`.

### Task B2: Postpone, progress strip, RSVP

**Files:** migration `…000004_meeting_rsvp.sql` (table `meeting_rsvps (meeting_id, user_id, reply 'YES'|'NO'|'MAYBE', note, replied_at)`, PK `(meeting_id, user_id)`, RLS read = `committee_can_read`, write via RPC `meeting_rsvp(p_meeting_id, p_reply, p_note)` for seat holders); `src/lib/committees/stage.ts` + test; `MeetingDetail.tsx`.

**Produces:** `MEETING_STAGES` (the `meetings_stage_check` order: PLANNED, NOTICE_ISSUED, AGENDA_CIRCULATED, HELD, MINUTES_DRAFT, MINUTES_CIRCULATED, MINUTES_SIGNED, CONFIRMED) and `stageIndex(stage: string): number` (−1 for POSTPONED / CANCELLED / ADJOURNED). The strip adds "Issued" between Signed and Confirmed from the latest minutes version status.

- [ ] Tests: `stageIndex('HELD') === 3`; `stageIndex('ADJOURNED') === -1`; DB: non-member RSVP refused.
- [ ] Strip across the top of MeetingDetail; "Postpone" for runners; RSVP buttons for members, count of replies for runners. Commit `feat(committees): meeting progress strip, postpone and RSVP (CM2)`.

### Task B3: Live proceedings per agenda item

**Files:** `src/components/committees/MeetingLivePanel.tsx`, `src/lib/committees/meetingLiveApi.ts`.

**Produces:** `saveProceeding(meetingId, agendaItemId, { discussionNotes, decisionText, decisionKind, dissentNote })` → `meeting_proceeding_upsert`; `fetchProceedings(meetingId)`.

- [ ] Test (component): editing an item and saving calls `saveProceeding` once with the item id; fields are read-only once minutes are SIGNED.
- [ ] Commit `feat(committees): record proceedings item by item (CM3)`.

### Task B4: Transcript upload

**Files:** `MeetingDetail.tsx`, `meetingLiveApi.ts` (`saveTranscript(meetingId, text)` → `meeting_transcript_save`).

- [ ] Runners paste or upload a `.txt`; stored text shown in a collapsed block. Commit `feat(committees): keep the meeting transcript (CM7 storage)`.

### Task B5: Notice / agenda PDF

**Files:** `src/lib/committees/noticePdf.tsx` + `noticeHash.ts` + test.

**Produces:** `NoticePdf({ committee, meeting, items })` and `noticeHash(meeting, items): Promise<string>` (SHA-256 hex of a stable JSON of meeting no, date, venue, item titles in order).

- [ ] Test: same input → same hash; reordering items changes it.
- [ ] "Download notice" next to "Circulate agenda"; the PDF prints the meeting number, items, and the hash. Commit `feat(committees): numbered notice and agenda PDF (CM2)`.

---

## Part C — Minutes lifecycle (`CM4`–`CM5`)

### Task C1: Finish the minutes RPCs

**Files:** migration `…000005_minutes_lifecycle.sql`; extend `scripts/db/committeeMinutes.db.test.ts`.

**Produces (SQL, all runner-only unless noted):**
- `minutes_update_draft(p_version_id, p_body)` — DRAFT only.
- `minutes_resolve_comment(p_comment_id, p_resolution)`.
- `minutes_issue(p_version_id)` — SIGNED → ISSUED (meeting stage stays MINUTES_SIGNED; there is no ISSUED meeting stage).
- `minutes_confirm(p_version_id, p_confirming_meeting_id)` — ISSUED → CONFIRMED, meeting stage CONFIRMED; the confirming meeting is the same committee, `meeting_no = N + 1`, and HELD or later.
- Notifications use `public.notifications` (from `20261121000002_auth_rbac.sql`).
- `minutes_corrigendum(p_version_id, p_reason)` — on an ISSUED/CONFIRMED version, makes a new DRAFT with `version_no + 1` and a `corrects_version_id` column (added here); the old version is untouched.

- [ ] Tests: each happy path; confirm from N+2 refused; confirm before N+1 is HELD refused; draft edit after circulate refused; corrigendum keeps the old body.
- [ ] Commit `feat(committees): issue, confirm and correct minutes (CM4)`.

### Task C2: Minutes panel

**Files:** `src/components/committees/MinutesWorkflowPanel.tsx`; move its calls from `src/lib/home/stage4Api.ts` to `src/lib/committees/minutesApi.ts`; test `MinutesWorkflowPanel.test.tsx`.

- [ ] Version picker; markdown textarea while DRAFT; Circulate; comment list with "Resolve"; Approve (chair); Sign (seat holders allowed by policy, showing who has signed); Issue; Confirm (choose the N+1 meeting); Corrigendum.
- [ ] Test: buttons shown per status and role; a seatless reader sees no draft text. Commit `feat(committees): full minutes workflow panel (CM4)`.

### Task C3: Signed PDF with QR

**Files:** `npm i qrcode @types/qrcode`; `src/lib/committees/minutesPdf.tsx` + test for `verifyUrl(code)`.

**Produces:** `verifyUrl(code: string): string` → `${location.origin}${location.pathname}#/verify/${code}`; `MinutesPdf({ committee, meeting, version, signatures, qrDataUrl })`.

- [ ] The PDF hash sent to `signature_attest` is the SHA-256 of the version body (as today); the PDF prints each signer, time, level, the verification code and its QR. `/verify/:code` already shows the record. Commit `feat(committees): signed minutes PDF with QR verification (CM5)`.

---

## Part D — Constitute a committee (`CM0`)

### Task D1: Constitution RPCs

**Files:** migration `…000006_committee_constitution.sql`; DB test `scripts/db/committeeConstitution.db.test.ts`.

**Produces (SQL, Director / admin only — `caller_is_committee_authority()`):**
- `committee_constitute(p_name, p_type, p_confidentiality, p_sign_policy, p_from_on, p_to_on, p_order_ref, p_terms_of_reference, p_quorum_min, p_quorum_needs_chair, p_cadence_months, p_members jsonb) RETURNS uuid` — committee + term 1 + memberships. `p_members` = `[{staff_id | external_member_id, seat}]`; exactly one CHAIRPERSON and one MEMBER_SECRETARY.
- `committee_reconstitute(p_committee_id, …same term fields, p_members)` — current term SUPERSEDED with `to_on`, new term `term_no + 1`, open memberships end.
- `committee_member_change(p_committee_id, p_add jsonb, p_end_membership_ids uuid[], p_reason)` — within the active term.
- `committee_dissolve(p_committee_id, p_order_ref)` — term EXPIRED, memberships end, committee `status = 'Inactive'`.
- `external_member_upsert(p_id, p_name, p_organisation, p_designation, p_email)`.
- Each writes a `committee_events` row.

- [ ] Tests: constitute with two chairs refused; reconstitute moves to term 2 and the old seats end; non-authority refused; dissolve stops `committee_can_run` for the old chair.
- [ ] Commit `feat(committees): constitute, reconstitute, change and dissolve (CM0)`.

### Task D2: Forms and tabs

**Files:** `CommitteeFormModal.tsx`, `src/lib/committees/constitutionApi.ts`, `CommitteeDetail.tsx`.

- [ ] Create and reconstitute go through the RPCs (drop the direct `committee_members` delete). New tabs: **Members & terms** (current seats, past terms, external members) and **Timeline** (`committee_events`). Commit `feat(committees): members & terms and timeline tabs (CM0)`.

---

## Part E — Actions, monitor and minutes book (`CM6`, `CM8`, `D5`)

### Task E1: Action progress and verification

**Files:** migration `…000007_action_item_updates.sql` (table `action_item_updates (id, action_id, author_user_id, note, evidence_document_id, created_at)`, RLS read via the action's committee, RPC `action_item_update_add(p_action_id, p_note, p_document_id)` for the assignee or runners); `ActionItemModal.tsx`; `src/lib/committees/actionsApi.ts`.

- [ ] DB test: a stranger cannot add an update; `action_item_verify` by a runner moves Completed → Verified.
- [ ] Progress log in the action modal; "Verify" for runners. Commit `feat(committees): action progress log and verification (CM6)`.

### Task E2: Cross-committee tasks page

**Files:** `src/pages/committees/Tasks.tsx`, route `/committees/tasks` in `App.tsx` + `ACCESS_MAP`, link from CommitteeList.

- [ ] Table of open actions I can see: committee, task, owner, due, status; filters Mine / Overdue. Empty state "No open actions." Commit `feat(committees): all my committee tasks in one place`.

### Task E3: Reminders sweep

**Files:** migration `…000008_committees_sweep.sql` (`committees_sweep()` + `cron.schedule('committees-sweep', '0 2 * * *', …)`).

**Produces:** notifications for (a) actions overdue by 1, 7, 14 days to the assignee; (b) minutes not SIGNED within `committee_minutes_days(committee_id)` of the meeting to the secretary. One row per item per day at most.

- [ ] DB test with a pinned `ist_today()`: one overdue action → one notification; running twice the same day → still one. Commit `feat(committees): daily reminders for overdue actions and late minutes (D5)`.

### Task E4: Committee monitor

**Files:** `src/lib/committees/monitor.ts` + test; `src/pages/committees/Monitor.tsx`; route `/committees/monitor` (Director, admins).

**Produces:** `cadenceStatus(lastHeld: string | null, cadenceMonths: number | null, today: string): 'in-order' | 'watch' | 'lapsing' | 'no-cadence'` (watch past 100 % of the cadence, lapsing past 150 %); `minutesTurnaroundDays(heldOn, signedAt)`.

- [ ] Tests: boundaries at 100 % and 150 %; no cadence → `no-cadence`.
- [ ] Table per committee: cadence status, last meeting, quorum met rate, median minutes turnaround vs the rule, open actions; seat load per person. Commit `feat(committees): committee monitor (CM8)`.

### Task E5: Bound minutes book

**Files:** `src/lib/committees/minutesBookPdf.tsx`; button on CommitteeDetail "Minutes book".

- [ ] One PDF: cover (committee, terms), then each ISSUED / CONFIRMED version in meeting order with its verification code. Empty → button disabled with "No issued minutes yet." Commit `feat(committees): bound digital minutes book (CM8)`.

---

## Order and size

| Part | Tasks | Size | Depends on |
|---|---|---|---|
| A | A1–A2 | S | — |
| B | B1–B5 | M | — |
| C | C1–C3 | M | A |
| D | D1–D2 | M | — |
| E | E1–E5 | M | C (E5 needs issued minutes) |

**Exit check:** one DB test walks the whole path — constitute → schedule (room) → circulate agenda → attendance + quorum → proceedings → draft → circulate → comment/resolve → approve → sign (chair + secretary) → issue → hold meeting N+1 → confirm → minutes book has one entry. One PR per part.
