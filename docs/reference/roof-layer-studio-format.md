# Roof Layer Studio project file (format version 1)

Shape only; every value below is synthetic. Read on 2026-12-10 from `carson14dy/blender-skills`, branch `claude/missoula-project`, `handoffs/studio-lab/site/js/project-file.js` (`buildProject`, `parseProject`), `quote.js` (`toQuantities`) and `layers.js` (`quantities()`). Reader: `packages/domain/src/studio-intake.ts`. Fixtures: `fixtures/studio/`.

```json
{
  "format": "rooftec-studio-project",
  "version": 1,
  "name": "Synthetic test roof",
  "savedAt": "2026-12-10T15:30:00.000Z",
  "measured": { "areaSqft": 2412.6, "eaveFt": 120.5, "rakeFt": 84.25, "ridgeFt": 40.4, "hipFt": 0, "valleyFt": 18.75 },
  "waste": { "pct": 12.5, "source": "suggested" },
  "house": { "source": "glb", "fileName": "synthetic-roof.glb", "units": "m" },
  "measure": { "tier": "field-confirmed", "gauges": { "plane-a": 6 } },
  "priceSnapshot": { "savedOn": "2026-12-01", "totals": { "store-a": { "amount": 5432.1, "status": "complete" } } },
  "job": { "location": null, "lat": null, "lon": null }
}
```

- `measured` is flat, in feet and square feet, rounded to 2 decimals. It also holds `squares`, `iceSqft`, `iceRows`, `ventFt`, `nailCount`, `deckRepairSheets`, `category`.
- **0 means unmeasured in the studio** (`toQuantities`), so a measured 0 cannot be told from a missing line.
- `house.source` is `"preset"` (with `presetId` and an illustrative `pitch`, x/12) or `"glb"` (a model of a real roof). Preset-house numbers are illustrative: they describe a sample house.
- `measure` is optional (absent on some branches); `jobtools` may appear. Unknown extra keys are ignored. Store ids and product ids are opaque strings.
- `job.location`, `lat` and `lon` are a real address in a real file. Never log them, commit them or put them in a fixture.

## Draft 1 imports

- Whole-roof area (rounded to whole sq ft) and eave, rake, ridge, hip and valley (feet to whole inches). 0, null, missing, negative or non-number is unknown (value null); a 0 keeps `studioZero`.
- Waste percentage and pitch, as reference-only lines. Pitch is the preset house pitch (illustrative) or the most common field gauge.
- `measure.tier` (default "desk"), `savedAt`, `name`.
- The estimate: `priceSnapshot.savedOn` and each store's total in cents (unknown stays null), internal reference only.

## Draft 1 ignores

`squares`, ice, vent, nails, deck repair, category, `sources`, `items`, product selections, per-plane data, `tapes`, `entries`, `validationLog`, and all of `job`. The raw file keeps them.

# Pipeline detail.json (measured model)

The measured model's per-house file, `houses/<slug>/detail.json`, read from `carson14dy/blender-suite@ac02c0b`, `property-model-pipeline/scripts/studio/package_house.py` (`detail_json`, `verified_block`, `sigma_block`). Only the shape is matched; no code is copied. It has no format or version key at that commit: Rooftec recognises it by a string `modelFrame`, an object `verified` and either an array `facets` or no `facets` key (the site variant below), and records it as format `property-model-pipeline-detail`, version 1. A `version` or `formatVersion` other than 1 is refused.

```json
{
  "label": "Synthetic test roof",
  "generated": "2026-12-10T09:15",
  "modelFrame": "synthetic-local-frame",
  "sources": ["synthetic LiDAR"],
  "caveats": ["Synthetic example"],
  "verified": { "areaM2": 224.1, "areaFt2": 2412.2, "eaveM": 36.7, "hipM": 0, "stepFlashingM": 3.2, "wasteSuggestedPct": 12 },
  "sigma": { "areaM2": 2.5, "eaveM": 0.4 },
  "facets": [{ "rise": 6 }]
}
```

- Lengths are metres (`<x>M`); Rooftec stores whole inches. `areaFt2` becomes whole sq ft. The pipeline writes 0 for a line it lacks, so 0 is unknown (kept as `studioZero`).
- `sigma` (metres, present only where above 0) becomes each line's `uncertainty` in the line's unit (area times 10.7639 for sq ft; metres / 0.0254 for inches).
- Imported: `roof_area`, `eave`, `rake`, `ridge`, `hip`, `valley`; reference-only `step_flashing`, `headwall`, `drip_edge`, `waste_pct` (`wasteSuggestedPct`), `pitch` (most common `facets[].rise`); `label` (name), `generated` (saved), `sources` and `caveats` (notes, each up to 300 characters, at most 20). All lines are draft; tier is "measured model".
- Ignored: `cardRows`, media, pdf, review, extras and everything else.
- **Null means unmeasured** (Carson, 2026-12-10): the studio side is to write an unmeasured line as `null` instead of 0. A `null` (or missing) `verified` line reads as plain unknown: value null, no `studioZero`, no note. A 0 keeps `studioZero` and its note; a negative or non-number still gets the "unusable" note.

## Site variant (studio-lab site detail.json)

The studio-lab site writes the same file with a different shape (shape only; the synthetic copy is `fixtures/studio/synthetic-detail-site.json`):

```json
{
  "address": "Synthetic address (made up)",
  "modelFrame": "synthetic-local-frame",
  "verified": { "areaM2": 200, "eaveM": 30.48, "rakeM": 20.32, "ridgeM": 10.16, "hipM": 0, "valleyM": null, "stepFlashingM": 2.54, "headwallM": 1.27, "dripEdgeM": 5.08 },
  "sigma": { "areaM2": 2, "eaveM": 0.254 },
  "pitch": { "main": "5.95/12 ± 0.05", "garage": "5.9/12 ± 0.15" },
  "wasteSuggestedPct": 12,
  "sources": ["synthetic LiDAR"],
  "review": "Synthetic example"
}
```

- No `facets` array and no `areaFt2` (area comes from `areaM2`, times 10.7639). `sigma` has no `hipM`.
- `wasteSuggestedPct` is top level; `verified.wasteSuggestedPct` wins when both exist.
- `pitch` is text by roof name. A trailing `± x` or `+/- x` is dropped, the rest is read by `packages/domain/src/studio-pitch.ts` (a TypeScript copy of Blender-Suite `property-model-pipeline/propmodel/units.py` `parse_pitch` at `ac02c0b04daa8698e44712b9004dada4b8224325b`; first-party code, Carson 2026-12-10) and converted to rise per 12. The `main` entry is used when present, otherwise the most common then greatest. Text that cannot be read is skipped; a value above 24/12 is out of range. Pitch stays reference-only.
- `address` is a real address in a real file. It is never read, logged or put in a fixture. `review` is ignored.
