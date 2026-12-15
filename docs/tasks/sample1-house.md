# Task record: Sample 1, the synthetic sample house

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Build a synthetic Missoula sample house in Blender, render it with Cycles, and write its roof measurements as a Roof Layer Studio file, so testing never uses a real customer |
| Approved | Carson DeYoung, 2026-12-15 ("I want you to create a sample house in blender using cycles…"), handed to this lane by the coordinator session |
| Goal | The house, its renders and .glb, and a measurements file that imports through the app's importer, with a unit test that checks the imported totals against the model |
| Files | `scripts/sample-house/build_house.py`, `fixtures/sample-missoula/house/` (README, `sample-house.rooftec.json`, `roof-planes.json`, `sample-house.glb`, `renders/`), `tests/unit/sample-house.test.ts`, this record, the change note, CURRENT_STATE.md |
| Tier and effort | M (no migration, no product rule, no golden value). Effort: not measured |
| Model | Not written here: this environment keeps model identifiers out of repository files |
| Branch | `claude/sample1-house`, from main at a4ba1bb |

## Checks and defects

| Check | Result |
|---|---|
| Blender 5.3.1 download | The SHA-256 matched the release's checksum file |
| Measurement against the closed form | The model gives 2,703.57 sq ft, ridge 59.57, hip 94.85, valley 38.04, rake 30.19 and eave 193.00. The closed form from the stated dimensions gives the same values; the "closed form" test checks this to 0.05 ft |
| Defect found and fixed | The first convexity test used the median centre of the neighbouring plane. That centre lies outside the concave front plane, so one valley was counted as a hip (hip 113.87, valley 19.02). The fix tests a point just inside the neighbouring plane, next to the edge |
| Render defects found and fixed by looking at every render | A doubled gable face rendered black. Two coplanar walks overlapped and rendered a black patch. Downspouts stood loose in the yard. Trees blocked the rear view. The vent boots were tilted the wrong way. The valley metal floated past the end of the valley |
| `npx vitest run tests/unit/sample-house.test.ts` | 6 of 6 pass |
| `npm run typecheck` | Pass |
| `npm test` (Node 22.23.5 locally; CI uses 26) | 352 files pass, 1 skipped. 6,355 tests pass, plus 1 expected fail, 5 skipped and 1 todo |
| `npm run secrets:check` | 2,902 files, no credentials found |
| `npm run licenses:check` | Current: 182 production packages, no copyleft |
| `npm run constants:check` | Matches constants.md 0.6 and rules pack 0.1 |
| Size | Renders plus .glb: 572 KB in all. The largest file is `top-down.jpg` at 99 KB |
| blender-master skill `qa_check.py`, run on the built scene after the first commit | It found window, door and vent boxes inside out (a mirrored basis in `opening()`), duplicate deck balusters at the rail corners, coplanar mullion and pane faces, and the flue cap floating 5 cm above its pipe. All four are fixed. Still reported and left as they are: "no UV map" (the .glb has flat colours and no textures by design; the roof has UVs); coplanar end caps where fascia and gutter boards meet at corners, and the deck posts touching the deck (both hidden); the valley metal "floating" (lifted 4 mm above the shingles on purpose). The measurement files were unchanged by these fixes |
| Measurements reproducible | A second Blender run gave byte-identical `sample-house.rooftec.json`, `roof-planes.json` and `sample-house.glb` |

Exit lines (rev 17): none touched. The importer is unchanged, and this adds a fixture and a test.

## Wall clock, waits and cost

- **Wall clock:** not measured.
- **One full render of the eight views:** 4 min 52 s on 4 CPU cores, measured.
- **Provider wait and user wait:** not measured.
- **Cost:** $0. Blender is free, and no paid service was used.

## Part 2: the full roof replacement in photos

Carson widened the task on 2026-12-15, through the coordinator session: "make it a full roof replacement" and "Take images in blender from each angle you will need". Branch `claude/sample1-phases`, stacked on pull request 275. Change note: [2026-12-15-sample1-phases.md](../changes/2026-12-15-sample1-phases.md).

| Check | Result |
|---|---|
| Photo slots | Mapped from `packages/domain/src/photos.ts`, `inspection.ts`, `server/photos.ts` and photo-contract §7 and §7a. The app has upload stages, not named slots; the §7a groups are spec-only |
| Preview render of the 49 phase photos at 12 samples | 7 min 31 s on 4 CPU cores, measured. Reviewing the contact sheets found the west elevation camera inside a tree canopy, faint hail bruises, a faint gutter dent, too-orange rust and two overlapping missing-shingle patches. All five are fixed |
| Full render of all 57 photos at 48 samples | 1,568 s of render time (26 min) on 4 CPU cores, measured from the per-image times. 57 JPEGs, 2.9 MB in all; the largest is 104 KB |
| `npx vitest run tests/unit/sample-house.test.ts tests/unit/studio-intake.test.ts` | 44 of 44 pass, including the manifest test: every stage, inspection line and finding is a real app key, and every file on disk is in the manifest |
| `npm run typecheck`, `secrets:check`, `licenses:check` | Pass |
| Measurements after the phase refactor | Byte-identical `sample-house.rooftec.json` and `roof-planes.json` |
| GPU | None rented. CPU only, well under the coordinator's 2-hour limit |

## Open questions for Carson

1. The bpy script carries GPL-2.0-or-later (it uses Blender's API). The licence list does not name Blender, because its check refuses any GPL entry. Should GPL developer tools that never ship get their own section in THIRD_PARTY_NOTICES.md?
2. The file's suggested waste is the synthetic 10%, because the app's waste factor (QTY-3) is still unset.
3. The model's pitches reach the app through `measure.gauges`, so the app calls them "Field gauge readings". Should the studio format get a model-pitch field?
