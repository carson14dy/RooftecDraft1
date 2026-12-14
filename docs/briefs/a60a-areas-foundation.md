# Brief: Areas foundation (A60a)

Project: Rooftec
Tier guess: L (schema, roles, clocks-adjacent)
Skill stack: Feature build

## Goal
The Owner/Admin can see, add and change the company's service **areas** in Settings. Every area-scoped record is tagged with its area. Each company gets a "Sioux Falls, SD" area holding all existing data and a "Missoula, MT" area, and Missoula is the default.

## Why
Carson, 2026-12-14: the app's focus moves from Sioux Falls to Missoula, MT. Missoula comes first, and the wider service area runs from Kalispell to Hamilton. All Sioux Falls information stays. Areas must be addable and changeable from Settings, because "eventually the app will be able to be used in the entire country". On storage, Carson chose "Tagged by area": one database, with every property, permit, parcel, storm report and photo tagged with its area and kept in that area's own section. That lets one area be refreshed, sized or removed on its own and moved to its own server later.

## Scope
- In:
  - Migration block **180–189**. This lane owns it, and no other lane writes schema until this PR merges. Add an `area` table: company_id, name, state (2 letters), country 'US', IANA time_zone, centre lon/lat, zoom, bounding box (PostGIS), is_default (one per company) and rule_set_key. rule_set_key is nullable, and null means unknown. It also gets RLS, audit and the company_id pattern from 001.
  - `area_id` on every area-scoped table: properties, leads/projects, City permit and parcel stores and their source/refresh-run tables, storm stores, photos and blobs metadata. Explore the schema and list the full set in the PR.
  - The public stores (permits, parcels, storm) are partitioned or indexed by area, so one area's rows can be refreshed or deleted alone. Partitioning is recommended if it is clean; record the choice.
  - New blob keys carry an area prefix. Existing blobs keep their keys and are tagged in the database.
  - Backfill: for each company, create "Sioux Falls, SD" from today's hard-coded values and tag every existing row with it:
    - centre −96.73, 43.545, zoom 11.5;
    - storm box −97.05, 43.35, −96.45, 43.75;
    - America/Chicago;
    - rule_set_key `SD`, meaning today's constants.md rules.
  - Also create "Missoula, MT":
    - centre about −113.994, 46.872, zoom about 11.5;
    - box about −114.75, 45.95, −113.65, 48.45, covering Kalispell to Hamilton;
    - America/Denver;
    - rule_set_key null, meaning unknown.

    Set Missoula as the default. `node server/cli.js bootstrap` takes an optional area and otherwise creates none.
  - `project.area_id` and `project.rule_set_key` are pinned when the project is created and never change after. Existing projects are pinned to Sioux Falls / `SD`.
  - API and permissions:
    - An Owner/Admin-only right to manage areas, added to docs/spec/permissions.md.
    - Read access for roles that need the default area.
  - Settings pane "Areas":
    - list, add, edit and set default;
    - a guard against deleting an area that still has rows;
    - words in en and es.

    Settings has no designed Areas pane. Build it from the existing kit and pane pattern, and list it as an open item: "Areas pane has no design; built from kit".
  - Data-model doc (docs/spec/data-model.md), plan row, task record, change note, CURRENT_STATE.
- Out (later lanes, do not start them):
  - map centre, geocoder, lead-sheet defaults and storm box reading the area;
  - generalising the clock engine's time zone;
  - Montana rule set and notice wording;
  - Montana/Missoula public data sources;
  - doc renames.

  This PR may add a small `getArea`/`defaultArea` helper for those lanes to use.

## Context pointers
- Schema and tenancy pattern: `db/migrations/001_tenancy_auth_audit.sql` (company time zone column at line 119), `db/migrations/051_city_stores.sql`.
- Constants: `docs/spec/constants.md` (CLK-1 America/Chicago, CLK-3, CLK-9, MNY-4, MAT-3).
- Settings panes: A50a/A50b (`docs/tasks/A50b.md`, `docs/briefs/a50b-shell.md`).
- Specs: `docs/spec/data-model.md`, `docs/spec/permissions.md`, `docs/spec/invariants.md`.

## Constraints
- **No fallback to South Dakota.** An area with a null rule_set_key means its legal and money rules are unknown, and they show as "unknown" (invariant 6). This PR adds only the column and the pin; the clock and gate behaviour is a later lane.
- **Existing jobs keep their rules.** Read a job's rule set from the project's pin, never from the current or default area.
- **Do not rename "Sioux Falls" anywhere** in `app/sample/`, `fixtures/`, `design/` or the tests. The pixel gate depends on them, and the reference pictures can't be re-made here. Do not edit golden fixture s31.
- **No Montana legal, tax or notice values.** Those need Carson and counsel.
- **No paid services** and no public owner data in git.
- **One process, one database** (G1).

## Acceptance checks
- [ ] `npm run typecheck`, `npm test` and `npm run test:integration` pass, plus new integration tests for:
  - RLS on `area`;
  - the backfill (every existing row tagged Sioux Falls);
  - one default area per company;
  - the project pin not changing when the default area changes.
- [ ] `npm run constants:check`, `npm run secrets:check` and `npm run licenses:check` pass.
- [ ] The pixel gate and canvas checks show no new differences.
- [ ] As Owner, Settings → Areas lists "Missoula, MT" (default) and "Sioux Falls, SD". A new area can be added, edited and set as default. Sales and Crew can't see the pane.

## Open questions
- The Areas pane has no design.
- The Missoula box and zoom are coordinator estimates. Carson can adjust them in Settings.
