# Task record: A48a part 2, the pilot records (paperwork fix log, baseline, review results)

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A48a part 2 of the app plan (`docs/plan/rooftec-app-plan.md:1834`: "migration (fix log, baseline, review results)"), tier L (a migration, a role rule); three review rounds |
| Approved | The coordinator's queue (2026-12-12: "Next is A48a part 2 … a new block, 170–179; take 170 first"), under Carson DeYoung's standing approval of working through the plan's tasks in order (2026-11-06). Brief `docs/briefs/a48a-part2-pilot-records.md` (plan gate passed 2026-12-12) |
| Goal | The three pilot records stored, append-only and tested, with routes the Reports board can draw; the plan's A48a files are built (the migration, receivables, margin, the timers, the CPA export) and the board's pilot records have routes; A48a's "done when: every report number comes from a tested route" is not yet met for the board's coverage, draft against measured and the other W1 speed measures (no route; open item) and door counts (A42) |
| Branch | `claude/a48a-part2` (from main `359b38c1`). Pull request 174 |
| Effort, wall clock, provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or package. Model usage is Carson's own |
| Golden fixtures | Unchanged |
| Exit lines | T17 (timers and the paperwork-fix log produce the exit table from stored records): the fix log, baseline and review results are stored and readable; the exit table on the board waits for a screen change (open item). CG15 (an independent CSV reproduces each record): passed (`t9-export-restore`: the three tables export every column and restore). A47 (purge): passed (`a47-purge`: a fix line blocks the purge) |

## What was built
- `db/migrations/170_pilot_records.sql`: `paperwork_fix` (with withdrawals by `withdraws_id`), `pilot_baseline`, `pilot_review_result`; append-only as migration 123 (forced RLS, tenant policy, `append_only`, truncate refused, `audit_row`, `refuse_link_writes`, select and insert grants only, an idempotency key per company); a guard (active Owner/Admin; the job in the company; a line withdrawn once; a review day not after today in the company's zone).
- `server/pilot-records.ts`: `GET`/`POST /api/pilot/fixes`, `POST /api/pilot/fixes/withdraw`, `GET`/`POST /api/pilot/baseline`, `GET`/`POST /api/pilot/reviews`; Owner/Admin only by role before anything is read; idempotent; a fix names a signed document of the job (quote, agreement, change order, cancellation notice, execution record), looked up by id in the job's document list (`documentOfJob`, added to `server/documents.ts`).
- Inventories: `server/export.ts`, `tests/integration/t9-export-restore.test.ts`, `server/index-delete.ts` (`PURGE_REASONS`), `server/project-history.ts` (the label "Paperwork fix").

## Checks
| Check | Result |
|---|---|
| `npm run typecheck` | Passed (after every round) |
| `npx vitest run tests/unit/a48a-reports.test.ts` | Passed, 43 of 43 |
| `tests/integration/a48a-pilot-records.test.ts` | Passed, 23 of 23 |
| `t9-export-restore`, `a47-purge`, `table-guard` | Passed (37, 59; `table-guard` in the builder's group of 127) |
| `a15-sweeps`, `a16a-visibility` | Passed, 29 of 29 (local run with a 90 s timeout for this slow sandbox) |
| A32 documents tests (after `documentOfJob` was added) | Passed, 11 of 11 |
| Upgrade check | A copy of the populated e2e database (`createdb -T rooftec_e2e`) at 92 migrations, highest 154, migrated by this branch to 93, highest 170; company 13, project 19, membership 63, audit_event 1,081 and photo 3 rows before and after; the three tables present; the copy dropped |
| CI on PR 174 | Green on `1aa9e8e2` (main merged): 16 jobs passed, 2 skipped, every database shard included |

## Defects
- Review round 1: the fix log accepted any document of the job, uploaded files and payment papers included (fixed: signed kinds only; the refusal test failed first); the review day's "not after today" was tested only far in the future (fixed: today and tomorrow in the company zone); the job history named a fix "Record" (fixed).
- Review round 2: the restore test listed the tables but held no rows (fixed: a line, its withdrawal, a baseline and a review exported and restored; with the tables left out of the export, 3 tests failed); the route test now loops over every kind the job lists; the withdraw route is in the View-as test.
- Review round 3: passed. Nits fixed: a NUL character in free text is refused as a 400 (it would have been a database error); a review day before 1900 is refused with a plain message; the document is found by id, so a job with more than 500 documents still finds an old signed paper.
