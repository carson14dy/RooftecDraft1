## 2026-12-15: Sample 1, part 2: the full roof replacement in photos

Task record: [docs/tasks/sample1-house.md](../tasks/sample1-house.md) (part 2). Branch `claude/sample1-phases`, stacked on part 1 (pull request 275).

Carson widened the task on 2026-12-15 (relayed by the coordinator session): "generate all of information the app will need for each step and test it from start to finish … Take images in blender from each angle you will need and make it a full roof replacement". The coordinator's brief asks for:
- before, during and after phases of the same house;
- every view the app's photo steps ask for;
- a manifest, so sample 2 can attach each photo to the right step;
- CPU rendering only, with nothing bought.

### What changed
- **`scripts/sample-house/build_house.py`:**
  - **Before:** worn shingles with hail bruises and granule loss; three missing shingles with felt showing; two creased tabs; a ridge cap lifted by wind; rusted box vents and pipe flashing; worn valley metal; a dented front gutter.
  - **During:** the back slope torn off to the OSB deck, with two rotted sheets replaced; ice and water shield 3 ft up every eave and down both valleys; synthetic underlayment; new drip edge on every eave and rake; the front slope half re-shingled from the eave up. On site: a 20-yard dumpster on boards in the drive, tarps over the shrubs and along the foundation, a ladder, and shingle bundles staged near the ridge.
  - **After:** new shingles, ridge and hip caps, a ridge vent on the main ridge (the box vents are gone), new pipe boots and flue flashing, new valley metal and drip edge, and a clean yard. The eight part-1 views now show this finished state.
  - `--views all|base|phases` picks what to render. The roof measurements are byte-identical to part 1.
  - One tree moved off the west elevation's sightline and one off the east's.
- **`fixtures/sample-missoula/house/renders/before|during|after/`:** 49 new photos.
- **`renders/manifest.json`:** an entry for each of the 57 photos. Each entry gives:
  - `phase` and `shot`;
  - `stage`, one of the app's upload stages: `inspection`, `before_work`, `decking_repairs`, `underlayment_flashing` or `finished_cleanup`;
  - `group`: the photo-contract §7a section, `side:*`, `roof-section:<plane>`, `accessory:*` or `drone:*`;
  - `inspectionLine` and `finding`, keys from `packages/domain/src/inspection.ts`, where the photo shows one;
  - `description`, `file`, size, and `captureDay` (days after the first visit: 0, 1 or 2).
- **`tests/unit/sample-house.test.ts`:**
  - every manifest stage, inspection line and finding is a real app key;
  - each of the four required closeout stages has photos;
  - every roof section is photographed from above, before and after;
  - every side of the house is photographed at least twice;
  - every image on disk is in the manifest, and the manifest lists no file twice;
  - every image is under 400 KB and the whole set under 5 MB.

### How the shots map to the app
| Phase | Stage | Shots |
|---|---|---|
| Before | `before_work` | 4 sides, 4 drone angles, drone straight down |
| Before | `inspection` | 6 roof sections from above, and damage close-ups: hail, missing, creased, lifted cap, rusted vent, pipe flashing, valley, gutter dent; plus driveway access |
| During | `decking_repairs` | Drone straight down, the front from the street, dumpster and yard protection, the torn-off back slope, replaced deck sheets |
| During | `underlayment_flashing` | Ice and water at the eave and in the valley, drip edge, underlayment on the west hip, shingles going on the front |
| After | `finished_cleanup` | 4 sides, 4 drone angles, 6 roof sections, ridge vent, plus the 8 base views (walk-around front and back, straight down, shingles, valley, pipe boot, gutter and drip edge, hip and ridge caps) |

### Findings about the app (no code changed here)
- The app has no named per-photo slots. A photo carries one upload stage (`server/photos.ts`).
- The §7a groups (roof sections, accessories, sides, drone shots) are confirmed in the spec, but nothing in the code implements them yet (photo-contract open item 5). The manifest's `group` is written ahead of that work.
- Photos may link to inspection lines and findings.
- `capturedAt` is supplied by the client, and the server reads no EXIF or GPS. Rendered JPEGs therefore upload like phone photos, and sample 2 sets their capture times from `captureDay`.
- No app bug was found while matching the slots.

### Not done
- **The house number:** the house-front photos carry no house number, because sample 2 owns the address.
- **Change order and warranty:** the app has no photo stage for either. Change orders take a signed-form photo (`field_form_photo`), which is a document, not a roof photo.

### Checks
See the task record (part 2).
