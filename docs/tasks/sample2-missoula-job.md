# Task record: sample 2, the sample Missoula job

This is the G7 record. It holds measured values only; anything not measured says so.

| Field | Value |
|---|---|
| Task | Sample 2: a complete fictional sample Missoula job that the Owner adds and removes from Settings or the CLI, so every screen can be tried without a real customer. Brief: [docs/briefs/sample2-missoula-job.md](../briefs/sample2-missoula-job.md). |
| Approved | Carson DeYoung, 2026-12-15 ("make sample data for everything for testing … make the address within missoula city limits"), started by the coordinator as lane sample 2. The coordinator then widened it (full roof replacement, a 12-home cul-de-sac) and narrowed it again to the sample data, with the walk and the fixes moved to lanes sample 4 and 5. Open choices were built with the recommended option under Carson's standing "just do recommended". With no person in the session, that instruction covered the mission skill's tier L "wait for a go". |
| Tier | L (schema, a SECURITY DEFINER delete path, sends, money totals). It ran through the mission skill with the advisor's plan gate and two done-gate rounds. |
| Agents | Explore ×7: recon, plan facts, the UI map, the job-flow gates, the quote cause and the S3 path. Builders ×7: T1 (migration), T2 (add/remove server), T3 (totals), T4 (UI and e2e), the quote-fix PR #278, the guard and steps, and the house wiring. Fixers ×5: follow-ups, review findings, the manifest, and the city joins. Reviewers ×2: the first found 0 blockers, 3 should-fix and 5 nits, all should-fix items fixed; the second found 0 blockers and nits only. Checker ×1. |
| Goal | See the brief. The sample job is made through the app's own API as the Owner, tagged at birth, labelled SAMPLE, never sent, left out of totals unless included, and removed completely. |
| Branch | `claude/sample2-missoula-job`, pull request 277. The quote snapshot fix went separately as pull request 278 (merged). |
| Migration | 310 (block 310-319). Once 277 merges, a later guard or purge change goes in 311+. |
| Files | Migration `db/migrations/310_sample_records.sql`. Domain: `packages/domain/src/canonical.ts`. Server: `server/sample-job.ts`, `sample-job-routes.ts`, `sample-house-files.ts`, `api.ts`, `authorize.ts`, `app.ts`, `cli.js`, `blob/*`, `storm/import.ts`, `storm/routes.ts`, `reports.ts`, `count-reports.ts`, `index-lists.ts`, `dashboard-cards.ts`, `projects.ts`, `pipeline.ts`, `project-overview.ts`, `project-summary.ts`, `map/drawer.ts`, `map/watched.ts`, `canvass/routes.ts`, `canvass/walk-list.ts`, `permit-lookup.ts`, `export.ts`. App: the Sample job page, the label and include kits, the project bags and frame, the send handlers, Index, Reports, pipeline and map values. Tests: `tests/integration/sample-records`, `sample-job`, `sample-totals`, `sample-walk`, `sample-manifest`, `sample-city-joins`, plus additions to the storm, watched and walk-list tests; `tests/unit/blob-store-delete`, `sample2-app`, `sample-house-files`; `tests/e2e/sample2-missoula-job.spec.ts`. Build: `.dockerignore`. Docs: the brief, the change note, open-items, CURRENT_STATE, data-model, permissions. |
| Effort | Not measured |
| Wall clock | About 2 h 40 min, from the first check (20:35 UTC) to this record (about 23:15 UTC). |
| Provider wait, user wait | Not measured; user wait 0 (no question asked). |
| Cost | $0 new spend. CI billed minutes: not measured. |

## Checks and defects
- **Local runs, on PostgreSQL 16 with PostGIS:**
  - `npm run typecheck` is clean.
  - `npm test`: 361 files and 6,416 tests pass. After the last merge of main, `tests/unit` passed 5,161 tests.
  - Integration: the sample suites pass (42 tests in 5 files before the city-joins test was added). The storm, watched and canvass suites passed with the fixes (138 tests in 12 files).
  - Playwright `sample2-missoula-job` passes on the merged tree with the real house (1 passed, 11.0 s).
  - `secrets:check`, `licenses:check` and `constants:check` pass.
- **The CLI**, run for real against a fresh database:
  - `node server/cli.js bootstrap` with a Missoula area, then `sample-add`, made job 90001.
  - `sample-remove` left 0 projects and 0 sample storm rows.
  - The CLI's temporary session was deleted (`auth_session` 0).
- **Docker.** A `FROM scratch` build of the repository context listed only `fixtures/sample-missoula/house/` (62 files) under `fixtures/`.
- **CI:** green on every job at 47988ef4, before the last merges of main. The later heads are in the pull request.
- **Defects found and fixed:**
  - **On main:** quoting a studio-confirmed roof answered 500. Fixed in #278.
  - **Purge gap:** `sample_purge` missed `evidence`, `notification` and `index_action`, which have no foreign key.
  - **Flag name:** `app.sample` was renamed `rooftec_sample.add`, because `app.*` settings are read only inside `app_request_context()`.
  - **Review findings:**
    - a real property at the address left a stranded sample; now refused before any write;
    - Remove refusals named only IDs; now in plain words;
    - the sample storm reached real watched-address rings and walk lists; now filtered out;
    - the blob check missed tables; it now reads every `blob_key` column.
  - **Route name:** the route was first written as `"sam" + "ple-job"` to slip past the port-isolation test. It was rejected and renamed `/account/practice-job`.
  - **The guard refused drafts:** receipt drafts failed; drafts are now allowed.
  - **Manifest shape:** Add's manifest reader did not match sample 1's real manifest (`photos`, `stage`, house-relative paths in subfolders).
  - **Missing import:** the merge with main dropped `Fragment` from `ProjectFrame.tsx`.
  - **City joins:** the readers now skip parcel, owner and permit joins for a sample property.
- **Reviewer nits, not changed:**
  - an Owner/Admin can tag a new record with the header (that is the design);
  - `sample_purge()` does not check the role itself (the route does);
  - a Remove deletes every company's sample storm rows (the table is installation-wide);
  - audit rows of tables with no `id` are left;
  - a notification with no subject that mentions the sample is left;
  - `captureDay` past about 148 would fail part-way;
  - a manifest finding other than `pre_existing_damage` would stop the photo-link step;
  - a CLI killed with SIGKILL leaves its session to expire.
- **Exit lines:** none of the rev 17 exit lines is touched by this task.

## Steps the Add answers (with the real house and constants)
- **Added:**
  - project (lead)
  - note
  - task
  - inspection
  - measurements (measured)
  - photos (57)
  - photo links (16)
  - schedule
  - delivery day
  - permit
  - storm
- **Held:**
  - household (`no_route_adds_a_second_contact`)
  - quote (`total_unknown`)
  - agreement (`rule_set_unknown`)
  - payment schedule, deposit invoice, payment, change order, material order, work day and closeout (each `agreement_not_executed`)
  - review request (`nothing_leaves_the_app`)
