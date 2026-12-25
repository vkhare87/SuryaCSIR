# Claude Scout ideas vs SURYA — audit, 2026-12-11

Source: the Claude Scout Drive folder (daily ideas 27 Sep – 11 Dec 2026, weekly reviews to 5 Dec).
Repo checked: branch `chore/cleanup-planning-dead-code` @ `08b2c418` (6 Dec 2026), by searching
`supabase/migrations/` and `src/` for each idea's core table or rule. Older ideas (before 26 Oct)
were judged from the weekly-review summaries, not the full daily docs.

Status: **Built** = core mechanism exists · **Partly** = a base table/rule exists, the idea's
mechanism does not · **No** = nothing found.

## Summary

- 55 ideas. **0 Built. 12 Partly. 43 No.**
- None of the 8 prototypes the weekly reviews proposed has been run (no `milestone_forecasts`,
  no `as_known()`, no metrics parity test, no `rule_version` on notifications).

## Partly (base exists, mechanism missing)

| Idea (date) | What exists | What is missing |
|---|---|---|
| Gate Infusion (28 Sep) | Lessons page (`src/pages/Lessons.tsx`), closure what-worked fields | Lessons pushed into stage gates with a disposition |
| Soft Introduction (30 Sep) | `expert…` / `staff_expert…` tables | Reachability / introduction route |
| Overlap Reckoning (2 Oct) | RAG similar-work panel; `staff_workload` flag (>4 projects) | Overlap by time share |
| Departure Horizon (5 Oct) | `successionRisk.ts`, `staff_handover()`, `leaving_staff()` | Capability-loss map |
| Open Docket (9 Oct) | `action_items`; decision closure planned in WP-14 | Evidence-gated closure of audit/review commitments |
| Fleet Ledger (12 Oct) | `equipment_faults`, `equipment_calibration` | Cross-lab failure rates per model |
| Near-Miss Wire (16 Oct) | `NEAR_MISS` severity on safety incidents | Third-party custody, owner disposition |
| Pull Ledger (28 Oct) | `outside_threads` (partner conversations by stage) | Hypothesis verdicts, cross-lab contact overlap |
| As-Known Shelf (30 Oct) | `proposal_status_history`, `project_report_history`, `pms_score_history` | History on projects/staff, `as_known()` query |
| Runway Clock (3 Nov) | `phd_students.fellowship_end` + renewal sweep | Time-to-submission forecast vs fellowship end |
| Currency Rule (12 Nov) | `caller_runs_instrument`, `equipment_calibration` | (person, instrument) currency that lapses |
| Short Agenda (19 Nov) | `agenda_items` | Routine/discussion split, pull right, read receipts |

## No (nothing found)

Sep–Oct: Outside-View Ledger (base rates) · Yield Recast (instrument time by yield) ·
Use-Case Dispatch (weak signals) · Reasonable Doubt (disputed facts) · Real Route (file movement) ·
Review-Room Harvest · Target Profile · Rival Matrix · Stuck-Problem Broadcast · Sell-By Watch
(assumptions with decide-by dates) · Early Surrender (money) · Burden Licence (cost of a prompt) ·
Hidden Hands Ledger (contribution) · Blast-Radius Register (dependency exposure) ·
Size-Fair Flag (funnel-plot limits; `viz/Funnel.tsx` is a recruitment funnel, not this) ·
Posting Exchange (stable match).

Nov: Pre-Bid Screen (tender spec check) · Front Census (OpenAlex topics) · Application Toll
(intent-to-apply, call collisions) · Spare Pact (critical parts) · Meter Witness (energy) ·
Custody Chain (chemical containers) · Odds Book (milestone forecasts) · Third Request (RTI) ·
Retraction Echo · Control Draw (random review of delegated decisions) · Assured Number
(metric assurer/tier, second route) · Seeded Script (sealed panel scores; today one
`panel_score` per report) · Open File Ledger (read log) · First Look (180-day ending list;
today contract-end fires at 60 days) · Noise Floor (`metric_limits`) · Forcing Calendar
(external obligations) · Partner Mirror (ROR-keyed partners).

Dec: Room Band (lab spaces, ventilation band) · Embargo Clock (dataset records) · Slip Line
(milestone date history; `project_milestones.target_date` is still overwritten, trigger logs
status only) · Hundred Percent Ledger (pledged %) · Claim Ladder (press releases) ·
Supplier Report Card · Holding Sweep (court holdings) · Grey-Out Rule (test offerings +
proficiency scores) · Patent Wake (outside patents citing CSIR papers) · Second Room
(DAC entity, supervisor-free session).

## Cheapest next steps the reviews named

1. Slip Line capture: `project_milestone_forecasts` + `AFTER UPDATE OF target_date` trigger (Low).
2. Trigger audit: add `rule_version` to `notifications`, report dismiss rate per kind (Low, read-only first).
3. Metrics parity test beside `scripts/db/sweepParity.db.test.ts` for the 3 utilisation routes (Low).
4. First Look: move contract-end sweep from 60 to 180 days and list matching vacancies (Low).
