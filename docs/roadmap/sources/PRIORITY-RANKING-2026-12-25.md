# What to build next — priority ranking, 2026-12-25

**Rule used:** rank work by how much it makes the features that already exist faster,
more trusted or more used. A new module ranks low unless an existing one depends on it.
Inputs: the repo at `08b2c418`, `docs/roadmap/ROADMAP.md`, and the Claude Scout audit
([CLAUDE-SCOUT-AUDIT-2026-12-11.md](CLAUDE-SCOUT-AUDIT-2026-12-11.md)).

## The ranking

| # | Work | Why it ranks here | What exists now | Effort |
|---|---|---|---|---|
| 1 | **Load only what each page needs** (WP-9, A2) | Every user pays at sign-in. `DataContext.tsx` pulls ~35 whole tables (`select *`) in two waves for every role, then pages aggregate in the browser. This is the main speed cost, and it blocks multi-lab (WP-17) | Two waves, three role flags (`loadContracts`, `loadRecruitment`, `loadDataOps`); 74 lazy routes already | M–L |
| 2 | **Ask SURYA production host with a GPU** | Ask SURYA is the headline feature. On CPU it takes 3–4 min per answer, so nobody will use it. This is setup work, not new code (`deploy/README.md`) | Full loop proven end to end on 2026-08-05 | Ops |
| 3 | **Measure the notifications before adding more** (Scout trigger audit) | There are about 15 sweep rules plus 9 more sweeps. Nobody knows which ones people dismiss. Most Scout ideas add a rule, so measure first. Add `rule_version` to `notifications`, then report the dismiss rate per kind for 90 days | `notifications` has a status, but no `rule_version` | S–M |
| 4 | **Quiet digest** (Noise Floor, small part) | `metric_digest_run()` marks every change, even noise. Print "within normal range" or "history too short" instead. This cuts noise in a feature that runs every Monday | Digest and monthly snapshots exist; no limits | S |
| 5 | **Keep milestone date history** (Slip Line capture) | `project_milestones.target_date` is overwritten, and the trigger logs status only. The planned project health score (WP-11 C1) would be built on a value that forgets every slip. One table and one trigger | Trigger on status only | S |
| 6 | **Close staff identity gaps** (WP-0 A3b) | Some paths still match people by name string (36 name/`ilike` matches in migrations). A wrong match sends notices or access to the wrong person. Run `admin_staff_link_gaps()`, drive it to zero, then delete the fallback | Function exists; no page uses it | M |
| 7 | **Contract end at 180 days, with matching vacancies** (First Look, small part) | Change one rule. Project staff learn in month 1 of 6, not in month 4. It uses tables that already exist (`project_engagements`, `vacancy_advertisements`) | Sweep fires at 60 days, to HR only | S |
| 8 | **One leaver checklist** | The no-dues flags, `staff_handover()`, `leaving_staff()` and the retirement and contract-end sweeps each check departure on their own. Join them into one record before more ideas add a flag each | Pieces exist separately | M |
| 9 | **Finish the WP-0 small debt** | Code-split `/audit`, roll out the error `EmptyState` (14 pages have it now), shrink `eslint.design-debt.json` | Partly done | S each |

## Already done (dropped from the list)

- **One utilisation number.** The Director's page now reads the `projects_utilisation_pct` registry metric. `getInstituteUtilization` is no longer called from any page.
- **Decision-brief PDF** (WP-1 E1) is in `AskSurya.tsx`.
- **Offline banner** (WP-9 Q) is in `OfflineServiceBanner.tsx`.
- **Admin routes** `/data` and `/pms/audit` are already lazy.

## Not now (new modules with no existing feature waiting on them)

Supplier Report Card, Holding Sweep, Grey-Out Rule, Patent Wake, Second Room, Meter Witness,
Custody Chain, Room Band, Embargo Clock, Odds Book, Posting Exchange, Front Census,
federation (WP-17 and WP-19). Each one adds a new table, role or data feed. Look at them
again after items 1–3 show what people actually use.

## Order

Items 1 and 2 first: speed and the headline feature. Item 3 before any new notification rule.
Items 4, 5 and 7 are small and can be done in any order.

## Status, 2026-12-25

Built on branch `feat/priority-ranking-1-9`. Items 3, 4, 5, 7 and 8 need migrations
`20261225000001`–`20261225000004`.

| # | State |
|---|---|
| 1 | Done. Core tables at sign-in, the rest when a page first reads them |
| 2 | **Open.** Needs a GPU server. No code is missing; steps in `deploy/README.md` |
| 3 | Done. Version stamp, dismiss button, 90-day report in the Control Plane |
| 4 | Done. It judges only after 12 monthly snapshots |
| 5 | Done. History starts on the day the migration runs; earlier slips are lost |
| 6 | Code done: link first, exact full name only when there is no link. The last step is data: clear the People Links list, then delete the fallback |
| 7 | Done. New 180-day notice; the 60-day notice stays as the reminder |
| 8 | Done on Workforce Planning. Contract and project staff have no staff record, so their holdings need a check by hand |
| 9 | Done. `/audit` was already lazy and the debt list was already empty. `EmptyState` now warns by itself when a table failed |
