# Brief: A48a part 2, the pilot records (paperwork fix log, baseline, review results)

Project: Rooftec
Tier: L (a migration, three append-only tables, a role rule)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
The three pilot records the plan names for A48a (`docs/plan/rooftec-app-plan.md:1834`, "migration (fix log, baseline, review results)"; plan :731 "small event tables") are stored, append-only and tested, with read and write routes the Reports board (A48b) can draw. With part 1 (PR 156), the W8 counts (PR 167) and the board (PRs 161, 171), the plan's A48a files are built (the migration, receivables, margin, the timers, the CPA export) and the board's pilot records have routes; A48a's "done when: every report number comes from a tested route" is not yet met for the board's coverage, draft against measured and the other W1 speed measures (no route; open item) and door counts (A42) (corrected at the done gate, 2026-12-12).

## Why
Plan A48a; T17 instrumentation (`docs/spec/c-asphalt.md:196-225`, `docs/plan/rooftec-plan-rev19.md:195-227`): "Carson keeps a one-line log of every manual paperwork fix"; "Baseline first (D17, W1): on the paper job before job 1, log paperwork fixes, minutes from arrival to approved quote, on-roof minutes, office minutes per job, photos and documents per job"; the exit review's pass marks. The coordinator assigned migration block 170–179 on 2026-12-12 ("take 170 first").

## Definitions (engine lane, 2026-12-12, recommended option, for Carson to overrule; from the design's sheets `app/ui/legacy/Reports.logic.ts:143-183`)
- **Paperwork fix log** (`paperwork_fix`): one row per manual fix to a Rooftec-signed document: the job (required), the signed document it fixed (required: the document's kind and id as the job's document list gives them, and its label at the time, so the line reads the same after the document changes), what was fixed (text, 1 to 300 characters), the minutes it took (whole, 1 to 999), who logged it and when. The paper system's fixes are the baseline's count, not log lines (the design's sheet offers only a Rooftec job's signed documents).
- **Baseline** (`pilot_baseline`): one row per entry of the five measures, each a whole number 0 to 9,999, all required: paperwork fixes per job, minutes from arrival to approved quote, minutes on the roof, office minutes per job, photos and documents per job. The current baseline is the latest row; earlier rows stay (a change is a new row).
- **Review result** (`pilot_review_result`): one row per recorded result: the figure (one of five: `wipe` photo durability, `restore` restore drill, `export` export reopens without the app, `unaided` field use unaided, `teachback` job summary teach-back), passed or not passed, the day it was checked, who checked it (text, 1 to 120), an optional note (up to 500). The current result per figure is its latest row; earlier rows stay.
- **Append-only** (as migration 123): `company_id`, forced RLS with the tenant policy, `append_only` on update and delete, truncate refused, `audit_row`, `refuse_link_writes`, `grant select, insert` only, an `idempotency_key` unique per company, `created_by`, `created_at`, `created_xact`. A guard refuses a write by anyone but an active Owner/Admin and checks the job and document belong to the company.

## Routes and access (recommended)
- `GET /api/pilot/fixes`, `POST /api/pilot/fixes`; `GET /api/pilot/baseline` (current and history), `POST /api/pilot/baseline`; `GET /api/pilot/reviews` (current per figure and history), `POST /api/pilot/reviews`. Each is `route("project.read", …)` then the `canSeeCommission` role lock (Owner/Admin), before anything is read, as the W8 counts are. POSTs take an idempotency key; a replay returns the stored row; a reused key with a different body is 409 `key_reused` (as `server/materials.ts`).
- A deleted job's fix lines are left out of the read (A47); a fix line keeps its job from being purged (pilot evidence: `PURGE_REASONS`, "a paperwork fix").
- No money anywhere; no key matching `AMOUNT_KEY` or `COMPANY_TOTAL_KEY`.

## Scope
- In: `db/migrations/170_pilot_records.sql`; `server/pilot-records.ts` registered from `server/reports.ts`; validation helpers in `packages/domain/src/reports.ts` if pure; `server/export.ts` (`TABLES`), `tests/integration/t9-export-restore.test.ts` (table lists), `server/index-delete.ts` (`PURGE_REASONS`); tests `tests/integration/a48a-pilot-records.test.ts` (append-only refused at the database, RLS across two companies, the role lock for every role and a stored Reports Read and View-as, idempotent replay and `key_reused`, validation bounds, a document from another job or company refused, current = latest, deleted job left out, purge blocked) and unit tests; the upgrade check (main's migrations to 154 on a populated database, then 170). Records: task record `docs/tasks/A48a-part2.md`, change note, CURRENT_STATE, open items, `permissions.md`, `data-model.md` (the three tables), decision register.
- Out: drawing the three sheets and the fix log on the Reports board (a later screen change; the board keeps them off).

## Constraints
No new dependency. Synthetic data only. Local checks first; one push when ready. Three review rounds (A48a is in CURRENT_STATE's full-three-rounds list).

## Tickets
| Ticket | Goal | Owned files | Check |
|---|---|---|---|
| P1 | migration 170 and its database tests | `db/migrations/170_pilot_records.sql`, `tests/integration/a48a-pilot-records.test.ts` (database part) | that test, `table-guard`, the upgrade check |
| P2 | routes and inventories | `server/pilot-records.ts`, `server/reports.ts` (registration), `server/export.ts`, `server/index-delete.ts`, `tests/integration/t9-export-restore.test.ts`, the route part of the test | that test, `t9-export-restore`, `a47-purge`, `a15-sweeps`, `a16a-visibility` |

## Plan-gate closures (engine lane, 2026-12-12, after the advisor's plan gate; recommended option, for Carson to overrule)
- **Migration 170 is free** on main and on every remote branch (checked 2026-12-12).
- **A wrong fix line can be withdrawn:** a withdrawal is a new row naming the line it withdraws (`withdraws_id`) with a reason (1 to 300), by the Owner or an Admin; a withdrawn line leaves the log's count and list (it stays in the history and the export). A line is withdrawn at most once; a withdrawal cannot itself be withdrawn. Baseline and review results correct by latest-wins.
- **The document reference is checked by the server, not the database:** the job's document list (`server/documents.ts` `storedRows(c, projectId, …)`, the A32 list) gives each row's id, kind and label; the POST takes the id, the server finds it in that job's list (else 400 `invalid`, field `documentId`) and stores kind, id and label. The database guard checks the job belongs to the company and the writer is an active Owner/Admin. The "another job's document" test targets the route.
- **Purge:** a fix line keeps its job from being deleted for good, as `cost_entry` does (`PURGE_REASONS`, "other records"); open item for Carson.
- **Lists in the domain package:** the five review figures and the two results (`passed`, `not_passed`) live in `packages/domain/src/reports.ts` with a schema-against-list test against the migration's check or enum. The checked day is a date, not after today in the company's zone.
- **Keys:** no answer key matches `AMOUNT_KEY` (`server/job-scope.ts:190`: avoid `base…`, `change`, `total…`, `rate…`) or `COMPANY_TOTAL_KEY`; the test asserts it. The baseline's fields: `fixes`, `arriveMinutes`, `roofMinutes`, `officeMinutes`, `photosDocuments`.
- **Writes and the sweeps:** an empty-body POST writes nothing (400) for every role; a View-as POST is refused (the read-only guard); the role lock runs before validation and before any read.
- **Upgrade check:** a copy of the populated e2e database (`createdb -T rooftec_e2e`) migrated by main (154), then `npm run db:migrate` from this branch to 170; the before and after numbers go in the task record.
- **Open items:** Carson confirms the five review figures and pass or not passed (the design's sheet; this answers the earlier "review results not defined" item); the baseline requires all five numbers, as the design's sheet does, so a measure not taken would be typed as 0 (Carson).
- **Review round 1 (engine lane, 2026-12-12, recommended option, for Carson to overrule):** a fix line names a Rooftec-signed document: the job's quote, agreement, change order, cancellation notice or execution record (the design's sheet offers Quote, Contract and Change order, `app/ui/legacy/Reports.logic.ts:321`; the notice and the execution record are the drafted papers the SD and FTC clocks run on). Uploaded job files, the work order, pick list and inspection report (internal prints) and the payment papers are refused (400 `documentId`). Whether the certificate and the warranty count is an open item for Carson.
- **Review rounds 2 and 3 (engine lane, 2026-12-12, recommended option, for Carson to overrule):** a voided quote or change-order version is not on the job's document list and cannot be named; a voided agreement's paper is listed and can (the rule follows the list; open item). A withdrawal is `POST /api/pilot/fixes/withdraw` with the line's id in the body (a path parameter left the route sweep unreached). Free text holding a NUL character is refused as a 400; a review day before 1900 is refused; the named document is looked up by id within the job (`documentOfJob`), so a long document list cannot hide an old signed paper.
