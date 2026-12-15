## 2026-12-15: A60e items 3 and 4: a new area gets a data region; Import storms per area

- **Item 3, the region of a new area (migration 254).** `assign_area_region()` (security definer) answers an area's data region on create, and on update while `data_region_key` is null:
  - the existing region whose box holds the area's centre and whose key leads with the area's state (`us-<st>-`), the smallest box when several do (a Missoula area takes `us-mt-missoula`);
  - otherwise a new region, `us-<state>-<slug of the name>` (a trailing ", ST" is dropped from the slug; `-2`, `-3` when taken), named for the area, with the area's box and time zone. A second company in the same place shares it.
  - `data_region` stays read-only to the app role; only an active Owner/Admin (or the database owner's bootstrap) can call the function.
  - **Choice:** the box of an auto-made region is not changed when the area's box is edited later, and a region that is set is never replaced by an update. Seeded regions are never touched.
  - **Area data sources:** an area whose region has no public-data source shows "No data sources yet for this area"; an area with no region also says it has no data region (words in `en.json` and `es.json`).
- **Item 4, Import storms (migration 255, `server/storm/area-import.ts`).**
  - `POST /api/areas/:id/storm-import` (`area.manage`, Owner/Admin only, nothing widened) starts an import of that area's data region and answers 202 at once. It runs in the server process after the answer, like the City refresh. `GET` reads the last run of the area's region.
  - **Run row:** `storm_import_run` (company table, forced RLS; who started it, day range, sources, counts, failure; never deleted). A second press while one runs is refused 409 `already_running`. A "running" row nothing in the process drives (a restart) is marked failed and does not block.
  - **Choices:** range is the last 30 whole days in the area's time zone ending yesterday, `days` 1 to 90 in the body, no years option; sources `spc_daily` and `mesh`; **notify off** (no storm-day notices for old days); counts are reports stored, radar days stored and source-days unavailable (shown as unavailable, never as no storms).
  - `importStorms` takes an optional `region` (only that region is fetched) and returns a summary; the command is unchanged.
  - No timer and no pg-boss entry: a person presses the button.
- **Tests:** `tests/integration/a60e-area-storms.test.ts` (stub runner, no fetch), `tests/unit/a60e-storm-import-words.test.ts`. `tests/integration/a60a-areas-api.test.ts` now expects `us-mt-missoula` for the Missoula area it creates; `table-guard.test.ts` lists the new definer function; `server/export.ts` exports `storm_import_run`.
- **Not run:** a Playwright spec for the "No data sources yet" line (needs a browser); open item.

## Review fixes (2026-12-15)

- **New region box and name (migration 254).** A new data region's box is the area's box cut to at most 3.0 by 3.0 degrees centred on the area's centre; its name is generic (`MT bozeman`: the state and the slug), never the company's area name. The Settings button imports the region's own box (`ownRegionBox`), not the union with every area's box.
- **Stale run (server/storm/area-import.ts).** A "running" row that nothing in this process drives is treated as ended only after 10 minutes; a younger one gets 409 `already_running`, so a second press in the gap before the runner registers starts nothing. A concurrent insert stopped by the one-running index also answers 409.
- **Export.** The `area` CSV carries `data_region_name`, `data_region_bbox` and `data_region_time_zone`, so a region made for a new area can be made again from the export alone. A database restore (pg_restore) already holds `data_region`; no code restores from the CSV.
- **Failure to record a result** is logged, not swallowed.
