# Phase 2 — Quick Wins, Analytics & Governance: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the Phase 2 items that already have their data in SURYA and need no owner decision: grounded Ask SURYA answers with a printable brief, import and record history, audit export, ticket aging, a calendar list view, per-project health and risk, proposal scoring, and a real expertise-by-division heatmap.

**Architecture:** Almost all UI over data that is already loaded or already has an RPC. Pure derivations go in `src/lib/**` with unit tests; pages stay thin and use `useMemo`. No new tables. No migrations unless a task says so.

**Tech Stack:** React 19 + TS, Tailwind 4 tokens, recharts, `@react-pdf/renderer` (dynamic import), Vitest + Testing Library.

**Spec:** [`MISSING-FEATURES-PHASE-PLAN.md`](MISSING-FEATURES-PHASE-PLAN.md) §3 Phase 2. Checked against `fix/phase1-onedoor-pms` on 2026-12-03. Branch: `feat/phase2-quick-wins` (from the Phase 1 branch).

## Global Constraints

- Pages read via contexts or `src/lib/*` wrappers; no `supabase.` in `src/pages/**`.
- Semantic Tailwind tokens only (`DESIGN.md`); raw hex only in chart `fill` props.
- `useMemo` for all derived page data.
- Every new pure helper has a unit test next to it.
- Gate: `npm run lint`, `npm run build`, `npm test`, `python scripts/check_security_definer.py`.

## Review Focus

1. **Empty data.** Every new view (import history, aging strip, list view, scatter, heatmap, rubric table) shows a plain empty state, never a blank card or `NaN`.
2. **Unparseable money and dates** in projects (`"12.5 L"`, `""`, `"31.02.2027"`) are skipped by the scatter and health helpers, never plotted at 0.
3. **An Ask answer with no citations** reads "Not grounded in a document"; it is never labelled grounded.
4. **Ticket age on the boundary** (exactly 24 h, exactly 3 d) lands in one bucket only.
5. **A rubric score outside 1–10** is refused in the form before the RPC call.

## Dropped (already done or not real)

- `M` 5-row preview: `ImportFlow.tsx` step 2 is already a preview.
- `F4` per-division freshness: `DataHealthDigest` already shows it.
- `N/O` "Mine" filter on tickets exists (`TicketList.tsx:51`); only the default changes (Task B4).
- `E5` related-question chips: the RAG service returns none. Needs backend work; moved to Phase 7 (7.2).
- `F3` on committees and instruments: `entity_timeline` has rows for projects, staff, recruitment and `audit_log` entities. `StaffDetail` already has the tab. Only `ProjectDetail` is added (Task B2).

## Needs an owner decision (not in this plan)

- `B5` public staff profile: who can see it (institute only, or the internet) and which fields.
- `F2` bulk edit + fuzzy duplicate warning: which tables and fields may be changed in bulk.
- `C5` patent annuity tracker: who keeps the fee dates, and whether to follow the Indian Patent Office year-3-to-20 schedule.
- Chart cross-filter fixes across five analytics pages: the spec names no broken case. Needs a check of each page first.

---

## Part A — Ask SURYA (`E1`, `E5`)

### Task A1: Grounding badge

**Files:** Create `src/lib/ask/grounding.ts` + `.test.ts`; modify `src/pages/AskSurya.tsx` (next to the mode badge, ~line 157).

**Produces:** `groundingOf(a: Pick<AskAnswer, 'mode' | 'citations'>): { level: 'grounded' | 'partial' | 'none'; label: string }`
- `structured` → `grounded`, "From SURYA records".
- otherwise by distinct `citations` documents: ≥ 2 → `grounded`, "Grounded in N sources"; 1 → `partial`, "One source"; 0 → `none`, "Not grounded in a document".

- [ ] Test the four cases above, including two citations of the same document counting as one.
- [ ] Implement; render a `Badge` (`success` / `warning` / `danger`). Commit `feat(ask): show how grounded each answer is (E5)`.

### Task A2: Decision-brief PDF

**Files:** Create `src/lib/ask/briefPdf.tsx` + `.test.ts`; modify `src/pages/AskSurya.tsx`.

**Produces:** `AskBriefPdf({ question, answer, askedAt }: { question: string; answer: AskAnswer; askedAt: Date })` (a `Document`, same pattern as `src/lib/pms/delayReportPdf`), and `briefFileName(question: string, askedAt: Date): string` → `SURYA_brief_YYYY-MM-DD_<first 5 words, a-z0-9 joined by ->.pdf`.

- [ ] Test `briefFileName('What is the PhD count in IMD?', new Date('2026-12-03'))` → `SURYA_brief_2026-12-03_what-is-the-phd-count.pdf`.
- [ ] Implement. The PDF holds the question, answer text, mode, grounding label (A1), time, and each citation's title + page. A "Download brief" button per answered turn loads `@react-pdf/renderer` lazily. Commit `feat(ask): download an answer as a decision brief (E1)`.

---

## Part B — History, governance and daily views

### Task B1: Import history tab (`F1`)

**Files:** `src/pages/DataManagement.tsx`; test `src/pages/DataManagement.test.tsx`.

Uses `importEvents` from `useData()` (already loaded). New tab "Import history": table of file type, rows, uploaded by (email), when; newest first; empty state "No imports yet."

- [ ] Test: two events render newest first; none → empty text.
- [ ] Implement. Commit `feat(data): import history tab (F1)`.

### Task B2: Project change history (`F3`)

**Files:** `src/pages/ProjectDetail.tsx` (the `<Dossier>` call).

- [ ] Pass `timeline={{ entityType: 'project', entityId: project.ProjectID }}`. `npm run build` OK. Commit `feat(projects): timeline tab on the project dossier (F3)`.

### Task B3: Audit CSV export (`D3`)

**Files:** the page behind `/audit` (`PmsAuditLog`); move `rowsToCsv` from `src/lib/home/stage6.ts` to `src/utils/csv.ts` (keep its test, re-export not needed: update the two importers).

**Produces:** `downloadCsv(fileName: string, csv: string): void` in `src/utils/csv.ts`.

- [ ] Test `rowsToCsv` still escapes (move the existing test).
- [ ] Add "Export CSV" exporting the rows currently shown (after filters). Commit `feat(audit): export the audit log as CSV (D3)`.

### Task B4: Ticket aging strip and "Mine" default (`D4a`, `N/O`)

**Files:** Create `src/lib/helpdesk/aging.ts` + `.test.ts`; modify `src/pages/helpdesk/TicketList.tsx`.

**Produces:** `ageBucket(createdAt: string, now: Date): '<24h' | '1–3d' | '3–7d' | '>7d'` (age < 24 h; < 72 h; < 168 h; else) and `agingCounts(tickets, now)` over tickets with status `Open` or `InProgress`.

- [ ] Test boundaries: 23 h 59 m → `<24h`; exactly 24 h → `1–3d`; exactly 72 h → `3–7d`; exactly 168 h → `>7d`.
- [ ] Strip of four counts above the list; clicking one filters the list. `scopeFilter` defaults to `'mine'` unless `canAdmin(user)`. No migration: age is computed. Commit `feat(helpdesk): open-ticket aging strip; list opens on Mine (D4a, N/O)`.

### Task B5: Calendar list view (`WP-6 K`)

**Files:** `src/pages/Calendar.tsx` (`viewMode` at line 104); helper `groupByDay(events, fromIso, days = 30)` in `src/lib/calendar/listView.ts` + test.

- [ ] Test: events across three days group into three days in date order; past events excluded.
- [ ] `viewMode` gains `'list'`; a third toggle button "List"; render a `<ul>` per day with time, title, place. Commit `feat(calendar): list view (WP-6 K)`.

### Task B6: Document version shown (`D2`)

**Files:** the document list component that reads `documents` (find the one used by dossiers); its row type gains `version: number; supersedes: string | null`.

- [ ] Show `v{version}` next to the title and "replaces an earlier version" when `supersedes` is set. Upload-as-new-version is not in this task. Commit `feat(documents): show document version (D2)`.

---

## Part C — Portfolio, proposals and expertise

### Task C1: Per-project health (`C1`)

**Files:** `src/lib/home/stage6.ts` + test; `src/pages/Portfolio.tsx`.

**Produces:** `projectHealthScore(p: Project, todayIso: string): number` (the per-item rule already inside `portfolioHealthScore`: start 100, −40 past completion date, −35 utilised > sanctioned, floor 0). `portfolioHealthScore` averages it over active projects.

- [ ] Test: on-time and in-budget → 100; overdue → 60; overdue and over budget → 25; existing `portfolioHealthScore` tests still pass.
- [ ] Health column with a coloured dot (≥ 80 / ≥ 50 / below) on Portfolio rows. Commit `feat(portfolio): health score per project (C1)`.

### Task C2: Portfolio risk scatter (`A2`)

**Files:** Create `src/lib/analytics/riskScatter.ts` + test; modify `src/pages/ProjectsAnalytics.tsx`.

**Produces:** `riskScatterPoints(projects: Project[], todayIso: string): { id: string; name: string; elapsedPct: number; utilisedPct: number; sanctioned: number }[]` — active projects only; skip a project whose start/end dates or sanctioned cost do not parse.

- [ ] Test: a valid project gives the right percentages; one with `SanctionedCost: ''` and one with a bad date are skipped.
- [ ] recharts `ScatterChart`: x = time elapsed %, y = money used %, bubble size = sanctioned; a diagonal reference line (spending in step with time). Empty state when no points. Commit `feat(analytics): portfolio risk scatter (A2)`.

### Task C3: Proposal rubric scoring (`C3`)

**Files:** Create `src/lib/proposals/rubricApi.ts`; a `RubricPanel` in `src/components/proposals/RubricPanel.tsx` + test; mount in `src/pages/proposals/ProposalDetail.tsx`.

**Produces:** `listRubricScores(proposalId: string): Promise<RubricScore[]>` (`proposal_evaluations`), `scoreProposal(proposalId, { novelty, feasibility, impact, notes }): Promise<void>` (`proposal_rubric_score`). `RubricScore = { evaluatorUserId: string; novelty: number; feasibility: number; impact: number; notes: string; createdAt: string }`.

- [ ] Test: a score of 11 is refused with "Scores are whole numbers from 1 to 10." and no call; valid input calls `scoreProposal`; the table shows each evaluator and the mean of each column.
- [ ] Form shown only to roles the RPC accepts (`Director`, `PME`, `MasterAdmin`, `SystemAdmin`, `HOD`, `DivisionHead`, `EmpoweredCommittee`). Commit `feat(proposals): rubric scoring and comparison (C3)`.

### Task C4: Expertise × division heatmap (`B1`)

**Files:** `src/lib/home/stage6.ts` (replace `divisionExpertiseMatrix`) + test; `src/pages/DivisionsAnalytics.tsx`; read tags via `src/lib/expertise/api.ts` (add `listConfirmedTags()` if none exists).

**Produces:** `expertiseCoverage(staff: StaffMember[], tags: StaffTag[], terms: ExpertiseTerm[], topN = 12): { terms: string[]; rows: { division: string; counts: number[] }[] }` — confirmed tags only; columns are the `topN` most-tagged terms.

- [ ] Test: two divisions × three terms count correctly; unconfirmed tags ignored; staff with no division go to "Unassigned".
- [ ] Grid with cell shade by count and the number in the cell (a screen reader reads numbers, not colour). Update `/depth` to the new helper. CSV export via `rowsToCsv`. Commit `feat(divisions): expertise coverage heatmap (B1)`.

---

## Order and size

| Part | Tasks | Size |
|---|---|---|
| A | A1–A2 | S |
| B | B1–B6 | M |
| C | C1–C4 | M |

Parts touch different files and can run in parallel. One PR per part.
