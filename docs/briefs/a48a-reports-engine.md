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
