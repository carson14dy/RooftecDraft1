## 2026-12-15: Sample 1, the synthetic Missoula cul-de-sac (twelve generated homes)

Task record: [docs/tasks/sample1-culdesac.md](../tasks/sample1-culdesac.md). Branch `claude/sample1-culdesac`, stacked on pull request 275.

Carson, 2026-12-15, relayed by the coordinator session: "i want you to create an entire culdesac of different generated homes of about 12 in a neighborhood size and shape like the picture. of your own generated homes". His aerial photo of a real cul-de-sac was described in words only. The photo is not in git, and nothing in it is copied.

### What changed
- **`scripts/sample-house/culdesac.py`** (bpy, GPL-2.0-or-later, run by Blender 5.3.1 as a separate program; W9) imports `build_house.py` as a library and builds:
  - **A main avenue:** two lanes, a double yellow line, curbs and sidewalks.
  - **The street:** 135 m north from the avenue to a 30 m turnaround bulb.
  - **Twelve lots:** four on each side (24 × 36 m, about 0.21 acre) and four fanned around the bulb.
  - **The homes,** each generated from a fixed table: ranches, split-levels, a raised ranch and two-storeys. Each has a hip or gable main roof, at 4/12 to 8/12, some with a front garage gable that meets the main roof in two valleys. Garages are on the left or the right, colours vary, and roofs are new, good, aged or worn, including an old terracotta one.
  - **Yards and setting:** driveways, front walks, wood or chain-link back fences, shade trees and a few conifers, cars, a gravel path behind the east lots, and mountains on every side.
- **Lot 7** is the sample house from `build_house.py`, unchanged in shape, shown with a worn roof. Its measurements equal `fixtures/sample-missoula/house/`.
- **Measurement.** Every roof is measured from its own built mesh with the same `measure_roof` and written as `lot-NN/house.rooftec.json`. Each lot also gets `roof-planes.json`, a `house.glb` and a `front.jpg`.
- **`manifest.json`** gives each lot's number, style, storeys, roof shape, pitch, colour and condition (for the canvass sample), garage, scene position and facing, and its measured totals and file paths.
- **Renders:** a straight-down aerial, a low oblique aerial, a street-level view into the bulb, and a front photo of each home. The whole cul-de-sac fixture is 1.4 MB, against a 15 MB budget.
- **`build_house.py`** (backward compatible: its own outputs are byte-identical):
  - `main()` now runs only when the file is run as a script, so it can be imported as a library (for this lane and sample 3);
  - `measure_roof` takes the plane list;
  - `write_measurements` takes the name, file stem, id and script.
- **Tests.** `tests/unit/culdesac.test.ts` checks that:
  - every lot's file imports through `parseStudioExport`;
  - its totals match the roof recomputed from its plane outlines (to within an inch) and the roof mesh in its .glb;
  - a 0 line imports as unknown;
  - lot 7 equals the sample house;
  - the twelve homes are distinct;
  - every listed photo exists;
  - no file holds an address;
  - the set stays inside its size budget.

  `tests/unit/roof-geometry.ts` holds the shared recomputation.

### After pull request 279 merged
- `build_house.py` now has #279's phase-aware version, with the library changes re-applied on top.
- `culdesac.py` builds lot 7 through #279's functions (`build_roof` with a material list, `build_roof_trim`, `caps_and_valleys`, `boots_and_flashing`). Lot 7 shows the sample's "before" details: rusty boots and box vents, and old caps.
- Every measurement file is byte-identical, and the renders are re-rendered.
- A compiled `__pycache__` file that slipped into the first commit is removed, and `.gitignore` now ignores Python bytecode.

### Choices made ("just do recommended")
1. The homes come from a fixed table in the script rather than a random draw, so each style, roof shape and condition the canvass sample needs is present and stays put.
2. Two-storey homes have their garage inside the main footprint. A one-storey garage wing would meet a two-storey wall instead of the roof, which needs flashing this model does not draw.
3. The sample house is shown with a worn roof, because its replacement is the sample job.

### Checks
See the task record.
