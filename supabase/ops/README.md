# Supabase / SQL Layout

```
supabase/
├── migrations/         schema — 8-file domain baseline (2026-11-21 checkpoint).
│                        Append new timestamped files. Never edit shipped ones.
├── migrations_archive/ historical migrations (pre-2026-07-12 at root;
│                        2026-07-12..2026-11-14 under 2026-11-21/). Reference only.
├── seed/                bootstrap data the app needs to function (run on every env).
├── mock/                 CSIR-AMPRI demo fixture for dev only. NEVER run in prod.
├── ops/                  operational scripts (wipe, etc.) + this README.
└── bundles/              auto-generated rollups. Gitignored.
```

## Migration baseline (apply in order)

| File | Stage | Contains |
|---|---|---|
| `20261121000001_extensions_helpers.sql` | 01 | Extensions, default ACLs (no anon), shared helpers, `csir_rules` (+ 17 rules) |
| `20261121000002_auth_rbac.sql` | 02 | `user_roles`, `user_profiles`, `acting_assignments`, `access_requests`, `feature_controls`, `feature_grants`, `notifications`, `audit_log` |
| `20261121000003_hr_workforce.sql` | 03 | Divisions, staff, sanctioned posts, expertise, project/contract staff, PhD, labs/equipment, outputs, IP, IRINS, MOUs, tech transfers, publication files |
| `20261121000004_pms_awp.sql` | 04 | Full PMS 2026 + senior tracks + Part V AWP tables, `pms_pen_picture_items` (15 rows), `signatures`/`annexures`/`awp-pdfs` buckets |
| `20261121000005_committees_helpdesk.sql` | 05 | Committees, meetings, agenda/action items, COI declarations, helpdesk tickets + routing, `committee-docs` bucket |
| `20261121000006_projects_proposals_lifecycle.sql` | 06 | `project_schemes`, projects + PL0–PL7 Project File tables, `project_stage_items`, proposals + review chains, progress reports, `proposal-documents` & `project-documents` buckets |
| `20261121000007_calendar_recruitment_ops.sql` | 07 | Calendar, holidays, recruitment, contribution requests, data stewards, import/harvested queues, `metrics` & snapshots, `ai_action_log` |
| `20261121000008_rag_documents_views_rpcs_policies.sql` | 08 | Documents/RAG tables + `documents` bucket, cross-table FKs, all 310 functions/RPCs, 12 `metrics` rows, 8 views, 77 triggers, RLS + 301 policies, exact grants, 7 `pg_cron` jobs |

Each file states its stage number and dependencies in a header comment.
Ordering rule: a file depends only on files with a *lower* stage number.

## Fresh project bootstrap (prod or dev)

```sh
# 1. Apply schema
supabase db push                        # applies migrations/ in order via CLI
                                         # (or: supabase db reset for a full local rebuild,
                                         #  or paste migrations/*.sql into SQL Editor in order)

# 2. Seed bootstrap data (idempotent)
psql ... -f supabase/seed/01_helpdesk_routing.sql
psql ... -f supabase/seed/02_appraisal_cycle.sql

# 3. Create first admin via Dashboard → Authentication → Users
#    The on_auth_user_created trigger will populate user_roles
#    (DefaultUser) and user_profiles. Then promote to MasterAdmin:
#      INSERT INTO user_roles (user_id, role)
#      VALUES ('<uuid>', 'MasterAdmin') ON CONFLICT DO NOTHING;
#      UPDATE user_profiles SET active_role = 'MasterAdmin' WHERE user_id = '<uuid>';
```

## Adopting the consolidated baseline on an existing (already-live) project

If a live Supabase project already ran the previous 93 migrations (now under
`supabase/migrations_archive/2026-11-21/`), its schema matches the 8-file
checkpoint baseline. Mark the old timestamps as reverted in the CLI tracking table
and mark the 8 new checkpoint timestamps as applied without re-executing DDL:

```sh
supabase link --project-ref <your-project-ref>
supabase migration repair --status applied \
  20261121000001 20261121000002 20261121000003 20261121000004 \
  20261121000005 20261121000006 20261121000007 20261121000008
```

(If upgrading an older DB that had earlier timestamps tracked in
`supabase_migrations.schema_migrations`, mark the superseded timestamps `--status reverted`
first, or start fresh on a clean database with `supabase db reset` / `supabase db push`.)
The live project's switch (2026-11-22) is written out step by step in
`docs/operations/LIVE-BASELINE-SWITCH.md`, with the exact version lists.
From this point on, every schema change is a new timestamped file applied via
`supabase db push` — **no more pasting SQL into the Dashboard SQL Editor**.

## Lost admin authenticator

Since `20261206000001_admin_aal2`, admin pages and admin RPCs need a passed TOTP code (`aal2`).

Roll-out: every MasterAdmin, SystemAdmin, HRAdmin and FinanceAdmin opens the app once and enrols at `/mfa` **before** `supabase db push` applies `20261206000001`. Otherwise admin RPCs refuse them until they enrol.

Lost phone: another admin opens Control Plane → Settings → "Reset 2FA", enters the user's email, and confirms. The user signs in and enrols again. Each reset is in `platform_audit_log` (entity `mfa_factors`).

Last admin lost their phone: in the Dashboard, Authentication → Users → the user → delete the MFA factor. Then the user enrols again.

## Auth settings live in `config.toml`, not the Dashboard

`supabase/config.toml` is the source of truth for GoTrue configuration —
password rules, session lifetimes, signup policy, and
`secure_password_change`. Before 2026-07-25 these were dashboard clicks:
unversioned, unreviewable, and free to differ between the local stack and
the live project.

```sh
supabase link --project-ref <your-project-ref>   # once
supabase config push                              # after every config.toml change
```

**`supabase db push` does not apply `[auth]`.** Schema and auth config are
separate pushes; changing one without the other is how the two environments
drift apart again.

Two settings are load-bearing for security, not preference:

| Setting | Why |
|---|---|
| `[auth.email] secure_password_change` | `supabase.auth.updateUser({password})` is callable with nothing but a stolen access token, bypassing the re-authentication in `ChangePassword.tsx`. This makes GoTrue itself demand a recent sign-in. It is the only version of the control an attacker cannot route around. |
| `[auth] minimum_password_length` / `password_requirements` | The client mirror lives in `src/lib/auth/passwordPolicy.ts` so the UI can name the failing rule. **Change both together** or users are told a password is fine and then watch it be refused. |

Leaked-password protection (HaveIBeenPwned) has no `config.toml` key — it is
Dashboard → Authentication → Policies, and a paid-plan feature. Enable it
there if the plan allows.

## Verify what is actually applied before trusting the repo

The repo has drifted from the live project before — see the CLI-adoption
section above. Migration files existing in `supabase/migrations/` is not
evidence they ran.

```sh
supabase migration list          # local vs remote, side by side
```

Anything showing as local-only is unapplied. This matters most for
`20260718000001_rls_scope_reads.sql` (scopes personnel reads — without it
every authenticated user reads the full staff table) and the 2026-07-25
security migrations. Run this **first** when picking up unfamiliar state.

## Local dev — load demo data

```sh
# After bootstrap above, run mock files in numeric order:
for f in supabase/mock/*.sql; do psql ... -f "$f"; done
```

Order matters because of FKs: `divisions` → `staff` → `projects` → … See file numbering.
`13_dev_all_roles.sql` / `14_dev_scientist_staff.sql` / `16_test_roles.sql` grant
every role to a single dev account for role-switcher testing — edit the email
inside before running. `15_proposals.sql` seeds demo proposal rows.

## Mock fixtures and the uuid actor columns

`mock/10_helpdesk_tickets.sql` was loaded into SuryaCC deliberately, to
exercise the helpdesk features. That is a legitimate use of the fixture on a
project that is still being built out — the earlier framing of it as data
that "leaked into production" was wrong.

What it did collide with is `20260725000004`, which converts the ticket actor
columns to `uuid REFERENCES auth.users(id)`. The fixture wrote `staff."ID"`
codes (`S001`, `T002`) into those columns, so it both blocked the migration
and can no longer be loaded as originally written.

Resolved by making the fixture speak the new identity model:

- **`mock/02b_staff_auth.sql`** (new) gives all 18 mock staff real auth
  accounts and sets `staff.user_id`. Password `Test@1234`, roles derived from
  the ID band (`S`→Scientist, `T`→Technician, `H`→HRAdmin), division from the
  staff row. This also makes the fixture *more* useful: you can sign in as any
  staff member and see their own scoped view, which is the only way to
  exercise the RLS from 20260718000001 and 20260725000005 by hand.
- **`mock/10_helpdesk_tickets.sql`** now stages its rows in temp tables and
  resolves `staff."ID"` → `staff.user_id` on insert. The readable staff codes
  stay in the VALUES, because that is what makes the fixture reviewable.
  `'system'` actors resolve to NULL, matching the sentinel retirement.

`ops/remove_mock_helpdesk.sql` removes the 20 pre-existing rows that were
written under the old convention. Re-seed afterwards with `02b` then `10` to
get them back in uuid form. It is double-gated on the known tokens **and** on
the actor not being uuid-shaped, so it cannot touch a ticket filed through the
app.

Other `mock/` files are unaffected — only the helpdesk fixture wrote to
columns whose type changed.

`ops/remove_mock_helpdesk_20261020.sql` removes the **uuid-form** re-seed
(ids `aaaa1111-aaaa-aaaa-aaaa-…` plus a fixture token, both required) and the
`notifications` rows that point at them. Run its `.preview.sql` twin first; the
script aborts unless the expected count matches. Used on 2026-10-20 after the
first notifications sweep sent 7 real users "ticket assigned to you" notices for
fixture tickets. Re-seed with `mock/10` to get the fixture back — the next daily
sweep will then notify the assignees again.

## Wipe + reseed cycle (dev only)

```sh
psql ... -f supabase/ops/wipe_data.sql
# then re-run seed/ + mock/ as above
```

`wipe_data.sql` truncates every app table but preserves schema. Clear `auth.users` separately via Supabase Dashboard (TRUNCATE not permitted on `auth` schema).

## When to write a new migration vs touch seed/mock

- Schema change (new table, new column, RLS policy, RPC): **new migration**. Never edit a shipped baseline file — append a new timestamped one.
- Reference data the app reads at runtime (`helpdesk_routing` categories, an OPEN `appraisal_cycle`): **`seed/`**.
- Sample CSIR-AMPRI demo rows for screenshots / UAT: **`mock/`**.

## bundles/

Roll-ups (`full_schema.sql`, `pending_migrations.sql`, `admin_bootstrap.sql`, `wipe_seed_data.sql`) are derived from the source files above. Treat as build artifacts — do not edit directly. The directory is `.gitignore`d.
