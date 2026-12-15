## 2026-12-15: A60d, Montana public data per area

Task record: [docs/tasks/A60d.md](../tasks/A60d.md). Branch `claude/a60d-montana-public-data`, PR #263. Brief: [docs/briefs/a60d-montana-public-data.md](../briefs/a60d-montana-public-data.md).

### What changed
- **Migration 220:**
  - The global `data_source` table names each region's parcel and permit sources. Only `us-sd-sioux-falls` may be whole-layer.
  - The store functions take their source line from it, so the Sioux Falls lines are byte-identical. For a named-field source they refuse raw keys outside the field list and write no mailing or contractor columns.
  - `region_key` is the last column of the five City views.
  - New `city_parcel_keys_at` and `city_regions_at`.
  - The City export joins apply to Sioux Falls rows only.
- **Server:**
  - `server/public-sources.ts` holds the Missoula sources, read by named fields:
    - Montana State Library parcels in the region box: OBJECTID, PARCELID, CountyName, AddressLine1, CityStateZip, OwnerName.
    - City of Missoula Roofing permits: OBJECTID, RecordID, B1_PER_TYPE, RecordStatus, RecordStatusDate, ApplicationDate, Address.
  - Refresh and status take an optional `region`. Resume uses the run's region.
  - City reads, the map drawer, the walk list, the canvass phone and the permit lookup keep regions apart. When the region is unknown they read as before.
  - The live City lookup stays Sioux Falls only.
- **Settings → Areas:** an "Area data sources" block for the Owner/Admin, with Refresh and Resume per layer, the credit and the mailing-off note. Words are in en and es.
- **Docs:** `permits-lead-source.md` (Montana sources, licences, open items 6 to 10), `permissions.md`, `data-model.md`, plan row, CURRENT_STATE.

### Decisions
- **Coordinator with the advisor plan gate, 2026-12-15:**
  - Readers are scoped in the same PR, before any Montana row loads.
  - URLs live in code.
  - Whole-layer is enforced in three places: type, runtime and a database check.
  - No domain rule changes, so Missoula roof age stays unknown.
- **"Just do recommended":** the block sits on the Areas pane, not the pixel-gated Data sources pane.
- **Existing tests touched:**
  - `a60a-store-regions.test.ts`: the setup of two runs now uses a Montana-shaped named source, and the expectations are unchanged.
  - `table-guard.test.ts` and `city-no-real-rows.test.ts`: allow-list entries.
  - `tests/e2e/addresses.ts`: the new spec's entry.

### Checks
- Local runs:
  - `npm run typecheck`: clean.
  - `npm test`: 6174 passed.
  - Secrets, constants, licences and words checks: passed.
  - City and area integration files: 314 tests passed.
- A live read of both services (two rows and one full page each, no row stored) returned exactly the named fields, so a real refresh passes the store's field guard.
- CI on PR #263: green at 9e6257f; the final head's run is in the PR.
- Second review fixed Resume for a run left running after a restart, and scoped the walk list and drawer by the request's or building's own region (A60b's `regionFor`).

### Open items for Carson
- **Missoula roof age:** which statuses and dates count. Recommended: "Final" counts, RecordStatusDate is its date, and a Roofing permit tags Roof. Withdrawn: Carson, 2026-12-15: only exactly "Issued" or "Finaled"; "Final" is refused (recommended answer approved; [areas 6 change note](2026-12-15-areas6-missoula-answers.md)). Reversed: Carson, 2026-12-15 (later the same day, relayed by the coordinator): roof age for Missoula also counts the City's "Final": "Final" and "Finaled" count toward roof age, "Issued" is read but does not set roof age, other words stay refused; Sioux Falls unchanged (recommended answer approved; this replaces the "Finaled only" line). Choices made for Carson (the A60d recommendation): such a row is dated by RecordStatusDate and a Roofing row tags Roof. The job permit lookup still maps "Final" to no state ([areas 6b change note](2026-12-15-areas6b-missoula-final-permit.md)).
- **LAWYER:** MCA 2-6-1017 limits commercial use of lists of persons. Mailing stays off for Montana rows until you and counsel answer.
- **Cadastral rebuild:** the layer is rebuilt monthly and its OBJECTIDs may change. A resume across a rebuild can repeat or skip pages until the next full refresh.
- **Dates:** Missoula dates use the UTC−6 rule.
- **Wording:** "City data as of" appears on State Library rows.
- **Design:** the block has no design and is built from the kit.
- **New areas:** only the migration-seeded areas name a data region; an area added in Settings shows no sources yet.
