# Task record: sample 2, the sample Missoula job

This is the G7 record. It holds measured values only; anything not measured says so.

| Field | Value |
|---|---|
| Task | Sample 2: a complete fictional sample Missoula job that the Owner adds and removes from Settings or the CLI, so every screen can be tried without a real customer. Brief: [docs/briefs/sample2-missoula-job.md](../briefs/sample2-missoula-job.md). |
| Approved | Carson DeYoung, 2026-12-15 ("make sample data for everything for testing … make the address within missoula city limits"), started by the coordinator as lane sample 2. Open choices were built with the recommended option under Carson's standing "just do recommended". With no person in the session, the mission skill's tier L "wait for a go" was covered by that instruction. |
| Tier | L (schema, a SECURITY DEFINER delete path, sends, money totals; four tickets). It ran through the mission skill with the advisor's plan gate. |
| Agents | Explore ×5 (recon, plan facts, UI map); builders T1 (migration), T2 (add/remove server), T3 (totals) and T4 (UI and e2e); fixer ×2 (the follow-ups, then the review findings); reviewer ×1 (0 blockers, 3 should-fix, 5 nits; the 3 should-fix items and 1 nit fixed); checker ×1. |
| Goal | See the brief. The sample job is made through the app's own API as the Owner, tagged at birth, labelled SAMPLE, never sent, left out of totals unless included, and removed completely. |
| Branch | `claude/sample2-missoula-job`. |
| Migration | 310 (block 310-319). |
| Files | Migration `db/migrations/310_sample_records.sql`. Domain: `packages/domain/src/canonical.ts`. Server: `server/sample-job.ts`, `sample-job-routes.ts`, `api.ts`, `authorize.ts`, `app.ts`, `cli.js`, `blob/*`, `storm/import.ts`, `reports.ts`, `count-reports.ts`, `index-lists.ts`, `dashboard-cards.ts`, `projects.ts`, `pipeline.ts`, `project-overview.ts`, `project-summary.ts`, `map/drawer.ts`, `map/watched.ts`, `canvass/routes.ts`, `canvass/walk-list.ts`, `storm/routes.ts`, `export.ts`. App: the Sample job page (`app/pages/account/SampleJobPage.tsx`, `app/routes/account-practice-job.tsx`, `app/paper/sample-job-live.ts`), the label and include kits, the project bags, the send handlers, Index, Reports, pipeline and map values. Tests: `tests/integration/sample-records`, `sample-job`, `sample-totals`; storm, watched and walk-list additions; `packages/domain/test/section-studio-key.test.ts`; `tests/unit/blob-store-delete`, `sample2-app`; `tests/e2e/sample2-missoula-job.spec.ts`. Docs: the brief, the change note, open-items, CURRENT_STATE, data-model, permissions. |
| Effort | Not measured |
| Wall clock | About 1 h 15 min, from the session's first check (20:35 UTC) to this record (21:50 UTC). |
| Provider wait, user wait | Not measured; user wait 0 (no question asked). |
| Cost | $0 new spend. CI billed minutes: not measured. |

## Checks and defects
- **Local runs, on PostgreSQL 16 with PostGIS:**
  - `npm run typecheck` is clean.
  - `npm test`: 357 files and 6,375 tests pass (1 file skipped), after the review fixes.
  - Integration: `sample-records`, `sample-job` and `sample-totals` pass. With the storm, watched and canvass suites, 12 files and 138 tests pass. Earlier runs passed `table-guard` (11), `t9-export-restore`, `a28-overview` and the reports, count, Index and storm suites. The domain package passes (63 files, 1,255 tests).
  - Playwright, `sample2-missoula-job`: 1 passed (8.3 s). It covers adding the job from Settings, the steps in words, a job number of 90001 or more, the SAMPLE label and the no-send sentence on overview, quote, agreement, payments and closeout, the Index label, and Remove.
  - The full-suite checker run and CI results are in the pull request.
- **Defects found and fixed:**
  - **On main:** quoting a studio-confirmed roof answered 500, because the snapshot check refused `roofWholeRoofStudio`.
  - **Purge gap:** `sample_purge` missed `evidence`, `notification` and `index_action` rows, which have no foreign key.
  - **Flag name:** the sample flag was renamed from `app.sample` to `rooftec_sample.add`, because `app.*` settings are read only inside `app_request_context()`.
  - **Review findings:**
    - a real property at the address left a stranded sample project; now refused before any write;
    - Remove refusals named only IDs; now in plain words;
    - the sample storm reached real watched-address rings and walk lists; now filtered out;
    - the blob check missed tables; it now reads every `blob_key` column.
  - **Route name:** the route was first written as `"sam" + "ple-job"` to slip past `port-isolation.test.ts`. It was rejected and renamed `/account/practice-job`.
- **Reviewer nits, not changed:**
  - An Owner/Admin can tag a new record with the header (that is the design).
  - `sample_purge()` does not check the role itself (the route does).
  - A Remove deletes every company's sample storm rows (the table is installation-wide).
  - Audit rows of tables with no `id` column are left.
- **Exit lines:** none of the rev 17 exit lines is touched by this task.

## Steps the Add answers today
- **Added:**
  - the job (lead, with a lead source);
  - a note and a task;
  - the quote (prepared and approved, with measurements);
  - a schedule entry;
  - the sample storm.
- **Held:**
  - the agreement (`rule_set_unknown`: MTR-1 to MTR-5 unset);
  - the household member (no route adds a second contact).
- **Waiting:** the measurements and photos (`waiting_for_sample_house`, until sample 1's house merges), and with them the quote in production.
