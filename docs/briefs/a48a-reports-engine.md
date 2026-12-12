# Brief: A48a, Reports: the engine

Project: Rooftec
Tier: L (money totals, a migration, a role and totals-switch rule)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
Every number the Reports screen (A48b) will show comes from a tested server route: receivables by job, margin by job, the speed and quality timers, the paperwork fix log against its baseline and review results, and the CPA export, a CSV that reconciles to the ledger to the cent.

## Why
Plan A48a (`docs/plan/rooftec-app-plan.md:1832-1837`, the reports row :731, G17 :2465); the earlier plan's T17 timers and fix log (`docs/plan/rooftec-plan-rev19.md:209-226`, :1076) and S47 CPA export. Done when every report number comes from a tested route.

## Dependencies (dated reading, A31a lane, 2026-12-10, for Carson to overrule)
A12b, A16a, A19, A29 and A31a are on main. A34 is split (A34a rules on main; A34b papers and the screen parts not yet): reports read the ledger and payment rules, which are on main, and no report reads the payment papers, so A48a proceeds on A34a.

## Scope
- In:
  - **Migration (number to be assigned by the coordinator; the lane's 050–059 block is used up):** the paperwork fix log (one line per manual paperwork fix, rev19 :209-226), the baseline and the review results, append-only, company RLS, audit trigger, in the export (`server/export.ts`, `t9-export-restore` table list).
  - **`server/reports.ts`** (routes through `route(action, totals(handler))` where a total spans jobs, `server/visibility.ts`):
    - receivables by job from `loadLedger` (`server/payment-ledger.ts:286`), equal to the ledger rules (FX09, FX10);
    - margin by job: unknown while the excise factor (MNY-4) is unset; never computed from draft or inferred values;
    - speed and quality timers from stored events only: inquiry received (`041` inquiry), first contact (`002` `first_contact_at`), arrived (`057` `appointment.arrived_at`), quote prepared/approved (estimate_version times); the timer definitions and pass marks from rev19 :209-226 and constants;
    - the fix log, baseline and review results reads and writes (who may write: Owner/Admin);
    - the CPA export: a CSV per period that sums to the ledger to the cent, every cell through `packages/domain/src/csv.ts`.
  - **Rules:** totals rows obey the revenue switch (A16a; `COMPANY_TOTAL_KEY`, `tests/integration/a16a-visibility.test.ts`); no commission column in any count table or ranking, and a commission sum over several people is a company total and obeys the switch (W36); role access from existing actions where one fits (Owner/Admin by default), any new action recorded in `permissions.md` and the access table.
  - **Tests:** integration `tests/integration/a48a-reports.test.ts`: receivables equal the ledger on FX09 and FX10; margin unknown with MNY-4 unset; totals rows refused or omitted with the switch off; the CPA export sums to the ledger to the cent and escapes formulas; timers from seeded events; the fix log append-only and role-checked; A15 and A16a sweeps cover the new routes. Re-point `t9-export` (the plan names it; `tests/integration/t9-export-restore.test.ts` gains the new tables).
- Out: the Reports screen (A48b); payment papers (A34b).

## Constraints
- Unknown is never zero; only measured or entered values; money in integer cents through the domain package's pure functions.
- Golden fixtures FX09, FX10 unchanged.
- No new dependency. Local checks first; one push when the PR is ready.

## Open questions
- Migration number (coordinator).
- Which timers and pass marks are signed in `docs/spec/constants.md`; unset ones stay unset and the timer reports "not set".

## Definitions and readings after the plan-gate reads (A31a lane, 2026-12-10, recommended option, for Carson to overrule)
- **Receivable (by job):** the unpaid balance of each invoiced installment (settled payments, refunds and reversals applied as the ledger does); an amount not yet invoiced is not a receivable (FX10, `acceptance-pack.md:118`). Expected values in tests come from `fixtures/golden/fx09-installments.json` and `fx10-change-order.json`, not from `loadLedger`.
- **Margin by job:** actual, from recorded costs (plan :731 "margin by job (needs T15 costs)"): contract amount (accepted version plus applied change orders) less recorded costs; unknown while any cost, overhead (PRC-5) or the excise factor (MNY-4) is unknown, which is every job today. Never the accepted version's internal estimate. For Carson.
- **Timers (W1, rev19 :205):** inquiry received to first contact in business minutes (`packages/domain/src/business-minutes.ts:47`, as the Pipeline's wait timers); arrival on site to approved quote in wall-clock minutes (the paper baseline item, rev19 :195-201); the other W1 events (sections entered, PDF approved, sent, signed, photo capture to durable) where a stored event exists; a timer with no stored start or end reads "not recorded", never 0.
- **CPA export (c-asphalt.md:133):** a company-period CSV with the basis (cash or accrual) and period given at export, an `owner_furnished` flag, deposit liability only on an accrual basis; every cell through `csvCell`; it includes deleted jobs (it must reconcile to the ledger), with a deleted flag. The test sums it in raw SQL against the ledger on a ledger with a refund, a reversal and a credit memo.
- **Access:** money reports (receivables, margin, CPA export) are Owner/Admin only (W8 :1930; the design gives the General contractor no money section and Sales paperwork dates only), although `access.ts:128` gives Sales, the Project manager and the General contractor Reports read; that read gets the timer counts only. Amount keys are named to match `AMOUNT_KEY` (`receivable…`, `margin…`, `…Cents`) and company totals `COMPANY_TOTAL_KEY` (`outstandingTotal…`, `paidTotal…`), so the sweeps see them. The CPA export is a company total: it obeys the revenue switch.
- **Deleted jobs:** per-job report rows exclude them (as A47's lists do); the CPA export and ledger totals include them, flagged. Both tested.
- **A34:** A34 adds sends and reminder drafts but no ledger row or state a report reads; reminder drafts are not receivables.
- **Review results:** not defined beyond "small event tables" (plan :731); built only with the migration part, after a definition (open item for Carson).
- **t9-export:** `tests/e2e/t9-export.spec.ts` drives the existing records export from the map; a re-point that belongs to the Reports screen is A48b's; recorded as not run here unless the CPA export joins that zip.

## Split (plan gate)
- **A48a part 1 (now):** receivables, margin, timers, the CPA export, their routes and tests. No migration.
- **A48a part 2 (after the coordinator assigns a migration number):** the fix log, baseline and review results tables, their routes, every inventory (export, `t9-export-restore` table list, the A47 purge classification in `server/index-delete.ts`, role hiding), tests. "Done when" is met only after part 2.

## Tickets (part 1)
| Ticket | Goal | Owned files | Check |
|---|---|---|---|
| R1 receivables | Receivables by job (Owner/Admin), FX09/FX10 from the golden files, deleted jobs excluded | `server/reports.ts` (receivables), `packages/domain/src/reports.ts` (pure maths), `tests/integration/a48a-receivables.test.ts`, `tests/unit/a48a-reports.test.ts` | those tests, `a16a-visibility`, `a15-sweeps` |
| R2 margin | Margin by job, unknown with MNY-4/PRC-5 unset or a cost unknown | same files (margin) | `tests/integration/a48a-margin.test.ts` |
| R3 timers | W1 timers from stored events; business minutes for first contact | same files (timers) | `tests/integration/a48a-timers.test.ts` |
| R4 CPA export | Company-period CSV, basis and period, owner_furnished, deposit liability on accrual, formulas escaped, sums to the ledger to the cent (raw SQL check, refund, reversal, credit memo), deleted jobs included; obeys the switch | `server/reports.ts` (export), `tests/integration/a48a-cpa-export.test.ts` | that test, `a16a-visibility` |
Every route is in the A15 and A16a sweeps. The PR opens with a hold title until the done gate passes.

## Plan gate, second reads (A31a lane, 2026-12-10)
- **Actions (no new one):** receivables, the unpaid-by-age counts and the CPA export use `payment.read` (`server/payments.ts:275`, Owner/Admin only, `server/authorize.ts:72`); margin uses `cost.read` (`server/authorize.ts:65`). The timer counts use `project.read` and follow the Pipeline's job scope per role.
- **W8 (:1930):** "unpaid invoices by age (Owner and Admin)" is a count table: counts only, no dollars by a name, no ranking. R1 adds that count table and, separately, receivables by job (amounts per job, `payment.read`); a sum across jobs is a company total and goes through `totals()` (A16a :1399-1404: every role off by default, the Owner included).
- **Invoiced:** an installment is invoiced when its `payment_document` row of kind `invoice` exists (`db/migrations/018_payment_documents.sql:55`; created at `server/payments.ts:425`). A34b's brief is not written; if it changes this marker, R1 is revisited (open item).
- **Reuse:** balances from `packages/domain/src/payments.ts` (`invoiceDue` :144, `ledgerSummary` :176, `installmentPaid` :277, `refundObligation` :286); margin from `packages/domain/src/costs.ts` (`realizedMargin` :151, `jobDirectCosts` :204, `jobProfit` :235) over `cost_entry`, `material_order`, `supplier_cost_event`; one known case tested under the synthetic-settings seam, unknown with reasons otherwise. First contact from `server/inquiries.ts:44` (`businessMinutesBetween`, the Pipeline's own code).
- **Baseline timer:** the job's first `appointment.arrived_at` to its first approved quote version's approval time, wall-clock minutes; "not recorded" if either is missing. Only the two named timers are built; the other W1 events and the quality timers (the fix log, part 2) are not.
- **CPA export, narrowed:** ledger rows only (event kind, event date, signed amount in cents, job number, installment, deleted flag), no revenue recognition; the period is decided by the event's date in the company time zone (boundary tested); deposit liability on an accrual basis is listed for Carson and the CPA and not computed; `owner_furnished` is not stored, so its column reads "unknown". The export is a company total and goes through `totals()` (off by default, the Owner included: the Owner turns the switch on first).
- **Build order:** R1, R3, R4, R2, one builder at a time (they share `server/reports.ts`); no checker or reviewer overlaps an editing worker.

## Status at pause (Carson, 2026-12-10)
- Done, not reviewed: R1 receivables (2a5ddfca: `/api/receivables/by-job`, `/api/receivables/unpaid-by-age`; buckets 0–30, 31–60, 61–90, 91+ days as a dated reading) and R3 timers (286e5607: `/api/timers/by-job`; rows for every role with `project.read`, following the Pipeline, which lists every non-deleted job to those roles; a voided version that was approved still counts as approved).
- Left: R4 CPA export, R2 margin, review, full local checks, records (task record, change note, CURRENT_STATE), the PR (with a hold title) and the done gate; part 2 (fix log, baseline, review results) waits for a migration number.

## Plan gate, third reads (engine lane, 2026-12-12, recommended option, for Carson to overrule)
- **Migration number:** the 050–059 block is full (059 is A31b's, on main). Part 2 waits for the coordinator to assign a number; no number is self-assigned. Once numbered, it needs the upgrade check on a populated database.
- **R4, the CPA export is a cash ledger:** `GET /api/reports/cpa-export.csv?from=YYYY-MM-DD&to=YYYY-MM-DD`. The basis parameter is dropped: with ledger rows only and no revenue recognition, a basis that changed nothing would mislead a CPA. An accrual export (invoices as receivables, deposit liability) is an open item for Carson and the CPA.
  - Under `/reports`, so the existing 403-while-off rule applies: `payment.read` (Owner/Admin) plus `totals()` (the switch, the Owner's off until turned on). It writes an `audit_event` row with action `export`, as the records and job exports do.
  - Rows: every `payment_event` of every agreement in the company, every agreement state (a cancelled agreement's payments and refunds too) and deleted jobs flagged, whose `occurred_on` (already a date) falls in the period, plus every credit memo (`payment_document` kind `credit_memo`), dated by `created_at` in its agreement's time zone, as its own row kind.
  - Amounts: unsigned cents in every amount cell, because `csvCell` prefixes an apostrophe to a cell starting with "-" (formula guard, A47; unchanged). Two effect columns: `collected_cents` with a `collected_direction` of `in` (settled) or `out` (refund, reversal), filled only for manual-mode settled, refund and reversal rows; `credited_cents` filled only for credit-memo rows. Pending, failed, held, released and simulated rows carry their amount in `amount_cents` and leave both effect cells empty: they move no money in the ledger.
  - Reconciliation, per agreement and in total over all time: Σ in − Σ out = `ledgerSummary.collected`; Σ `credited_cents` = `ledgerSummary.credited`. The test seeds a simulated, a pending and a held row, a refund, a reversal, a credit memo, a cancelled agreement and a deleted job, parses the CSV and checks it against raw SQL and the ledger; a period boundary case; formula escaping on a typed reference.
  - `owner_furnished` is not stored: its column reads "unknown".
  - The A15 and A16a sweeps read JSON keys and cannot see a CSV: explicit tests give 403 to every role but Owner/Admin and to the Owner with the switch off.
- **R2, margin by job:** `GET /api/margin/by-job`, by `payment.read` (Owner/Admin only), not `cost.read`: `cost.read` reaches an Estimator or Project manager with the internal-cost grant (`server/authorize.ts:240`), and a margin row shows the contract price and the profit. Per job that is not deleted and has an executed agreement: contract (`contract_total_cents`), direct costs (`loadJobProfit`, `server/materials.ts:687`), then margin = contract − excise (MNY-4 rate × contract) − direct − overhead (PRC-5 % × direct). Excise and overhead come from the company's effective settings (`settingsFor`), so the test seam and a later Settings value reach it. Unknown, with its reason, while MNY-4 or PRC-5 is unset or any cost is unknown. No company margin sum ships. Keys match `AMOUNT_KEY` (`marginCents`, `contractCents`, `directCostCents`, `overheadCents`, `exciseCents`). The known case is computed by hand in the test.
- **Review:** the reviewer reads R1, R3, R4 and R2 together.
- **Review round 1 (engine lane, 2026-12-12, recommended option, for Carson to overrule):** margin by job is an actual margin, so a job with any counted cost line still at `estimated` reads unknown ("a cost is still estimated"); `committed`, `invoiced` and `paid` lines count (a commitment is an entered obligation). The materials screen's profit (`jobDirectCosts`) is unchanged. Receivables stay per installment (amount less paid less credited on each invoiced installment); `ledgerSummary.receivable` is cumulative and differs when a later installment is paid before an earlier invoiced one: open item for Carson.
- **Review round 2 (engine lane, 2026-12-12, recommended option, for Carson to overrule):** `payment.read` is storable (a Payments Read stored for Sales, the Project manager or the General contractor, `access.ts:118`), so the money reports are Owner/Admin by default, not only. Receivables and unpaid-by-age follow `payment.read` as the payments read itself does. Margin by job also needs `cost.read`: a margin row is the contract less the costs, so a person with a stored Payments Read and no internal-cost view gets 403. The Reports area opens no action; the timers follow `project.read`.
- **Review round 3 (engine lane, 2026-12-12, recommended option, for Carson to overrule):** margin by job is Owner/Admin only: its direct cost holds the permit fee and card fee, which the Project manager never sees (W46), and its margin is a profit, which the commission lock keeps with the Owner and Admin (`canSeeCommission`). The CPA export is Owner/Admin only (and the revenue switch): it lists deleted jobs' payments and typed references, which A47 shows to the Owner and Admin alone. Receivables and unpaid-by-age keep following `payment.read` (a stored Payments Read opens them, as it opens the payments read). One agreement whose ledger cannot be read makes its own row unknown, not the whole report a 500.
