# Brief: The app reads the area (A60b)

Project: Rooftec
Tier guess: L overall. Part 1 (map, address search, lead sheet) is M. Part 2 (storm box, storm readers, migration 200) is L because it changes schema.
Skill stack: Feature build

## Goal
The Owner opens the map in Missoula, MT, searches addresses in the Missoula area, and starts a lead there that is tagged Missoula. Storm data is imported for every area that names a data region, and the map, walk list and storm-day notice read only the current area's region, so Missoula storms never mix with Sioux Falls.

## Why
Carson, 2026-12-14: the focus moves to Missoula, MT and the surrounding area from Kalispell to Hamilton, with Missoula first. Everything that works for Sioux Falls should work there too, and the Sioux Falls data stays. A60a (PR 247) added areas and tagged the records, but the everyday flow still reads hard-coded Sioux Falls values. Carson also said: build it as a private app for him as the Owner.

## Scope
- In, part 1 (PR 1, branch `claude/a60b-read-the-area`):
  - **Current area.** It is the company's default area. A per-viewer choice kept in localStorage can switch it to another area, and that choice is dropped when the area no longer exists. A company with no areas keeps today's Sioux Falls values, which keeps the existing tests and pixel references.
  - **Map.** `app/components/MapView.tsx:41,139` starts at the current area's centre and zoom. A small area switcher on the map shows only when the company has two or more areas, so a single-area or no-area screen is pixel-identical to today.
  - **Address search.** `server/geocode.ts` and `GET /api/geocode?area=<id>` (`server/properties.ts:445`):
    - With no area, or an area whose data region is `us-sd-sioux-falls`, the search does exactly what it does today.
    - For any other area, the City of Sioux Falls locator is not asked. When the typed address names no state, the Census query gets ", <area city>, <state>" added, as the Sioux Falls path does today. A match outside the area's box counts as no match.
    - The search stays free: no new service and no key.
  - **Lead sheet.** `app/shell/lead-sheets/place.ts:32-43` and `app/components/NewLeadForm.tsx:52-60` stop hard-coding "Sioux Falls"/"SD":
    - a Census match outside Sioux Falls uses the match's own city and state, parsed from its address, because the area runs from Kalispell to Hamilton;
    - a typed address uses the current area's city (the area name before the comma) and its state;
    - with no area, everything stays Sioux Falls / SD as today.

    The sheet shows "in <area>" before create, so a lead is never pinned to an area the Owner did not see. The "Sioux Falls" result label in `app/shell/lead-sheets/new-lead.ts:329` reads the area too. The create sends `areaId`. On the server the property's area is resolved in this order:
    1. `area_at(point, state)`;
    2. else the chosen area, when it belongs to the company;
    3. else unknown.

    The project pins it as today.
- In, part 2 (PR 2, branch `claude/a60b-storm-regions`, migration block 200–209):
  - **Storm import box.** `server/storm/import.ts:18` gets its boxes from the areas. For each data region that some area names, the box is the union of that region's `data_region.bbox` and the boxes of the areas that name it. Each row is written with that region's key. A file is fetched once and filtered per region. With no area naming a region, the import uses today's Sioux Falls box and region, so tests and the CLI keep working.
  - **Readers filter by region.** The reads of `storm_source_check` and `storm_grid` in `server/storm/routes.ts`, `server/canvass/walk-list.ts`, `server/map/drawer.ts` and `server/map/watched.ts` filter by the region:
    1. the request's `?area=` area;
    2. else the default area;
    3. only for a company with no areas at all, `us-sd-sioux-falls` (today's behaviour).

    An area whose `data_region_key` is null has no storm data and reads as "unavailable". It never falls back to Sioux Falls, and a test covers that. Spatial `storm_report` and `building_index` reads also filter by region where the region is known. The `NOT_SUPERSEDED` subquery is scoped to the region, because with two regions it would return two rows.
  - **Storm-day notice per area.** Migration 200 moves `storm_day_notice_sent` uniqueness from `(company_id, storm_day)` to `unique nulls not distinct (company_id, area_id, storm_day)`, so a company with no areas (`area_id` null) is still told once. The `on conflict` target matches it. `noticeStormDay` runs once for each of a company's areas that has a data region and counts only the watched addresses tagged with that area.
- **Merge order.** Nothing reads `project.rule_set_key` yet, so a Missoula job would still follow South Dakota clocks. Neither PR deploys before A60c's unknown gate is on main. Both PR descriptions say so.
- Out:
  - time zones and the Montana rule set (A60c: `packages/domain` clocks, `constants.md`);
  - Montana public data sources, `server/city-data.ts`, `server/buildings/import.ts` regions, and `city_parcel_at` (A60d);
  - renaming Sioux Falls in tests, fixtures, `app/sample/` or `design/`;
  - other roles' screens.

## Context pointers
- `server/areas.ts` (`getArea`, `defaultArea`, `GET /api/areas`). `db/migrations/180_area.sql` holds `data_region` with its bbox and seeds `us-sd-sioux-falls` and `us-mt-missoula`. `db/migrations/181_area_tags.sql:69` holds `area_at` and the fill and pin triggers.
- A60a record: `docs/tasks/A60a.md`, open items. Change note: `docs/changes/2026-12-14-a60a-areas-foundation.md`.
- Storm notice: `server/map/watched.ts:233`. Its key is in `db/migrations/150_watched_address.sql:37`.
- Pixel gate: `tests/visual/` runs the sample build with no database, and `/maps` is a case (`tests/visual/cases-a7c.ts:34`). The map must start synchronously at today's values, and a failed or absent `/api/areas` must change nothing on screen.
- Tests: `tests/unit/geocode.test.ts`, `tests/integration/t6-properties.test.ts`, `t7-projects.test.ts`, `a41-watched.test.ts`, `a41-layers.test.ts`, `a42-walk-list.test.ts`, `a60a-*.test.ts`, `tests/e2e/mx2-map.spec.ts`, `t6-property.spec.ts`.

## Constraints
- Every Sioux Falls behaviour, value and test stays as it is. The ~168 tests and fixtures that mention Sioux Falls are not renamed, and no golden value changes. New tests cover Missoula.
- No fallback to South Dakota rules for a Montana job, and no default-area guess for where a record belongs (an explicit choice is not a guess). Unknown stays unknown.
- No Montana legal, tax, notice or clock values. Do not touch `clocks.ts`, `constants.md` or `server/city-data.ts`.
- $0: no paid service, no key, no account.
- Pixel gate and canvas checks: existing references stay at 0 different pixels.
- Commit messages name no AI model.

## Acceptance checks
- [ ] `npm run typecheck` and `npm test` pass. `npm run test:integration` passes in CI.
- [ ] Unit tests:
  - the geocoder asks the City locator only for Sioux Falls or no area;
  - for a Missoula area it sends a Census query with the state and drops a match outside the box;
  - `propertyFor` uses the area's city and state, and Sioux Falls when no area is given.
- [ ] Integration tests:
  - a project created with `areaId` of Missoula and no point is tagged Missoula with an unknown rule set;
  - a point inside the Sioux Falls box stays Sioux Falls whatever the chosen area;
  - `GET /api/geocode?area=` with another company's area is refused.
- [ ] Integration tests, part 2:
  - two regions' storm rows and source checks don't mix in the layers, walk list or drawer;
  - the import writes each region's rows with its own key;
  - the storm-day notice is sent once per area per day.
- [ ] `npm run constants:check`, `npm run secrets:check` and `npm run licenses:check` pass. CI is green, including the pixel gate and canvas checks with no new differences.
- [ ] As Owner in a company with Missoula (default) and Sioux Falls, the map opens on Missoula. Switching to Sioux Falls moves the map there, and a new lead started then carries Sioux Falls.

## Open questions
- The area switcher has no design; built from the kit.
- Whether the Census Geocoder answers well for rural Missoula County addresses has not been tested against the live service. A manual pin always works.
