# Task record: Sample 6, replacement photos for the other eleven cul-de-sac homes

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Render lots 1 to 6 and 8 to 12 of the synthetic cul-de-sac through a full roof replacement (BEFORE, DURING, AFTER), with lot 7's shot list, a per-lot manifest, a headless GPU job and a test that every slot has a file |
| Approved | Carson DeYoung, 2026-12-16, relayed by the coordinator session ("treat each of the houses in the sample neighborhood as a project … you generate all the information you need"); Blender rules 2026-12-15 ("use this repo for using blender": carson14dy/blender-suite at `ac02c0b`, read-only) |
| Files | `scripts/sample-house/culdesac_phases.py`, `gpu_phases_job.sh`, `fit_phase_photos.py`; `fixtures/sample-missoula/culdesac-phases/`; `tests/unit/culdesac-phases.test.ts`; the change note |
| Tier and effort | M (no migration, no product rule, no golden value). Effort: not measured |
| Model | Not written here: this environment keeps model identifiers out of repository files |
| Branch | `claude/sample6-phase-photos`, pull request 316 |

## Checks and defects

| Check | Result |
|---|---|
| Driver, lots 2 and 3, CPU, 160 px, 2 samples | 96 images and both manifests in 77 s |
| Preview, lots 2 and 3, CPU, 640 px, 16 samples, reviewed on contact sheets | 96 images, about 6 s each. Defect found: the dumpster close-up stood too near the dumpster. Fixed by moving the camera back |
| `gpu_phases_job.sh` smoke at `7eaec50` (`SMOKE=1`: all eleven homes, every shot, CPU, 160 px, 2 samples), script fetched from the raw URL at that commit | 517 images, results.zip 3.2 MB and DONE in 5 min 28 s. Measurement files byte-identical to the fixtures. Three views had no clear line of sight: lot 5's dumpster shot (aimed at a point in the air), lot 9's driveway shot (the garage gable stands in front of the aim point), and lot 6's back rig photo (the same pick as main). The first two were fixed and re-checked at 640 px |
| `gpu_phases_job.sh` smoke at `230f710` (same settings) | 517 images, results.zip 3.2 MB and DONE in 4 min 52 s. Measurement files byte-identical. Two notes remain: lot 6's back rig photo (the same pick as main), and lot 9's driveway view. The 640 px render of lot 9's driveway view shows the house clearly; the ray to its aim point meets something that is not the house |
| `fit_phase_photos.py` on that zip (the zip's names checked first: all JPEG or JSON, none absolute or with `..`), then `npx vitest run tests/unit/culdesac-phases.test.ts` | 6 of 6 pass. With one required photo deleted, 2 fail as they should. The smoke photos were then removed, not committed |
| `npm run typecheck` | passes |
| Review (reviewer agent, fresh eyes) | Eight findings, all fixed:<ul><li>**Fitter:** the budget now counts the real manifest bytes.</li><li>**Test:** it names every shot per phase, ties stages to phases, and requires the inspection lines, the five findings and the principal points.</li><li>**Job, start and setup:** it is one function, so it is safe piped into bash. It stops before any install when `DEVICE=gpu` finds no GPU. It pins numpy, shapely and pillow, and uses `uv venv --clear`.</li><li>**Job, finish:** it writes DONE only when the image count equals the manifests'. The driver's last status line says RENDERED.</li></ul> |
| `gpu_phases_job.sh` with `DEVICE=gpu` on a box with no GPU, and with no `ROOFTEC_SHA` | each FAILs at 0 s, before any install |
| `gpu_phases_job.sh` smoke at `ab38eda` (`SMOKE=1`), script fetched from the raw URL at that commit | 517 images, "as the manifests list", results.zip 3.2 MB and DONE in 4 min 49 s; measurements byte-identical |
| `fit_phase_photos.py` on that zip, then the stricter test | 6 of 6 pass. With `lot-03/before/creased-tabs.jpg` deleted, 2 fail. The smoke photos were then removed, not committed |
| Photos per home | Lots 1, 5 and 8: 41. Lots 3, 6, 10 and 12: 47. Lots 2 and 9: 49. Lots 4 and 11: 54 |

**The GPU run.**
- **Command:** `SHA=ab38edad8a5155ffa36b8278be8f9c298fce9ce7; curl -fsSL https://raw.githubusercontent.com/carson14dy/RooftecDraft1/$SHA/scripts/sample-house/gpu_phases_job.sh | ROOFTEC_SHA=$SHA bash`
- **Output:** 517 images at 1200 px and 128 samples.
- **Estimate:** about 35 to 40 GPU-minutes. Sample 1's run did 111 images at 1600 px in about 11 minutes, about 6 s each. 1200 px is about 0.56 of those pixels, plus the photo finishing per image. `LONG_SIDE=1024` would take about 25 to 30 minutes.

**The run, 2026-12-16 (coordinator).**
- At `ab38eda`, on an RTX PRO 6000 with OPTIX: `RENDERED 517/517` in 1,581 s, then DONE.
- results.zip: 73,460,817 bytes, 529 entries, all JPEG or JSON, no absolute or `..` paths.
- Cost: 52.74 credits (51.65 for the render box and 1.09 for the upload box).

| Check, after the run | Result |
|---|---|
| Contact sheets of lots 4, 5, 9, 11, 12 and 1 across the phases | no defect found |
| `fit_phase_photos.py` | 800 px at quality 70: 517 photos, 13.43 MB; the folder is 14.2 MB, against 15 MB |
| `npx vitest run tests/unit/culdesac-phases.test.ts` | 6 of 6 pass |

Exit lines (rev 17): none touched.

## Wall clock, waits and cost

- **Wall clock:** not measured.
- **Provider wait and user wait:** not measured.
- **Cost:** 52.74 credits for the GPU run, rented by the coordinator. Everything else ran on CPU in this session, and nothing else was bought.
