# Map sources and their credit lines

A41 Maps, T1 (2026-12-10). Every source the map shows or reads, with the credit line its licence asks for. The lines are in code at `packages/domain/src/map-layers.ts` (the registry) and equal `app/map/credits.ts` word for word where the two overlap (`tests/unit/map-layers.test.ts`). `GET /api/maps/credits` serves them. A line comes from the repository's own licence text or record, cited in the last column. Where the repository holds no required line, the row says so and stays an open item. Nothing here is invented licence text.

| Layer id | Source | Credit line | Where the line comes from |
|---|---|---|---|
| basemap | OpenFreeMap vector tiles (OpenMapTiles design, OpenStreetMap data, ODbL) | OpenFreeMap · © OpenMapTiles.org · © OpenStreetMap contributors, ODbL (openstreetmap.org/copyright) | `app/map/credits.ts` D3; OpenMapTiles asks the visible credit "OpenMapTiles.org" for a browsable map (THIRD_PARTY_NOTICES.md, OpenFreeMap Liberty licence texts); the OpenStreetMap notice, `docs/research/map-imagery-terrain.md` MR-09, MR-12; decision-register decision 3 |
| aerial | USDA NAIP 2023, federal image service (display only) | Aerial photo: USDA NAIP 2023 | `app/map/credits.ts` D4; `app/map/aerial.ts` (plan §5 and §23: "Use Constraints: None", credit to USDA) |
| buildings | FEMA / ORNL USA Structures | Buildings: USA Structures, ORNL / FEMA (CC BY 4.0) | `app/map/credits.ts` D5; `docs/research/source-rights-ledger.md` (CC BY 4.0; attribution "Oak Ridge National Laboratory (ORNL); Federal Emergency Management Agency (FEMA) Geospatial Response Office") |
| storm-reports | NOAA/NWS Storm Prediction Center reports | Storm reports: NOAA/NWS SPC | `app/map/credits.ts` D6 (built line) |
| storm-radar | NOAA MRMS MESH, derived | Radar hail: derived from NOAA MRMS. Not endorsed by NOAA. | `app/map/credits.ts` D7; `docs/plan/map-toolbar-spec.md` D7 |
| (credits page) | Storm layers combined | Source: NOAA/NWS Storm Prediction Center; NOAA MRMS. Not endorsed by NOAA. | `STORM_CREDITS_PAGE_LINE` in `app/map/credits.ts`; map-toolbar spec D6 |
| city-permits | City of Sioux Falls building permits (CC BY 4.0) | City of Sioux Falls, CC BY 4.0. Data changed by Rooftec: matched to addresses and tagged. | `CITY_CREDIT`, `packages/domain/src/permit-tag.ts` |
| city-parcels | City of Sioux Falls parcels (CC BY 4.0) | City of Sioux Falls, CC BY 4.0. Data changed by Rooftec: matched to addresses and tagged. | `CITY_CREDIT`, as above |
| properties | The company's own properties and jobs | Your company's own records. No outside source. | No licence applies; the line states that |
| storm-atlas | Storm Atlas data import | Storm Atlas data import: not imported. Credit line set when the data is imported (open item). | Placeholder; reads nothing. Credit line not found in the repository: open item |

## Notes

- **Esri World Imagery** is not used by `app/map/aerial.ts` (the aerial view is USDA NAIP). Decision 3 keeps Esri display-only if it is ever used, and it has no layer here.
- **Open items.** The map-toolbar spec marks D6 and D7 "Conflict. Resolution Proposed", so those lines are the built wording until Carson settles them. Planned layers D8 (NWS alerts: "Source: NOAA/NWS. Not endorsed by NOAA.") and D8b (SPC outlooks: "Source: NOAA/NWS Storm Prediction Center. Not endorsed by NOAA.") are Proposed, not live, and are in the registry only when they exist. The Storm Atlas data import is an open item.
- **Fields.** Each layer asks for named fields only (the `fields` list in the registry), never `*`. No layer carries an owner name, an owner's mailing address or a permit's contractor name; those stay behind the City views by role (A15c).
- **Rights.** A layer lists for a viewer only when the viewer's role holds the action behind it: `property.read` (basemap, aerial, buildings, properties), `storm.read` (storm layers), `city.read` (City layers).
