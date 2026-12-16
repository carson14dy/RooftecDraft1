# Sample 7: the project bundle (export, then import)

- **Task:** sample 7 lane, started by the coordinator for Carson DeYoung, 2026-12-16. Carson, 2026-12-16: "After you are done generating the homes, inspection photos, customer information, and customer wants and needs, all documents signatures. And all other information needed from projects. Put it all into a zip folder so I can put it all into a local app." Standing instruction: "just do recommended".
- **Goal:** one zip, the project bundle, holding everything the app keeps for the chosen jobs, and a way to load it into a local Rooftec.
- **Brief:** [docs/briefs/sample7-export-bundle.md](../briefs/sample7-export-bundle.md).
- **Tier:** M for part 1 (export); L for part 2 (import).

## Part 1: export (PR 326)

- **Files:**
  - `server/bundle-export.ts` (new).
  - `server/db.ts`: `withTenant`'s snapshot option, a repeatable-read, read-only transaction.
  - `server/documents.ts`: `openDocument` exported.
  - `server/project-export.ts`: `NEVER` exported.
  - `server/api.ts`: `POST /api/bundles`.
  - `server/app.ts` and `server/cli.js`: `export-bundle`.
  - `app/paper/project-bundle-live.ts` and `app/routes/settings.tsx`: the Settings control.
  - Tests: `tests/unit/bundle-export.test.ts`, `tests/unit/project-bundle-live.test.ts`, `tests/integration/sample7-bundle.test.ts`, `tests/e2e/sample7-bundle.spec.ts`, and `tests/e2e/addresses.ts` (the spec's addresses).
- **Agents:** two builders (server; Settings), a reviewer (7 findings, 4 SHOULD-FIX, all closed on re-check), three fixer rounds (review findings; a signed-agreement test and a real job in the e2e; the step log, studio confirmations, the Owner's own notes, and secret keys in audit JSON), and two advisor plan gates.
- **Checks:**
  - **Typecheck:** passed.
  - **Unit tests:** `npm test` passed, with 15 of 15 in the bundle unit file.
  - **Database test:** `tests/integration/sample7-bundle.test.ts` passed 13 of 13 locally on PostgreSQL 16 with PostGIS 3.4 (CI runs 18 with 3.7).
  - **End-to-end:** `tests/e2e/sample7-bundle.spec.ts` passed 1 of 1 locally.
  - **Real CLI runs:**
    - Development path: a fresh database, `sample-add`, then `export-bundle --sample-only` gave 8 jobs, 173 files and 6.25 MB. All 172 manifest hashes matched, and all 120 synced photos were present.
    - Production build path (`NODE_ENV=production`): the same export ran.
  - CI on the PR is the evidence of record.
- **Defects found and fixed in review:**
  - A repeat job took its original's job number.
  - A bad `--out` path crashed the CLI.
  - The 4 GB check missed property-level files; the zip writer now also stops before 4 GB.
  - Zip headers were set before the first byte.
  - The step log, studio confirmations and the Owner's own notes were missing.
  - Token-hash keys could ride inside audit JSON.
- **Exit lines:** B1.3 and F.5 (export opens without the app) are exercised by the tests above for this bundle. The rev 17 exit lines are otherwise not run by this task.
- **Wall clock, provider wait, user wait, cost:** not measured.

## Part 2: import

- **Files:**
  - `server/bundle-import.ts` (new).
  - `server/app.ts` and `server/cli.js`: `import-bundle`.
  - `server/bundle-export.ts`: the README's loading steps, with `NEVER_TABLE` and `CHILDREN` exported.
  - `db/migrations/375_bundle_import_audit.sql`: the `import` audit action.
  - Tests: `tests/unit/bundle-import.test.ts`, `tests/integration/sample7-import.test.ts`, and `tests/unit/no-trigger-bypass.test.ts` (its one named exception).
- **Agents:**
  - an import spike by the coordinator (it proved the trigger and deferred-key load on job P-90004);
  - a builder;
  - a reviewer: 2 blockers and 4 should-fixes, all closed;
  - two fixer rounds: the review findings, then the audit-number clash found by a real CLI run;
  - two advisor gates: the plan gate, and the reconcile on triggers.
- **Checks:** see `docs/changes/2026-12-16-sample7-import-bundle.md`.
- **NITs left:**
  - "Already loaded" is decided by project ids alone.
  - A bundle person who is a user in another company gets a revoked membership row.
  - The unzip cap is a disk ceiling (4 GB), not a ratio limit.
- **Decided:** Carson, 2026-12-16: approved the T12 exception (Allow loader exception).
- **Open for Carson:**
  - how people map: the exporting Owner becomes the importing person, and everyone else becomes a name-only, revoked member who cannot sign in.
- **Wall clock, provider wait, user wait, cost:** not measured.
