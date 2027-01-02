# Admin Role Split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** HR Admin and IT Admin do the daily work; MasterAdmin can do everything but gets a task only when nobody else has the role.

**Architecture:** One new migration adds the "covered" rule as two SQL functions, guards the two role-giving RPCs, and replaces the functions that send work to MasterAdmin. The client reads one RPC for coverage, uses it in `deriveMyActions`, and shows a short MasterAdmin home. "Work as" uses the existing `setActiveRole`.

**Tech Stack:** React + TypeScript strict, Tailwind 4 semantic tokens, Supabase Postgres, Vitest, PGlite database tests.

**Spec:** `docs/superpowers/specs/2027-01-02-admin-role-split-design.md`

## Global Constraints

- Branch `feat/admin-role-split`, cut from `feat/one-todo-list` (PR 59). Merge PR 59 first.
- All SQL goes in one new file, `supabase/migrations/20270102000001_admin_role_split.sql`. Never edit an older migration. To replace a function, copy its **newest** definition in full and change only the lines named here.
- Every `SECURITY DEFINER` function opens with an authorization check and pins `search_path`; grants are explicit. An internal helper has `EXECUTE` revoked and a reason in `EXEMPT` in `scripts/check_security_definer.py`.
- Guarded roles, exactly: `Director`, `HRAdmin`, `FinanceAdmin`, `SystemAdmin`, `MasterAdmin`.
- Label of `SystemAdmin`, exactly: `IT Admin`. The code name does not change.
- Do not touch the live database. A merge to `main` applies the migration to it: ask the owner first.
- Semantic Tailwind classes only. Read `DESIGN.md` before Task 5.

## Review Focus

1. The only HR Admin has never signed in: the HR task reaches MasterAdmin and the HR Admin. (Task 1)
2. The only HR Admin has left the institute: the task reaches MasterAdmin. (Task 1)
3. MasterAdmin also holds `HRAdmin` automatically and a real HR Admin exists: no HR task, reminder or helpdesk ticket goes to MasterAdmin. (Tasks 1, 3)
4. An IT Admin edits a scientist's division while that person also holds a guarded role: allowed, because no guarded role is added or removed. (Task 2)
5. The coverage read fails: MasterAdmin sees more tasks, never fewer, and "Some items did not load" shows. (Task 4)

---

### Task 1: The "covered" rule

**Files:** Create the migration. Test: `scripts/db/adminRoleSplit.db.test.ts`. Modify `scripts/check_security_definer.py`.

**Interfaces — produces:**
- `public.duty_holders(p_roles text[]) RETURNS TABLE(user_id uuid)` — internal, `SECURITY DEFINER`, not executable by `authenticated`. Distinct real holders of any of `p_roles`, plus every MasterAdmin when none of those holders has signed in and is not archived. A holder who is also MasterAdmin is not a real holder of `HRAdmin` or `SystemAdmin`. Includes people with an acting charge today (`acting_assignments`) for `Director`.
- `public.caller_on_duty(p_roles text[]) RETURNS boolean` — `SECURITY DEFINER`, executable by `authenticated`; `auth.uid()` is in `duty_holders(p_roles)`; false when signed out.
- `public.admin_role_cover() RETURNS TABLE(role text, holders integer, covered boolean)` — MasterAdmin only, else raises `not authorized`. One row each for `Director`, `HRAdmin`, `SystemAdmin`, `FinanceAdmin`, `PME`, `BD`. `holders` counts real holders.

- [ ] **Step 1: Write the failing tests.** Fixture users: master (`MasterAdmin`, `HRAdmin`, `SystemAdmin`), hr (`HRAdmin`), scientist, acting Director. Assert:
  - no hr user → `caller_on_duty(['HRAdmin'])` is true for master;
  - hr holds the role, `last_seen_at` NULL → true for master **and** hr;
  - hr has signed in → false for master, true for hr;
  - hr has signed in but their `staff.archived_on` is set → true for master;
  - no Director row, acting Director has signed in → false for master, true for the acting Director;
  - `caller_on_duty(['HRAdmin','Director'])` is false for master when only one of the two is covered;
  - `duty_holders` raises `permission denied` for an authenticated caller;
  - `admin_role_cover()` raises for hr, and gives master `{role:'HRAdmin', holders:1, covered:true}` in the signed-in case.
- [ ] **Step 2:** Run `npx vitest run scripts/db/adminRoleSplit.db.test.ts`. Expected: FAIL, function does not exist.
- [ ] **Step 3:** Write the three functions and grants. Add `duty_holders` to `EXEMPT` with the reason "internal helper, EXECUTE revoked".
- [ ] **Step 4:** Run the test and `python scripts/check_security_definer.py`. Expected: PASS and OK.
- [ ] **Step 5:** Commit `feat(db): know which admin roles are covered`.

### Task 2: Guard the giving of roles

**Files:** the migration; the same test file; `supabase/ops/README.md` only if its text becomes wrong.

**Interfaces — produces:** same signatures of `admin_set_user_roles(uuid, text[], text, text)` and `approve_access_request(uuid, text[], text)`.

Changes, both functions: a caller without `MasterAdmin` who adds or removes a guarded role gets `only a MasterAdmin can give or remove this role: <role>`. When the given roles include `MasterAdmin`, also add `HRAdmin` and `SystemAdmin`.
Changes, `admin_set_user_roles` only: add `BD` to `v_allowed`; guards 3a and 3b count `MasterAdmin` alone (messages `cannot remove your own MasterAdmin role`, `cannot remove the last MasterAdmin`).
Migration data step: give `HRAdmin` and `SystemAdmin` to every present MasterAdmin, `ON CONFLICT DO NOTHING`. Leave `active_role` as it is.
Holidays: replace the three policies `holidays_insert`, `holidays_update`, `holidays_delete` so that `HRAdmin` passes as well.

- [ ] **Step 1: Write the failing tests:**
  - SystemAdmin gives themselves `MasterAdmin` → raises; the same through `approve_access_request` with `['HRAdmin']` → raises and the request stays `PENDING`;
  - SystemAdmin removes `Director` from a person → raises;
  - SystemAdmin changes `Scientist` to `HOD` with a division → works; changes only the division of a person who is `['Scientist','FinanceAdmin']` → works;
  - MasterAdmin gives `MasterAdmin` → the person has all three roles;
  - MasterAdmin gives `BD` → works;
  - the last MasterAdmin takes off their own role → raises;
  - HRAdmin inserts a holiday → works; Scientist → denied.
- [ ] **Step 2:** Run the file. Expected: the new tests FAIL.
- [ ] **Step 3:** Write the SQL.
- [ ] **Step 4:** Run the file plus `scripts/db/projects.db.test.ts` and `scripts/db/roleHomesSecurity.db.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit `fix(db): only a MasterAdmin gives admin roles`.

### Task 3: Send tasks and reminders by the rule

**Files:** the migration; the same test file; `docs/engineering/database_design.md`.

**Interfaces — consumes:** `duty_holders`, `caller_on_duty`.

In each function replace only how people are chosen:

| Function | Change |
|---|---|
| `my_decisions` | each `has_any_role(ARRAY[X, 'MasterAdmin'])` → `caller_on_duty(ARRAY[X])`; `['BD','Director','MasterAdmin']` → `caller_on_duty(ARRAY['BD','Director'])`; for room and hospitality requests the two lines `caller_is_committee_authority()` and `has_any_role(ARRAY['MasterAdmin','SystemAdmin'])` → `caller_on_duty(ARRAY['Director','HRAdmin','SystemAdmin'])` |
| `my_change_steps`, `my_closure_items` | keep `project_change_caller_may_act`, and add: the caller is not MasterAdmin, or `caller_on_duty` for the step: `FINANCE` → `FinanceAdmin`; `DIRECTOR_APPROVAL`, `DIRECTOR_FORWARD` → `Director`, `PME`; any other kind → `PME` |
| `notifications_sweep` | `HRAdmin/MasterAdmin` → `duty_holders(['HRAdmin'])`; `Director/MasterAdmin` → `['Director']`; `PME/MasterAdmin` → `['PME']`; `Director/HRAdmin/MasterAdmin` (two places) → `['Director','HRAdmin']`; HOD and DivisionHead parts stay |
| `notifications_sweep` (the two joins on `CASE s.kind`), `pme_execution_sweep` | each single role X → `duty_holders(ARRAY[X])`, so that a step of a role that nobody has reaches MasterAdmin |
| `pms_timeline_sweep`, `contract_notice_sweep`, `ask_scope_sweep`, `outside_engagement_sweep` | HR part → `duty_holders(['HRAdmin'])` |
| `bd_expiry_and_deadline_sweep` | the same role lists without `MasterAdmin`, through `duty_holders` |
| `route_ticket` | for `HRAdmin` and `SystemAdmin`, and for a routing target of kind `role`: take the first `duty_holders(ARRAY[role])` user who has signed in, else the first one |

- [ ] **Step 1: Write the failing tests.** With signed-in hr, finance, PME, BD and Director users: a submitted proposal, a `FINANCE` change step, a contract that ends inside the notice time, and a helpdesk ticket for HR give **no** decision, step, notification or ticket to master, and give one to the right person. Delete finance's role row: the `FINANCE` step is in master's `my_decisions()` and `my_change_steps()`. Delete hr's role row: the contract notice and the ticket go to master. Delete PME's role row: the reminders of `pme_execution_sweep` go to master.
- [ ] **Step 2:** Run the file. Expected: FAIL.
- [ ] **Step 3:** Write the SQL. Update the function list in `database_design.md`.
- [ ] **Step 4:** Run `npx vitest run scripts --maxWorkers=4` and `python scripts/check_security_definer.py` at the same time. Expected: PASS. An older test that expects MasterAdmin in a list beside a signed-in holder is changed to the new rule, with a `Ruling:` line; any other failure is a fault in the SQL.
- [ ] **Step 5:** Commit `feat(db): send work to MasterAdmin only when a role is not covered`.

### Task 4: The to-do list in the app

**Files:** Create `src/lib/access/roleCover.ts` and `src/lib/access/roleCover.test.ts`. Modify `src/lib/dashboard/myActions.ts`, `src/contexts/HomeContext.tsx` and their tests.

**Interfaces — produces:**
- `interface RoleCover { role: Role; holders: number; covered: boolean }`
- `fetchRoleCover(): Promise<RoleCover[]>` — calls `admin_role_cover`, throws on error.
- `HomeContext` value gets `roleCover: RoleCover[] | null` (null = not MasterAdmin, not loaded, or failed).
- `MyActionsInput.coveredRoles?: Role[]` — default `[]`, which means MasterAdmin gets everything.

- [ ] **Step 1: Write the failing tests.** For `role: 'MasterAdmin'`: `coveredRoles: ['PME']` hides `prop-review-*` and `prop-sanction-*`; `['Director']` hides `pr-review-*`; `['HRAdmin']` hides `retire-*` and `contract-*`; no `coveredRoles` keeps all. For `role: 'PME'`, `coveredRoles: ['PME']` changes nothing. In `HomeContext.test.tsx`: active MasterAdmin and a failed `admin_role_cover` → tasks stay and `todoIncomplete` is true; active Scientist → the RPC is not called.
- [ ] **Step 2:** Run both test files. Expected: FAIL.
- [ ] **Step 3:** Implement. Load the cover in `refreshHome` beside the other RPCs, only when `activeRole` is `MasterAdmin`, and load again when `activeRole` changes.
- [ ] **Step 4:** Run both files. Expected: PASS.
- [ ] **Step 5:** Commit `feat(home): MasterAdmin sees only tasks that nobody else has`.

### Task 5: Short home page and "Work as"

**Files:** Create `src/components/home/WorkAs.tsx`, `src/components/home/RolesNotGiven.tsx` and `src/pages/dashboards/MasterAdminView.test.tsx`. Rewrite `src/pages/dashboards/MasterAdminView.tsx`. Modify `src/pages/Dashboard.tsx`.

**Interfaces — consumes:** `useHome().roleCover`, `useAuth().setActiveRole`, `ROLE_ROUTES`, `ROLE_LABELS`. **Produces:** `WorkAs()` and `RolesNotGiven()`, named exports without props.

- `WorkAs`: null unless `roles` includes `MasterAdmin`. Heading `Work as`, three buttons `HR Admin`, `IT Admin`, `Everything` (= `MasterAdmin`); the active one has `aria-pressed="true"`. A press calls `setActiveRole`, then goes to `ROLE_ROUTES[role]`. `Dashboard.tsx` shows it at the top for `MasterAdmin`, `HRAdmin` and `SystemAdmin`.
- `RolesNotGiven`: one line for each role that is not covered. Text: `Nobody is <label>` when `holders` is 0, else `<label> has not signed in yet`. Link `Give role` → `/admin/access-requests?tab=users`. All covered: `Every office role has a person.` Cover null: show nothing.
- `MasterAdminView` keeps the title, the demo-mode note, the data-error note and `RolesNotGiven`. Everything else goes. `DataHealthDigest` does not show on this page.

- [ ] **Step 1: Write the failing tests:** the texts and links above; no `Total Staff`; pressing `HR Admin` calls `setActiveRole('HRAdmin')`; `WorkAs` is absent for a person who is only `HRAdmin`.
- [ ] **Step 2:** Run the file. Expected: FAIL.
- [ ] **Step 3:** Implement. Delete code that only the old page used.
- [ ] **Step 4:** Run the file and `npm run build`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(home): short MasterAdmin home page with Work as`.

### Task 6: Role screens, labels and menu

**Files:** Modify `src/components/admin/ManageUsersTab.tsx`, `src/pages/AccessRequests.tsx`, `src/constants/access.ts`, `src/lib/calendar/permissions.ts`, `src/components/calendar/EventDetailModal.tsx`, `src/pages/admin/HolidaysAdmin.tsx`, `src/pages/Calendar.tsx`, `src/pages/Dashboard.tsx`, `src/pages/dashboards/SystemAdminView.tsx`, `src/constants/guide.ts`. Create `src/components/admin/ManageUsersTab.test.tsx`. Docs: `access_matrix.md`, `role_features.md`, `FEATURES.md`, `CLAUDE.md` roles line.

**Interfaces — produces:** `GUARDED_ROLES: Role[]` in `src/constants/access.ts`, the five roles of the Global Constraints.

- `ManageUsersTab`: use `ALL_ROLES` from `constants/access.ts` and show `ROLE_LABELS`. For a caller whose active role is not `MasterAdmin`, guarded boxes are disabled, with the note `Only the Master Admin can give or remove these roles.` Ticking `MasterAdmin` ticks `HRAdmin` and `SystemAdmin`, which are then disabled; unticking it unticks all three. Add the button `Reset password at next login` (`admin_force_password_reset`) and the last sign-in, both moved from the old home page.
- `AccessRequests`: `?tab=users` opens Manage Users. Guarded boxes are disabled for IT Admin and start unticked, with the same note.
- `ROLE_LABELS.SystemAdmin` = `IT Admin`; `/admin/holidays` = `['HRAdmin', 'SystemAdmin', 'MasterAdmin']`; holiday rights in `permissions.ts` and `EventDetailModal` (through `canManageHolidays`) include `HRAdmin`. Visible texts that say SystemAdmin or System Admin say IT Admin; the holiday page says `HR Admin and IT Admin`.
- `PRIMARY_NAV.MasterAdmin` = `['/', '/admin/access-requests', '/admin/features', '/admin/rules', '/admin/platform']`; `PRIMARY_NAV.HRAdmin` = `['/', '/staff', '/recruitment', '/pms', '/apar', '/admin/holidays']`.

- [ ] **Step 1: Write the failing tests** for each rule above in `ManageUsersTab.test.tsx`, `permissions.test.ts` and the access tests.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. Regenerate the matrix with `node --experimental-strip-types scripts/access_matrix.mts` and update the `role_features.md` snapshot through `roleFeatures.test.ts`.
- [ ] **Step 4:** Run at the same time: `npx vitest run scripts --maxWorkers=4`, `npx vitest run src --maxWorkers=3`, `npm run build`, then `npx eslint src scripts vite.config.ts eslint.config.js`. Expected: PASS, 0 errors.
- [ ] **Step 5:** Commit `feat(admin): IT Admin label, guarded roles and holiday list for HR`.

## After the tasks

- Load the migration in the local practice database. On the practice site, check MasterAdmin, HR Admin and IT Admin at 1280 px and 375 px: switch there and back with "Work as", give a role, and try a guarded role as IT Admin.
- One fresh whole-branch review, one fix pass.
- Report to the owner. Ask before any push or merge.
