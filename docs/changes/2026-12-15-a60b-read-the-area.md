## 2026-12-15: A60b, the app reads the area

Task record: [docs/tasks/A60b.md](../tasks/A60b.md). Brief: [docs/briefs/a60b-read-the-area.md](../briefs/a60b-read-the-area.md). Part 1 is PR #256 (`claude/a60b-read-the-area`, merged). Part 2 is PR #257 (`claude/a60b-storm-regions`), with part 1's end-to-end test and these records.

### What changed
- **Current area:** it is the company's default area, or the area the viewer picked on the map (kept in that browser). A company with no areas keeps the Sioux Falls values.
- **Map:** it opens on the current area. The switcher shows when the company has two or more areas.
- **Address search:** `?area=`. A Sioux Falls area, or no area, searches as before. Any other area asks only the Census Geocoder, adds the area's city and state, and drops a match outside the area's box. It costs nothing.
- **New lead:**
  - a Census match keeps its own city and state;
  - a typed address takes the area's city and state;
  - the "Lead from" line names the area;
  - the property's area is found by its point, then its state, then the chosen area, and never the default area.
- **Storm import (part 2):** it covers each data region that an area names, in a box that also holds those areas' boxes, and a file is fetched once. While a company has no areas, it keeps Sioux Falls. The regions are read by the owner login, which already reads every company.
- **Storm readers (part 2):** the layers, history, sources, walk list, building drawer and watched ring read only the current area's region. An area with no region reads "unavailable".
- **Storm-day notice (part 2):** sent once per area and day. Migration 200 changes the key to `unique nulls not distinct (company_id, area_id, storm_day)`.

### Decisions
- Carson, 2026-12-14: Missoula first; keep Sioux Falls; build for the Owner.
- Coordinator ("just do recommended"), 2026-12-14:
  - the current area is the default area, with a per-browser switch on the map;
  - a Sioux Falls area behaves exactly as no area, which is the hard limit;
  - the chosen area tags a lead only when the point and the state do not decide;
  - storm boxes come from `data_region` and the areas' boxes;
  - the readers' Sioux Falls fallback applies only to a company with no areas.

### Checks
- Part 1 CI (PR #256): every job green on its final head, database shards included.
- Part 2 CI (PR #257): every job green on `0b88ae7`. The logs show the new end-to-end test and the four new database test files ran and passed.
- Local, both parts: typecheck, unit tests (6149 passed on part 2), secrets, constants, licences and words checks passed. The database tests run in CI.

### Open items for Carson
- For A60d, first: the permit lookup asks the City of Sioux Falls layer and defaults the authority to "City of Sioux Falls" for any job. `city_parcel_at` and the City `source_line` text are Sioux Falls only, and so is the map pack's town fallback.
- Missoula storm layers are empty until the storm import is run once.
- Do not deploy before A60c's unknown gate: until then, a Missoula job would follow South Dakota clocks.
- The area switcher has no design.
- An area added in Settings has no storm data until it has a data region.
- The storm supersede cutoff is midnight Central for every region (A60c).
- The Census results for rural Missoula County have not been tried live.
