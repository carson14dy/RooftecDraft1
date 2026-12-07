# Map toolbar (MT): the tool rail, its tools, sources and sequencing

| Field | Value |
|---|---|
| Asked by | Carson DeYoung, 2026-11-25: "This session is going to be the main session for the map section … a full toolkit integrated into the map on the desktop first then the mobile app when time comes." Then: "We will work on it on Saturday. But you can do all the setup leading up to it now." Later the same day Carson said the toolkit he meant is the background registry of outward tools ([toolkit plan](toolkit.md)); he kept this tool rail idea under the name **map toolbar**: "I still like that idea. But we will keep the wording separate. Like toolbar instead of toolkit." |
| Status | Addendum to the active [app plan](rooftec-app-plan.md), with [plan revision 19](rooftec-plan-rev19.md) as the product reference and the [map and storm expansion](map-storm-expansion.md) (MX), whose rules hold for every tool here. This file records Carson's choices of 2026-11-25, the design of the tool rail, and the tasks in order |
| Checked | Every source below was queried live on 2026-11-25 from the session; written on main at 4fd481d (PR 32), merged with main at c06a7ac (PR 33, A1a and the canvas pin) the same day |
| Build day | Saturday 2026-11-28, on the base Carson names (§2.1, §8) |

## 1. Carson's choices (2026-11-25)

Asked in the session and answered by Carson:

| Question | Carson's answer |
|---|---|
| Which layout the toolbar is built for | **The new layout first.** Carson pushes the three-toolbar branch (as a draft, nothing merged), and the toolbar is built on it so it is done once |
| Which tools first | **All four groups:** storm tools; draw and select; filters and heatmap; measure tools |
| Where the tools sit on desktop | **A floating tool rail:** a slim vertical bar of tool icons on the map's left edge, one tool active at a time, its options in a small panel |

The measure tools change a rule (§4); Carson chose them knowing that, with the wording "results would be rough and internal only". §4 holds the proposed wording for him to confirm on Saturday.

## 2. What works today (main at 4fd481d)

- **Map** (`app/components/MapView.tsx`): MapLibre on OpenFreeMap in Rooftec's style; Street / Aerial photo (NAIP 2023); zoom, Locate me, Full screen. Taps go to the nearest dot, cluster or report within a finger's width (`nearestFeature`).
- **Layers** (`app/map/layers.ts`): building dots (vector tiles from `/api/buildings/tiles`, canvass status as feature state), storm reports, radar estimate squares. A Layers menu turns each on or off.
- **Storms** (`server/storm/`): SPC daily reports and the SPC database 1955–2025, MRMS MESH daily grids from 2020-10-14; one storm day at a time; tornado **end points are already stored** and served (`server/storm/routes.ts`), only not drawn.
- **Canvass** (`server/canvass/`, migration 024): statuses, notes, assignments, territories, selection by view box, territory or distance from a storm day's reports, the CSV.
- **Territories:** the table already stores **any valid polygon** (`area geometry(polygon, 4326)`, `st_isvalid`, at most 2,500 km²). Only the API builds boxes (`st_makeenvelope`). Freehand territories need an API change, not a migration.
- The three-toolbar layout and its Maps screen are on Carson's machine, not on GitHub (§8). Carson's design canvas "Rooftec" (2026-11-24) holds the latest Maps screen design; a tool rail mock-up sits beside it on that canvas's Maps page.

### 2.1 Since PR 33 (merged 2026-11-25, after Carson's answers)

- **The app plan is active.** Every screen is built from the pinned design in `design/canvas/v1/`, inside one office shell (`app/routes/_office.tsx`, `app/shell/`). Maps becomes `/maps`, built from `design/canvas/v1/Maps.dc.html`; A41 wires the building History, the owner line and the Dashboard's leads map. The existing `app/map/` code is reused inside the new screens (app plan, the parts table). Stage 1 starts the same day.
- **The pin holds 28 boards** and does not include the tool rail mock-up, which was added to the canvas after the pin. The pinned folder is read-only: a design change makes a new pinned version.
- **So the base is Carson's call (§8, item 1):** the app plan's Maps screen in the pinned shell, or the three-toolbar branch. The geometry and tool-state modules work on either, since they hold no layout.

## 3. The tool rail

### 3.1 Layout (desktop first)

- A slim vertical bar floating on the map's **left edge**, inside the map's box, so it moves with the map into Full screen and stays clear of the app's own three toolbars.
- Two groups, divided by a rule:
  - **Tools** (one active at a time): Select, Measure distance, Measure area, Lasso select, Draw territory, Drop pin.
  - **Panels** (open beside the rail, any tool): Storms, Layers and filters, Heatmap.
- The active tool's options and reading show in a small panel beside the rail: its name, its hint, Undo, Finish, Cancel, and for a measurement its reading with the caveat.
- 48 px targets, every tool reachable by keyboard and named for screen readers (`aria-pressed` on the tool, `aria-label` on icon buttons); colour is never the only signal.
- Street / Aerial photo, zoom, Locate me and Full screen stay where they are.

### 3.2 One active tool (built: `app/map/tools.ts`, MT0)

A pure reducer holds the rail's state: the tool, the positions placed, whether the shape is finished, and any problem in words. The screen sends events and draws the state:

| Event | What it does |
|---|---|
| choose | Switches tool and drops a half-drawn shape. Choosing the active tool again goes back to Select |
| tap | Adds a corner; a pin is placed and finished at once. Select ignores taps (the map's own dots, reports and pins take them, as today) |
| drag | The lasso's freehand path, thinned to 2 m (Douglas–Peucker) |
| undo | Removes the last corner and reopens a finished shape |
| finish | Double-tap or Enter. Checks the shape: a line needs two points, a ring three corners, and a ring may not cross itself (PostGIS would refuse it) |
| escape | Esc backs out one step: the shape first, then the tool |
| consumed | The screen has acted on the shape (saved, selected): the same tool starts fresh |

`drawingFeatures()` gives the shape as GeoJSON for one drawing source and its layers. Nothing a tool draws is stored until the screen saves it through its own API.

### 3.3 Phone (later, after desktop)

The same reducer and geometry. The rail becomes a bottom toolbar and the options panel a bottom sheet; the lasso drag needs a two-finger pan, so on a phone the lasso is tap-the-corners only until tested on a device.

## 4. Measure tools: the rule change, for Carson to confirm

**The rule today:** the aerial view is "for viewing only … Nothing is traced, measured or stored from it" (Dec. 3, `app/components/MapView.tsx`; plan §5: NAIP "can check an outline, never a pitch").

**Carson's choice (2026-11-25):** measure tools on the map, "rough and internal only".

**Proposed wording (confirm Saturday):**
1. Measure distance and Measure area work on the street map and the aerial photo. A reading is a **map estimate**: flat, from the map, shown in feet, square feet, miles or acres, **never in squares**, with the line "Map estimate, flat, from the map: not a roof measurement, and never on a customer document."
2. A map estimate is never stored as a measurement, never enters the Measurements screen, the takeoff, the pricing engine, a quote or any customer document (R8, invariant 3). It is not saved at all in MT; saving one to a note is a later question.
3. Accuracy is stated, not promised: NAIP is placed within about ±6 m (aerial.ts), so a short line or a small area can be well off.
4. Roof area still comes only from measured or entered values (T11). The map gives no pitch.

Built so far: `measureReading()` gives the value and that caveat; `areaWords()` never says "squares" (tests: `tests/unit/map-tools.test.ts`, `tests/unit/map-geometry.test.ts`).

## 5. The four tool groups

### 5.1 Storm tools (MT1)

| Tool | Source, checked 2026-11-25 | New work | Rules |
|---|---|---|---|
| Storm-day date picker | Stored storm days (MX3) | A calendar that marks days with reports or radar estimates, beside today's list | A day runs 12:00 to 12:00 UTC (MX §5) |
| Several storm days at once ("stack") | Stored reports and MRMS grids | Reports of every chosen day on the map, coloured by kind and labelled by date; radar as the highest estimate across the days, labelled so | Reported, radar-estimated and forecast stay apart (MX §5.1); one shade "above zero" until the hail bins (WX-1) are set |
| Live NWS warnings | `api.weather.gov/alerts/active?area=SD`: HTTP 200, 0 active alerts in SD at the check (late November). The `alerts?area=…&start=…` history query also answers | An adapter that stores what it shows (NWS keeps about seven days), a polygon layer, a list | User-Agent names the app and its address, no personal email (MX decision 9); labelled forecast/warning, never a report |
| SPC outlooks | `spc.noaa.gov/products/outlook/day1otlk_cat.lyr.geojson` and `day1otlk_hail.lyr.geojson`: HTTP 200, GeoJSON | Day 1–3 categorical and hail outlook layers | Labelled forecast, with valid time |
| Tornado paths | Already stored: start and end points (SPC database) | Straight start-to-end lines; width from the database where given | A straight line between two points, labelled so; never a damage path |

### 5.2 Draw and select (MT2)

| Tool | New work | Rules |
|---|---|---|
| Lasso select | `pointsInRing()` for the dots in view; for a large shape, the selection API takes a GeoJSON polygon beside its box, territory and storm forms (`st_intersects` with `st_geomfromgeojson`, the same 2,000-building cap) | A selection is never a lead list and never creates leads (MX §3) |
| Draw territory | The territory API takes a polygon as well as a box. The tool checks for a crossing ring before sending; PostGIS checks again (`st_isvalid`, size cap) | Owner/Admin only, as today; a drawn area stays as drawn (migration 024) |
| Note pins | A company-scoped `map_pin` table (position, short note, who, when) under row-level security, with audit, and a pin layer | Company rows only; no homeowner names, phones or emails in a pin (plan §6) |

### 5.3 Filters and heatmap (MT3)

| Tool | New work | Rules |
|---|---|---|
| Filter dots by canvass status | MapLibre layer filters cannot read feature state, so a hidden status is drawn transparent through `feature-state` in the paint (opacity), not filtered out | The legend names every status in words |
| Filter by assignee | The canvass read for the view also returns the assignee; put it in feature state beside the status | Owner/Admin sees everyone's; an Estimator sees their own (permissions as MX4) |
| Filter by storm | Buildings near a chosen storm day's reports (the existing selection rule), shown on the map | A reason to investigate, never proof (W11) |
| Canvass heatmap | A heatmap layer of the company's own canvass events in view, by position from the building index | The company's rows only; never another company's activity; no live team tracking (MX decision 8) |

### 5.4 Measure (MT4)

Distance and area as §4, drawn with the drawing layer. Built: the geometry and the readings (MT0). Left: the drawing layer in MapView, the reading in the options panel.

### 5.5 Route order (with MT2)

`walkOrder()` gives a walking order for a selection (nearest neighbour, then 2-opt; straight lines, in the browser, no routing service). It is a suggestion, never called the shortest; each stop keeps its Apple Maps and Google Maps links (MX4).

## 6. Code layout

| File | What | State |
|---|---|---|
| `app/map/geometry.ts` | Distance, path length, spherical area, point in ring, self-crossing check, freehand thinning, walking order, contractor words | **Built (MT0)**, tests in `tests/unit/map-geometry.test.ts` |
| `app/map/tools.ts` | The rail's reducer, tool names and hints, measure readings and caveat, the drawing GeoJSON | **Built (MT0)**, tests in `tests/unit/map-tools.test.ts` |
| `app/components/MapView.tsx` | A `tool` prop and an `onTool` callback; one drawing source and its layers; taps to the reducer when the tool is not Select | MT1–MT4, on the new layout |
| `app/components/ToolRail.tsx` | The rail and its options panel | MT1, on the new layout |
| `server/storm/` | NWS alerts and SPC outlook adapters | MT1 |
| `server/canvass/` | Polygon selection and polygon territories; assignee in the view read | MT2, MT3 |
| `db/migrations/025_map_pins.sql` | Note pins | MT2 |

## 7. Tasks, one pull request each

| Task | What | Depends on |
|---|---|---|
| MT0 | This addendum; the geometry and tool-state modules with their tests | — |
| MT1 | The tool rail on the new layout; the storm tools (§5.1) | MT0; the new layout pushed |
| MT2 | Draw and select: lasso, freehand territories, note pins, walking order (§5.2, §5.5) | MT1 |
| MT3 | Filters and heatmap (§5.3) | MT1 |
| MT4 | Measure tools (§4, §5.4) | MT1; Carson confirms §4 |
| MT5 | The phone layout of the rail (§3.3) | MT1–MT4 |

**Release freeze (W2/R7):** no pilot job is between Agreement and Closeout (nothing runs in production; T10 waits on the server), so the Maps layout may change. If a pilot job reaches Agreement first, MT work waits for its closeout.

## 8. For Saturday

1. **Carson:** name the base (§2.1). Either the app plan's Maps screen in the pinned shell, with the tool rail added to the design as its next pinned version, or the three-toolbar branch, pushed as a draft pull request with nothing merged. Carson's answer of 2026-11-25 named the three-toolbar layout; PR 33 merged after it.
2. **Carson:** confirm or change the measure wording in §4.
3. **Session:** rebase MT0 onto that branch if it moves `app/map/`; then MT1.
4. **Session tools:** Node 26 is at `/opt/node26` (`export PATH=/opt/node26/bin:$PATH`); install with `npm ci`, never `npm install`, so the lock file stays as it is. For the database tests, start Docker (`dockerd`), `docker compose -f ops/compose.yaml up --build --wait db`, and set `TEST_DATABASE_URL=postgres://rooftec:rooftec-dev@127.0.0.1:5432/rooftec` with `PG_DUMP`, `PG_RESTORE` and `PSQL` as `docker exec [-i] rooftec-dev-db-1 …` (the session's own `pg_dump` is 16, too old for PostgreSQL 18).

## 9. Open decisions

Each is built around; none blocks the rest.

1. The measure wording (§4).
2. Whether a map estimate may later be saved to a note (§4, item 2).
3. NWS User-Agent contact (MX decision 9 stands: the app's name and address, no personal email).
4. The hail size bins (WX-1): without them the stack shows "above zero" only.
5. Live team tracking and a leaderboard: still not built (MX decision 8).

## 10. Paused 2026-11-26; resume Saturday 2026-11-28

Carson, 2026-11-26: "I want you to pull the maps we talked about earlier in our build plan. Then put the maps toolbar together and make it work", then "Put it into our Rooftec draft 1 artifact maps section", then "Do the research and setup and plan but we will do the build on Saturday", and "Pause this at a good spot and we will resume Saturday".

### 10.1 What Carson decided on 2026-11-26

| Decision | Carson's words |
|---|---|
| **The base:** the Maps screen from the build plan (the pinned design as the draft and the app plan build it), not the three-toolbar branch. This answers §2.1 and §8 item 1 | "pull the maps we talked about earlier in our build plan" |
| **Where it shows first:** the Maps section of the "Rooftec Draft 1" artifact (the static draft build of A1b) | "Put it into our Rooftec draft 1 artifact maps section" |
| **Build to what was already decided**, in the plan, the design and the brain, not to this session's own proposal | "I think we decided on what everything would say in the map toolbar and how it would work and which base layers and other layers to have", "Or it's in our brain" |
| **The engine:** GeoLibre rather than MapLibre alone | "I think we should use geolibre instead of maplibre", "Geolibre is better for what I want then just maplibre" |
| **GeoLibre is trusted:** its code may be built and run | "You can trust geolibre", "It's mit licensed" |
| **The fully live map** (current tiles, City records, live warnings) comes with the AWS server, and getting it there is the session's job | "Then we might have to wait until we push it to the AWS server", "But that's going to be your role" |

### 10.2 What the research found (full notes: `docs/research/map-toolbar-2026-11-26.md`)

- **GeoLibre** (MIT, v3.10.1, 2026-11-25) is a full GIS app built on MapLibre GL JS, deck.gl and DuckDB-WASM, from the opengeos project. Three packages are on npm, all MIT: `@geolibre/core`, `@geolibre/map` (a headless MapLibre layer engine: `createLayerSync(map)` on a map Rooftec owns) and `@geolibre/embed` (an iframe client). The same author publishes MIT `maplibre-gl-*` plugins (layer control, basemap control, geo editor, swipe, components). There is no published React map component.
- **The whole GeoLibre app cannot go into the artifact as built:** the web build is 1,533 files and 207 MiB, with three files over 16 MB (two DuckDB wasm files and its processing engine). The artifact allows 511 files per version and 16 MB per text file (15 MB binary). Its full app also bundles a GPL-2.0-or-later package (`@electric-sql/pglite-postgis`), an LGPL one (`gdal3.js`) and proprietary `mapbox-gl`, which W9 keeps out of a shipped client.
- **`@geolibre/map` catches:** it pins one exact maplibre-gl (6.18.0 published, 6.19.0 at its HEAD; Rooftec resolves 6.16.0) and declares mapbox-gl and Cesium as hard dependencies, so installing it pulls them in even though its headless entry never imports them. `scripts/licenses.mjs` would not flag mapbox-gl's "SEE LICENSE IN LICENSE.txt" as it stands.
- **The draft artifact cannot call outside servers** (A1b's `npm run draft:check` enforces relative references only, and an artifact page has no capability for map tiles). So the draft's live map needs its map data packed in as files (OpenFreeMap tiles for the city, NAIP aerial for a sample area, USA Structures points, NOAA storm reports), read by MapLibre through `addProtocol`. City data stays out of the packed copy: the City's footprints have no confirmed licence, and its permits and parcels live in behind-the-scenes stores (CLAUDE.md, Public data).
- **What is already decided** (five of seven readers finished): the pinned design's shared map has a "Map picture" switch (Street, Aerial photo), a "Zoom" pair, the page's own tools, a Layers list ("Building dots", "Canvass status colors", "My properties", "Radar estimates", "Storm reports"), a Map key and a Storm key, and the source wording of the design; the app plan's A41 turns on the live map with each licence's credit lines (questions 12 and 19). The full list, with sources, is in the research notes, section A.

### 10.3 Saturday, in order

1. **Finish the research** (run again; the scripts are in `docs/research/map-toolbar-runs/`): the decisions sweep's `brain-graph` and `artifacts` readers, its reconcile and verify steps; the engine research's `geolibre-features`, `draw-measure-libs`, `data-feasibility`, `offline-spike`, `repo-fit`, options and verify steps; the GeoLibre self-host `run` and `verify` steps.
2. **Carson picks how GeoLibre is used** (the one decision that shapes the build):
   - (a) **GeoLibre's parts inside Rooftec's map** (recommended from what is known): the MIT `maplibre-gl-*` plugins and, if its mapbox-gl and version pin can be handled, `@geolibre/map`, under the pinned design's wording and look. Fits W9, the pin and the static artifact.
   - (b) **A trimmed GeoLibre app in the map area** (iframe): GeoLibre's own toolbar and look; needs a build without the GPL, LGPL and proprietary parts and cut to fit 511 files and 16 MB a file.
3. **Write the reconciled spec** (every control, label, layer and rule with its source) and have Carson confirm it, with the measure wording (§4).
4. **Pack the map data** for the draft, within the artifact's limits, with each source's credit line.
5. **Build** the toolbar on the draft's Maps screen (generated files untouched; mounted beside them), run `draft:build`, `draft:check`, `draft:smoke`, then republish "Rooftec Draft 1" to the same link.
6. **Record** the brain note for GeoLibre and the dated decision lines.

### 10.4 Saturday 2026-11-28: the spec, and Carson's answers

- Steps 1 and 3 are done: the research finished and the build spec is [map-toolbar-spec.md](map-toolbar-spec.md).
- Carson answered the four questions that shaped the build (decision register part F): option 5 ("GeoLibre's parts (Recommended)"), the Proposed words with the dated allowed-differences line ("Yes to both (Recommended)"), Draft 1 on a real map with no sample customers on real houses ("Real map, no fake customers (Recommended)"), and the measure wording with side lengths and heading ("Yes, with side lengths (Recommended)"). This answers step 2: (a), in the spec's option-5 form, which replaces the plugin recommendation above.
- Steps 4 to 6 follow: pack the map data, build the toolbar in the draft's Maps screen, republish "Rooftec Draft 1", record.
