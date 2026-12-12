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

## Plan gate round 1 findings, settled (2026-12-12, the lane, under "recommended")
Key table: [docs/tasks/A42c-phone-keys.md](../tasks/A42c-phone-keys.md) (38 keys: 33 sourced, 5 not drawn, no key hole).
- 2026-12-12. **The address of a door** is `city_parcel.address`, read through the viewer's parcel view the way the drawer does (`server/map/drawer.ts:197-202`), only when `can(a, "city.read")` and the building's point falls in exactly one parcel (`city_parcel_at`). Otherwise the door reads "Address unknown". `building_index` has no address column (`022_building_index.sql`).
- 2026-12-12. **Door order:** the parsed street name, then the house number (even and odd as they come), then the doors with no address last, by latitude then longitude. The doors answer is capped at 500 (the assignment cap), with the total.
- 2026-12-12. **T0, a page-only re-pin first, in its own pull request** (PR 95's rules: pixel-identical, proven by the full pixel gate and canvas checks in CI). Four fixed texts in `design/canvas/v1/Canvass-Phone.dc.html` become holes, the design logic returning the old strings: the heading "East side" (live: the territory's name when every door is in one territory, else "Today's doors"), the street "S Sycamore Ave" (live: the current door's street, or "Address unknown"), "12 doors in street order…" (live: the count and order words), and "Times are Central." (live: the company's time zone words). Only this design file, its pin and the goldens manifest move; the shared KIT blocks are not touched. The hole audit (`tests/unit/repin-text-nodes.test.ts`) gains a Canvass-Phone entry.
- 2026-12-12. **Do not knock on the phone follows the board:** the door stays in the walk, crossed out, and is skipped by Next door. (Replaces "hides the door" above.)
- 2026-12-12. **A note draft is kept in the page only, never stored on the phone** (a free-text note could hold a name). The help row says so: the note waits on the screen until there is a signal and is lost if the page is closed.
- 2026-12-12. **Come back date** (`pgBackIn`, `pgBackSave`, "Save the date"): not drawn. The server has no come-back date; the "Come back" result is recorded without one.
- 2026-12-12. **The map** (`pgMapSt`, `pgMapAv`, `pgMapStL`) is not drawn; the caption and the door dots draw from the cached doors with no tiles when there is no signal.
- 2026-12-12. **Sign out** is caught the way `app/shell/signout.ts` does (the board's link points at a design file).
- 2026-12-12. **"No names, phones or emails here."** stays as the note box's instruction, as A42b left the same sentence in P-101.
- 2026-12-12. **The phone answer also carries,** per door, its last five events (result words, Do-not-knock reason, the member's name, time) and the Do-not-knock reason; and the viewer's name, role and the company's time zone, so a start with no signal draws the page. Member names are not owner names; no owner field is ever in it.
- 2026-12-12. **Tickets:** T0 (re-pin, own pull request), T1 (server and migration 154), T2 (store and sync), T3 (page), T4 (tests and words). The A42c pull request waits for T0 and A42b to merge.

## Plan gate round 2 (passed on conditions, 2026-12-12), settled
- 2026-12-12. **What the phone stores is narrowed to the rule** ("Nothing else is read or written offline", `docs/spec/permissions.md:62`). The store holds only: door id, point, latest status, a Do-not-knock flag, the door's site address (below), `asOf`, the licence dates, and the viewer's membership id, name, role and the company's time zone; plus the outbox and held items. Door history, Do-not-knock reasons and member names are read online only and never written to the store. A test asserts an allow-list of stored keys. (Replaces "per door, its last five events … and the Do-not-knock reason" above, for the store; the online answer may carry them.)
- 2026-12-12. **Open for Carson: the site address on the phone.** It is stored because the walk cannot work without it, and these roles already see it in the drawer (`city.read`). The drawer's rule is used, not the walk list's Owner/Admin-only rule (`walk-list.ts:312`).
- 2026-12-12. **"Your doors"** is the heading's live value (no door-to-territory read exists); the territory name is not used.
- 2026-12-12. **T0's four texts are page-owned:** `Canvass-Phone.dc.html` lines 1001, 1013, 1023 and 1056 are inside `PAGE:CONTENT`; their other copies in the 29 files are design data, not markup. T0 is cut from `origin/main`. Its rules are A25a's (`docs/changes/2026-12-09-a25a-dashboard.md`, PR 95): each hole replaces a whole text node; the design logic returns the old string; no page, kit or shell rule styles the hole's `span.sc-interp` wrapper (audit `.pg-tt`, `.pg-h1`, `.pg-ml`, `.pg-hint`); the pin moves in `SHA256SUMS` and the manifest's `design` field; `port:check`, `port:verify-canvas`, `repin-text-nodes` pass; the pixel gate and canvas checks run in CI.
- 2026-12-12. **T1:** the address lookup is one set-based query for up to 500 doors; `docs/spec/data-model.md` gets `observed_at` with a dated line; one test per offline matrix row (`photo-contract.md:79`).
- 2026-12-12. **T2:** the phone refuses a second result on a door with a queued Do not knock (the server would only hold it).

## Settled after build
- 2026-12-12. The answer's door count is `assigned`, not `total` (the money-key rule matched `total`). An out-of-range `observed_at` is stored null and the event is accepted; the acceptance line's "refused" is superseded.
