# SPDX-License-Identifier: GPL-2.0-or-later
"""Photograph every cul-de-sac home with Blender-Suite's virtual-homes photo rigs (true camera poses).

Synthetic homes only (not real properties). A thin driver: it builds the cul-de-sac with culdesac.py, then uses
carson14dy/blender-suite's virtual-homes as a library, unchanged:
  * vhomes.rigs.make_cameras: the ground walk-around, on-roof and drone rigs, pointed at each home through a house
    description made from that home's own measured roof planes, in the home's local frame (origin at the house centre);
  * vhomes.blender_scene.setup_render: Cycles device choice (OPTIX, then CUDA, then CPU);
  * vhomes.render.render_cameras: render each pose and finish it like a phone or drone photo (lens distortion, noise).
Each chosen pose is moved into the street's frame before rendering, so every photo is taken in the full scene.

    python3 scripts/sample-house/culdesac_photos.py --suite /path/to/blender-suite --out OUT \\
        [--long-side 1600] [--samples 128] [--device gpu] [--lots 1,7] [--status OUT/status.log]

Needs Python 3.13 with bpy==5.3.0, numpy, shapely and pillow. Writes, under OUT:
  lot-NN/photos/<shot>.jpg   front, back, left, right, roof-1, roof-2, drone-oblique, drone-nadir
  lot-NN/front.jpg, renders/{aerial,oblique,street}.jpg   the cul-de-sac views from culdesac.py
  manifest.json              culdesac.py's manifest plus each photo's shot, app stage, group, file and true pose
"""
import argparse
import json
import math
import os
import sys
import time

import bpy  # first: bmesh and mathutils exist only after bpy is imported
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

SHOTS = ("front", "back", "left", "right", "roof-1", "roof-2", "drone-oblique", "drone-nadir")


def import_suite(suite):
    sys.path.insert(0, os.path.join(os.path.abspath(suite), "virtual-homes"))
    from vhomes import blender_scene, geometry, render, rigs  # noqa: E402
    return blender_scene, geometry, render, rigs


def rig_house(L, geometry, FT):
    """The home as virtual-homes' rigs read it, in the home's local frame moved to the house centre (x along the front
    wall, y toward the back, z up, metres). Built from the measured planes, so the roof rig stands on the real facets."""
    info = L["info"]
    centre = Vector((info["W"] / 2 * FT, (info["front_y"] + info["D"]) / 2 * FT, 0.0))
    facets, details, zmax = [], [], 0.0
    for p in L["planes"]:
        verts = [[v[0] - centre.x, v[1] - centre.y, v[2]] for v in p["vertices"]]
        a = Vector(verts[0])
        n = Vector((0.0, 0.0, 0.0))
        for i, v in enumerate(verts):  # Newell's normal
            w = verts[(i + 1) % len(verts)]
            n += Vector(((v[1] - w[1]) * (v[2] + w[2]), (v[2] - w[2]) * (v[0] + w[0]), (v[0] - w[0]) * (v[1] + w[1])))
        n.normalize()
        pa, pb = -n.x / n.z, -n.y / n.z
        plane = [pa, pb, a.z - pa * a.x - pb * a.y]
        e, up, nn = geometry.facet_frame(plane)
        facets.append({"id": p["id"], "hidden_from_above": False, "plane": plane,
                       "rings": [{"outer": verts, "holes": []}],
                       "frame": {"eave": e.tolist(), "up": up.tolist(), "normal": nn.tolist()}})
        zmax = max(zmax, max(v[2] for v in verts))
        # A point of interest on every facet (its vertex centroid, on the plane). The roof rig's "detail" shot aims at one;
        # without any, vhomes.rigs.roof_rig leaves its target unset (UnboundLocalError) when it draws that shot.
        cx = sum(v[0] for v in verts) / len(verts)
        cy = sum(v[1] for v in verts) / len(verts)
        details.append({"kind": "roof_point", "facet": p["id"], "center": [cx, cy, pa * cx + pb * cy + plane[2]]})
    depth = (info["D"] - info["front_y"]) * FT
    house = {
        "spec": {
            "house_id": f"lot_{L['h']['lot']:02d}", "seed": 5000 + L["h"]["lot"],
            "capture": {"phone": "iphone_15", "drone": "mavic_3e"},
            # Synthetic homes: the rigs' GPS metadata is computed from this origin and is never committed.
            "site": {"lat": 0.0, "lon": 0.0, "ground_alt_m": 0.0},
            "lighting": {"time_of_day": "overcast"},
            "wings": [{"length": info["W"] * FT, "width": depth, "rake_overhang": 1.5 * FT, "eave_overhang": 1.5 * FT}],
        },
        "heights": {"plate_m": info["plate"] * FT, "max_m": zmax},
        "facets": facets, "details": details, "markers": [],
    }
    return house, centre


def pick(cams, clear=lambda c: True, note=print):
    """Eight shots from the rigs, each the best candidate with a clear view of its own home (``clear``): the ground photo
    most nearly square to each side, two on-roof photos on different facets, the 25 m orbit photo most nearly in front,
    and the nadir photo nearest the house centre. The rigs place cameras around a lone house; in a street a candidate can
    stand behind a tree or inside a neighbour's garage, so blocked candidates are passed over."""
    ground = [c for c in cams if c["rig"] == "ground"]
    roof = [c for c in cams if c["rig"] == "roof"]
    drone = [c for c in cams if c["rig"] == "drone"]

    def first_clear(ranked, what):
        for c in ranked:
            if clear(c):
                return c
        note(f"{what}: no candidate has a clear view; keeping the best-placed one")
        return ranked[0]

    def side(dx, dy):
        def score(c):
            x, y = c["pose"]["center"][0], c["pose"]["center"][1]
            return (x * dx + y * dy) / max(math.hypot(x, y), 1e-6)
        ranked = sorted(ground, key=score, reverse=True)
        near = [c for c in ranked if score(c) >= 0.5] or ranked[:1]  # within about 60 degrees of square to that side
        return first_clear(near, f"side ({dx}, {dy})")
    out = {"front": side(0, -1), "back": side(0, 1), "left": side(-1, 0), "right": side(1, 0)}
    first = first_clear(roof, "roof-1")
    out["roof-1"] = first
    out["roof-2"] = first_clear([c for c in roof if c.get("facet") != first.get("facet")] or roof, "roof-2")
    orbit = [c for c in drone if c.get("shot") == "orbit0"]
    out["drone-oblique"] = first_clear(sorted(orbit, key=lambda c: c["pose"]["center"][1] / max(math.hypot(*c["pose"]["center"][:2]), 1e-6)),
                                       "drone-oblique")
    nadir = [c for c in drone if c.get("shot") == "nadir"]
    out["drone-nadir"] = first_clear(sorted(nadir, key=lambda c: math.hypot(*c["pose"]["center"][:2])), "drone-nadir")
    return out


def make_clear(L, M, height):
    """A test of whether a rig camera (home frame) sees its own home. Rays from the camera to its look-at point and to the
    house centre at mid-wall height must first hit one of this lot's own objects. For a ground photo, a fan of rays across
    the frame (five across, two heights) must not meet anything else nearer than 80 % of the way to the house: that rules
    out a tree trunk, a fence, a car or a neighbour's wall standing in front of the home."""
    own = {o.name for o in L["coll"].all_objects}
    scene = bpy.context.scene

    def first(dg, origin, direction, dist):
        hit, _loc, _n, _i, obj, _m = scene.ray_cast(dg, origin, direction.normalized(), distance=dist)
        return obj if hit else None, (_loc - origin).length if hit else None

    def clear(cam):
        dg = bpy.context.evaluated_depsgraph_get()
        c = M @ Vector(cam["pose"]["center"])
        look = M @ Vector(cam["look_at"])
        centre = M @ Vector((0.0, 0.0, height))
        # The look-at ray runs on to whatever it meets first (a nadir's look-at point hangs in the air below the drone).
        for target, dist in ((look, 500.0), (centre, (centre - c).length + 2.0)):
            obj, _ = first(dg, c, target - c, dist)
            if obj is None or obj.name not in own:
                return False
        if cam["rig"] == "ground":
            near = 0.8 * (centre - c).length
            fwd = (look - c).normalized()
            half_h = math.radians(cam["intrinsics"]["hfov_deg"]) / 2
            for k in (-0.7, -0.35, 0.0, 0.35, 0.7):
                for pitch in (-0.12, 0.12):
                    d = (Matrix.Rotation(k * half_h, 3, "Z") @ fwd) + Vector((0, 0, pitch))
                    obj, at = first(dg, c, d, near)
                    if obj is not None and obj.name not in own:
                        return False
        return True
    return clear


def to_street(cam, M, rigs):
    """Move a rig camera from the home's frame into the street's frame (M: home frame -> street, a rotation about z plus
    a translation). The pose fields are recomputed with the rigs' own pose_dict."""
    import numpy as np
    Rl = np.array(M.to_3x3())
    tl = np.array(M.translation)
    R = np.array(cam["pose"]["R"]) @ Rl.T
    c = Rl @ np.array(cam["pose"]["center"]) + tl
    cam = dict(cam)
    cam["pose"] = rigs.pose_dict(c, R)
    cam["look_at"] = (Rl @ np.array(cam["look_at"]) + tl).tolist()
    cam["metadata"] = {}  # GPS and compass readings from a made-up origin: not kept (post.finish still expects the key)
    return cam


def stage_and_group(shot, cam):
    if shot in ("front", "back", "left", "right"):
        return "inspection", f"side:{shot}"
    if shot.startswith("roof"):
        return "inspection", f"roof-section:{cam.get('facet')}"
    return "inspection", "drone:straight-down" if shot == "drone-nadir" else "drone:angle"


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--suite", required=True, help="a checkout of carson14dy/blender-suite (read-only)")
    ap.add_argument("--out", required=True)
    ap.add_argument("--long-side", type=int, default=1600)
    ap.add_argument("--samples", type=int, default=128)
    ap.add_argument("--device", default="auto", choices=("auto", "gpu", "cpu"))
    ap.add_argument("--lots", default="", help="comma-separated lot numbers (default: all twelve)")
    ap.add_argument("--status", default=None, help="append one progress line per image here")
    ap.add_argument("--jpeg-quality", type=int, default=92)
    ap.add_argument("--render-long-side", type=int, default=None,
                    help="render at this long side while the rigs still choose poses at --long-side (intrinsics scaled to match)")
    ap.add_argument("--shots", default="", help="render only these rig photos (lot-NN/shot, comma-separated) and no views")
    a = ap.parse_args(argv if argv is not None else (sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]))
    out = os.path.abspath(a.out)
    t0 = time.time()

    def status(msg):
        line = f"[{time.time() - t0:.0f}s] {msg}"
        print(line, flush=True)
        if a.status:
            with open(a.status, "a") as fh:
                fh.write(line + "\n")

    blender_scene, geometry, render, rigs = import_suite(a.suite)
    import build_house as bh
    import culdesac as cd
    from PIL import Image

    lots = cd.build_scene(out)
    want = {int(x) for x in a.lots.split(",") if x.strip()} or {L["h"]["lot"] for L in lots}
    lots_sel = [L for L in lots if L["h"]["lot"] in want]
    bh.setup_world_and_render(a.samples)
    used = blender_scene.setup_render(a.samples, a.device, seed=7)  # PNG frames; device OPTIX > CUDA > CPU
    status(f"scene built: {len(lots)} homes; render device {used}; {a.samples} samples; long side {a.long_side} px")
    if a.device == "gpu" and used == "CPU":
        raise SystemExit("--device gpu was asked for but Cycles found no GPU; stopping instead of rendering on CPU")

    # The cameras: every chosen rig pose, moved into the street.
    todo, meta = [], []
    for L in lots_sel:
        n = L["h"]["lot"]
        house, centre = rig_house(L, geometry, bh.FT)
        doc = rigs.make_cameras(house, a.long_side, n_ground=16, n_roof=12, rigs=("ground", "roof", "drone"))
        M = L["empty"].matrix_world @ Matrix.Translation(centre)
        clear = make_clear(L, M, house["heights"]["plate_m"] * 0.6)
        for shot, cam in pick(doc["cameras"], clear, note=lambda m, n=n: status(f"lot {n} {m}")).items():
            c = to_street(cam, M, rigs)
            if a.render_long_side:
                intr = dict(c["intrinsics"])
                k = a.render_long_side / max(intr["width"], intr["height"])
                w, h = round(intr["width"] * k), round(intr["height"] * k)
                sx, sy = w / intr["width"], h / intr["height"]
                intr.update(width=w, height=h, fx=intr["fx"] * sx, fy=intr["fy"] * sy, cx=intr["cx"] * sx, cy=intr["cy"] * sy)
                c["intrinsics"] = intr
            c["image"] = f"lot-{n:02d}/photos/{shot}.png"
            todo.append(c)
            stage, group = stage_and_group(shot, cam)
            meta.append({"lot": n, "shot": shot, "stage": stage, "group": group, "file": f"lot-{n:02d}/photos/{shot}.jpg",
                         "rig": cam["rig"], "rigShot": cam.get("shot"), "device": cam["device"],
                         "intrinsics": {k: c["intrinsics"][k] for k in c["intrinsics"] if k != "model"} | {"model": c["intrinsics"]["model"]},
                         "pose": {k: c["pose"][k] for k in ("center", "R", "t", "qvec")}})
    overviews = cd.overview_views(out, lots, scale=a.long_side / 1600.0, ext="png")
    overviews = {k: v for k, v in overviews.items() if not k.startswith("lot-") or int(k[4:]) in want}
    if a.shots:
        only = {x.strip() for x in a.shots.split(",") if x.strip()}
        todo = [c for c in todo if c["image"][:-4].replace("/photos/", "/") in only]
        overviews = {}
    total = len(todo) + len(overviews)
    status(f"images to render: {total} ({len(overviews)} views, {len(todo)} rig photos)")

    def to_jpeg(png):
        jpg = png[:-4] + ".jpg"
        Image.open(png).convert("RGB").save(jpg, quality=a.jpeg_quality, optimize=True)
        os.remove(png)
        return jpg

    done = 0
    for name, (cam, res, path) in overviews.items():
        cd.render(path, cam, res)
        to_jpeg(path)
        done += 1
        status(f"{done}/{total} {os.path.relpath(path, out)[:-4]}.jpg")
    for c in todo:
        log = render.render_cameras({"cameras": [c]}, out, [c], 7)
        to_jpeg(os.path.join(out, c["image"]))
        done += 1
        status(f"{done}/{total} {c['image'][:-4]}.jpg {log['per_image'][0]['render_s']:.1f}s")

    # The manifest: culdesac.py's, plus each photo and where the rigs come from.
    path = os.path.join(out, "manifest.json")
    manifest = json.load(open(path))
    manifest["photoRigs"] = {
        "source": "carson14dy/blender-suite virtual-homes (vhomes.rigs, vhomes.render), used unchanged as a library",
        "frame": "pose: world->camera R and t (OpenCV axes), camera centre, in the scene frame (metres, x east, y north, z up)",
        "stage": "every rig photo is filed under the app's inspection stage; group follows docs/spec/photo-contract.md 7a",
        "longSidePx": a.long_side, "samples": a.samples, "device": used,
    }
    for lot in manifest["lots"]:
        lot["photos"]["rig"] = [m for m in meta if m["lot"] == lot["lot"]]
    with open(path, "w") as fh:
        json.dump(manifest, fh, indent=1)
        fh.write("\n")
    status(f"DONE {done}/{total} images in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
