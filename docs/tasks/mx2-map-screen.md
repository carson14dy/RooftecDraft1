# Task record: MX2, dots, the building drawer, storms on the map and Full screen

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | MX2 ([map-storm-expansion.md §8](../plan/map-storm-expansion.md#8-sequencing)): the Maps screen over MX1's building index and MX3's storm data |
| Approved | Carson DeYoung, 2026-11-08: "Build the Rooftec storm and property map", and, mid-task, "a full screen button to switch from small screen to full screen and in reverse" |
| Goal | A selectable dot per residential building; a drawer that never claims damage or an address; create-or-open from a dot without duplicates; storms on the map with reports and radar kept apart; Full screen and back; on the Cream design, desktop first and usable on a phone |
| Session | Claude Code, cloud session: https://claude.ai/code/session_01P7Y4wrvNtPPgs7psNcyfeS |
| Model and effort | Model not written here: this environment keeps model identifiers out of repository files, and the session page shows it. Effort: not measured |
| Branch | claude/stoic-hawking-1533gk, after MX1 (PR 27) |

## What changed

**On the screen** (Cream, template 3's layout with template 9's tiles):
- **Dots** (`app/map/layers.ts`, `MapView.tsx`):
  - the building index as MapLibre layers over the app's own vector tiles, never one DOM marker per house;
  - counted ochre clusters to zoom 13 (8 × 8 cells per tile), and one dot per residential building from zoom 14. While a storm day is on the map the counts step aside, so the reports and radar shade can be read;
  - a tap picks the nearest dot, cluster or report within 22 px, a finger's width: a cluster zooms in, a dot opens the building and a report shows its details;
  - the selected dot is ringed.
- **Map tools:**
  - Street / Aerial photo (PR 23);
  - **Layers**, a menu of building dots, storm reports and radar-estimated hail;
  - **Full screen**: the browser's full screen for the map where it has one, otherwise the map fills the window (iPhone Safari has no full screen for a page element). The same button, now "Exit full screen", or Esc returns;
  - **Locate me**: MapLibre's control, which asks the browser first; the position is shown, never stored or sent.
- **The building drawer** (`BuildingPanel.tsx`), in the column beside the map with **Back to the list** (on a phone, straight under the map). `?building=…` in the address keeps it through a reload, and opening such a link brings the map to the building at roof zoom:
  - "Building from the public index", the source's class, "Address: Not in the index", the footprint size "(not roof area)", the imagery date and how the class was checked;
  - the caller's own properties at it;
  - its storms nearby: reports within 3 km as reported, and the storm days with a radar estimate above zero at its cell. While WX-1 is unset each reads "radar estimate above zero: any size, even a trace", under the note that a trace and a large estimate read the same and neither is a hail report;
  - the four index words (not a lead or a damage report, no address, footprint not a roof outline, index incomplete) and the credit;
  - for Owner/Admin, **New lead at this building**, or **Open your property** when one exists. An Estimator reads "Only an Owner/Admin starts a lead."
- **The Storms tab** (`StormPanel.tsx`, beside Properties in the left column):
  - visible tiles for kind (Hail, Wind, Tornado), period (30 days, 12 months, 5 years) and reported hail size (any, 1 in, 1.75 in);
  - a list of storm days with counts, the largest reported hail and whether a radar estimate is stored. Choosing a day puts its reports and radar squares on the map;
  - a legend in words: each report kind, the radar shade, and "Outside radar coverage: no estimate, not 'no hail'";
  - each source's freshness, or "unavailable at the last check (reason)";
  - the credit, and "a reason to look, not proof that any roof was damaged".
- **The index line** under the map: the number of residential dots and the release, "incomplete and without addresses", and the credit.
- **The new-lead form**, from a dot: the pin starts at the building, "Place a pin" is chosen, a note says the index has no address, and the building's id goes with the property.

**On the server:**
- **Migration 023:** `property.building_id`, unique per company. In `createOrOpenProject`, a lead given `buildingId` works like this:
  - it opens the company's property already started from that building;
  - or it links the same-address property if that has no building yet;
  - or it creates one. Two taps at once meet `on conflict` and open the same property.

  An unknown or retired building is refused, and creating stays Owner/Admin only.
- **The building drawer's query** also matches a property by that link, as "Your property was started from this building".
- **Storm days fixed:** MX3 grouped reports by the local calendar day, so a 6 p.m. storm and the grid ending at 7 a.m. the next day fell on two days. A storm day now runs 12:00 to 12:00 UTC, as SPC's files and MRMS's daily grids do, named by the day it starts. The API returns `stormDay`, and the MX3 tests follow.

## Found on the real data, and fixed

After the real import (103,437 structures; SPC 2021 to 2025; MRMS daily grids April to September 2025), screenshots on desktop and phone showed four faults, fixed before this pull request:

1. **"Hail likely" on trace values.** The house used for the screenshots (43.545, −96.805) had 12 storm days with a radar value above zero in 2025: 0.9 to 17.2 mm on eleven, and 34.4 mm (about 1.35 in) on July 9. Every one read "radar-estimated hail likely near here on this date". W11's words now wait for a size bin; until WX-1 is set a value reads "radar estimate above zero: any size, even a trace" (`radarWords` in `packages/domain/src/storm.ts`, from the server, so every screen says the same).
2. **A wall of counts.** A 32 × 32 cluster grid per tile overlapped into unreadable numbers at city zoom. It is now 8 × 8 (64 px cells on a 512 px tile), and the counts step aside while a storm day is shown.
3. **The drawer was out of sight.** On a 1440 × 900 screen it opened under the map. It now opens in the column beside the map.
4. **Credits covered the map.** NOAA's two credits showed even with no storm day chosen, and on a phone the credit box covered half the map until it was first dragged. The storm layers now hide when empty, so their credits leave the corner.

## Checks

Local runs used PostgreSQL 16.15 with PostGIS 3.4.2, Node 24 and Playwright 1.63.0 against the production build. CI runs the same tests on PostgreSQL 18.

| Check | Result |
|---|---|
| `tests/e2e/mx2-map.spec.ts` (5), with software WebGL and the app's own building tiles | Pass. Zooming in asks the app for z14/15 tiles, and a tap on the middle of the map opens the house's drawer beside the map: no address, not a lead, its report as reported and the radar words with their note, never "hail likely" or "roof was hit"; Back to the list returns. NOAA's credits appear only once a storm day is chosen. A lead from the dot is saved once; the building then shows "Open your property", and a second create through the API returns the same property with `open_project_exists`. An Estimator opening a building link gets the map brought to it (roof-zoom tiles are asked for) and the drawer without the button. The Storms tab lists the seeded storm day; choosing it shows its reports and the radar shade; the legend says outside coverage is not "no hail"; the tiles are 48 px tall. On a 390 × 844 phone, Full screen covers the screen, and the button and Esc both return |
| Found while testing | (1) The browser test seeded a radar grid whose source key was too short, and the database's check refused it. (2) The Estimator test used the house the lead test had just given a property, so the drawer rightly showed "Open your property"; it now uses a second house. (3) Each worker start re-seeds one storm report, so the test pins the largest size, not the count |
| `tests/e2e/t6-property.spec.ts` (7, the map's earlier tests) | Pass |
| `tests/integration/mx2-lead-from-building.test.ts` (6) | Pass: create once, then the same building opens it; two taps at once make one property; a same-address property gains the link; companies stay apart; bad and unknown ids are refused; an Estimator is refused |
| `mx3-storms` (9, on storm days and the "above zero" words), `mx1-buildings` (9, at most 8 × 8 clusters a tile), `mx2-lead-from-building` (6): 24 tests after the real-data fixes; earlier in the task `t7-projects`, `t6-properties`, table guard | Pass |
| Screenshots on the real import, 1440 × 900 and 390 × 844 | Taken after the fixes: city clusters, the drawer beside the map, the drawer over the aerial photo, the July 9, 2025 storm day, Full screen, and the phone map, drawer and Full screen |
| `tests/unit/map-layers.test.ts` (6): radar squares, no size on a feature, report points, the tile address, storm-day words | Pass |
| `npm run typecheck`; `npm test` (includes the client-bundle scan for rates and prices); secret scan, licence list and constants checks | Pass after the real-data fixes: 1,150 tests in 81 files (one skipped file needs a database); no credentials found in 631 files; 147 production packages, no copyleft; constants match |

## Limits

- **Radar sizes are not shown** until Carson confirms the hail bins (WX-1). Until then every estimate is one shade, and on a real storm day (July 9, 2025) that shade covers the whole city: the radar layer tells a canvasser little until the bins are set.
- **The building drawer's storm list** reads 3 km around the building. The distance is a fixed choice here, not a setting.
- **No list of dots in view yet:** the left column lists saved properties and storm days. The building list API exists (MX1); canvassing lists come with MX4.
- **Full screen on iPhone** is the fill-the-window mode. True full screen there is the browser's choice, not the app's.
- **Locate me** needs HTTPS (or localhost), and the user's permission each time the browser asks.

## Time and cost

| Field | Value |
|---|---|
| Wall clock | 17:05 UTC (first map code) to 17:50 UTC (last local browser run and screenshots), alongside MX1's pull request |
| Provider wait | Not measured |
| User wait | Not measured |
| Cost | Not measured; Carson to fill in from usage |
