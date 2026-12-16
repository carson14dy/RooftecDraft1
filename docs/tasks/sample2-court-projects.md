# Sample 2e (PR A): every Sample Court home is a sample project

- **Task:** sample 2 lane, delegated by the coordinator for Carson DeYoung, 2026-12-16 (brief `docs/briefs/sample2-court-projects.md`, PR A items 1 to 6).
- **Goal:** twelve sample projects, lots 1 to 6 up to quoted, customer and wants-and-needs for all twelve in the project export, the SAMPLE price book wired into Add, a versioned lot marker, Add and Remove checked.
- **Files:** `server/sample-job.ts`, `server/sample-court-profiles.ts` (new), `server/sample-culdesac-layout.ts`, `server/sample-prices.ts` (`ensureSamplePriceBookResult`), `server/sample-job-routes.ts`, `app/paper/sample-job-live.ts`, `tests/integration/{sample-court-projects (new),sample-job,sample-upgrade}.test.ts`, `tests/e2e/sample2-missoula-job.spec.ts`, the change note, `docs/plan/open-items.md` and this record.
- **Effort:** one builder session.
- **Wall clock / provider wait / user wait / cost:** not measured. A timed Add of all twelve lots: 7.2 and 7.9 seconds (two local runs).

## Checks and defects
- `npm run typecheck`: passed. `npm test`: 6,568 passed, 5 skipped, 1 expected fail.
- Integration (one process, a local PostgreSQL 16 with PostGIS): all ten `sample-*` files, 90 tests, passed (`sample-court-projects` 15, `sample-job` 17, `sample-upgrade`, `sample-buildings`, `sample-records`, `sample-walk`, `sample-prices`, `sample-manifest`, `sample-city-joins`, `sample-totals`).
- Playwright (default workers): `sample2-missoula-job`, `sample-walk-front` and `sample-walk-back`, 13 tests, passed (the main job at lot 7 stays walkable).
- Defects found while building: a duplicate "storm" step on the main lot's result (`main.steps` is lot 7's own array; unchanged, pre-existing, harmless); lot 6 was first entered as "other" (tile) and its quote held; its files say asphalt shingles in a terracotta colour, so it is now asphalt and prices (2026-12-16).
- Expectations changed in existing tests (sample-job, sample-upgrade, the e2e page spec): eight sample projects became twelve, lots 2 to 4 lost their canvass statuses, the household step is now a job file, the files deleted by Remove rose from 125 to 163.

## Exit lines
Rev 17 exit lines touched: none changed. No golden fixture value moved.
