# SURYA — System Design

_Runtime behaviour: request flows, workflows, state machines, deployment, failure recovery,
and scaling. Structural decomposition lives in
[architecture_addendum.md](architecture_addendum.md); interfaces in
[api_spec.md](api_spec.md); schema in [database_design.md](database_design.md).
Current as of 2026-11-21._

---

## 1. System overview

```mermaid
graph TB
  U(["Staff member<br/>browser"])

  subgraph Static["Static assets"]
    SPA["SURYA SPA<br/>React 19 · HashRouter<br/>lazy route chunks"]
  end

  subgraph Server["Institute server — Windows"]
    NG["nginx<br/>TLS · /rag/ reverse proxy"]
    API["surya-rag-api<br/>uvicorn :8000<br/>anon key only"]
    W["surya-rag-worker<br/>service key"]
    IW["surya-ingest-worker<br/>optional · service key"]
    OL["Ollama :11434<br/>LLM + vision OCR"]
  end

  subgraph Cloud["Supabase — hosted"]
    GT["GoTrue Auth"]
    PG[("PostgreSQL 17<br/>121 tables · 8 views · RLS<br/>310 functions")]
    ST["Storage (7 buckets)<br/>documents · annexures · signatures<br/>proposal-documents · committee-docs<br/>project-documents · awp-pdfs"]
  end

  subgraph Ext["External"]
    FS["Watched folder<br/>per-division"]
    MB["IMAP mailbox"]
    IR["IRINS / Vidwan"]
  end

  U --> NG
  NG --> SPA
  NG -->|"/rag/*"| API
  SPA -->|"email + password"| GT
  SPA -->|"PostgREST · RPC<br/>anon key + user JWT"| PG
  SPA -->|"signed URLs"| ST
  SPA -->|"POST /rag/query<br/>Bearer user JWT"| NG
  API -->|"caller JWT<br/>RLS is the gate"| PG
  API --> OL
  W -->|"claim pending · write trees"| PG
  W -->|"download PDFs"| ST
  W --> OL
  IW --> PG
  IW --> ST
  FS --> IW
  MB --> IW
  IR -.->|"scripts/irins/sync.ts"| PG
```

**Trust zones.** The browser is untrusted. `surya-rag-api` is semi-trusted: it handles user
input but holds only the anon key and forwards the caller's JWT, so it cannot read anything
the caller could not. `surya-rag-worker` and `surya-ingest-worker` are trusted: they hold
the service key and bypass RLS, and therefore accept no user input over the network.

---

## 2. Key request flows

### 2.1 Login and role resolution

```mermaid
sequenceDiagram
  actor U as User
  participant SPA
  participant GT as GoTrue
  participant PG as PostgreSQL

  U->>SPA: email + password
  SPA->>GT: signInWithPassword()
  GT-->>SPA: session { access_token JWT }
  SPA->>PG: select user_roles where user_id = auth.uid()
  SPA->>PG: select user_profiles where user_id = auth.uid()
  PG-->>SPA: roles[], active_role, must_change_password
  alt must_change_password
    SPA-->>U: redirect /change-password
  else DefaultUser / Guest
    SPA-->>U: PendingAccessView — request a role
  else
    SPA->>PG: parallel entity fetches (fetchAll, paged 1000)
    PG-->>SPA: RLS-scoped rows
    SPA-->>U: ROLE_ROUTES[active_role] dashboard
  end
```

New sign-ups need no manual provisioning: the `handle_new_auth_user` trigger inserts a
`DefaultUser` row in `user_roles` and a `user_profiles` row on every `auth.users` INSERT.

**Admin 2FA (Phase 7).** After roles resolve, `readAssurance()` reads the session's `aal` and whether a TOTP factor exists. An admin role below `aal2` is sent to `/mfa` (enrol or challenge). On the server, `proposals_caller_is_admin()` needs `aal2`.

### 2.2 Ask SURYA — a grounded answer

```mermaid
sequenceDiagram
  actor U as User
  participant SPA as AskSurya page
  participant API as rag-api
  participant LLM as Ollama
  participant PG as PostgreSQL

  U->>SPA: question (optional context_entity)
  SPA->>API: POST /query/stream<br/>Bearer user JWT + context_entity
  API->>API: parse_bearer -> verify_token -> scoped_client(JWT)
  API->>PG: select route_labels (recent admin labels)
  API->>LLM: route(question, CATALOG, few-shots)      [call 1]
  LLM-->>API: {route, function, params, topic, subject}
  API->>API: function ∈ CATALOG? else fall back to document
  API->>PG: caller_roles(), caller_staff_id() (scope_of)
  API->>API: verdict(roles, topic, subject) — refuse → fixed line, no reads

  alt structured / hybrid
    API->>PG: whitelisted analytics query (incl. metric registry, RLS-scoped)
    PG-->>API: rows → formatted Answer
  end

  alt document / hybrid
    API->>PG: select collection_indexes
    API->>LLM: pick(question, collection labels)       [call 2a]
    API->>PG: select doc_indexes join documents (paged 200)
    API->>LLM: pick(question, section labels)          [call 2b]
    API->>PG: select doc_pages for picked spans
    API->>LLM: answer(question, context)  context-only [call 3]
    LLM-->>API: streamed tokens
  end

  API-->>SPA: SSE data:{token} … data:{done: Answer}
  API->>PG: insert query_log (route, latency, citations)
  SPA-->>U: answer + citations → signed Storage URL
```

**Scope guard.** `rag/scope.py` maps held roles × topic × subject to `full`, `totals` or
`refuse`. `refuse` returns the fixed refusal and logs a strike (`out_of_scope`). `totals`
serves only the four counts over read-all tables (`analytics.AGGREGATE`); anything else is
refused without a strike (`totals_only`). An `unknown` label never refuses. RLS stays the
lock: the guard decides refusal copy and strikes, not data access. The daily
`ask_scope_sweep()` tells HRAdmin about more than 5 strikes by one person in a day.
Design: `docs/superpowers/specs/2026-11-15-ask-surya-scope-guard-design.md`.

Refusal is the default, not the exception. Any of the following yields the literal string
_"Not found in institute documents."_ with zero citations: no collections picked, no
sections picked, empty context after budgeting, model emits `NOT_FOUND`, or a non-empty
answer somehow carrying no citations. In the streaming path, tokens are buffered while the
accumulated text could still be the `NOT_FOUND` sentinel and only flushed once it cannot be.

### 2.3 Excel/CSV import

```mermaid
sequenceDiagram
  actor A as HRAdmin / MasterAdmin
  participant IF as ImportFlow
  participant API as rag-api
  participant PG as PostgreSQL

  A->>IF: upload .xlsx / .csv
  IF->>IF: parseFile() — xlsx / papaparse<br/>never rejects: {success:false, error}
  IF->>PG: select import_field_mappings by header fingerprint
  alt remembered mapping
    PG-->>IF: mapping jsonb
  else unrecognized headers
    IF->>API: POST /map-columns {raw_headers, target_fields}
    API-->>IF: proposed mapping (advisory)
    IF-->>A: confirm / correct each column
    A->>PG: insert import_field_mappings (fingerprint, mapping)
  end
  IF->>IF: validateRows + formatData<br/>SCHEMA_MAPS rename · ALLOWED_COLUMNS whitelist
  IF-->>A: preview + validation errors
  A->>IF: commit
  IF->>PG: upsert in chunks of 50
  IF->>PG: insert import_events (file_type, row_count, uploader)
  IF->>IF: refreshData()
```

The model's mapping proposal is **advisory only**. Nothing reaches an HR table without a
human confirming the column mapping — the trust boundary is the confirm step, not the
model.

### 2.4 Helpdesk ticket creation and routing

```mermaid
sequenceDiagram
  actor U as Any user
  participant SPA as TicketForm
  participant PG as PostgreSQL

  U->>SPA: subject, category, urgency, description
  SPA->>PG: rpc helpdesk_create_ticket(...)
  Note over PG: authorization block:<br/>p_submitted_by must equal auth.uid()
  PG->>PG: route_ticket(category, submitter)
  Note over PG: helpdesk_routing override<br/>→ submitter's DivisionHead<br/>→ HRAdmin → SystemAdmin
  PG->>PG: insert tickets (status Open, assigned_to)
  PG->>PG: insert ticket_events ('Created')
  PG-->>SPA: ticket id
  SPA-->>U: token (human-quotable reference)
```

---

## 3. Ingestion and enrichment workflows

### 3.1 Document ingestion (`rag/worker.py`)

```mermaid
flowchart TD
  A["documents row<br/>ingest_status = pending"] --> B{"claim_pending()<br/>atomic"}
  B --> C{"mime_type == application/pdf?"}
  C -->|no| SK["mark skipped"]
  C -->|yes| D["download from Storage"]
  D --> E["parse_pdf — PyMuPDF<br/>per-page OCR fallback"]
  E --> F["build_tree — PageIndex<br/>TOC sections, else flat pages<br/>LLM summary per node"]
  F --> G{"tree_is_empty?"}
  G -->|yes| H["mark failed<br/>'no extractable text'"]
  G -->|no| I["save_pages(doc_pages)"]
  I --> J["save_index(doc_indexes)"]
  J --> K["mark indexed"]
  K --> L["build_collections()<br/>rebuild collection_indexes"]

  M["any exception"] -.-> N["mark failed + ingest_error<br/>loop continues"]
```

`save_pages` runs before `save_index` deliberately: an indexed document always has its
source pages, so the answer path can never pick a section whose text it cannot fetch.

### 3.2 Capture (`ingest/worker.py`, optional)

```mermaid
flowchart LR
  F["Watched folder<br/>WATCH_ROOT/&lt;divCode&gt;/*"] --> H
  M["IMAP mailbox<br/>unseen messages"] --> H
  H["sha256 content hash<br/>dedupe"] --> C{"file type"}
  C -->|"xlsx / xls / csv"| HI["harvested_imports<br/>status = pending"]
  C -->|"pdf / scan"| DOC["documents<br/>ingest_status = pending"]
  HI --> R["Data Management → Harvested<br/>human picks entity type + confirms"]
  R --> IMP["same import flow as manual upload"]
  DOC --> RAG["rag worker picks it up"]
```

Structured files never auto-commit; documents do, because the corpus is read-only and
RLS-scoped, so the blast radius of a wrong document is zero.

### 3.3 Enrichment

| Enrichment | Mechanism | Cadence |
|---|---|---|
| Node summaries | `llm.summarize` during tree build | Per document, at ingest |
| Collection summaries | `corpus.build_collection_summaries` over root summaries | After any pass that processed documents; or `worker.py --build-collections` |
| Router few-shots | Admin labels a logged query's correct route → `route_labels` → 8 most recent become route-prompt examples | Continuous, admin-driven |
| IRINS profiles | `scripts/irins/sync.ts` → `irins_profiles` keyed by `VidwanID`, logged to `irins_sync_log` | Manual or cron |
| Derived analytics | Pure TypeScript in `src/lib/**` over context data, memoized per page | Per render |

---

## 4. State machines

### 4.1 PMS report — `pms_reports.status`

```mermaid
stateDiagram-v2
  [*] --> DRAFT
  DRAFT --> SUBMITTED: pms_submit_report<br/>(owner; deadline + duty_days checked)
  DRAFT --> NOT_ASSESSED: pms_mark_not_assessed<br/>(duty_days < 90)
  SUBMITTED --> UNDER_EVALUATION_COMMITTEE_REVIEW: pms_assign_evaluators<br/>(admin; panel must be valid)
  UNDER_EVALUATION_COMMITTEE_REVIEW --> EMPOWERED_COMMITTEE_REVIEW: trigger pms_check_evaluation_complete<br/>(all evaluations COMPLETED)
  EMPOWERED_COMMITTEE_REVIEW --> FINALIZED: pms_finalize_report (standard track)<br/>pms_finalize_senior_report (Annexure I/II)
  FINALIZED --> UNDER_GRIEVANCE_REVIEW: pms_submit_representation<br/>(owner, within 15 days of score_communicated_at)
  UNDER_GRIEVANCE_REVIEW --> FINALIZED: pms_resolve_representation<br/>(grievance committee)
  NOT_ASSESSED --> [*]
  FINALIZED --> [*]
```

Rules the machine enforces server-side:

| Rule | Enforced by |
|---|---|
| One report per scientist per cycle | `UNIQUE (cycle_id, scientist_id)` |
| Track is derived, not chosen | `pms_set_report_track` trigger, from `pms_caller_track()` (designation) |
| Deadlines | `pms_deadline(cycle, kind)` → `SELF_APPRAISAL` May 15, `EC_COMPLETION` Jun 30, `EMPOWERED_COMPLETION` Jul 31, `SYSTEM_LOCK` Nov 30 of the cycle end year |
| Absolute lock after Nov 30 | `pms_cycle_locked` + `pms_block_locked_cycle_reports` / `..._children` triggers reject all writes |
| Panel validity | `pms_committee_panel_valid` — odd member count, all three panel roles present |
| Empowered committee validity | `pms_empowered_committee_valid` — 3/5/7 ordinary members, exactly one Chairman |
| Score justification | `CHECK (length(trim(justification)) >= 50)`; ≥90 requires `reasons_for_outstanding`, ≤75 requires `reasons_below_threshold` + `suggestions_for_improvement` |
| Non-submission | `pms_record_non_submission(report, cert_path)` records a certificate and a `system_remark` |

Annexure-I/II reports carry no self score and no AWP; their outcome is a categorical pen
picture finalized by `pms_finalize_senior_report`.

### 4.2 Project proposal — `proposals.status`

```mermaid
stateDiagram-v2
  [*] --> DRAFT
  DRAFT --> SUBMITTED: proposal_submit (PI; readiness + signed scan; opens review round)
  SUBMITTED --> UNDER_REVIEW: proposal_record_step APPROVE (PME_VETTING / FINANCE)
  SUBMITTED --> RECOMMENDED: proposal_record_step APPROVE (when step moves to RECOMMENDED)
  UNDER_REVIEW --> RECOMMENDED: proposal_record_step APPROVE (REVIEW_COMMITTEE / DIRECTOR_FORWARD / HQ_*)
  UNDER_REVIEW --> APPROVED: proposal_record_step APPROVE (DIRECTOR_APPROVAL / COMPETENT_AUTHORITY)
  RECOMMENDED --> APPROVED: proposal_record_step APPROVE (final track step)
  SUBMITTED --> REVISION_REQUESTED: proposal_record_step RETURN
  UNDER_REVIEW --> REVISION_REQUESTED: proposal_record_step RETURN
  RECOMMENDED --> REVISION_REQUESTED: proposal_record_step RETURN
  REVISION_REQUESTED --> SUBMITTED: proposal_submit (PI resubmits; opens new round)
  SUBMITTED --> REJECTED: proposal_record_step REJECT
  UNDER_REVIEW --> REJECTED: proposal_record_step REJECT
  RECOMMENDED --> REJECTED: proposal_record_step REJECT
  APPROVED --> LINKED: proposal_sanction (PME; creates projects row + budget + slots)
  OM_ISSUED --> LINKED: proposal_sanction (legacy OM_ISSUED proposals)
  REJECTED --> [*]
  LINKED --> [*]
```

Editable only in `DRAFT` and `REVISION_REQUESTED` (`EDITABLE_STATUSES`). Drafts are readable
only by the creator, PI, and named co-PIs (`proposals_can_read`). On `proposal_submit`,
`proposal_open_round()` generates ordered `proposal_review_steps` for the proposal's track
(`ULIP`/`OLP`: `PME_VETTING → REVIEW_COMMITTEE → DIRECTOR_APPROVAL`; `HQ`: `PME_VETTING →
FINANCE → DIRECTOR_FORWARD → HQ_SCREENING → HQ_EXPERT → COMPETENT_AUTHORITY`; `EFP`:
`PME_VETTING → FINANCE → DIRECTOR_FORWARD → COMPETENT_AUTHORITY`). Each step is recorded
sequentially against a signed scan by a non-party via `proposal_record_step`; every transition
writes `proposal_status_history`. The six earlier single-admin RPCs (`proposal_set_under_review`,
`proposal_request_revision`, `proposal_reject`, `proposal_recommend`, `proposal_approve`,
`proposal_issue_om`) have `EXECUTE` revoked from `authenticated`.

### 4.3 Project progress report — `project_reports.status`

```mermaid
stateDiagram-v2
  [*] --> DRAFT
  DRAFT --> SUBMITTED: project_report_submit
  SUBMITTED --> UNDER_REVIEW: project_report_review('review')
  UNDER_REVIEW --> REVISION_REQUESTED: project_report_review('revise', notes)
  UNDER_REVIEW --> REVIEWED: project_report_review('approve', notes)
  REVISION_REQUESTED --> SUBMITTED: project_report_submit
  REVIEWED --> [*]
```

### 4.4 Helpdesk ticket — `tickets.status`

```mermaid
stateDiagram-v2
  [*] --> Open: helpdesk_create_ticket<br/>(auto-routed to a handler)
  Open --> InProgress: helpdesk_update_status
  InProgress --> Resolved: helpdesk_update_status<br/>(sets resolved_at)
  Resolved --> Closed: helpdesk_update_status
  Resolved --> Open: reopen
  Closed --> [*]
```

Reassignment (`helpdesk_assign_ticket`) is orthogonal to status. Every transition appends a
`ticket_events` row with the true actor — the RPCs assert `p_actor_id = auth.uid()`, so the
audit actor cannot be forged.

### 4.5 Document ingestion — `documents.ingest_status`

```mermaid
stateDiagram-v2
  [*] --> pending: registry row created
  pending --> processing: worker claim_pending()
  processing --> indexed: tree built + pages saved
  processing --> failed: exception / no extractable text
  processing --> pending: requeue_stale_processing()<br/>(worker died mid-flight)
  processing --> skipped: non-PDF mime type
  failed --> pending: rag_requeue_document / rag_requeue_all (admin)
  indexed --> pending: --reindex-model (model changed)
  skipped --> [*]
  indexed --> [*]
```

`ingest_attempts` bounds automatic retries at 3; beyond that the document dead-letters in
`failed` until an admin requeues it.

### 4.6 Access request — `access_requests.status`

`PENDING → APPROVED` (`approve_access_request` writes `user_roles`) or
`PENDING → REJECTED` (`reject_access_request` records a note). A partial unique index
(`access_requests_one_pending`) permits exactly one pending request per user.

### 4.7 Harvested import — `harvested_imports.status`

`pending → reviewed` (a human picked the entity type and ran the import) or
`pending → discarded`. Dedupe is a unique index on `content_hash`, so a re-sent mail or a
re-scanned folder cannot create a second row.


### 4.8 Contribution request — `contribution_requests.status`

```mermaid
stateDiagram-v2
  [*] --> open: contribution_request_create<br/>or the daily sweep
  open --> open: delegate · not_mine · claim
  open --> prepared: submit (delegate)
  open --> submitted: submit (assignee)
  open --> needs_clarification: clarify
  open --> blocked: cannot_provide
  open --> done: confirm_unchanged
  prepared --> submitted: confirm (assignee)
  prepared --> needs_clarification: clarify
  needs_clarification --> open: answer (reviewer) · not_mine
  needs_clarification --> prepared: submit (delegate)
  needs_clarification --> submitted: submit (assignee)
  needs_clarification --> blocked: cannot_provide
  submitted --> done: accept (reviewer)
  submitted --> open: return (reviewer)
  open --> declined: withdraw
  prepared --> declined: withdraw
  submitted --> declined: withdraw
  needs_clarification --> declined: withdraw
  blocked --> declined: withdraw
  done --> [*]
  declined --> [*]
```

The transition table lives in one place, `contribution_request_act`; any (action, status)
pair not below raises `invalid_action`, any caller the column excludes raises
`not_authorized`. `src/lib/contributions/state.ts` mirrors it only to decide which buttons
`/work` shows.

| Action | Who | From | To | Notes |
|---|---|---|---|---|
| `delegate` | assignee | `open` | `open` | Sets `delegate_id` (must be a real login, not the assignee) |
| `submit` | assignee or delegate | `open`, `needs_clarification` | `submitted` (assignee) / `prepared` (delegate) | Stores `response` (JSON object of changed fields) |
| `confirm` | assignee | `prepared` | `submitted` | Assignee signs off the delegate's draft |
| `confirm_unchanged` | assignee | `open` | `done` | "Still correct" — empty response, no review |
| `clarify` | assignee or delegate | `open`, `prepared` | `needs_clarification` | Note required; notifies the requester |
| `answer` | reviewer | `needs_clarification` | `open` | Note required |
| `not_mine` | assignee | `open`, `needs_clarification` | `open` | Re-routes to `contribution_steward_for`; clears the delegate. If that resolves back to the caller, the request becomes unowned |
| `cannot_provide` | assignee | `open`, `needs_clarification` | `blocked` | Note required |
| `accept` | reviewer | `submitted` | `done` | Client applies the response first (RLS-gated). Assignee self-accept is allowed but logged `{"self_review": true}` |
| `return` | reviewer | `submitted` | `open` | Note required |
| `withdraw` | reviewer | any but `done`/`declined` | `declined` | Note required |
| `claim` | admin or steward | `open`, unowned only | `open` | Assigns to `p_target` or the caller |

Reviewer = the requester, an admin, or a steward covering the request's domain/division.
Every action appends a `contribution_request_events` row (`from_status`, `to_status`, note,
payload) and notifies the next person (`notifications.kind = 'contribution'`, link
`/work?r=<id>`), never the actor. A sweep-raised request has no requester, so "submitted for
review" goes to the routed steward. The sweep keeps at most one live refresh request per
`(domain, division)`.

---

### 4.9 Rule values over time — `csir_rules`

A rule key holds a chain of rows, each `[effective_from, effective_to]`. `csir_rule_set`
appends a row and closes the previous one at the day before; nothing is edited or deleted,
so an old decision is re-checked against the rule of its day. A date with no row raises.
The nightly `notifications_sweep()` mirrors every deadline rule in `myActions.ts`
(`scripts/db/sweepParity.db.test.ts` holds the table of rules).

### 4.10 Research profile — one source, three readers

`staff_profile_facts` feeds the profile page (`/staff/:id`, `/me`), the CV and nomination
PDFs (`src/lib/staff/profilePdf.tsx`) and Ask SURYA (`rag/analytics.py`). A record joins a
profile only through a key (P1 links). Where a name might be the person but is not linked,
`profile_consistency_issues` lists it and the weekly sweep asks that person in My Work;
"This is me" on the profile calls `identity_set_link`.

### 4.11 Conflict-of-interest declaration — `coi_declarations`

```mermaid
stateDiagram-v2
  [*] --> F1: coi_declare (member)
  [*] --> F2: coi_declare (member, with the conflict)
  F1 --> F2: coi_declare (before a decision)
  F2 --> F1: coi_declare (before a decision)
  F2 --> CONTINUE: coi_chair_decide (chair, not on own)
  F2 --> RECUSE: coi_chair_decide
```

Annexure 3 = F2 and RECUSE rows of one meeting (`src/lib/committees/annexure3Pdf.tsx`).

### 4.12 PMS 2026 report — what changes from LEGACY

Same `pms_reports.status` machine (§4.1). For `proforma_version = '2026'`:
`SUBMITTED → UNDER_EVALUATION_COMMITTEE_REVIEW` only to a committee of the scientist's tier;
`→ EMPOWERED_COMMITTEE_REVIEW` when the Reporting Officer records the one panel score
(`pms_record_panel_score` closes the members' rows; the existing trigger advances);
`→ FINALIZED` only by `pms_finalize_report_2026`. After FINALIZED the sweep sets
`deemed_accepted_at` once 15 days pass with no representation.

### 4.13 Sanctioned post — `sanctioned_posts.state`

```mermaid
stateDiagram-v2
  [*] --> VACANT: post_create
  VACANT --> ADVERTISED: post_set_state
  VACANT --> ABEYANCE: post_set_state
  ADVERTISED --> FILLED: post_fill
  VACANT --> FILLED: post_fill
  FILLED --> VACANT: post_vacate
  ABEYANCE --> VACANT: post_set_state
  VACANT --> ABOLISHED: post_set_state
```

### 4.14 Acting charge

While `ist_today()` lies within an assignment, `caller_has_role(role)` is true for the acting
officer and `caller_in_division(div)` is true for an acting HoD / Division Head of that
division; the day after, both are false. Every RLS policy and RPC that uses these helpers
follows automatically. `entity_timeline.acted_as` names the capacity on the day of each event.

### 4.15 Metric snapshots and digest

`pg_cron`: `metric-snapshot` on the 1st at 00:30 UTC freezes the numbers as on the last
day of the month just ended; `metric-digest` on Monday 02:00 UTC posts the weekly numbers.
A pack "as on D" reads only the snapshot rows for D.

### 4.16 Project lifecycle stage — `projects.stage`

```mermaid
stateDiagram-v2
  [*] --> SANCTIONED: proposal_sanction / legacy entry
  SANCTIONED --> ACTIVE: project_record_receipt (first release)
  ACTIVE --> ON_HOLD: project_slot_record (decision = HOLD)
  ON_HOLD --> ACTIVE: project_slot_record (CONTINUE / GO / CONDITIONAL_GO)
  SANCTIONED --> CLOSING: project_completion_save (PI starts report)
  ACTIVE --> CLOSING: project_completion_save
  ON_HOLD --> CLOSING: project_completion_save
  CLOSING --> CLOSED: project_completion_record_step (final APPROVE)
  SANCTIONED --> FORECLOSED: project_change_apply (FORECLOSURE)
  ACTIVE --> FORECLOSED: project_change_apply (FORECLOSURE)
  ON_HOLD --> FORECLOSED: project_change_apply (FORECLOSURE)
  CLOSING --> FORECLOSED: project_change_apply (FORECLOSURE)
  CLOSED --> ARCHIVED: project_archive (PME publishes PDF)
  FORECLOSED --> ARCHIVED: project_archive (PME)
  ARCHIVED --> [*]
```

Once `ARCHIVED`, `projects_archived_readonly` rejects all further row modifications.

### 4.17 Project change request — `project_change_requests.status`

```mermaid
stateDiagram-v2
  [*] --> DRAFT: project_change_save (PI / PME)
  DRAFT --> SUBMITTED: project_change_submit (signed request + CSIR rules check)
  SUBMITTED --> UNDER_REVIEW: project_change_record_step APPROVE (non-final step)
  SUBMITTED --> RETURNED: project_change_record_step RETURN
  UNDER_REVIEW --> RETURNED: project_change_record_step RETURN
  RETURNED --> SUBMITTED: project_change_submit (new round)
  SUBMITTED --> REJECTED: project_change_record_step REJECT
  UNDER_REVIEW --> REJECTED: project_change_record_step REJECT
  SUBMITTED --> APPROVED: project_change_record_step APPROVE (final step -> project_change_apply)
  UNDER_REVIEW --> APPROVED: project_change_record_step APPROVE (final step -> project_change_apply)
  DRAFT --> WITHDRAWN: project_change_withdraw
  RETURNED --> WITHDRAWN: project_change_withdraw
  SUBMITTED --> WITHDRAWN: project_change_withdraw
  APPROVED --> [*]
  REJECTED --> [*]
  WITHDRAWN --> [*]
```

Six request kinds (`TIME_OVERRUN`, `RCE`, `REPHASING`, `REAPPROPRIATION`, `REALLOCATION`, `FORECLOSURE`); prohibitions (e.g., no Capital/Revenue swap, no rephasing travel/manpower) are enforced on submit and re-checked on final approval.

### 4.18 Project completion report — `project_completion_reports.status`

```mermaid
stateDiagram-v2
  [*] --> DRAFT: project_completion_save (PI; moves project to CLOSING)
  DRAFT --> SUBMITTED: project_completion_submit (compiles statement + annexures)
  SUBMITTED --> UNDER_REVIEW: project_completion_record_step APPROVE (non-final step)
  SUBMITTED --> RETURNED: project_completion_record_step RETURN
  UNDER_REVIEW --> RETURNED: project_completion_record_step RETURN
  RETURNED --> SUBMITTED: project_completion_submit (new round)
  SUBMITTED --> APPROVED: project_completion_record_step APPROVE (final -> project CLOSED)
  UNDER_REVIEW --> APPROVED: project_completion_record_step APPROVE (final -> project CLOSED)
  APPROVED --> [*]
```

Approved reports feed `project_lessons` (institute-wide memory gated by `caller_is_verified()`).

### 4.19 Annual Work Plan (Part V) — `pms_awps.status`

```mermaid
stateDiagram-v2
  [*] --> DRAFT: pms_awp_save_draft
  DRAFT --> WITH_RO: pms_awp_submit (<= May 15 IST) / pms_awp_forward_blank
  DRAFT --> WITH_DIRECTOR: pms_awp_submit (when Director is RO)
  WITH_RO --> WITH_RVO: pms_awp_ro_review
  WITH_RO --> WITH_DIRECTOR: pms_awp_ro_review (when Director is RvO)
  WITH_RVO --> WITH_DIRECTOR: pms_awp_rvo_review
  WITH_RO --> RETURNED: pms_awp_return
  WITH_RVO --> RETURNED: pms_awp_return
  WITH_DIRECTOR --> RETURNED: pms_awp_return
  RETURNED --> WITH_RO: pms_awp_submit
  RETURNED --> WITH_DIRECTOR: pms_awp_submit (when Director is RO)
  WITH_DIRECTOR --> APPROVED: pms_awp_director_decide (ACCEPTED / MODIFIED)
  APPROVED --> [*]
```

HR PDF/OCR imports (`pms_awp_import`) enter directly at `WITH_RO`, `WITH_DIRECTOR`, or `APPROVED`. Approved AWPs support revisions (`pms_awp_request_revision` → `pms_awp_decide_revision` `PENDING → APPROVED | REJECTED`) through September 30 IST.

### 4.20 Publication file — `publication_files.status`

```mermaid
stateDiagram-v2
  [*] --> DRAFT: publication_file_create
  DRAFT --> ETHICS_CHECK: publication_move (author records similarity_pct)
  ETHICS_CHECK --> DRAFT: publication_move (clearer returns)
  ETHICS_CHECK --> CLEARED: publication_move (HoD/DivHead/Director issues comm no)
  CLEARED --> SUBMITTED: publication_move (requires all in-house author consents)
  SUBMITTED --> ACCEPTED: publication_move
  ACCEPTED --> PUBLISHED: publication_move (creates scientific_outputs + links authors)
  PUBLISHED --> [*]
```

## 5. Deployment

```mermaid
graph TB
  subgraph Client
    B["Browser<br/>https://surya.institute"]
  end

  subgraph WS["Windows Server — C:\surya"]
    direction TB
    NG["nginx (service)<br/>TLS, institute-CA cert<br/>conf: deploy/nginx.conf"]
    D["C:\surya\dist<br/>static SPA build"]
    S1["NSSM: surya-rag-api<br/>uvicorn api:app 127.0.0.1:8000<br/>env: rag-api.env (anon key)"]
    S2["NSSM: surya-rag-worker<br/>python worker.py<br/>env: rag-worker.env (SERVICE KEY)"]
    S3["NSSM: surya-ingest-worker<br/>optional"]
    OL["Ollama (service)<br/>OLLAMA_KEEP_ALIVE=-1"]
    VE["rag\.venv — Python 3.12<br/>PyMuPDF native DLL must be WDAC-allowed"]
  end

  subgraph SB["Supabase (hosted)"]
    PG[("PostgreSQL 17.6")]
    AU["GoTrue"]
    ST["Storage"]
  end

  B -->|443| NG
  NG --> D
  NG -->|"/rag/ → 127.0.0.1:8000"| S1
  S1 --> OL
  S2 --> OL
  S1 --> PG
  S2 --> PG
  S2 --> ST
  S3 --> PG
  B --> AU
  B --> PG
  B --> ST
```

**Environment separation is a security control, not a convenience.** `rag-api.env` holds
the anon key; `rag-worker.env` holds `SUPABASE_SERVICE_KEY`. Both are ACL-restricted to the
service account and live outside the repo. The process that handles user input never holds
the service key.

**Same-origin by design.** nginx proxies `/rag/` under the SPA's own origin, so
`VITE_RAG_URL=/rag` and no CORS is involved in production. `CORS_ORIGINS` exists only for
split-port development.

**Deployment order** (full detail in [deploy/README.md](../../deploy/README.md), with three
environment profiles under `deploy/profiles/` — `laptop`, `institute-server`, and `cloud`):
`supabase db push` → allow native DLLs past WDAC → install Python 3.12 + venv + Ollama +
Tesseract → write env files → `preflight.py --worker` and `--api` (fix every `[FAIL]`) →
NSSM-register both services + Windows Task Scheduler hourly `worker.py --briefs` →
`npm ci && npm run build` → copy `dist/` → nginx → smoke checklist.

**Rollback.** The SPA is static files: keep the previous `dist/` and swap the directory.
Services roll back by pointing NSSM at a previous checkout. Database migrations are
forward-only — a bad migration is corrected by a new timestamped migration, never by editing
or reverting a shipped file.

---

## 6. Failure and recovery

| Failure | Detection | Recovery | Blast radius |
|---|---|---|---|
| Corrupt / unparseable PDF | Exception in `process_document` | `mark failed` + `ingest_error`; loop continues | One document |
| Scanned PDF, OCR disabled | `tree_is_empty` | `mark failed` with an explanatory message | One document |
| Worker crash mid-document | Row stuck in `processing` | Next pass calls `requeue_stale_processing()` | One document, one poll interval |
| Repeated ingest failures | `ingest_attempts` ≥ 3 | Dead-letters; admin requeues from `/admin/rag` | One document |
| LLM host down / slow | `TimeoutError` / `URLError` | `/query` → HTTP 504; `/query/stream` → `data:{error}` | One request |
| Router returns garbage | JSON parse or validation failure | Falls back to the **document** route — the safe branch | One request, degraded not wrong |
| Analytics function errors | `_run_structured` returns `None` | Falls through to the document path; `trace.fallback = true` is logged | One request |
| Retrieval finds nothing | `pick_context` returns `None` | Refusal string, zero citations | One request |
| Query logging fails | Exception in `log_query` | Swallowed — a logging failure must never break an answer | Observability only |
| Supabase unreachable at boot | `try/catch` in loaders | Empty arrays + `EmptyState` `error` variant (Projects / HumanCapital / PhDTracker) | Session |
| React render error | `ErrorBoundary` | App-level fallback UI | Session |
| Result set exceeds the 1000-row cap | Would be silent | Prevented: `fetchAll` pages at exactly `max_rows` | — |
| Late PMS write after Nov 30 | `pms_block_locked_cycle_*` triggers | Write rejected at the database | One write |
| Mail-in loss during an outage | **Known gap** — `mail_source` marks `\Seen` before `land_file` confirms | Re-send the mail; content-hash dedupe prevents duplicates. Tracked in [TODOS.md](../../TODOS.md) | One message |

**Backup.** The database is the sole system of record and is backed up by Supabase's
managed backups; Storage objects likewise. Neither worker holds state — both are pure queue
drainers and can be killed and restarted at any point.

---

## 7. Scaling

**Current envelope.** One institute: hundreds of staff, thousands of projects and outputs,
a document corpus in the tens-to-hundreds. Every design choice below is sized for that, and
the limits are stated so the next engineer knows where they bind.

| Dimension | Current design | Binds at | Next step |
|---|---|---|---|
| Row reads | `fetchAll` pages at 1000, all entities loaded into context at login | Tens of thousands of rows per entity — client memory and boot latency | Move to per-page server-side queries with filters, drop the load-everything context |
| Corpus size | Three-stage descent: collection → document (only past `MAX_DOCS_FLAT = 8`) → section | Thousands of documents make even the collection prompt wide | Multi-level trees (P1) and a fourth stage |
| Answer context | `CONTEXT_BUDGET = 8000` chars split evenly across picked nodes | Long answers truncate evidence | Rank-weighted budgeting instead of even split |
| Inference latency | 3 model calls per question | **This is the real constraint.** Measured CPU-only: `qwen3-vl:8b` ≈ 586 s/question; hosted `deepseek-v4-flash` 7–20 s | Give the model host a GPU. `ollama ps` showing `100% CPU` predicts your latency |
| Retrieval quality | Set by model size, not by prompt tuning | Measured citation hit-rate: `qwen2.5:3b` 0.20; `qwen3-vl:8b` correct with a precise citation; hosted `deepseek-v4-flash` 0.93 → 1.00 across successive runs (`rag/eval/eval_report.md`) | Do not size down to buy speed — benchmark with `rag/eval/bench_local.py` before any model change |
| Ingestion throughput | Single worker, `BATCH_SIZE`, poll loop | Bulk backfill | Ingestion is behind a queue, so a slow model means slower indexing, not failure. Multiple workers are safe — `claim_pending` is atomic |
| Concurrent users | Supabase connection pool; SPA is static | Supabase plan limits | Scale the Supabase plan; the SPA and nginx scale trivially |
| Bundle size | Route-level `React.lazy`; index chunk ≈ 359 KB / 95 KB gz | — | Split admin-only routes (deferred) |

**Deliberately not scaled.** There is no horizontal scaling story for the AI services and
no session affinity to design around — both are stateless, and a second `rag-api` behind
nginx would work today. The reason nobody has is that one institute generates one question
at a time.
