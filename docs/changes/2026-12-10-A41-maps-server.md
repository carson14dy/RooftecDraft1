## 2026-12-10: A41 part 1, the Maps server: the layer seam, the building drawer by role, watched addresses and the storm-day notice

Brief: [docs/briefs/a41-maps.md](../briefs/a41-maps.md). Record: [docs/tasks/A41.md](../tasks/A41.md). Branch `claude/a41-maps-server`. The live `/maps` page is part 2 (`claude/a41-maps-page`).

### Carson's words (2026-12-10, word for word)
- 2026-12-10, Carson: "for the mapping I eventually plan on pulling information we have already from storm atlas my local app."
- 2026-12-10, Carson: "its still a work in progress but the property maps section is the most advanced we have got so far. so implement what you want from that into our plan instead of starting from scratch. It can be for mapping and canvassing."
- These are recorded in the decision register, part I. The plan's Stage 8 has a port note.

### What changed
- **Layer seam.**
  - `packages/domain/src/map-layers.ts` is a typed registry: each source has named fields, a credit line, a read right and a status.
  - `server/map/layers.ts` serves `GET /api/maps/layers` and `GET /api/maps/credits`.
  - A `storm-atlas` placeholder is listed as "not imported" and reads nothing; the Storm Atlas data import is an open item.
  - `docs/reference/map-sources.md` lists every source with the credit line its licence requires.
- **Building drawer** (`GET /api/maps/buildings/:id/drawer`, `server/map/drawer.ts`, pure parts in `packages/domain/src/map-drawer.ts`).
  - **The parcel:** it is the one covering the building's point, found through the new `city_parcel_at` (migration 151, ids only, office roles).
  - **Owner fields:** they are read only through the role's own view. No parcel, or more than one, means owner "unknown".
  - **History:** each City permit at the address, with its tag, its quoted description, "City permit record", "City data as of" and the credit.
  - **No record:** "no City record since 2015" shows only when an address is known; otherwise "City records unverified for this building".
  - **Roof age:** always "inferred", with its source.
  - **Owner on record:** shown to the Owner, an Admin, the Project manager and Sales. The mailing address and the contractor name go to the Owner and an Admin only; the General contractor and Crew see none of them.
  - **Jobs at the building:** they go through A15's scope; amounts show only where `mayReadJobAmounts` allows.
  - **Storm days:** W15's storm days inside the chosen range, with a coverage line.
  - **Pin distance:** W17's pin distance, or "unknown".
  - **Watched:** "Watched since…".
- **Watched addresses and the storm-day notice** (migration 150, `server/map/watched.ts`).
  - Migration 150 adds `watched_address` plus `watched_address_event` (append-only) and `storm_day_notice_sent` (one per company per storm day).
  - Routes: `GET /api/maps/watched?day=`, `POST /api/maps/watched` and `POST /api/maps/watched/:id/stop`.
  - The notice goes to the Owner and Admins: "Storm day {day}: {n} watched addresses within {km} km of a hail report". It is sent after a person runs the storm import (`server/cli.js storms-import`), for the daily sources only. `--no-notify` turns it off, and SPC database years never notify. No timer starts it.
- **Constants:** STM-5 (storm alert distance, 3 km) and STM-6 (smallest hail size, Unset), regenerated.
- **Tests:** the export covers the two new company tables. `a15-sweeps` seeds a watch and exempts the licence `credit` key on the three map routes, with the regex unchanged. `table-guard` lists `city_parcel_at`, and `city-no-real-rows` allows the drawer and its two test files, which hold invented values only.

### Storm Atlas port lines (source `carson14dy/storm-atlas` `e969d5e`, a code-only snapshot of Storm Atlas `6a338b0`)
- 2026-12-10. `packages/domain/src/map-drawer.ts` and `server/map/drawer.ts`:
  - The storm history at an address within a radius, newest first, with its coverage line, takes its shape from `property_history.py:248-257,268-297` and `property-map.js:493-499`.
  - The "unverified" versus "no record" wording comes from `permit_history.py:67-127` and `property-map.js:495`.
  - No Storm Atlas code or data was copied.
- 2026-12-10. `packages/domain/src/map-layers.ts` and `docs/reference/map-sources.md`: the layer list with a credit per layer takes its shape from `data/property-map-sources.txt` and `data/map-credits.txt`. The credit lines are Rooftec's own, from its licences.
- 2026-12-10. Not ported:
  - the keyless Google tiles (their terms forbid it);
  - Esri imagery as a layer (Rooftec's aerial is USDA NAIP, `app/map/aerial.ts`);
  - Storm Atlas's address key and evidence words (Rooftec has `permit-match.ts` and the six signed states);
  - every data file;
  - the `montana_points.py` addresses.

### Decisions (the Maps and Canvass lane, under "answer your own questions with the recommended option", 2026-12-10)
- 2026-12-10. The watched-address tables are made here, not in A37. A41 needs them first, and A37 starts a watch through `startWatch`.
- 2026-12-10. STM-5 is 3 km, the design's value (map-toolbar spec l.298-304). Its status is Provisional, for Carson to confirm.
- 2026-12-10. STM-6 is Unset. While it is unset, every hail report counts, including those of unknown size, and the notice names no size. Once it is set, a report of unknown size is listed as unknown and not counted.
- 2026-12-10. The Maps "do" right is `lead.create`, the right lead-from-a-building already uses. Sales and the Project manager may watch and stop; the General contractor and Crew are refused. The notice goes to the Owner and Admins only, through the fixed Owner/Admin lock.
- 2026-12-10. A storm day runs from 12:00 UTC to 12:00 UTC, the rule in `server/storm/routes.ts`.
- 2026-12-10. Sales sees every open job at a building, with amounts only on their own (`docs/spec/permissions.md` l.60). This corrects the brief's "own jobs only".
- 2026-12-10. The drawer counts storm days within 5 km of the building, the default of `/storms/history`; `?km=` goes up to 50. No new constant.
- 2026-12-10. The `watched` line is null for a role without `lead.create` (the General contractor), because the watch routes refuse it.
- 2026-12-10 (done gate). The layer seam in part 1 is its descriptor half only: the typed sources, their credit lines, their read rights and their status, with no `read` function. The read half moves to part 2, and a Storm Atlas import plugs in there.
- 2026-12-10 (done gate). The storm-day notice has no link until part 2 registers `/maps`. Part 2 restores `/maps#storms=<day>`.
- 2026-12-10. The City stores are shared reference tables, so every company reads the same parcel and permits. No company sees another's properties, jobs or watches.

- 2026-12-10 (review round 1). The drawer shows Sales and the General contractor only open jobs; the Owner, an Admin and the Project manager keep their list rule, retired jobs included.
- 2026-12-10 (review round 1). The marker for "one notice per company per storm day" is written only when a notice reaches at least one Owner or Admin. A company with none is told on a later import, once one exists.
- 2026-12-10 (review round 1). STM-6 is read as a hail size in inches: a decimal or a simple fraction ("3/4 in", "1 1/4", "1.75 in"). Settings refuses any other typed value, so unreadable text never counts as set.
- 2026-12-10 (review round 1). The drawer reads an owner-occupied status as "Owner occupied" for yes or owner, "Not owner occupied" for an explicit no, and unknown for anything else. A15c's `OWNER_OCC` in `server/city-routes.ts:163` still turns an unknown status into "Not owner occupied". That is an open item for its own fix, not changed here.

### Checks
See the record. The backup and restore suites need `pg_dump` 18, and this container has 16, so they run in CI.
