# Synthetic cul-de-sac homes through a roof replacement: before, during and after

**These are synthetic sample homes, not real properties.** Eleven homes of the [cul-de-sac](../culdesac/README.md), lots 1 to 6 and 8 to 12, each photographed through a full roof replacement. Lot 7, the sample house, has its own set in [../house/renders](../house/README.md); these follow the same shot list, cut to the features each home has.

Sample 2 makes each home a sample project at its own stage (Carson, 2026-12-16), and can attach these photos to each project's steps.

## The phases

- **Before.** The old roof, storm-damaged:
  - hail bruises and granule loss;
  - two missing shingles on the front slope and one on the back, with felt showing;
  - two creased tabs and a ridge cap lifted by wind;
  - two rusted box vents, rusted pipe boots, a dented front gutter and a worn valley (homes with a garage wing).
- **During**, the next day:
  - Half the back slope is torn off to the OSB deck, with two rotted sheets replaced.
  - The other half is dried in: ice and water shield 3 ft up from the eave (and down the valleys), synthetic underlayment above, and new drip edge on every eave and rake.
  - The front slope has starter and the first courses of new shingles, with bundles staged near the ridge.
  - A roll-off dumpster sits on boards in the drive (that lot's parked car is moved), with tarps over the front shrubs and a ladder at the front corner.
- **After**, the day after: the new roof in the home's new colour, with ridge vent, caps, new valley metal, pipe boots and drip edge, and a clean yard.

**The shot list is lot 7's phase list, cut to each home's features:**
- a plain gable has no hip or valley close-up;
- no home has lot 7's stove flue;
- a home's AFTER set adds straight down and the accessory close-ups (pipe boot, gutter and drip edge, valley, hip and ridge caps).

Lot 7's eight finished-house base views are not repeated: the AFTER sides, drone views and close-ups cover them.

## Files

| File | What it is |
|---|---|
| `manifest.json` | The eleven homes, each with its old and new roof colour, its photo count and its manifest. |
| `lot-NN/manifest.json` | The home's roof shape, planes and measured totals (byte for byte those of `../culdesac/lot-NN/house.rooftec.json`), its colours, and one entry per photo. |
| `lot-NN/{before,during,after}/<shot>.jpg` | The photos. |

**Each photo entry gives:**
- **`phase` and `shot`.**
- **`stage`:** the app's upload stage (`packages/domain/src/photos.ts`).
- **`group`:** the photo-contract §7a slot (`side:`, `roof-section:`, `accessory:`, `drone:`).
- **`inspectionLine` and `finding`:** keys from `packages/domain/src/inspection.ts`, where the photo shows one.
- **`description`:** the caption.
- **`file`, `width`, `height`, and `captureDay`** (days after the first visit: 0, 1, 2).
- **`camera`:** the true pose of the rendered image:
  - world-to-camera `R` and `t`, in OpenCV axes;
  - the camera centre, in the cul-de-sac's scene frame (metres, x east, y north, z up);
  - the intrinsics, in pixels of the committed image;
  - the device, and whether the pose came from a Blender-Suite rig or from a look-at on the roof model.

## Roof colours

The cul-de-sac fixtures show each home as it stands today.
- **Lots 3 and 12** have a `new` roof there, so their fixtures are the AFTER state. Their old roof is weathered wood.
- **Every other home** is shown BEFORE. Its new colour is a recommended pick (`NEW_COLOUR` in the script), open for Carson to change.

## How they are made

[scripts/sample-house/culdesac_phases.py](../../../scripts/sample-house/culdesac_phases.py) works in four steps:
1. It rebuilds the street exactly as main has it.
2. It stops unless every home's measurement files are byte-identical to the fixtures.
3. It adds the phases. Only the home being photographed is put in a phase.
4. It renders with carson14dy/blender-suite's virtual-homes rigs and photo finishing, used read-only at commit `ac02c0b`.

The other scripts:
- [scripts/sample-house/gpu_phases_job.sh](../../../scripts/sample-house/gpu_phases_job.sh) runs it headless on a GPU box, pinned to a commit.
- [scripts/sample-house/fit_phase_photos.py](../../../scripts/sample-house/fit_phase_photos.py) downscales the results to fit the folder's 15 MB budget, scaling each camera's intrinsics with the image.

Checked by [tests/unit/culdesac-phases.test.ts](../../../tests/unit/culdesac-phases.test.ts).
