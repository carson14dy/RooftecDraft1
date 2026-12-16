## 2026-12-16: Sample 6, before / during / after replacement photos for the other eleven cul-de-sac homes

Task record: [docs/tasks/sample6-phase-photos.md](../tasks/sample6-phase-photos.md). Branch `claude/sample6-phase-photos`, pull request 316.

Carson, 2026-12-16, relayed by the coordinator session: "I also want you to treat each of the houses in the sample neighborhood as a project. So they will all be different projects and you generate all the information you need". Sample 2 makes the projects. This lane gives each of the other eleven homes the full replacement photo set lot 7 already has.

### What changed
- **`scripts/sample-house/culdesac_phases.py`** (new) builds the street, checks the measurements, then adds and photographs the phases:
  - **The street.** It rebuilds the street exactly as main has it, into a scratch folder. It stops unless every home's `house.rooftec.json` and `roof-planes.json` are byte-identical to `fixtures/sample-missoula/culdesac`.
  - **Phase objects.** Each home gets three phase collections and five roof material slots, added after measuring with their own random seed, so nothing on main moves. Only the home being photographed is put in a phase.
  - **Before:** storm damage. Hail bruises, missing shingles, creased tabs, a lifted ridge cap, rusted box vents and pipe boots, a dented gutter and a worn valley.
  - **During:**
    - half the back slope torn to the deck, with two new OSB sheets;
    - ice and water shield 3 ft up and in the valleys, synthetic underlayment and new drip edge;
    - shingles part way up the front, with bundles staged;
    - a ladder, tarps, and a roll-off on boards in the drive (that lot's parked car is hidden).
  - **After:** the new roof, with ridge vent, caps, valley metal, boots and drip edge.
  - **Shot list.** Lot 7's list, cut to each home's features: a plain gable has no hip or valley close-up. 517 photos in all, 41 to 54 per home.
  - **Rig cameras.** The sides, the four angled drone views and straight down come from Blender-Suite's virtual-homes rigs, chosen as `culdesac_photos.py` chooses them. They are reused in every phase, so before and after line up.
  - **Other cameras.** Each roof section from above and each close-up is a rig camera of the same device with a look-at pose. A ray-cast check confirms each one sees its subject.
- **`scripts/sample-house/gpu_phases_job.sh`** (new) is the headless GPU job.
  - It is pinned to a full RooftecDraft1 commit id and to Blender-Suite `ac02c0b`.
  - It writes `logs/status` and `logs/DONE` or `logs/FAIL`, and builds `out/results.zip`. `PUT_RESULTS` is optional.
  - `SMOKE=1` runs all eleven homes and every shot on CPU at 160 px and 2 samples.
- **`scripts/sample-house/fit_phase_photos.py`** (new) fits the results into the folder's byte budget. It picks the largest long side and quality that fit, and scales each camera's pixel intrinsics with the image.
- **`fixtures/sample-missoula/culdesac-phases/`** (new) holds the photos, one manifest per home and the index, and a README.
- **`tests/unit/culdesac-phases.test.ts`** (new) checks:
  - each home's measurement files against their sha256 on main, and the manifests' totals against them;
  - that every slot each phase asks for has a file, derived from the home's own planes and roof lines;
  - every stage, group, inspection line and finding key;
  - that every JPEG's size equals its manifest entry;
  - every pose: a rotation, with t = −R c;
  - the 15 MB budget.

### The GPU run (coordinator, 2026-12-16)
- **Run.** At `ab38eda`, on an NVIDIA RTX PRO 6000 with OPTIX, at 1200 px and 128 samples, denoised. The driver logged `RENDERED 517/517` in 1,581 s (about 26 minutes, about 3.1 s per image); the job wrote DONE "517 images".
- **Cost.** 52.74 credits: 51.65 for the render box (it stopped itself when idle after DONE) and 1.09 for a short box that uploaded the zip. The coordinator rented both.
- **Checks on results.zip.** 73,460,817 bytes, with 529 entries: 517 JPEGs and 12 JSON files. Every entry is a JPEG or JSON file, none has an absolute or `..` path, and the counts per home equal the manifests. It was unzipped into its own empty folder.
- **Review.** Contact sheets of lots 4 (during), 11 (before), 12 (after) and 5 (during), plus the coordinator's spot check of lot 3, found no defect.
- **Committed.** `fit_phase_photos.py` chose 800 px at JPEG quality 70: 13.43 MB of photos and 14.2 MB for the whole folder, against a 15 MB budget.

### Recommended picks (Carson's standing "just do recommended")
- **Where the photos live.** A sibling folder, not `culdesac/lot-NN/`, so the cul-de-sac's own 15 MB budget and sample 2's globs are untouched.
- **Roof colours.** The cul-de-sac fixtures show lots 3 and 12 with a `new` roof, so those are the AFTER state, with an old weathered-wood roof before. Every other home is BEFORE, and its new colour is a pick in `NEW_COLOUR`. Open for Carson.
- **Render size.** The GPU job renders at 1200 px; `fit_phase_photos.py` downscales to fit the budget.

### For carson14dy/blender-suite (not changed here)
No new bug was needed around. The three from sample 1 still apply, and this driver keeps sample 1's workarounds:
- a point of interest on every facet, for the roof rig's unset target;
- an empty `metadata` on every camera, for `post.finish`.

### Checks
See the task record.
