# SPDX-License-Identifier: GPL-2.0-or-later
"""Photograph the other eleven cul-de-sac homes through a full roof replacement: BEFORE, DURING and AFTER.

Synthetic homes only (not real properties). Lot 7, the sample house, has its own set from build_house.py; this does the same
for lots 1-6 and 8-12, with the same shot list (fixtures/sample-missoula/house/renders/manifest.json), cut to the features
each home has (a plain gable has no hip or valley).

    python3 scripts/sample-house/culdesac_phases.py --suite /path/to/blender-suite --out OUT \\
        [--long-side 1200] [--samples 128] [--device gpu] [--lots 1,2] [--status OUT/status.log]

Needs Python 3.13 with bpy==5.3.0, numpy, shapely and pillow. How it works:
  * culdesac.build_scene() builds the whole street exactly as on main, into a scratch folder. Each home's freshly measured
    house.rooftec.json and roof-planes.json are compared byte for byte with the committed fixtures, and the run stops on any
    difference: the geometry and the measurements stay what main has.
  * Each home then gets three phase collections (built after the street, with their own random seed, so nothing on main
    moves) and five extra roof material slots. Only the home being photographed is put in a phase; every other home stays
    as it is.
  * Cameras: carson14dy/blender-suite's virtual-homes rigs (vhomes.rigs) give the four sides, the four angled drone views
    and the straight-down view, chosen as culdesac_photos.py chooses them and reused in every phase, so before and after
    line up. Each roof section from above and each close-up is a rig camera of the same device with its pose replaced by
    vhomes.rigs.look_at at a point on the measured roof. vhomes.render.render_cameras renders and finishes every photo.
    Blender-Suite is used read-only at commit ac02c0b, unchanged.

Writes, under OUT:
  lot-NN/{before,during,after}/<shot>.jpg
  lot-NN/manifest.json   per photo: phase, shot, app stage, photo-contract 7a group, inspection line, finding, caption,
                         file, size, capture day and the true camera pose; the home's measured totals and roof colours
  manifest.json          the lots, their colours and photo counts
"""
import argparse
import filecmp
import json
import math
import os
import random
import shutil
import sys
import time

import bpy  # first: bmesh and mathutils exist only after bpy is imported
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
REPO = os.path.dirname(os.path.dirname(HERE))
FIXTURES = os.path.join(REPO, "fixtures", "sample-missoula", "culdesac")
SCRIPT = "scripts/sample-house/culdesac_phases.py"

PHASES = ("before", "during", "after")
CAPTURE_DAY = {"before": 0, "during": 1, "after": 2}  # days after the first visit, as lot 7's manifest
SIDES = (("front", 0, -1), ("back", 0, 1), ("left", -1, 0), ("right", 1, 0))  # home frame: the front faces -y
# The roof each home gets. The fixtures on main show each home as it stands; a home whose roof is `new` there (lots 3 and 12)
# is shown AFTER its replacement, so its BEFORE colour is the old one below. Every other home is shown BEFORE, and AFTER is
# the new colour below. Recommended picks, open for Carson (sample 6).
NEW_COLOUR = {1: "charcoal", 2: "weathered wood", 4: "charcoal", 5: "charcoal", 6: "weathered wood", 8: "brown",
              9: "weathered wood", 10: "charcoal", 11: "weathered wood"}
OLD_COLOUR = {3: "weathered wood", 12: "weathered wood"}
SLOTS = ("base", "old", "split", "underlay", "partial", "new")  # roof material slots; "base" is the roof as main has it
PHASE_ROOF = {
    "before": lambda pid: "old",
    "during": lambda pid: {"main-back": "split", "main-front": "partial"}.get(pid, "underlay"),
    "after": lambda pid: "new",
}
PLANE_WORDS = {"main-front": "the front slope", "main-back": "the back slope", "main-left": "the left hip end",
               "main-right": "the right hip end", "garage-left": "the garage roof, left", "garage-right": "the garage roof, right"}


def import_suite(suite):
    sys.path.insert(0, os.path.join(os.path.abspath(suite), "virtual-homes"))
    from vhomes import blender_scene, geometry, render, rigs  # noqa: E402
    return blender_scene, geometry, render, rigs


# ---------------------------------------------------------------------------------------------------------------------
# Materials
# ---------------------------------------------------------------------------------------------------------------------
def shared_materials(bh):
    M = bh.material
    return {
        "old_cap": M("Old ridge cap (phase)", (0.22, 0.21, 0.19), rough=0.95),
        "cap": M("New ridge cap", (0.10, 0.095, 0.09), rough=0.9),
        "ridge_vent": M("Ridge vent", (0.08, 0.075, 0.07), rough=0.85),
        "valley_metal": M("New valley metal", (0.13, 0.10, 0.08), rough=0.45, metal=0.5),
        "old_valley": M("Old valley metal", (0.30, 0.20, 0.12), rough=0.8, metal=0.3),
        "rust": M("Rusted metal (phase)", (0.20, 0.10, 0.055), rough=0.85),
        "felt": M("Old felt", (0.025, 0.025, 0.028), rough=0.9),
        "old_tab": M("Old shingle tab", (0.20, 0.19, 0.17), rough=0.95),
        "dent": M("Gutter dent", (0.16, 0.16, 0.15), rough=0.6),
        "ice": M("Ice and water shield", (0.035, 0.035, 0.04), rough=0.6),
        "drip": M("Drip edge", (0.85, 0.85, 0.82), rough=0.35, metal=0.3),
        "new_osb": M("New OSB", (0.74, 0.60, 0.38), rough=0.8),
        "bundle": M("Shingle bundle wrap", (0.55, 0.56, 0.58), rough=0.4),
        "dumpster": M("Dumpster steel", (0.06, 0.20, 0.26), rough=0.6),
        "tarp": M("Blue tarp", (0.04, 0.16, 0.50), rough=0.5),
        "ladder": M("Ladder aluminium", (0.75, 0.76, 0.78), rough=0.3, metal=1.0),
        "boot": M("New flashing", (0.06, 0.06, 0.06), rough=0.6),
    }


def split_material(bh, name, u_mid, deck_when_greater):
    """Half the plane torn off to the OSB deck, half dried in (ice and water 3 ft up from the eave, synthetic above), split at
    u = u_mid along the eave."""
    FT = bh.FT
    m = bh.deck_material()
    m.name = name
    nt = m.node_tree
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    deck = bh.principled(m)
    under = nt.nodes.new("ShaderNodeBsdfPrincipled")
    u, v = bh.uv_xy(nt)
    lap = bh.mnode(nt, "LESS_THAN", bh.mnode(nt, "FRACT", bh.mnode(nt, "DIVIDE", v, 3 * FT)), 0.015)
    synthetic = bh.mix_rgb(nt, lap, (0.72, 0.73, 0.72), (0.30, 0.34, 0.42))
    ice = bh.mnode(nt, "LESS_THAN", v, 3 * FT)
    nt.links.new(bh.mix_rgb(nt, ice, synthetic, (0.035, 0.035, 0.04)), under.inputs["Base Color"])
    nt.links.new(bh.mix_rgb(nt, ice, (0.45, 0.45, 0.45), (0.7, 0.7, 0.7)), under.inputs["Roughness"])
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(bh.mnode(nt, "LESS_THAN" if deck_when_greater else "GREATER_THAN", u, u_mid), mix.inputs[0])
    nt.links.new(deck.outputs[0], mix.inputs[1])
    nt.links.new(under.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    return m


# ---------------------------------------------------------------------------------------------------------------------
# One home's phases, built in the home's own frame (feet in, metres out; x along the front wall, y into the house)
# ---------------------------------------------------------------------------------------------------------------------
class Home:
    def __init__(self, L, bh, cd, mats):
        from shapely.geometry import Polygon
        self.L, self.bh, self.cd, self.mats = L, bh, cd, mats
        self.h = h = L["h"]
        self.n = h["lot"]
        self.g, planes = cd.roof_geometry(h)
        self.planes = {pid: (name, zfn, outline) for pid, name, zfn, outline in planes}
        self.order = [pid for pid, *_ in planes]
        self.poly = {pid: Polygon(outline) for pid, (_n, _z, outline) in self.planes.items()}
        self.roof = L["roof"]
        self.empty = L["empty"]
        self.W, self.D = h["W"], h["D"]
        self.wing = h.get("wing")
        self.hip = h["roof"] == "hip"
        self.before_colour = OLD_COLOUR.get(self.n, h["roof_colour"])
        self.after_colour = NEW_COLOUR.get(self.n, h["roof_colour"])
        self.current = "after" if self.n in OLD_COLOUR else "before"

    # -- points -------------------------------------------------------------------------------------------------------
    def F(self, x, y, z=0.0):
        return self.cd.F(x, y, z)

    def on(self, pid, x, y, lift=0.0):
        """A point on plane `pid` (feet in plan), `lift` metres above it, in the home's frame (metres)."""
        return self.F(x, y, self.planes[pid][1](x, y)) + Vector((0, 0, lift))

    def world(self, p):
        return self.empty.matrix_world @ Vector(p)

    def wdir(self, d):
        return (self.empty.matrix_world.to_3x3() @ Vector(d)).normalized()

    def spot(self, pid, x, y, margin=2.5):
        """The point of plane `pid` nearest (x, y) at least `margin` ft inside its outline (feet)."""
        from shapely.geometry import Point
        inner = self.poly[pid].buffer(-margin)
        if inner.is_empty:
            inner = self.poly[pid].buffer(-0.5)
        p = Point(x, y)
        if inner.contains(p):
            return x, y
        from shapely.ops import nearest_points
        q = nearest_points(inner, p)[0]
        return q.x, q.y

    def tilt(self, pid):
        """A rotation that lays a box flat on plane `pid`."""
        a = math.atan(self.g["s"] if not pid.startswith("garage") else self.g["sg"])
        return {"main-front": Matrix.Rotation(a, 3, "X"), "main-back": Matrix.Rotation(-a, 3, "X"),
                "main-right": Matrix.Rotation(a, 3, "Y"), "main-left": Matrix.Rotation(-a, 3, "Y"),
                "garage-left": Matrix.Rotation(-a, 3, "Y"), "garage-right": Matrix.Rotation(a, 3, "Y")}[pid]

    def normal(self, pid):
        return self.tilt(pid) @ Vector((0, 0, 1))

    # -- features -----------------------------------------------------------------------------------------------------
    def ridge(self):
        g = self.g
        x0, x1 = (g["X0"] + g["HW"], g["X1"] - g["HW"]) if self.hip else (g["X0"], g["X1"])
        return x0, x1, g["YM"], g["zR"]

    def pipes(self):
        """The two plumbing vents build_home puts on the back plane (feet)."""
        return [(self.W * 0.3, self.D * 0.72), (self.W * 0.62, self.D * 0.68)]

    def box_vents(self):
        y = self.g["YM"] + self.g["HW"] * 0.3
        return [self.spot("main-back", self.W * 0.44, y, 3.0), self.spot("main-back", self.W * 0.54, y, 3.0)]

    def back_split(self):
        """(u_mid, deck_when_greater, x on the deck half, x on the dried-in half) for the back plane."""
        layer = self.roof.data.attributes["plane"]
        idx = self.order.index("main-back")
        poly = next(p for p in self.roof.data.polygons if layer.data[p.index].value == idx)
        n = poly.normal
        horiz = Vector((n.x, n.y, 0)).normalized()
        along = Vector((-horiz.y, horiz.x, 0))
        us = [self.roof.data.vertices[v].co.dot(along) for v in poly.vertices]
        u_mid = (min(us) + max(us)) / 2
        deck_x, under_x = self.W * 0.28, self.W * 0.72
        greater = self.F(deck_x, self.D * 0.6).dot(along) > u_mid
        return u_mid, greater, deck_x, under_x

    def valleys(self):
        return [(a, b, sides) for kind, a, b, sides in self.bh.folded_strips(self.roof, ("valley",))]

    def wing_valley(self):
        """The valley on the left of the garage wing: (low end, high end), home frame metres."""
        vs = sorted(self.valleys(), key=lambda v: min(v[0].x, v[1].x))
        a, b, _ = vs[0]
        return (a, b) if a.z < b.z else (b, a)

    def old_trim(self):
        return [o for o in self.L["coll"].objects if o.name.split(".")[0] in ("Ridge cap", "Valley metal")]

    def car(self):
        return [o for o in bpy.data.objects if o.name.startswith(f"Car {self.n} ")]

    # -- build --------------------------------------------------------------------------------------------------------
    def build(self):
        bh, mats = self.bh, self.mats
        self.colls = {}
        for phase in PHASES:
            c = bpy.data.collections.new(f"Lot {self.n:02d} {phase}")
            self.L["coll"].children.link(c)
            self.colls[phase] = c
        # The roof's extra material slots, after the measurements are written (nothing about its shape changes).
        a_old = self.before_colour
        a, b = self.cd.ROOF_COLOURS[self.after_colour]
        cond = self.h["condition"] if self.h["condition"] in ("aged", "worn") else "aged"
        u_mid, greater, self.deck_x, self.under_x = self.back_split()
        slots = {
            "old": bh.add_wear(self.cd.roof_material(f"Storm-damaged roof lot {self.n}", a_old, cond)),
            "split": split_material(bh, f"Tear-off lot {self.n}", u_mid, greater),
            "underlay": bh.underlay_material(),
            "partial": bh.partial_material(a, b, 2.6),
            "new": bh.shingle_material(f"New roof lot {self.n}", a, b),
        }
        for k in SLOTS[1:]:
            self.roof.data.materials.append(slots[k])
        rnd = random.Random(9000 + self.n)
        self.build_before(self.colls["before"], mats)
        self.build_during(self.colls["during"], mats, rnd)
        self.build_after(self.colls["after"], mats)
        self.old = self.old_trim()
        self.cars = self.car()

    def parent_new(self, coll):
        for o in coll.objects:
            if o.parent is None and not o.get("world"):
                o.parent = self.empty

    def caps(self, coll, cap_mat, valley_mat, vent_mat=None):
        bh = self.bh
        zR = self.g["zR"] * bh.FT
        for kind, a, b, sides in bh.folded_strips(self.roof, ("ridge", "hip", "valley")):
            if kind == "valley":
                lo, hi = (a, b) if a.z < b.z else (b, a)
                hi = hi - (hi - lo).normalized() * 0.45
                bh.folded("Valley lining", lo, hi, sides, 0.22, 0.004, coll, valley_mat, 0.002)
            elif kind == "ridge" and vent_mat is not None and abs(a.z - zR) < 0.01:
                bh.folded("Ridge vent", a, b, sides, 0.21, 0.055, coll, vent_mat, 0.03)
            else:
                bh.folded("Ridge cap" if kind == "ridge" else "Hip cap", a, b, sides, 0.17, 0.025, coll, cap_mat, 0.02)

    def drip_edge(self, coll, mat):
        up = Vector((0, 0, 1))
        for _kind, a, b, away in self.cd.boundary_edges(self.roof):
            self.bh.beam("Drip edge", a + away * 0.012 - up * 0.02, b + away * 0.012 - up * 0.02, 0.012, 0.06, up, coll, mat)

    def boots(self, coll, mat):
        for i, (x, y) in enumerate(self.pipes()):
            self.bh.box(f"Vent boot {i + 1}", self.on("main-back", x, y, 0.01), (0.32, 0.32, 0.03), coll, mat, self.tilt("main-back"))

    def damage_points(self):
        g, W = self.g, self.W
        return {
            "missing": [("main-front",) + self.spot("main-front", W * 0.22, g["Y0"] + g["HW"] * 0.32),
                        ("main-front",) + self.spot("main-front", W * 0.27, g["Y0"] + g["HW"] * 0.24),
                        ("main-back",) + self.spot("main-back", W * 0.66, g["Y1"] - g["HW"] * 0.28)],
            "creased": [self.spot("main-front", W * 0.36, g["Y0"] + g["HW"] * 0.42), self.spot("main-front", W * 0.39, g["Y0"] + g["HW"] * 0.38)],
            "dent_x": self.free_front_x(0.12),
        }

    def free_front_x(self, frac):
        """An x (feet) along the front eave clear of the garage wing, near `frac` of the wall length."""
        lo, hi = (self.wing["x0"] - 2, self.wing["x1"] + 2) if self.wing else (0.0, 0.0)
        for f in (frac, 1 - frac, 0.3, 0.7, 0.5):
            if not lo < self.W * f < hi:
                return self.W * f
        return self.W * frac

    def build_before(self, coll, mats):
        bh, g = self.bh, self.g
        self.caps(coll, mats["old_cap"], mats["old_valley"])
        self.boots(coll, mats["rust"])
        for i, (x, y) in enumerate(self.box_vents()):
            bh.box(f"Box vent {i + 1}", self.on("main-back", x, y, 0.09), (0.45, 0.45, 0.18), coll, mats["rust"], self.tilt("main-back"))
        d = self.damage_points()
        self.dmg = d
        for i, (pid, x, y) in enumerate(d["missing"]):
            bh.box(f"Missing shingle {i + 1}", self.on(pid, x, y, 0.004), (0.92, 0.29, 0.004), coll, mats["felt"], self.tilt(pid))
        lift = Matrix.Rotation(math.atan(g["s"]) + math.radians(14), 3, "X")
        for i, (x, y) in enumerate(d["creased"]):
            bh.box(f"Creased tab {i + 1}", self.on("main-front", x, y, 0.03), (0.33, 0.15, 0.008), coll, mats["old_tab"], lift)
        x0, x1, ym, zr = self.ridge()
        self.cap_x = x0 + (x1 - x0) * 0.35
        bh.box("Lifted ridge cap", self.F(self.cap_x, ym, zr) + Vector((0, 0, 0.05)), (0.33, 0.34, 0.02), coll, mats["old_cap"],
               Matrix.Rotation(math.radians(25), 3, "Y"))
        self.dent = self.F(d["dent_x"], g["Y0"], g["zE"]) + Vector((0, -0.14, -0.1))
        bh.box("Gutter dent", self.dent, (0.55, 0.03, 0.1), coll, mats["dent"], Matrix.Rotation(math.radians(16), 3, "Z"))
        self.parent_new(coll)

    def build_during(self, coll, mats, rnd):
        bh, g, FT = self.bh, self.g, self.bh.FT
        up = Vector((0, 0, 1))
        for a, b, sides in self.valleys():
            bh.folded("Valley ice and water", a, b, sides, 0.46, 0.003, coll, mats["ice"], 0.001)
        self.drip_edge(coll, mats["drip"])
        ys = (g["YM"] + g["HW"] * 0.55, g["YM"] + g["HW"] * 0.3)
        self.sheets = [self.spot("main-back", self.deck_x + dx, y, 4.5) for dx, y in ((-4.0, ys[0]), (5.0, ys[1]))]
        for i, (x, y) in enumerate(self.sheets):
            bh.box(f"New deck sheet {i + 1}", self.on("main-back", x, y, 0.004), (8 * FT, 4 * FT, 0.004), coll, mats["new_osb"], self.tilt("main-back"))
        x0, x1, ym, _zr = self.ridge()
        xm = (x0 + x1) / 2
        for i, dx in enumerate((-3.0, -1.0, 1.0, 3.0)):
            x, y = self.spot("main-front", xm + dx, ym - 2.5, 1.5)
            bh.box(f"Shingle bundle {i + 1}", self.on("main-front", x, y, 0.06), (1.0, 0.33, 0.1), coll, mats["bundle"], self.tilt("main-front"))
        # Tarps over the front shrubs; a ladder at the front corner away from the garage.
        for i, off in enumerate((-0.55, 0.55)):
            bh.box(f"Shrub tarp {i + 1}", self.F(self.W / 2 + off * self.W * 0.6, -2.5, 0) + Vector((0, 0, 0.42)), (1.5, 1.5, 0.84), coll, mats["tarp"])
        door_x = self.L["info"]["door"][0]
        lx = (self.W - 4.0 if door_x < self.W / 2 else 4.0) * FT
        top = g["zE"] * FT + 0.9
        y_top = g["Y0"] * FT - 0.18
        for side in (-0.22, 0.22):
            bh.beam("Ladder rail", Vector((lx + side, -2.0, 0)), Vector((lx + side, y_top, top)), 0.03, 0.07, Vector((0, 1, 0)), coll, mats["ladder"])
        for r in range(1, 12):
            t = r / 12
            y, z = -2.0 + (y_top + 2.0) * t, top * t
            bh.beam("Ladder rung", Vector((lx - 0.22, y, z)), Vector((lx + 0.22, y, z)), 0.03, 0.03, Vector((0, 0, 1)), coll, mats["ladder"])
        bh.box("Ground tarp", Vector((lx, -1.6, 0.015)), (3.0, 1.6, 0.01), coll, mats["tarp"])
        self.ladder = Vector((lx, y_top, top))
        self.parent_new(coll)
        # A 20-yard roll-off on boards in the driveway (in the street's frame: the drive runs from the door to the curb).
        L = self.L
        facing, door, run = L["facing"], L["door"], L["run"]
        along = run / 2 if run > 7.2 else 3.4
        c = door + facing * along
        rot = Matrix.Rotation(math.atan2(facing.y, facing.x) - math.pi / 2, 3, "Z")  # local y along the drive
        Ld, Wd, H, t = 6.1, 2.44, 1.37, 0.06

        def wbox(name, off, size, mat):
            o = bh.box(name, c + rot @ Vector(off), size, coll, mat, rot)
            o["world"] = True
        for name, off, size in (("Dumpster floor", (0, 0, 0.12), (Wd, Ld, 0.08)),
                                ("Dumpster side", (-Wd / 2, 0, H / 2 + 0.1), (t, Ld, H)), ("Dumpster side", (Wd / 2, 0, H / 2 + 0.1), (t, Ld, H)),
                                ("Dumpster end", (0, -Ld / 2, H / 2 + 0.1), (Wd, t, H)), ("Dumpster end", (0, Ld / 2, H / 2 + 0.1), (Wd, t, H))):
            wbox(name, off, size, mats["dumpster"])
        wbox("Tear-off", (0, 0, 0.85), (Wd - 0.1, Ld - 0.1, 1.2), mats["felt"])
        for i in range(30):
            p = (rnd.uniform(-1.0, 1.0), rnd.uniform(-2.8, 2.8), 1.47 + rnd.uniform(0, 0.12))
            o = bh.box(f"Old shingle {i + 1}", c + rot @ Vector(p), (0.9, 0.3, 0.01), coll, mats["old_tab"] if i % 3 else mats["felt"],
                       rot @ Matrix.Rotation(rnd.uniform(-0.5, 0.5), 3, "X") @ Matrix.Rotation(rnd.uniform(0, 3.1), 3, "Z"))
            o["world"] = True
        for i, off in enumerate((-1.6, 1.6)):
            wbox(f"Driveway board {i + 1}", (0, off, 0.07), (2.9, 1.2, 0.02), mats["new_osb"])
        self.dumpster = c + up * 0.8

    def build_after(self, coll, mats):
        self.caps(coll, mats["cap"], mats["valley_metal"], mats["ridge_vent"])
        self.drip_edge(coll, mats["drip"])
        self.boots(coll, mats["boot"])
        self.parent_new(coll)

    def apply(self, phase):
        """Put this home in `phase` (None: as main has it)."""
        for p, c in self.colls.items():
            c.hide_render = c.hide_viewport = p != phase
        for o in self.old:
            o.hide_render = o.hide_viewport = phase is not None
        for o in self.cars:
            o.hide_render = o.hide_viewport = phase == "during"
        layer = self.roof.data.attributes["plane"]
        for poly in self.roof.data.polygons:
            pid = self.order[layer.data[poly.index].value]
            poly.material_index = 0 if phase is None else SLOTS.index(PHASE_ROOF[phase](pid))
        self.roof.data.update()
        bpy.context.view_layer.update()


# ---------------------------------------------------------------------------------------------------------------------
# Cameras
# ---------------------------------------------------------------------------------------------------------------------
def first_clear_view(home, template, target, offsets, rigs, note, check=None, any_own=False):
    """A copy of rig camera `template` moved to the first of `offsets` (world metres from `target`) that sees `target`:
    the ray from the camera to the target (or to `check`, when the target hangs in the air) must first meet this home and
    its props (a tree crown, a neighbour or a parked car fails); with `any_own`, anywhere on this home will do."""
    import numpy as np
    scene = bpy.context.scene
    dg = bpy.context.evaluated_depsgraph_get()
    own = {o.name for o in home.L["coll"].all_objects}
    target = Vector(target)
    probe = Vector(check) if check is not None else target
    chosen = None
    for off in offsets:
        c = target + Vector(off)
        d = probe - c
        hit, loc, _n, _i, obj, _m = scene.ray_cast(dg, c, d.normalized(), distance=d.length + 0.5)
        if hit and obj.name in own and (any_own or (loc - probe).length < max(1.0, 0.25 * d.length)):
            chosen = c
            break
    if chosen is None:
        note(f"no clear view of {tuple(round(v, 1) for v in target)}; keeping the first pose")
        chosen = target + Vector(offsets[0])
    cam = dict(template)
    cam["pose"] = rigs.pose_dict(np.array(chosen), rigs.look_at(np.array(chosen), np.array(target)))
    cam["look_at"] = list(target)
    cam["metadata"] = {}
    cam["poseFrom"] = "look-at on the roof model"
    cam["rigShot"] = None
    for k in ("motion_blur_px", "motion_blur_angle_deg"):
        cam.pop(k, None)  # a close-up kept steady
    return cam


def rig_picks(home, doc, cp, rigs, note):
    """The rig shots each phase reuses: four sides, four angled drone views and straight down (street frame)."""
    L = home.L
    house, centre = cp.rig_house(L, home.geometry, home.bh.FT)
    M = home.empty.matrix_world @ Matrix.Translation(centre)
    clear = cp.make_clear(L, M, house["heights"]["plate_m"] * 0.6)
    base = cp.pick(doc["cameras"], clear, note=note)
    picks = {f"side-{s}": base[s] for s in ("front", "back", "left", "right")}
    picks["drone-straight-down"] = base["drone-nadir"]
    orbit = [c for c in doc["cameras"] if c["rig"] == "drone" and c.get("shot") == "orbit0"]
    for side, dx, dy in SIDES:
        def score(c, dx=dx, dy=dy):
            x, y = c["pose"]["center"][0], c["pose"]["center"][1]
            return (x * dx + y * dy) / max(math.hypot(x, y), 1e-6)
        ranked = sorted(orbit, key=score, reverse=True)
        picks[f"drone-angle-{side}"] = next((c for c in ranked[:4] if clear(c)), ranked[0])
    return {k: dict(cp.to_street(c, M, rigs), rigShot=c.get("shot"), poseFrom="rig") for k, c in picks.items()}


def shot(phase, name, stage, group, desc, cam, line=None, finding=None):
    return {"phase": phase, "shot": name, "stage": stage, "group": group, "inspectionLine": line, "finding": finding,
            "description": desc, "cam": cam}


def phase_shots(home, phase, picks, phone, drone, rigs, note):
    """Every shot for one phase, lot 7's list cut to this home's features. Call with the home in `phase`."""
    bh, g, W = home.bh, home.g, home.W
    up = Vector((0, 0, 1))
    wv = home.wdir
    w = home.world
    colour = {"before": home.before_colour, "during": home.after_colour, "after": home.after_colour}[phase]

    def near(target_local, offs, template=phone):
        """offs: home-frame offsets (metres) to try, best first."""
        return first_clear_view(home, template, w(target_local), [tuple(home.empty.matrix_world.to_3x3() @ Vector(o)) for o in offs], rigs, note)

    def above(pid):
        layer = home.roof.data.attributes["plane"]
        idx = home.order.index(pid)
        poly = next(p for p in home.roof.data.polygons if layer.data[p.index].value == idx)
        c = w(poly.center)
        n = wv(poly.normal)
        offs = [tuple(n * 12.0), tuple((n + up).normalized() * 14.0), tuple(up * 16.0 + n * 3.0), tuple(up * 20.0)]
        return first_clear_view(home, drone, c, offs, rigs, note)

    def toward(dx, dy, dz, k=1.0):
        return (dx * k, dy * k, dz * k)

    out = []
    side_words = {"front": "front", "back": "back", "left": "left side", "right": "right side"}
    if phase in ("before", "after"):
        stage = "before_work" if phase == "before" else "finished_cleanup"
        word = f"Before work, the old {colour} roof" if phase == "before" else f"Finished, new {colour} shingles"
        for side, _dx, _dy in SIDES:
            out.append(shot(phase, f"side-{side}", stage, f"side:{side}", f"{word}: the {side_words[side]} of the house", picks[f"side-{side}"]))
        for side, _dx, _dy in SIDES:
            out.append(shot(phase, f"drone-angle-{side}", stage, "drone:angle", f"{word}: about 45 degrees over the {side_words[side]}",
                            picks[f"drone-angle-{side}"]))
        for pid in home.order:
            st = "inspection" if phase == "before" else stage
            out.append(shot(phase, f"plane-{pid}", st, f"roof-section:{pid}", f"{word}: {PLANE_WORDS[pid]}, from above", above(pid)))
        out.append(shot(phase, "drone-straight-down", stage, "drone:straight-down",
                        "The old roof, straight down" if phase == "before" else "Straight down over the whole finished roof",
                        picks["drone-straight-down"]))
    if phase == "before":
        dmg = "pre_existing_damage"
        d = home.dmg
        hx, hy = home.spot("main-back", W * 0.55, g["Y1"] - g["HW"] * 0.45)
        out.append(shot(phase, "hail-bruises", "inspection", "roof-section:main-back", "Hail bruises and granule loss on the back slope",
                        near(home.on("main-back", hx, hy), [toward(0.4, 1.0, 1.3, 1.1), toward(-0.6, 0.6, 1.6, 1.1), (0, 0.3, 2.2)]), finding=dmg))
        (_p, mx, my), (_q, mx2, my2) = d["missing"][0], d["missing"][1]
        t = (home.on("main-front", mx, my) + home.on("main-front", mx2, my2)) / 2
        out.append(shot(phase, "missing-shingles", "inspection", "roof-section:main-front", "Wind-blown missing shingles, felt showing",
                        near(t, [(0.4, -1.4, 1.3), (-0.5, -1.2, 1.5), (0.2, -0.4, 2.0)]), finding=dmg))
        cx, cy = d["creased"][0]
        out.append(shot(phase, "creased-tabs", "inspection", "roof-section:main-front", "Creased and lifted shingle tabs",
                        near(home.on("main-front", cx, cy), [(0.4, -1.3, 1.1), (-0.5, -1.1, 1.3), (0.2, -0.4, 1.8)]), finding=dmg))
        x0, x1, ym, zr = home.ridge()
        out.append(shot(phase, "lifted-ridge-cap", "inspection", "accessory:ridge", "A ridge cap lifted by wind",
                        near(home.F(home.cap_x, ym, zr), [(1.2, -1.8, 0.9), (-1.2, -1.8, 1.0), (1.2, 1.8, 0.9)]), finding=dmg))
        bx, by = home.box_vents()[0]
        out.append(shot(phase, "box-vent-rust", "inspection", "accessory:box-vent-1", "Rusted box vent",
                        near(home.on("main-back", bx, by, 0.09), [(0.7, 1.4, 1.4), (-0.7, 1.4, 1.4), (0.2, 0.6, 1.9)]), line="ventilation", finding=dmg))
        px, py = home.pipes()[0]
        out.append(shot(phase, "pipe-boot-worn", "inspection", "accessory:plumbing-vent-1", "Worn, rusted pipe flashing",
                        near(home.on("main-back", px, py, 0.15), [(0.9, 0.9, 0.9), (-0.9, 0.9, 0.9), (0.3, 0.5, 1.4)]), line="flashing"))
        if home.wing:
            lo, hi = home.wing_valley()
            vm = lo.lerp(hi, 0.5)
            out.append(shot(phase, "valley-worn", "inspection", "accessory:valley-left", "The worn valley where the garage roof meets the main roof",
                            near(vm, [(-2.2, -2.0, 1.6), (-1.6, -2.6, 2.0), (-0.6, -1.2, 2.4)]), line="flashing"))
        out.append(shot(phase, "gutter-dent", "inspection", "accessory:gutter-front", "A dent in the front gutter",
                        near(home.dent, [(0.9, -2.0, 0.4), (-0.9, -2.0, 0.4), (0.0, -2.4, 0.9)]), line="gutters", finding=dmg))
        L = home.L
        side = L["facing"].cross(up)
        target = L["front"] + up * 2.2
        offs = [tuple(L["door"] + L["facing"] * (L["run"] + d) + side * k + up * z - target)
                for d, z in ((1.5, 1.6), (4.0, 1.6), (1.5, 2.6)) for k in (2.0, -2.0, 4.5, -4.5, 0.0, 7.0, -7.0)]
        out.append(shot(phase, "access-driveway", "inspection", None, "Access: the driveway and the street side for the dumpster",
                        first_clear_view(home, phone, target, offs, rigs, note, any_own=True), line="access"))
    if phase == "during":
        out.append(shot(phase, "drone-straight-down", "decking_repairs", "drone:straight-down",
                        "Tear-off: half the back slope down to the deck, the rest dried in", picks["drone-straight-down"]))
        out.append(shot(phase, "walk-around-front", "decking_repairs", "side:front", "Work in progress from the street", picks["side-front"]))
        L = home.L
        side = L["facing"].cross(up)
        target = (home.dumpster + L["front"] + up * 1.0) / 2
        offs = [tuple(L["door"] + L["facing"] * (L["run"] + d) + side * k + up * z - target)
                for d, z in ((3.0, 3.2), (6.0, 4.5), (1.0, 3.2)) for k in (6.0, -6.0, 9.0, -9.0, 3.0, -3.0, 0.0)]
        out.append(shot(phase, "dumpster-yard-protection", "decking_repairs", None, "The dumpster on boards in the drive, tarps over the shrubs",
                        first_clear_view(home, phone, target, offs, rigs, note, check=home.dumpster), line="access"))
        out.append(shot(phase, "plane-main-back", "decking_repairs", "roof-section:main-back", "The back slope: half torn off to the deck, half dried in",
                        above("main-back")))
        sx, sy = home.sheets[0]
        out.append(shot(phase, "deck-replaced-sheets", "decking_repairs", "roof-section:main-back", "Two rotted deck sheets replaced with new OSB",
                        near(home.on("main-back", sx, sy), [(0.5, 2.6, 2.6), (-0.5, 2.6, 2.6), (0, 1.2, 3.4)]), line="decking"))
        ex, ey = home.spot("main-back", home.under_x, g["Y1"] - 1.5, 1.0)
        eave_pt = home.on("main-back", ex, ey)
        out.append(shot(phase, "ice-water-eave", "underlayment_flashing", "accessory:eaves", "Ice and water shield 3 ft up from the eave, drip edge on",
                        near(eave_pt, [(0.6, 2.0, 1.4), (-0.6, 2.0, 1.4), (0, 1.0, 2.2)]), line="flashing"))
        if home.wing:
            lo, hi = home.wing_valley()
            out.append(shot(phase, "valley-ice-water", "underlayment_flashing", "accessory:valley-left", "Ice and water shield down the valley",
                            near(lo.lerp(hi, 0.5), [(-2.2, -2.0, 1.6), (-1.6, -2.6, 2.0), (-0.6, -1.2, 2.4)])))
        corner_x = (home.W + 1.0) if home.under_x > home.W / 2 else -1.0
        cx = home.spot("main-back", corner_x, g["Y1"], 0.0)[0]
        dp = home.F(cx, g["Y1"], g["zE"])
        sgn = 1 if corner_x > 0 else -1
        out.append(shot(phase, "drip-edge", "underlayment_flashing", "accessory:drip-edge", "New drip edge at the back eave",
                        near(dp, [(sgn * 1.6, 2.4, 0.15), (sgn * 2.4, 1.6, 0.4), (0.0, 2.6, 0.6)]), line="flashing"))
        under = [pid for pid in home.order if PHASE_ROOF["during"](pid) == "underlay"]
        if under:
            pid = under[0]
            out.append(shot(phase, f"plane-{pid}", "underlayment_flashing", f"roof-section:{pid}", f"Synthetic underlayment on {PLANE_WORDS[pid]}",
                            above(pid)))
        out.append(shot(phase, "plane-main-front", "underlayment_flashing", "roof-section:main-front",
                        f"Starter and the first courses of new {colour} shingles going on", above("main-front")))
    if phase == "after":
        x0, x1, ym, zr = home.ridge()
        rv = home.F((x0 + x1) / 2, ym, zr)
        out.append(shot(phase, "ridge-vent", "finished_cleanup", "accessory:ridge", "The new ridge vent on the main ridge",
                        near(rv, [(1.0, -2.2, 1.2), (-1.0, -2.2, 1.2), (1.0, 2.2, 1.2)])))
        px, py = home.pipes()[0]
        out.append(shot(phase, "pipe-boot", "finished_cleanup", "accessory:plumbing-vent-1", "New pipe boot on a plumbing vent",
                        near(home.on("main-back", px, py, 0.15), [(0.9, 0.9, 0.9), (-0.9, 0.9, 0.9), (0.3, 0.5, 1.4)])))
        out.append(shot(phase, "gutter-drip-edge", "finished_cleanup", "accessory:gutter-front", "Drip edge, fascia and gutter at the front eave",
                        near(home.dent, [(0.9, -2.0, 0.4), (-0.9, -2.0, 0.4), (0.0, -2.4, 0.9)])))
        if home.wing:
            lo, hi = home.wing_valley()
            out.append(shot(phase, "valley", "finished_cleanup", "accessory:valley-left", "New metal valley where the garage roof meets the main roof",
                            near(lo.lerp(hi, 0.5), [(-2.2, -2.0, 1.6), (-1.6, -2.6, 2.0), (-0.6, -1.2, 2.4)])))
        if home.hip:
            hp = home.F(x0, ym, zr)
            out.append(shot(phase, "hip-and-ridge-caps", "finished_cleanup", "accessory:ridge", "Hip and ridge caps where the left hips meet the ridge",
                            near(hp, [(-1.8, -2.6, 1.3), (-1.8, 2.6, 1.3), (-2.6, 0.0, 1.8)])))
    return out


# ---------------------------------------------------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------------------------------------------------
def check_measurements(scene_dir, lots):
    """Each home's measurements from this build must equal the committed fixtures byte for byte."""
    bad = []
    for n in lots:
        for f in ("house.rooftec.json", "roof-planes.json"):
            a = os.path.join(scene_dir, f"lot-{n:02d}", f)
            b = os.path.join(FIXTURES, f"lot-{n:02d}", f)
            if not (os.path.exists(a) and os.path.exists(b) and filecmp.cmp(a, b, shallow=False)):
                bad.append(f"lot-{n:02d}/{f}")
    if bad:
        raise SystemExit("measurements differ from fixtures/sample-missoula/culdesac: " + ", ".join(bad))


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--suite", required=True, help="a checkout of carson14dy/blender-suite at ac02c0b (read-only)")
    ap.add_argument("--out", required=True)
    ap.add_argument("--long-side", type=int, default=1200)
    ap.add_argument("--samples", type=int, default=128)
    ap.add_argument("--device", default="auto", choices=("auto", "gpu", "cpu"))
    ap.add_argument("--lots", default="", help="comma-separated lot numbers (default: the eleven homes other than lot 7)")
    ap.add_argument("--shots", default="", help="render only these (lot-NN/phase/shot, comma-separated); the manifests still list every shot")
    ap.add_argument("--status", default=None, help="append one progress line per image here")
    ap.add_argument("--jpeg-quality", type=int, default=92)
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
    import culdesac_photos as cp
    from PIL import Image

    want = sorted({int(x) for x in a.lots.split(",") if x.strip()} or {h["lot"] for h in cd.HOMES if not h.get("sample")})
    if cd.SAMPLE_LOT in want:
        raise SystemExit("lot 7 is the sample house: its phases come from build_house.py")
    os.makedirs(out, exist_ok=True)
    scene_dir = os.path.join(out, "_scene")
    lots = cd.build_scene(scene_dir)
    check_measurements(scene_dir, want)
    status(f"street built; measurements of lots {','.join(map(str, want))} equal the committed fixtures byte for byte")
    measured = {L["h"]["lot"]: L["project"]["measured"] for L in lots}
    shutil.rmtree(scene_dir)

    mats = shared_materials(bh)
    homes = {}
    for L in lots:
        if L["h"]["lot"] in want:
            home = Home(L, bh, cd, mats)
            home.geometry = geometry
            home.build()
            home.apply(None)
            homes[home.n] = home
    bh.setup_world_and_render(a.samples)
    used = blender_scene.setup_render(a.samples, a.device, seed=7)
    status(f"phases built for {len(homes)} homes; render device {used}; {a.samples} samples; long side {a.long_side} px")
    if a.device == "gpu" and used == "CPU":
        raise SystemExit("--device gpu was asked for but Cycles found no GPU; stopping instead of rendering on CPU")

    # Every camera first (so the total is known), each phase's close-ups placed with the home in that phase.
    plan = []
    for n, home in homes.items():
        note = lambda m, n=n: status(f"lot {n} {m}")
        doc = rigs.make_cameras(cp.rig_house(home.L, geometry, bh.FT)[0], a.long_side, n_ground=16, n_roof=12, rigs=("ground", "roof", "drone"))
        phone = next(c for c in doc["cameras"] if c["rig"] == "roof")
        drone = next(c for c in doc["cameras"] if c["rig"] == "drone" and c.get("shot") == "orbit1")
        picks = rig_picks(home, doc, cp, rigs, note)
        for phase in PHASES:
            home.apply(phase)
            for sh in phase_shots(home, phase, picks, phone, drone, rigs, note):
                sh["lot"] = n
                sh["file"] = f"{phase}/{sh['shot']}.jpg"
                plan.append(sh)
        home.apply(None)
    only = {x.strip() for x in a.shots.split(",") if x.strip()}
    todo = [sh for sh in plan if not only or f"lot-{sh['lot']:02d}/{sh['phase']}/{sh['shot']}" in only]
    status(f"images to render: {len(todo)} ({len(plan)} shots planned)")

    done = 0
    current = None
    for sh in todo:
        home = homes[sh["lot"]]
        if current != (sh["lot"], sh["phase"]):
            if current:
                homes[current[0]].apply(None)
            home.apply(sh["phase"])
            current = (sh["lot"], sh["phase"])
        cam = dict(sh["cam"])
        cam["image"] = f"lot-{sh['lot']:02d}/{sh['phase']}/{sh['shot']}.png"
        log = render.render_cameras({"cameras": [cam]}, out, [cam], 7 + done)
        png = os.path.join(out, cam["image"])
        Image.open(png).convert("RGB").save(png[:-4] + ".jpg", quality=a.jpeg_quality, optimize=True)
        os.remove(png)
        done += 1
        status(f"{done}/{len(todo)} lot-{sh['lot']:02d}/{sh['file']} {log['per_image'][0]['render_s']:.1f}s")
    if current:
        homes[current[0]].apply(None)
    shutil.rmtree(os.path.join(out, "renders"), ignore_errors=True)  # render_cameras' scratch folder (its raw frames are deleted)

    # The manifests.
    index = {"synthetic": True, "note": "Synthetic cul-de-sac homes, not real properties: each home through a full roof replacement. "
             "Made by " + SCRIPT + " with carson14dy/blender-suite (ac02c0b) virtual-homes rigs, used unchanged.",
             "render": {"longSidePx": a.long_side, "samples": a.samples, "device": used}, "lots": []}
    for n, home in homes.items():
        photos = []
        for sh in plan:
            if sh["lot"] != n:
                continue
            c = sh["cam"]
            path = os.path.join(out, f"lot-{n:02d}", sh["file"])
            size = Image.open(path).size if os.path.exists(path) else (c["intrinsics"]["width"], c["intrinsics"]["height"])
            photos.append({k: sh[k] for k in ("phase", "shot", "stage", "group", "inspectionLine", "finding", "description", "file")}
                          | {"width": size[0], "height": size[1], "captureDay": CAPTURE_DAY[sh["phase"]],
                             "camera": {"poseFrom": c["poseFrom"], "rig": c["rig"], "rigShot": c.get("rigShot"), "device": c["device"],
                                        "intrinsics": {k: c["intrinsics"][k] for k in ("model", "width", "height", "fx", "fy", "cx", "cy", "k1", "k2", "p1", "p2")},
                                        "pose": {k: c["pose"][k] for k in ("center", "R", "t", "qvec")}, "lookAt": [round(v, 4) for v in c["look_at"]]}})
        h = home.h
        manifest = {
            "synthetic": True,
            "note": f"Synthetic cul-de-sac home, lot {n} ({h['style']}), not a real property. Rendered photos of a sample roof replacement. "
                    "stage keys are the app's upload stages (packages/domain/src/photos.ts), groups follow docs/spec/photo-contract.md 7a, "
                    "inspectionLine and finding are packages/domain/src/inspection.ts keys, captureDay is days after the first visit. "
                    "camera.pose is world->camera R and t (OpenCV axes) and the camera centre, in the cul-de-sac's scene frame (metres, "
                    "x east, y north, z up); intrinsics are in pixels of the rendered image.",
            "lot": n,
            "roofShape": "hip" if home.hip else "gable",
            "garageWing": bool(home.wing),
            "planes": home.order,
            "beforeColour": home.before_colour,
            "afterColour": home.after_colour,
            "fixturesShow": home.current,
            "measured": measured[n],
            "studioFile": f"../../culdesac/lot-{n:02d}/house.rooftec.json",
            "photos": photos,
        }
        lot_dir = os.path.join(out, f"lot-{n:02d}")
        os.makedirs(lot_dir, exist_ok=True)
        with open(os.path.join(lot_dir, "manifest.json"), "w") as fh:
            json.dump(manifest, fh, indent=1)
            fh.write("\n")
        index["lots"].append({"lot": n, "beforeColour": home.before_colour, "afterColour": home.after_colour, "fixturesShow": home.current,
                              "photos": len(photos), "manifest": f"lot-{n:02d}/manifest.json"})
    with open(os.path.join(out, "manifest.json"), "w") as fh:
        json.dump(index, fh, indent=1)
        fh.write("\n")
    status(f"RENDERED {done}/{len(todo)} images, {len(plan)} shots in the manifests, in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
