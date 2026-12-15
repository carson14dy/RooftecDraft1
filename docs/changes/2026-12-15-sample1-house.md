## 2026-12-15: Sample 1, the synthetic sample house (Blender, Cycles)

Task record: [docs/tasks/sample1-house.md](../tasks/sample1-house.md). Branch `claude/sample1-house`.

Carson, 2026-12-15: "I want you to create a sample house in blender using cycles. And make sample data for everything for testing instead of me using real data for a real customer. But make the address within missoula city limits. and use all information based in missoula."

This lane builds the house and its roof measurements. Sample 2 builds the sample job data, gives it the synthetic Missoula address and imports this lane's measurements file. No address, owner or location is in this lane's files.

### What changed
- **`scripts/sample-house/build_house.py`.**
  - It is a Blender Python (bpy) script, run as `blender -b --factory-startup -P … -- --out fixtures/sample-missoula/house`.
  - It builds a made-up western-Montana ranch from exact dimensions:
    - a 54 x 28 ft house with a 7/12 hip roof;
    - a 24 ft two-car garage projecting 22 ft under a 6/12 front gable, which meets the main roof in two valleys;
    - 1.5 ft overhangs.
  - It measures the roof from the built mesh. Each plane's pitch comes from its normal and its area from the face. Each edge is a ridge, hip or valley (shared by two planes, by convexity and slope) or an eave or rake (one plane, level or sloped).
  - It writes the measurements, renders eight views with Cycles (CPU, 48 samples, denoised, JPEG) and exports the house as a .glb.
- **`fixtures/sample-missoula/house/`:**
  - `sample-house.rooftec.json`: a Roof Layer Studio project file, format version 1. `house.source` is `glb`, so the lines import as draft and confirmable; `measure.tier` is "synthetic model". `job` has no location, and the time zone is America/Denver. Per-plane pitches are in `measure.gauges`, and per-plane areas are in an extra `sample` key, which the importer ignores.
  - `roof-planes.json`: plane corners, pitches and areas, and every roof line.
  - `sample-house.glb`: the house only, in plain colours.
  - `renders/`: front 3/4, rear 3/4 and top-down views, plus five inspection-style close-ups (shingles, valley, vent, gutter, hip and ridge).
  - A README that says "synthetic sample house, not a real property".
- **`tests/unit/sample-house.test.ts`:**
  - imports the file through `parseStudioExport`;
  - checks the imported area and line totals three ways: recomputed from the plane vertices, from the roof mesh inside the .glb, and in closed form from the stated dimensions;
  - checks that the file carries no address, and that each render stays under 400 KB and the whole set under 5 MB.

### Measurements (from the model)
| Line | Value |
|---|---|
| Area | 2,703.57 sq ft (27.04 squares) |
| Pitches | 7/12 (four main planes), 6/12 (two garage planes) |
| Eave | 193.00 ft |
| Rake | 30.19 ft |
| Ridge | 59.57 ft |
| Hip | 94.85 ft |
| Valley | 38.04 ft |
| Suggested waste | 10%, the synthetic value fixtures use (QTY-3 stays unset; a review found an invented 13% rule, now removed) |

### Licence (W9)
- **Blender** is GPL. Blender 5.3.1 (the official Linux x64 build, SHA-256 `32949925…bc182fe`) runs unmodified as a separate program on a developer's machine. It is not in `package.json`, the app image, CI or any client.
- **The script** carries `SPDX-License-Identifier: GPL-2.0-or-later` because it uses Blender's Python API. It lives under `scripts/` and is never imported by the app.
- **The licence list** (`scripts/licenses.mjs`, THIRD_PARTY_NOTICES.md) is unchanged. Its `TOOLS` list fails `licenses:check` on any GPL entry, so Blender is recorded here and in the fixture README instead. Whether to list GPL developer tools in the notices is an open question for Carson.

### Choices made ("just do recommended", Carson)
1. The licence header of the bpy script, listed above.
2. A hip-and-front-gable ranch rather than a dormer. The offset garage gives every line the importer reads (eave, rake, ridge, hip, valley) a value above zero, with no wall-to-roof flashing to model.
3. Ice barrier, vent, nail and deck-repair lines are left out, so they stay unknown. The pipes are not cut out of the roof area.

### Checks
See the task record.
