# Brief: A41, Maps (server and data first, then the live page)

Project: Rooftec (porting from Storm Atlas)
Tier guess: L (public data, owner names by role, shared map stores, a migration)
Skill stack (DYT Brain, Skill stacks): Feature build, then Screen build

## Carson's decisions (2026-12-10, word for word)
- 2026-12-10, Carson: "for the mapping I eventually plan on pulling information we have already from storm atlas my local app."
- 2026-12-10, Carson: "its still a work in progress but the property maps section is the most advanced we have got so far. so implement what you want from that into our plan instead of starting from scratch. It can be for mapping and canvassing."

Source of the port: the private repository `carson14dy/storm-atlas`, commit `e969d5e`, a code-only snapshot of Storm Atlas commit `6a338b0`. It is read only: nothing is changed, pushed, branched or opened there. Rooftec has no submodule, dependency or runtime link to it. Each ported piece carries a header naming its source file and "storm-atlas e969d5e / Storm Atlas 6a338b0", and a dated line in the change note.

## Goal
The Maps page runs on the server's own stores through one typed layer seam, so a later Storm Atlas data import plugs in as one more source. A building's drawer answers each role as 1.4i says. Watched past-customer addresses raise a storm-day notice to the Owner and Admins. Then `/maps` goes live in the office layout, and `map.tsx`, `property.tsx` and the old map panels retire.

## Why
Plan A41 (`docs/plan/rooftec-app-plan.md` ~1762), the Maps row of the screen table (~748), W15, W17 and W18, and map-toolbar spec T24 and l.298-304. Carson wants the Storm Atlas property map's work reused rather than redone.

## What Storm Atlas gives A41 (read 2026-12-10; corrected at the plan gate)
Rooftec already has a fuller live map engine (`app/map/`, and the draft's `draft/live-maps.ts`). So the port takes Storm Atlas's shapes, wordings and a few small pure functions, not its page or its data. Where only a shape or a wording is taken, the header says "shape from" or "wording from", not "ported from".

Storm Atlas does not merge storms and permits into one timeline, and it has no roof-age inference. Its drawer keeps them in separate sections.
- **Storm history at an address** (`property_history.py:268-297` `history`; `property-map.js:472-512` the drawer): storm events within a radius of the address, newest first by day, time and id (`property_history.py:248`). It carries a coverage line naming the archive's start and end and the newest preliminary day (`property_history.py:255-257`, `property-map.js:493`). The empty text says "no matching storm observations in the available records", never "no storms".
  - This becomes W15's storm-day count at the building inside a chosen range, read from Rooftec's own storm tables, with the same coverage line ("Storm records from <start> to <end>").
  - Shape from `property_history.py`, and the pure distance helpers (`miles`/`_miles`, `property_history.py:145-148`, `permit_history.py:51-54`) are ported. Rooftec's `app/map/geometry.ts` `distanceM` already exists and is reused, so no code is copied for them.
- **Honest permit wording** (`permit_history.py:67-127`, `property-map.js:495`): an address that cannot be matched is "unverified", which is not the same as "no record".
  - This becomes the drawer's three states: "no City record since 2015" (an address is known, and the store has no matching permit); "City records unverified for this building" (no address, or no single parcel, is known); and the permit list.
  - Wording from `permit_history.py` and `property-map.js`.
- **The layer list with credits** (`data/property-map-sources.txt`, `data/map-credits.txt`): each layer names its source and credit. This becomes the typed layer registry and `docs/reference/map-sources.md`, whose lines are checked against Rooftec's own licences.
- **Named fields only**, as Storm Atlas already does (`permit_history.py:45-46`).
- **Not ported:**
  - Storm Atlas's address key (`street_key`): Rooftec has `addressKey` and `packages/domain/src/permit-match.ts`.
  - Its evidence words (`_evidence`): Rooftec has the six signed permit states.
  - The keyless Google tiles (`data/basemaps.js:9-14`, `data/property_tiles.py:40-41`), which break their terms.
  - Esri imagery, which stays display-only (decision 3).
  - The hail footprint store and every Storm Atlas data file: they wait for the Storm Atlas data import, an open item.
  - The `montana_points.py` addresses.
- **For A42:** the storm-lead score (`storm_leads.py:102-124`), the stage and campaign words (`data/canvass-map.js:6`, `data/map-campaign.js:46`) and the lead-to-canvass conversion (`data/storm-leads.js:188-208`).

## The join rule (plan gate, 2026-12-10)
A building in the index has no address and no owner (`022_building_index.sql`).
- **The parcel.** It is the parcel whose outline covers the building's point (`building_index.location`). It is read through the role's own view, `city_parcel_site`, `city_parcel_owner` or `city_parcel_private` (`051_city_stores.sql:326-395`, `PARCEL_VIEW` in `server/city-routes.ts:184`).
  - No parcel, or more than one distinct `parcel_id`, means owner "unknown" and History "City records unverified for this building". The app never guesses.
  - Crew has no parcel view and gets no parcel section.
- **The address.** It is that parcel's site address, or else the company's own property at the building (`property.building_id`, else the property point inside the footprint, as `server/buildings/routes.ts:121-127` does).
- **The permits.** They are the `city_permit_facts` rows (and `city_permit_private` for the contractor name) whose address matches by `addressMatches` (`packages/domain/src/permit-match.ts:32`), using `storedRows` from `server/permit-lookup.ts:130-147` where it fits.
  - A row whose point lies in a different parcel (`city_same_parcel`, migration 052) is listed with its flag and never dates the roof, as A15d does.
  - Roof age reuses `roofAgeOf` (`server/city-routes.ts:121`).
- **Jobs at the building** go through A15's rules. The drawer lists only the jobs the viewer's scope reads (`jobScopeFor`, `server/job-scope.ts:118-158`), and no amount appears unless `mayReadJobAmounts` allows it.

## Scope, part 1: server and data (`claude/a41-maps-server`; migrations 150 to 159)
- **The layer-source seam** (`server/map/layers.ts`, pure types in `packages/domain/src/map-layers.ts`; the server's `Actor` stays out of `packages/domain`). It is a thin registry over the existing routes; the building, storm and city routes are left as they are in part 1, because `map.tsx` still calls them:
  - `MapLayerSource { id, title, kind: "points" | "outlines" | "storm" | "reference", fields: readonly string[] (named, never "*"), credit: string, roles: (actor) => "full" | "limited" | "none", read(c, actor, query) }`.
  - Registered sources wrap what exists: buildings (`server/buildings/routes.ts`), storm reports and days (`server/storm/routes.ts`), City permits and City parcels (`server/city-routes.ts` with its views), and the company's properties and jobs (`server/properties.ts`).
  - The future `storm-atlas` source is a typed placeholder that is listed as "not imported" and reads nothing.
  - `GET /api/maps/layers` lists the layers this viewer may see, each with its credit line.
- **The building drawer** (`GET /api/maps/buildings/:id/drawer`, `server/map/drawer.ts`):
  - It returns the building, the property and jobs at it, and a History: each City permit at the address with its tag, its description in quotes, "City permit record", "City data as of <date>" and the credit.
  - It carries the roof-age line, always "inferred", with its source: "from a re-shingle permit", "from a reviewed repair permit" or "original roof, built <year>".
  - "Owner on record: <names>" with "Owner occupied" or "Not owner occupied" goes to the Owner, an Admin, the Project manager and Sales. The mailing address and a permit's contractor name go to the Owner and an Admin only. The General contractor and Crew get none of the three.
  - "Change tag" and "Open on the City's site" are offered to the Owner and an Admin.
  - An address with no permit reads "no City record since 2015", never "no work".
  - The storm days at the building inside a chosen range (W15). Unknown sizes stay unknown.
  - It reuses A15c's readers (`permitView`, `roofAgeOf`, `provenance`, the role tiers in `server/city-routes.ts:19-21,183-184`) rather than new SQL where they fit. The database views keep the role rule as the second layer.
- **The watched ring and the storm-day notice** (migration `150_watched_address.sql`; `server/map/watched.ts`):
  - `watched_address` (company, property, created; one row per property) plus `watched_address_event` (started or stopped, who, when, why; append-only), as `change_request` does. A watch is on while its newest event is "started". Both tables have row-level security and the audit trigger, and both join the export and the restore check. A37 (closeout) starts a watch through the same function; until A37, the Owner or an Admin starts one by hand from the drawer.
  - `storm_day_notice_sent` (company, storm day; unique): a company gets one notice per storm day, so importing again sends nothing.
  - `GET /api/maps/watched?day=` returns the watched addresses within the storm-alert distance of a hail report on that day.
  - `POST /api/maps/watched` and `POST /api/maps/watched/:id/stop` are for people with Maps "do".
  - After a storm import day (`importStorms` in `server/app.ts:214`, started by a person through the CLI), one notice per company that has a watched address within the distance goes to the Owner and Admins (a new notice kind in `server/notifications.ts`): "Storm day {day}: {n} watched addresses within {km} km of a hail report", linking to `#storms=<date>`.
    - It is written inside each company's own tenant transaction (`set local role rooftec_app` with `app.company_id`, the `server/db.ts:130-145` pattern), because `notify()` reads `app_company_id()`.
    - Only the daily sources (`spc_daily`, `mesh`) notify. SPC database years are back-fills and never notify, and `--no-notify` turns notices off for a daily range. No timer and no queue schedule starts it.
  - The distance and the smallest hail size are Settings lines (W18). They are new lines in `docs/spec/constants.md`:
    - STM-5, "Storm alert distance for watched addresses": 3 km. Its status is "Provisional: the design's value (map-toolbar spec l.298-304), for Carson to confirm".
    - STM-6, "Storm alert smallest hail size": Unset.
    - `npm run constants` is run, and the lines are registered the way `server/settings.ts` registers a Settings line.
    - While STM-6 is unset, every hail report counts, whatever its size or an unknown size, and the notice names no size.
- **Pin distance (W17):** a property pin's distance to the nearest building outline is in the drawer's answer, or "unknown". There is no warning beyond STM-4.
- **Credits:** `docs/reference/map-sources.md` lists every map and data source with the exact credit line its licence requires, taken from the licence text. `GET /api/maps/credits` serves the same lines for the credits page.
- **Lead from a building:** it goes through `createOrOpenProject` (`server/projects.ts`) as today. Only the Maps "do" right and the re-pointed mx2 tests change.

## Scope, part 2: the live page (`claude/a41-maps-page`; plan written 2026-12-10 after recon)
Recon facts:
- The generated board `app/ui/generated/_pages/Maps.tsx` (774 lines) reads 87 `v.*` keys: about 70 `pg*`, the `sh*` shell keys and the `kit*` keys.
- The draft's live map, `draft/live-maps.ts` (2,830 lines), subclasses the design logic and is draft-only, so production never imports it.
- The engine, `app/map/live-map.ts` `createLiveMap(options)`, is production code. It takes a container, a style (`rooftecStreetStyle` with aerial), the building index, the stored storm area, attribution lines and callbacks (`onTap`, `onPin`, `onReport`, `onFail`).
- Old routes: `/map` and `/properties/:id` live under `_old-screens` in `app/routes.ts:24-33`. Front doors: `_office.tsx:45` and `planned.tsx:20` send Sales to `/map`, and `links.ts:70,73` point Field-Sales and Maps to `/map`.

Part 2 is A41b, the first live slice. What the draft's map does beyond it becomes A41c, a split under the size rule:
- **A41b (this part).** `/maps` in the office layout, drawn by the generated `Maps` board through a pure values builder; the A49 and A25a pattern with `useOffice()`.
  - **The board's data:** the Properties list from `/api/properties`, the Storms tab's days and reports from `/api/storms/*`, the building drawer from `/api/maps/buildings/:id/drawer`, the watched block from `/api/maps/watched`, and the credit lines from `/api/maps/credits`.
  - **The map:** the engine mounted in the board's map area with the production style, the server's building tiles, a tap that opens the drawer, and the credit lines inside the map area. A failure shows the design's "unavailable" state.
  - **Board parts with no server source** (the rail's drawing tools, territories, note pins, the several-day calendar, opportunity leads): a `has*` flag is off, and the part draws nothing or the design's first-use state. No sample rows.
  - **Retire:** nothing in A41b. See the re-scope below.
  - **Links and doors:** see "The door to `/maps`" below. The storm-day notice gets its link `/maps#storms=<day>` back.
  - **A credits page** at `/maps/credits`.
  - **The sample build** stays on the design logic, as A25a did. A parity unit test feeds the values builder the design's values and compares the keys it sets. The Maps pixel cases and the canvas checks are unchanged. Holes are added only if a live string has no other path; if they are, the hole audit applies (`tests/unit/repin-text-nodes.test.ts`, PR 95).
- **A41c (later).** The rail's drawing tools, saved territories and note pins, the several-day storm calendar, opportunity leads, and the Dashboard's leads map card (`app/pages/dashboard/bag.ts:198` `kitMapShow`).

### Part 2 re-scope after recon and the spike (2026-12-10, the lane, under "recommended")
- **Nothing is lost.** `/maps` is added beside the old screens. `/map` stays until A42, because it holds the canvass panels: assign, territories, licences, export and door results. `/properties/:id` stays until its writes (roof history, history sources, structures) have a home in a later task. The front doors, `links.ts` and the old routes do not change in A41b. A41b links the old property page from the drawer where the board offers "Open property".
- **The map host follows the production map, not the draft engine.** `createLiveMap` has no production consumer. Production draws with `app/components/MapView.tsx:139-153`: MapLibre with `withAerial(rooftecStreetStyle())`, the building vector tiles of `app/map/layers.ts:39-53`, and a tap that gives the `building_index` uuid through `nearestFeature`. `MapHost.tsx` does the same in the board's map area and opens the drawer with that uuid. The draft engine stays for A41c.
- **Design text (spike).** The board renders from a hand-written values object, and the build passes.
  - `port-isolation` needs one allowlist entry for the Maps page, as Tools has.
  - `client-bundle` finds the sample job numbers P-1029 and P-1024 only in the frozen `app/styles/pages/Maps.css`, in `data-watch` attribute selectors (l.90, l.93). The values builder never sets `data-watch`, so those selectors cannot match. The sentinel gets one named exemption for those two selectors in that file, with that reason; the A25a precedent is an exemption approved by the coordinator. The lane approves it under "answer your own questions with the recommended option" and records it as a dated line.
  - Holes in `design/canvas/v1/Maps.dc.html`, re-pinned pixel-identical as the Dashboard did: the date line, the two "As of" lines, and any sample date the live page must change. Every hole gets the hole audit (`tests/unit/repin-text-nodes.test.ts`, PR 95).
- **The keys:** see `docs/tasks/A41-maps-keys.md`. After T0's two holes the board reads 89 keys. Two page keys are off, `pgAsOf` and `pgNoCol`; every other page key is live. `pgAsOf` and `pgNoCol` are off. The rail's tools, territories, note pins, the several-day calendar and opportunity leads are A41c.
  - The step and the accountable person on a card have no server source in `/api/properties`. T6 adds them to the client from `/api/pipeline` (A27a) if that route gives them, or else they read "unknown".
  - The permit-tag change has no write route. It stays off in A41b and is offered only to the Owner and Admins when it arrives.

### T0 results (2026-12-10)
- **Holes and re-pin.** The two holes are `pgDateLine` (the date line) and `pgAsOfText` (both "As of" stamps). The pin moves from `07ba49ad…` to `cd95366f…`. The design logic returns the same strings, so the sample renders the same. The "14" nodes are svg attributes and need no holes. The hole audit's Maps entry has no exemptions.
- **`data-watch`.** The board sets `data-watch` from `pgWatchIds`, which holds property ids. The two sample selectors match only the sample's own pins (`.kit-pin[aria-label^="P-1029,"]`), and the production map draws none, so nothing live can match them. A watched address is shown by `MapHost` as a ring layer.
- **The client-bundle exemption.** `client-bundle.test.ts` has no per-file allowlist. T8 adds a narrow map of `file -> sentinels` for `Maps-*.css` with the two ids and the reason above, and a test that the live page never draws a `.kit-pin` with those labels.
- **The mount.** `MapHost` is portalled into `#kit-map`, opaque and covering the design's sample svg. When it fails, `kitMapShow` is false and the board shows `pgMapDown`. The spec is in `types.ts`.
- **The step on a card** comes from `/api/pipeline`, matched by address when the property has exactly one open job. The accountable person reads "unknown", because no route gives member names to the page.
- **A tap on a building** with a company property shows that property's card and the building sections. A building with no company property shows the building sections only, with "New lead here" offered through `lead.create`.
- **The radar grid** is live, through `MapView` (see the plan gate below).

### Plan gate, part 2 (2026-12-10): the conditions settled
- **"about 2 ft per pixel"** (Maps.tsx:379) stays a literal. NAIP is 0.6 m per pixel (`app/map/aerial.ts:10`), about 1.97 ft.
- **`MapHost` wraps `MapView`** (`app/components/MapView.tsx`) and does not copy it. `MapView` already takes `buildings.onSelect` (the building uuid) and `storms: { reports, radar }`, so the radar grid comes along and the Storms link may move. `MapView.tsx` is kept and edited by no ticket. The radar grid is live in A41b, so the earlier "radar off" reading is withdrawn.
- **Under the cover.** `KitMap` (`app/ui/generated/_shell/KitMap.tsx`) draws only the design's road paths, plus pins and labels from `v.kitMap`. The values builder sets `kitMapShow` true and a minimal `kitMap` object: no pins, an `aria` label "Map", the road, street, band, hail, wind and aerial style keys set to `display:none`, and no pointer or key handlers. So no sample pin, label or path shows or is focusable under `MapHost`. T5 owns those keys, and a unit test checks them.
- **The client-bundle exemption is the first loosening of that guard.** A25a left `client-bundle.test.ts` unchanged, and A49 said not to loosen it. T8 exempts exactly the two selectors in `Maps-*.css`, with their occurrence count, so a new sample id in that file still fails. The lane approves it and names it in its report to the coordinator.
- **The step on a card:** `/api/pipeline` is joined by job id wherever the page has one, from the drawer's jobs. Otherwise it is joined by address only when the match is one-to-one on both sides; anything else reads "unknown".
- **The pixel cases for the re-pin**, run locally in the pinned browser image on T0's head (2026-12-10): 16 of 16 Maps pixel cases at 0 different pixels. The Maps canvas checks: 8 passed, and the 2 design-detector checks skipped because `CANVAS_DETECTOR` was not set.
- **T8 also owns** the end-to-end specs that click the nav's Maps or storms link: `tests/e2e/design-cream-shell.spec.ts:304` and `tests/e2e/a4-office-links*.spec.ts`.

### The door to `/maps` (2026-12-10, the lane, under "recommended")
- The nav's Maps link and its storms link (`app/shell/links.ts:73,195`) move to `/maps`, because `/maps` is the designed Maps page.
- Canvass stays on `/map?tab=canvass` until A42.
- Sales' front door (`_office.tsx:45`, `planned.tsx:20`) stays on `/map` until A42, because Sales canvass there.
- A41's "done when" line (retire `map.tsx` and `property.tsx`) is not met in A41b. That is reported to the coordinator.

### Acceptance checks (part 2)
- [ ] **The drawer on the screen** (end-to-end, invented data), for each role.
  - The Owner and an Admin see owner, mailing address and contractor name, plus "Change tag" or "Open on the City's site".
  - The Project manager and Sales see the owner line only.
  - The General contractor sees none of the three and gets no write control on the page: no New lead, no watch, no pin.
  - Crew cannot open `/maps`.
- [ ] **Credit lines,** word for word: inside the map area and on `/maps/credits`, as `/api/maps/credits` gives them.
  - The word list still fails on a third-party name anywhere else.
  - The allowed-differences list gets a dated line for those two places only.
  - The D6/D7 credit-line conflict (map-toolbar spec) is settled by the line as built in `app/map/credits.ts`, with a dated line.
- [ ] **No call or text:** the page has no call, text or mail action (`tel:`, `sms:` or `mailto:` in the rendered page fails the test).
- [ ] **Unit:** `maps-values` covers every key with no sample rows when a `has*` flag is off; "unknown" shows as unknown; no import from `app/ui/legacy`, `fixtures/canvas` or `draft/`.
- [ ] **Guards:** `port-isolation`, `client-bundle` (with its one exemption), `design-leftovers` and `repin-text-nodes` pass. `npm run sample:build` passes.
- [ ] **One head:** the pixel gate, the canvas checks and integration are all green on the same head. A third pixel-gate failure means stop and report.
- [ ] **New lead** from the board (2026-12-10): shown for `lead.create` roles only (Owner/Admin, Project manager, Sales; never the General contractor or Crew); it hands off to the old `/map` page, or to `/map?building=<id>` when a building's drawer is open, where the old panel's "New lead at this building" files it through the existing `POST /api/projects`, until the A29 New lead sheet lands. No pin is placed on `/maps`.
- [ ] **The storm-day notice** links `/maps#storms=<day>` again, and the page opens that day.

### Part 2 tickets (worktree `/home/user/a41-page`; the contract is `app/pages/maps/types.ts` and the key table)
- **T5, the values builder.**
  - Owns `app/pages/maps/values.ts` and `tests/unit/maps-values.test.ts`.
  - Check: the unit file.
- **T6, the client.**
  - Owns `app/pages/maps/client.ts` and `tests/unit/maps-client.test.ts`.
  - Check: the unit file.
- **T7, the map host.**
  - Owns `app/pages/maps/MapHost.tsx` and its unit test.
  - It wraps `MapView`, portalled into `#kit-map`, and does not edit `MapView.tsx`.
  - Check: the unit file and `tests/unit/map-layers.test.ts`.
- **T8, the page, route, guards and holes.**
  - Owns `app/pages/maps/MapsPage.tsx`, `app/routes/maps.tsx`, `app/routes/maps-credits.tsx`, the `app/routes.ts` entries, the two link lines in `app/shell/links.ts`, the port-isolation allowlist line, the client-bundle exemption, the holes and re-pin in `design/canvas/v1/Maps.dc.html` with its `SHA256SUMS`, the `server/notifications.ts` href with its test line, the words files, and `tests/e2e/a41-maps.spec.ts`.
  - Check: `npm run typecheck`, `npm test`, `npm run words:check`, `npm run sample:build`, and the end-to-end spec.
  - Depends on: T5 to T7.
- **T5, T6 and T7 run in parallel.** Their files are disjoint.

## Seam scope, corrected at the done gate (2026-12-10)
- Part 1 builds the seam's descriptor half: a typed list of sources with named fields, a credit line, a read right and a status (`GET /api/maps/layers`, `GET /api/maps/credits`). It has no `read` function yet, so nothing plugs in through it today.
- The read half (each source's `read(c, actor, query)`) moves to part 2, where the live page first needs it. A Storm Atlas import then plugs in through that half.

## Out
- The Storm Atlas data import (hail footprints, Montana stores, Storm Atlas permit archives): an open item.
- Any call or text to an owner, any mail, and any list built from owner names.
- Timers. A person starts every refresh and every import.
- A37's closeout screen.

## Constraints
- PUBLIC DATA rules of `CLAUDE.md`, hard: named fields only; no phone or email from a public source; owner names only to the Owner, an Admin, the Project manager and Sales; the mailing address and a permit's contractor name only to the Owner and an Admin; the General contractor and Crew see none; nothing real in git or fixtures (invented layers and names only).
- Unknown is not zero. Roof age is always "inferred".
- No new dependencies. Migrations 150 to 159 only.
- Words in English and Español (`words:check`).

## Acceptance checks (part 1)
- [ ] `tests/integration/a41-drawer.test.ts`, `a41-watched.test.ts` and `a41-layers.test.ts` (one file per ticket):
  - the drawer answer for each of the six roles (Owner, Admin, Project manager, Sales, General contractor, Crew), cell by cell against 1.4i, in the route and on the database views;
  - the credit line, word for word;
  - no roof age without "inferred";
  - "no City record since 2015";
  - no drawer action calls or texts;
  - another company's watched addresses and properties never show;
  - the watched ring counts only reports within the distance; unset size counts every hail report, unknown sizes included;
  - the notice goes to the Owner and Admins only, once per company per day; running the import twice sends no second notice;
  - no schedule or timer starts it (the job queue's registered schedules);
  - stop-watching keeps history;
  - export and restore count `watched_address` and `watched_address_event`;
  - the General contractor is refused on every Maps write (watch, stop, lead from a building), and Crew on every Maps read but what its rights give;
  - the drawer lists only jobs the viewer's A15 scope reads, with amounts only where `mayReadJobAmounts` allows;
  - zero or several parcels under a building give owner "unknown", never a guess;
  - the new `/api/maps/*` routes join `tests/integration/a15-sweeps.test.ts` (auto-discovered; seeds for path parameters, and the CITY_OWNER_TEXT leak check) and the tenancy sweep.
- [ ] `tests/unit/map-layers.test.ts`: every registered source lists named fields (none is `*`) and a credit line, and the Storm Atlas placeholder reads nothing.
- [ ] The re-pointed `tests/integration/mx2-lead-from-building.test.ts` passes.
- [ ] `npm run typecheck`, `npm test`, `npm run test:integration`, `npm run words:check`, `npm run secrets:check`, `npm run licenses:check` and `npm run constants:check` exit 0.

## Tickets (part 1)
Every builder uses its own test database on the one local PostGIS server (`rooftec_a41_t1`, `_t2`, `_t3`), so runs do not interfere. The coordinator first writes stub files: `server/map/routes.ts` (`registerMapRoutes`, calling `registerLayerRoutes`, `registerDrawerRoutes` and `registerWatchedRoutes`), their three empty files, and the single line in `server/api.ts`. Each builder then fills only its own files.
- **T1, the seam and the credits.**
  - Owns `packages/domain/src/map-layers.ts`, `server/map/layers.ts`, `docs/reference/map-sources.md`, `tests/unit/map-layers.test.ts` and `tests/integration/a41-layers.test.ts`.
  - Check: `npx vitest run tests/unit/map-layers.test.ts`, and the integration file.
  - Depends on: the stubs.
- **T2, watched and the notice.**
  - Owns `db/migrations/150_watched_address.sql`, `server/map/watched.ts`, `server/notifications.ts` (the new kind), `server/app.ts` (the importStorms hook and the CLI flag in `server/cli.js`), `docs/spec/constants.md` (STM-5, STM-6) with its generated files, the Settings registration, `server/export.ts` with the restore check, the words files, and `tests/integration/a41-watched.test.ts`.
  - Check: the integration file, `npm run constants:check`, `npm run words:check`, and the t9 export and restore tests.
  - Depends on: the stubs.
- **T3, the drawer.**
  - Owns `server/map/drawer.ts`, `packages/domain/src/map-drawer.ts` (pure: the storm days in a range with the coverage line, the three History states, the owner line by tier), `tests/unit/map-drawer.test.ts` and `tests/integration/a41-drawer.test.ts`.
  - It reads T2's `watched_address` only through a function T2 exports (the drawer's "Watched since…" line), added after T2.
  - Check: both test files, and `tests/integration/a15-sweeps.test.ts`.
  - Depends on: the stubs.
- **T4, wiring.**
  - Owns the a15 sweep seeds, the re-pointed `tests/integration/mx2-lead-from-building.test.ts`, the change note, the record and CURRENT_STATE.
  - Check: the full `npm run test:integration`, `npm test` and `npm run typecheck`.
  - Depends on: T1 to T3.

## Open questions (answered by the recommended option, dated in the change note)
- The watched-address table is made here, not in A37: A41 needs it first, and A37 reuses it.
- While the smallest hail size is unset, every hail report counts (W18 leaves it unset; counting nothing would hide alerts).
- The storm-alert distance is 3 km, from the design, as a Settings line Carson can change.
