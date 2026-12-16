## 2026-12-16: Sample 1, cul-de-sac photos with Blender-Suite's photo rigs (GPU render)

Task record: [docs/tasks/sample1-culdesac.md](../tasks/sample1-culdesac.md) (part 2). Branch `claude/sample1-culdesac-photos`, pull request 295.

Carson, 2026-12-15, relayed by the coordinator session: "Keep and add photos", then "render it with a gpu then". Each cul-de-sac home now has eight inspection-style photos taken with his Blender-Suite photo rigs.

### What changed
- **`scripts/sample-house/culdesac_photos.py`:** a thin driver.
  - It builds the cul-de-sac with `culdesac.py` and uses carson14dy/blender-suite at `ac02c0b` (read-only, unchanged) as a library: `vhomes.rigs`, `vhomes.render` and `vhomes.blender_scene`.
  - Each home's ground, on-roof and drone rigs are built from its own measured roof planes.
  - Eight poses per home: front, back, left, right, two on-roof, a drone oblique and the nadir. Each is the best candidate whose view of its own home is clear in the full street, checked by ray casts: rays to the look-at point and the house centre, and for ground photos a fan across the frame.
  - The poses are moved into the street frame and rendered in the full scene.
  - Options: `--render-long-side` renders at another size while the rigs still choose poses at `--long-side`; `--shots` re-renders named photos.
- **`scripts/sample-house/gpu_job.sh`:** the headless GPU-box job.
  - It fetches both repositories at the named refs and makes a Python 3.13 venv with `bpy==5.3.0`.
  - It renders with OPTIX (CUDA as a fallback), writes `logs/status` and a `DONE` or `FAIL` marker, zips the results, and PUTs them to `$PUT_RESULTS`.
  - `SMOKE=1` runs it on CPU; with `LOTS=` empty, it covers all twelve homes.
- **`fixtures/sample-missoula/culdesac/`:**
  - 96 rig photos (`lot-NN/photos/*.jpg`, 1024 px).
  - The aerial, oblique and street views and the twelve fronts, now from the GPU run.
  - In `manifest.json`, each photo's shot, app stage (`inspection`), §7a group, file, intrinsics of the committed image, true pose and where it was rendered.
  - 5.8 MB in all.
- **`fixtures/sample-missoula/README.md`** (new) pins Blender 5.3.1 / `bpy` 5.3.0 and Blender-Suite `ac02c0b`.
- **`tests/unit/culdesac.test.ts`** checks each home's eight photos:
  - every stage is an app key and every group a §7a group;
  - every recorded image size equals the JPEG on disk;
  - every pose is a rotation with t = −R c.

### The GPU run (coordinator, 2026-12-15)
- **The first run**, at `2f6f1aa`, built the scene and stopped after 131 s with `UnboundLocalError: 'tgt'`. It cost 4.71 credits.
  - Cause: Blender-Suite's `vhomes.rigs.roof_rig` (virtual-homes/vhomes/rigs.py, about line 199) leaves its target unset when it draws its "detail" shot for a house with no details and no roof marker.
  - Fix in the driver: every facet gets a point of interest.
- **The second run**, at `badd99c` (after a CPU smoke of all twelve homes: 111 images in 110 s), ran on an NVIDIA RTX PRO 6000 with OPTIX at 1600 px and 128 samples, denoised. It rendered all 111 images in about 11 minutes and cost **22.75 credits**, so **27.46 credits** for both runs. The coordinator rented the box with Carson's approval.
- **Checks on the results.** The zip (22,994,732 bytes) was inspected before use: 136 entries, all JPEG or JSON, no paths outside the folder, and the twelve measurement files byte-identical to the fixtures.
  - The review found `lot-09/photos/right.jpg` solid black (the camera inside a neighbour's garage), and two `back` photos (lots 4 and 9) mostly a tree trunk.
  - The rigs place cameras around a lone house. The clear-view check above was added, which changed 17 of the 96 picks.
  - Those 17 were re-rendered here on CPU (4 cores) at 1024 px and 128 samples, with poses chosen at 1600 px exactly as on the GPU. The manifest says, per photo, which device rendered it.

### For carson14dy/blender-suite (not changed here)
1. **The unset target** (`virtual-homes/vhomes/rigs.py`, `roof_rig`). When the "detail" shot is drawn and the house has no `details` and no roof marker, `tgt` is never set and the run stops with UnboundLocalError. Fall back to the "down" shot (or skip it) when there are no points of interest.
2. **The ground and drone rigs** size their rings from `wings[0]` only. A multi-wing house gets rings sized to its first wing.
3. **`post.finish`** requires `cam["metadata"]` (KeyError without it). It could write the PNG text without metadata.

### Checks
See the task record.
