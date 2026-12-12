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
- No entry point: no board links to the phone (no design file links Canvass-Phone; its PAGE has `nav: null`; `app/shell/links.ts` REPLACED does not hold Canvass-Phone, whose old address is `/map?tab=canvass`). A canvasser opens `/canvass/phone` by its address or a home-screen bookmark. Recommended: a link on the Canvass board in a later re-pin.

### Checks (local, Postgres 16 + PostGIS, 2026-12-12)
- `npx playwright test tests/e2e/a42c-canvass-phone.spec.ts tests/e2e/a42-canvass.spec.ts tests/e2e/t8-photos.spec.ts --trace off`: 19 passed, 1 skipped (the disk store's S3 case, skipped by its own rule).
- `npm run typecheck`: clean. `npm test`: 272 files passed, 1 skipped; 5125 tests passed, 5 skipped, 1 todo. `npm run secrets:check`: 2362 files, no credentials found.
- The pixel gate and the canvas checks run in CI.

### Fix round (2026-12-12)
- 2026-12-12. **Review round 1 (reviewer): two SHOULD-FIX, fixed in `dd59357`.**
  - Sync identity read a render-time ref, so A's queue could be sent under B's session and stranded after a sign-out and sign-in. Sync now uses the member the latest server answer named.
  - `sendEvent` had no timeout. It now has a 30 s `withTimeout`, and the flight is released in `finally`.
  - Three e2e tests were added; they fail without the fix. Re-review: pass.
- 2026-12-12. **The signal coming back (`online`) forces a send past any backoff** (coordinator, commit before `dd59357`).
- 2026-12-12. **CI on `2e08bf8` failed twice.**
  - Integration 1 of 3, `tests/integration/a15-sweeps.test.ts` "the Sales sweep": `GET /canvass/phone` `.total` matched the money-key rule. The answer's door count is renamed `assigned` (`7e15c04`).
  - Checks (Node 26) `draft:check:prod`: the bare board's `href="SignIn.dc.html"` reached the production bundle. `tools/port/port.mjs` now passes the link option for bare boards, so design links go through `hr(v, file)` (`7d3107e`). Canvass-Phone, Field-Sales and Survey2-Crew are regenerated. The sample's `$link` (`app/ui/dc.ts` `designHref`) gives the same text, so pixels and DOM are unchanged (pixel gate and canvas checks green).
  - **For other lanes: the next bare board to go live must give its bag `$link` (`app/shell/links.ts` `shellHref`).**
- 2026-12-12. **Tests edited outside their tickets:** `tests/unit/port-isolation.test.ts` (allow-list entry for the generated board) and `tests/unit/client-bundle.test.ts` (the phone layout now holds one route, canvass-phone, plus a check that it loads no office layout, shell or Motion).
- 2026-12-12. **Builder choices accepted by the lane:**
  - A knock result with no licence on file is still queued (the server re-checks on arrival); the licence line and help row say so.
  - On a cold start with no signal the Interested and Inspection booked counts read "unknown" (no status time is stored).
  - The page reads English offline for someone who never opened /crew (language comes from `readWho()`).
  - The page keeps its own small popup state to keep Motion off the phone.
  - Spanish rows are machine-drafted.
- 2026-12-12. **Follow-up (reviewer NIT, not fixed):** with `netFail` true and an empty queue, a result saved later waits for Try again, a refocus or an `online` event (`CanvassPhonePage.tsx` `syncNow` early return arms no read-retry timer). The old code did the same.
- 2026-12-12. **One assertion added** to the offline reload case: with no signal after the reload, the Do-not-knock age line reads "Do-not-knock list last updated <time>." from the stored `asOf`, not "unknown".

### Checks (final, on `7d3107e`)
- CI green: Node 26, Integration 3 shards and summary, End-to-end, sample build smoke, Pixel gate 2 shards, Canvas checks 4 shards.
- Local: typecheck clean; `npm test` 5128 passed; phone and sweep database tests 36 passed; canvass and maps database files 73 passed; e2e phone spec 10 passed (plus a42-canvass and t8-photos 19 passed, 1 skipped by its own rule); `draft:check:prod` passed; `port:check` and `port:verify-canvas` passed; secrets, licences, constants and words passed.

### Exit lines
- Offline matrix row "Record a door result or a Do not knock on the canvass phone" (`photo-contract.md:79`): passed (unit, database and e2e).
- FX12 and A10 on the real pilot phones: not run (needs the pilot phones).
