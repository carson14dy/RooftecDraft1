# Brief: A42c, the canvass phone live

Project: Rooftec
Tier guess: L (roles, public data on a phone, an offline store, a possible migration)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
A canvasser with a peddler licence on file opens `/canvass/phone`, walks today's doors one by one (previous and next door, door result, Do not knock with its reason, a note), and keeps working with no signal: door results and Do not knock are saved on the phone and sent when the signal returns. A result the server refuses is held, shown with its reason and not counted. The phone shows how old its Do-not-knock list is.

## Why
The plan's A42 row and the offline matrix row (Carson, 2026-11-17, `docs/spec/photo-contract.md:79`; `docs/spec/permissions.md:45,62`). Canvassing happens on foot, where the signal drops; a lost door result is lost work, and a knock on a Do-not-knock door is the one mistake that hurts the company.

## Scope
- In:
  - **Server (T1).** `GET /api/canvass/phone` (`canvass.record`): the viewer's doors for today (buildings whose latest assignment is the viewer, residential, not gone), each with id, point, primary use, latest status, status time and the City site address only where the building drawer already shows it to that role; the company's Do-not-knock building ids and points inside the doors' box plus a margin; `asOf` (server time); the viewer's licence (`onFile`, `expiresOn`). No owner name, mailing address, contractor, phone or email, for any role. The General contractor and Crew get 403.
  - **Phone time of a result (T1, recommended, migration 154).** `canvass_event.observed_at` (nullable): the phone's own time for a queued result, kept only between 7 days ago and now plus 5 minutes; outside that the event is still accepted and `observed_at` is stored null (one wrong phone clock must not hold every result); the server's `at` stays the arrival time and the order of record. History shows "recorded on the phone at …" when it differs. The licence is checked at arrival (the matrix row), not at `observed_at`.
  - **Offline store and sync (T2).** `app/lib/canvass-store.ts`: its own IndexedDB database (`rooftec-canvass`, so the crew's `rooftec` database keeps its version), behind a small store interface with an in-memory version for unit tests (the real IndexedDB one is exercised by Playwright, as `photo-store.ts` is), stores `doors` (the last `/api/canvass/phone` answer), `outbox` (each queued door result or Do not knock with its `idempotencyKey`, building, body and phone time) and `held` (refused, with the server's error code and words). `sync()` sends the outbox in order and stops at the first kept item, so the order per building holds: 201 or 200 `replayed` removes the item; 409 `peddler_licence_required`, `do_not_knock_permanent`, `dnk_reason_required`, `key_reused`, 400 and 404 move it to `held`; 403 moves it to `held` and clears the doors cache (access ended); 401 keeps it and asks the person to sign in; 429, 5xx and a network error keep it and back off (the uploader's rule, `app/lib/uploader.ts`). Each item is sent byte-for-byte as it was stored, `observed_at` included, so its own retry is a replay and never `key_reused` (a test). **Bound to one member:** every outbox item, held item and the doors cache carry the membership id they were made under; `sync()` sends only the items of the member signed in now, and never under another one. Sign-out clears the doors cache; queued items of another member stay on the phone, unsent, and the page says so ("Results saved by another person on this phone wait for them to sign in"). Pure decision code (what to do with each answer) in a testable module. Notes are not queued: "Saving a note needs a connection. Your note stays here." (the board's own words). A queued Do not knock hides the door from the walk at once.
  - **The page (T3).** `/canvass/phone` under the A8b phone layout (`app/routes.ts:26`, `routes/_phone.tsx`), live on the generated `Canvass-Phone` board (`app/ui/generated/Canvass-Phone.tsx`), the A42b pattern (`app/pages/canvass/`): `app/pages/canvass/phone/*`. Offline pill and banner, Do-not-knock list age (`pgDnkAge`), licence line, door rows, door result, Do not knock sheet with its reason, note, directions, "Start a lead for this door" (online only; it hands off to `/map?building=<id>` as A42b does), help and profile. The service worker caches the page for a cold start with no signal (`app/lib/offline.ts`, the crew's way), in its own cache name; the crew's cache and its offline tests stay untouched and are in the checks. The General contractor and Crew are not offered the page (the nav and the route).
  - **Tests and words (T4).** Unit tests for the sync decisions and the store (one test per offline matrix row); database tests for `GET /api/canvass/phone` by role, its owner-free payload and `observed_at`; an end-to-end test for queue, offline, back online, held; Spanish rows; `tests/unit/phone-layout.test.ts` and `tests/unit/words-screens.test.ts` updated.
- Out: the Storm Atlas data import; the storm walk list on the phone (Owner/Admin only, `canvass.manage`); retiring `/map`'s Canvass tab (A42b's decision register); W10 (a lead from a door keeping the storm day).

## Context pointers
- Rules: `docs/spec/photo-contract.md:65-81`, `docs/spec/permissions.md:45,62`, `docs/briefs/a42-canvass.md` (A42c line 62, roles 55-57).
- Server: `server/canvass/routes.ts` (event POST and `priorEvent` replay; `current(hideDnk)`; `seesDnk`), `packages/domain/src/canvass.ts:84` (`checkStatusChange`).
- Offline: `app/lib/photo-store.ts`, `app/lib/uploader.ts`, `app/lib/offline.ts`, `public/sw.js`, `app/routes/crew.tsx:313-319`.
- Pattern: `app/pages/canvass/CanvassPage.tsx`, `types.ts`, `values.ts`, `client.ts`; drawer role rule `app/pages/shared/building-drawer.ts`.
- Pixel gate: `tests/e2e/canvas-gate/pages.ts:33` (`/canvass/phone`, depth "top"). PR 95's re-pin rules apply to any hole.

## Constraints
- Nothing stored on the phone holds an owner name, mailing address, contractor name, phone or email (`CLAUDE.md` public data).
- Append-only: the phone never edits or deletes a sent event.
- No new runtime dependency unless permissive and listed (`npm run licenses`); a test-only IndexedDB shim is acceptable if permissive.
- Migration number 154 only (block 150-159; 152 and 153 are used; 154 checked free on main 2026-12-12).
- Real records stay out of git; fixtures are invented.

## Acceptance checks
- [ ] `npm run typecheck`, `npm test`, `npm run secrets:check`, `npm run licenses:check`, `npm run constants:check` exit 0.
- [ ] `npx vitest run --config vitest.integration.config.ts tests/integration/a42c-canvass-phone.test.ts tests/integration/a42-canvass.test.ts` pass: the General contractor and Crew get 403; the payload holds no owner field for any role; Do-not-knock ids come with `asOf`; `observed_at` out of range is refused.
- [ ] Unit: each sync answer goes to the right store; a refused licence is held with its words and not counted; a replay is removed; a network error is kept.
- [ ] End-to-end: record a door result offline, reload with no signal, it is still queued; back online it is sent once; a result refused for the licence shows held with its reason.
- [ ] The pixel gate and canvas checks stay green (no re-pin, or a re-pin under PR 95's rules).

## Open questions (answered by the lane with the recommended option, dated lines in the change note)
- Today's doors = the buildings whose latest assignment is the viewer (no date on an assignment yet). Recommended.
- `observed_at` (migration 154) rather than arrival time only. Recommended.
- Do-not-knock list box = the doors' box plus 500 m. Recommended.
- **Arrival order (open for Carson):** the server's latest status is the latest to arrive, so a stale offline result can replace a newer one recorded online by someone else. `observed_at` keeps it reversible; the history shows both times. Recommended: keep arrival order now.
- The Project manager has `canvass.record` today; the phone follows the server's rights (Carson's open item on the PM's canvass rights stays open).
