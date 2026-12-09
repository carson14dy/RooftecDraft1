# Task record: A47 engine, the Index lists, soft delete and guarded permanent delete on the server

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A47 of the app plan (`docs/plan/rooftec-app-plan.md`, "A47 · The Index"), engine only, tier L (two migrations, role rules, an erase path): the Index lists and "this list as CSV" with formulas escaped, soft delete and restore of a retired job, and a guarded delete for good. Every screen, the Warranties tab, closeout documents and merge are out |
| Approved | The coordinator, 2026-12-09, under Carson DeYoung's standing approval of working through the plan's tasks in order (2026-11-06). Brief `docs/briefs/a47-index-engine.md`. Migrations 073 and 074 assigned from the lane's block. The 90-day restore window is Carson, 2026-11-17 |
| Goal | The brief's acceptance checks: migrations 073 and 074 apply; the A47 integration tests pass; the CSV escape is tested as a pure function; the access and authorize unit tests cover `index.read`, `index.export`, `index.manage`; the constants block carries the restore window as a number |
| Branch | `claude/a47-index-engine` (main at `a8b69cc` merged in) |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or package. Model usage is Carson's own |
| Exit lines | F.8 ($0 new spend): passed. S6 (soft delete with restore; admin-only permanent delete, logged, blocked once a record is approved or used): covered by the A47 integration tests. B1.5 (unauthorized access is denied server-side): not run as an exit line; the A47 tests cover the role matrix for the new routes. W12 (a deleted job leaves the Deleted tab after the window, stays stored, nothing erased by a timer, a restore brings it back): passed (`a47-lists` window and `older`, `a47-index` restore). W26 ("Deleted more than 90 days ago" with Restore, Owner/Admin only): passed (`a47-lists`, `a47-index`). W5 (merge rules): not run; merge is A45's customer merge, and the two-open-jobs refusal is an open item. No other rev 17 exit line is touched |
| Legal audit | None: no legal or licensing point arose |

## What was built

- **Migration 073** `db/migrations/073_index_soft_delete.sql`: `deleted_at`, `deleted_by`, `delete_note` on `project` (time and person together; only a retired job), and `index_action` (idempotency for delete, restore, purge; `project_id` is plain data, so a replay outlives the job).
- **Migration 074** `db/migrations/074_index_purge.sql`: `index_purge_project()` (security definer, app role only), the one way a job is erased; the log tables' trigger allows a DELETE only inside it, through the flag `rooftec_purge.project` (not request context; opens nothing alone, as the app role has no DELETE on those tables).
- **Routes** `server/index-delete.ts` (delete, restore, delete for good; the foreign keys onto `project` are read from `pg_constraint` and every unclassified table refuses) and `server/index-lists.ts` (Jobs, Properties, Documents, Photos, Archive, Deleted, each also as CSV). The restore window is read as a number from `CONSTANTS["IDX-1"].restoreWindowDays`.
- **Domain** `packages/domain/src/csv.ts`: the cell escape (leading `'` for `= + - @` tab and carriage return; RFC 4180 quoting).
- **Access** `index.read`, `index.export` and `index.manage` in `server/authorize.ts`.
- **Fix round:** the purge flag moved out of the reserved `app.` namespace (T13 test); a deleted job leaves A45's customer job lists and the Sales customer scope while an opt-out recorded on it still suppresses; the window is a real setting in the constants block; the Documents tab no longer reads `closeout_document` (held for A37); a replay of a delete or restore key after a purge answers `{replayed: true, job: null}`; a deleted job's photo, job document and payment document answer 404 by id for all but the Owner or an Admin.

## Checks (2026-12-09)

| Check | Result |
|---|---|
| `npm run typecheck` | Passed (fix round) |
| `npm test` | 3,305 passed, 5 skipped, 1 to do (fix round, after the pins moved) |
| `npm run constants:check` | Passed (version 0.6) |
| Integration: `a47-index`, `a47-lists`, `a47-purge`, `a45-customers`, `a15-sweeps`, `table-guard`, `migrations`, `t9-export-restore`, `a18-settings` | 9 files, 162 tests passed (fresh PostGIS 18 database); a47-index and a47-purge passed again after the final test edit |
| `npm run secrets:check` | No credentials found (1,796 files) |
| Final run on the whole suite (after merging main `a8b69cc`) | `npm run typecheck` clean; `npm test` 3,321 passed, 5 skipped, 1 to do; constants, licences, port (132 generated files match) and secret scan (1,815 files) pass; `npm run build` passes; `npm run test:integration` 133 files, 1,769 tests passed (fresh PostGIS 18 database, PostgreSQL 18 dump tools, 1,315 s) |
| Review | One review (fix-needed: four should-fix, two nits), all fixed; a re-check of the six fixes passed with no new finding |
