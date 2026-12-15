# Brief: Missoula follow-ups (A60e)

Project: Rooftec
Tier guess: L (clocks, public data, migrations)
Skill stack: Feature build

## Goal
A Missoula job and a Missoula area behave as Missoula's own: days and storm-day cut-overs in Mountain time, the permit lookup asks the City of Missoula and names it, a new area gets a data region and says plainly when it has no sources, and the Owner can import storms for an area from Settings. Sioux Falls results stay byte-for-byte the same.

## Why
Carson, 2026-12-14: Missoula, MT is the main market (Kalispell to Hamilton around it), Sioux Falls data and behaviour stay, areas are made and changed in Settings "because eventually the app will be able to be used in the entire country", storage is tagged by area, and the app is his alone as the Owner. A60a to A60d (PRs 247, 256, 257, 258, 263) left these items open in their task records.

## Scope
- In (confirm each is still open on origin/main before building it):
  1. **Time zones** (PR `claude/a60e-zones`, migration 250):
     - `data_region.time_zone` (IANA, seeded `us-sd-sioux-falls` America/Chicago, `us-mt-missoula` America/Denver).
     - The SPC cut-over (`(holds_to + 1) at time zone 'America/Chicago'`) in `server/map/drawer.ts:48`, `server/map/watched.ts:38`, `server/storm/routes.ts:50`, `server/canvass/walk-list.ts:39` reads the region's zone; America/Chicago only where the region is unknown (as today).
     - Montana public-data dates: `layerDay` (`packages/domain/src/permit-tag.ts:74`) keeps the signed fixed UTC−6 rule for Sioux Falls; another region shows its dates in its own IANA zone. Callers pass the row's region.
     - **Separate PR `claude/a60e-trigger-zones` (migration 251).** A dump of a database migrated to main (`pg_get_functiondef` of every public function whose source names `time_zone`, 2026-12-15) shows the company zone read by `estimate_version_guard` (quote approval and acceptance day), `delivery_guard` (link expiry day, insert and handoff), `canvass_event_guard` (territory expiry), `commission_rate_guard`, `completion_record_guard`, `pilot_record_guard` and `agreement_guard` (valid-until at agreement). Only the first three move: quote and delivery days read the job's zone (`project_time_zone(project)`: the same order as A60c's job zone, area then company), territory expiry reads the territory's area zone, each falling back to the company zone. Each is redefined from the dump with only the zone expression changed, and its TypeScript writer (the server that fills `valid_until`, `link_expires_on`, the link's `expires_at`) moves with it so the guard and writer agree.
     - Kept on the company zone, by decision: commission rates and pilot review results (company-level rows, no job); closeout (`completion_record_guard`) and the agreement's valid-until check (they sit behind an agreement, whose zone CLK-1 and `time_zone_mismatch` tie to the company's).
     - Montana public-data dates (`layerDay`) go with PR 2 (they share `server/permit-lookup.ts`); the region's zone comes from its source in `server/public-sources.ts`.
     - `app/map/storm-day.ts` display times take the region's zone where the caller knows it, America/Chicago otherwise (the sample build keeps the literal for its pixels).
     - CLK-1 (the company zone of record), the agreement's own `time_zone`, `time_zone_mismatch` and every SD clock value stay as they are.
  2. **Permit lookup and the City per area** (PR `claude/a60e-permit-lookup`, migration 252 if needed):
     - A job whose data region has a permits source has a permit source (the stored copy is read), whatever its city text.
     - The live "Look up at the City" asks the job's own region's permits source: Sioux Falls exactly as now; Missoula the City of Missoula layer for that one permit or address, named fields only, with the source's own `where`. A region with no permits source says so; it never asks Sioux Falls.
     - The source line of a live row and the permit authority default come from the region's source ("City of Missoula"); Required stays Unknown outside Sioux Falls (a product rule, not decided here).
     - `city_parcel_at` gains a region-scoped form; the unscoped one stays for its tests.
     - `app/map/pack.ts` town fallback takes the area's home town and state (default Sioux Falls, SD), so a Missoula address is not read as a town near Sioux Falls.
     - Words: "City data as of" on a Montana State Library or City of Missoula row reads as that source's own label ("Data as of"), through the words files; the map's area switcher label ("Map area") through the words files, in en and es.
  3. **A new area gets a data region** (PR `claude/a60e-area-storms`, migration 254, stacked on PR 1, HOLD until it lands):
     - On create (and on a box or state change while no region is set), an area whose centre lies inside an existing region's box takes that region; otherwise a new region is made from its state, name, box and time zone (key `us-<st>-<slug>`). Done by a security-definer function; `data_region` stays read-only to the app role otherwise.
     - Settings → Areas, Area data sources: an area whose region has no public-data source shows "No data sources yet for this area" plainly.
  4. **Import storms per area** (same PR): an Owner/Admin "Import storms" button per area in Settings → Areas starts `importStorms` for that area's region (the free NOAA SPC and MRMS sources the CLI uses), shows the last run and its counts. A person starts it; no timer, no queue schedule.
- Out:
  - CLK-1, any SD clock value, any Montana legal, tax, notice or clock value (MTR-1..5 stay unset).
  - Missoula roof-age status rules and MCA 2-6-1017 mailing (Carson and counsel).
  - The agreement's signing-day fields; the many `?? "America/Chicago"` UI viewer fallbacks (they are the viewer's zone of record, not a region rule).
  - Any real refresh or storm import against production.

## Context pointers
- Briefs, records and notes: `docs/briefs/a60a..a60d`, `docs/tasks/A60a.md`..`A60d.md` (open items), `docs/changes/2026-12-1*-a60*`.
- Zones: `packages/domain/src/permit-tag.ts:63-83`, `server/city-routes.ts:69-101`, `server/canvass/walk-list.ts:298`, `server/permit-lookup.ts:187,216`, `packages/domain/src/roof-age.ts:65`; migrations `009`, `014`, `019`, `026`, `032`, `033`, `050`, `059`, `112`, `152`, `170` (company zone), `180_area.sql`, `182_store_regions.sql`.
- Lookup: `server/permit-lookup.ts:131-187, 255-290, 346`, `packages/domain/src/permit.ts:13-25`, `server/public-sources.ts:60-140`, `db/migrations/151_city_parcel_at.sql`, `db/migrations/220_public_sources.sql`, `app/map/pack.ts:318-349`, `scripts/draft-pack.mjs:1173`.
- Areas and storms: `server/areas.ts:202-266`, `app/pages/settings/AreasPane.tsx`, `app/pages/settings/AreaSourcesPane.tsx`, `server/storm/import.ts:18-116`, `server/cli.js:91-100`, `server/city-routes.ts:319-329` (the Refresh route pattern).
- Words: `public/words/en.json`, `es.json`, `scripts/words-check.mjs`; `app/components/MapView.tsx:408`.
- Tests to copy: `tests/integration/a60d-montana-refresh.test.ts`, `tests/integration/a60c-area-clocks.test.ts`, `tests/integration/a15d-permit-lookup.test.ts`, `tests/unit/a60b-storm-readers.test.ts`, `tests/e2e/a60d-area-sources.spec.ts`.

## Constraints
- Sioux Falls results byte-for-byte the same; no existing test or fixture renamed or rewritten; no golden value changed (new tests only).
- Unknown stays unknown, never zero. Never fall back to South Dakota rules or sources for a Montana job.
- Named fields only for every non-Sioux-Falls source; no phone or email; no timer; a person starts every refresh and import.
- No real public rows in git or fixtures (synthetic only). No real refresh or import against production.
- Migrations 250–259 only. Pixel gate and canvas checks: existing references at 0 different pixels.
- Commit messages name no AI model.

## Acceptance checks
- [ ] `npm run typecheck`, `npm test`, `npm run test:integration` pass on each PR, with new tests:
  - zones: the same SPC `holds_to` gives a Sioux Falls cut-over at Central midnight and a Missoula one at Mountain midnight; `layerDay` for Sioux Falls returns today's values (existing tests untouched) and for Missoula the America/Denver day; each redefined SQL day function gives the same result as before for a Sioux Falls job and the Mountain day for a Missoula job near midnight.
  - lookup: a Missoula job reads its stored Missoula permits (no `no_permit_source`), a live ask requests the City of Missoula layer with named fields and never the Sioux Falls URL, a saved permit's authority is "City of Missoula" and its source line names Missoula; Sioux Falls lookups unchanged; `city_parcel_at` with a region returns only that region's parcels; `jobFallback` for a Missoula address with the Missoula home town gives the half, not "Missoula" as a town.
  - areas: a new area inside the Missoula box takes `us-mt-missoula`; one in Bozeman gets a new `us-mt-*` region with America/Denver; its sources block says "No data sources yet"; Import storms is Owner/Admin only, starts one import for that region through a stub, and never runs on a timer.
- [ ] `npm run secrets:check`, `npm run constants:check`, `npm run licenses:check`, `node scripts/words-check.mjs` pass.
- [ ] Pixel gate and canvas checks: no new differences.
- [ ] As Owner, Settings → Areas shows Import storms per area and "No data sources yet" on an area with none; the Spanish screen's map area switcher label is Spanish.

## Open questions
- CLK-1: the company zone of record stays America/Chicago. Whether a Montana-only company needs its own zone of record is Carson's (and counsel's for any notice clock).
- Which Missoula permit statuses count toward roof age (A60d, Carson). LAWYER: MCA 2-6-1017 mailing (A60d).
- Whether a Missoula roofing permit is required (Required stays Unknown outside Sioux Falls). **Superseded by areas 6b (Carson, 2026-12-15, recommended answer approved):** a new job in the Missoula area with a Montana address starts at Required Yes ([change note](../changes/2026-12-15-areas6b-missoula-final-permit.md)).
- Missoula layer dates: shown in America/Denver; whether the City of Missoula layer stores dates as local midnight is not documented by the service.
