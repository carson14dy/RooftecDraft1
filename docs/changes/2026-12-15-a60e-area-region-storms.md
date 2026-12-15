## 2026-12-15: A60e part 4, a new area gets a data region; Import storms per area

Task record: [docs/tasks/A60e.md](../tasks/A60e.md). Branch `claude/a60e-area-storms` (stacked on part 1, `claude/a60e-zones`, PR #264). Brief: [docs/briefs/a60e-missoula-follow-ups.md](../briefs/a60e-missoula-follow-ups.md), items 3 and 4.

### What changed
- **Migration 254, the region of a new area.** `assign_area_region()` (security definer; an active Owner/Admin, or the database owner's bootstrap) gives an area its data region on create, and on update while `data_region_key` is null:
  - the existing region whose box holds the area's centre and whose key leads with the area's state (`us-<st>-`), the smallest box when several do (a Missoula area takes `us-mt-missoula`);
  - otherwise a new region `us-<state>-<slug>` (`-2`, `-3` when taken) with the area's time zone, a generic name (the state and the slug, e.g. `MT bozeman`; no company text in the global list) and the area's box cut to at most 3.0° by 3.0° around its centre.
  - `data_region` stays read-only to the app role otherwise. Seeded regions are never touched; an auto-made region's box is not changed when the area's box is edited later, and a set region is never replaced by an update.
- **Settings → Areas, Area data sources.** An area whose region has no public-data source says "No data sources yet for this area"; an area with no region says it has no data region yet. English and Spanish through the words files.
- **Migration 255 and `server/storm/area-import.ts`, Import storms.** An "Import storms" button per area (Owner/Admin, `area.manage`; nothing widened). `POST /api/areas/:id/storm-import` answers 202 and imports that area's region in the server process after the answer, like the City refresh; `GET` reads the region's last run.
  - Run row `storm_import_run` (company table, forced RLS, audit, never deleted): who started it, day range, sources, counts, failure.
  - A second press while one runs: 409 `already_running`. A running row that nothing in the process drives is treated as ended only after 10 minutes.
  - Range: the last 30 whole days in the area's zone, ending yesterday; `days` 1 to 90; no years option. Sources: SPC daily reports and MRMS MESH (free NOAA data). The region's own box only. Storm-day notices off.
  - No timer and no queue schedule: a person presses the button. `node server/cli.js storms-import` is unchanged.
- **Export.** The `area` CSV carries its region's name, box and zone; `storm_import_run` is exported. A restore is `pg_restore` of the whole database, which holds `data_region`.

### Decisions
- "Just do recommended" (Carson): a new area's region is derived from its state and box (the brief's recommended option), not chosen by the Owner from a list.
- Coordinator after review, 2026-12-15: the 3° cap, the generic region name and the 10-minute stale rule (a tenant's box or text must not shape a shared region beyond its own place).
- Existing tests touched: `tests/integration/a60a-areas-api.test.ts`, one expectation (`dataRegionKey` `null` to `"us-mt-missoula"` for the Missoula area it creates; that is the behaviour asked for); `tests/integration/table-guard.test.ts` lists the new definer function; `tests/e2e/addresses.ts` lists the new spec.

### Checks
- Local: `npm run typecheck` clean; `npm test` 344 files, 6258 tests passed; `words-check` 7917 keys each; `secrets:check` passed.
- Local integration (PostgreSQL 16 + PostGIS): `a60e-area-storms`, `a60a-areas-api`, `table-guard`, `t9-export-restore`, `a60e-region-zone`, `a60b-storm-import`, `a60b-area-create`: 99 of 99. The back-to-back press case failed twice on a shared local cluster with a role password error from parallel runs, and passed alone.
- Local e2e: new `a60e-area-storms` (English and Spanish; the import GET stubbed, the spec fails if any POST goes out) and `a60d-area-sources` passed.
- CI on PR #266: every job green on `11ea2f3`.

### Open items
- A new region has no public-data source until one is added in code (`server/public-sources.ts`) and migration-written (`data_source`); its storms import from the button.
- Each new area may make a new global region (at most 3°×3° each); there is no count limit.
