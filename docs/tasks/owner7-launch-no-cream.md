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
- Local, checker pass on the first build: `npm run secrets:check`, `npm run licenses:check` and `npm run constants:check` all clean.
- The end-to-end tests need PostgreSQL with PostGIS, so they run in CI only (pull request 262):
  - **First CI run, `1f97cda`:** every new `pwa-launch` test passed. `t8-photos.spec.ts:431` failed in both the disk and the S3 store. Kept photos were not recovered when the Owner signed in on the phone with cookies cleared: the new redirect sent the Owner off `/crew`. This was a real defect of this change.
  - **Fix, `c72f3ca`:** the redirect leaves a return cookie, and the office layout goes back to `/crew` when photos wait.
  - **Merge with main, `0563c29`:** every job green (Checks, End-to-end, sample build smoke, Integration 1 to 3, Pixel gate 1 and 2, Canvas checks 1 to 4); the pull request merges cleanly.
- **Reviewer, pass 1:** one SHOULD-FIX. The photos-waiting e2e case raced the office layout's cookie sync; fixed by moving the session to a context with no page. No product bug found.
- **Reviewer, pass 2 (the return cookie):** pass. No loop, no open redirect, encoding round-trips.

## Process notes
- The lane rules forbid `send_later`, but the lane called it once to schedule a CI check-in. The check-in was disabled at once (`update_trigger`, enabled false) and never fired.
- Mission step 10: no scribe note was filed to the brain, and no `graphify update` was run (there is no `graphify-out/` in this clone).

## Open items
See the change note, items (a) to (e). The main one: Carson deletes and re-adds the home-screen icon once after the deploy.
