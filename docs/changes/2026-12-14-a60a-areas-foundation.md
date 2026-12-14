## 2026-12-14: A60a, areas foundation

Task record: [docs/tasks/A60a.md](../tasks/A60a.md). Branch `claude/a60a-areas-foundation`, PR #247. Brief: [docs/briefs/a60a-areas-foundation.md](../briefs/a60a-areas-foundation.md).

### What changed
- **Migration 180:** the `area` table (name, state, time zone, map centre and zoom, box, default flag, `rule_set_key`, `data_region_key`) and the global `data_region` list. Every existing company gets "Sioux Falls, SD" (rule set SD) and "Missoula, MT" (rule set unknown, the default).
- **Migration 181:** `area_id` on 14 company tables (`property`, `project`, `photo`, `job_document`, `job_model_file`, `studio_import`, `watched_address`, `territory`, `canvass_event`, `city_refresh_run`, `city_tag_change`, `city_export_upload`, `city_permit_export`, `storm_day_notice_sent`) and `project.rule_set_key`. Existing rows are tagged Sioux Falls, SD. Fill triggers tag new rows; a project pins its area and rule set at create.
- **Migration 182:** `region_key` on the shared stores (`city_permit`, `city_parcel`, `city_source`, `storm_report`, `storm_grid`, `storm_source_check`, `building_index`, `building_source`) and on `city_refresh_run`, with widened keys and region-scoped store writers.
- **Server:** `server/areas.ts` (`GET /api/areas` for every member; create, edit, set default and delete by `area.manage`), writers pass the area and region, new blob keys carry the area, `bootstrap --area`.
- **Settings:** an Areas pane for the Owner and an Admin.
- **Docs:** data model, permissions, plan row, CURRENT_STATE, CLAUDE.md commands.

### Decisions
- Carson, 2026-12-14: a company serves areas, and records are "Tagged by area" (his Missoula move).
- Coordinator with the advisor plan gate, 2026-12-14: index the shared stores by region, not partitions (a new region needs DDL the app role cannot run); shared stores carry `region_key`, not `area_id`, because they have no `company_id` (a deviation from the brief's wording); the backfill rewrites the column, because the repository forbids switching triggers off.
- Reviewer finding, 2026-12-14: no fall-back to the default area. A property with no box and no single state match stays unknown.

### Checks
Filled at the done gate (see the task record).

### Open items for Carson
- The Areas pane has no design; built from kit.
- The Missoula box and zoom are coordinator estimates; Owner/Admin can adjust them in Settings.
- Missoula's `rule_set_key` is unknown (null) until the Montana rule set lane. No Montana legal, tax or notice values were added.
- Later lanes, not started: the map centre, geocoder, lead-sheet defaults and storm box read the area; the clock engine's time zone; the Montana rule set; Montana and Missoula public data sources; document renames.
- For the Montana data lane: the storm, canvass and map readers (`server/storm/routes.ts:48`, `server/canvass/walk-list.ts:37`, `server/map/drawer.ts:48`, `server/map/watched.ts:37`) read `storm_source_check` by source alone, and the `storm_grid`, `building_index` and `city_parcel_at` reads ignore `region_key`. `storm_day_notice_sent` is unique on (company, storm day) without the area. The City functions' `source_line` text names Sioux Falls. All fine with one region; scope them before a second region loads data.
- `inquiry` and `booking_request` carry addresses but are not tagged (they become a property and project when taken up).
- Existing properties and projects are all tagged Sioux Falls, SD. A new property with no location in a box and no matching state stays unknown.
