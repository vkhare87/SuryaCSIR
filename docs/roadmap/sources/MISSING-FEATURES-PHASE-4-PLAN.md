# Phase 4 — Common Desk Completion & Operations De-Hubbing: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every Common Desk item (`CD0`–`CD4`, `CD8`–`CD10`, `CD12`, `CD14`–`CD17`) is reachable from the shell or the Common Desk and finishes without a dead end.

**Architecture:** Most tables and first RPCs already exist from the stage 2–6 migrations (`my_day`, `my_requests`, `calendar_tokens`, `notices` + `notice_reads`, `dak_letters`, `forms_shelf`, `safety_incidents`, `general_meetings`, `no_dues_clearances`, `campus_requests`, `module_desks`). Many have no UI, loose guards, or too few columns. This plan adds new migrations that widen them, adds the missing decide / close RPCs, and wires the Common Desk and `/desk` to them. Desk officers (library, stores, gate, safety…) are rows in the existing `module_desks` table; no new role.

**Tech Stack:** Postgres SECURITY DEFINER RPCs + RLS, PGlite DB tests, React 19 + TS, `@react-pdf/renderer` (dynamic import) and `qrcode` (both already installed).

**Spec:** [`MISSING-FEATURES-PHASE-PLAN.md`](MISSING-FEATURES-PHASE-PLAN.md) §3 Phase 4. Checked against `feat/phase3-committees` on 2026-12-04. Branch: `feat/phase4-common-desk` (from the Phase 3 branch).

## What already exists (checked 2026-12-04)

| Item | Database | UI |
|---|---|---|
| CD0 shell | — | Command palette (⌘K) and Ask drawer (⌘J) in `Layout.tsx`. No "Raise a request" button. |
| CD1 My day | `my_day()`: events, holidays, committee meetings, report timers, contract end. Dates only. `calendar_token_rotate()` exists. | `MyDayBlock`. No `.ics`. No server serves a feed. |
| CD2 My requests | `my_requests()`: tickets, proposals, contribution requests only. | `MyRequestsBlock`. No Remind / Withdraw. |
| CD4 Notices | `notices`, `notice_reads`, `notice_issue`, `notice_mark_read`. | `NoticesBlock` with issue form and ack. No notifications, no counts. |
| CD8 Dak | `dak_letters` (manual `dak_no`), `dak_letter_log`, `dak_letter_update_status`. | `/desk` Dak register. |
| CD9 Forms | `forms_shelf` (5 rows, links only). | Read in `stage5Api`. |
| CD10 General meetings | `general_meetings`, `general_meeting_schedule`. | **None** (older CD10 commits did not survive the 2026-11-21 baseline). |
| CD12 No-dues | `no_dues_clearances` (4 bool desks), `no_dues_request`, `no_dues_signoff` (**any HoD can sign any desk**). | Request button on `/depth`. |
| CD15 Campus | `campus_requests`, `campus_request_create`. No decide RPC. | **None.** |
| CD16 Safety | `safety_incidents`, `safety_incident_report`. No close RPC, no notice. | `/desk` safety list. |
| CD17 Visitors | **None.** | **None.** |
| CD14 Letterhead | — | `window.print()` in `OperationsDesk.tsx`. |

## Global Constraints

- New migrations only: `supabase/migrations/202612050000NN_*.sql`. Never edit a shipped file.
- Every SECURITY DEFINER function opens with an auth block, pins `search_path = ''`, and wraps nullable guards in `COALESCE(..., false)`. `python scripts/check_security_definer.py` stays green.
- "Desk officer for X" = `EXISTS (SELECT 1 FROM public.module_desks WHERE desk = X AND user_id = auth.uid())` or `caller_is_admin()`. One internal helper `caller_is_desk_officer(p_desk text)` (SECURITY INVOKER, EXECUTE revoked from clients) carries this.
- Notifications go through the existing `notifications` table with a `dedupe_key`, like `committees_sweep`.
- No `supabase.` in `src/pages/**`; calls go through `src/lib/home/*Api.ts` or a new `src/lib/desk/*Api.ts`.
- Semantic Tailwind tokens only; `useMemo` for derived page data; one test per new pure helper; one PGlite test file per migration.
- Gate: `npm run lint`, `npm run build`, `npm test`, `python scripts/check_security_definer.py`. Update `docs/engineering/api_spec.md` B.9 and `role_features.md` (`-u`) at the end.

## Review Focus

1. **Desk officer spoofing.** A Scientist with no `module_desks` row calls `no_dues_signoff`, `campus_request_decide`, `visitor_check_in` or `safety_incident_close` → refused.
2. **Withdraw someone else's request.** `request_withdraw` on another user's booking or leave → refused; an APPROVED item → refused.
3. **Remind spam.** `request_remind` twice in one day for one item → the second call makes no new notification.
4. **Notice fan-out to the wrong people.** A `DIVISIONS` notice for D1 creates notifications only for D1 staff; Guest / DefaultUser get only `PUBLIC` notices.
5. **Empty states.** No letters, no bookings, no visitors today, no forms: the block hides or shows plain text, never a blank card.

## Dropped or moved

- **Live `.ics` subscription URL** (copy / revoke): no HTTP endpoint exists to serve `calendar_tokens`. This plan ships a **Download .ics** button (client builds the file from `my_day`). The live feed moves to Phase 7 with the on-prem host (WP-8).
- **RAG indexing of notices and forms:** needs the RAG host. Moved to Phase 7, same as minutes.
- **JOINING / TRANSFER checklists:** no owner has defined the steps. Only EXIT no-dues ships. Listed for later.

## Needs an owner decision (not in this plan)

- **Hindi letterhead.** `@react-pdf/renderer` does not shape Devanagari correctly. Option: the institute supplies a bilingual letterhead PNG and the PDF places it as an image. Until then the header is English text.
- **Who holds each desk.** Library, Stores, Accounts, IT, Hostel, Gate and Safety officers must be added as `module_desks` rows by an admin before go-live.

---

## Part A — Common Desk shell, My day, My requests, Notices (`CD0`–`CD2`, `CD4`)

### Task A1: Wider `my_day` and `.ics` download

**Files:**
- Create: `supabase/migrations/20261205000001_my_day_wider.sql`
- Create: `src/lib/home/ics.ts` + `ics.test.ts`
- Modify: `src/components/home/common/MyDayBlock.tsx`, its API call
- Test: `scripts/db/commonDeskDay.db.test.ts`

**Interfaces:**
- Produces: `my_day(p_from date, p_to date)` gains column `starts_at timestamptz` (NULL when unknown). `DROP FUNCTION` then `CREATE` (return type changes). New `kind` values: `GENERAL_MEETING`, `INSTRUMENT`, `ROOM`, `LEAVE`, `PRIORITY_DUE`.
- Produces: `toIcs(items: MyDayItem[], now: Date): string` in `ics.ts`.

- [ ] **Step 1:** DB test: a user with a general meeting (audience ALL), an APPROVED instrument booking, an APPROVED room booking, an APPROVED project leave and a work priority with `wanted_by` in range sees 5 new rows with the right `kind`. Another user sees none of the private ones.
- [ ] **Step 2:** Run `npx vitest run scripts/db/commonDeskDay.db.test.ts` → FAIL.
- [ ] **Step 3:** Write the migration. Each new branch filters to the caller (`requested_by` / `booked_by` / applicant = `auth.uid()`; general meetings by `notice_matches_caller(audience)`; priorities where the caller is the assignee). Read each table's column names in the stage 2–5 migrations before writing the branch.
- [ ] **Step 4:** Unit test `toIcs`: one all-day item gives `DTSTART;VALUE=DATE:20261205`; one timed item gives `DTSTART:20261205T043000Z`; output has `BEGIN:VCALENDAR` / `END:VCALENDAR` and CRLF line ends; commas and semicolons in titles are escaped.
- [ ] **Step 5:** Implement `toIcs`. Add a "Download .ics" button to `MyDayBlock` (fetches 30 days). Show `starts_at` time when present.
- [ ] **Step 6:** Run both tests → PASS. Commit `feat(desk): wider My day and .ics download (CD1)`.

### Task A2: Wider `my_requests`, Remind and Withdraw

**Files:**
- Create: `supabase/migrations/20261205000002_my_requests_wider.sql`
- Modify: `src/components/home/common/MyRequestsBlock.tsx`, its API call
- Test: `scripts/db/commonDeskRequests.db.test.ts`

**Interfaces:**
- Produces: `my_requests()` gains columns `subject_type text`, `subject_id uuid`, `can_withdraw boolean`, and new kinds: `leave` (project_leave_requests), `letter` (official_letters), `room` (room_bookings), `instrument` (instrument_bookings), `campus` (campus_requests), `no_dues` (no_dues_clearances), `priority_pushed_back` (work_priorities pushed back to the caller).
- Produces: `request_remind(p_subject_type text, p_subject_id uuid) RETURNS boolean` — true if a notice was sent. Notifies the current holder; dedupe key `remind:<type>:<id>:<ist_today>`.
- Produces: `request_withdraw(p_subject_type text, p_subject_id uuid) RETURNS void` — only the requester, only while PENDING / IN_PROGRESS. Adds `WITHDRAWN` to the status CHECK of `room_bookings`, `instrument_bookings`, `project_leave_requests`, `campus_requests`.

- [ ] **Step 1:** DB tests: (a) the new kinds appear for the requester only; (b) `request_withdraw` by another user → `/Not your request/`; on an APPROVED row → `/can no longer be withdrawn/`; on own PENDING row → status `WITHDRAWN`; (c) `request_remind` twice in one day → one notification row.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Write the migration. `request_remind` finds the holder per type (desk officers from `module_desks`, the approver for leave, the assignee for tickets); if none, it returns false.
- [ ] **Step 4:** UI: each row gets "Remind" (disabled after use, text "Reminded today") and "Withdraw" (only when `can_withdraw`, with a confirm).
- [ ] **Step 5:** Run → PASS. Commit `feat(desk): every request in My requests, with Remind and Withdraw (CD2)`.

### Task A3: Notices reach people, issuer sees counts

**Files:**
- Create: `supabase/migrations/20261205000003_notice_fanout.sql`
- Modify: `src/components/home/common/NoticesBlock.tsx`, `src/components/home/common/DoFirstStrip.tsx`, `src/lib/home/stage3Api.ts`
- Test: `scripts/db/noticeFanout.db.test.ts`

**Interfaces:**
- Produces: AFTER INSERT trigger on `notices` → one `notifications` row per matching staff user (`dedupe_key 'notice:<id>'`). Audience match uses the same rules as `notice_matches_caller`, rewritten as an internal set-returning helper `notice_audience_users(p_audience jsonb) RETURNS SETOF uuid` (SECURITY INVOKER, EXECUTE revoked).
- Produces: `notice_read_counts(p_notice_id uuid) RETURNS TABLE(audience int, read int, acked int)` — issuer, Director or admin only.

- [ ] **Step 1:** DB tests: a D1 `DIVISIONS` notice notifies D1 staff and not D2; a `PUBLIC` notice reaches a DefaultUser; an `ALL` notice does not reach a DefaultUser; `notice_read_counts` by a non-issuer → refused; after one ack, counts are `(n, 1, 1)`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** write the migration.
- [ ] **Step 4:** UI: issuer sees "Read by X of Y" (and "Acknowledged by Z" when `must_ack`) under each own notice. `DoFirstStrip` lists unacked `must_ack` notices. Show `NoticesBlock` to Guest / DefaultUser (they see only PUBLIC).
- [ ] **Step 5:** Run → PASS. Commit `feat(desk): notices notify their audience; issuer read counts (CD4)`.

### Task A4: Shell button and conditional desk blocks

**Files:**
- Modify: `src/components/layout/Layout.tsx`, `src/components/home/CommonDesk.tsx`
- Create: `src/components/home/common/LettersToAnswerBlock.tsx`, `MyBookingsBlock.tsx`
- Test: `src/components/home/CommonDesk.test.tsx`

- [ ] **Step 1:** Test: CommonDesk hides "Letters to answer" when the user has no open dak letters assigned; shows it with one. Same for "My bookings".
- [ ] **Step 2:** Add a "+ Raise a request" button in the top bar → `/helpdesk/new`. The ⌘K search already covers "Search & ask"; add a visible "Search" button only if none is shown on small screens.
- [ ] **Step 3:** `LettersToAnswerBlock` reads open `dak_letters` assigned to the caller, oldest `due_on` first (uses columns from Task B1 — build B1 first or stub `due_on` as NULL). `MyBookingsBlock` reads the caller's upcoming room and instrument bookings.
- [ ] **Step 4:** Run → PASS. Commit `feat(desk): Raise a request button; letters and bookings blocks (CD0)`.

## Part B — Dak chain, forms, general meetings, safety (`CD8`–`CD10`, `CD16`)

### Task B1: Dak diary chain

**Files:**
- Create: `supabase/migrations/20261205000004_dak_chain.sql`
- Modify: `src/lib/home/stage5Api.ts`, `src/pages/desk/OperationsDesk.tsx`
- Test: `scripts/db/dakChain.db.test.ts`

**Interfaces:**
- Produces: `dak_letters` gains `diary_no text UNIQUE` (`'IN/2026/0001'` / `'OUT/2026/0001'`, per direction and calendar year, from a `dak_counters(direction, year, last_no)` table locked FOR UPDATE), `reply_to uuid REFERENCES dak_letters(id)`, `due_on date`, `entity_type text`, `entity_id text`. `dak_no` stays as the sender's own reference (made nullable).
- Produces: table `correspondence_events(id, dak_id, from_user, to_user, action text CHECK IN ('LOGGED','FORWARDED','NOTED','REPLIED','CLOSED'), note, at)`.
- Produces: `dak_letter_log(...)` gains `p_due_on date DEFAULT NULL, p_reply_to uuid DEFAULT NULL`; `dak_letter_forward(p_id uuid, p_to uuid, p_note text)`; replying with OUTWARD + `reply_to` closes the inward letter.

- [ ] **Step 1:** DB tests: two INWARD logs in 2026 get `IN/2026/0001` and `0002`; forward by a non-holder → refused; forward notifies the new holder and writes an event; an OUTWARD reply sets the inward letter to CLOSED.
- [ ] **Step 2–3:** FAIL, then migration.
- [ ] **Step 4:** UI: diary number column, due date, Forward, "Reply" (pre-fills OUTWARD with `reply_to`), and an event trail under each letter.
- [ ] **Step 5:** PASS. Commit `feat(desk): dak diary numbers, routing chain and replies (CD8)`.

### Task B2: Forms repository

**Files:**
- Create: `supabase/migrations/20261205000005_forms_versions.sql`
- Modify: `src/lib/home/stage5Api.ts`; create `src/components/home/common/FormsShelfBlock.tsx` (or a `/forms` section on `/desk`)
- Test: `scripts/db/formsShelf.db.test.ts`

**Interfaces:**
- Produces: `forms_shelf` gains `document_id uuid REFERENCES documents(id)`, `version int DEFAULT 1`, `owner_desk text`, `valid_from date`, `superseded_by text REFERENCES forms_shelf(key)`.
- Produces: `form_publish(p_key text, p_title text, p_category text, p_document_id uuid, p_owner_desk text)` — admin or the `owner_desk` officer; a new version of an existing key keeps the old row as `<key>@v<n>`, marks it inactive and `superseded_by`.

- [ ] **Step 1:** DB test: publish v2 of `LEAVE_APP` → active row has `version 2`, the old one is inactive and points to it; a Scientist → refused.
- [ ] **Step 2–3:** FAIL, then migration. Upload uses the existing `src/lib/documents/registry.ts`.
- [ ] **Step 4:** UI: forms list grouped by category with a Download button; admins see "Publish new version".
- [ ] **Step 5:** PASS. Commit `feat(desk): versioned downloadable forms (CD9)`.

### Task B3: General meetings UI

**Files:**
- Create: `supabase/migrations/20261205000006_general_meeting_rsvp.sql`
- Create: `src/lib/desk/generalMeetingsApi.ts`, `src/pages/GeneralMeetings.tsx` (`/meetings`)
- Modify: `src/App.tsx`, `src/constants/access.ts`, `Sidebar.tsx` `NAV_SECTIONS`
- Test: `scripts/db/generalMeetings.db.test.ts`

**Interfaces:**
- Produces: `general_meetings` gains `starts_at` use and `room_booking_id uuid`. Table `general_meeting_rsvps(meeting_id, user_id, reply CHECK IN ('YES','NO','MAYBE'), at)`. RPCs `general_meeting_rsvp(p_id, p_reply)` (audience only), `general_meeting_cancel(p_id)` (creator or Director). `general_meeting_schedule` gains `p_starts_at timestamptz DEFAULT NULL`, `p_room_id uuid DEFAULT NULL` — books the room through the existing `room_book` in the same call and raises on a clash.
- Busy check: reuse `room_bookings` for the room; for people, show invitees' count of `my_day` items is out of scope — show only room clashes.

- [ ] **Step 1:** DB tests: RSVP by a user outside the audience → refused; schedule with a clashing room → refused and no meeting row; cancel by a stranger → refused.
- [ ] **Step 2–3:** FAIL, then migration.
- [ ] **Step 4:** Page: list (upcoming / past), schedule form for allowed roles, RSVP buttons, reply counts for the creator. Notify the audience on schedule (reuse `notice_audience_users` from A3).
- [ ] **Step 5:** PASS; `routeLinks.test.ts` and `accessScope` tests green. Commit `feat(desk): general meetings with RSVP and room booking (CD10)`.

### Task B4: Safety close-out

**Files:**
- Create: `supabase/migrations/20261205000007_safety_closeout.sql`
- Modify: `src/lib/home/stage5Api.ts`, `src/pages/desk/OperationsDesk.tsx`, `src/components/home/common/PeopleBlock.tsx`
- Test: `scripts/db/safetyCloseout.db.test.ts`

**Interfaces:**
- Produces: `module_desks.desk` CHECK widened to `('rooms','hospitality','safety','library','stores','accounts','it','hostel','gate','campus')` (one migration owns this; C1–C3 reuse it).
- Produces: `safety_incidents` gains `photo_document_id uuid`, `equipment_id`, `mitigation text`, `closed_by uuid`, `closed_at`. `safety_incident_report` gains `p_photo_document_id uuid DEFAULT NULL` (must be the caller's own document) and `p_equipment_id DEFAULT NULL` (also inserts an `equipment_faults` row); it notifies every `safety` desk officer and the division HoD. `safety_incident_update(p_id, p_status, p_mitigation)` — safety officer or admin; CLOSED needs a mitigation text.
- Emergency contacts: `PeopleBlock` lists `safety` and `gate` desk officers with their phone from `staff`.

- [ ] **Step 1:** DB tests: a report notifies the safety officer; a Scientist calling `safety_incident_update` → refused; CLOSED without mitigation → refused; photo owned by someone else → refused.
- [ ] **Step 2–5:** FAIL, migration, UI (photo upload, mitigate / close buttons for officers), PASS. Commit `feat(desk): safety photos, officer alerts and close-out (CD16)`.

## Part C — No-dues, campus, visitors, letterhead (`CD12`, `CD14`, `CD15`, `CD17`)

### Task C1: Letterhead PDF (do first in Part C; C2 and C4 use it)

**Files:**
- Create: `src/lib/pdf/letterhead.tsx` + `letterhead.test.ts`
- Modify: `src/pages/desk/OperationsDesk.tsx` (official letters), `NoticesBlock.tsx` (notice / office order PDF), `src/lib/committees/minutesPdf.tsx` (use the shared header)

**Interfaces:**
- Produces: `<Letterhead recordNo={string} date={string} verifyCode={string | null}>{children}</Letterhead>` — `@react-pdf` `Page` with institute name, record number, date, children, signature block and a QR to `verifyUrl(code)` (reuse from `minutesPdf.tsx`; move `verifyUrl` here and re-export).

- [ ] **Step 1:** Test: `verifyUrl('ABC')` still returns the same URL as before; a letterhead with `verifyCode = null` renders no QR (shallow render of the element tree).
- [ ] **Step 2:** Build the component. Replace every `window.print()` in `OperationsDesk.tsx` with a "Download PDF" button. Add "PDF" to issued notices.
- [ ] **Step 3:** `grep -rn "window.print" src` → no hits. Commit `feat(desk): one letterhead PDF for letters, notices and minutes (CD14)`.

### Task C2: Multi-desk EXIT no-dues

**Files:**
- Create: `supabase/migrations/20261205000008_no_dues_desks.sql`
- Create: `src/lib/desk/noDuesApi.ts`, `src/components/desk/NoDuesQueue.tsx`; modify `/depth` request card
- Test: `scripts/db/noDues.db.test.ts`

**Interfaces:**
- Produces: `no_dues_clearances` gains `hostel_ok`, `division_ok` booleans, `purpose text DEFAULT 'EXIT'`, `cleared_at`, `certificate_code text`. `no_dues_signoff(p_clearance_id, p_desk)` is **replaced**: caller must be the officer of that desk (`caller_is_desk_officer(lower(p_desk))`), or for `DIVISION` the applicant's HoD; signing writes a `signatures` row. When all six are true: status CLEARED, `certificate_code` from the existing signature code, applicant notified.
- Produces: `no_dues_queue(p_desk text)` — open clearances still waiting on that desk (officer only).

- [ ] **Step 1:** DB tests: an HoD with no library desk row signing LIBRARY → refused (this is the current hole); each officer signs their desk; after the sixth, status CLEARED and a code is set; a second `no_dues_request` while one is IN_PROGRESS → refused.
- [ ] **Step 2–3:** FAIL, migration.
- [ ] **Step 4:** UI: officers see "No-dues queue" on `/desk` with Sign off; the applicant sees the six ticks and, when CLEARED, "Download certificate" (Letterhead from C1).
- [ ] **Step 5:** PASS. Commit `feat(desk): six-desk no-dues with officer sign-off and certificate (CD12)`.

### Task C3: Campus requests

**Files:**
- Create: `supabase/migrations/20261205000009_campus_decide.sql`
- Create: `src/lib/desk/campusApi.ts`, `src/components/desk/CampusRequestForm.tsx`, `CampusQueue.tsx`
- Test: `scripts/db/campusRequests.db.test.ts`

**Interfaces:**
- Produces: `campus_request_create` validates `p_needed_on >= ist_today()`. `campus_request_decide(p_id, p_status, p_note)` — `campus` desk officer or admin; notifies the requester. Requests appear in `my_requests` (A2).

- [ ] **Step 1:** DB tests: past date → refused; decide by a Scientist → refused; decide by the officer → APPROVED and one notification.
- [ ] **Step 2–5:** FAIL, migration, UI (form reachable from "Raise a request" and the forms shelf; queue on `/desk`), PASS. Commit `feat(desk): campus requests with an officer queue (CD15)`.

### Task C4: Visitors

**Files:**
- Create: `supabase/migrations/20261205000010_visitors.sql`
- Create: `src/lib/desk/visitorsApi.ts`, `src/components/desk/VisitorsDesk.tsx`
- Test: `scripts/db/visitors.db.test.ts`

**Interfaces:**
- Produces: table `visitors(id, host_user_id, name, organisation, purpose, expected_on date, status CHECK IN ('EXPECTED','IN','OUT','CANCELLED'), checked_in_at, checked_out_at, created_at)`. RLS: host reads own; `gate` officers and admins read all. **No phone or ID number stored.**
- Produces: `visitor_register(p_name, p_org, p_purpose, p_expected_on)` (any verified staff, as host); `visitor_check_in(p_id)` / `visitor_check_out(p_id)` (`gate` officer only; check-in notifies the host); `visitor_cancel(p_id)` (host, only while EXPECTED).

- [ ] **Step 1:** DB tests: a Scientist cannot check in; check-out before check-in → refused; another staff member cannot read the host's visitors.
- [ ] **Step 2–5:** FAIL, migration, UI (host: "Expect a visitor" in "Raise a request"; gate: today's list with In / Out), PASS. Commit `feat(desk): visitor pre-registration and gate check-in (CD17)`.

## Final gate

- [ ] `npm run lint`, `npm run build`, `npm test`, `python scripts/check_security_definer.py` — all green.
- [ ] `npx vitest run src/roleFeatures.test.ts -u`; update `docs/engineering/api_spec.md` B.9 with every new RPC.
- [ ] Walk the exit gate: from the Common Desk or `/desk`, reach and finish each of CD0–CD4, CD8–CD10, CD12, CD14–CD17.
