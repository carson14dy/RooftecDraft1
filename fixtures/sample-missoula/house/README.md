# Synthetic sample house (Missoula), not a real property

This is a **synthetic sample house, not a real property.** It is a made-up western-Montana ranch, built in Blender so testing never needs a real customer's roof (Carson, 2026-12-15). It has no address, owner or location: the sample job data (sample 2) gives the job its synthetic Missoula address and imports the measurements file below.

## Files

| File | What it is |
|---|---|
| `sample-house.rooftec.json` | The roof measurements as a Roof Layer Studio project file (format version 1, [format note](../../../docs/reference/roof-layer-studio-format.md)). It imports through Import from Roof Layer Studio. |
| `roof-planes.json` | Each roof plane's corners (metres), pitch and area, and every roof line with its kind and length. The unit test recomputes the totals from this file. |
| `sample-house.glb` | The house as a 3D model (house only: no yard or trees). Plain colours, and the roof surface has no thickness, so its area equals the measured area. |
| `renders/` | Cycles renders of the finished house: `front-3q.jpg`, `rear-3q.jpg` and `top-down.jpg`, plus inspection-style close-ups (`closeup-shingles.jpg`, `closeup-valley.jpg`, `closeup-vent.jpg`, `closeup-gutter.jpg`, `closeup-hip-ridge.jpg`). |
| `renders/before/`, `during/`, `after/` | The same house through a full roof replacement, one photo per shot the app's photo steps ask for. |
| `renders/manifest.json` | One entry per photo. Each gives the phase and shot, the app's upload stage, the photo-contract §7a group, and, where the photo shows one, an inspection line and finding. Each also gives a description, the file, its size and `captureDay`. Sample 2 attaches each photo to its step from this file. |

## The house

The dimensions are in [scripts/sample-house/build_house.py](../../../scripts/sample-house/build_house.py), and every number below is measured from the model that script builds.

- A 54 × 28 ft single-storey ranch on a 2 ft crawlspace foundation, with 8 ft walls, sage-green lap siding and white trim.
- An attached 24 ft two-car garage projecting 22 ft toward the street, with a 16 × 7 ft door.
- **Roof:**
  - a 7/12 hip roof over the house;
  - a 6/12 front gable over the garage, meeting the main roof in two valleys;
  - 1.5 ft overhangs;
  - laminated asphalt shingles, metal valleys, ridge and hip caps;
  - gutters and downspouts;
  - two plumbing vents, two box vents and a wood-stove flue on the back slope.
- **Yard:** a concrete driveway and walk, a back deck, conifers, and mountains on every side.

## The roof replacement (renders/before, during, after)

- **Before.** A worn roof:
  - hail bruises and granule loss;
  - three missing shingles with felt showing, and two creased tabs;
  - a ridge cap lifted by wind;
  - rusted box vents and pipe flashing, and worn valley metal;
  - a dented front gutter.

  Shots: the four sides, four 45-degree drone views, straight down, each of the six roof sections from above, the damage close-ups and the driveway access.
- **During.**
  - Tear-off: the back slope bare to the OSB deck, with two replaced sheets.
  - Dry-in: ice and water shield 3 ft up each eave and down both valleys, synthetic underlayment and new drip edge.
  - Shingling: the front slope half re-shingled.
  - On site: a dumpster on boards in the drive, tarps over the shrubs and lawn, a ladder, and shingle bundles near the ridge.
- **After.**
  - The new roof: ridge vent, caps, new pipe boots, metal valleys and drip edge.
  - A clean yard.
  - Shots: the four sides, four drone views, each roof section, and the ridge vent. The eight base views above are also the finished state.

The house-front photos carry no house number, because the address belongs to the sample job data.

## Measurements (from the model)

| Line | Value |
|---|---|
| Roof area | 2,703.57 sq ft (27.04 squares) |
| Pitches | 7/12 on the four main planes, 6/12 on the two garage planes |
| Eave | 193.00 ft |
| Rake | 30.19 ft |
| Ridge | 59.57 ft |
| Hip | 94.85 ft |
| Valley | 38.04 ft |
| Suggested waste | 10% |

The suggested waste is the synthetic 10% the other fixtures use. The app's own waste factor (QTY-3) is unset.

The per-plane pitches are written as `measure.gauges`, the only per-plane pitch field the format has. The app therefore shows the pitch as "Field gauge readings: 6 faces", although they come from the model; nobody measured this house in the field.

Ice and water barrier, vents, nails and deck repair are not written, so the importer treats them as unknown. The vent pipes and flue are not cut out of the roof area.

## Rebuilding

The files are built by Blender 5.3.1, run as a separate program; Blender is GPL and nothing of it is in the app (W9).

- Linux x64 tarball from download.blender.org, SHA-256 `32949925325bb85ee4273ea4c05841aa7abad81c5549c1543409f6824bc182fe`.
- The script is the source. No `.blend` file is kept.

```
blender -b --factory-startup -P scripts/sample-house/build_house.py -- --out fixtures/sample-missoula/house
```

- `--samples N` sets the Cycles samples (default 48, denoised).
- `--skip-render` writes only the measurements and the `.glb`.
- `--only front-3q` (or `--only before/side-front`) renders one view.

`--views base` renders only the eight base views, and `--views phases` only the replacement photos. A full run of all 57 photos takes about 30 minutes on 4 CPU cores. The renders are not bit-for-bit reproducible across machines; the measurements are.

Checked by [tests/unit/sample-house.test.ts](../../../tests/unit/sample-house.test.ts).
