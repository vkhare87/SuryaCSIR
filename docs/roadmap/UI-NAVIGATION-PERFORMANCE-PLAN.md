# SURYA — Phase-Wise UI, Navigation, Performance & Scalability Master Plan

_Actionable architecture and UX roadmap to take SURYA from a single-institute thick-client SPA to a sub-second, multi-division / multi-lab enterprise platform._

---

## Executive Diagnosis: Where Time, Memory, and Clarity Are Lost Today

1. **Thick-Client Boot Waterfall (`DataContext.tsx`):** On login, `DataContext` issues ~28 paged `fetchAll()` table scans (`1,000` rows/page) into browser memory and computes KPIs via React `useMemo`. As records exceed 5,000–20,000 rows, initial load latency, GC pressure, and PostgREST load grow linearly.
2. **Dense Navigation Surface (48 `ACCESS_MAP` Routes):** Multi-role users (`Director`, `HOD`, `MasterAdmin`) see deep sidebar groups across HR, Research Operations, Appraisal, Governance, Intelligence, and Data Ops—creating cognitive overhead for routine approvals.
3. **Monolithic Page Components:** `Intelligence.tsx` (775 lines), `Divisions.tsx` (745 lines), `ProposalWorkspace.tsx` (717 lines), and `ProjectDetail.tsx` (541 lines) bundle multiple sub-views, chart libraries, and forms into single state trees, causing unnecessary re-renders on every filter keystroke.
4. **Unvirtualized Client-Side Tables & Heavy Bundle Chunks:** `DataTable` sorts/filters in memory and renders all rows of the current page; `recharts`, `@nivo/calendar`, `react-d3-tree`, `react-force-graph-2d`, `pdfjs-dist`, `tesseract.js`, and `@react-pdf/renderer` add substantial bundle weight when not aggressively route-chunked.

---

## Phase 1 — Quick Wins: Server-Aggregated KPIs & Navigation Clarity (Weeks 1–2)

### UI & Navigation Improvements
1. **Task-First Top-Level Sidebar Grouping (Max 5 Primary Buckets):**
   - Consolidate the sidebar into 5 predictable pillars tailored to `activeRole`:
     1. **My Desk** (`/`, `/work`, `/me`, `/desk`, `/calendar`) — *"What needs my action today?"*
     2. **Projects & R&D** (`/proposals`, `/projects`, `/reports`, `/portfolio`, `/lessons`, `/rnd-monitor`)
     3. **People & Appraisal** (`/staff`, `/staff/project`, `/staff/posts`, `/phd`, `/pms`, `/pms/awp`)
     4. **Institute & Governance** (`/divisions`, `/facilities`, `/partnerships`, `/committees`, `/rooms`, `/helpdesk`)
     5. **Intelligence & Admin** (`/ask`, `/intelligence`, `/explore`, `/data`, `/admin/*`)
   - Pin a persistent **"Pending Approvals (`N`)"** pill in the top header bar wired directly to `my_decisions()` so Directors, HODs, PME, and Finance never hunt through menus for pending sign-offs.
2. **Role-Scoped Quick Switcher Indicator:** Display a subtle color-coded role pill in the top header (`Acting as: PME` / `Acting as: HOD · MSE`) with 1-click role switch and visual confirmation that UI controls strictly reflect `activeRole`.
3. **Unified Empty, Error & Retry States:** Replace silent fallbacks with `<EmptyState variant="error" onRetry={...} />` across all secondary panels (`ProjectDetail`, `HomeContext` widgets, `AWPInbox`).

### Performance Improvements
1. **Instant KPI First Paint via `institute_dashboard_summary()` (Shipped in `20261215000001`):**
   - Wire `DirectorView`, `HoDView`, `PMEView`, and `MasterAdminView` hero KPI cards to `loadDashboardSummary()` (`src/lib/dashboard/summaryApi.ts`)—1 lightweight Postgres SQL call (~15ms) instead of waiting for 28 table scans.
2. **Route-Level Code Splitting for Heavy Libraries:**
   - Ensure `ExploreGraph` (`react-force-graph-2d`), `Intelligence` (`recharts` + `@nivo/calendar`), `AWPImport` (`tesseract.js` + `pdfjs-dist`), and all PDF exporters (`@react-pdf/renderer`) load via dynamic `import()` only when clicked/opened.

**Expected Impact:** 50–70% faster dashboard First Meaningful Paint; 40% fewer clicks to reach pending approvals.

---

## Phase 2 — Decomposing `DataContext` into Lazy Domain Slices & Server Pagination (Weeks 3–5)

### Architecture & Performance Improvements
1. **Retire Eager 28-Table Boot Loading (`DataContext` → On-Demand Slices):**
   - Keep only tiny lookup dictionaries eager at login: `divisions` (~15 rows), `holidays` (~25 rows), and the user's own `staff` row (1 row).
   - Convert `committees`, `tickets`, `phd`, `outputs`, `partnerships`, `facilities`, `recruitment`, and `import_events` to **lazy slice activation** (`useDataSlice('committees')`), matching the proven `ensureLoaded()` pattern already used in `AWPContext` and `HomeContext`.
2. **Server-Side Pagination, Search & Sorting (`DataTable` v2):**
   - Introduce a `ServerDataTable` mode backed by PostgREST `count: 'exact'`, `.ilike(...)` / full-text `tsvector` indexes, `.order(...)`, and `.range(offset, offset + pageSize - 1)` for high-growth tables (`scientific_outputs`, `tickets`, `project_staff`, `pms_audit_log`, `platform_audit_log`).
3. **Stale-While-Revalidate (SWR) Cache Layer:**
   - Add lightweight query caching (keyed by `[userId, activeRole, slice, params]` with 60s `staleTime` and invalidation on RPC mutation) using either `@tanstack/react-query` or a small custom hook, eliminating redundant refetches on back-navigation.

### UI & Navigation Improvements
1. **Persistent Split-Pane Master-Detail for Queues:**
   - Convert `/proposals`, `/helpdesk`, `/pms/awp/inbox`, and `/staff/project` (`Engagements` + `Work Reports`) into split-pane review workspaces (list on left, detail + approve/return actions on right) so approvers can process 20 items sequentially without page transitions or scroll-position loss.
2. **URL-Synced Saved Filter Views:**
   - Add 1-click preset chips on major rosters (`Expiring < 90d`, `Overdue Reports`, `My Division`, `Unlinked Records`) persisted in URL query parameters so Directors and PME can bookmark and share exact filtered views.

**Expected Impact:** 80%+ reduction in initial network payload and browser RAM; smooth handling of 100,000+ rows per table.

---

## Phase 3 — Workflow Ergonomics, Monolith Decomposition & Accessibility (Weeks 6–8)

### UI & Code Modularity Improvements
1. **Decompose Monolithic Pages into Cohesive Feature Sub-Modules:**
   - Break `Intelligence.tsx` (775 lines), `Divisions.tsx` (745 lines), and `ProposalWorkspace.tsx` (717 lines) into lazy-loaded tab modules (`<Suspense>` per tab) so inactive tabs mount zero DOM nodes and run zero chart calculations.
2. **Guided Multi-Step Steppers for High-Stakes Forms:**
   - Add explicit stage progress bars and inline CSIR rule checklists on:
     - Proposal submission (`Draft → Readiness Check → Budget → Signed PDF → Submit`)
     - Project Staff engagement & extension (`Sanctioned Slot Check → §3.3 Rules → Selection Committee → Engage / Extend`)
     - PMS Appraisal (`Part I Verify → Auto-Fill Records → Questionnaire → Annexures → Sign & Submit`)
3. **Row Virtualization for Large Client Tables & Command Palette:**
   - Virtualize long lists (`>100` rows) in `DataTable` and `CommandPalette` to keep frame times under 16ms on lower-spec institute desktop PCs.
4. **Full WCAG 2.1 AA Keyboard & Screen-Reader Pass:**
   - Add skip-to-content link, `aria-live="polite"` toast/status regions, keyboard-navigable chart summaries (data-table toggle on every chart card), and high-contrast print stylesheets (`@media print`) for official CSIR office orders and dossiers.

**Expected Impact:** Zero UI jank on older institute hardware; dramatic reduction in form submission errors and support tickets.

---

## Phase 4 — Multi-Lab Scalability, Caching & Real-Time Observability (Weeks 9–12)

### Scalability & Infrastructure Improvements
1. **Materialized Views / Rollup Tables for Executive Analytics:**
   - Move expensive cross-table analytics (`Intelligence`, `WorkforcePlanning`, `Portfolio` risk scatter, `DivisionScorecard`) into nightly/trigger-refreshed Postgres materialized views (`mv_division_metrics`, `mv_portfolio_health`, `mv_staff_trajectory`) with `CONCURRENTLY` refresh.
2. **Multi-Worker RAG & Ingest Horizontal Scaling:**
   - Run 2+ `rag/worker.py` instances safely using the new `rag_claim_next_document()` (`FOR UPDATE SKIP LOCKED`) RPC (`20261215000001`), backed by a dedicated GPU Ollama host and structured JSON logs + worker-down alerts in `/admin/platform`.
3. **Multi-Lab Tenant Isolation (`lab_code`):**
   - Introduce `lab_code` scoping into `user_roles`, `caller_lab_code()`, RLS policies, and `rag/scope.py` (replacing hardcoded `LAB = "AMPRI"`) so multiple CSIR laboratories can share one federated deployment or run sovereign nodes feeding CSIR HQ.
4. **E2E & Load Testing Gate in CI:**
   - Add Playwright E2E smoke tests (`login → change-password → proposal → sanction → engagement/extend → work-report → PMS`) and k6/Locust load tests targeting 200 concurrent institutional users with `<300ms` p95 PostgREST latency.
