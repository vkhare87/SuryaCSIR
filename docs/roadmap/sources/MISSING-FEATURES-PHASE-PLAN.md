# Phase-Wise Recovery & Completion Plan for Earlier Missing Features

_Created 2026-11-26. Indexed from [`../ROADMAP.md`](../ROADMAP.md) and companion to [`../EXECUTION-PLAN.md`](../EXECUTION-PLAN.md). Preserves all original item IDs (`WP-*`, `CM*`, `SH*`, `HH*`, `DH*`, `ST*`, `PJ*`, `TS*`, `CD*`, `EA*`–`EG*`, `R1`–`R5`, `A1`–`F7`, `P1`–`P10`)._

---

## 1. Audit Summary — Planned Activities & Why Earlier Features Are Still Missing

### 1.1 Planned Activity Streams in SURYA
1. **Master Execution Backlog ([`EXECUTION-PLAN.md`](../EXECUTION-PLAN.md) & [`NEXT-STEPS-2026-11-22.md`](../../history/plans/NEXT-STEPS-2026-11-22.md)):**
   - Stages `0`–`6` and Stage `7` items `7.2`–`7.4` are marked `[x]`.
   - Explicitly open (`[ ]`): **Stage `7.1`** (`P10` 25–50 real-document RAG citation gold set), **Stage `7.5`** (`WP-8`/`WP-9`/`WP-10` GPU Ollama host, observability, rehearsed backup/restore drill, lazy per-domain `DataContext` loading, enforced admin TOTP), **Stage `8.1`–`8.4`** (CPS/AMS/eHRMS feeds, SMTP digest, Intelligence Phases 2–4, Universal Search, Multi-Lab `lab_code`, Record Spine ELN/FAIR, CSIR Federation), and **Deferred Triggered Items** (`P8`, `A4`, `A5`/`A3`, `D6`, `CD13`/`E6`, self-hosted GoTrue).
2. **Operating Model & UX Modernization Plans ([`SURYA-OPERATING-MODEL-OVERHAUL-PLAN.md`](../SURYA-OPERATING-MODEL-OVERHAUL-PLAN.md), [`UX-ANALYTICS-IMPLEMENTATION-PLAN.md`](../UX-ANALYTICS-IMPLEMENTATION-PLAN.md)):**
   - Operating Model Phase 1 (`contribution_requests`) shipped; Phases 2–5 (connected Business-Case lifecycle from pre-proposal *Opportunity* to post-closure *Outcome*, user-configurable workspace cards/saved views, governed metric provenance badges, import diff/rollback receipts) remain largely unbuilt.
3. **21 Source Proposal Briefs (`docs/roadmap/sources/*`) & Early Module Plans (`.planning/`):**
   - Detailed module specifications for Committees (`CM0`–`CM8`), Six Role Homes (`SH*`, `HH*`, `DH*`, `ST*`, `PJ*`, `TS*`), Common Desk (`CD0`–`CD17`), PMS 2026 Guidelines (`PMS-2026-GAP-REVIEW.md`), Feature Ideas (`A1`–`F7`), Enterprise AI-Native (`EA*`–`EG*`, 63 items), and AHEAD+ Intelligence (`R1`–`R5`).

### 1.2 Root-Cause Findings from Codebase vs. Plan Verification
Cross-checking `src/`, `rag/`, and `supabase/migrations/20261121000001`–`20261122000006` against the source plans revealed five concrete gap classes inside earlier `[x]` stages:

1. **Centralized Hub Silos (`/depth` & `/desk`) Instead of Role/Dossier Integration:**
   - `src/pages/depth/RoleDepthHub.tsx` (`/depth`) renders disconnected read-only/minimal widgets for `HH5` (`technologies`), `HH6` (`outside_threads`), `TS3` (`equipment_faults`), `CD12` (`no_dues_clearances`), `ST4` (`private_grievances`), `B1`, and `C1` — none wired into `HoDView`, `StudentView`, `TechnicianView`, `CommonDesk`, `StaffAnalytics`, or `Portfolio` (and `RoleDepthHub.tsx` calls `supabase` directly from a page, violating `CLAUDE.md`).
   - `src/pages/desk/OperationsDesk.tsx` (`/desk`) isolates `TS2` (`instrument_bookings`), `PJ2` (`project_leave_requests`), `PJ3` (`official_letters`), `CD8`/`DH5` (`dak_letters`), `CD9` (`forms_shelf`), and `CD16` (`safety_incidents`) instead of surfacing queues in `ProjectStaffView`, `StudentView`, `TechnicianView`, `DirectorView`, and `CommonDesk`.
2. **SQL-Only Tables & RPCs (`migrations/10`–`15`) with Zero Frontend Callers:**
   - Present in Postgres migrations but **never called anywhere in `src/`**: `meeting_schedule`, `meeting_postpone`, `room_booking_decide`, `hospitality_request_create`, `hospitality_request_decide`, `meeting_proceeding_upsert`, `minutes_circulate`, `minutes_comment_add`, `action_item_verify`, `meeting_transcript_save`, `general_meeting_schedule`, `decision_authority`, `decision_record`, `decision_answer`, `director_watch_pin`, `technology_log_step`, `outside_contact_log`, `supervisor_meeting_log`, `no_dues_signoff`, `campus_request_create`, `proposal_rubric_score`, `home_snooze_tomorrow`, `calendar_token_rotate`.
3. **Unbuilt Stage 6.6–6.8 Quick Wins & Governance Items:**
   - Completely absent from both SQL and UI (or toy stubs): `E1` Ask SURYA Decision-Brief PDF export, `E5` related-question chips & confidence badge, `F1` Import History & Diff UI on `/data`, `F2` Bulk edit & fuzzy duplicate check, `C5` Patent annuity/renewal tracker, true `B1` Expertise × Division heatmap (current helper only counts total staff per division), `A2` Portfolio risk scatter, `D3` Module audit export packs, `F3` Record-level dossier audit tab, `D4a` Helpdesk SLA aging buckets, `B5` Public staff profile route, and `WP-6 K` Calendar list view.
4. **Live Wiring Bugs in Shipped Stage 2–5 Flows:**
   - Broken `/committees/meetings/<id>` links in `agenda_circulate` notifications and `MeetingLivePanel.tsx` (`App.tsx` route is `/committees/:id/meetings/:meetId`).
   - `my_decisions()` filters `room_bookings` and `hospitality_requests` on `status = 'PENDING'` while both tables constrain `status` to `'REQUESTED'` (bookings never appear for approval).
   - `HoDView.tsx` calls `runDecisionPrecheck(item.kind, {})` with `{}` so every pre-check displays `"…not connected yet"`.
   - `DH3` delegation functions (`decision_authority`, `decision_record`) are never invoked by any module approval RPC, and `my_decisions()` ignores `delegation_rules`.
   - `TicketForm.tsx` drops One-Door `request_key`, `is_confidential`, and `against_user_id`.
5. **PMS 2026 Guideline Edge Gaps (`PMS-2026-GAP-REVIEW.md`):**
   - `ReportNew.tsx` blocks creating a `DRAFT` after May 15, preventing Director condonation (`pms_condone_delay`) for scientists who had not yet opened a draft; `Part1Panel` is absent from `ReportWizard.tsx`; `ReportView.tsx` and `ReportPDF.tsx` omit 2026 `pms_panel_scores` / `ec_action` fields after disclosure; `p_signed_scan_path` is hardcoded `null`; `AnnexureUpload.tsx` lacks a file-size cap; grievance workflow lacks EC/Empowered observation slots and `mala-fide` recording.

---

## 2. Phase Roadmap & Dependencies

```mermaid
flowchart LR
  P1["Phase 1: Wiring Fixes & PMS 2026 Closure"]
  P2["Phase 2: Quick Wins, Analytics & Governance"]
  P3["Phase 3: Committee Module (CM0–CM8)"]
  P4["Phase 4: Common Desk & De-Hubbing (CD*)"]
  P5["Phase 5: Scientist, Student, ProjStaff & Tech Homes"]
  P6["Phase 6: HoD & Director Executive Depth"]
  P7["Phase 7: Enterprise Depth, AI Layer & Prod Gate"]
  P8["Phase 8: External Feeds & Multi-Lab Spine"]

  P1 --> P2
  P1 --> P3
  P1 --> P4
  P2 --> P5
  P4 --> P5
  P3 --> P6
  P4 --> P6
  P5 --> P6
  P6 --> P7
  P7 --> P8
```

| Phase | Focus | Key Original IDs Closed | Effort |
|---|---|---|---|
| **Phase 1** | Wiring Bugfixes, Security & PMS 2026 Compliance Closure | `CM1`–`CM2` bugs, `HH3`, `DH3`, `CD3`, `CD6`, `PMS-2026` gaps | `M` (~3–4 days) |
| **Phase 2** | Earlier Quick Wins, Connected Analytics & Governance Surfaces | `E1`, `E5`, `F1`, `F2`, `F3`, `C5`, `B1`, `C1`, `A2`, `C3`, `D2`, `D3`, `D4a`, `B5`, `WP-6 K`, `M`, `N/O` | `M–L` (~1 week) |
| **Phase 3** | Committee Module End-to-End Governance | `CM0`–`CM8`, `D5` | `L–XL` (~1.5–2 weeks) |
| **Phase 4** | Common Desk Completion & Operations De-Hubbing | `CD0`–`CD4`, `CD8`–`CD10`, `CD12`, `CD14`–`CD17` | `L` (~1–1.5 weeks) |
| **Phase 5** | Operational Role Homes: Scientist, Student, Project Staff & Tech | `SH1`–`SH5`, `ST1`–`ST4`, `PJ1`–`PJ4`, `TS1`–`TS5` | `L–XL` (~1.5–2 weeks) |
| **Phase 6** | Leadership Homes: HoD & Director Delegation/Briefing/Planning | `HH1`–`HH8`, `DH1`–`DH5`, `DH7`–`DH9`, `DH13` | `L–XL` (~1.5–2 weeks) |
| **Phase 7** | Enterprise Rules Depth, Semantic AI Layer & Production Gate | `7.1`, `7.5`, `R1`/`R2`/`R4`, `EH2`, `EP8`, `EP11`, `ES5`, `EA2`, `EA5`, `EI7`, `F6`, `OM Phase 2` | `XL` (~2–3 weeks) |
| **Phase 8** | External Institute Feeds & Multi-Lab Record Spine | `8.1`–`8.4`, `SH6`, `DH6`, `DH10`–`DH12`, `CD5`/`CD7`/`CD11`, `D1`, `WP-16`–`WP-19` | `XL` (external-gated) |

---

## 3. Detailed Phase-by-Phase Execution Plan

### Phase 1 — Critical Wiring Fixes, Security Guards & PMS 2026 Closure (`Effort: M`)
*Goal: Make every already-shipped table, RPC, and workflow behave truthfully end-to-end before adding new UI surfaces.*

- [ ] **1.1 Fix Committee & Decision Queue Wiring Bugs (`CM1`, `CM2`, `HH3`, `CD6`):**
  - Fix `/committees/meetings/<id>` URLs in `agenda_circulate` (new SQL migration) and `src/components/committees/MeetingLivePanel.tsx` to `/committees/<committeeId>/meetings/<meetId>`.
  - Fix `my_decisions()` in SQL so `room_bookings` and `hospitality_requests` match `status = 'REQUESTED'` (not `'PENDING'`).
  - Wire real entity context into `runDecisionPrecheck()` in `src/pages/dashboards/HoDView.tsx` and build requester answer UI calling `decision_answer()`.
  - Filter `WaitingOnMeBlock.tsx` against `claimedKeys` (`CD6`) and move direct `supabase` calls out of `RoleDepthHub.tsx` into `src/lib/` / `DataContext`.
  - Wire `HomeContext.snoozeTomorrow` and `ScientistView` quick-wins to `home_snooze_tomorrow()` RPC instead of browser-only `localStorage`.
- [ ] **1.2 Enforce Director Delegation Dial in Module RPCs (`DH3`):**
  - Wire `decision_authority()` and `decision_record()` into approval RPCs for `project_reports`, `project_leave_decide`, `proposals`, `project_change_requests`, and `recruitment`, with self-approval prevention and acting-head fallback; filter `my_decisions()` by active `delegation_rules`.
- [ ] **1.3 Fix One-Door Confidential & Routing Payload (`CD3`, `ST4`):**
  - Load `request_catalog` in `TicketForm.tsx`, redirect module-backed requests (`leave`, `letter`, `booking`) to their native flows, and pass `request_key`, `is_confidential`, and `against_user_id` into `helpdesk_create_ticket`; tighten `private_grievances` RLS when a supervisor also holds an admin/Director role.
- [ ] **1.4 Close Remaining PMS 2026 Compliance Gaps (`PMS-2026-GAP-REVIEW.md`):**
  - Allow late `DRAFT` creation in `ReportNew.tsx` when condonation is requested/granted (`P0 #4b`).
  - Embed `Part1Panel` as Step 1 inside `ReportWizard.tsx`; render `pms_panel_scores` and `ec_action` (`CONCUR`/`UPGRADE`/`DOWNGRADE`) in `ReportView.tsx` and `ReportPDF.tsx` once disclosed (`P0 #3b`, `P1`).
  - Add file-size guard on `AnnexureUpload.tsx` and signed Part III / Part IV scan upload UI (`p_signed_scan_path`).
  - Enforce `Director` role check on Empowered Committee Chairman, support external/sister-lab EC evaluators, and add EC/Empowered comment + GRC `mala_fide` finding fields on `pms_representations` (`Grievance.tsx`).
  - Tighten `SELECT` policies on `pms_pen_picture_items` and committee membership tables where overly broad (`P0 #2`).

**Phase 1 Exit Gate:** All broken deep-links, pre-checks, delegation bounds, One-Door confidential tickets, and PMS 2026 compliance rules pass unit + PGlite RLS/RPC suites (`npm test`, `npm run build`, `check_security_definer.py`).

---

### Phase 2 — Earlier Quick Wins, Connected Analytics & Governance Surfaces (`Effort: M–L`)
*Goal: Deliver all Stage 6.6–6.8 and UX Modernization items that were left unbuilt, stubbed, or SQL-only.*

- [ ] **2.1 Ask SURYA Quick Wins (`E1`, `E5`):**
  - Add one-click **Decision-Brief PDF** export (`@react-pdf/renderer`) on `AskSurya.tsx` including question, grounded answer, mode badge, timestamp, and cited document/page provenance (`E1`).
  - Render deterministic **confidence / grounding indicator** (citation coverage + route match) and **related follow-up question chips** on `/ask` answers (`E5`).
- [ ] **2.2 Data Operations: Import History, Diff, Preview & Bulk Edit (`F1`, `F2`, `F4`, `M`):**
  - Add **Import History & Receipt** tab on `DataManagement.tsx` surfacing `import_events` (rows added/updated/failed, division fan-out, uploader) plus pre-commit 5-row inline preview & downloadable templates (`F1`, `M`).
  - Extend `DataHealthDigest` with per-division completeness & freshness scorecards (`F4`).
  - Add selection-mode **Bulk Edit** RPC/UI in `EntityRecordsPanel` and fuzzy name/email duplicate warnings in `ImportFlow.tsx` (`F2`).
- [ ] **2.3 Portfolio, Proposals, IP & Expertise Surfaces (`C1`, `A2`, `C3`, `C5`, `B1`, `F5`):**
  - Integrate composite **Project Health Score** (`C1`) into `Portfolio.tsx` and `DirectorView.tsx`; add **Portfolio Risk Scatter** (sanctioned vs. utilised vs. duration bubble chart + sponsor/division concentration) to `ProjectsAnalytics.tsx` (`A2`).
  - Wire `proposal_evaluations` + `proposal_rubric_score` into `ProposalDetail.tsx` with weighted criteria scoring and multi-evaluator comparison table (`C3`).
  - Create `patent_annuities` migration + **Patent Annuity & Renewal Tracker** UI with 90/60/30-day fee alerts on `Intelligence.tsx` IP tab (`C5`).
  - Replace the headcount stub in `stage6.ts` with a real **Topic × Division Expertise Coverage Heatmap** (`expertise_terms` / `Expertise` × `Division`) on `DivisionsAnalytics.tsx` and `Intelligence.tsx` (`B1`), plus shared CSV/PDF export (`F5`).
- [ ] **2.4 Governance, SLA, Versioning, Dossier History & Analytics Consistency (`D2`, `D3`, `D4a`, `F3`, `B5`, `WP-6 K`, `N/O`, `UX Phase 2/5`):**
  - Surface `documents.version` & `supersedes` upload/history chain in `DocumentPanel` (`D2`).
  - Embed a **Record Change History** filter/tab (`audit_log` + `entity_timeline`) on `StaffDetail`, `ProjectDetail`, `CommitteeDetail`, and `InstrumentDetail` (`F3` / `EA3`), and add module **Audit Export Packs** (CSV/PDF) on `AuditLog.tsx` (`D3`).
  - Add category `sla_due_at` migration + **Helpdesk SLA Aging Strip** (`<24h / 1–3d / 3–7d / >7d`) on `TicketList.tsx` & `helpdesk/Analytics.tsx` (`D4a`); default `TicketList` and Committee Kanban to **Mine** (`N/O`).
  - Build accessible **Calendar List View** toggle (`day | week | month | list`) on `Calendar.tsx` (`WP-6 K`) and opt-in read-only **Public Staff Profile** view (`B5`).
  - Fix sibling-chart cross-filtering (`applyChartFilter`) across `PhDAnalytics`, `FacilitiesAnalytics`, `RecruitmentAnalytics`, `DivisionsAnalytics`, and `committees/Analytics`, and add synchronized filtered `DataTable` + export to `StaffAnalytics` and `ProjectsAnalytics`.

**Phase 2 Exit Gate:** Every `WP-1`, `WP-11`–`14`, and `UX Phase 2/5` item has working UI + SQL backing; zero unreferenced tables/RPCs from `20261121000015` remain.

---

### Phase 3 — Committee Module End-to-End Completion (`CM0`–`CM8`) (`Effort: L–XL`)
*Goal: Finish replacing the physical minutes book with the complete statutory CSIR committee workflow specified in [`COMMITTEE-MODULE-PLAN.md`](../../history/plans/COMMITTEE-MODULE-PLAN.md).*

- [ ] **3.1 Constitution, Terms, Seats & Confidentiality (`CM0`):**
  - Ship SQL RPCs `committee_constitute`, `committee_reconstitute`, `committee_member_change`, and `committee_dissolve`.
  - Upgrade `CommitteeFormModal` and `CommitteeDetail.tsx` to the 6-tab layout (`Overview · Members & terms · Meetings · Tasks · Minutes book · Timeline`) with term dates, constitution order PDF, external members (`external_members`), seat-based permissions (`committee_seat`), and strict hiding of `DRAFT` `minutes_versions` until `ISSUED`.
- [ ] **3.2 Scheduling, Rooms Calendar, Notice/Agenda PDF & Live Meeting (`CM1`–`CM3`):**
  - Wire `MeetingFormModal` to `meeting_schedule`, `room_book`, and `hospitality_request_create`; add `meeting_postpone` UI and a day/week calendar grid on `/rooms`.
  - Add `meeting_issue_notice`, numbered Notice/Agenda PDF with SHA-256 hash, auto-standing items (*Confirm minutes of N−1*, *Action Taken Report*), pending-business picker (due project reviews/proposals/changes), member agenda proposals, and `meeting_rsvp`.
  - Add the 10-stage progress strip (`PLANNED → … → CONFIRMED`), serial `meeting_no` assignment, external-member attendance, inline COI status, and per-item live proceedings editor (`meeting_proceeding_upsert`) on `MeetingDetail.tsx`.
- [ ] **3.3 Versioned Minutes, QR-Signed PDFs, Verified ATR, Transcripts & Monitor (`CM4`–`CM8`):**
  - Replace legacy `MinutesEditor` (removing client-side `unlock_meeting_minutes`) with a full `minutes_versions` markdown editor supporting `minutes_circulate`, `minutes_comment_add`, `minutes_resolve_comment`, Chair-only `minutes_approve`, `minutes_issue`, `minutes_confirm` (at meeting `N+1`), `minutes_corrigendum`, and DB immutability trigger after signing (`CM4`).
  - Upgrade `CM5` signatures with password re-entry on `ATTEST`, `SCAN` upload (`signature_attach_scan`), `sign_policy` enforcement (`CHAIR_SECRETARY` / `ALL_PRESENT`), and `@react-pdf/renderer` signed PDF generation embedding QR + verification hash checkable at `/verify/:code`.
  - Wire `action_item_verify`, `action_item_updates` progress/evidence log, cross-committee `/committees/tasks` view, auto-ATR carry-forward, and `committees_sweep()` reminders (`CM6` + `D5`).
  - Build `MeetingDetail` transcript upload UI (`meeting_transcript_save`) + grounded AI *"Draft minutes from transcript"* citing `[lines a–b]` (`CM7`).
  - Build `/committees/monitor` (*In order / Watch / Lapsing* cadence, quorum rate, minutes turnaround vs `csir_rule`, member seat load), **Bound Digital Minutes Book** single-PDF export, and confidentiality-scoped RAG indexing of issued minutes (`CM8`).

**Phase 3 Exit Gate:** Full lifecycle test (constitute → book room → circulate agenda PDF → quorum & live proceedings → circulate/comment/sign minutes PDF with QR → verify ATR at N+1 → export Minutes Book) passes end-to-end.

---

### Phase 4 — Common Desk Completion & Operations De-Hubbing (`CD*`) (`Effort: L`)
*Goal: Complete the right-hand Common Desk across all roles and elevate `/desk` & `/depth` workflows into first-class institutional services.*

- [ ] **4.1 Shell, My Day `.ics`, Unified My Requests & Notices (`CD0`–`CD2`, `CD4`):**
  - Add global `+ Raise a request` and `Search & ask` triggers in `Layout.tsx` TopBar; expose public Notices to `Guest`/`DefaultUser`; add conditional `Letters to answer` and `My bookings` blocks to `CommonDesk.tsx` (`CD0`).
  - Expand `my_day()` with time-of-day, `general_meetings`, `instrument_bookings`, `room_bookings`, `project_leave_requests`, and `work_priorities.wanted_by`; wire `.ics` feed copy/revoke UI (`calendar_token_rotate`) on `Calendar.tsx` (`CD1`).
  - Expand `my_requests()` union across leave, official letters, room/instrument bookings, campus requests, no-dues, project reports, and pushed-back priorities; add throttled `Remind` and `Withdraw` actions (`CD2`).
  - Fan out `notices` to `notifications`, index issued notices/orders in `documents` (RAG), surface `must_ack` notices in `Do next`, and show issuer read/ack counts (*"Read by X of Y"*) (`CD4`).
- [ ] **4.2 Dak Diary Chain, Forms Repository, General Meetings & Safety (`CD8`–`CD10`, `CD16`):**
  - Upgrade `dak_letters` with auto-sequenced yearly `diary_no`, `correspondence_events` routing chain, inward↔outward `reply_to`, `due_on`, entity links, and `Letters to answer` on `CommonDesk` (`CD8`).
  - Back `forms_shelf` with downloadable versioned `documents` (`owner_desk`, `valid_from`, `superseded_by`, RAG-indexed) (`CD9`).
  - Build UI for `general_meetings` (`general_meeting_schedule`, invitee RSVP, free/busy slot check, 1-step room booking) (`CD10`).
  - Add safety photo attachment, immediate Safety Officer + HoD notification, mitigation/closure RPC + UI, auto-linked `equipment_faults`, and emergency contacts in `PeopleBlock` (`CD16`).
- [ ] **4.3 Multi-Desk No-Dues Clearance, Campus/Visitor Desk & Official Letterhead PDFs (`CD12`, `CD14`, `CD15`, `CD17`):**
  - Build desk-officer queue & sign-off UI calling `no_dues_signoff` (Library, Stores, Accounts, IT, Hostel, Division Instruments), `JOINING`/`TRANSFER`/`EXIT` checklists, and automatic signed No-Dues Certificate issuance upon final desk sign-off (`CD12`).
  - Wire `campus_request_create`/approval UI for vehicles, guest house suites, and campus utilities (`CD15`), plus a `visitors` pre-registration & gate check-in/out workflow (`CD17`).
  - Replace raw `window.print()` with `@react-pdf/renderer` bilingual CSIR-AMPRI letterhead templates carrying record numbers, signature blocks, and `/verify/:code` QR codes across notices, office orders, certificates, and minutes (`CD14`).

**Phase 4 Exit Gate:** Every Common Desk item (`CD0`–`CD4`, `CD6`, `CD8`–`CD10`, `CD12`, `CD14`–`CD17`) is reachable from the shell/CommonDesk and completes without dead ends.

---

### Phase 5 — Operational Role Homes: Scientist, Student, Project Staff & Technician (`Effort: L–XL`)
*Goal: Replace static summaries and `/depth` silos with rich, role-native daily workspaces for research and technical staff.*

- [ ] **5.1 Scientist Home Completion (`SH1`–`SH5`):**
  - Switch `ScientistView.tsx` `ownProjects` and `supervisedPhDs` from display-name matching to canonical `staff` IDs; enforce strict block ordering and single-primary-CTA rule (`HomeShell` phone progressive disclosure).
  - Compute real unfilled-field counts in `my_report_timers()` + render SVG countdown rings and register in `analytics.CATALOG` (`SH2`).
  - Render visual milestone tracks (`●──●──◐──○` + `Add proof`), `reportEscalationLine()` consequence copy + agenda peer-read nudges (`SH4`), active committee seat actions (`Read agenda · Declare COI · Sign minutes`), and team hiring/extension triggers (`SH5`); extend `can_pin_priority()` to PIs, PhD supervisors, and Technician ROs (`SH3`).
- [ ] **5.2 PhD Student Home (`ST1`–`ST4`):**
  - Switch `StudentView.tsx` to ID-based matching; add `This week`, coursework/conference/instrument-hour counters, *"papers before thesis"* readiness check, and 1-click Bonafide request + Instrument booking (`ST1`).
  - Add `phd_gate_templates`, `fellowship_kind`/`fellowship_end_on`, `student_pace()` RPC, spare-months badge, and 12-month fellowship alert (`ST2`).
  - Build two-sided `supervisor_meetings` UI on `StudentView` & `StaffDetail`/Scientist supervisee view (student logs → supervisor confirms immutable record; 30d/60d gap nudge) (`ST3`), plus confidential grievance review inbox for Academic/Grievance officers (`ST4`).
- [ ] **5.3 Project Staff Home (`PJ1`–`PJ4`):**
  - Embed CSIR §3.3 6/7-year cap clock (`"X years Y months left"`), `My leave` balance (12d paid / 180d maternity / 15d paternity synced with `project_staff_leave` and scoped strictly to the engagement's PI/HoD), and 1-click `@react-pdf/renderer` auto-filled Bonafide/Experience/NOC letters with 2-day signer SLA directly into `ProjectStaffView.tsx` (`PJ1`–`PJ3`).
  - Build `PJ4` Contract-End Decision Ladder (`extension_answers` table + 90/60/30-day PI 1-click `Extend / Do not extend` + HoD escalation, open-post eligibility matcher, and downloadable engagement work record).
- [ ] **5.4 Technical Staff Home (`TS1`–`TS5`):**
  - Replace navigation links in `TechnicianView.tsx` with 5 phone-first inline quick-entry drawers (`used · job done · fault · stock low · logbook photo`) and instrument utilization/calibration badges (`TS1`).
  - Surface `Today's queue` (`instrument_bookings`) directly on `TechnicianView` with `equipment_training` check, *"Certify trained user"*, and 1-tap *"Done & log usage"* → `equipment_usage_log` (`TS2`).
  - Add `equipment_calibration` schedule/alerts, fault `waits_on` status, automatic rebooking/notice for affected `instrument_bookings`, and surface down instruments on `InstrumentDetail` & `HoDView` (`TS3`).
  - Build `TS4` Technician Work & APAR Builder (`tech_jobs`, `apar_tasks`, `apar_work_done`, `my_apar_draft()`, dual Annexure I sign-off, Annexure II output-code export) and `TS5` Contribution Visibility (linking `scientific_outputs`/project reports to logged instrument hours with technician notifications and acknowledgement counts).

**Phase 5 Exit Gate:** Scientist, Student, Project Staff, and Technician users complete 100% of their daily tasks from their own home workspace without visiting `/depth`.

---

### Phase 6 — Executive & Division Leadership Depth: HoD & Director (`Effort: L–XL`)
*Goal: Deliver full decision-support, TRL/industry tracking, signed delegation governance, and 12-month institutional planning on `HoDView` and `DirectorView`.*

- [ ] **6.1 HoD / Division Head Workspace (`HH1`–`HH8`):**
  - Upgrade `HoDView.tsx` `People`, `Instruments`, and `Committees` tiles from static counts into actionable exception lists (contracts ending, vacant posts, scientist overload, down/idle instruments, committee seat actions, before-leave acting-head prompt) and add 2-bar time-vs-money + *"Pin priority to PI"* on division projects (`HH1`, `HH8`).
  - Add inline `Approve`, `Return (with reason)`, `Forward`, and `Approve all (quick)` batch actions on `HoDView` decision rows, and expand `my_decisions()` to cover PMS evaluations, recruitment steps, project leave, instrument bookings, and HoD proposal steps (`HH2`).
  - Enrich `division_report_assemble()` to pull `project_reports`, `pms_report_items`, `technology_events`, and `outside_contacts`, wire `division_report_inputs` (*"N of M inputs in"* + 1-click nudge), and add PDF/deck export (`HH4`).
  - Move **Technologies / TRL Tracker** (`HH5`: create/edit technology, `technology_log_step` with evidence doc, links to `tech_transfers`/IP/projects, backfill from proposals/transfers) and **Outside Collaboration Threads** (`HH6`: create thread, `outside_contact_log`, MoU links, fortnight visit briefs, division-scoped RLS on notes) onto `HoDView` (retiring `RoleDepthHub.tsx` completely).
- [ ] **6.2 Director Cockpit, Signed Delegation Orders & Briefing (`DH1`, `DH2`, `DH4`, `DH5`, `DH7`–`DH9`, `DH13`):**
  - Align `DirectorView.tsx` to the 5-band executive layout (`Top · Briefing · Decide · Money · Ahead · Institute`), wiring `Waiting on your decision` to `my_decisions()` with HoD advice, pre-checks, days waiting, and inline `Approve / Return / Ask`, plus division head queue depth & median answer time (`DH1`).
  - Upgrade `DH2` from mutable rows to immutable signed `delegation_orders` + `delegation_lines` PDF office orders (`CM5`), *Hands-on / Balanced / Hands-off* presets, `delegation_preview` (*"moves N open items"*), `csir_rule` non-delegable floor enforcement, and acting-Director lock.
  - Complete `DH4` oversight: *"Decided in your name"* (`my_delegated_digest`), automatic flag triggers (split purchase, near-cap, <5min rubber-stamp, COI/pre-check warning), configurable random audit sampling, and 7-day `decision_call_back`.
  - Surface `Do first · from CSIR HQ` (`DH5`) on `DirectorView` with countdowns, assign-to-HoD-as-priority, and grounded RAG reply drafts; add `Owed upward` compliance timers (`DH7`).
  - Wire `director_watch_pin` UI across dossiers + build `briefing_matters` nightly sweep and `director_briefing(p_since)` (*Since I last looked / 7d / 14d*) executive narrative (`DH13`).
  - Build `DH9` **12-Month Look-Ahead & People Plan** (upcoming project closures, stage gates, RC/MC dates, retirements, `succession_notes`, *"no successor"* & *"sole expert"* warnings) and `DH8` **Director Hand-over Pack** (compiled institutional state + expiring delegation orders + incoming Director preset prompt).

**Phase 6 Exit Gate:** `RoleDepthHub.tsx` is retired/redirected; `HoDView` and `DirectorView` satisfy all acceptance checks in `HOD-HOME-PLAN.md` and `DIRECTOR-HOME-PLAN.md`.

---

### Phase 7 — Enterprise Rules Depth, Semantic AI Layer & Production Hardening (`Effort: XL`)
*Goal: Close remaining Stage 7 production/RAG gates, Intelligence Phases 2–4, Operating Model Phase 2, and unbuilt `Enterprise Now/Next` registers.*

- [ ] **7.1 Real-Document RAG Gold Set & Eval Gate (`Stage 7.1` / `P10` / `EI6`):**
  - Expand `rag/eval/gold_citations.jsonl` from 14 to 35–50 scientist-verified `{question, expected_citation}` pairs and expand `gold_duplication.jsonl` multi-page overlap labels; wire `run_eval.py` as a release gate.
- [ ] **7.2 Semantic Catalog, Decision Trace, Verified Answers & Embedded Copilot (`INTELLIGENCE-PHASES 2–4` / `R1`, `R2`, `R4`, `EI7`, `EI8`, `EV3`):**
  - Extend `query_log` with decision-trace columns (`route`, `fn_name`, `params`, `doc_nodes`, `refusal_reason`, `catalog_sha`) surfaced in `RagMonitor` (`Phase 2 WP1`).
  - Expand `rag/analytics.py` from 18 to 30+ typed-contract functions covering equipment utilization/AMC horizon, recruitment funnel, cycle-scoped PMS submission aggregates, committee/helpdesk aging, and YoY output/project trends (`Phase 2 WP2–WP4`).
  - Ship `verified_answers` table + `/query` short-circuit + `RagMonitor` *"Promote to verified"* button with freshness stamp (`Phase 3` / `R4` / `EI8`).
  - Ship `AskDrawer` (`"Explain this"` copilot drawer with `{page, metric, filters, currentValue, period}` context envelope) on `DirectorView` & `HoDView` KPI cards (`Phase 4` / `R2` / `EV3`), plus browser OCR intake prefill for Sanction OMs & signed Minutes (`EI7`).
- [ ] **7.3 Enterprise CSIR Registers & Business-Case Lifecycle (`EH2`, `EP8`, `EP11`, `ES5`, `EA2`, `OM Phase 2/3`):**
  - **Permanent Recruitment Case File (`EH2`):** Tie `vacancy_*` drives to `sanctioned_posts` (`EH1`), committee seats, COI declarations (`EP4`), and order attachments in one case dossier.
  - **Project Financial & HR Registers (`EP8`, `EP11`, `ES5`):** Build Laboratory Reserve Fund (`LRF`) register (5% HQ share, 1/3 floor, ceiling guards), Outsourcing & Retired-Expert 6-month engagement register (`EP11`), and Scientist Assessment-Promotion dossier compiler (`ES5`).
  - **Connected Business-Case Portfolio (`OM Phase 2` & `Phase 3`):** Connect pre-proposal *Opportunity intake* (including declined/deferred rationale) → `proposals` → `projects` → `tech_transfers`/outcomes in one traceable view, with user-configurable home card ordering/saved views (`F7`) and typed HR twin columns (`EA2`).
- [ ] **7.4 Performance, Mandatory Admin 2FA & On-Prem Production Gate (`Stage 7.5` / `WP-8`, `WP-9`, `WP-10 F6`, `EA5`, `EA9`):**
  - Refactor `DataContext.tsx` Wave 2 into lazy route/domain-triggered slices and push heavy analytics aggregations into SQL `SECURITY INVOKER` views (`EA5` / `WP-9`).
  - Upgrade `MfaEnrollmentCard` to enforce mandatory TOTP verification challenge (`aal2`) at login for `MasterAdmin`, `SystemAdmin`, `HRAdmin`, and `FinanceAdmin` (`F6` / `EG3`).
  - Complete Windows Server + GPU Ollama host provisioning (`deploy/README.md`), WDAC DLL policy config, structured JSON worker logs + dead-worker health alerting, and execute a rehearsed `pg_dump` + Storage backup & restore drill (`7.5` / `Phase 1b D6`).

**Phase 7 Exit Gate:** `rag/preflight.py --worker --api` and `run_eval.py` pass on GPU host; admin `aal2` TOTP enforced; login network payload drops to Wave-1 core only; backup restore verified.

---

### Phase 8 — External Institute Feeds & Multi-Lab Record Spine (`Effort: XL`, Gated on External Inputs)
*Goal: Connect live institute administrative exports and scale toward the multi-lab CSIR record spine (`Stage 8.1`–`8.4`).*

- [ ] **8.1 Manual Finance Head Baseline + CPS / AMS / eHRMS / PFMS Automated Adapters (`8.1`, `SH6`, `DH6`, `DH10`–`DH12`, `A5`, `A3`):**
  - Ship `budget_heads` manual weekly entry screen for `FinanceAdmin` immediately (`DH10` manual mode), then wire automated parsers for CPS purchase stages (`SH6`, `DH11`), AMS/PFMS monthly expenditure (`A5`, unlocking `A3` Utilisation S-curves), and eHRMS career/leave feeds (`EH6`, `DH6`, `DH12`) as sample files arrive.
- [ ] **8.2 Live Attendance, Substitutes & SMTP Email Digest Worker (`8.2`, `CD5`, `CD7`, `CD11`, `WP-2 D1`):**
  - Connect institute SMTP relay to background worker for daily warning/critical notification digests (`D1`) and circulars (`CD11`), plus eHRMS leave/tour mirror (`CD7`) and pay/claims status (`CD5`).
- [ ] **8.3 Universal Search, Multi-Lab Isolation & Record Spine (`8.4`, `WP-16`–`WP-19`, `EA7`, `EP13`, `EG2`, `EX6`, `EI5`):**
  - **Universal Faceted Search (`WP-16` / `UX Phase 4`):** Dedicated `/search` experience with entity/date/division/project facets, page-level snippet provenance, and point-in-time recall, plus MCP read-only tool interface (`EI5`).
  - **Multi-Lab Architecture (`WP-17` / `EA7`):** Approved design spec → `labs` registry + `lab_code` (`DEFAULT 'AMPRI'`) across domain tables and RLS policies + Director/HQ cross-lab views.
  - **Full Record Spine & CSIR Federation (`WP-18`, `WP-19`):** Research Data Register with 18-month moratorium (`EP13`), Digital Lab Notebook (ELN), Sample/Material Registry, creation-time classification & retention/disposal schedules (`EG2`), expiring watermarked external sharing, PFMS/CAG auditor packs, and federated CSIR network expertise directory (`EX6`).

---

## 4. Standing Execution & Verification Rules (Every Phase)
1. **Database changes:** Append-only timestamped migrations (`supabase/migrations/YYYYMMDDHHMMSS_<name>.sql`) after `20261122000006`; RLS enabled on every table; explicit grants; `SECURITY DEFINER` functions pin `search_path` and open with an explicit role/caller guard (`python scripts/check_security_definer.py`).
2. **Frontend discipline:** Pages read data via contexts / `src/lib/*` wrappers (never raw `supabase` in pages); workflow transitions via RPCs only; semantic Tailwind tokens from `DESIGN.md` (`0` design-debt warnings); `useMemo` on all derived page collections.
3. **Mandatory Phase Gate:**
   - `npm run lint` (`0` errors, `0` design-token warnings)
   - `node scripts/update-design-debt.mjs`
   - `npm run build` (`tsc -b && vite build`)
   - `npm test` (unit + PGlite DB/RLS tests + `roleFeatures.test.ts`)
   - `python scripts/check_security_definer.py`
   - `.venv/Scripts/python.exe -m pytest` in `rag/` and `ingest/` (when Python touched)
   - Sync `docs/engineering/{FEATURES,access_matrix,database_design,api_spec,system_design}.md`.
