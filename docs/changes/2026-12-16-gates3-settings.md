## 2026-12-16: gates 3, part A2: lead sources, areas, canvass, watched addresses and view-as no longer stop the Owner

Lane gates 3. Inventory: [docs/tasks/gates3-owner-never-blocked.md](../tasks/gates3-owner-never-blocked.md). It uses the shared block ([docs/spec/acknowledge.md](../spec/acknowledge.md)) and `warning_acknowledged()` (migration 360).

### Why
- Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge".
- Carson, 2026-12-16: "I want that for the entire rooftec app as well. Nothing for the owner should be blocked".
- Carson, 2026-12-16 (relayed by the coordinator): "Keep the exceptions".

### What changed
- **Lead sources** (`server/lead-sources.ts:125` was `not_retirable`): retiring Other warns (`lead_source.retire_other`), then retires it. Migration 362 drops the check that kept Other active. Restoring or renaming it never warns.
- **Areas** (`server/areas.ts`):
  - Changing an in-use area's time zone or state warns (`area.zone_change_moves_job_days`). Jobs keep their area and rule set, and their deadline days follow the area's zone.
  - Deleting an area with records warns with the counts (`area.delete_moves_records`). It then moves every record to the default area and deletes the area in one transaction. Migration 363 adds `area_move_records`: an Owner or Admin only, same company only, with narrow area-only exemptions in the append-only and pin guards. A storm-day notice the default area already has for the same day is kept once, and the warning says so.
  - Deleting the default area warns (`area.delete_default`) and hands the default to the named area, or else the oldest other area.
  - Deleting the only area stays refused and says to add another first (exception 3).
- **Canvass:**
  - Do not knock with no reason warns (`canvass.dnk_without_reason`) and stores the reason as not recorded.
  - Editing a retired territory warns (`canvass.edit_retired_territory`). Leaving out `retired` keeps it retired at its first retired time, and a name already used answers 409 with what to change.
  - Not visited over a recorded door warns (`canvass.not_visited_after_recorded`).

  Migration 364 lets `canvass_event_guard` and `territory_guard` through after Acknowledge. The canvass phone queues the acknowledgement with the write when offline, and a warning at sync is held, never lost. The desktop door drawer does the same.
- **Watched addresses:** stopping a watch that is not on answers success (it was 409 `not_watching`).
- **View as:** writes stay refused while previewing another role, because a write would run under that role (choice made for Carson). The refusal offers "Leave the preview and do this", which ends the preview and repeats the same request once as the Owner (`app/lib/view-as-retry.ts`, `app/kit/LeavePreview.tsx`).

### Functions redefined (other lanes copy from these)
- `territory_guard` (363, then 364) and `canvass_event_guard` (364).
- The append-only and pin guards' area exemptions (363).

### Checks
- `npm run typecheck` clean; unit tests pass.
- Integration (local PostgreSQL 16 + PostGIS): `gates3-settings-warnings`, `owner-finish-lead-sources`, `a60a-areas-api`, `table-guard`, `a42-canvass`, `a42c-canvass-phone`, `mx4-canvass`, `a41-watched` passed.
- A reviewer pass, whose one finding (a retired territory restored by an edit) is fixed.
