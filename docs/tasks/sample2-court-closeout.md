# Sample 2f (PR B): Sample Court homes past signing, to closed out

- **Task:** sample 2 lane, delegated by the coordinator for Carson DeYoung on 2026-12-16 (brief `docs/briefs/sample2-court-closeout.md`). It follows PR A (#327).
- **Goal:** lot 9 signed with a deposit, lot 10 in production, lot 12 closed out with its warranty and certificate, all through the app's API as the Owner. Holds wherever the company's own values are missing. Phase photos on each lot. The SAMPLE line on every paper.
- **Files:**
  - Server: `server/sample-court-closeout.ts` (new), `server/sample-job.ts`, `server/sample-culdesac-files.ts`, `server/sample-job-routes.ts`, `server/sample-prices.ts`, `server/documents.ts`, `server/inspection-report.ts`, `server/pick-list.ts`, `server/materials.ts`, `server/project-export.ts`.
  - Page: `app/paper/sample-job-live.ts`, `app/pages/account/SampleJobPage.tsx`.
  - Database and build: `db/migrations/314_sample_purge_counts.sql`, `.dockerignore`.
  - Tests: `tests/integration/sample-court-closeout.test.ts` (new), `sample-court-projects`, `sample-job`, `sample7-bundle`.
  - Docs: the change note, `docs/plan/open-items.md` (Sample 2, item 22), `CURRENT_STATE.md` and this record.
- **Effort:** a production-path re-walk in four variants (plus two without a permit), then one builder session, one review and fixes.
- **Wall clock, provider wait, user wait and cost:** not measured.
- **Add timing:** all twelve lots took 14.8 s with the company details and years set, and 11.8 s without (one local run each, local-disk blobs).

## Checks and defects
- **Builder's run:**
  - `npm run typecheck`: passed.
  - `npm test`: 6,593 passed.
  - `npm run secrets:check`: passed.
  - Integration (local PostgreSQL 16 with PostGIS): 87 of 87 passed. That is `sample-court-closeout` (11, new), `sample-court-projects` (15), `sample-job` (18), `sample7-bundle` (13), `sample-practice-sign`, `sample-totals` and `sample-records`.
- **Defects found while building:**
  - **Remove failed after a closed-out lot.** `sample_purge()` passed more than 100 arguments to `jsonb_build_object`. Fixed by migration 314.
  - **A resumed quote read "waiting for quote".** It now treats an accepted quote as already approved.
- **Re-walk verdicts (the brief's "Settled" list):** every step through closed works on the same day. Closing needs a permit record. The order hold never lifts on the Add day.

## Exit lines
Rev 17 exit lines touched: none changed. No golden fixture value moved.
