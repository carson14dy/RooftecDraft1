# Owner 7: the installed app opens straight to the new Dashboard, with no cream screen

- **Task and approval:** started by the coordinator for Carson on 2026-12-15, from his iPhone recording ("The cream still shows up right away. I don't want that."). Standing approval of 2026-11-06; "just do recommended" for open choices.
- **Tier:** M. A server redirect, a cookie, two colours and tests; no schema, money or permission change.
- **Mission loop:** brief, recon done inline, one builder, checker, reviewer, advisor at the start and at the end.
- **Goal:** the Owner's launch draws the new office Dashboard (or the job's Production tab) as the first page after the splash, with no Cream page.
- **Files:**
  - `server/app.ts`, `app/lib/launch.ts`, `app/routes/crew.tsx`, `app/routes/_office.tsx`;
  - `public/manifest.webmanifest`, `app/root.tsx`;
  - `tests/unit/pwa-launch.test.ts`, `tests/e2e/pwa-launch.spec.ts`;
  - the brief, this record, the [change note](../changes/2026-12-15-owner7-launch-no-cream.md) and CURRENT_STATE.md.
- **Effort:** not measured.
- **Exit lines:** none touched.
- **Wall clock:** not measured.
- **Provider wait and user wait:** not measured; no user wait.
- **Cost:** $0 (no paid service).

## Checks
- Local, 2026-12-15:
  - `npm run typecheck`: exit 0.
  - `npx vitest run tests/unit/pwa-launch.test.ts`: 17 passed.
  - `npm test`: 328 files passed, 1 skipped; 6148 tests passed.
- The end-to-end tests need PostgreSQL with PostGIS: they run in CI only (see the pull request).

## Open items
See the change note (a) to (d). The main one: Carson deletes and re-adds the home-screen icon once after the deploy.
