# Task record: A30 engine, measure and inspect on the server

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A30 of the app plan (`docs/plan/rooftec-app-plan.md`, "A30 · Project: measure and inspect"), engine only, tier L (role rules, a lock, a database guard rewrite). The screen `app/pages/project/measure/` waits for A28 |
| Approved | The coordinator, 2026-12-10, under Carson DeYoung's standing approval of working through the plan's tasks in order (2026-11-06). Brief `docs/briefs/a30-measure-engine.md`. Migrations 075 and 076 from the screens lane's block 075–079 |
| Goal | The brief's acceptance checks: FX03 and FX04 unchanged; draft values never reach a customer line; checklist and findings locked after acceptance; the General contractor (Jaran) reads without the Customer price column, adds photos and reports a hidden condition only on a job assigned to him, and changes no measurement |
| Branch | `claude/a30-measure-engine` (main at `f6cc8f1` merged in) |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or package. Model usage is Carson's own |
| Exit lines | F.8 ($0 new spend): passed. B1.5 (unauthorized access is denied server-side): not run as an exit line; the A30 api and SQL tests cover the role matrix for the new routes and tables. FX03, FX04 (`t11-draft-quote`): passed unchanged. No other rev 17 exit line is touched |
| Legal audit | None: no legal or licensing point arose |

## What was built

- **Migration 075** `db/migrations/075_inspection_stage.sql`: `inspection` on `photo_stage`, on its own because a new enum value cannot be used in the transaction that adds it.
- **Migration 076** `db/migrations/076_inspection.sql`:
  - Five tables: `inspection_answer`, `inspection_finding`, `hidden_condition`, `inspection_photo` and `project_waste`. Each has tenant RLS, audit, append-only rules and supersedes chains with no forks.
  - Role guards mirror 037 and 042. Answers and findings take the Owner/Admin, Sales and the PM. A hidden condition takes the Owner/Admin and the General contractor on an assigned job. A photo link follows the assigned rule. Waste follows the General contractor's Materials count rule.
  - RT409 `locked_after_acceptance` refuses answers and findings. A deferred check requires at least one photo on a hidden condition. Idempotency keys stop duplicate findings and waste rows.
  - The live `completion_record_guard` is patched so its stage loop skips `inspection`. 037's General contractor change is kept.
- **Routes** `server/inspection.ts`:
  - The view `GET /projects/:id/inspection` serves the checklist, findings, the hidden condition, photo links, waste and the takeoff, which is computed and never stored. `customerPrice` appears only for a reader of the job's amounts, and material prices only for a reader of supplier prices. The keys are absent otherwise.
  - Five writes: answers, findings, hidden condition, photos and waste.
- **Access:** `inspection.record` (Measure Full), `waste.set` (Materials Full) and `hidden.report` (the General contractor's extras) in `server/authorize.ts`.
- **Domain:** `packages/domain/src/inspection.ts` holds the lines, answers, kinds, the waste validator and chain helpers. `INSPECTION_STAGE` and `UPLOAD_STAGES` are in `photos.ts`, and `PHOTO_STAGES` keeps the four required stages.
- **Export and purge:** the five tables are in the company export and in the purge refusal labels.

## Defects found and fixed in the mission

- A route lock on measurements after acceptance broke signed FX07 tests (`t12-fx07-version-chain` 3, `t15-change-order-api` 1), which re-measure after acceptance for a change order. It was dropped; the pin is the lock (change note).
- Review round 1 found one blocker and one should-fix, both fixed. The blocker: the new tables were missing from the company export (`t9-export-restore`). The should-fix: waste and findings had no idempotency. One nit was fixed: the purge labels. A second fix, which turned old stored Measure Full rows into Read, went out with 077 at the done gate.
- The first merge of main (`c5a8037`) conflicted in two union lists: `index-delete.ts` and `t9-export-restore.test.ts`. Both sides were kept. The second merge (`9c185e0`) merged cleanly. The migrator applies any file not yet recorded (`server/migrate.ts`), so 075 and 076 apply on a database that already has 080.

## Checks (2026-12-10)

| Check | Result |
|---|---|
| Baseline before any change | t11-draft-quote, t11-measurements, t15-closeout-sql, t15-closeout-api, t8-photos, a15-job-scope and migrations: 7 files, 141 tests passed (local PostgreSQL 16 + PostGIS 3.4) |
| `npm run typecheck` | Passed (after the merge of main) |
| `npm test` | 3,513 passed, 5 skipped, 1 to do (after the merge of `f6cc8f1`; A22 joined the two action and export lists) |
| Integration, mission files | a30-inspection-api, a30-inspection-sql, t12-fx07-version-chain, t15-change-order-api, a14-roles, t11-measurements and migrations: 7 files, 129 passed. t9-export-restore, a47-purge, a30 api and SQL, a14-roles and migrations after the merge: 6 files, 160 passed |
| Full integration suite | See the pull request's CI run on the final head |
| Review | One review (verdict fix-needed: one blocker, one should-fix, three nits). Three were fixed (the stored-rows nit went out with 077). One nit stays open for Carson: the Crew `inspection` stage. Done gate: 077 dropped, the answer and finding guards aligned, the A15 sweeps fixed (`total` absent for non-readers of amounts; two narrow exemptions). Re-review of the fix rounds on a database: pass (two nits, no change); a30 api and SQL, a15-sweeps, t9-export-restore and a47-purge 146 of 146; access and authorize 47 of 47 |
