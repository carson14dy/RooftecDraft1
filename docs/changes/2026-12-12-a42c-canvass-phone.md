## 2026-12-12: A42c, the canvass phone live at /canvass/phone

Brief: [docs/briefs/a42c-canvass-phone.md](../briefs/a42c-canvass-phone.md) (its two "Plan gate" rounds override the earlier text). Key table: [docs/tasks/A42c-phone-keys.md](../tasks/A42c-phone-keys.md). Record: [docs/tasks/A42.md](../tasks/A42.md), "A42c". Branch `claude/a42c-canvass-phone`.

### What changed
- **T0, the re-pin (merged in pull request 160).** Four fixed texts of the Canvass-Phone board became holes, pixel-identical. [Note](2026-12-12-a42c-phone-repin.md).
- **T1, server and migration 154.** `GET /api/canvass/phone` (`canvass.record`): the viewer's doors, the Do-not-knock ids and points, `asOf`, the viewer's licence; no owner field for any role; the General contractor and Crew get 403. `canvass_event.observed_at` (nullable) keeps the phone's own time of a queued result when it is between 7 days ago and 5 minutes ahead, else null. The data model has the dated line.
- **T2, store and sync.** `app/lib/canvass-store.ts` (its own IndexedDB `rooftec-canvass`: `doors`, `outbox`, `held`; an in-memory version for unit tests) and `app/lib/canvass-sync.ts`. Items are sent byte for byte, in order, per member; 201 or a replay removes an item, a refusal moves it to held with the server's words, a network error or 5xx keeps it and backs off.
- **T3, the page.** `/canvass/phone` under the phone layout, on the generated Canvass-Phone board (`app/pages/canvass/phone/*`). The service worker keeps the page in its own cache (`canvass-phone-shell-v1`) for a start with no signal; the crew's cache is untouched.
- **T4, tests and docs.** `tests/e2e/a42c-canvass-phone.spec.ts` (7 cases, phone size, invented data): Sales walk in street order and Next door skips a struck door; a result recorded offline shows "On this phone", survives a reload with no signal and is sent once (one `canvass_event` row for its idempotency key, the outbox empties); a member with no licence has the result held with its reason and not counted; a queued Do not knock strikes the door at once and the door takes no second result; sign out empties the stored doors; the General contractor and Crew are not offered the page and store nothing. The stored doors' keys equal the allow-list and hold no owner field. The crew offline spec (`t8-photos`) and `a42-canvass` pass beside it. No page or store bug was found by the end-to-end run.

### Decisions (2026-12-12, the lane, under "recommended")
- Today's doors are the buildings whose latest assignment is the viewer (an assignment has no date yet).
- `observed_at` is stored (migration 154); the licence is checked at arrival, not at `observed_at`.
- The Do-not-knock list covers the doors' box plus 500 m.
- The site address of a door is the City parcel address, read the way the drawer reads it (`city.read`, one parcel only); otherwise "Address unknown".
- Door order: street name, then house number, then doors with no address by latitude and longitude. At most 500 doors.
- A Do-not-knock door stays in the walk, struck, and Next door skips it.
- A note draft stays in the page only; saving a note needs a connection.
- What the phone stores is the allow-list only (door id, point, latest status, Do-not-knock flag, site address, `asOf`, licence dates, the viewer's membership id, name, role and time zone, and the company's time zone), plus the outbox and held items. No door history, Do-not-knock reason or member name.
- The phone refuses a second result on a door with a Do not knock queued on it.

### Open items for Carson
- The walk-list weights CNV-1 to CNV-10 stay Provisional.
- The Project manager's canvass rights: the phone follows the server (the Project manager has `canvass.record` today).
- The 3 km storm alert and the smallest hail that counts: still open.
- The building drawer has no slot for a mailing address.
- The General contractor can infer a Do-not-knock building from the selection.
- Arrival order: the server's latest status is the latest to arrive, so a late offline result can replace a newer one recorded online by someone else. `observed_at` keeps it reversible. Recommended: keep arrival order now.
- The site address is stored on the phone, because the walk cannot work without it. These roles already see it in the drawer.
- Held results have no dismiss yet: a held result stays on the phone.
- The Spanish rows for the phone's new sentences are machine-drafted and need a review.

### Checks (local, Postgres 16 + PostGIS, 2026-12-12)
- `npx playwright test tests/e2e/a42c-canvass-phone.spec.ts tests/e2e/a42-canvass.spec.ts tests/e2e/t8-photos.spec.ts --trace off`: 19 passed, 1 skipped (the disk store's S3 case, skipped by its own rule).
- `npm run typecheck`: clean. `npm test`: 272 files passed, 1 skipped; 5125 tests passed, 5 skipped, 1 todo. `npm run secrets:check`: 2362 files, no credentials found.
- The pixel gate and the canvas checks run in CI.
