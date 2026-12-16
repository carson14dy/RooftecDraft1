# Synthetic Missoula sample data

**Everything in this folder is synthetic: no real property, owner, address or customer.** It exists so the app can be tested end to end without a real customer's job (Carson, 2026-12-15).

| Folder | What it is |
|---|---|
| [house/](house/README.md) | **The sample house:**<ul><li>a made-up ranch, measured from its Blender model, as a Roof Layer Studio file;</li><li>its renders;</li><li>its full roof replacement in photos (before, during, after), with a manifest of app photo stages.</li></ul> |
| [culdesac/](culdesac/README.md) | **Twelve generated homes on a made-up cul-de-sac** (lot 7 is the sample house):<ul><li>each roof measured from its own model;</li><li>a front photo and eight rig photos per home;</li><li>aerial, oblique and street views.</li></ul> |

## Tools and pins

All of these run as separate programs; none ships in the app (W9).

| Tool | Version | Used for |
|---|---|---|
| Blender | 5.3.1 (official Linux x64 build), or the `bpy` 5.3.0 module on Python 3.13 | `scripts/sample-house/build_house.py` and `culdesac.py` |
| carson14dy/blender-suite (virtual-homes) | commit `ac02c0b0daa8698e44712b9004dada4b8224325b`, read-only and unchanged | The cul-de-sac photo rigs and photo finishing, through `scripts/sample-house/culdesac_photos.py` |

The GPU render job is [scripts/sample-house/gpu_job.sh](../../scripts/sample-house/gpu_job.sh).
