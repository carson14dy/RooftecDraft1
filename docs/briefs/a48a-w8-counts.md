# Brief: A48a W8, the count reports

Project: Rooftec
Tier: L (counts per person, a role rule; W8 and W36 privacy)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
The three W8 count reports that A48a part 1 left out come from tested server routes, so the Reports board (A48b) can draw them: quotes accepted of quotes approved (per person and per lead source), retired jobs by reason, and leads and jobs by source. Door counts per person stay with A42 (maps lane).

## Why
Plan register W8 (`docs/plan/rooftec-app-plan.md:1930`): "Count reports: quotes accepted of quotes approved per person and per source; retired jobs by reason; unpaid invoices by age (Owner and Admin); door counts per person. Counts only, no dollars by a name, no ranking, no location"; mapped to A48a, A48b and A42. A48a part 1 (PR 156) built unpaid invoices by age only; the open item "W8 count reports are not built" (`docs/plan/open-items.md`, A48a section). No migration is needed. The coordinator's queue (2026-12-12): the next row no other lane holds; this finishes the engine lane's own A48a row.

## Definitions (engine lane, 2026-12-12, recommended option, for Carson to overrule; from the design logic `app/ui/legacy/Reports.logic.ts:264-279` and `:117-121`)
- **Period:** optional `from` and `to` (YYYY-MM-DD, both or neither, from ≤ to), days in the company's time zone (`hoursOf`, `server/inquiries.ts`); neither means all time. Each report says which event's date is used.
- **Quotes accepted of quotes approved** (`GET /api/counts/quotes`): one row per job (not per version) whose quote versions (root versions, `amends_id is null`) include one with `approved_at`; the job's date is its first approval; it counts as accepted when any of its versions was accepted. Groups: by person (the job's `sold_by`; every member with a Sales role in team order, a member with no approved job reads 0 of 0, and jobs with no seller in one "No seller recorded" row) and by lead source (each source with at least one approved job, in the Settings list order). Each row: approved count, accepted count, and the share as a whole percent, or "unknown: no approved quote" when nothing was approved (never 0%). An "All approved quotes" row. Rows in list order, never sorted by a count (no ranking).
- **Retired jobs by reason** (`GET /api/counts/retired`): jobs with `status = 'retired'` and `retired_at` in the period, counted per `retirement_reason` in the enum's (Retire sheet's) order, every reason listed (0 when none), and the total. Deleted jobs (A47 `deleted_at`) are left out, as the Index lists leave them out.
- **Leads and jobs by source** (`GET /api/counts/sources`): per `lead_source` in list order, leads received (projects created in the period) and jobs among them (an executed agreement), and the totals; "other" reads its typed name only to the Owner/Admin (it is free text). Deleted jobs left out.
- **No money, no location, no ranking** in any of the three; a person's name appears only as a row label in team order.

## Access (recommended, for Carson to overrule)
Owner/Admin only, the same as the Reports board's full level: every route refuses a role whose `may.reports` (server/permissions.ts) is not `full`, which today is the Owner and an Admin alone (a stored Reports Read is refused: it opens the paperwork dates only, A48b). No commission column anywhere (W36). The routes sit outside `/reports` (they are counts, not company totals; a16a requires every `/reports` route to answer 403 while the switch is off).

## Scope
- In: `server/reports.ts` (or a new `server/count-reports.ts` registered from it): the three routes; pure grouping and share maths in `packages/domain/src/reports.ts`; unit tests; integration `tests/integration/a48a-w8-counts.test.ts` (seeded jobs across sellers and sources, approved and accepted versions, a voided approved version, retired jobs per reason, a deleted job, the period boundaries in the company zone, the share "unknown" case, team order and no ranking, 403 for every role but Owner/Admin and for a stored Reports Read). Records: task record, change note, CURRENT_STATE, open items, `permissions.md` Reports line, decision register line.
- Out: door counts (A42); drawing the sections on the Reports board (a follow-up screen change once these routes merge; A48b's sections stay off until then).

## Constraints
- Counts only; integers; unknown never 0.
- No migration, no new dependency. Local checks first; one push when ready.

## Tickets
| Ticket | Goal | Owned files | Check |
|---|---|---|---|
| W1 | the three routes, the pure maths, their tests | `server/reports.ts` or `server/count-reports.ts`, `server/api.ts` (registration only), `packages/domain/src/reports.ts`, `tests/unit/a48a-reports.test.ts`, `tests/integration/a48a-w8-counts.test.ts` | those tests, `a15-sweeps`, `a16a-visibility`, typecheck |

## Plan-gate closures (engine lane, 2026-12-12, after the advisor's plan gate; recommended option, for Carson to overrule)
- **Why W8 before the next plan row:** the coordinator asked for the next row no lane holds and did not answer the earlier W8 offer; W8 is the engine lane's own A48a row, unblocked (no migration), and it turns on three sections of the Reports board that A48b left off. The next unheld rows (A39 crew phone, A40 sales phone) follow.
- **Access is a role lock, not a screen flag:** each route is `route("project.read", …)` and then refuses unless `canSeeCommission(actor)` (`server/authorize.ts:292`, Owner/Admin) with the 403 `forbidden` shape margin uses. `may.reports` is not read by the server.
- **By person:** `sold_by` may be an active Sales member, the Owner or an Admin (`042_job_scope.sql:23`). Rows: every member, active or ended, who sold a job counted in the period, plus every active Sales member (0 of 0 when they sold none), plus one "No seller recorded" row when any counted job has no seller. Order: the membership's join time, then name (a fixed order, never by a count). The rows sum to the "All approved quotes" row (tested).
- **Retired by reason:** `completed` is a retirement reason for a closed-out job (`040_job_numbers_steps.sql:79`), not a lost one: it is left out of this report, which lists the other seven reasons in the enum's order (0 when none) and their total.
- **Leads and jobs by source:** "received" is the project's `created_at` in the period (every project has one); a project is a job, not a lead, by the Pipeline's own step grouping (the builder reuses the Pipeline's classification function, not a new "executed agreement" rule, so the two screens agree). "other" is one row, never split by its typed text, and the typed text is not returned.
- **Keys:** `approved`, `accepted`, `share`, `leads`, `jobs`, `count`, `reason`, `source`, `name`. No key matching `AMOUNT_KEY` (`server/job-scope.ts:190`: no `total…`, `received…`, `rate…`).
- **Rules:** a voided or withdrawn version that was approved counts as approved (as the timers do); acceptance counts whenever it happened (a job approved in the period and accepted after it is accepted).
- **Review:** three rounds (A48a is in CURRENT_STATE's full-three-rounds list; per-person figures and a role rule). Records: `docs/tasks/A48a-w8.md`, `docs/changes/2026-12-12-A48a-w8.md`.
- **Review round 1 (engine lane, 2026-12-12, recommended option, for Carson to overrule):** a project is a job, not a lead, once it has an executed agreement (`agreement.executed_at` set, whatever happened after: a later cancellation still counted a sale), whatever its step now; everything else received is a lead. The Pipeline's step grouping cannot be reused for this: Lost & Dead is its own group (`packages/domain/src/steps.ts:34`) and holds leads retired before any quote, and the Bids groups hold leads with only a draft quote. The Pipeline draws no "job" count, so the two screens do not disagree. Whether a lead with an approved but unsigned quote should count is an open item for Carson.
- **Review round 2 (engine lane, 2026-12-12, recommended option, for Carson to overrule):** passed with nits. Readings pinned by tests: the by-person row is the job's seller now (`sold_by`), not at approval (only the Owner or an Admin can change it); an ended member who sold a counted job is listed by name to the Owner and Admin (no rule settles an ended member's name; open item); in the quotes report a "job" is a project with an approved quote, in the sources report a project with an executed agreement (each report says which); a job's date in the quotes report is its first approval (min). A source the domain list does not know fails a schema-against-list test, so the enum cannot grow unseen.
- **Review round 3 and the done gate (engine lane, 2026-12-12, recommended option, for Carson to overrule):** a member whose name is blank reads "Unnamed member", never an empty row label. In the sources report `leads` counts every project received in the period (the design's "leads received") and `jobs` the ones among them with an executed agreement: jobs is a subset of leads, not a separate group.
