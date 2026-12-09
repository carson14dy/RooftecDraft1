# Brief: A47 engine, the Index lists, soft delete and guarded permanent delete

Project: Rooftec
Tier guess: L (migration, role rules)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
The server side of the Index (plan A47): the Index lists, "this list as CSV" with formulas escaped, and a deleted job's whole life. A retired job can be deleted. A deleted job can be restored, and leaves the Deleted tab after the restore window (90 days, a setting) but is never erased by a timer. A permanent delete is Owner/Admin only, asks for the P-number, is refused once the job has an approved or used record, and is logged.

## Why
Carson, 2026-11-17: "Yes. Deleted jobs can be restored for 90 days. The 90 days is a setting. Nothing is deleted on a timer." S6: a soft delete with restore, and an admin-only permanent delete that is logged and blocked once a record is approved or used. W12 and W26 say an Owner or an Admin can still restore a job after day 90, through the filter "Deleted more than 90 days ago". The coordinator (2026-12-09) approved the engine only: the screen waits for A49's office pattern, and anything that reads closeout or warranty state waits for A37.

## Scope
- In (three tickets, in order):
  - **T1: soft delete, restore, exclusions, actions and the setting.**
    - **Migration 073** (`db/migrations/073_index_soft_delete.sql`). On `project`: `deleted_at`, `deleted_by` and `delete_note`. S6: the delete comment is kept as an audit note; the `project_audit` trigger records every change. Time and person are set together or both null, and only a retired job can be deleted (checks).
    - **The setting.** A line in `docs/spec/constants.md` sets the restore window to 90 days, with Carson's dated line from 2026-11-17 (decision-register.md, "The restore window (A47)"). Then run `npm run constants` and confirm `port:check` still passes. "Restorable until" is worked out from the setting.
    - **`server/index-delete.ts`:**
      - delete a retired job, with an optional note;
      - restore a deleted job back to the Archive (it stays retired), within the window or after it.
      - Both use the house idempotency, so a repeat press replays.
      - Nothing ever runs on a timer: no pg-boss job and no sweep.
    - **Exclusions.** A deleted job leaves every list-style read: `/projects` at every status, search, the property's job lists (`server/properties.ts`), the buildings routes, the steps and pipeline lists, and `server/job-scope.ts` (Sales and the Project manager lose access to a deleted job). Un-retiring (`server/projects.ts` restore) answers 409 `deleted` for a deleted job. A read by id of a deleted job answers 404 for everyone but Owner/Admin. No central "retired" guard exists, so the writes are not changed: a deleted job is a retired job. Say in the change note which reads were covered.
    - **Actions in `server/authorize.ts`.**
      - `index.read`: the `index` area's read (Owner/Admin, the Project manager and Sales on their own jobs, the General contractor read only; Crew none).
      - `index.export`: Owner/Admin only, in no area. The design gives Sales "no Export"; the Project manager is left open for Carson.
      - `index.manage`: delete, restore, delete for good and the Deleted tab. Owner/Admin only, in no area, like A45's `customer.manage`.
      - Update the access and authorize unit tests.
    - **Tests:** `tests/integration/a47-index.test.ts`:
      - the delete and restore round trip;
      - only a retired job can be deleted;
      - the role matrix;
      - deleted jobs gone from `/projects`, search, a property's jobs and Sales scope;
      - a repeat press replays.
  - **T2: the lists and the CSV (`server/index-lists.ts`).**
    - **Tabs:** read lists for Jobs, Properties, Documents, Photos, Archive (retired, not deleted) and Deleted. Each also has `GET .../<tab>.csv`.
    - **Columns** follow `app/ui/legacy/Index.logic.ts`.
    - **Amounts:** the Contract and Balance columns follow `server/job-scope.ts` `stripAmounts`. The General contractor sees no amount.
    - **Documents:** the General contractor gets only documents without a customer amount (no quote, agreement, change order, invoice, receipt or credit memo). Sales get no invoice, receipt or credit memo.
    - **Deleted tab** (`index.manage`): Record, What it was, Deleted by, When, Restorable until. By default it lists deletes inside the window. `older=true` lists those past it, still restorable.
    - **The CSV cell escape** is a pure function in `packages/domain`. A cell that starts with `=`, `+`, `-`, `@`, tab or carriage return gets a leading `'`, and quoting follows RFC 4180.
    - **Tests:** a unit test for the escape; integration tests for the tabs by role, the window and `older`, and the CSV over HTTP, including the escape and the General contractor's refusal.
  - **T3: delete for good.**
    - **The request.** Owner/Admin (`index.manage`); the body carries the P-number, which must match. Only a deleted job can be deleted for good.
    - **The guard refuses by default.** It reads every foreign key to `project` from `pg_constraint` at run time.
      - The job may be deleted only when every referencing table holds no rows for it, except an explicit allowlist of draft-only tables that the purge empties first: `project_stage_status`, and `project_contact` when no delivery and no `encounter_outcome` touches it. Add more only after showing they hold no approved, used or append-only data.
      - Any other row refuses with 409 and the reasons in words: an approved quote, a signed agreement, a payment, a photo, a delivery, a recorded outcome (an opt-out must never be erased), or "other records".
      - Another project's `repeat_of` pointing at it also refuses.
    - **Unclassified tables.** A unit or integration test lists the referencing tables from `pg_constraint` and fails on any table that is not classified (allowlisted, or mapped to a reason), so a table another lane adds cannot slip through.
    - **The write.** In one transaction: write the typed note into `delete_note` (audited), empty the allowlisted rows, then delete the project. The audit trigger keeps the deleted row, so no new log table is needed. The idempotency record must not reference the project, so a replay still answers.
    - **P-numbers** are never reissued (`job_counter`); the test confirms it.
    - **Tests:** each refusal reason, a clean purge, the audit row, the replay, the wrong P-number, a job that is not deleted, and the role matrix.
  - **Records:** `docs/tasks/A47-engine.md`, `docs/changes/2026-12-09-A47-engine.md`, and one CURRENT_STATE line.
- Out:
  - Every screen.
  - The Customers tab: A45 (PR 93) is not on main yet. It joins when A45 merges; T1 then also drops deleted jobs from A45's customer job lists and Sales scope.
  - The Warranties tab and anything that reads closeout or warranty state (waits for A37; coordinator, 2026-12-09).
  - Merge, which is A45's customer merge.
  - Retention after 90 days for retired jobs, which is the Archive note's own question and is not decided.
  - Blocking writes to retired or deleted jobs: there is no central guard, so that is a separate task.

## Context pointers
- Plan: `docs/plan/rooftec-app-plan.md:1822` (A47), `:755`, `:1923` (W5), `:1930` (W12), `:1951` (W26).
- Specs: `docs/spec/data-model.md:20-22`, `docs/spec/backup-restore.md:48`.
- Decisions: `docs/decisions/decision-register.md:870` (Index row, Jaran), `:1551` (restore window), `:2113` (W26).
- Design: `app/ui/generated/Index.tsx:730-900` (Archive and Deleted tabs, "Delete for good" asks for the P-number) and `app/ui/legacy/Index.logic.ts:19-22` (roles), `:119` (Jobs columns), `:195-203`, `:267` (the purge refusal text: "A job with an approved quote, a signed agreement or a payment stays on file").
- Existing code:
  - `project` status open/retired: `db/migrations/002_leads_projects.sql:26,129-157`;
  - retire and restore: `server/projects.ts:414,424`;
  - list route: `server/projects.ts:317`, `server/search.ts:151`;
  - job scope and amounts: `server/job-scope.ts`;
  - CSV: `server/export.ts:287`;
  - settings: `db/migrations/043_setting_values.sql`, `scripts/gen-constants.mjs`;
  - access: `packages/domain/src/access.generated.ts` (area `index`), `server/authorize.ts`;
  - append-only trigger: `db/migrations/005_photos.sql:105`; audit trigger: `db/migrations/001_tenancy_auth_audit.sql:151`.
- Pattern: A45's engine (`git show origin/claude/a45-customers-engine:server/customers.ts`) for routes, actions in no area, and tests; A21 (`server/tools/`) for idempotency.

## Constraints
- No new dependencies.
- Synthetic data only.
- Unknown is not zero.
- No real names or prices.
- Migration number 073 (this lane's block, 070 to 079).
- Nothing is deleted on a timer: no pg-boss job and no scheduled sweep.

## Acceptance checks
- [ ] `npm run typecheck` exits 0
- [ ] `npm test` passes (including the CSV escape and the authorize matrix)
- [ ] `npm run constants:check` passes and the 90-day line carries Carson's 2026-11-17 date
- [ ] `npm run test:integration` passes, including the A47 integration file:
  - delete, restore and purge round trip;
  - purge refused with reasons for an approved quote, a signed agreement, a payment, a photo, a delivery and an outcome;
  - the audit row of a purge, and the unclassified-table test;
  - the window and `older=true`;
  - the role matrix with every Jaran limit;
  - CSV escape;
  - deleted jobs absent from `/projects` and search.
- [ ] `npm run secrets:check` and `npm run licenses:check` pass; `npm run build` passes

## Open questions
- None blocking. Our readings for Carson to overrule:
  - Only the Owner or an Admin deletes, restores a deleted job or deletes for good, even within the window. Sales and the Project manager keep the existing un-retire of their own jobs.
  - Export is Owner/Admin only; whether the Project manager may export is open.
  - Delete for good refuses on any record that is not draft-only, which is stricter than the design's three reasons.
