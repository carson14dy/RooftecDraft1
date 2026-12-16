# Task record: Sample 1, the synthetic Missoula cul-de-sac

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Twelve generated homes on a synthetic cul-de-sac laid out like Carson's description, each with a Roof Layer Studio file measured from its own model, a manifest, and aerial, oblique, street and front renders |
| Approved | Carson DeYoung, 2026-12-15, relayed by the coordinator session ("create an entire culdesac of different generated homes of about 12 …") |
| Files | `scripts/sample-house/culdesac.py`; `scripts/sample-house/build_house.py` (library changes only); `fixtures/sample-missoula/culdesac/`; `tests/unit/culdesac.test.ts`; `tests/unit/roof-geometry.ts`; the change note; CURRENT_STATE.md |
| Tier and effort | M (no migration, no product rule, no golden value). Effort: not measured |
| Model | Not written here: this environment keeps model identifiers out of repository files |
| Branch | `claude/sample1-culdesac`, from `claude/sample1-house` (pull request 275) |

## Checks and defects

| Check | Result |
|---|---|
| `build_house.py` after the library changes | Its `sample-house.rooftec.json` and `roof-planes.json` are byte-identical to the fixture |
| Lot 7 against the sample house | The measured block and the gauges are identical (test) |
| Spot check against the closed form | Lot 1 (48 × 28 ft gable at 5/12): plan 51 × 31 = 1,581 sq ft × 1.0833 = 1,712.8 sq ft, measured 1,712.75. Rakes 4 × √(15.5² + 6.46²) = 67.17 ft, measured 67.17 |
| Preview renders, reviewed on contact sheets | Defects found and fixed: front-yard trees in front of the houses; a front camera 20 m out stood across the street, 4 m from a parked car; two bulb driveways overlapped in one plane and rendered black; the street and the bulb shared a plane (black square); the aerial cropped the bulb lots; the oblique view missed the horizon |
| Full render (48 samples, 4 CPU cores) | 15 views. Per view: aerial 66 s (second take), oblique 59 s, street 36 s, each front 22 to 31 s. Total 1.4 MB |
| `npx vitest run tests/unit/culdesac.test.ts tests/unit/sample-house.test.ts` | 10 of 10 pass |
| `npm run typecheck`, `secrets:check`, `licenses:check` | see the pull request |

Exit lines (rev 17): none touched.

## Wall clock, waits and cost

- **Wall clock:** not measured.
- **Provider wait and user wait:** not measured.
- **Cost (part 1):** $0. CPU only; nothing was bought. Part 2's GPU cost is below.

## Part 2: the rig photos (2026-12-15 to 2026-12-16)

Change note: [2026-12-16-sample1-culdesac-photos.md](../changes/2026-12-16-sample1-culdesac-photos.md). Branch `claude/sample1-culdesac-photos`, pull request 295.

| Check | Result |
|---|---|
| `gpu_job.sh` smoke, lots 1 and 7, CPU, 320 px | 21 images, zip and DONE in 64 s |
| GPU run 1 at `2f6f1aa` (coordinator) | Stopped at 131 s with UnboundLocalError `tgt` in Blender-Suite's roof rig. 4.71 credits |
| `gpu_job.sh` smoke, all 12 lots, CPU, 160 px, 2 samples, at `badd99c` | 111 images (96 rig photos, 8 per home), zip (508 KB) and DONE in 110 s |
| GPU run 2 at `badd99c` (coordinator, RTX PRO 6000, OPTIX, 1600 px, 128 samples) | 111 images in about 11 minutes. 22.75 credits |
| Inspection of results.zip | 136 entries, all JPEG or JSON, no paths outside the folder; the measurement files are byte-identical to the fixtures |
| Review of the photos on contact sheets | `lot-09/photos/right.jpg` solid black (camera inside a neighbour's garage); two `back` photos mostly a tree trunk. Fixed with a clear-view check (ray casts); 17 picks changed and were re-rendered on CPU at 1024 px and 128 samples |
| Size | The whole cul-de-sac fixture is under 6 MB, against a 15 MB budget |

Cost: 27.46 credits on the GPU box, rented by the coordinator with Carson's approval. Nothing else was bought.

## Open questions for Carson

1. **The renders are stylized.** Trees are low-poly and the lighting is soft overcast. If the canvass screens need photoreal fronts, a GPU render with more detail is the next step, and that is a cost decision.
