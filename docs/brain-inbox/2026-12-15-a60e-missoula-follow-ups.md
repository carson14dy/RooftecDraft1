---
publish: false
type: session
project: Rooftec
date: 2026-12-15
tier: L
status: parked
---
# 2026-12-15 A60e Missoula follow-ups

**Who:** coordinator (tier, plan, routing, accept). Agents: Explore x3, builder x4, checker x4, reviewer x4 (each with one re-check), fixer x6. Advisor gates: plan gate passed on 2026-12-15; done gate pending (unchecked: not yet called at write time). Scribe wrote this note from the coordinator's summary and `docs/tasks/A60e.md` (unchecked: anything not in those).
**What:** Missoula, MT behaves as its own market in four parts, with Sioux Falls results unchanged:
- PR #264 (migration 250): the storm cut-over and public-data days read the region's time zone (`data_region.time_zone`).
- PR #267 (migration 251): quote, change-order, link and canvass-licence guards and their writers read the job's zone (area, then company). Agreement, commission, pilot and closeout stay on the company zone.
- PR #265 (migration 252): a Missoula job reads its stored Missoula permits; "Look up at the City" asks the job's own region's permits source (never Sioux Falls); "Data as of" words per source; Missoula days in America/Denver.
- PR #266 (migrations 254, 255; HOLD until #264 merges, stacked on it): a new area takes an existing region by box, or gets a new `us-<st>-<slug>` region; an area with no sources says "No data sources yet"; Owner/Admin "Import storms" per area.
**When:** branch `claude/a60e-area-storms`; latest commits `2179ed8` (change note, data model, permissions, plan row), `11ea2f3` (A60e part 4 export comment), `de7e0b3` (clamp new regions, generic names, safer storm-import stale check). Mission date 2026-12-15. PR states beyond those recorded in the task record: not reported (unchecked).
**Where:** repo RooftecDraft1, branch `claude/a60e-area-storms`. Migrations 250, 251, 252, 254, 255. Server: `server/map/drawer.ts`, `server/map/watched.ts`, `server/storm/routes.ts`, `server/storm/import.ts`, `server/storm/area-import.ts` (new), `server/canvass/walk-list.ts`, `server/quotes.ts`, `server/change-orders.ts`, `server/deliveries.ts`, `server/public-links.ts`, `server/paperwork-dates.ts`, `server/agreements.ts`, `server/permit-lookup.ts`, `server/production.ts`, `server/public-sources.ts`, `server/city-routes.ts`, `server/areas.ts`, `server/app.ts`, `server/api.ts`, `server/export.ts`. Domain: `packages/domain/src/permit-match.ts`, `permit-tag.ts`, `roof-age.ts`. App: `app/map/storm-day.ts`, `app/map/live-map.ts`, `app/map/pack.ts`, `app/shell/current-area.ts`, `app/pages/settings/StormImport.tsx` (new), `AreasPane.tsx`, `AreaSourcesPane.tsx`, `app/pages/project/agreement/save.ts`, `Agreement.tsx`, `public/words/en.json`, `es.json`. Records: `docs/briefs/a60e-missoula-follow-ups.md`, `docs/tasks/A60e.md`, `docs/plan/rooftec-app-plan.md`, `CURRENT_STATE.md`, `docs/spec/data-model.md`, `docs/spec/permissions.md`.
**Why:** Carson (2026-12-14): Missoula is the main market; areas are made and changed in Settings because the app should eventually work nationwide. A60a to A60d left these items open. Goal: a Missoula job and area behave as Missoula's own; Sioux Falls results stay the same.
**How:** Approach: the M loop inside the L gates, one PR per part, each with its own migration. Defects found in review and fixed: company-zone readers missed by a first grep (a sweep of every reader of the compared column found more); popover and notes in Central while marks were Mountain; the permit tab's default authority and drawer box ignored the region; an area's box of any size became a shared region; the area name was written to the global list; two presses could start two imports; new pane strings were English literals.
Checks (local PostgreSQL 16 with PostGIS, not the CI image), as recorded in the task record:
- Part 1: `npm test` 6255 passed; integration zone tests 8 passed.
- Part 2: `npm test` 6251 passed; `a60e-job-zone-guards` 11 of 11.
- Part 3: `npm test` 6263 passed; `a60e-permit-lookup` 11 of 11; e2e 8 and 1 passed.
- Part 4: `npm test` 6258 passed; 7 integration files 99 of 99; e2e `a60e-area-storms` (English and Spanish) passed.
- Every part: typecheck clean; secrets, constants, licences and words checks passed.
- Local failures also on the base in this container (not caused here): `a15b-commission`, `t13-fx15-communications`, `t15-closeout-sql`, `t13-link-context`.
- CI: #264 green at `03d48a0`; #265 green at `4d146ce`; #266 green at `11ea2f3` before the record; #267 in its PR (state not reported).
- Exit lines: B2.3 passed; B1.5 passed for the new routes. Others not run.
Verify again: `npm run typecheck && npm test`; then `npm run test:integration` on a fresh database with `TEST_DATABASE_URL` set; `npm run secrets:check`, `npm run constants:check`, `npm run licenses:check`, `node scripts/words-check.mjs`.
Cost $0 (NOAA, the State Library and the City of Missoula are free public services; no real fetch or import against production). Wall clock and waits: not measured.
**Lesson:** a dump that greps function bodies for "time_zone" misses helpers. Sweep every reader of the compared column instead.

## Decisions for Carson's yes
- Region zone lives on `data_region`; job-bound days (quote, change order, link, delivery) read the job's zone; the agreement's zone of record and every clock behind an agreement (CLK-1) stay on the company zone. Proposed by the coordinator with the advisor.
- A new area's region is derived from its state and box; Import storms defaults to the last 30 days, at most 90, notify off. Chosen under Carson's standing "just do recommended" rule. Proposed by the coordinator; confirm that the standing rule covers it.
- 3° cap and generic names for auto-made regions; 10-minute stale rule for storm import. Proposed by the coordinator after review.
- No "Final" status mapping for Missoula roofing permits (Carson's open item). Kept as not completed. Proposed by the coordinator at the plan gate.

## Next
- PR #264 must merge before #266 (HOLD). Merge a PR only when CI is green on its head.
- Done gate (advisor) before the mission is reported complete.
- Carson: CLK-1 stays America/Chicago; whether a Montana-only company needs its own zone of record (with counsel for any notice clock).
- Carson: the Maps storm-day words "about 6 am to 6 am Sioux Falls time" for a Missoula area.
- Carson: which Missoula permit statuses and dates count toward roof age (from A60d). LAWYER: MCA 2-6-1017 mailing (from A60d).
- Carson: whether a Missoula roofing permit is required (Required stays Unknown outside Sioux Falls).
- The canvass licence "current" flag stays on the company zone (per person, not per building).
- `city_parcel_at(lon, lat, region)` and the map pack's home town have no live caller yet.
- A new region has no public-data source until one is added in code and by migration.
- Vault unreachable at write time (`../dyt-brain` not present), so this note is parked in the repo inbox. Finish steps skipped. Not committed.
