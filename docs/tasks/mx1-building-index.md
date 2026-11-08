# Task record: MX1, the shared building index

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | MX1 ([map-storm-expansion.md §8](../plan/map-storm-expansion.md#8-sequencing)): a citywide, source-backed building index apart from every company's leads and projects, with an import, a coverage audit, map tiles, a list and a building's facts. The dots on screen come with MX2 |
| Approved | Carson DeYoung, 2026-11-08 ("a selectable dot for every identifiable residential building") |
| Goal | Every structure FEMA / ORNL USA Structures holds in the service area, with its id, class, size, imagery date and validation; no address, owner or contact; tiles fast enough for a phone at city scale; coverage audited against an independent source |
| Session | Claude Code, cloud session: https://claude.ai/code/session_01P7Y4wrvNtPPgs7psNcyfeS |
| Model and effort | Model not written here: this environment keeps model identifiers out of repository files, and the session page shows it. Effort: not measured |
| Branch | claude/stoic-hawking-1533gk, from main at 238026b (PR 26 merged) |

## What changed

- **`db/migrations/022_building_index.sql`:** `building_index` and `building_source`.
  - Both are shared reference tables: `select` is granted to `rooftec_app` only, and both are in the table guard.
  - `building_index` has a stored residential flag, a Web Mercator point for tiles with a partial GiST index on live rows, a footprint index, and `gone_at` for structures a later import no longer finds.
- **`server/buildings/import.ts`:** pages through the USA Structures service for the service-area box, 2,000 rows a request, in OBJECTID order, asking only for named fields. It never asks for `PROP_ADDR`, `PROP_CITY`, `PROP_ST`, `PROP_ZIP` or `PROP_CNTY` (the City's addresses via the NAD), the population estimates or `REMARKS`. Footprints are made valid and stored as multipolygons. It reads and refuses as follows:
  - a feature without a UUID or a position is refused;
  - a UUID in Esri's braces is the same id;
  - a missing coordinate is refused and never read as 0.
- **`server/buildings/routes.ts`** (`property.read`: Owner/Admin and Estimator; Crew refused):
  - `GET /api/buildings/tiles/:z/:x/:y`: Mapbox Vector Tiles from PostGIS.
    - Zooms 10 to 13 count the buildings into clusters, with all and residential counts, on a 32 × 32 grid per tile.
    - Zooms 14 to 16 give one point per building, with its id, residential flag and use.
    - Below zoom 10 the tile is empty. Tiles are cached privately for an hour.
  - `GET /api/buildings?west&south&east&north[&all=1]`: the residential buildings in a box, nearest the centre first, up to 300, with the total.
  - `GET /api/buildings/:id`: the source's facts in words, the footprint, and the caller's own properties inside the footprint or within 15 m. Row-level security keeps every other company's out.
  - `GET /api/buildings-source`: the release, the counts and the credit.
- **`packages/domain/src/buildings.ts`:** the words:
  - a dot is not a lead or a damage report;
  - no address yet;
  - the index is incomplete;
  - the footprint is not a roof outline;
  - the class is the source's, with how it was checked;
  - a footprint size is not roof area.
- **`server/api.ts`:** a `binaryRoute` beside `route` for answers in bytes, authorized and run in the caller's tenant context.
- **`server/cli.js buildings-import --release "…"`.**
- **Specs:** `data-model.md` (Buildings) and `permissions.md`.

## The real import (2026-11-08, 17:00 UTC)

`importStructures` read the service area (−97.05 to −96.45, 43.35 to 43.75) from the USA Structures service, Phase 3, data current to 2026-09-13. A scratch database was used; nothing was stored in git.

| Measure | Value |
|---|---|
| Structures read and stored | **103,437**, none refused, 103,437 distinct ids |
| Residential | **90,313** |
| Without a footprint | 0 |
| Table size with indexes | 124 MB |
| Time | 300 s (52 pages) |
| First run, before the brace fix | 98,142 stored and 5,295 refused: their UUIDs were written `{…}`. All were ordinary buildings, now read |

## Coverage audit against Microsoft's footprints

The independent reference was Microsoft Global ML Building Footprints, release 2026-08-13 (CDLA-Permissive-2.0). Four quadkey files totalling 15 MB were read; 97,286 footprints have their centre in the service area. The audit used the Sioux Falls city box (−96.85 to −96.60, 43.46 to 43.62). A building "matches" when the two footprints intersect.

| Measure | Value |
|---|---|
| USA Structures in the box | 71,876, of which **62,939 residential**: 55,306 single family, 4,015 multi-family, 1,921 manufactured homes, 1,472 unclassified, 107 nursing homes, 104 temporary lodging, 14 dormitories |
| Microsoft footprints in the box | 69,929 |
| USA Structures matched by a Microsoft footprint | 62,983 of 71,876 (87.6%); residential 56,126 of 62,939 (**89.2%**) |
| Residential with no Microsoft footprint | **6,813 (10.8%)**: candidates to check, not errors. Microsoft's imagery dates are not given per building; USA Structures' are mostly 2025-05-03 |
| Microsoft footprints with no USA Structures building | 3,108, of which **816 over 60 m²**: possible buildings missing from the index, or not buildings at all. Under 60 m² they are mostly sheds and garages, which USA Structures leaves out (one residential footprint under 400 sq ft in the box) |
| Duplicate USA Structures records (two footprints overlapping over half the smaller) | **0** |
| How USA Structures checked the class | Manual 70,102, Automated 1,774 |
| Imagery dates | 2025-05-03: 70,102; 2019-07-18: 981; 2014-09-26: 354 |

**What this means:** about nine in ten residential dots are confirmed by an independent footprint. The layer stays labelled incomplete. Buildings put up after the source imagery (May 2025 for most) and buildings the source missed are not dots. The manual pin and the address search stay as the fallback.

## Checks

Local runs used PostgreSQL 16.15 with PostGIS 3.4.2 and Node 24. CI runs the database tests on PostgreSQL 18.

| Check | Result |
|---|---|
| `tests/unit/buildings.test.ts` (10) | Pass. It found a real bug before the fix: a missing latitude was read as 0, placing a building on the equator. Now refused |
| `tests/integration/mx1-buildings.test.ts` (9): points at zoom 14 with id, flag and use; clusters with all and residential counts; nothing below zoom 10; a bad tile refused; the list; a building's facts and words with no address; each company seeing only its own property at a building; roles; request SQL refused writes (42501); and the city-scale run | Pass |
| City scale: 100,000 synthetic buildings over 0.4° × 0.3° | z10 cluster tile 95 ms, z12 26 ms, z14 point tile 11 ms, z16 7 ms, the list over 0.02° 11 ms. Every building is counted once across the zoom-10 tiles, with at most 32 × 32 clusters a tile |
| Table guard with the two new tables | Pass |
| `npm run typecheck`; `npm test` (whole unit suite) | Pass; 80 files pass, 1 skipped; 1,143 tests pass, 1 todo |
| `npm run test:integration`, whole database suite (10 min 41 s) | 73 files pass, 1 skipped; 777 tests pass. One fails locally only: `t14-work-day` test 1 hard-codes CI's owner role `rooftec`, where the owner here is `postgres`. It predates MX work and passes in CI |
| Secret scan, licence and constants checks | Pass |

Exit lines: none changes meaning. Invariant 1 (company isolation) holds: the index is shared, and a company's own properties stay under row-level security.

## Limits

- **No address on a dot.** It comes from a cleared source (the City's answer) or from the contractor at create time.
- **No schedule.** The import runs by command. FEMA publishes USA Structures by phase; the release is named on each run.
- **Occupancy is the source's.** It was assigned partly from a commercial parcel overlay and is shown as "source's class".
- **The audit is a snapshot.** It is recorded here, not stored in the app. It can be repeated with the queries in this record's history (scratch database, Microsoft quadkeys 021332121, 021332123, 021332130 and 021332132).

## Time and cost

| Field | Value |
|---|---|
| Wall clock | 16:42 UTC (first service query) to 17:15 UTC, beside MX3's pull request |
| Provider wait | Not measured |
| User wait | Not measured |
| Cost | Not measured; Carson to fill in from usage |
