# Brief: Montana public data per area (A60d)

Project: Rooftec
Tier guess: L (public data, schema, roles)
Skill stack: Feature build

## Goal
The Owner can press Refresh for the Missoula area's parcels (Montana State Library cadastral) and roofing permits (City of Missoula) and see them stored beside the Sioux Falls City stores, each row tagged with its data region. Sioux Falls keeps its City layers, its whole-layer copy and every behaviour exactly as now.

## Why
Carson, 2026-12-14: the focus moves to Missoula, MT (Kalispell to Hamilton, Missoula first), Sioux Falls information stays, areas are set in Settings, storage is "Tagged by area", and the app is a private app for him as the Owner. A60a (PR 247) added areas, `data_region` and `region_key` on the shared stores; the public-data sources are still Sioux-Falls-only env settings (`server/city-data.ts:24-37`).

## Scope
- In:
  - **Readers scoped first** (A60a open item: "scope them before a second region loads data"). Montana and Sioux Falls OBJECTIDs collide, and `address_key` carries no city.
    - Migration block **220–229**. Append `region_key` (last column) to `city_permit_facts`, `city_permit_private`, `city_parcel_site`, `city_parcel_owner`, `city_parcel_private`.
    - New `city_parcel_keys_at(lon, lat) returns table (region_key text, object_id bigint)` (same role check as `city_parcel_at`, migration 151; `city_parcel_at` stays).
    - New `city_regions_at(lon, lat) returns text[]`: the data regions whose box covers the point, null when none.
    - Parcel joins in `server/map/drawer.ts`, `server/canvass/walk-list.ts` and `server/canvass/phone.ts` match on (region_key, object_id). Address and permit-number reads of the City views add `region_key = any(regions)` when the region is known (from the point, or the job's area), and stay unscoped when it is unknown (today's behaviour; test companies have no areas). Only the `city_*` SQL lines change in those files; storm, building and walk-list logic stay with A60b.
    - `/city/permits`, `/city/permits/:number`, `/city/parcels`, `/city/parcels/:parcelId`, `/city/roof-age` take an optional `region` query; `max(data_as_of)` reads are scoped the same way.
  - **Sources per data region** (`server/public-sources.ts`, new): a code registry keyed by `region_key`, each layer with URL, field list, `where`, box filter, mapper and credit.
    - Whole-layer copy (`outFields=*`) is a variant only `us-sd-sioux-falls` can hold (type and test); every other source names its fields. Sioux Falls URLs stay on `CITY_PERMITS_LAYER_URL` / `CITY_PARCELS_LAYER_URL`. Montana URLs are code constants, not typeable in Settings.
    - `CityDeps` keeps `fetch`, `region`, `layers` (so `recordedLayers` and `createWorld({ city })` work untouched) and gains optional `regions`.
    - **Montana parcels**: `https://gisservice.mt.gov/ArcGIS/rest/services/msdi_cadastral_map_v1/MapServer/1`, fields `OBJECTID, PARCELID, CountyName, AddressLine1, CityStateZip, OwnerName`, geometry, `outSR=4326`, filtered by the region's `data_region.bbox` envelope (about 197,000 rows in the Missoula box, 2026-12-14 count), paged by OBJECTID keyset, 1,000 a page. No `OwnerAddress*`, `CareOfTaxpayer`, `DbaName` or values: mailing for Montana is structurally off.
    - **Missoula permits**: `https://services.arcgis.com/HfwHS0BxZBQ1E5DY/arcgis/rest/services/AddressesWithPermits_mso/FeatureServer/0` (item owner "City of Missoula"), `where B1_PER_TYPE = 'Roofing'` (1,050 rows, 2026-12-14), fields `OBJECTID, RecordID, B1_PER_TYPE, RecordStatus, RecordStatusDate, ApplicationDate, Address`, point geometry, `outSR=4326`. No contractor field exists; `DescriptionOfWork` is left out (free text may carry a phone or email).
    - Mapping: permit_number = RecordID, permit_type = B1_PER_TYPE, work_class null, status = RecordStatus, applied_ms = ApplicationDate, issued/finalized null, raw_dates keeps both dates. Parcel: parcel_id = PARCELID, county = CountyName, address = AddressLine1, owner_name1 = OwnerName, everything else null.
  - **Migration**: a global, migration-written `data_source` table (region_key, layer, line prefix, credit, `whole_layer`, `fields`, `mailing`), with `check (not whole_layer or region_key = 'us-sd-sioux-falls')`. The three store functions (`city_store_permit_page`, `city_store_parcel_page`, `city_finish_page`, last defined in 182) read the source line from it; the Sioux Falls lines stay byte-identical. For a named-field source the store refuses a raw key outside `fields` and writes no mailing or contractor columns.
  - **Routes**: `POST /city/refresh { layer, region? }`, `GET /city/status?region=`; resume reads the run's own region. No region sent: exactly today's Sioux Falls behaviour. A region no area of the company names is refused 409 `not_configured`.
  - **Roof age for Missoula stays unknown**: `isCompletedWork` reads only "Finaled", Missoula says "Final", and Missoula rows tag Unclear (no work class, no description). No domain rule changes; the roof-age route gives a Missoula-specific unknown reason. Which Missoula statuses and dates count is an open question for Carson.
  - **UI**: a live-only "Area data sources" block next to the Areas pane (the Data sources pane has pixel cases and stays as it is): per area with a named-field source, each layer's stored rows, data as of, last run, Refresh and Resume, the credit, and "Mailing: off for Montana rows until Carson and counsel answer". Words in en and es.
  - Docs: `docs/spec/permits-lead-source.md` (Montana sources, licence texts, LAWYER item MCA 2-6-1017), `permissions.md`, `data-model.md`, plan row, task record, change note, CURRENT_STATE.
- Out:
  - Storm, building and canvass logic beyond the `city_*` SQL lines (A60b); map, geocoder, lead sheet; clocks and constants.md (A60c).
  - A live "Look up at the City" for a Missoula job: the lookup reads the stored copy only for a non-Sioux-Falls region and says the live ask is Sioux Falls only.
  - Any timer, mailing action or contact from these rows.

## Context pointers
- `server/city-data.ts`, `server/city-routes.ts`, `server/permit-lookup.ts:139-150, 486`, `server/map/drawer.ts:195-244`, `server/canvass/walk-list.ts:225-264`, `server/canvass/phone.ts:93`.
- `db/migrations/051_city_stores.sql` (views 326-385), `151_city_parcel_at.sql`, `180_area.sql`, `182_store_regions.sql`.
- `app/pages/settings/SettingsPage.tsx:558` (AreasPane, live-only), `app/pages/settings/AreasPane.tsx`.
- Tests to copy: `tests/integration/a15c-city-refresh.test.ts`, `tests/integration/city-synthetic.ts:95`, `tests/integration/a60a-store-regions.test.ts`.
- A60a: `docs/briefs/a60a-areas-foundation.md`, `docs/tasks/A60a.md`, `docs/changes/2026-12-14-a60a-areas-foundation.md`.

## Constraints
- Sioux Falls behaviour, values and tests unchanged; no existing test or fixture renamed or rewritten (a new table may be added to a guard list).
- Named fields only for every non-Sioux-Falls source; `outFields=*` only for the Sioux Falls City permit and parcel stores (CLAUDE.md).
- A person starts every refresh; no timer, schedule or queue. No phone or email taken. Nothing resold. No mailing action for Montana rows.
- No real public rows in git: tests use invented ids, addresses and names shaped like the services' responses. No real refresh against production.
- No Montana legal, tax, notice or clock values; constants.md, clocks.ts, MapView, geocode.ts and lead-sheets are off limits.
- Pixel gate and canvas checks: existing references stay at 0 different pixels.
- Commit messages name no AI model.

## Acceptance checks
- [ ] `npm run typecheck`, `npm test`, `npm run test:integration` pass, with new tests:
  - unit: no Montana query URL carries `outFields=*`; each names its fields, `where` and box; only `us-sd-sioux-falls` may be whole-layer; mappers on synthetic features; registry fields equal `data_source.fields`.
  - integration: a Missoula parcel and permit refresh stores rows under `us-mt-missoula` with Montana source lines and no mailing columns; Sioux Falls rows and source lines unchanged; the store refuses a raw key outside the field list; colliding OBJECTIDs across regions read apart through `city_parcel_keys_at` and scoped reads; General contractor and Crew get no Montana owner name; a region no area names is refused; a refresh with no region behaves as today.
- [ ] `npm run secrets:check`, `npm run constants:check`, `npm run licenses:check` pass.
- [ ] Pixel gate and canvas checks show no new differences.
- [ ] As Owner, Settings → Areas shows the Missoula area's parcels and permits sources with Refresh; Sales and Crew see none of it.

## Open questions
- Which Missoula permit statuses count as completed work, and does RecordStatusDate stand as its date? (Recommended: "Final" counts, RecordStatusDate as the finalize date, a Roofing permit tags Roof. Needs Carson: it is a product rule.) Withdrawn: Carson, 2026-12-15: only exactly "Issued" or "Finaled"; "Final" is refused (recommended answer approved; [areas 6 change note](../changes/2026-12-15-areas6-missoula-answers.md)). Reversed: Carson, 2026-12-15 (later the same day, relayed by the coordinator): roof age for Missoula also counts the City's "Final": "Final" and "Finaled" count toward roof age, "Issued" is read but does not set roof age, other words stay refused; Sioux Falls unchanged (recommended answer approved; this replaces the "Finaled only" line). Choices made for Carson (the A60d recommendation): such a row is dated by RecordStatusDate and a Roofing row tags Roof. The job permit lookup still maps "Final" to no state ([areas 6b change note](../changes/2026-12-15-areas6b-missoula-final-permit.md)).
- LAWYER: Montana MCA 2-6-1017 limits commercial use of lists of persons from public agencies; owner names are stored for the Owner's own lookup only, and mailing stays off for Montana rows until Carson and counsel answer.
- The Montana cadastral layer is rebuilt monthly and its OBJECTIDs may change: a resume across a rebuild can repeat or skip a page until the next full refresh (the full-run delete keeps the store right at the end).
- The layer date rule is UTC−6 (Sioux Falls); Missoula is UTC−7. A Missoula time-of-day value near midnight could show one day off.
- "City data as of" wording on Montana State Library rows.
