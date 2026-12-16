# SPDX-License-Identifier: GPL-2.0-or-later
#
# Synthetic Missoula cul-de-sac for Rooftec testing: twelve made-up homes on a made-up street. NOT real properties; no
# real house, street or address is copied. The sample house (build_house.py) is one of the twelve, on the bulb.
#
# Run with Blender (GPL) as a separate program; nothing here is imported by the app or shipped in any client (W9):
#
#   blender -b --factory-startup -P scripts/sample-house/culdesac.py -- --out fixtures/sample-missoula/culdesac
#
# Options after "--": --samples N (default 48), --skip-render (measurements, .glb and manifest only), --only NAME
# (render one view: aerial, oblique, street or lot-07). Every home's roof is measured from its own built mesh with the
# same measure_roof as the sample house, and written as a Roof Layer Studio project file in lot-NN/house.rooftec.json.

import argparse
import json
import math
import os
import random
import sys
import time

import bpy  # first: with the bpy module (pip install bpy), bmesh and mathutils exist only after bpy is imported
import bmesh
from mathutils import Matrix, Vector, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_house as bh  # noqa: E402  (the sample house and the shared helpers)

FT = bh.FT
SCRIPT = "scripts/sample-house/culdesac.py"

# ---------------------------------------------------------------------------------------------------------------------
# The street, in metres. y runs north. A main avenue runs east-west along y = 0; the cul-de-sac leaves it at x = 0,
# runs 135 m north and ends in a turnaround bulb 30 m across.
# ---------------------------------------------------------------------------------------------------------------------
AVENUE_HALF = 6.0  # two lanes, 12 m curb to curb
STREET_HALF = 5.0  # the cul-de-sac, 10 m curb to curb
STREET_END = 135.0
BULB = Vector((0.0, 140.0, 0.0))
BULB_R = 15.0
SETBACK = 8.0  # curb to the house's front-most wall
LOT_DEPTH = 36.0  # curb to the back fence on the side lots
SIDE_LOTS_Y = (14.0, 38.0, 62.0, 86.0, 110.0)  # side-lot boundaries along the street (24 m frontage, ~0.21 acre)
BULB_ANGLES = (168.0, 124.0, 56.0, 12.0)  # bulb lots, degrees from east, fanned around the turnaround

# ---------------------------------------------------------------------------------------------------------------------
# The twelve homes. Dimensions in feet. Lots 1-4 are on the west side (south to north), 5-8 on the bulb (west to east),
# 9-12 on the east side (north to south). Lot 7 is the sample house from build_house.py.
# ---------------------------------------------------------------------------------------------------------------------
SAMPLE_LOT = 7
ROOF_COLOURS = {
    "charcoal": ((0.06, 0.06, 0.065), (0.14, 0.14, 0.15)),
    "weathered wood": ((0.075, 0.068, 0.062), (0.16, 0.145, 0.125)),
    "brown": ((0.10, 0.065, 0.04), (0.19, 0.13, 0.08)),
    "light gray": ((0.17, 0.17, 0.17), (0.30, 0.30, 0.29)),
    "terracotta": ((0.30, 0.12, 0.06), (0.46, 0.22, 0.12)),
}
HOMES = [
    dict(lot=1, style="ranch", W=48, D=28, stories=1, floor=2, roof="gable", pitch=5, garage="front-right", siding=(0.55, 0.47, 0.36),
         roof_colour="weathered wood", condition="good", built=1972),
    dict(lot=2, style="split-level", W=44, D=30, stories=1, floor=4, roof="gable", pitch=6, garage="wing-left",
         wing=dict(x0=3, x1=27, depth=20, pitch=6), siding=(0.42, 0.48, 0.55), roof_colour="charcoal", condition="aged", built=1968),
    dict(lot=3, style="two-story", W=40, D=30, stories=2, floor=2, roof="hip", pitch=6, garage="front-left", siding=(0.72, 0.72, 0.70),
         roof_colour="charcoal", condition="new", built=1984),
    dict(lot=4, style="ranch", W=52, D=26, stories=1, floor=2, roof="hip", pitch=5, garage="wing-right",
         wing=dict(x0=24, x1=48, depth=22, pitch=5), siding=(0.50, 0.40, 0.30), roof_colour="brown", condition="aged", built=1975),
    dict(lot=5, style="raised ranch", W=46, D=28, stories=1, floor=4.5, roof="gable", pitch=4, garage="none", siding=(0.80, 0.76, 0.58),
         roof_colour="light gray", condition="worn", built=1966),
    dict(lot=6, style="ranch", W=50, D=28, stories=1, floor=2, roof="hip", pitch=4, garage="front-left", siding=(0.78, 0.74, 0.66),
         roof_colour="terracotta", condition="worn", built=1963),
    dict(lot=7, style="ranch", sample=True, roof="hip", pitch=7, garage="wing-right", roof_colour="weathered wood", condition="worn", built=1971),
    dict(lot=8, style="two-story", W=42, D=28, stories=2, floor=2, roof="gable", pitch=8, garage="front-right", siding=(0.36, 0.42, 0.36),
         roof_colour="weathered wood", condition="good", built=1988),
    dict(lot=9, style="ranch", W=56, D=26, stories=1, floor=2, roof="gable", pitch=6, garage="wing-right",
         wing=dict(x0=30, x1=53, depth=20, pitch=6), siding=(0.62, 0.60, 0.56), roof_colour="light gray", condition="aged", built=1979),
    dict(lot=10, style="split-level", W=46, D=30, stories=1, floor=4, roof="hip", pitch=6, garage="front-right", siding=(0.60, 0.50, 0.40),
         roof_colour="brown", condition="good", built=1977),
    dict(lot=11, style="ranch", W=50, D=28, stories=1, floor=2, roof="hip", pitch=7, garage="wing-left",
         wing=dict(x0=4, x1=26, depth=20, pitch=7), siding=(0.47, 0.52, 0.58), roof_colour="charcoal", condition="worn", built=1970),
    dict(lot=12, style="two-story", W=38, D=30, stories=2, floor=2, roof="hip", pitch=5, garage="front-left", siding=(0.84, 0.82, 0.76),
         roof_colour="brown", condition="new", built=1986),
]
WALL = 8.0  # storey height, feet
OH = 1.5  # overhang, feet


def F(x, y, z=0.0):
    return Vector((x * FT, y * FT, z * FT))


# ---------------------------------------------------------------------------------------------------------------------
# Materials (procedural; shared helpers come from build_house.py)
# ---------------------------------------------------------------------------------------------------------------------
def math_node(nt, op, *args):
    n = nt.nodes.new("ShaderNodeMath")
    n.operation = op
    for i, x in enumerate(args):
        if isinstance(x, (int, float)):
            n.inputs[i].default_value = x
        else:
            nt.links.new(x, n.inputs[i])
    return n.outputs[0]


def worn(m):
    """Granule loss, dark streaks and hail bruises on an old roof."""
    nt = m.node_tree
    b = bh.principled(m)
    src = b.inputs["Base Color"].links[0].from_socket
    tc = nt.nodes.new("ShaderNodeTexCoord")
    patch = nt.nodes.new("ShaderNodeTexNoise")
    patch.inputs["Scale"].default_value = 0.8
    patch.inputs["Detail"].default_value = 4.0
    nt.links.new(tc.outputs["UV"], patch.inputs["Vector"])
    rng = nt.nodes.new("ShaderNodeMapRange")
    rng.inputs["From Min"].default_value, rng.inputs["From Max"].default_value = 0.55, 0.68
    nt.links.new(patch.outputs["Fac"], rng.inputs["Value"])
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    nt.links.new(math_node(nt, "MULTIPLY", rng.outputs["Result"], 0.7), bh.socket(mix.inputs, "Factor", "VALUE"))
    nt.links.new(src, bh.socket(mix.inputs, "A", "RGBA"))
    bh.socket(mix.inputs, "B", "RGBA").default_value = (0.035, 0.033, 0.03, 1)
    nt.links.new(bh.socket(mix.outputs, "Result", "RGBA"), b.inputs["Base Color"])
    return m


def roof_material(name, colour, condition):
    a, b = ROOF_COLOURS[colour]
    fade = {"new": 0.0, "good": 0.06, "aged": 0.14, "worn": 0.2}[condition]
    a = tuple(c + fade * (0.5 - c) for c in a)
    b = tuple(c + fade * (0.5 - c) for c in b)
    m = bh.shingle_material(name, a, b)
    return worn(m) if condition == "worn" else m


def leaf_material(name, a, b):
    m = bh.material(name, tuple((x + y) / 2 for x, y in zip(a, b)), rough=0.9)
    nt = m.node_tree
    n = nt.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = 3.0
    n.inputs["Detail"].default_value = 6.0
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (*a, 1)
    ramp.color_ramp.elements[1].color = (*b, 1)
    nt.links.new(n.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bh.principled(m).inputs["Base Color"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.9
    nt.links.new(n.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bh.principled(m).inputs["Normal"])
    return m


def make_materials():
    M = bh.material
    return {
        "siding": bh.siding_material("Siding", (0.42, 0.47, 0.40)),
        "trim": M("Trim", (0.85, 0.84, 0.80), rough=0.5),
        "foundation": M("Concrete", (0.50, 0.49, 0.46), rough=0.9),
        "concrete": M("Flatwork", (0.60, 0.59, 0.56), rough=0.9),
        "asphalt": M("Asphalt", (0.07, 0.07, 0.075), rough=0.9),
        "curb": M("Curb", (0.55, 0.54, 0.52), rough=0.9),
        "yellow": M("Centre line", (0.75, 0.55, 0.05), rough=0.6),
        "white_line": M("Edge line", (0.80, 0.80, 0.78), rough=0.6),
        "gravel": M("Gravel path", (0.45, 0.42, 0.37), rough=1.0),
        "glass": M("Glass", (0.03, 0.04, 0.05), rough=0.05),
        "door": M("Front door", (0.32, 0.09, 0.06), rough=0.4),
        "garage_door": bh.garage_door_material(),
        "vent": M("Gable vent", (0.15, 0.15, 0.15), rough=0.6),
        "gutter": M("Gutter", (0.80, 0.80, 0.77), rough=0.35, metal=0.3),
        "pipe": M("Vent pipe", (0.05, 0.05, 0.05), rough=0.5),
        "boot": M("Flashing", (0.06, 0.06, 0.06), rough=0.6),
        "flue": M("Flue", (0.55, 0.56, 0.57), rough=0.3, metal=1.0),
        "deck": M("Cedar", (0.36, 0.22, 0.13), rough=0.7),
        "cap": M("Ridge cap", (0.10, 0.095, 0.09), rough=0.9),
        "old_cap": M("Old ridge cap", (0.22, 0.21, 0.19), rough=0.95),
        "valley_metal": M("Valley metal", (0.13, 0.10, 0.08), rough=0.45, metal=0.5),
        "rust": M("Rusted metal", (0.20, 0.10, 0.055), rough=0.85),
        "wood_fence": M("Fence boards", (0.38, 0.27, 0.17), rough=0.85),
        "chain_link": M("Chain link", (0.45, 0.46, 0.47), rough=0.5, metal=1.0),
        "lawn": bh.grass_material(),
        "bark": M("Bark", (0.20, 0.12, 0.08), rough=0.9),
        "conifer": bh.conifer_material(),
        "leaves": leaf_material("Leaves", (0.07, 0.13, 0.04), (0.20, 0.28, 0.08)),
        "leaves2": leaf_material("Leaves (maple)", (0.10, 0.15, 0.05), (0.26, 0.30, 0.10)),
        "mountains": bh.mountain_material(),
        "tyre": M("Tyre", (0.02, 0.02, 0.02), rough=0.8),
    }


# ---------------------------------------------------------------------------------------------------------------------
# A generated home's roof: the same construction as the sample house (welded n-gons, one per plane), for a hip or gable
# main roof with an optional front garage wing (a front gable dying into the main front plane in two valleys).
# ---------------------------------------------------------------------------------------------------------------------
def roof_geometry(h):
    s = h["pitch"] / 12.0
    W, D = h["W"], h["D"]
    X0, X1, Y0, Y1 = -OH, W + OH, -OH, D + OH
    HW = (Y1 - Y0) / 2.0
    YM = Y0 + HW
    zE = h["floor"] + WALL * h["stories"] - OH * s
    g = dict(s=s, X0=X0, X1=X1, Y0=Y0, Y1=Y1, HW=HW, YM=YM, zE=zE, zR=zE + HW * s)
    hip = h["roof"] == "hip"
    assert not hip or W > D, f"lot {h['lot']}: a hip roof needs the long side across the front"
    planes = []
    front = [(X0, Y0)]
    wing = h.get("wing")
    if wing:
        sg = wing["pitch"] / 12.0
        GX0, GX1 = wing["x0"] - OH, wing["x1"] + OH
        GXM = (GX0 + GX1) / 2.0
        GY0 = -wing["depth"] - OH
        zGR = zE + (GXM - GX0) * sg
        GYM = Y0 + (zGR - zE) / s
        assert X0 + 0.5 < GX0 and GX1 < X1 - 0.5, f"lot {h['lot']}: the wing must leave main eave on both sides"
        assert GYM < YM, f"lot {h['lot']}: the wing ridge must stay below the main ridge"
        if hip:
            assert X0 + (GYM - Y0) < GXM < X1 - (GYM - Y0), f"lot {h['lot']}: the wing ridge must meet the front plane between the hips"
        g.update(sg=sg, GX0=GX0, GX1=GX1, GXM=GXM, GY0=GY0, zGR=zGR, GYM=GYM)
        front += [(GX0, Y0), (GXM, GYM), (GX1, Y0)]
    front += [(X1, Y0)] + ([(X1 - HW, YM), (X0 + HW, YM)] if hip else [(X1, YM), (X0, YM)])
    planes.append(("main-front", "Main roof, front", lambda x, y: zE + s * (y - Y0), front))
    back = [(X1, Y1), (X0, Y1)] + ([(X0 + HW, YM), (X1 - HW, YM)] if hip else [(X0, YM), (X1, YM)])
    planes.append(("main-back", "Main roof, back", lambda x, y: zE + s * (Y1 - y), back))
    if hip:
        planes.append(("main-right", "Main roof, right hip end", lambda x, y: zE + s * (X1 - x), [(X1, Y0), (X1, Y1), (X1 - HW, YM)]))
        planes.append(("main-left", "Main roof, left hip end", lambda x, y: zE + s * (x - X0), [(X0, Y1), (X0, Y0), (X0 + HW, YM)]))
    if wing:
        GX0, GX1, GXM, GY0, GYM, sg = g["GX0"], g["GX1"], g["GXM"], g["GY0"], g["GYM"], g["sg"]
        planes.append(("garage-left", "Garage roof, left", lambda x, y: zE + sg * (x - GX0), [(GX0, GY0), (GX0, Y0), (GXM, GYM), (GXM, GY0)]))
        planes.append(("garage-right", "Garage roof, right", lambda x, y: zE + sg * (GX1 - x), [(GXM, GY0), (GXM, GYM), (GX1, Y0), (GX1, GY0)]))
    return g, planes


def roof_mesh(name, planes, coll, mat):
    keys, verts, faces = {}, [], []
    for _pid, _name, zfn, outline in planes:
        pts = list(outline)
        if sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(pts, pts[1:] + pts[:1])) < 0:
            pts.reverse()
        face = []
        for x, y in pts:
            key = (round(x, 6), round(y, 6))
            if key in keys:
                i = keys[key]
                assert abs(verts[i].z - zfn(x, y) * FT) < 1e-6, f"{name}: planes disagree at {key}"
            else:
                i = keys[key] = len(verts)
                verts.append(F(x, y, zfn(x, y)))
            face.append(i)
        faces.append(face)
    obj = bh.mesh_obj(name, verts, faces, coll, mat)
    attr = obj.data.attributes.new("plane", "INT", "FACE")
    for i in range(len(faces)):
        attr.data[i].value = i
    uv = obj.data.uv_layers.new(name="UVMap")
    for poly in obj.data.polygons:
        n = poly.normal
        horiz = Vector((n.x, n.y, 0)).normalized()
        along = Vector((-horiz.y, horiz.x, 0))
        up = n.cross(along).normalized()
        if up.z < 0:
            up = -up
        cos = [obj.data.vertices[obj.data.loops[li].vertex_index].co for li in poly.loop_indices]
        v0 = min(co.dot(up) for co in cos)
        for li, co in zip(poly.loop_indices, cos):
            uv.data[li].uv = (co.dot(along), co.dot(up) - v0)
    return obj


def boundary_edges(roof):
    """(kind, a, b, outward) for every eave and rake: outward is level and away from the roof."""
    bm = bmesh.new()
    bm.from_mesh(roof.data)
    bm.normal_update()
    out = []
    for e in bm.edges:
        if len(e.link_faces) != 1:
            continue
        f = e.link_faces[0]
        loop = next(lp for lp in f.loops if lp.edge == e)
        a, b = loop.vert.co.copy(), loop.link_loop_next.vert.co.copy()
        inward = f.normal.cross(b - a)
        away = -Vector((inward.x, inward.y, 0)).normalized()
        out.append(("eave" if abs(a.z - b.z) < 1e-4 else "rake", a, b, away))
    bm.free()
    return out


# ---------------------------------------------------------------------------------------------------------------------
# A generated home, built at its own origin: x along the front wall, y into the house, the front facing -y.
# ---------------------------------------------------------------------------------------------------------------------
def gable_prism(name, base_a, base_b, apex, depth_dir, coll, mat):
    tri = [base_a, base_b, apex]
    back = [v + depth_dir * 0.3 for v in tri]
    return bh.mesh_obj(name, tri + back, [(0, 1, 2), (5, 4, 3), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)], coll, mat)


def build_home(h, coll, mats, siding):
    g, planes = roof_geometry(h)
    W, D = h["W"], h["D"]
    roof = roof_mesh(f"Roof lot {h['lot']}", planes, coll, h["roof_mat"])
    measured = bh.measure_roof(roof, planes)
    plate = h["floor"] + WALL * h["stories"]
    up = Vector((0, 0, 1))
    trim, glass, found = mats["trim"], mats["glass"], mats["foundation"]
    # Walls.
    bh.box("Foundation", F(W / 2, D / 2, h["floor"] / 2), (W * FT + 0.04, D * FT + 0.04, h["floor"] * FT), coll, found)
    bh.box("Walls", F(W / 2, D / 2, (h["floor"] + plate) / 2), (W * FT, D * FT, (plate - h["floor"]) * FT), coll, siding)
    drop = Vector((0, 0, -0.07))
    low = Vector((0, 0, -0.03))
    if h["roof"] == "gable":
        for x, inward in ((0.0, Vector((1, 0, 0))), (W, Vector((-1, 0, 0)))):
            apex = F(x, D / 2, g["zE"] + g["s"] * (D / 2 - g["Y0"])) + drop  # the roof surface over the wall's middle
            gable_prism("Gable end", F(x, 0, plate) + low, F(x, D, plate) + low, apex, inward, coll, siding)
            bh.opening("Gable vent", F(x, D / 2, plate + 3.0), -inward, (0, 1, 0), 0.5, 0.4, coll, trim, mats["vent"], mullion=False)
    wing = h.get("wing")
    if wing:
        z_gplate = g["zE"] + OH * g["sg"]
        x0, x1, dep = wing["x0"], wing["x1"], wing["depth"]
        bh.box("Garage slab", F((x0 + x1) / 2, -dep / 2, 0.15), ((x1 - x0) * FT + 0.04, dep * FT + 0.04, 0.3 * FT), coll, found)
        bh.box("Garage walls", F((x0 + x1) / 2, -dep / 2, (0.3 + z_gplate) / 2), ((x1 - x0) * FT, dep * FT, (z_gplate - 0.3) * FT), coll, siding)
        gable_prism("Garage gable", F(x0, -dep, z_gplate) + low, F(x1, -dep, z_gplate) + low, F((x0 + x1) / 2, -dep, g["zGR"]) + drop,
                    Vector((0, 1, 0)), coll, siding)
        door_c = ((x0 + x1) / 2, -dep)
        bh.opening("Garage door", F(door_c[0], door_c[1], 0.3 + 3.5), (0, -1, 0), (1, 0, 0), 16 * FT, 7 * FT, coll, trim, mats["garage_door"], mullion=False)
        busy = (x0 - 2, x1 + 2)
    elif h["garage"] in ("front-left", "front-right"):
        gx = 11.0 if h["garage"] == "front-left" else W - 11.0
        door_c = (gx, 0.0)
        bh.opening("Garage door", F(gx, 0, 0.3 + 3.5), (0, -1, 0), (1, 0, 0), 16 * FT, 7 * FT, coll, trim, mats["garage_door"], mullion=False)
        busy = (gx - 10, gx + 10)
    else:
        door_c = (-8.0, -6.0)  # a parking pad beside the house, on the side away from lot 6
        busy = (W, W)
    # Front door away from the garage, then windows wherever the front wall is free.
    if h["garage"] == "none":
        fd = W * 0.45
    elif (busy[0] + busy[1]) / 2 > W / 2:
        fd = busy[0] - 5.0
    else:
        fd = busy[1] + 5.0
    bh.opening("Front door", F(fd, 0, h["floor"] + 3.35), (0, -1, 0), (1, 0, 0), 0.92, 2.04, coll, trim, mats["door"], mullion=False)
    bh.box("Stoop", F(fd, -2.5, h["floor"] / 2), (1.8, 5 * FT, h["floor"] * FT), coll, found)
    sill = h["floor"] + 3.0
    for x in [4.0 + 9.0 * i for i in range(int((W - 6) // 9) + 1)]:
        if abs(x - fd) < 4 or busy[0] - 3 < x < busy[1] + 3 or x > W - 3:
            continue
        bh.opening("Window", F(x, 0, sill + 2.0), (0, -1, 0), (1, 0, 0), 1.2, 1.2, coll, trim, glass)
    for x in [5.0 + 10.0 * i for i in range(int((W - 8) // 10) + 1)]:
        if x > W - 4:
            continue
        bh.opening("Back window", F(x, D, sill + 2.0), (0, 1, 0), (-1, 0, 0), 1.2, 1.2, coll, trim, glass)
        if h["stories"] == 2:
            bh.opening("Back window up", F(x, D, sill + WALL + 2.0), (0, 1, 0), (-1, 0, 0), 1.2, 1.2, coll, trim, glass)
    if h["stories"] == 2:
        for x in [6.0 + 10.0 * i for i in range(int((W - 8) // 10) + 1)]:
            if x < W - 4:
                bh.opening("Window up", F(x, 0, sill + WALL + 2.0), (0, -1, 0), (1, 0, 0), 1.2, 1.2, coll, trim, glass)
    if h["floor"] >= 4:  # split-level and raised ranch: lower-level windows in the exposed foundation
        for x in (6.0, W - 6.0):
            if not busy[0] - 3 < x < busy[1] + 3:
                bh.opening("Lower window", F(x, 0, 2.2), (0, -1, 0), (1, 0, 0), 1.0, 0.6, coll, trim, glass)
    for x, n in ((0.0, (-1, 0, 0)), (W, (1, 0, 0))):
        bh.opening("Side window", F(x, D * 0.6, sill + 2.0), n, (0, -n[0], 0), 1.0, 1.0, coll, trim, glass)
    # Back deck or patio.
    if h["lot"] % 2:
        bh.box("Deck", F(W * 0.4, D + 6, h["floor"] - 0.3), (14 * FT, 12 * FT, 0.1), coll, mats["deck"])
    else:
        bh.box("Patio", F(W * 0.5, D + 6, 0.1), (16 * FT, 12 * FT, 0.06), coll, mats["concrete"])
    # Roof trim on the measured lines.
    cap = mats["old_cap"] if h["condition"] in ("aged", "worn") else mats["cap"]
    for kind, a, b, sides in bh.folded_strips(roof, ("ridge", "hip", "valley")):
        if kind == "valley":
            lo, hi = (a, b) if a.z < b.z else (b, a)
            hi = hi - (hi - lo).normalized() * 0.45
            bh.folded("Valley metal", lo, hi, sides, 0.22, 0.004, coll, mats["valley_metal"], 0.002)
        else:
            bh.folded("Ridge cap", a, b, sides, 0.17, 0.025, coll, cap, 0.02)
    for kind, a, b, away in boundary_edges(roof):
        bh.beam("Fascia", a + away * 0.015 - up * 0.1, b + away * 0.015 - up * 0.1, 0.03, 0.2, up, coll, trim)
        if kind == "eave":
            bh.beam("Gutter", a + away * 0.09 - up * 0.1, b + away * 0.09 - up * 0.1, 0.13, 0.12, up, coll, mats["gutter"])
    for fx, fy in ((0.3, 0.72), (0.62, 0.68)):
        x, y = W * fx, D * fy
        z = g["zE"] + g["s"] * (g["Y1"] - y)
        bh.cylinder("Plumbing vent", F(x, y, z) - Vector((0, 0, 0.1)), 0.045, 0.45, coll, mats["pipe"])
    solid = roof.modifiers.new("Thickness", "SOLIDIFY")
    solid.thickness, solid.offset = 0.06, -1.0
    front_y = -(wing["depth"] if wing else 0.0)
    return roof, measured, {"door": door_c, "front_y": front_y, "W": W, "D": D, "fd": fd, "plate": plate}


def build_sample(coll, mats, roof_mat):
    """The sample house from build_house.py, unchanged in shape, with this neighbourhood's worn roof on it."""
    m = dict(mats)
    m["shingle"] = roof_mat
    m["cap"] = mats["old_cap"]
    roof = bh.build_roof(coll, [roof_mat])
    measured = bh.measure_roof(roof)
    solid = roof.modifiers.new("Thickness", "SOLIDIFY")
    solid.thickness, solid.offset = 0.06, -1.0
    bh.build_house(coll, m)
    bh.build_roof_trim(measured[1], coll, m)
    bh.add_roof_items(coll, m)
    bh.caps_and_valleys(roof, coll, mats["old_cap"], mats["valley_metal"])  # the old roof, as in the sample's "before" phase
    bh.boots_and_flashing(coll, mats["rust"], mats["rust"])
    door = (bh.GXM, bh.GAR_FRONT)
    return roof, measured, {"door": door, "front_y": bh.GAR_FRONT, "W": bh.HOUSE_W, "D": bh.HOUSE_D, "fd": 23.0, "plate": bh.FLOOR_Z + bh.WALL_H}


# ---------------------------------------------------------------------------------------------------------------------
# Lots
# ---------------------------------------------------------------------------------------------------------------------
def lot_frame(lot):
    """(anchor on the front setback line, facing: the level unit vector from the house toward the street)."""
    if lot <= 4:
        y = (SIDE_LOTS_Y[lot - 1] + SIDE_LOTS_Y[lot]) / 2
        return Vector((-STREET_HALF - SETBACK, y, 0)), Vector((1, 0, 0))
    if lot >= 9:
        i = 12 - lot  # 9..12 run north to south
        y = (SIDE_LOTS_Y[i] + SIDE_LOTS_Y[i + 1]) / 2
        return Vector((STREET_HALF + SETBACK, y, 0)), Vector((-1, 0, 0))
    phi = math.radians(BULB_ANGLES[lot - 5])
    out = Vector((math.cos(phi), math.sin(phi), 0))
    return BULB + out * (BULB_R + SETBACK + 1.0), -out


def place(empty, anchor, facing, info):
    """Rotate the home so its front (-y) faces `facing`, with the front-most wall's centre on `anchor`."""
    rot = math.atan2(facing.y, facing.x) + math.pi / 2
    R = Matrix.Rotation(rot, 4, "Z")
    local = F(info["W"] / 2, info["front_y"])
    empty.matrix_world = Matrix.Translation(anchor - (R @ local)) @ R
    return R


def to_world(empty, p):
    return empty.matrix_world @ p


def street_distance(p, facing):
    """How far from p, walking along `facing`, to the curb."""
    if abs(facing.y) < 1e-6 and p.y < STREET_END:  # side lots: the curb is a straight line
        return (abs(p.x) - STREET_HALF) if abs(p.x) > STREET_HALF else 0.0
    d = p - BULB
    d.z = 0
    b = d.dot(facing)
    c = d.length_squared - BULB_R ** 2
    return max(0.0, -b - math.sqrt(max(0.0, b * b - c)))


# ---------------------------------------------------------------------------------------------------------------------
# The street, yards, trees, fences and cars
# ---------------------------------------------------------------------------------------------------------------------
def disc(name, centre, r, z, h, coll, mat, segs=64):
    verts = [Vector((centre.x + r * math.cos(2 * math.pi * i / segs), centre.y + r * math.sin(2 * math.pi * i / segs), z)) for i in range(segs)]
    top = [v + Vector((0, 0, h)) for v in verts]
    faces = [tuple(range(segs, 2 * segs)), tuple(reversed(range(segs)))] + [(i, (i + 1) % segs, segs + (i + 1) % segs, segs + i) for i in range(segs)]
    return bh.mesh_obj(name, verts + top, faces, coll, mat)


def deciduous(name, base, height, coll, mats, rnd):
    bh.cylinder(name + " trunk", base, 0.025 * height + 0.1, height * 0.55, coll, mats["bark"], segments=8)
    leaves = mats["leaves"] if rnd.random() < 0.6 else mats["leaves2"]
    crown = height * (0.28 + 0.06 * rnd.random())
    for i in range(5):
        off = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.3, 0.5))) * crown * 0.45
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=crown * rnd.uniform(0.55, 0.8), location=base + Vector((0, 0, height * 0.68)) + off)
        o = bpy.context.active_object
        o.name = f"{name} crown {i + 1}"
        o.data.materials.append(leaves)
        for c in o.users_collection:
            c.objects.unlink(o)
        coll.objects.link(o)


def conifer(name, base, h, coll, mats, rnd):
    bh.cylinder(name + " trunk", base, 0.04 * h ** 0.8, h * 0.3, coll, mats["bark"], segments=8)
    for t in range(8):
        r = h * 0.2 * (1 - t / 7 * 0.85) * (0.9 + 0.2 * rnd.random())
        bh.cone(f"{name} tier {t + 1}", base + Vector((0, 0, h * (0.12 + 0.1 * t))), r, h * 0.22, coll, mats["conifer"], segments=16, jitter=0.5)


def fence(name, a, b, coll, mats, kind):
    a, b = Vector(a), Vector(b)
    L = (b - a).length
    up = Vector((0, 0, 1))
    mat = mats["wood_fence"] if kind == "wood" else mats["chain_link"]
    hgt = 1.8 if kind == "wood" else 1.2
    if kind == "wood":
        bh.beam(name, a + up * hgt / 2, b + up * hgt / 2, 0.03, hgt, up, coll, mat)
    else:
        bh.beam(name + " rail", a + up * hgt, b + up * hgt, 0.04, 0.04, up, coll, mat)
        bh.beam(name + " mesh", a + up * hgt / 2, b + up * hgt / 2, 0.005, hgt, up, coll, mats["chain_link_mesh"])
    for i in range(int(L // 2.4) + 1):
        p = a.lerp(b, min(1.0, i * 2.4 / L))
        bh.box(name + " post", p + up * (hgt + 0.1) / 2, (0.1, 0.1, hgt + 0.1), coll, mat)


def car(name, at, heading, colour, coll, mats):
    R = Matrix.Rotation(heading, 3, "Z")
    body = bh.material(f"{name} paint", colour, rough=0.25, metal=0.6)
    bh.box(name + " body", at + R @ Vector((0, 0, 0.62)), (4.6, 1.8, 0.65), coll, body, R)
    bh.box(name + " cabin", at + R @ Vector((-0.25, 0, 1.18)), (2.5, 1.6, 0.55), coll, mats["glass"], R)
    for x in (-1.45, 1.45):
        for y in (-0.82, 0.82):
            w = bh.cylinder(name + " wheel", Vector((0, 0, 0)), 0.33, 0.22, coll, mats["tyre"], segments=12)
            w.matrix_world = Matrix.Translation(at + R @ Vector((x, y - 0.11, 0.33))) @ R.to_4x4() @ Matrix.Rotation(math.pi / 2, 4, "X")


def build_streets(coll, mats):
    up = Vector((0, 0, 1))
    bh.mesh_obj("Ground", [(-1200, -1200, 0), (1200, -1200, 0), (1200, 1200, 0), (-1200, 1200, 0)], [(0, 1, 2, 3)], coll, mats["lawn"])
    # The avenue: asphalt, a double yellow centre line, edge lines, curbs and sidewalks on both sides.
    bh.box("Avenue", (0, 0, 0.0), (500, 2 * AVENUE_HALF, 0.04), coll, mats["asphalt"])
    for dy in (-0.12, 0.12):
        bh.box("Centre line", (0, dy, 0.022), (500, 0.1, 0.005), coll, mats["yellow"])
    for side in (-1, 1):
        bh.box("Edge line", (0, side * (AVENUE_HALF - 0.4), 0.022), (500, 0.1, 0.005), coll, mats["white_line"])
        bh.box("Avenue curb", (0, side * (AVENUE_HALF + 0.1), 0.06), (500, 0.2, 0.12), coll, mats["curb"])
        bh.box("Avenue sidewalk", (0, side * (AVENUE_HALF + 2.2), 0.05), (500, 1.6, 0.1), coll, mats["concrete"])
    # The cul-de-sac: street, curbs and the bulb.
    L = STREET_END - AVENUE_HALF
    bh.box("Cul-de-sac", (0, AVENUE_HALF + L / 2, 0.005), (2 * STREET_HALF, L + 0.5, 0.04), coll, mats["asphalt"])
    disc("Bulb", BULB, BULB_R, -0.01, 0.045, coll, mats["asphalt"])  # 5 mm above the street, never coplanar
    for side in (-1, 1):
        x = side * (STREET_HALF + 0.1)
        y1 = BULB.y - math.sqrt(BULB_R ** 2 - (STREET_HALF + 0.1) ** 2)
        bh.beam("Street curb", Vector((x, AVENUE_HALF + 4.2, 0.06)), Vector((x, y1, 0.06)), 0.2, 0.12, up, coll, mats["curb"])
    start = math.degrees(math.asin((STREET_HALF + 0.1) / BULB_R))
    for i in range(48):
        t0 = math.radians(-90 + start + (360 - 2 * start) * i / 48)
        t1 = math.radians(-90 + start + (360 - 2 * start) * (i + 1) / 48)
        a = BULB + Vector((math.cos(t0), math.sin(t0), 0)) * (BULB_R + 0.1) + up * 0.06
        b = BULB + Vector((math.cos(t1), math.sin(t1), 0)) * (BULB_R + 0.1) + up * 0.06
        bh.beam("Bulb curb", a, b, 0.2, 0.12, up, coll, mats["curb"])
    # A gravel walking path along the back of the east-side lots.
    x = STREET_HALF + LOT_DEPTH + 1.5
    bh.box("Gravel path", (x, (SIDE_LOTS_Y[0] + SIDE_LOTS_Y[-1]) / 2, 0.01), (2.2, SIDE_LOTS_Y[-1] - SIDE_LOTS_Y[0] + 20, 0.03), coll, mats["gravel"])


def build_mountains(coll, mats):
    noise.seed_set(7)
    nt, nr = 240, 28
    verts, faces = [], []
    for j in range(nr):
        r = 1000 + 3100 * (j / (nr - 1)) ** 1.3
        for i in range(nt):
            th = 2 * math.pi * i / nt
            p = Vector((math.cos(th), math.sin(th), 0)) * 2.2
            hgt = noise.fractal(p + Vector((0, 0, r / 1400.0)), 0.8, 2.1, 5)
            ramp = min(1.0, (r - 1000) / 700.0)
            z = -40 + ramp * (380 + 260 * hgt) * (0.75 + 0.35 * math.sin(th * 3 + 1.2))
            verts.append((r * math.cos(th), r * math.sin(th) + 70, z))
    for j in range(nr - 1):
        for i in range(nt):
            a, b = j * nt + i, j * nt + (i + 1) % nt
            faces.append((a, b, b + nt, a + nt))
    m = bh.mesh_obj("Mountains", verts, faces, coll, mats["mountains"])
    for poly in m.data.polygons:
        poly.use_smooth = True


def build_yard(h, empty, facing, info, coll, mats, rnd):
    """Driveway, lawn trees, back trees and the back fence for one lot, in world space."""
    up = Vector((0, 0, 1))
    W, D = info["W"], info["D"]
    door = to_world(empty, F(info["door"][0], info["door"][1]))
    run = street_distance(door, facing)
    lift = up * (0.002 * h["lot"])  # each lot's flatwork at its own height, so neighbouring driveways never share a plane
    bh.beam("Driveway", door - facing * 0.3 + up * 0.03 + lift, door + facing * (run + 0.2) + up * 0.03 + lift, 16 * FT + 1.0, 0.06, up, coll, mats["concrete"])
    fd = to_world(empty, F(info["fd"], -5.0))
    walk_end = door + facing * min(run, 2.5)
    print(f"culdesac: lot {h['lot']} driveway {run:.2f} m, walk {(Vector((fd.x, fd.y, 0)) - Vector((walk_end.x, walk_end.y, 0))).length:.2f} m, door {tuple(round(c, 2) for c in door)}", flush=True)
    bh.beam("Front walk", Vector((fd.x, fd.y, 0.022)) + lift, Vector((walk_end.x, walk_end.y, 0.022)) + lift, 1.1, 0.05, up, coll, mats["concrete"])
    side = facing.cross(up)
    # A shade tree in the front lawn, on the side away from the driveway, and two or three behind the house.
    mid = to_world(empty, F(W / 2, info["front_y"]))
    lawn_side = 1 if (door - mid).dot(side) < 0 else -1
    front_tree = mid + facing * (SETBACK * 0.6) + side * lawn_side * (W * FT / 2 + 2.0)  # beside the house, not in front of it
    deciduous(f"Lot {h['lot']} front tree", front_tree, rnd.uniform(9, 13), coll, mats, rnd)
    back = to_world(empty, F(W / 2, D))
    for k in range(rnd.choice((2, 3))):
        p = back - facing * rnd.uniform(7, 14) + side * rnd.uniform(-7, 7)
        if h["lot"] in (3, 10) and k == 0:
            conifer(f"Lot {h['lot']} conifer", p, rnd.uniform(14, 18), coll, mats, rnd)
        else:
            deciduous(f"Lot {h['lot']} back tree {k + 1}", p, rnd.uniform(10, 15), coll, mats, rnd)
    for k, off in enumerate((-0.55, 0.55)):
        sh = to_world(empty, F(W / 2 + off * W * 0.6, -2.5, 1.0))
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.5, location=sh)
        o = bpy.context.active_object
        o.name = f"Lot {h['lot']} shrub {k + 1}"
        o.data.materials.append(mats["conifer"])
        for c in o.users_collection:
            c.objects.unlink(o)
        coll.objects.link(o)
    # Back fence: wood on most lots, chain link on a few.
    kind = "chain" if h["lot"] in (2, 5, 11) else "wood"
    rear = back - facing * 16.0
    fence(f"Lot {h['lot']} back fence", rear - side * 11.5, rear + side * 11.5, coll, mats, kind)
    for s in (-1, 1):
        fence(f"Lot {h['lot']} side fence", rear + side * s * 11.5, back + side * s * 11.5 + facing * 1.0, coll, mats, kind)
    return door, run


# ---------------------------------------------------------------------------------------------------------------------
# Rendering and export
# ---------------------------------------------------------------------------------------------------------------------
def render(path, cam, res, quality=82):
    scene = bpy.context.scene
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = res
    scene.render.resolution_percentage = 100
    scene.render.image_settings.quality = quality
    scene.render.filepath = path
    t = time.time()
    bpy.ops.render.render(write_still=True)
    print(f"culdesac: rendered {os.path.basename(os.path.dirname(path))}/{os.path.basename(path)} in {time.time() - t:.0f} s", flush=True)


def flatten_materials():
    for m in bpy.data.materials:
        if "export_color" not in m:
            continue
        b = bh.principled(m)
        for name in ("Base Color", "Normal"):
            for link in list(b.inputs[name].links):
                m.node_tree.links.remove(link)
        b.inputs["Base Color"].default_value = (*m["export_color"], 1.0)


def export_lot(path, coll, empty, roof):
    """The home alone, at its own origin, with plain colours and a zero-thickness roof (its area equals the measured area)."""
    saved = empty.matrix_world.copy()
    empty.matrix_world = Matrix.Identity(4)
    bpy.context.view_layer.update()
    roof.modifiers.clear()
    bpy.ops.object.select_all(action="DESELECT")
    for o in coll.all_objects:
        if o.type == "MESH":
            o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_yup=True,
                              export_texcoords=False, export_normals=False, export_attributes=False, export_extras=False)
    empty.matrix_world = saved


def build_scene(out):
    """Build the whole cul-de-sac, write each lot's measurements and the manifest; return the lots (used by culdesac_photos.py)."""
    os.makedirs(os.path.join(out, "renders"), exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    random.seed(7)
    rnd = random.Random(2026)
    mats = make_materials()
    mats["chain_link_mesh"] = bh.material("Chain link mesh", (0.45, 0.46, 0.47), rough=0.5)
    bh.principled(mats["chain_link_mesh"]).inputs["Alpha"].default_value = 0.3
    site = bh.collection("Neighbourhood")
    build_streets(site, mats)

    lots = []
    for h in HOMES:
        n = h["lot"]
        coll = bh.collection(f"Lot {n:02d}")
        empty = bpy.data.objects.new(f"Lot {n:02d} origin", None)
        bpy.context.scene.collection.objects.link(empty)
        roof_mat = roof_material(f"Roof lot {n}", h["roof_colour"], h["condition"])
        if h.get("sample"):
            roof, measured, info = build_sample(coll, mats, roof_mat)
            plane_defs = bh.ROOF_PLANES
            dims = dict(W=bh.HOUSE_W, D=bh.HOUSE_D, stories=1, pitch=bh.MAIN_PITCH)
        else:
            siding = bh.siding_material(f"Siding lot {n}", h["siding"])
            h["roof_mat"] = roof_mat
            roof, measured, info = build_home(h, coll, mats, siding)
            plane_defs = roof_geometry(h)[1]
            dims = dict(W=h["W"], D=h["D"], stories=h["stories"], pitch=h["pitch"])
        for o in coll.objects:
            o.parent = empty
        anchor, facing = lot_frame(n)
        place(empty, anchor, facing, info)
        bpy.context.view_layer.update()
        planes, edges, totals, area = measured
        lot_dir = os.path.join(out, f"lot-{n:02d}")
        os.makedirs(lot_dir, exist_ok=True)
        if h.get("sample"):
            project = bh.write_measurements(lot_dir, planes, edges, totals, area, file_stem="house")
        else:
            project = bh.write_measurements(lot_dir, planes, edges, totals, area,
                                            name=f"Synthetic cul-de-sac home, lot {n} ({h['style']}), not a real property",
                                            file_stem="house", measure_id=f"synthetic-missoula-culdesac-lot-{n:02d}", script=SCRIPT)
        door, run = build_yard(h if not h.get("sample") else dict(h, W=bh.HOUSE_W), empty, facing, info, site, mats, rnd)
        front_mid = to_world(empty, F(info["W"] / 2, info["front_y"]))
        lots.append(dict(h=h, coll=coll, empty=empty, roof=roof, project=project, dims=dims, facing=facing, front=front_mid,
                         door=door, run=run, garage_side=h["garage"], info=info, planes=planes))
        print(f"culdesac: lot {n} measured {json.dumps(project['measured'])}", flush=True)

    # Cars on some driveways and on the street.
    palette = [(0.55, 0.05, 0.04), (0.08, 0.10, 0.12), (0.70, 0.70, 0.72), (0.10, 0.18, 0.35), (0.85, 0.85, 0.82), (0.25, 0.27, 0.22)]
    for i, L in enumerate(lots):
        if L["h"]["lot"] in (1, 4, 6, 8, 10, 12) and L["run"] > 3:
            p = L["door"] + L["facing"] * min(L["run"] - 2.6, 4.5)
            car(f"Car {i + 1}", p, math.atan2(L["facing"].y, L["facing"].x), palette[i % len(palette)], site, mats)
    car("Street car 1", Vector((-3.2, SIDE_LOTS_Y[1], 0)), math.pi / 2, palette[3], site, mats)  # on lot lines, clear of the front photos
    car("Street car 2", Vector((3.2, SIDE_LOTS_Y[3], 0)), -math.pi / 2, palette[4], site, mats)
    # Trees along the avenue and across it, and a few in the bulb lots' corners.
    for i, x in enumerate((-60, -35, 35, 60, 85)):
        deciduous(f"Avenue tree {i + 1}", Vector((x, -AVENUE_HALF - 6, 0)), rnd.uniform(11, 15), site, mats, rnd)
        deciduous(f"Corner tree {i + 1}", Vector((x * 0.9, AVENUE_HALF + 6, 0)), rnd.uniform(10, 14), site, mats, rnd)
    for i, (x, y) in enumerate(((-20, 182), (25, 184), (52, 150), (-55, 140))):
        conifer(f"Ridge conifer {i + 1}", Vector((x, y, 0)), rnd.uniform(15, 20), site, mats, rnd)
    build_mountains(site, mats)

    manifest = {
        "synthetic": True,
        "note": "Synthetic cul-de-sac, not real properties: twelve generated homes on a made-up street. Lot 7 is the sample house "
                "(../house). Positions are scene metres (x east, y north) from where the cul-de-sac leaves the avenue. Each roof is "
                "measured from its own model by " + SCRIPT + ".",
        "renders": {"aerial": "renders/aerial.jpg", "oblique": "renders/oblique.jpg", "street": "renders/street.jpg"},
        "lots": [],
    }
    for L in lots:
        h, n = L["h"], L["h"]["lot"]
        facing = L["facing"]
        manifest["lots"].append({
            "lot": n,
            "style": h["style"],
            "stories": L["dims"]["stories"],
            "builtAbout": h["built"],
            "roofShape": "hip with front gable" if h.get("sample") or (h["roof"] == "hip" and h.get("wing")) else
                         ("gable with front gable" if h.get("wing") else h["roof"]),
            "mainPitchIn12": L["dims"]["pitch"],
            "roofColour": h["roof_colour"],
            "roofCondition": h["condition"],
            "garage": h["garage"],
            "sampleHouse": bool(h.get("sample")),
            "sceneMetres": {"x": round(L["front"].x, 1), "y": round(L["front"].y, 1)},
            "facingDegrees": round((90 - math.degrees(math.atan2(facing.y, facing.x))) % 360, 1),
            "measured": L["project"]["measured"],
            "file": f"lot-{n:02d}/house.rooftec.json",
            "planes": f"lot-{n:02d}/roof-planes.json",
            "model": f"lot-{n:02d}/house.glb",
            "photos": {"front": f"lot-{n:02d}/front.jpg"},
        })
    with open(os.path.join(out, "manifest.json"), "w") as fh:
        json.dump(manifest, fh, indent=1)
        fh.write("\n")
    return lots


def overview_views(out, lots, scale=1.0, ext="jpg"):
    """The aerial, oblique and street views and each home's front photo: name -> (camera, (width, height), path)."""
    def res(w, h):
        return (max(16, int(round(w * scale))), max(16, int(round(h * scale))))
    views = {
        "aerial": (bh.camera("Aerial", (0, 90, 400), (0, 90, 0), ortho=206), res(1400, 1400), os.path.join(out, "renders", f"aerial.{ext}")),
        "oblique": (bh.camera("Oblique", (-58, -22, 46), (6, 92, 0), lens=30), res(1600, 1000), os.path.join(out, "renders", f"oblique.{ext}")),
        "street": (bh.camera("Street", (1.2, 10.0, 1.6), (-1.0, 140.0, 3.0), lens=35), res(1280, 853), os.path.join(out, "renders", f"street.{ext}")),
    }
    for L in lots:
        n = L["h"]["lot"]
        target = L["front"] + Vector((0, 0, 2.6))
        loc = L["front"] + L["facing"] * 15.0 + L["facing"].cross(Vector((0, 0, 1))) * 2.0 + Vector((0, 0, 1.7))
        views[f"lot-{n:02d}"] = (bh.camera(f"Front lot {n}", loc, target, lens=30), res(1024, 683), os.path.join(out, f"lot-{n:02d}", f"front.{ext}"))
    return views


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser(prog="culdesac.py")
    ap.add_argument("--out", required=True)
    ap.add_argument("--samples", type=int, default=48)
    ap.add_argument("--skip-render", action="store_true")
    ap.add_argument("--only")
    args = ap.parse_args(argv)
    out = os.path.abspath(args.out)
    lots = build_scene(out)
    if not args.skip_render:
        bh.setup_world_and_render(args.samples)
        for name, (cam, res, path) in overview_views(out, lots).items():
            if args.only and args.only != name:
                continue
            render(path, cam, res, quality=80 if name.startswith("lot-") else 82)

    flatten_materials()
    for L in lots:
        export_lot(os.path.join(out, f"lot-{L['h']['lot']:02d}", "house.glb"), L["coll"], L["empty"], L["roof"])
    print("culdesac: wrote", out, flush=True)


if __name__ == "__main__":
    main()
