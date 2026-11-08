# Task record: MX3 (data), NOAA storm reports and radar hail estimates

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | The data half of MX3 ([map-storm-expansion.md §8](../plan/map-storm-expansion.md#8-sequencing)): storm source adapters, shared storm tables, an import command and a read-only storm API. The map layers and filters come with MX2's screen work |
| Approved | Carson DeYoung, 2026-11-08 ("Build the Rooftec storm and property map") |
| Goal | Hail, wind and tornado reports and radar hail estimates for the Sioux Falls service area, with reported, radar-estimated and missing kept apart, from free NOAA sources, with no account and no native library |
| Session | Claude Code, cloud session: https://claude.ai/code/session_01P7Y4wrvNtPPgs7psNcyfeS |
| Model and effort | Model not written here: this environment keeps model identifiers out of repository files, and the session page shows it. Effort: not measured |
| Branch | claude/stoic-hawking-1533gk, after MX0 (PR 25) |

## What changed

- **`packages/domain/src/storm.ts`** (pure):
  - **Parsing** SPC daily files and the SPC severe weather database:
    - hail in 1/100 in, wind in mph or knots, F-scale;
    - UNK stays unknown;
    - a time before 1200 UTC goes on the next UTC day;
    - CST is UTC−6;
    - a position of 0 is skipped;
    - a row that cannot be read is refused.
  - **Stable keys.**
  - **Only the NWS office code is kept from a comment**, since comments can name people.
  - **MESH cell reading:** −1 is "no estimate computed here", −3 is "outside radar coverage", and 0 is a real zero.
  - **Coarse bins:** none is drawn while WX-1 is unset.
  - **The 24-hour window** of a daily file.
  - **The KFSD outage flag** (2026-06-24 to 06-30).
  - **The W11 words, and the words never to use.**
- **`server/storm/grib2.ts`:** a reader for MRMS GRIB2 (grid 3.0, PNG packing 5.41, no bitmap) in plain TypeScript and Node's zlib.
  - It checks the field is MESH (209/3/34) and refuses anything else.
  - It keeps only the crop.
  - No native library, so no licence question (W9).
- **`server/storm/import.ts`:** fetches each source and stores only what lies in the service area (−97.05 to −96.45, 43.35 to 43.75), recording each source's check:
  - SPC daily files, by day;
  - the SPC database, by year;
  - the MRMS MESH daily maximum ending 12:00 UTC, by day.

  The User-Agent names the app and its address, not a person.
- **`db/migrations/021_storm_data.sql`:** `storm_report`, `storm_grid` and `storm_source_check`.
  - These are shared reference tables: no company id, `select` granted to `rooftec_app` only, and listed in the table guard with their reasons.
  - Checks pin units to kinds, F-scale and state formats, and that the grid's values fill it.
- **`server/storm/routes.ts`** (`storm.read`: Owner/Admin and Estimator; Crew refused):
  - `GET /api/storms/reports`: reports in a box and local-date range, by kind and least hail size;
  - `GET /api/storms/days`: storm days with counts, largest hail and the radar maximum;
  - `GET /api/storms/radar`: one stored grid with its window, outage flag, words and credit;
  - `GET /api/storms/history`: a point's reports within a distance, plus the radar estimates at its cell. Days with no coverage are listed, and the counts of no-estimate, zero and not-stored days come back with them;
  - `GET /api/storms/sources`: each source's freshness.

  SPC's final database replaces the preliminary daily rows for the years it holds.
- **`server/cli.js storms-import`** and `importStorms` in `server/app.ts`.
- **Specs:** `data-model.md` (Storms) and `permissions.md` (`storm.read`).

## Found and fixed while building

1. **Reports counted twice.** The SPC daily files and the SPC database carry the same reports (the real 2025-07-09 night showed both). Now, for every year the database holds, its rows are used and the daily rows are left out. A test pins this.
2. **The −1 code is not "missing data".** In the real 24-hour grids, 2,391 of 2,400 cells read −1 on a calm day and 223 on the storm day: −1 is the radar computing no estimate there. The history lists estimates and no-coverage (−3) days, and only counts −1 days. It never lists them as gaps or as "no hail".
3. **The storm-days list ignored the map box.** It counted a report outside the service area. It now takes the box, defaulting to the service area.
4. **The API returned a float32 widening (34.400001…).** It now rounds to the stored tenth of a millimetre.

## Checks

Local runs used PostgreSQL 16.15 with PostGIS 3.4.2 and Node 24. CI runs the database tests on PostgreSQL 18.

| Check | Result |
|---|---|
| `tests/unit/storm.test.ts` (12) and `tests/unit/grib2.test.ts` (4, synthetic GRIB2 files built in the test through every PNG filter) | Pass |
| `tests/integration/mx3-storms.test.ts` (9): filters, local days, bad input refused, storm days, the radar grid with −1 and −3, a point's history, the database replacing daily rows, roles, every company reading the same rows, and request SQL refused writes (42501) | Pass |
| `tests/integration/table-guard.test.ts` with the three shared tables listed | Pass |
| **Real import**, `storms-import --from 2025-07-09 --to 2025-07-11 --years 2025` against NOAA, in 9.7 s | SPC database 2025: 31 reports in the service area. Daily files: 5 reports on the night of 2025-07-09 (1.00 in hail 5 W Sioux Falls at 00:42 CDT on July 10, 61 mph wind). Three MESH grids of 40 × 60 cells. The grid ending 2025-07-10 12Z peaks at 34.4 mm with 61 cells at or above 1 in, and the history lookup at 43.545, −96.805 returns 34.4 mm that day and −1 on the days either side |
| GRIB2 reader on the real 2025-07-10 file | Peak 34.4 mm at 43.545, −96.805 in about 0.2 s, matching an independent read |
| `npm test`, whole unit suite | 79 files pass, 1 skipped; 1,132 tests pass, 1 todo. Four permission tests that pin the action list were updated to place `storm.read` last, for Owner/Admin and the Estimator and never Crew, with a new test for it |
| `npm run test:integration`, whole database suite (10 min) | 72 files pass, 1 skipped; 767 tests pass. **One fails locally only:** `t14-work-day` test 1 lists grants except those of a role named `rooftec`, CI's database owner. Here the owner is `postgres`, so its own privileges appear. This predates MX3 and passes in CI; not changed here |
| `npm run typecheck` | Pass |

Exit lines: none changes meaning. W11's labels and the R8 print rule hold here because nothing in this task reaches a customer document.

## Limits

- **No schedule yet.** Imports run by command. A daily job (the 12Z MESH file, today's and yesterday's SPC files) waits for the pg-boss queue (CG16, T17) or a timer on the host (T10).
- **Grid history only from 2020-10-14.** Backfilling five years is about 1,850 daily files of 0.1 to 1.5 MB each. None is stored yet beyond the test days. The 2012 to October 2020 gap is disclosed on every history.
- **Not built:** NWS live warnings and SPC outlooks (the adapter boundary is in place). NCEI Storm Events stays out (ledger unresolved). The 2-minute MESH is out (plan: live alerts wait).
- **The hail bins (WX-1) are unset.** No bin is drawn until Carson confirms the proposed 1 in and 2 in edges.

## Time and cost

| Field | Value |
|---|---|
| Wall clock | 16:20 UTC (the GRIB2 proof) to 16:55 UTC, alongside MX0 |
| Provider wait | Not measured |
| User wait | Not measured |
| Cost | Not measured; Carson to fill in from usage |
