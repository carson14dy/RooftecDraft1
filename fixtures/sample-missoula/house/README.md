# Synthetic sample house (Missoula), not a real property

This is a **synthetic sample house, not a real property.** It is a made-up western-Montana ranch, built in Blender so testing never needs a real customer's roof (Carson, 2026-12-15). It has no address, owner or location: the sample job data (sample 2) gives the job its synthetic Missoula address and imports the measurements file below.

## Files

| File | What it is |
|---|---|
| `sample-house.rooftec.json` | The roof measurements as a Roof Layer Studio project file (format version 1, [format note](../../../docs/reference/roof-layer-studio-format.md)). It imports through Import from Roof Layer Studio. |
| `roof-planes.json` | Each roof plane's corners (metres), pitch and area, and every roof line with its kind and length. The unit test recomputes the totals from this file. |
| `sample-house.glb` | The house as a 3D model (house only: no yard or trees). Plain colours, and the roof surface has no thickness, so its area equals the measured area. |
| `renders/` | Cycles renders: `front-3q.jpg`, `rear-3q.jpg` and `top-down.jpg`, plus inspection-style close-ups (`closeup-shingles.jpg`, `closeup-valley.jpg`, `closeup-vent.jpg`, `closeup-gutter.jpg`, `closeup-hip-ridge.jpg`). |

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
- `--only front-3q` renders one view.

A full run takes about 5 minutes on 4 CPU cores. The renders are not bit-for-bit reproducible across machines; the measurements are.

Checked by [tests/unit/sample-house.test.ts](../../../tests/unit/sample-house.test.ts).
