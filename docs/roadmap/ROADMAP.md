# SURYA — Master Roadmap

_Single planning document. Merges every future-facing proposal in the repo into work
packages that make sense to take up together. Created 2026-08-08._

**Nothing here is scheduled.** There are no dates and no committed order. Pick work
packages in whatever sequence suits you; §7 offers ready-made phase compositions if you
want a starting point, and §6 shows what genuinely blocks what.

> **Executing unfinished work step-by-step?** Use [EXECUTION-PLAN.md](EXECUTION-PLAN.md)
> (current as of `2026-11-21`), which filters out shipped Project Lifecycle (`PL0`–`PL7`) and
> Enterprise (`P1`–`P9`) items and sequences all remaining work into Stages 0–8 with tracking checkboxes.

**Sources merged** (kept in full under [`sources/`](sources/) — this document is the index
and the frame, they carry the implementation detail):

| Source | Contributes |
|---|---|
| [VISION-ARCHITECTURE.md](VISION-ARCHITECTURE.md) | The north star: four pillars, adoption phases A/B/C, non-goals |
| [sources/FEATURE-IDEAS.md](sources/FEATURE-IDEAS.md) | 36 feature ideas, IDs `A1`–`F7` |
| [sources/PRIORITY-RANKING-2026-12-25.md](sources/PRIORITY-RANKING-2026-12-25.md) | Build-next ranking (9 items) by value to existing features; what's done; what to defer |
| [sources/CLAUDE-SCOUT-AUDIT-2026-12-11.md](sources/CLAUDE-SCOUT-AUDIT-2026-12-11.md) | 55 Claude Scout ideas (Drive, 27 Sep–11 Dec) checked against the repo: 0 built, 12 partly, 43 not |
| [sources/improvement-proposals-deepseek.md](sources/improvement-proposals-deepseek.md) | Implementation schemes for those same IDs, plus defer/revisit triggers |
| [sources/IMPROVEMENT-PROPOSALS.md](sources/IMPROVEMENT-PROPOSALS.md) | RAG/retrieval upgrades, IDs `P1`–`P10` |
| [sources/improvement-proposals-grok.md](sources/improvement-proposals-grok.md) | On-prem architecture + navigation/UX/a11y, IDs `A`–`R` |
| [sources/IMPLEMENTATION-PLAN-IMPROVEMENTS.md](sources/IMPLEMENTATION-PLAN-IMPROVEMENTS.md) | Phase 0–10 breakdown with acceptance criteria for the grok items |
| [sources/AHEAD-INTELLIGENCE-MASTER.md](sources/AHEAD-INTELLIGENCE-MASTER.md) | Semantic-layer architecture, IDs `R1`–`R5`, guardrails |
| [sources/INTELLIGENCE-PHASES.md](sources/INTELLIGENCE-PHASES.md) | Executable phase breakdown for `R1`–`R5` |
| [sources/REVIEW-2026-10-20.md](sources/REVIEW-2026-10-20.md) | Whole-codebase review: AI-agent readiness `G1`–`G7`, role UI `R1`–`R5`, mobile `M1`–`M7` |
| [history/plans/PROJECT-LIFECYCLE-PLAN.md](../history/plans/PROJECT-LIFECYCLE-PLAN.md) | Project lifecycle from private draft to archive, PME role, funds ledger, scientist workspace, CSIR April-2025 rules; phases `PL0`–`PL7` |
| [sources/BUG-REMEDIATION-2026-11-01.md](sources/BUG-REMEDIATION-2026-11-01.md) | Bug register `BUG-01`–`BUG-34` in shipped code, with 13 fix work orders. **Not a feature proposal — these are defects; fix them, don't schedule them** |
| [sources/SECURITY-REVIEW-2026-11-01.md](sources/SECURITY-REVIEW-2026-11-01.md) | Security register `SEC-01`–`SEC-18`: unauthorised API access, data-leak paths, supply chain, auth, verbose errors — 11 work orders with code. Phase 2 of the bug remediation |
| [sources/ENTERPRISE-AI-NATIVE-PLAN.md](sources/ENTERPRISE-AI-NATIVE-PLAN.md) | 63 scored items across eight dimensions (`EA` `EI` `EP` `EH` `ES` `EX` `EV` `EG`): architecture that lasts, AI layer, project rules not yet encoded, sanctioned posts and recruitment, assessment, one research profile, expertise discovery. Scoring method and a suggested order. **Use it to pick what to build next** |
| [history/plans/COMMITTEE-MODULE-PLAN.md](../history/plans/COMMITTEE-MODULE-PLAN.md) | Committees as a module of their own, replacing the physical minutes book: terms and seats, schedule, rooms and refreshments, agenda circulation, attendance and quorum, transcript, proceedings, signatures, tasks and follow-up, monitoring; phases `CM0`–`CM8` |
| [history/plans/SCIENTIST-HOME-PLAN.md](../history/plans/SCIENTIST-HOME-PLAN.md) | The scientist's home screen: priorities pinned by seniors, one next item, quick wins, report timers, committees, milestone tracks, office tracker, nudges; phases `SH1`–`SH6`. Delivers WP-5 `E` for the Scientist role |
| [history/plans/HOD-HOME-PLAN.md](../history/plans/HOD-HOME-PLAN.md) | The Head of Department's home screen: decision queue with pre-checks, division projects by exception, reports that go up, technologies (TRL), outside collaboration threads, committees, people, instruments; phases `HH1`–`HH8`. Delivers WP-5 `E` for `HOD` / `DivisionHead`; builds on `SH1`–`SH6` |
| [history/plans/DIRECTOR-HOME-PLAN.md](../history/plans/DIRECTOR-HOME-PLAN.md) | The Director's home screen and the delegation dial: per-kind modes (`SELF` / `HEAD_TELL` / `HEAD_FLAGS`), limits, dated delegation orders, non-delegable floor from `csir_rule`, flags, sample, call back, Headquarters desk, stuck-in-offices, hand-over; plan-ahead view (fund status by head, 12-month look-ahead, purchase plan, people plan, infrastructure, administrative matters); briefing of critical matters and a watch list; phases `DH1`–`DH13`. Delivers WP-5 `E` for `Director`; builds on `HH1`–`HH8` |
| [history/plans/OTHER-ROLES-HOME-PLAN.md](../history/plans/OTHER-ROLES-HOME-PLAN.md) | Home screens for PhD students (road to thesis, fellowship clock, supervisor meetings, private route), project staff (contract and cap clocks, leave, letters, contract-end ladder) and technical staff (queue, instruments, bookings, quick entry, APAR Annexure I/II draft); phases `ST1`–`ST4`, `PJ1`–`PJ4`, `TS1`–`TS5`. Delivers WP-5 `E` for `Student`, `ProjectStaff`, `Technician` |
| [history/plans/COMMON-DESK-PLAN.md](../history/plans/COMMON-DESK-PLAN.md) | The common half of every home page (layout A: top bar and right column): my day, my requests tracker, one door to raise a request, notices and office orders with read receipt, people today, waiting on me, letters in and out, forms shelf, general meetings, substitutes, e-mail digest, no-dues, safety, print, Hindi; four feed functions (`my_day`, `my_requests`, `my_decisions`, notifications); 18 scored items `CD0`–`CD17`, phases A–E |
| [history/plans/BUILD-ORDER.md](../history/plans/BUILD-ORDER.md) | One build order across the enterprise phases, the committee module, the six role home screens and the common desk: seven waves, five shared engines, two lanes for two sessions, and what each wave needs from the owner. Adds no new work |
| [sources/LOAD-PERFORMANCE-PLAN.md](sources/LOAD-PERFORMANCE-PLAN.md) | App load time: resolve the user once, load `DataContext` in two waves, lazy-load the signed-out pages; three tasks with measured baseline and targets |
| [sources/MISSING-FEATURES-PHASE-PLAN.md](sources/MISSING-FEATURES-PHASE-PLAN.md) | Codebase-verified audit & 8-phase recovery/completion plan for all earlier stubbed, hub-isolated (`/depth`, `/desk`), SQL-only, and unbuilt features across Stages 1–8 |
| `sources/MISSING-FEATURES-PHASE-{1,2,3,4,5,6,7}-PLAN.md` | Task-level build plans for Phases 1–6 of the plan above (Phase 6 written 2026-12-05); Phase 7 is a pending list, not started |
| [../history/ARCHITECTURE-REMEDIATION.md](../history/ARCHITECTURE-REMEDIATION.md) | The three audit items still open |
| [../../TODOS.md](../../TODOS.md), [../../CLAUDE.md](../../CLAUDE.md) | Open hardening and deferred debt |

**Original IDs are preserved throughout** so any item traces back to its source brief. A
source brief is still the thing to hand to an implementation session — this document tells
you *which* briefs belong together and *why*.

---

## 1. How to read this

**Work package (WP).** A batch of items that share a foundation, a file surface, or a
dependency — cheaper and safer done together than scattered. This is the unit to pick up.

**Status.**

| Mark | Meaning |
|---|---|
| ◇ | Open — nothing built |
| ◐ | Partial — some of it shipped, remainder specified |
| ⛔ | Blocked — see the named blocker |
| ⏸ | Deferred with a stated revisit trigger |

**Effort.** `S` ≈ half a day · `M` ≈ 1–2 days · `L` ≈ 3+ days · `XL` ≈ multi-week.
These are the source docs' own estimates, not re-derived.

**Horizon.** `H1` harden the pilot · `H2` lab-wide record spine · `H3` CSIR network.
Maps to VISION-ARCHITECTURE §9 phases A/B/C.

**Pillar.** Which vision pillar the work advances: **Keep** (capture), **Find**
(retrieval), **Reach** (accessibility), **Trust** (preservation & integrity), or
**Base** (platform work serving all four).

---

## 2. Standing constraints

Every item below is subject to these. An item that violates one is wrong, however
valuable it looks. Drawn from VISION-ARCHITECTURE §2/§11 and AHEAD-INTELLIGENCE-MASTER
§8–§11.

1. **Capture as a by-product of work.** If a feature needs someone to retro-file, redesign
   it. The workflow *is* the record.
2. **RLS stays the only hard gate.** No feature adds a second authorization path.
3. **No free-form SQL from a model.** Structured answers execute whitelisted catalog
   functions only.
4. **The grounding invariant is untouchable.** An answer cites its sources or it is the
   refusal. No feature introduces an ungrounded generation path.
5. **Provenance on every output** — record → version → page → creator, for human search,
   AI answer, and export alike.
6. **One record, one home, one ID.** No parallel copies.
7. **Federation, never centralisation** across labs.
8. **Server-side state transitions.** New workflows get RPCs, not client status writes.
9. **Monitoring, not optimisation.** The system informs decisions; it does not make or
   optimise allocations. (This is a deliberate boundary the dissertation states — crossing
   it invites a question the project has disclaimed.)
10. **Every schema change is append-only and CLI-applied.**

---

## 3. Work package map

```mermaid
graph LR
  subgraph FOUND["Foundations — unlock the most downstream work"]
    WP0["WP-0 Close open debt"]
    WP1["WP-1 Quick wins"]
    WP2["WP-2 Alert spine"]
    WP3["WP-3 Retrieval quality"]
  end
  subgraph EXP["Experience"]
    WP4["WP-4 Navigation & findability"]
    WP5["WP-5 Unified inbox & role home"]
    WP6["WP-6 Accessibility"]
    WP7["WP-7 Ask SURYA UX"]
  end
  subgraph PLAT["Platform"]
    WP8["WP-8 On-prem hardening"]
    WP9["WP-9 Performance & data loading"]
    WP10["WP-10 Security & identity"]
  end
  subgraph DOM["Domain depth"]
    WP11["WP-11 Portfolio & finance"]
    WP12["WP-12 HR & expertise"]
    WP13["WP-13 Research operations"]
    WP14["WP-14 Governance & records"]
  end
  subgraph FUT["Structural"]
    WP15["WP-15 Semantic layer"]
    WP16["WP-16 Universal search & graph"]
    WP17["WP-17 Multi-lab"]
    WP18["WP-18 Record spine"]
    WP19["WP-19 Federation"]
  end

  WP2 --> WP5
  WP2 --> WP14
  WP3 --> WP7
  WP3 --> WP16
  WP4 --> WP16
  WP8 --> WP9
  WP15 --> WP16
  WP17 --> WP19
  WP18 --> WP19
  WP1 -.->|"confidence, no hard dep"| WP2
```

---

## 4. Work packages — Horizon 1 (harden the pilot)

### WP-0 — Close the open debt ◐ · Base · effort S–M

The cheapest work in this document, and it removes footguns everything else would trip on.

| ID | Item | Effort | Source |
|---|---|---|---|
| A7.1 | **Get the CI `db` job green.** The RLS suite is wired but has never actually executed. Until it runs, the policy tests are decoration | S | ARCHITECTURE-REMEDIATION |
| A3b | **Drive the People Links list to zero** (`/data/links`), then delete the exact-name fallback in `refersToStaff()`. Since 2026-12-25 the link decides, and a part-name never matches | S (data work) | ARCHITECTURE-REMEDIATION |
| A2 | **Finish aggregate pushdown** — continue moving per-page aggregation from the browser to SQL, page by page | M (ongoing) | ARCHITECTURE-REMEDIATION |
| — | **Mail-in ack-after-land.** `ingest/mail_source.py` marks a message `\Seen` before `land_file` confirms; a Storage outage silently drops that mail | S | TODOS.md |
| — | **`EmptyState` error-variant rollout** beyond Projects / HumanCapital / PhDTracker | S | CLAUDE.md deferred |
| — | **Code-split admin-only routes** (`/data`, `/pms/audit`, `/audit`) | S | CLAUDE.md deferred |
| — | **Shrink `eslint.design-debt.json`** — 107 files at the ratchet; the list may only go down | S (ongoing) | eslint config |

**Take it up when:** any time. Good filler between larger packages.

---

### WP-1 — Quick wins ◇ · mixed · effort S each, ~1 week total

Seven independent S-sized items. No dependencies, no schema risk, all visible. Deepseek
calls this "Wave 0"; FEATURE-IDEAS' recommended-top-10 overlaps heavily. Worth doing as a
batch because the momentum is the point.

| ID | Item | Pillar | Where |
|---|---|---|---|
| E1 | **Decision-brief export** — one-click PDF of any Ask SURYA answer with citations. The "evidence pack" output | Reach | `AskSurya.tsx` + `@react-pdf/renderer` (already a dependency) |
| F1 | **Import history & diff UI** — surface `import_events` with rows added/updated/failed | Trust | `DataManagement.tsx` |
| C5 | **Patent annuity/renewal tracker** — the IP register exists; the deadlines don't | Keep | `Intelligence.tsx` IP tab |
| B1 | **Division expertise matrix** — topic × division coverage heatmap; pairs with succession risk | Find | `Intelligence.tsx` / `DivisionsAnalytics.tsx` |
| F5 | **Export any analytics view** — shared `exportAnalytics.ts` (CSV via `xlsx`, PDF via react-pdf), button on every analytics header | Reach | shared util |
| B4 | **Staff profile self-service** — `update_own_profile` RPC, owner-only fields, audit row. Directly improves expertise-search quality | Keep | `StaffDetail.tsx` |
| E5 | **Related-question chips + confidence badge** — ship alongside E1 | Find | `AskSurya.tsx` |

**Take it up when:** you want visible progress cheaply, or to warm up on the codebase.

---

### WP-2 — The alert spine ◇ · Base/Keep · effort M, foundation for three others

Today only `pms_notifications` exists. **A1 generalizes it into one cross-module alerting
mechanism**, and once it exists, D1, E4 and much of WP-14 become small.

| ID | Item | Effort | Notes |
|---|---|---|---|
| A1 | **Exception-alert engine** — one `notifications` table + rule evaluation for budget variance, AMC/MoU expiry (90-day), PhD overdue, report dues, PMS deadlines. Surfaces in My Actions + a bell | M | The single highest-leverage item in this document |
| D1 | **Email notifications** — worker/edge-function SMTP hook reading open alerts at severity ≥ warning → daily digest | M | Needs A1 |
| E4 | **Scheduled briefs** — `scheduled_queries(owner, query, cron)` + worker mode running `/query` and posting to alerts/email | M | Needs A1 + D1 |

**Why together:** D1 and E4 are thin wrappers on A1's data model. Building A1 without them
leaves the value half-collected; building them without A1 means three ad-hoc mechanisms.

**Take it up when:** operational adoption matters more than analytics depth. This is what
makes the system nag people usefully instead of waiting to be visited.

---

### WP-3 — Retrieval quality ◐ · Find · effort M–L

The RAG upgrade ladder. **Order matters here more than anywhere else in this document**,
and P10 comes first because it is the yardstick for everything after it.

| ID | Item | Status | Effort |
|---|---|---|---|
| P10 | **Gold-set authoring on real documents** — 25–50 `{question, expected_citation}` cases authored with a scientist, then `run_eval.py` | ◐ partial — `gold.jsonl` has 58 router cases; citation and duplication sets are thin | an afternoon, mostly human |
| P1 | **True hierarchical PageIndex trees** — multi-level from the full TOC, bottom-up summaries, depth cap 3, fan-out ~10; recursive descent in `retrieval.py`; bump `tree_version` so flat trees still traverse | ◇ trees are still one level deep | ~2 sessions |
| P2 | **Answer from source page text** | ✅ **shipped** — `doc_pages` + `CONTEXT_BUDGET` | — |
| P3 | **Conversation memory** | ✅ **shipped** — `history` param, 3 turns | — |
| P4 | **Collection-stage traversal** | ✅ **shipped** — `select_corpus` | — |
| P5 | **Ingest retry / dead-letter / re-index** | ✅ **shipped** — `ingest_attempts`, `--reindex-model`, requeue RPCs | — |
| P6 | **Router feedback loop** | ◐ `route_labels` + few-shots shipped; the nightly job and per-release accuracy tracking are not | S |
| P8 | **pgvector hybrid retrieval** | ⏸ deferred by design | ~2 sessions + infra |
| P9 | **Latency budget + streaming** | ✅ **shipped** — per-stage timeouts, SSE. Latency percentile chart in RagMonitor still open | S for the chart |
| — | **M4b duplication precision** — measured 0.38–0.41 against a 0.60 target. Recall (0.90) and citation hit-rate (0.93–1.00) are met | ◇ | M |

**Revisit trigger for P8:** only if P1 lands and paraphrase-heavy queries still miss. Do
not start it before P10 produces a real number — the original plan deferred it explicitly
and that judgement still holds.

**Take it up when:** answer quality is the complaint, or before any model change.

---

### WP-4 — Navigation & findability ◇ · Find · effort M–L

Grok's Tier 1 A/B and Tier 2 F/G/H/I/J, sequenced by IMPLEMENTATION-PLAN phases 0, 1, 4.
One coherent product milestone: *you can get anywhere, and a URL means something.*

| ID | Item | Effort |
|---|---|---|
| Phase 0 | **Shared primitives** — the small components every later item needs (breadcrumb, page-header, filter-chip contracts) | S–M |
| A | **Command palette → jump-anywhere hub** — entities, not just routes; recent items; role-scoped results | M |
| B | **Breadcrumbs + "you are here"** page titles | S |
| F | **URL-synced list filters** (`?div=&status=`) + clear chips — shareable lists, working back button | M |
| G | **Standard dossier layout** on every detail page: header · KPIs · tabs · Connections · documents. `EntityLink`/`RelatedRail` are not universal today | M |
| H | **Explore Graph anchoring** — entry from the current entity, legend, keyboard select, role-scoped nodes | M |
| I | **Contextual Ask SURYA** — "Ask about this project" from a dossier. `/ask` is an island today | S–M |
| J | **Sidebar polish** — section-collapse memory, pinned favourites, pending badges, mobile search | S |

**Why together:** F and G share the dossier surface; A and I both need entity resolution;
all of them depend on Phase 0's primitives. Done separately you build the primitives three
times.

**Take it up when:** users say they can't find things — the most common complaint in a
33-route app.

---

### WP-5 — Unified inbox & role home ◇ · Reach · effort M

| ID | Item | Effort | Notes |
|---|---|---|---|
| C | **Unified Inbox** — one queue merging PMS actions, proposal revisions, report dues, committee action items, helpdesk tickets, access requests | M | Much cheaper after **WP-2 A1** |
| E | **Role-first home** — the landing page leads with what this role does today, not with generic KPIs | M | |
| R | **Multi-role clarity** — "Now acting as HOD" toast after a switch; quick actions for the secondary role | S | |
| F7 | **Role-home customization** — admins choose which widgets each role sees; extends `/admin/features` | M | |

**Take it up when:** after WP-2, or before it if you want the inbox to aggregate what
already exists.

---

### WP-6 — Accessibility baseline ◇ · Reach · effort M–L

IMPLEMENTATION-PLAN Phase 3 plus grok D. Standalone, overlappable with anything.

Keyboard reachability on every interactive control · visible focus rings · form labels and
`aria-describedby` on errors · live-region announcements for async results · contrast
audit against DESIGN.md tokens · `prefers-reduced-motion` honoured in framer-motion ·
K: calendar list view (month grids are hard for daily and assistive-tech use).

**Why standalone:** it touches every component but conflicts with nothing. Good background
work.

**Take it up when:** before any institute-wide rollout — a government deployment will be
asked about WCAG.

---

### WP-7 — Ask SURYA experience ◇ · Find/Reach · effort S–M

| ID | Item | Effort | Notes |
|---|---|---|---|
| E2 | **Chart answers** — structured/hybrid answers render a chart beside the number | M | Touches `rag/`; run `run_eval.py --report` before and after to prove no regression |
| E3 | **Pinned queries as dashboard widgets** — save to `user_preferences` (table exists), render as role-dashboard cards | S–M | |
| E6 | **Scope guard + question history** — SURYA refuses out-of-scope questions by role, HRAdmin hears of repeated probing, recent / saved / most-used questions on `/ask`. **Shipped** ([design](../superpowers/specs/2026-11-15-ask-surya-scope-guard-design.md), plan (deleted; see git history)) | M | Multi-lab scope waits for WP-17 (`scope.lab`) |
| D4b | **Helpdesk knowledge base** — resolved tickets promoted to a `faq` table, searchable via the document path with an `entity_type` filter | M | Pairs with WP-14's D4a |

Depends on **WP-3** only in the sense that answer quality gates perceived value here.

---

### WP-8 — On-prem hardening & observability ◇ · Base/Trust · effort L

Grok §3–§5, IMPLEMENTATION-PLAN phases 5, 6, 10. The package that turns a working
deployment into an operable one.

| Area | Items |
|---|---|
| **nginx** | Security headers, TLS policy, rate limits, request-size caps, access-log format beyond the current minimal conf |
| **Host OS** | Service account hardening, WDAC allowlist documented as configuration rather than tribal knowledge, disk/backup layout |
| **LLM host** | vLLM vs Ollama evaluation, GPU sizing, model pinning + a recorded eval run per pinned model |
| **Config lock** | Secrets out of every reachable path, `supabase config push` as a release step, environment parity checks |
| **Observability** | Structured logs off stdout into something queryable; latency and error dashboards; health endpoints; alert on worker death |
| **Release gates** | `preflight.py`, `check_security_definer.py`, `run_eval.py`, and the RLS suite promoted from "scripts that exist" to "gates that block" |
| **Staging go-live gate** | A staging environment and a documented cutover checklist |
| **Backup runbook** | `pg_dump` + storage paths + a rehearsed restore drill |

**Take it up when:** before the institute depends on it daily. Today's single-server
deployment has no alerting — a dead worker is discovered by someone noticing.

---

### WP-9 — Performance & data loading ◐ · Base · effort M

IMPLEMENTATION-PLAN Phase 7 plus grok P, continuing ARCHITECTURE-REMEDIATION A2.

Lazy per-domain `DataContext` loading instead of loading every entity at login ·
layout-stable skeletons · optional `EntityLink` prefetch · continue aggregate pushdown into
SQL · Q: honest connectivity banners when Supabase/RAG/LLM is down, with Ask disabled and a
stated reason.

**The structural point:** the SPA composes the whole institute in the browser. That is fine
at 107 staff and 82 projects and will not be at ten times that. This package is where that
gets addressed — and it is the natural prerequisite for **WP-17**.

---

### WP-10 — Security & identity ◇ · Trust · effort M–L

| ID | Item | Effort | Status |
|---|---|---|---|
| F6 | **2FA (TOTP) for admin roles** — enrollment QR, verify at login, secret per admin | M | ◇ |
| D6 | **DSC / e-signature on PMS finalization** | L | ⏸ external vendor + procurement. Revisit when PMS goes institute-wide formal |
| — | **Self-hosted GoTrue** if the institute requires auth on-premise too | L | ⏸ grok §3.3 — only if hosted Supabase Auth becomes unacceptable |

---

## 5. Work packages — Horizon 1–2 (domain depth)

### WP-11 — Portfolio & finance ◇ · Find · effort M–L

| ID | Item | Effort | Status |
|---|---|---|---|
| C1 | **Project health score** — composite traffic-light: burn vs plan, milestone delay, report compliance, utilisation; rolled up on the Director dashboard | M | ◇ — the single most decision-support visual available |
| A2 | **Portfolio risk view** — sanctioned-vs-utilised scatter (bubble = duration), sponsor/division concentration, fund-type mix | M | ◇ pure frontend over existing data |
| A3 | **Utilisation S-curves** — cumulative burn vs elapsed fraction with expected-burn bands | M | ⛔ honest "no data" state until F&A utilisation lands |
| A5 | **PFMS / F&A auto-ingest** — monthly expenditure export through the existing column-mapping machinery | M | ⏸ blocked on an export existing. The day it does, this is routine |
| A4 | **What-if allocation simulator** | L | ⏸ **deliberately deferred** — crosses the monitoring-not-optimisation boundary in §2.9. Revisit only if the Director explicitly asks |

**Dependency reality:** A3 and A5 are gated on data that does not exist yet. C1 and A2 are
not — build those two, leave the placeholders honest.

### WP-12 — HR & expertise ◇ · Keep/Find · effort S–M

| ID | Item | Effort |
|---|---|---|
| B2 | **Workforce planning simulator** — age pyramid + retirement-wave projection from `getRetirementDate`, "hire N/year" slider | M |
| B3 | **Scientist workload view** — active projects, PI/Co-PI split, sanctioned value managed, overload flag (>4 active) | S–M |
| B5 | **Public staff profile pages** — read-only external view; a first step toward the transparency portal | S |

B1 and B4 are in **WP-1**. B5 is the natural on-ramp to **WP-14's** transparency work.

### WP-13 — Research operations ◇ · Keep · effort M–L

| ID | Item | Effort | Status |
|---|---|---|---|
| C3 | **Proposal evaluation rubric** — weighted criteria, evaluator comments, score roll-up through the review chain | M | ◇ makes the proposal workflow read like real underwriting |
| C2 | **Project milestones / Gantt** — reuse the `PhDMilestonePanel` pattern; `project_milestones` table; slippage flags | M | ◇ |
| C4 | **Output ↔ project linkage** — `scientific_outputs.project_id`, per-project output impact | M | ◇ |
| C6 | **Equipment booking calendar** | L | ⏸ no booking pain reported. Revisit when a technician or facilities head asks |
| C7 | **Equipment utilisation logging** | S–M | ⏸ adoption is weak without C6 — do them together or not at all |

C2 feeds C1's milestone-delay input, so **WP-11 C1 + WP-13 C2 pair naturally.**

**C2, C4 and the review-chain half of C3 are now specified in full** by
[history/plans/PROJECT-LIFECYCLE-PLAN.md](../history/plans/PROJECT-LIFECYCLE-PLAN.md) (`PL2`–`PL3`) — build them from
that brief, not as standalone items.

### WP-14 — Governance & records ◇ · Trust/Keep · effort S–M

| ID | Item | Effort |
|---|---|---|
| F3 | **Record-level change history** — the global audit exists; filter it per record on detail pages | S–M |
| D3 | **Audit export packs** — filterable compliance exports per module | S |
| D5 | **Decision → action closure analytics** — committee decisions to action items, closure rate and aging | S |
| D2 | **Document versioning + sign-off** — `documents.version` / `supersedes`, version history with access-tier checks | M |
| D4a | **Helpdesk SLA** — `sla_due_at` by category, aging strip in the ticket list | M |
| F2 | **Bulk edit + duplicate detection** — selection-mode bulk update RPC; fuzzy name/email flags at import | M |
| F4 | **Per-division data quality scorecards** — extend `DataHealthDigest` with per-division completeness and freshness | S |
| M | **Import guidance** — "what to upload next" from the health digest; freshness on empty lists; 5-row preview before commit | S |
| N/O | **Helpdesk and committee defaults** — default to *mine*; "meetings this week" on home; Kanban defaults to my cards | S |

**Why together:** every one of these is a small surfacing of data the system already holds.
Batched, they read as a single "the system now shows its work" release.

---

## 6. Work packages — Horizon 2–3 (structural)

### WP-15 — Semantic layer ◇ · Find · effort XL

The AHEAD-INTELLIGENCE-MASTER programme. **L4 is the layer that does not exist** —
everything else in that architecture already does. Phase detail in
[sources/INTELLIGENCE-PHASES.md](sources/INTELLIGENCE-PHASES.md).

| ID | Item | Phase |
|---|---|---|
| R3 | **Proactive executive digest** — deterministic, zero LLM | 1a ★ start here |
| R5 | **Entity layer for Ask** — resolved entities, not free-text matching | 1a ★ |
| — | **Production gate (D6)** | 1b ⛔ **blocker for everything after** |
| R1 | **Semantic business layer** — metric registry + catalog expansion; one governed definition per metric | 2 |
| R4 | **Institutional memory** — verified answers, curated and reusable | 3 |
| R2 | **Dashboard-embedded copilot** — "Explain this" with a context envelope | 4 |
| — | **Maturation** — scope decided at entry, evidence-driven | 5 |

**Read the guardrails in AHEAD-INTELLIGENCE-MASTER §9 before starting.** They are
mechanical checks, and the programme's own rule is that each phase gets its own executable
task plan before implementation.

### WP-16 — Universal search & knowledge graph ◇ · Find · effort XL

VISION §4. Needs **WP-4** (entity resolution) and **WP-15** (controlled vocabulary).

One query across people, projects, documents, datasets, equipment, samples — faceted, not
per-module · entity-resolved graph browsing (`/explore` is the seed) · point-in-time recall
("what did the institute know about X in 2019?") from version history · figure-level
retrieval inside micrographs, charts, spectra · **controlled vocabularies as a governed
object** — label drift between labs is the silent killer of network-wide retrieval, so this
one is a prerequisite for WP-19, not a nicety · saved searches, topic alerts, watched
entities.

### WP-17 — Multi-lab scalability ◇ · Base · effort L–XL

`P7` plus [../superpowers/2026-07-07-multi-lab-design.md](../superpowers/2026-07-07-multi-lab-design.md).

`labs` table + `lab_code` on `documents`, `divisions`, and new entities, with an `'AMPRI'`
backfill so nothing breaks · RLS policies gain a lab predicate · `user_profiles.lab_code` ·
per-lab collections · cross-lab queries as a Director/HQ capability.

**Write the design doc first.** This is a coordinated DB + RLS + UI change of the same class
as the HR column-casing debt — the kind that goes wrong when started as a migration.

### WP-18 — The record spine ◇ · Keep/Trust · effort XL

VISION §3, adoption Phase B. The largest body of work in this document, and the one that
turns SURYA from a management portal into an institutional record system.

| Capability | Note |
|---|---|
| **Project master file (e-file)** | Sanction, revisions, extensions, fund releases, progress reports, final report, utilisation certificate, audit notes in one chronology. **The highest-priority capture target** — today the institute's most valuable record is spread across email and paper |
| **Patent prosecution file** | Disclosure → prior-art → filing → office actions → responses → grant → annuity → licensing, every step dated. Today run from IP officers' personal spreadsheets. C5 in WP-1 is the first slice |
| **Digital lab notebook (ELN)** | Timestamped, versioned, witness-signed; mandatory metadata: project, instrument, material batch, personnel |
| **Dataset registry (FAIR)** | DMP per project, stable dataset IDs, embargoes, links to the publication or patent they underpin; "no data, no final report" as a workflow rule |
| **Sample & material registry** | Sample IDs with synthesis route, parameters, storage, disposal; chemical inventory tied to safety |
| **Instrument run records** | Auto-logged operator, time, parameters, linked to notebook entries |
| **Publication workflow file** | Draft → internal review → originality/IP check → submission → acceptance, all versions retained |
| **Thesis records** | Synopsis reviews, examiner reports, viva minutes, conferral, open-access repository |
| **Retention & disposal schedules** | Per Indian public-records rules: hot/warm/cold tiers, authorised disposal with an audit trail |
| **Tamper-evident audit** | Append-only / hash-chained notebooks, minutes, appraisal outcomes |
| **Format preservation** | PDF/A at ingest, legacy migration |
| **Cross-site backup** | Irreplaceable data replicated off one lab's server |

**The project master file has its implementation plan:**
[history/plans/PROJECT-LIFECYCLE-PLAN.md](../history/plans/PROJECT-LIFECYCLE-PLAN.md), phases `PL0`–`PL7`. It also
supplies the utilisation data WP-11 `C1` and `A3` were waiting on.

**Sequencing within WP-18:** project master file → patent prosecution file → everything
else. The first two are extensions of what exists; the rest are new subsystems.

### WP-19 — Federation & external reach ◇ · Reach · effort XL

VISION §5/§7, adoption Phase C. Needs **WP-16** and **WP-17**.

Secure external sharing (expiring links, watermarked PDFs, download controls, NDA-aware
defaults — replacing email attachments, today's biggest uncontrolled record leak) ·
public transparency portal generated from the same governed repository · auditor/funder
read-only exportable views, PFMS/CAG-ready, with utilisation-certificate generation · open
APIs for ERP/eHRMS/IRINS/PFMS interchange · mobile secure read access · federation layer for
cross-lab duplication checks and expertise discovery · network expertise directory · one
shared ontology with visible local extensions.

`E6` **Hindi interface (i18n)** belongs here too — ⏸ deferred, large perpetual surface, no
user request yet. Revisit when a Hindi-first user group is identified.

---

## 7. Ready-made phase compositions

Menus, not a schedule. Each is internally coherent and independently shippable.

| Composition | Contents | Delivers |
|---|---|---|
| **"Warm-up"** | WP-1 entire, plus WP-0's CI and mail-in items | Seven visible features and a green policy gate, in about a week |
| **"Operational"** | WP-2 → WP-5 | The system starts telling people what needs doing instead of waiting to be visited |
| **"Answers"** | WP-3 (P10 → P1 → P6) → WP-7 | Measured retrieval quality, then the UX that shows it off |
| **"Wayfinding"** | WP-4 → WP-6 | Get anywhere, share a URL, use it with a keyboard |
| **"Production-ready"** | WP-8 → WP-9 → WP-10 (F6) | Safe to hand to the institute unattended |
| **"Decision support"** | WP-11 (C1 + A2) + WP-13 (C2 + C3) | The Director's cockpit becomes genuinely evaluative |
| **"Show your work"** | WP-14 entire | Every record explains its own history — the strongest audit story |
| **"Next dissertation"** | WP-15 or WP-17 or WP-18 | Each is a research-scale project on its own |

**If you want one recommendation:** WP-1, then WP-2, then WP-0's CI item. That is the
cheapest path to a system that visibly earns its keep, and it leaves every other door open.

---

## 8. Deferred, with revisit triggers

Not rejected — waiting on a specific signal. Recorded so nobody re-litigates them, and so
nobody forgets them either.

| Item | Waiting on |
|---|---|
| `P8` pgvector hybrid | P1 shipped **and** paraphrase queries still missing on a measured gold set |
| `A4` what-if simulator | The Director explicitly asking for scenario analysis. Crosses the monitoring/optimisation boundary |
| `A5` PFMS auto-ingest | An F&A or PFMS export existing. Then it is routine — same machinery as Data Management |
| `A3` utilisation S-curves | Real utilisation figures. Render an honest empty state until then |
| `C6`+`C7` equipment booking & logging | A technician or facilities head asking. Do both or neither |
| `D6` DSC e-signature | PMS going institute-wide formal; needs vendor procurement |
| `E6` Hindi i18n | An identified Hindi-first user group |
| Self-hosted GoTrue | Hosted Supabase Auth becoming unacceptable to the institute |

---

## 9. Non-goals

Standing boundaries. Restating them here so a roadmap item never quietly crosses one.

- Not a payroll or finance system of record — no money moves through SURYA.
- No replacement of ERP/eHRMS transaction processing; records interchange only.
- No autonomous decisions or allocation optimisation.
- No real-time streaming — the system operates on governed, periodically ingested records.
- No centralising records across labs. Federation only.
- No server-rendered pages, no Node API tier, no `BrowserRouter`.
- Nothing that weakens the grounding invariant, the whitelist-only analytics rule, or
  record-level governance.
- Not a general document management system — `documents` is a registry and ingest queue.
- No native mobile app; the SPA is responsive and mobile access is read-only (WP-19).

---

## 10. Success criteria for the whole programme

From VISION §10. These are what "done" eventually means — useful as a sanity check on
whether a work package is actually moving the system toward anything.

1. A scientist can reconstruct, in minutes, the full evidence trail of any published claim
   from her lab: notebook → data → instrument log → sample → publication.
2. An auditor can extract a project's complete official file in two clicks.
3. A proposal can be checked against the entire network's prior work before sanction, under
   entitlement, with citations.
4. External partners receive governed, expiring, watermarked access — no email attachments.
5. Records survive staff retirement, format migration, and site failure without loss.
6. The system requires no scientist to do extra filing work.

---

## 11. Document history

| Date | Change |
|---|---|
| 2026-08-08 | Created. Merged nine future-facing documents into 20 work packages. Original item IDs preserved; source documents retained under `sources/`. Marked `P2`/`P3`/`P4`/`P5`/`P9` as shipped after verifying against the code — the source brief still lists them as proposals. |
| 2026-11-10 | Added `sources/PROJECT-LIFECYCLE-PLAN.md` (`PL0`–`PL6`): unified project lifecycle, PME role, funds ledger. Pointed WP-13 `C2`/`C3`/`C4` and the WP-18 project master file at it. No new work package. |
| 2026-11-10 | `PROJECT-LIFECYCLE-PLAN.md` revision 2: scientist workspace added as `PL1` (title-only start, notes, autosave, versions, readiness); later phases renumbered, now `PL0`–`PL7`. ULIP chain, scanned signatures and read-only co-PIs recorded. |
| 2026-11-11 | Added `sources/ENTERPRISE-AI-NATIVE-PLAN.md`: 63 scored items for enterprise and AI-native readiness, each mapped to the roadmap item it builds on. No new work package. |
| 2026-11-12 | Added `sources/COMMITTEE-MODULE-PLAN.md` (`CM0`–`CM8`): committee module from constitution order to closed tasks. Absorbs WP-14 `D5` and the committee half of `N/O`. No new work package. |
| 2026-11-26 | Added `sources/MISSING-FEATURES-PHASE-PLAN.md`: codebase-verified gap audit and 8-phase completion plan closing earlier SQL-only stubs, `/depth` & `/desk` hub shortcuts, wiring bugs, PMS 2026 edge gaps, and open Stage 7–8 items. |
