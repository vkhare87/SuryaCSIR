# SURYA — Claude Operating Manual

> Single source of truth for working on this repo. Project rules + stack + folder map + conventions.

---

## Project

**SURYA** = institutional management + analytics dashboard for **CSIR-AMPRI** (CSIR research institute, Bhopal).
Two halves of the same app:

1. **HR analytics & data ops** — staff, divisions, projects, PhD students, equipment, scientific outputs, IP. Excel/CSV upload pipeline with cleaning UI.
2. **PMS (Performance Management System)** — multi-stage scientist appraisal: scientist self-report → Evaluation Committee (tiers I/II/III) → Empowered Committee final score, with a grievance/representation path. Three tracks: `STANDARD` (Sci B–F), `ANNEXURE_I` (Chief/Outstanding/Distinguished Scientist), `ANNEXURE_II` (Director).

Every staff member logs in and sees their role-scoped slice of the institute.

**User roles** (composite — a user can hold multiple, with one `active_role` driving the current dashboard):
`Director`, `DivisionHead`, `HOD`, `Scientist`, `Technician`, `HRAdmin`, `FinanceAdmin`, `SystemAdmin`, `MasterAdmin`, `Student`, `ProjectStaff`, `Guest`, `DefaultUser`, `EmpoweredCommittee`, `PME`.

`SystemAdmin` shows as **IT Admin**. HR Admin and IT Admin do the daily work; `MasterAdmin` also holds both roles and gets a task only while nobody covers its role (`duty_holders` / `caller_on_duty`, `20270102000001`). Only a MasterAdmin gives the roles in `GUARDED_ROLES`.

`PME` (project monitoring office) owns the project lifecycle but is **not an admin** — it has its own `caller_is_pme()` and must never be added to `proposals_caller_is_admin()`. Plan: `docs/history/plans/PROJECT-LIFECYCLE-PLAN.md`.

---

## Design System

Always read [DESIGN.md](DESIGN.md) before making any visual or UI decisions.
All font choices, colors, spacing, and aesthetic direction are defined there.
Do not deviate without explicit user approval. In QA/design-review mode, flag
any code that doesn't match DESIGN.md.

---

## Folder Map

**`docs/` is foldered by purpose** — index at `docs/README.md`:

| Folder | Holds | Authoritative about the system? |
|---|---|---|
| `docs/engineering/` | The system as built | **Yes.** If code disagrees, the doc is a bug |
| `docs/roadmap/` | `ROADMAP.md` (20 work packages), `VISION-ARCHITECTURE.md`, `sources/` | No — intent |
| `docs/operations/` | RAG setup tutorial, evaluation protocol | For running it |
| `docs/project/` | Dissertation / viva artifacts | Records of that phase only |
| `docs/history/` | Design records for shipped work | The *why*, not the *what* |

**Engineering suite** — read the relevant one before working in that area:

| Doc | Owns |
|---|---|
| `docs/engineering/app.md` | Product spec — vision, differentiator, phases, non-goals |
| `docs/engineering/architecture_addendum.md` | Architecture, layers, folder map, security, extension points |
| `docs/engineering/system_design.md` | Flows, all state machines, deployment, failure/scaling |
| `docs/engineering/api_spec.md` | PostgREST + every RPC signature + Ask SURYA HTTP endpoints |
| `docs/engineering/database_design.md` | All 169 tables (8-file 2026-11-21 baseline + stage 0–6 and 2026-11-22 migrations), 8 views, ER diagrams, indexes, migrations, retention |
| `docs/engineering/development_guide.md` | Setup, branching, testing, commits, PR checklist, debugging |
| `docs/engineering/coding_standards.md` | Expanded TS / Python / SQL conventions |
| `docs/engineering/FEATURES.md` · `STACK.md` · `access_matrix.md` · `role_features.md` | Plain-English feature guide · stack versions · RBAC access matrix · snapshot (`roleFeatures.test.ts`) |

**Planning new work?** `docs/roadmap/ROADMAP.md` is the single merged plan — every proposal
in the repo, grouped into work packages with dependencies and original item IDs preserved.
Add a new proposal to `docs/roadmap/sources/` and index it there; do not start a new
top-level plan document.

---

## Where Things Live

| Need | Path |
|------|------|
| New page/route | `src/pages/<Page>.tsx`, register in `src/App.tsx`, add nav in `src/components/layout/Sidebar.tsx` `NAV_SECTIONS` |
| PMS page | `src/pages/pms/<Page>.tsx` |
| Role dashboard | `src/pages/dashboards/<Role>View.tsx` |
| Shared UI primitive | `src/components/ui/<Name>.tsx` |
| Layout chrome | `src/components/layout/Layout.tsx` |
| PMS feature component | `src/components/pms/<Name>.tsx` |
| Modal/overlay (top-level) | `src/components/<Name>.tsx` |
| Context | `src/contexts/<Name>Context.tsx` (provider + `use<Name>` hook in same file) |
| PMS business logic | `src/lib/pms/{constants,permissions,scoring,validation}.ts` |
| File upload (any module) | register in unified registry via `src/lib/documents/registry.ts` (`documents` table = RAG ingest queue; see `docs/history/OVERHAUL-PLAN.md` T1) |
| Page access roles | `src/constants/access.ts` `ACCESS_MAP` — single source for nav + route guards |
| Domain types | `src/types/index.ts` (single barrel) |
| Pure utility | `src/utils/<name>.ts` (camelCase) |
| Supabase client | `src/utils/supabaseClient.ts` (module-level singleton) |
| New Supabase entity | type → `src/types/index.ts`; mapper → `dataMapper.ts`; load → `DataContext.tsx`; upload → `dataMigration.ts` |
| New migration | `supabase/migrations/<TS>_<name>.sql` (timestamp `YYYYMMDDHHMMSS`, after the 8-file baseline) — never edit a shipped baseline file |
| Bootstrap data (app needs it to run) | `supabase/seed/<NN>_<name>.sql` |
| Demo / sample data (dev only) | `supabase/mock/<NN>_<name>.sql` |

---

## Coding Rules

### TypeScript

- `strict`, `noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax` all on.
- `interface` for object shapes (entities, props, context types). `type` for unions and aliases.
- `import type { ... }` mandatory for type-only imports (`verbatimModuleSyntax`).
- `any` only in mapper / migration boundary layers (`dataMapper.ts`, `dataMigration.ts`). Never in UI/hooks.
- Generics on reusable data components (see `DataTable<T>`).
- Non-null assertion `!` only at root mount (`main.tsx`).

### React

- Function components only. No class components.
- **Pages** → `export default function`. **UI primitives, contexts, providers, hooks** → named export.
- **Context pattern** (used by every context):
  ```typescript
  const FooContext = createContext<FooContextType | undefined>(undefined);
  export function useFoo() {
    const ctx = useContext(FooContext);
    if (ctx === undefined) throw new Error('useFoo must be used within a FooProvider');
    return ctx;
  }
  ```
- `useMemo` for **all** derived/computed data in pages (filter + aggregate). This is the primary perf pattern.
- `useState(() => localStorage.getItem(...))` lazy initializer for persisted state.
- `useEffect` with cleanup for event listeners.
- Pages consume data via `useData()` only — **never** call Supabase directly from a page. Tables load when a mounted component first reads the field, so destructure only what you show.
- Match people with `refersToStaff()` (`src/utils/analytics.ts`): the staff link decides, never a part of a name.
- ESLint disables: `react-refresh/only-export-components` (top of context files), `react-hooks/exhaustive-deps` (only when omission is intentional and infinite-loop preventing).

### Naming

- Files: pages/components `PascalCase.tsx`; contexts `PascalCaseContext.tsx`; utils `camelCase.ts`; types `index.ts`.
- Components & types: `PascalCase`. Hooks: `use` + `PascalCase`. Vars/functions: `camelCase`. Module constants: `SCREAMING_SNAKE_CASE`.
- **Entity field names match Excel/Supabase casing** — HR tables use quoted CamelCase (`StaffMember.ID`, `StaffMember.DOJ`, `DivisionInfo.divCode`). PMS tables use snake_case (`pms_reports.scientist_id`). This split is intentional — the HR schema mirrors source Excel headers; PMS is fresh.

### Imports

Order (not enforced — observed pattern):
1. React + third-party (`react`, `lucide-react`, `clsx`, `motion`, `recharts`)
2. Internal contexts (`../contexts/AuthContext`)
3. Internal components (`../components/ui/Cards`)
4. Internal utils (`../utils/dateUtils`)
5. Internal types (`../types`)

No path aliases. Always relative imports.

### Styling

- Tailwind CSS 4 only. No CSS modules, no styled-components, no inline `style={{}}` except for dynamic numeric values.
- `clsx` for conditional class composition. `tailwind-merge` available but not yet in active use.
- **Always use semantic token classes**: `bg-surface`, `text-text-muted`, `border-border`, `text-brand-blue`. **Never** raw color: `bg-white`, `text-gray-500`, `text-blue-700`. Raw hex only in `index.css` and chart `fill` props.
- Theme via class on `<html>` (`light` / `dark`). Density via `data-density` attribute on `<html>`.
- Animations: `framer-motion` (`<motion.div>`, `<AnimatePresence>`).

### Error Handling

- Async data loading: `try / catch` with `console.error`, fall back to empty arrays. (Note: surfacing errors to UI is open tech debt — see Tech Debt below.)
- File parsing (`parseFile`): never reject; resolve `{ success: false, error: string }`.
- Detail pages: not-found inline UI + back button when route param doesn't match.
- Form errors: `useState('')` + render in JSX. A single `ErrorBoundary` wraps the app in `src/main.tsx`; there are no per-page boundaries.

### Comments

- Default: write none. Code self-documents.
- JSDoc only on utility functions in `utils/` (e.g. `parseDate`, `staffNameMatchesAuthor`). Not on components or hooks.
- `// --- N. Section Name ---` dividers in long pages.
- `// TODO:` for planned work. `// Hardcoded ... for now` for temporary impls.

---

## Database

- **Source of truth**: `supabase/migrations/` — the consolidated 8-file 2026-11-21 domain baseline (`20261121000001`…`20261121000008`: `extensions_helpers`, `auth_rbac`, `hr_workforce`, `pms_awp`, `committees_helpdesk`, `projects_proposals_lifecycle`, `calendar_recruitment_ops`, `rag_documents_views_rpcs_policies`). Earlier migrations (including the 93 pre-checkpoint files) live in `supabase/migrations_archive/` (`2026-11-21/`) for reference only; existing remote databases reconcile via `supabase migration repair` per `supabase/ops/README.md`.
- **Apply**: `supabase db push` (CLI, tracks what's applied — the only sanctioned path). `supabase db reset` for a full local rebuild. Never paste SQL into the Dashboard SQL Editor — that's exactly how the live project silently drifted from the repo before the 2026-07-12 restructure.
- **Bootstrap data**: run `supabase/seed/*.sql` after the schema — creates helpdesk routing defaults + an OPEN appraisal cycle. First SystemAdmin is created via Dashboard → Authentication → Users, then promoted (see `supabase/ops/README.md`).
- **Add new migration**: new timestamped file after stage 08. Never edit a shipped baseline file.
- **RLS is mandatory** on every table. New tables ship with RLS enabled and an explicit policy block.
- **Every `SECURITY DEFINER` function opens with an authorization block**, client-supplied actor ids must equal `auth.uid()::text`, and never add a blanket `GRANT ALL`. Details and the incidents behind them: `supabase/CLAUDE.md`.
- **Auth source of truth**: Supabase Auth. App roles live in `user_roles` (composite PK `(user_id, role)`). Active role + flags live in `user_profiles`.
- **Auto-register**: on every `auth.users` INSERT, trigger creates `DefaultUser` row in `user_roles` and `user_profiles` row.
- **HR tables**: quoted CamelCase columns (`"divCode"`, `"StaffName"`) — mirrors Excel.
- **PMS tables**: snake_case (`scientist_id`, `cycle_id`).
- **PMS state machine** (in `pms_reports.status`, 2026 guidelines): `DRAFT → SUBMITTED → UNDER_EVALUATION_COMMITTEE_REVIEW → EMPOWERED_COMMITTEE_REVIEW → FINALIZED`, plus terminal `NOT_ASSESSED` (duty days < 90) and `FINALIZED ⇄ UNDER_GRIEVANCE_REVIEW` (representation within 15 days). Transitions are atomic via SECURITY DEFINER RPCs (`pms_submit_report`, `pms_assign_evaluators`, `pms_finalize_report`, `pms_mark_not_assessed`, `pms_record_non_submission`, `pms_submit_representation`, `pms_resolve_representation`). Scores are integers 0–100; absolute cycle lock after Nov 30. Never patch `status` directly from the client. See `.claude/skills/pms-data-model/SKILL.md`.

---

## Do / Don't

**Do**
- Use `useData()` from pages, never Supabase directly.
- Wrap all derived data in `useMemo`.
- Use semantic Tailwind tokens, not raw colors.
- Add new entities through the 4-file dance: type → mapper → context → migration uploader. Demo rows go in `supabase/mock/`, not in `src/`.
- Validate session via `supabase.auth.getSession()` — not `localStorage`.
- Enable RLS on every new table from the first migration.

**Don't**
- Don't store role decisions in `localStorage` (spoofable).
- Don't edit a shipped `supabase/migrations/` baseline file — add a new timestamped migration.
- Don't drive PMS status transitions from the client — call the RPC.
- Don't introduce `BrowserRouter` — `HashRouter` is intentional for static hosting.
- Don't add `tailwind.config.js` — Tailwind 4 config lives in `vite.config.ts` + CSS variables in `src/index.css`.
- Don't commit `.env`, `dist/`, or `node_modules/`.

---

## Environment

`VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` in `.env` at repo root. The Setup Wizard fallback writes them to `localStorage` (`surya_supabase_url`, `surya_supabase_anon_key`) — acceptable for dev, deprecated for prod.

---

## Health Stack

- typecheck: `npm run build` — **`npx tsc --noEmit` passes vacuously** under the
  project-references layout, so it proves nothing. `npm run build` runs `tsc -b`.
- lint: `npm run lint` (`eslint .` — covers `scripts/` and configs too, not just `src/`)
- test: `npm test` — 228 files, 1,640 tests (as of 2026-12-25; includes ~40 PGlite DB test files). Every
  migration applied to an in-process Postgres (PGlite + Supabase shims, `scripts/db/pgliteHarness.ts`),
  then RLS/RPC tests and `supabase/tests/*.sql` — no Docker or Supabase CLI needed
- python: `.venv/Scripts/python.exe -m pytest` inside `rag/` (308 tests) and `ingest/` (45 tests) — use the 3.12 venvs, not the default 3.14 (PyMuPDF has no 3.14 wheel)
- policy audit: `python scripts/check_security_definer.py`

---

## .claude/

| Folder | Contents |
|--------|----------|
| `.claude/agents/` | `supabase-migrator`, `pms-feature-builder`, `ui-component-author` |
| `.claude/commands/` | `/new-migration`, `/add-page`, `/lint-fix` |
| `.claude/skills/` | `pms-data-model`, `supabase-rls-patterns`, `ui-design-system` |

Read the relevant `.claude/skills/*` before working on PMS, RLS, or new UI primitives.

---

## Known Tech Debt

**Open:**
- **HR column casing**: `"divCode"`, `"DOJ"`, `"CompletioDate"` (typo) etc. — quoted CamelCase, mirrors source Excel. Renaming to snake_case is a coordinated DB-migration + code-change task; out of scope for now.
- **RAG production host not yet stood up.** The full loop *is* proven E2E — document row → worker → parse → PageIndex tree → `indexed` → Ask SURYA answers with a page-level citation, on real institute data (2026-08-05, `docs/project/VIVA-PLAN.md`). What remains is host provisioning: migrations applied, `SUPABASE_SERVICE_KEY`, native DLLs allowed past WDAC, and **a GPU** — CPU-only Ollama measured 3–4 min/question. Runbook: `deploy/README.md`.
- **M4b duplication precision below target** — 0.38–0.41 vs a 0.60 target (`rag/eval/eval_report.md`). Recall (0.90) and citation hit-rate (0.93–1.00) are met.

---

*Refresh this doc when conventions shift. It is read by every Claude session.*

---

## Browser

Use the built-in browser (`mcp__Claude_Browser__*`) for all web browsing.
Never use mcp__claude-in-chrome__ tools.

---

Coding behavior guidelines: use the `karpathy-guidelines` skill.

---

## Skill routing

When the user's request matches an available skill, invoke it via the Skill tool.

- Brainstorming / new features → `brainstorming`
- Plans → `writing-plans`
- Bugs/errors → `systematic-debugging`
- Code review/diff check → `/code-review`
- Security review → `/security-review`
- Cleanup → `/simplify`
- Run / check the app → `/run` or the built-in browser
