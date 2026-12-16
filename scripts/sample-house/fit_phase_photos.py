# SPDX-License-Identifier: GPL-2.0-or-later
"""Fit the GPU job's replacement photos (gpu_phases_job.sh, results.zip) into the repository's byte budget.

Synthetic homes only (not real properties). Reads an unzipped results folder (lot-NN/manifest.json and the JPEGs it lists),
picks the largest long side and JPEG quality whose total stays under --budget, and writes the photos and manifests into
fixtures/sample-missoula/culdesac-phases. Each photo's width and height and its camera's pixel intrinsics (fx, fy, cx, cy) are
scaled with the image; the distortion terms are in normalised coordinates and do not change. The poses do not change.

    python3 -I scripts/sample-house/fit_phase_photos.py RESULTS_DIR [--out fixtures/sample-missoula/culdesac-phases] [--budget 14500000]

Needs Python 3 with pillow. Run it with -I and a results folder of its own (an unzipped download is untrusted data).
"""
import argparse
import io
import json
import os
import shutil
import sys

from PIL import Image

SIDES = (1280, 1120, 1024, 960, 900, 840, 800, 760, 720, 680, 640, 600, 560, 520, 480)
QUALITIES = (82, 78, 74, 70, 66, 62)


def encode(img, long_side, quality):
    w, h = img.size
    k = min(1.0, long_side / max(w, h))
    size = (max(1, round(w * k)), max(1, round(h * k)))
    im = img if size == img.size else img.resize(size, Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=quality, optimize=True, progressive=True)
    return buf.getvalue(), size


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("results")
    here = os.path.dirname(os.path.abspath(__file__))
    ap.add_argument("--out", default=os.path.join(os.path.dirname(os.path.dirname(here)), "fixtures", "sample-missoula", "culdesac-phases"))
    ap.add_argument("--budget", type=int, default=14_500_000, help="the largest total size of the photos and manifests, in bytes")
    ap.add_argument("--min-quality", type=int, default=70, help="a smaller long side is preferred to a quality below this")
    a = ap.parse_args(argv)
    src = os.path.abspath(a.results)
    index = json.load(open(os.path.join(src, "manifest.json")))
    lots = []
    for entry in index["lots"]:
        m = json.load(open(os.path.join(src, entry["manifest"])))
        assert m.get("synthetic") is True and entry["manifest"] == f"lot-{m['lot']:02d}/manifest.json", entry
        lots.append(m)
    photos = [(m, p, Image.open(os.path.join(src, f"lot-{m['lot']:02d}", p["file"])).convert("RGB")) for m in lots for p in m["photos"]]
    # The manifests (written with indent=1, as below) and the README count against the budget too.
    overhead = sum(len(json.dumps(m, indent=1)) + 1 for m in lots) + len(json.dumps(index, indent=1)) + 20_000
    print(f"manifests and README: {overhead / 1e6:.2f} MB", flush=True)
    choice = None
    for floor in (a.min_quality, min(QUALITIES)):
        for side in SIDES:
            for q in QUALITIES:
                if q < floor:
                    break
                total = sum(len(encode(img, side, q)[0]) for _m, _p, img in photos)
                print(f"long side {side} px, quality {q}: {total / 1e6:.2f} MB", flush=True)
                if total + overhead <= a.budget:
                    choice = (side, q)
                    break
                if total + overhead > 1.6 * a.budget:
                    break  # a lower quality will not save enough at this size
            if choice:
                break
        if choice:
            break
    if not choice:
        raise SystemExit("no long side and quality fit the budget")
    side, q = choice
    if os.path.isdir(a.out):
        for name in os.listdir(a.out):
            if name.startswith("lot-"):
                shutil.rmtree(os.path.join(a.out, name))
    os.makedirs(a.out, exist_ok=True)
    total = 0
    for m, p, img in photos:
        data, (w, h) = encode(img, side, q)
        path = os.path.join(a.out, f"lot-{m['lot']:02d}", p["file"])
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as fh:
            fh.write(data)
        total += len(data)
        intr = p["camera"]["intrinsics"]
        sx, sy = w / p["width"], h / p["height"]
        intr.update(width=w, height=h, fx=round(intr["fx"] * sx, 4), fy=round(intr["fy"] * sy, 4), cx=round(intr["cx"] * sx, 4),
                    cy=round(intr["cy"] * sy, 4))
        p["width"], p["height"] = w, h
    for m in lots:
        with open(os.path.join(a.out, f"lot-{m['lot']:02d}", "manifest.json"), "w") as fh:
            json.dump(m, fh, indent=1)
            fh.write("\n")
    index["committed"] = {"longSidePx": side, "jpegQuality": q, "note": "downscaled from the rendered size by " + "scripts/sample-house/fit_phase_photos.py"}
    with open(os.path.join(a.out, "manifest.json"), "w") as fh:
        json.dump(index, fh, indent=1)
        fh.write("\n")
    print(f"wrote {len(photos)} photos, {total / 1e6:.2f} MB, at long side {side} px and quality {q}, to {a.out}")


if __name__ == "__main__":
    sys.exit(main())
