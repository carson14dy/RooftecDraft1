## 2026-12-15: A60e part 3, the permit lookup and public-data words per area

Task record: [docs/tasks/A60e.md](../tasks/A60e.md) (filed with part 4). Branch `claude/a60e-permit-lookup`. Brief: [docs/briefs/a60e-missoula-follow-ups.md](../briefs/a60e-missoula-follow-ups.md), items 2 and 5, and the Montana public-data dates of item 1.

### What changed
- **Permit lookup:** a job whose data region has a permits source has a permit source, whatever its city text, so a Missoula job reads its stored City of Missoula copy (it used to stop at "no permit source"). "Look up at the City" asks the job's own region: Sioux Falls exactly as before; Missoula the City of Missoula roofing layer for that one permit or address, named fields only, the source's own `where` kept, the street and number whitelisted and quoted. A region with no permits source says so and asks nothing. Nothing ever falls back to the Sioux Falls layer for a Missoula job.
- **Authority and source line:** the registry's permits source names its authority ("City of Missoula"); a live row's source line, a saved permit's authority and the permit tab's default read it, the region's authority before the address text. Required stays as the address rule gives it (Unknown outside Sioux Falls).
- **Extent:** the drawer and the lookup judge a Missoula row against the Missoula region's box, not the Sioux Falls one; a non-Sioux-Falls region with no box is refused (409 `no_region_box`), never given the Sioux Falls box.
- **Dates:** `layerDay` keeps the signed fixed UTC−6 rule for Sioux Falls unchanged; a row of another region shows its day in that region's zone (Missoula: America/Denver), at every caller (City routes, walk list, lookup, roof age).
- **Words:** a Montana State Library or City of Missoula row reads "Data as of <day>" with its own credit (Spanish "Datos al …"), not "City data as of". The map's area switcher label already comes from the words files (`app.map-area`, "Área del mapa"); a unit test now proves it.
- **Migration 252:** `city_parcel_at(lon, lat, region)`, region-scoped, same role check as 151; the unscoped form stays.
- **Map pack:** `townOf` and `jobFallback` take an optional home town and state (default Sioux Falls, SD).

### Decisions
- Coordinator, plan gate with the advisor, 2026-12-15: Missoula status words ("Final" and others) get no new mapping; they stay not completed and cannot be used (Carson's open item from A60d). Tested.
- Existing tests touched (guard and allowlist lines only, no assertion changed): `tests/integration/table-guard.test.ts` (the new `city_parcel_at` form in the security-definer inventory) and `tests/unit/words-screens.test.ts` ("Data as of {1}" and "Week of {1} to {2}" in the short-phrase allowlist).

### Checks
- Local: `npm run typecheck` clean; `npm test` 6263 passed (1 expected fail, 5 skipped, 1 todo); `words-check` 7909 keys each; `secrets:check`, `constants:check`, `licenses:check` passed.
- Local integration (PostgreSQL 16 + PostGIS): new `a60e-permit-lookup` 11 of 11; `a15d-permit-lookup`, `a41-drawer`, `a41-layers`, `a10-permit-api`, `a60d-*`, `t15-production-sql`, `table-guard`, `a42-walk-list`, `a15c-city-stores`, `a60c-area-clocks` passed. `a36a-production` failed 2 work-day proposal cases in one run and passed 48 of 48 twice after, and on the base; not caused here, left for CI.
- Local e2e: `a36a-2-permit-site` 8 and `a60d-area-sources` 1 passed.
- CI: in the PR.

### Open items
- Which Missoula permit statuses and dates count toward roof age (Carson, from A60d). LAWYER: MCA 2-6-1017 mailing (from A60d).
- Whether a Missoula roofing permit is required (Required stays Unknown). A permit saved from a lookup records Required "yes", as for Sioux Falls, because the City holds a permit for the job. **Superseded by areas 6b (Carson, 2026-12-15, recommended answer approved):** a new job in the Missoula area with a Montana address starts at Required Yes ([areas 6b change note](2026-12-15-areas6b-missoula-final-permit.md)).
- `city_parcel_at(lon, lat, region)` and the map pack's home town have no live caller yet (the server reads `city_parcel_keys_at`; the pack's only caller is the sample build).
- The City of Missoula layer does not document whether its dates are local midnight; they show in America/Denver.
