# Task record: the map's Aerial photo view

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A Street / Aerial photo switch on the map, with free public aerial photos |
| Approved | Carson DeYoung, 2026-11-08, in this session ("Both": the custom style, PR 22, and the free USGS aerial view) |
| Goal | Aerial photos at $0 with no account, for viewing only, with the capture date and a building check before anyone relies on them (Dec. 3) |
| Session | Claude Code, cloud session: https://claude.ai/code/session_01P7Y4wrvNtPPgs7psNcyfeS |
| Model and effort | Model not written here: this environment keeps model identifiers out of repository files, and the session page shows it. Effort: not measured |
| Branch | claude/stoic-hawking-1533gk, from main at 51d2c2e (PR 22 merged) |

## The source

Carson approved "USGS aerial photos (NAIP)". The plan already names the exact source: the federal NAIP 2023 image service (plan §5 and §23):
- `imagery.geoplatform.gov/…/NAIP/NAIP2023_CONUS/ImageServer`, run by the U.S. Forest Service for USDA;
- "Use Constraints: None", with credit to USDA;
- 0.6 m per pixel, placed within about ±6 m;
- no key, no account, no cost.

It is used rather than USGS's general imagery basemap because the plan names it and each photo carries its flight date. Whether a newer NAIP flight covers Sioux Falls was not checked.

What the session measured about the service on 2026-11-08:
- **Map images:** `exportImage` answers a 256-pixel JPEG for a Sioux Falls box in about 1.6 s. It sends `Access-Control-Allow-Origin` for any origin, so the browser loads the images directly.
- **Flight dates:** the catalog `query` returns one row per photo. Each row's `name` carries its flight date: `m_4309627_sw_14_060_20230919_20231127` was flown 2023-09-19 at 0.6 m (060 cm). State and national mosaics (`CRF_SD_2023` and others) carry no date, and the app skips them.
- **Bot block:** the service's AWS load balancer answers 403 to the user agent "HeadlessChrome", the automated test browser. Ordinary Chrome and iPhone Safari user agents, curl, Node and Playwright's request client all get 200.
  - Real browsers get the photos.
  - The browser tests answer the service themselves and never reach it.
  - For the screenshots, the script fetched each photo itself as an honest Node client and handed it to the page. The test browser was not disguised as another browser.

## What changed

- **`app/map/aerial.ts`:**
  - the NAIP source: 512-pixel images on 256-pixel tiles to zoom 17, credited "Aerial photo: USDA NAIP 2023";
  - a hidden raster layer placed over every drawn shape and under the labels that follow, so the roofs show and street names and house numbers stay on top;
  - the photo-date query, which asks for `name,resolution` only, never `outFields=*`;
  - reading a date from a photo's name, so a name that does not read cleanly, or an impossible day, gives no date;
  - the date in words, with a range where the view spans two flights.
- **`app/components/MapView.tsx`:**
  - a Street / Aerial photo switch (two 48 px buttons, `aria-pressed`). Nothing is fetched from the photo service until Aerial photo is picked;
  - in aerial mode, a caption asks the catalog for the flight date at the map's centre, again after every move, and drops a late answer for an earlier place, as B1.1 does for properties. It reads "Aerial photo flown September 19, 2023 (USDA NAIP, about 2 ft per pixel). Check the pin is on the right building: roofs changed since then will not show.";
  - if the service does not answer within 8 s, or answers with no readable photo, the date reads "unknown" and is never guessed (invariant 6);
  - the header comment now describes the aerial view instead of "No imagery … here".
- **`app/styles/app.css`:** the map's controls and notes sit together top left (`.map-overlay`), clear of the zoom buttons, and the map stays draggable around them. Adds the switch and caption styles.
- **`tests/unit/map-aerial.test.ts`** (9 tests):
  - the style stays valid;
  - the photo is hidden until picked;
  - it covers every shape, buildings included, under the labels;
  - only the NAIP service is used, and USDA is credited;
  - the date query uses named fields only;
  - photo names read to dates, while bad names and impossible days give none;
  - mosaics are skipped and two flights read as a range;
  - an answer with no readable photo is unknown.
- **`tests/e2e/t6-property.spec.ts`:** a shared `withWebGL` helper for the map tests, plus two aerial tests:
  - **picked:** nothing is fetched before Aerial photo is picked. Once picked, the caption gives the date, the 2 ft size and the building check, photos are requested, the attribution credits USDA, and every catalog query has `outFields=name,resolution` and no `*`. Back on Street, the caption and credit go;
  - **no answer:** with the service down, the caption says the date is unknown and shows no date.

## Choices made in this session

- **The photo covers the street map's buildings and roads.** Their outlines come from OpenStreetMap and can sit metres off the photo. The street names and house numbers stay on top.
- **The date is read for the place in view** rather than once per property, so a pan to another flight line changes the caption.
- **The switch starts on Street every time** the map opens. Nothing is remembered.

## Checks

Defects: none found by these checks. (Line added 2026-11-08 for the G7 record fields.)

Local runs used PostgreSQL 16.15 with PostGIS 3.4.2, Node 24 and Playwright 1.63.0 against the production build. CI runs the same tests on PostgreSQL 18 from `ops/postgis`.

| Check | Result |
|---|---|
| `tests/unit/map-aerial.test.ts` | 9 of 9 pass |
| Mutation: the photo visible by default | The browser test fails: 17 photo requests before Aerial photo was picked. Reverted |
| Found by the screenshots | Under the first label layer, the photo sat below Liberty's buildings: Liberty keeps its one-way arrows (a label layer) among the road lines. Fixed by placing the photo after the last shape layer; the unit test now checks that no shape layer lies above the photo |
| `npm test` | 75 files pass, 1 skipped; 1,072 tests pass, 1 todo |
| `npm run typecheck` | Pass |
| `npm run test:e2e`, whole suite | 62 of 62 pass, 1.4 min |
| The real app on the synthetic demo data, live NAIP photos, desktop and phone | Roofs show under the street names. The caption reads "Aerial photo flown September 19, 2023 (USDA NAIP, about 2 ft per pixel)…", and the credit "Aerial photo: USDA NAIP 2023" shows. No console errors (screenshots sent to Carson in the session; not committed) |
| Secret scan (491 tracked files), licence check (147 production packages, 1 vendored file, no copyleft; no new dependency), constants check | Pass |

Exit lines:
- B1.1 still passes.
- B2.4 (attribution behaviour): the USDA credit shows in aerial mode and leaves in Street mode. Checked in the browser test; passed.
- Dec. 3's test ("display-only imagery exposes no tracing or extraction path"): no drawing, tracing or saving exists on the map, and nothing from the photo is stored.

## Open items for Carson

1. F2 stays open: NAIP 2023 as the only imagery for tracing checks and 3D textures (plan §5, marked "Needs Carson decision" in the plan's decision table). This view only shows the photos.
2. The sharper Esri imagery (Sanborn, April 2026, about 3 in per pixel) still needs Carson's ArcGIS account and his approval of possible charges past the free tier. Nothing here uses Esri.
3. The photo service has no SLA and blocks headless browsers. If it is down, the map stays usable on Street and the caption says the date is unknown.

## Time and cost

| Field | Value |
|---|---|
| Wall clock | 12:36 UTC (after PR 22 was pushed) to 12:48 UTC for the aerial view, its tests, the checks and the screenshots; records after |
| Provider wait | Not measured |
| User wait | Not measured |
| Cost | Not measured; Carson to fill in from usage |
