# SPDX-License-Identifier: GPL-2.0-or-later
#
# Synthetic sample house for Rooftec testing: a made-up western-Montana ranch, NOT a real property.
#
# Run with Blender (GPL) as a separate program; nothing here is imported by the app or shipped in any client (W9):
#
#   blender -b --factory-startup -P scripts/sample-house/build_house.py -- --out fixtures/sample-missoula/house
#
# Options after "--": --samples N (Cycles samples, default 48), --skip-render (measurements and .glb only),
# --only NAME (render one view, for example front-3q).
#
# It builds the house from the exact dimensions below, measures the roof FROM THE BUILT MESH (each plane's pitch and
# area; ridge, hip, valley, rake and eave lengths), writes the measurements as a Roof Layer Studio project file
# (docs/reference/roof-layer-studio-format.md) plus a roof-planes.json the unit test recomputes, renders the views with
# Cycles and exports the house as .glb. Licence: GPL-2.0-or-later because it uses Blender's Python API (bpy).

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

FT = 0.3048

# ---------------------------------------------------------------------------------------------------------------------
# Exact dimensions, in feet. x runs east, y runs north, z up. The house faces south (the street is to the south).
# ---------------------------------------------------------------------------------------------------------------------
HOUSE_W = 54.0  # main block, east-west wall length
HOUSE_D = 28.0  # main block, north-south wall length
FLOOR_Z = 2.0  # main floor above grade (crawlspace foundation)
WALL_H = 8.0  # main walls, floor to top plate
GAR_X0, GAR_X1 = 27.0, 51.0  # attached two-car garage walls, 24 ft wide
GAR_FRONT = -22.0  # garage front wall; the house front wall is y = 0, so the garage projects 22 ft toward the street
GAR_SLAB_Z = 0.33  # garage slab above grade
OH = 1.5  # roof overhang, measured level from the wall face
MAIN_PITCH = 7.0  # main hip roof, rise per 12
GAR_PITCH = 6.0  # garage front-gable roof, rise per 12

SM = MAIN_PITCH / 12.0
SG = GAR_PITCH / 12.0
Z_EAVE = FLOOR_Z + WALL_H - OH * SM  # every eave sits at this height, main and garage alike

# Main hip roof: the eave rectangle and its ridge.
X0, X1 = -OH, HOUSE_W + OH
Y0, Y1 = -OH, HOUSE_D + OH
HW = (Y1 - Y0) / 2.0  # half span; the hips run at 45 degrees in plan
YM = Y0 + HW  # ridge line
Z_RIDGE = Z_EAVE + HW * SM

# Garage front gable: ridge north-south, dying into the main front plane in two valleys.
GX0, GX1 = GAR_X0 - OH, GAR_X1 + OH
GXM = (GX0 + GX1) / 2.0
GY0 = GAR_FRONT - OH  # front rake line
Z_GRIDGE = Z_EAVE + (GXM - GX0) * SG
GY_MEET = Y0 + (Z_GRIDGE - Z_EAVE) / SM  # where the garage ridge meets the main front plane

assert GX1 < X1 and GY_MEET < YM, "the garage roof must stay inside the main front plane"
assert X0 + (GY_MEET - Y0) < GXM < X1 - (GY_MEET - Y0), "the garage ridge must meet the main front plane between the hips"


def main_front(x, y):
    return Z_EAVE + SM * (y - Y0)


def main_back(x, y):
    return Z_EAVE + SM * (Y1 - y)


def main_east(x, y):
    return Z_EAVE + SM * (X1 - x)


def main_west(x, y):
    return Z_EAVE + SM * (x - X0)


def gar_west(x, y):
    return Z_EAVE + SG * (x - GX0)


def gar_east(x, y):
    return Z_EAVE + SG * (GX1 - x)


# Each roof plane: id, name, height function and its outline in plan (feet).
ROOF_PLANES = [
    ("main-front", "Main roof, front (south)", main_front,
     [(X0, Y0), (GX0, Y0), (GXM, GY_MEET), (GX1, Y0), (X1, Y0), (X1 - HW, YM), (X0 + HW, YM)]),
    ("main-east", "Main roof, east hip end", main_east, [(X1, Y0), (X1, Y1), (X1 - HW, YM)]),
    ("main-back", "Main roof, back (north)", main_back, [(X1, Y1), (X0, Y1), (X0 + HW, YM), (X1 - HW, YM)]),
    ("main-west", "Main roof, west hip end", main_west, [(X0, Y1), (X0, Y0), (X0 + HW, YM)]),
    ("garage-west", "Garage roof, west", gar_west, [(GX0, GY0), (GX0, Y0), (GXM, GY_MEET), (GXM, GY0)]),
    ("garage-east", "Garage roof, east", gar_east, [(GXM, GY0), (GXM, GY_MEET), (GX1, Y0), (GX1, GY0)]),
]


def P(x, y, z):
    """Feet to metres."""
    return Vector((x * FT, y * FT, z * FT))


# ---------------------------------------------------------------------------------------------------------------------
# Scene helpers
# ---------------------------------------------------------------------------------------------------------------------
def collection(name):
    c = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(c)
    return c


def principled(m):
    return next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def material(name, color, rough=0.6, metal=0.0):
    m = bpy.data.materials.new(name)
    if bpy.app.version < (5, 0, 0):
        m.use_nodes = True
    b = principled(m)
    b.inputs["Base Color"].default_value = (*color, 1.0)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    m["export_color"] = list(color)  # the plain colour the .glb keeps when a texture feeds Base Color
    m.diffuse_color = (*color, 1.0)
    return m


def link_obj(obj, coll):
    coll.objects.link(obj)
    return obj


def mesh_obj(name, verts, faces, coll, mat=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.update()
    obj = bpy.data.objects.new(name, me)
    if mat:
        me.materials.append(mat)
    return link_obj(obj, coll)


def box(name, center, size, coll, mat=None, rot=None):
    """An axis box (metres) of size (sx, sy, sz) around center, optionally rotated by a 3x3 matrix."""
    sx, sy, sz = (s / 2.0 for s in size)
    corners = [Vector((x, y, z)) for x in (-sx, sx) for y in (-sy, sy) for z in (-sz, sz)]
    if rot is not None:
        corners = [rot @ c for c in corners]
    verts = [Vector(center) + c for c in corners]
    faces = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    if rot is not None and rot.determinant() < 0:
        faces = [tuple(reversed(f)) for f in faces]  # a mirrored basis would turn the box inside out
    return mesh_obj(name, verts, faces, coll, mat)


def beam(name, a, b, width, height, up, coll, mat=None):
    """A box from point a to point b (metres), `width` across and `height` along `up`."""
    a, b = Vector(a), Vector(b)
    x = (b - a).normalized()
    z = (up - x * up.dot(x)).normalized()
    y = z.cross(x)
    rot = Matrix((x, y, z)).transposed()
    return box(name, (a + b) / 2.0, ((b - a).length, width, height), coll, mat, rot)


def cylinder(name, base, radius, height, coll, mat=None, segments=16):
    verts, faces = [], []
    for i in range(segments):
        a = 2 * math.pi * i / segments
        verts.append(Vector(base) + Vector((radius * math.cos(a), radius * math.sin(a), 0)))
        verts.append(Vector(base) + Vector((radius * math.cos(a), radius * math.sin(a), height)))
    for i in range(segments):
        j = (i + 1) % segments
        faces.append((2 * i, 2 * j, 2 * j + 1, 2 * i + 1))
    faces.append(tuple(2 * i + 1 for i in range(segments)))
    faces.append(tuple(2 * i for i in reversed(range(segments))))
    return mesh_obj(name, verts, faces, coll, mat)


def cone(name, base, radius, height, coll, mat=None, segments=14, jitter=0.0):
    verts = [Vector(base) + Vector((0, 0, height))]
    for i in range(segments):
        a = 2 * math.pi * i / segments
        r = radius * (1 + jitter * (random.random() - 0.5))
        verts.append(Vector(base) + Vector((r * math.cos(a), r * math.sin(a), 0)))
    faces = [(0, 1 + i, 1 + (i + 1) % segments) for i in range(segments)]
    faces.append(tuple(1 + i for i in reversed(range(segments))))
    return mesh_obj(name, verts, faces, coll, mat)


def look_at(obj, target):
    d = Vector(target) - obj.location
    obj.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()


def camera(name, loc, target, lens=35.0, ortho=None):
    cam = bpy.data.cameras.new(name)
    cam.lens = lens
    cam.clip_start = 0.05
    cam.clip_end = 6000
    if ortho:
        cam.type = "ORTHO"
        cam.ortho_scale = ortho
    obj = bpy.data.objects.new(name, cam)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = Vector(loc)
    look_at(obj, target)
    return obj


# ---------------------------------------------------------------------------------------------------------------------
# Materials (procedural only: no downloaded textures or HDRIs)
# ---------------------------------------------------------------------------------------------------------------------
def socket(sockets, name, kind):
    return next(x for x in sockets if x.name == name and x.type == kind)


def shingle_material(name, color_a, color_b, tab_w=0.32, exposure=0.143):
    """Laminated asphalt shingles on the plane's UVs (u along the eave, v up the slope, metres): courses of `exposure`
    with a random start per course, a colour per tab, mineral granules, a shadow under each butt edge and keyways."""
    m = material(name, tuple((a + b) / 2 for a, b in zip(color_a, color_b)), rough=0.9)
    nt = m.node_tree
    bsdf = principled(m)

    def node(kind, **props):
        n = nt.nodes.new(kind)
        for k, v in props.items():
            setattr(n, k, v)
        return n

    def op(operation, *args):
        n = node("ShaderNodeMath", operation=operation)
        for i, x in enumerate(args):
            if isinstance(x, (int, float)):
                n.inputs[i].default_value = x
            else:
                nt.links.new(x, n.inputs[i])
        return n.outputs[0]

    uv = node("ShaderNodeSeparateXYZ")
    nt.links.new(node("ShaderNodeTexCoord").outputs["UV"], uv.inputs["Vector"])
    vr = op("DIVIDE", uv.outputs["Y"], exposure)
    row, fv = op("FLOOR", vr), op("FRACT", vr)
    rnd_row = node("ShaderNodeTexWhiteNoise", noise_dimensions="1D")
    nt.links.new(row, rnd_row.inputs["W"])
    uu = op("MULTIPLY_ADD", rnd_row.outputs["Value"], 7.3)
    nt.links.new(uv.outputs["X"], uu.node.inputs[2])
    ur = op("DIVIDE", uu, tab_w)
    cell, fu = op("FLOOR", ur), op("FRACT", ur)
    comb = node("ShaderNodeCombineXYZ")
    nt.links.new(cell, comb.inputs["X"])
    nt.links.new(row, comb.inputs["Y"])
    rnd_tab = node("ShaderNodeTexWhiteNoise", noise_dimensions="3D")
    nt.links.new(comb.outputs["Vector"], rnd_tab.inputs["Vector"])
    tab = node("ShaderNodeMix", data_type="RGBA")
    nt.links.new(rnd_tab.outputs["Value"], socket(tab.inputs, "Factor", "VALUE"))
    socket(tab.inputs, "A", "RGBA").default_value = (*color_a, 1)
    socket(tab.inputs, "B", "RGBA").default_value = (*color_b, 1)
    grains = node("ShaderNodeTexNoise")
    grains.inputs["Scale"].default_value = 700.0
    grains.inputs["Detail"].default_value = 2.0
    nt.links.new(node("ShaderNodeTexCoord").outputs["UV"], grains.inputs["Vector"])
    gran = node("ShaderNodeMix", data_type="RGBA", blend_type="OVERLAY")
    socket(gran.inputs, "Factor", "VALUE").default_value = 0.45
    nt.links.new(socket(tab.outputs, "Result", "RGBA"), socket(gran.inputs, "A", "RGBA"))
    nt.links.new(grains.outputs["Color"], socket(gran.inputs, "B", "RGBA"))
    # Shadow under the butt edge of the course above (top of each exposure), and dark keyways between tabs.
    shade = node("ShaderNodeMapRange", clamp=True)
    nt.links.new(fv, shade.inputs["Value"])
    shade.inputs["From Min"].default_value, shade.inputs["From Max"].default_value = 0.80, 1.0
    shade.inputs["To Min"].default_value, shade.inputs["To Max"].default_value = 1.0, 0.45
    key = op("GREATER_THAN", fu, 0.015)
    dark = op("MULTIPLY", shade.outputs["Result"], op("MULTIPLY_ADD", key, 0.6, 0.4))
    final = node("ShaderNodeMix", data_type="RGBA", blend_type="MULTIPLY")
    socket(final.inputs, "Factor", "VALUE").default_value = 1.0
    nt.links.new(socket(gran.outputs, "Result", "RGBA"), socket(final.inputs, "A", "RGBA"))
    nt.links.new(dark, socket(final.inputs, "B", "RGBA"))
    nt.links.new(socket(final.outputs, "Result", "RGBA"), bsdf.inputs["Base Color"])
    # Each course is thickest at its butt and steps up at the next course.
    height = op("ADD", op("SUBTRACT", 1.0, fv), op("MULTIPLY", key, 0.3))
    bump = node("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.8
    bump.inputs["Distance"].default_value = 0.005
    nt.links.new(height, bump.inputs["Height"])
    g_bump = node("ShaderNodeBump")
    g_bump.inputs["Strength"].default_value = 0.25
    g_bump.inputs["Distance"].default_value = 0.0008
    nt.links.new(grains.outputs["Fac"], g_bump.inputs["Height"])
    nt.links.new(g_bump.outputs["Normal"], bump.inputs["Normal"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return m


def siding_material(name, color):
    m = material(name, color, rough=0.55)
    nt = m.node_tree
    b = principled(m)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Object"], sep.inputs["Vector"])
    # Lap siding: 8-inch boards, a saw-tooth profile up each board.
    mul = nt.nodes.new("ShaderNodeMath")
    mul.operation = "MULTIPLY"
    mul.inputs[1].default_value = 1.0 / 0.2032
    nt.links.new(sep.outputs["Z"], mul.inputs[0])
    frac = nt.nodes.new("ShaderNodeMath")
    frac.operation = "FRACT"
    nt.links.new(mul.outputs[0], frac.inputs[0])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.5
    bump.inputs["Distance"].default_value = 0.01
    nt.links.new(frac.outputs[0], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def grass_material():
    m = material("Lawn", (0.16, 0.22, 0.07), rough=0.95)
    nt = m.node_tree
    b = principled(m)
    n = nt.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = 0.35
    n.inputs["Detail"].default_value = 6.0
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.10, 0.16, 0.05, 1)
    ramp.color_ramp.elements[1].color = (0.30, 0.30, 0.13, 1)
    nt.links.new(n.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    return m


def mountain_material():
    m = material("Mountains", (0.25, 0.29, 0.30), rough=1.0)
    nt = m.node_tree
    b = principled(m)
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(geo.outputs["Position"], sep.inputs["Vector"])
    n = nt.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = 0.01
    add = nt.nodes.new("ShaderNodeMath")
    add.operation = "MULTIPLY_ADD"
    add.inputs[1].default_value = 160.0
    nt.links.new(n.outputs["Fac"], add.inputs[0])
    nt.links.new(sep.outputs["Z"], add.inputs[2])
    rng = nt.nodes.new("ShaderNodeMapRange")
    rng.inputs["From Min"].default_value = 300.0
    rng.inputs["From Max"].default_value = 820.0
    nt.links.new(add.outputs[0], rng.inputs["Value"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    els = ramp.color_ramp.elements
    els[0].position, els[0].color = 0.0, (0.20, 0.25, 0.26, 1)  # timbered slopes seen through haze
    els[1].position, els[1].color = 0.62, (0.36, 0.40, 0.44, 1)  # bare rock
    e = els.new(0.78)
    e.color = (0.82, 0.85, 0.90, 1)  # snow
    nt.links.new(rng.outputs["Result"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    return m


def conifer_material():
    m = material("Conifer", (0.05, 0.11, 0.06), rough=0.9)
    nt = m.node_tree
    b = principled(m)
    n = nt.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = 9.0
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.02, 0.05, 0.03, 1)
    ramp.color_ramp.elements[1].color = (0.09, 0.17, 0.08, 1)
    nt.links.new(n.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.8
    nt.links.new(n.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def garage_door_material():
    m = material("Garage door", (0.86, 0.85, 0.80), rough=0.45)
    nt = m.node_tree
    b = principled(m)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    brick = nt.nodes.new("ShaderNodeTexBrick")
    brick.offset = 0.0
    brick.inputs["Scale"].default_value = 1.0
    brick.inputs["Brick Width"].default_value = 1.2
    brick.inputs["Row Height"].default_value = 0.533
    brick.inputs["Mortar Size"].default_value = 0.012
    nt.links.new(tc.outputs["Object"], brick.inputs["Vector"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.7
    nt.links.new(brick.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def mnode(nt, operation, *args):
    """A Math node fed by sockets or numbers; returns its output socket."""
    n = nt.nodes.new("ShaderNodeMath")
    n.operation = operation
    for i, x in enumerate(args):
        if isinstance(x, (int, float)):
            n.inputs[i].default_value = x
        else:
            nt.links.new(x, n.inputs[i])
    return n.outputs[0]


def uv_xy(nt):
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(nt.nodes.new("ShaderNodeTexCoord").outputs["UV"], sep.inputs["Vector"])
    return sep.outputs["X"], sep.outputs["Y"]


def mix_rgb(nt, factor, a, b, blend="MIX"):
    """A colour Mix node; `factor`, `a` and `b` are sockets or constants. Returns the colour output."""
    n = nt.nodes.new("ShaderNodeMix")
    n.data_type = "RGBA"
    n.blend_type = blend
    for name, kind, x in (("Factor", "VALUE", factor), ("A", "RGBA", a), ("B", "RGBA", b)):
        sock = socket(n.inputs, name, kind)
        if isinstance(x, (int, float)):
            sock.default_value = x
        elif isinstance(x, tuple):
            sock.default_value = (*x, 1.0)
        else:
            nt.links.new(x, sock)
    return socket(n.outputs, "Result", "RGBA")


def add_wear(m):
    """Old shingles: hail bruises (dark dots, about one per square metre) and patches of granule loss."""
    nt = m.node_tree
    b = principled(m)
    src = b.inputs["Base Color"].links[0].from_socket
    tc = nt.nodes.new("ShaderNodeTexCoord")
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.inputs["Scale"].default_value = 1.0
    nt.links.new(tc.outputs["UV"], vor.inputs["Vector"])
    hail = mnode(nt, "LESS_THAN", vor.outputs["Distance"], 0.05)
    loss = nt.nodes.new("ShaderNodeTexNoise")
    loss.inputs["Scale"].default_value = 0.8
    loss.inputs["Detail"].default_value = 4.0
    nt.links.new(tc.outputs["UV"], loss.inputs["Vector"])
    patch = nt.nodes.new("ShaderNodeMapRange")
    patch.inputs["From Min"].default_value, patch.inputs["From Max"].default_value = 0.56, 0.66
    nt.links.new(loss.outputs["Fac"], patch.inputs["Value"])
    worn = mix_rgb(nt, mnode(nt, "MULTIPLY", patch.outputs["Result"], 0.75), src, (0.035, 0.033, 0.03))
    bruised = mix_rgb(nt, hail, worn, (0.18, 0.18, 0.18), "MULTIPLY")
    nt.links.new(bruised, b.inputs["Base Color"])
    return m


def deck_material():
    """OSB roof deck: wood flakes and the 4 x 8 ft sheet seams."""
    m = material("Roof deck (OSB)", (0.55, 0.42, 0.26), rough=0.85)
    nt = m.node_tree
    b = principled(m)
    u, v = uv_xy(nt)
    flakes = nt.nodes.new("ShaderNodeTexNoise")
    flakes.inputs["Scale"].default_value = 45.0
    flakes.inputs["Detail"].default_value = 3.0
    nt.links.new(nt.nodes.new("ShaderNodeTexCoord").outputs["UV"], flakes.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.36, 0.25, 0.13, 1)
    ramp.color_ramp.elements[1].color = (0.68, 0.54, 0.34, 1)
    nt.links.new(flakes.outputs["Fac"], ramp.inputs["Fac"])
    seam_u = mnode(nt, "LESS_THAN", mnode(nt, "FRACT", mnode(nt, "DIVIDE", u, 8 * FT)), 0.0025)
    seam_v = mnode(nt, "LESS_THAN", mnode(nt, "FRACT", mnode(nt, "DIVIDE", v, 4 * FT)), 0.005)
    seam = mnode(nt, "MAXIMUM", seam_u, seam_v)
    nt.links.new(mix_rgb(nt, seam, ramp.outputs["Color"], (0.10, 0.07, 0.04)), b.inputs["Base Color"])
    return m


def underlay_material():
    """Ice and water shield on the first 3 ft up from each eave (dark), synthetic underlayment above it with lap lines."""
    m = material("Underlayment", (0.70, 0.71, 0.70), rough=0.45)
    nt = m.node_tree
    b = principled(m)
    _u, v = uv_xy(nt)
    lap = mnode(nt, "LESS_THAN", mnode(nt, "FRACT", mnode(nt, "DIVIDE", v, 3 * FT)), 0.015)
    synthetic = mix_rgb(nt, lap, (0.72, 0.73, 0.72), (0.30, 0.34, 0.42))
    ice = mnode(nt, "LESS_THAN", v, 3 * FT)
    nt.links.new(mix_rgb(nt, ice, synthetic, (0.035, 0.035, 0.04)), b.inputs["Base Color"])
    nt.links.new(mix_rgb(nt, ice, (0.45, 0.45, 0.45), (0.7, 0.7, 0.7)), b.inputs["Roughness"])
    return m


def partial_material(color_a, color_b, done_up_to):
    """New shingles from the eave up to `done_up_to` metres; bare synthetic underlayment above (work in progress)."""
    m = shingle_material("Shingles going on", color_a, color_b)
    nt = m.node_tree
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    shingles = principled(m)
    bare = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bare.inputs["Base Color"].default_value = (0.72, 0.73, 0.72, 1)
    bare.inputs["Roughness"].default_value = 0.45
    _u, v = uv_xy(nt)
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(mnode(nt, "GREATER_THAN", v, done_up_to), mix.inputs[0])
    nt.links.new(shingles.outputs[0], mix.inputs[1])
    nt.links.new(bare.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    return m


# ---------------------------------------------------------------------------------------------------------------------
# The roof: one welded surface, one n-gon per plane (no thickness; that is added later, for the render only).
# ---------------------------------------------------------------------------------------------------------------------
def build_roof(coll, roof_mats):
    """`roof_mats` fill the material slots in PHASE_ROOF order; every plane starts on slot 0 (the new shingles)."""
    keys, verts, faces, plane_ids = {}, [], [], []
    for idx, (_pid, _name, zfn, outline) in enumerate(ROOF_PLANES):
        pts = list(outline)
        signed = sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(pts, pts[1:] + pts[:1]))
        if signed < 0:
            pts.reverse()  # counter-clockwise from above, so every normal points up
        face = []
        for x, y in pts:
            z = zfn(x, y)
            key = (round(x, 6), round(y, 6))
            if key in keys:
                i = keys[key]
                assert abs(verts[i].z - z * FT) < 1e-6, f"planes disagree at {key}"
            else:
                i = keys[key] = len(verts)
                verts.append(P(x, y, z))
            face.append(i)
        faces.append(face)
        plane_ids.append(idx)
    obj = mesh_obj("Roof", verts, faces, coll, roof_mats[0])
    for m in roof_mats[1:]:
        obj.data.materials.append(m)
    attr = obj.data.attributes.new("plane", "INT", "FACE")
    for i, v in enumerate(plane_ids):
        attr.data[i].value = v
    # Shingle courses: u along the eave, v up the slope from the plane's eave (v = 0 at the eave), in metres.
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


def measure_roof(obj, plane_defs=None):
    """Pitch and area of each plane, and every roof line, from the built mesh. `plane_defs` (id, name, ...) per "plane" index;
    default: this house's ROOF_PLANES."""
    plane_defs = ROOF_PLANES if plane_defs is None else plane_defs
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.normal_update()
    layer = bm.faces.layers.int.get("plane")
    planes = []
    for f in bm.faces:
        n = f.normal
        pid, name = plane_defs[f[layer]][:2]
        planes.append({
            "id": pid,
            "name": name,
            "pitchIn12": round(12 * math.hypot(n.x, n.y) / n.z, 3),
            "areaSqft": round(f.calc_area() / FT**2, 2),
            "vertices": [[round(c, 5) for c in loop.vert.co] for loop in f.loops],
        })
    edges = []
    for e in bm.edges:
        a, b = e.verts[0].co, e.verts[1].co
        level = abs(a.z - b.z) < 1e-4  # 0.1 mm: float32 coordinates
        faces = list(e.link_faces)
        if len(faces) == 2:
            f1, f2 = faces
            # A point just inside f2, next to the edge: below f1's plane means the edge is convex (ridge or hip).
            loop = next(lp for lp in f2.loops if lp.edge == e)
            inward = f2.normal.cross(loop.link_loop_next.vert.co - loop.vert.co).normalized()
            convex = ((a + b) / 2 + inward * 0.05 - a).dot(f1.normal) < 0
            kind = ("ridge" if convex else "valley") if level else ("hip" if convex else "valley")
        elif len(faces) == 1:
            f = faces[0]
            loop = next(lp for lp in f.loops if lp.edge == e)
            inward = f.normal.cross(loop.link_loop_next.vert.co - loop.vert.co)
            kind = ("eave" if inward.z > 0 else "headwall") if level else "rake"
        else:
            raise AssertionError("a roof edge with more than two faces")
        edges.append({
            "kind": kind,
            "from": [round(c, 5) for c in a],
            "to": [round(c, 5) for c in b],
            "lengthFt": round((b - a).length / FT, 3),
        })
    bm.free()
    totals = {k: round(sum(e["lengthFt"] for e in edges if e["kind"] == k), 2) for k in ("eave", "rake", "ridge", "hip", "valley", "headwall")}
    area = round(sum(p["areaSqft"] for p in planes), 2)
    return planes, edges, totals, area


def suggested_waste(totals):
    """The synthetic 10% the fixtures use (constants.md QTY-3 is unset); no waste rule is invented here."""
    return 10


def write_measurements(out, planes, edges, totals, area, name="Synthetic sample house (Missoula ranch), not a real property",
                       file_stem="sample-house", measure_id="synthetic-sample-missoula-house", script="scripts/sample-house/build_house.py"):
    gauges = {p["id"]: (int(round(p["pitchIn12"])) if abs(p["pitchIn12"] - round(p["pitchIn12"])) < 0.01 else p["pitchIn12"]) for p in planes}
    note = f"Synthetic sample house, not a real property. Every number is measured from the model built by {script}."
    project = {
        "format": "rooftec-studio-project",
        "version": 1,
        "name": name,
        "savedAt": "2026-12-15T12:00:00.000Z",
        "measured": {
            "areaSqft": area,
            "squares": round(area / 100, 2),
            "eaveFt": totals["eave"],
            "rakeFt": totals["rake"],
            "ridgeFt": totals["ridge"],
            "hipFt": totals["hip"],
            "valleyFt": totals["valley"],
            "category": "asphalt",
        },
        "waste": {"pct": suggested_waste(totals), "source": "suggested"},
        "house": {"source": "glb", "fileName": f"{file_stem}.glb", "units": "m"},
        "measure": {"id": measure_id, "tier": "synthetic model", "version": 1, "gauges": gauges},
        "job": {"location": None, "lat": None, "lon": None, "tz": "America/Denver"},
        "sample": {
            "synthetic": True,
            "note": note,
            "planes": [{k: p[k] for k in ("id", "name", "pitchIn12", "areaSqft")} for p in planes],
        },
    }
    with open(os.path.join(out, f"{file_stem}.rooftec.json"), "w") as fh:
        json.dump(project, fh, indent=2)
        fh.write("\n")
    with open(os.path.join(out, "roof-planes.json"), "w") as fh:
        json.dump({"synthetic": True, "note": note, "units": "m", "planes": planes, "edges": edges, "totalsFt": totals, "areaSqft": area}, fh, indent=1)
        fh.write("\n")
    return project


# ---------------------------------------------------------------------------------------------------------------------
# The house around the roof
# ---------------------------------------------------------------------------------------------------------------------
def opening(name, center, normal, along, w, h, coll, frame_mat, glass_mat, depth=0.06, mullion=True):
    """A window or door on a wall face: a frame proud of the wall and a dark pane inside it."""
    normal, along = Vector(normal).normalized(), Vector(along).normalized()
    up = normal.cross(along).normalized()
    if up.z < 0:
        up = -up
    rot = Matrix((along, normal, up)).transposed()
    c = Vector(center)
    box(name + " frame", c + normal * (depth / 2), (w + 0.12, depth, h + 0.12), coll, frame_mat, rot)
    box(name + " pane", c + normal * (depth + 0.005), (w - 0.04, 0.01, h - 0.04), coll, glass_mat, rot)
    if mullion and glass_mat.name == "Glass":
        box(name + " mullion", c + normal * (depth + 0.012), (0.04, 0.012, h - 0.05), coll, frame_mat, rot)


def build_house(coll, mats):
    siding, trim, found, glass = mats["siding"], mats["trim"], mats["foundation"], mats["glass"]
    z_floor = FLOOR_Z * FT
    z_plate = (FLOOR_Z + WALL_H) * FT
    W, D = HOUSE_W * FT, HOUSE_D * FT
    box("Foundation", (W / 2, D / 2, z_floor / 2), (W + 0.04, D + 0.04, z_floor), coll, found)
    box("Main walls", (W / 2, D / 2, (z_floor + z_plate) / 2), (W, D, z_plate - z_floor), coll, siding)
    # Garage walls up to its own plate, and the front gable triangle under the rakes.
    gx0, gx1, gf = GAR_X0 * FT, GAR_X1 * FT, GAR_FRONT * FT
    z_gplate = (Z_EAVE + OH * SG) * FT
    box("Garage slab", ((gx0 + gx1) / 2, gf / 2, GAR_SLAB_Z * FT / 2), (gx1 - gx0 + 0.04, -gf + 0.04, GAR_SLAB_Z * FT), coll, found)
    box("Garage walls", ((gx0 + gx1) / 2, gf / 2, (GAR_SLAB_Z * FT + z_gplate) / 2), (gx1 - gx0, -gf, z_gplate - GAR_SLAB_Z * FT), coll, siding)
    # A closed triangular prism under the roof boards (kept 7 cm below the shingle surface).
    low = Vector((0, 0, -0.03))  # overlaps the wall top, so no gap shows under the gable
    tri = [P(GAR_X0, GAR_FRONT, Z_EAVE + OH * SG) + low, P(GAR_X1, GAR_FRONT, Z_EAVE + OH * SG) + low, P(GXM, GAR_FRONT, Z_GRIDGE) + Vector((0, 0, -0.07))]
    back = [v + Vector((0, 0.3, 0)) for v in tri]
    mesh_obj("Garage gable", tri + back, [(0, 1, 2), (5, 4, 3), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)], coll, siding)
    # Gable vent.
    opening("Gable vent", P(GXM, GAR_FRONT, Z_EAVE + 4.0), (0, -1, 0), (1, 0, 0), 0.6, 0.45, coll, trim, mats["vent"], mullion=False)
    # Front (south) wall, y = 0, west of the garage: bedroom window, picture window, front door.
    s = (0, -1, 0)
    sill = z_floor + 0.9
    opening("Bedroom window", (5.0 * FT, 0, sill + 0.6), s, (1, 0, 0), 1.2, 1.2, coll, trim, glass)
    opening("Picture window", (14.0 * FT, 0, sill + 0.7), s, (1, 0, 0), 2.4, 1.4, coll, trim, glass)
    opening("Front door", (23.0 * FT, 0, z_floor + 1.03), s, (1, 0, 0), 0.92, 2.04, coll, trim, mats["door"], mullion=False)
    box("Front stoop", (23.0 * FT, -0.75, z_floor / 2), (2.0, 1.5, z_floor), coll, found)
    box("Front step", (23.0 * FT, -1.75, z_floor / 4), (1.6, 0.5, z_floor / 2), coll, found)
    # Garage front: a 16 x 7 ft door.
    opening("Garage door", (GXM * FT, gf, GAR_SLAB_Z * FT + 1.067), s, (1, 0, 0), 16 * FT, 7 * FT, coll, trim, mats["garage_door"], mullion=False)
    # Garage side window and service door (west side faces the front walk).
    opening("Garage side window", (gx0, gf / 2, z_floor + 1.0), (-1, 0, 0), (0, -1, 0), 0.9, 0.9, coll, trim, glass)
    # Back (north) wall, y = D.
    n = (0, 1, 0)
    for i, x in enumerate((6.0, 13.0, 34.0, 44.0)):
        opening(f"Back window {i + 1}", (x * FT, D, sill + 0.6), n, (-1, 0, 0), 1.2, 1.2, coll, trim, glass)
    opening("Patio door", (23.0 * FT, D, z_floor + 1.03), n, (-1, 0, 0), 1.8, 2.04, coll, trim, glass)
    # Sides.
    opening("West window", (0, 9.0 * FT, sill + 0.6), (-1, 0, 0), (0, -1, 0), 1.2, 1.2, coll, trim, glass)
    opening("West window 2", (0, 20.0 * FT, sill + 0.6), (-1, 0, 0), (0, -1, 0), 1.2, 1.2, coll, trim, glass)
    opening("East window", (W, 14.0 * FT, sill + 0.7), (1, 0, 0), (0, 1, 0), 0.9, 0.9, coll, trim, glass)
    # Back deck, cedar, with posts and a top rail.
    deck_z = z_floor - 0.1
    box("Deck", (24.0 * FT, D + 6.0 * FT, deck_z - 0.05), (16 * FT, 12 * FT, 0.1), coll, mats["deck"])
    for x in (16.5, 31.5):
        for y in (D / FT + 11.5,):
            box("Deck post", (x * FT, y * FT, deck_z / 2), (0.15, 0.15, deck_z), coll, mats["deck"])
    for r, (a, b) in enumerate((((16.2, 40.0), (31.8, 40.0)), ((16.2, 28.0), (16.2, 40.0)), ((31.8, 28.0), (31.8, 40.0)))):
        beam("Deck rail", P(a[0], a[1], 0) + Vector((0, 0, deck_z + 0.95)), P(b[0], b[1], 0) + Vector((0, 0, deck_z + 0.95)), 0.09, 0.09, Vector((0, 0, 1)), coll, mats["deck"])
        for t in range(0, 9 if r == 0 else 8):  # the side rails' last baluster is the front rail's corner one
            q = P(a[0], a[1], 0).lerp(P(b[0], b[1], 0), t / 8)
            box("Deck baluster", q + Vector((0, 0, deck_z + 0.47)), (0.05, 0.05, 0.92), coll, mats["deck"])


def folded_strips(roof, kinds):
    """For each roof edge between two planes: its kind, ends and, per plane, (normal, direction into that plane)."""
    bm = bmesh.new()
    bm.from_mesh(roof.data)
    bm.normal_update()
    found = []
    for e in bm.edges:
        if len(e.link_faces) != 2:
            continue
        a, b = e.verts[0].co.copy(), e.verts[1].co.copy()
        sides = []
        for f in e.link_faces:
            loop = next(lp for lp in f.loops if lp.edge == e)
            inward = f.normal.cross(loop.link_loop_next.vert.co - loop.vert.co).normalized()
            sides.append((f.normal.copy(), inward))
        found.append((a, b, sides))
    bm.free()
    out = []
    for a, b, sides in found:
        level = abs(a.z - b.z) < 1e-4
        convex = ((a + b) / 2 + sides[1][1] * 0.05 - a).dot(sides[0][0]) < 0
        kind = ("ridge" if convex else "valley") if level else ("hip" if convex else "valley")
        if kind in kinds:
            out.append((kind, a, b, sides))
    return out


def folded(name, a, b, sides, half_width, lift, coll, mat, thickness):
    """A strip folded over (cap) or into (valley metal) the edge a-b, lying `lift` above both planes."""
    (n1, s1), (n2, s2) = sides
    ridge_lift = (n1 + n2).normalized() * lift
    verts = [a + s1 * half_width + n1 * lift, a + ridge_lift, a + s2 * half_width + n2 * lift,
             b + s1 * half_width + n1 * lift, b + ridge_lift, b + s2 * half_width + n2 * lift]
    obj = mesh_obj(name, verts, [(0, 1, 4, 3), (1, 2, 5, 4)], coll, mat)
    mod = obj.modifiers.new("Thickness", "SOLIDIFY")
    mod.thickness = thickness
    return obj


def caps_and_valleys(roof, coll, cap_mat, valley_mat, valley_half=0.22, ridge_vent_mat=None):
    """Ridge and hip caps and valley lining on the measured roof lines. With `ridge_vent_mat`, the main ridge gets a ridge vent."""
    for kind, a, b, sides in folded_strips(roof, ("ridge", "hip", "valley")):
        if kind == "valley":
            lo, hi = (a, b) if a.z < b.z else (b, a)
            hi = hi - (hi - lo).normalized() * 0.45  # stop short of the garage ridge, where the two valleys meet
            folded("Valley lining", lo, hi, sides, valley_half, 0.004, coll, valley_mat, 0.002)
        elif kind == "ridge" and ridge_vent_mat is not None and abs(a.z - Z_RIDGE * FT) < 0.01:
            folded("Ridge vent", a, b, sides, 0.21, 0.055, coll, ridge_vent_mat, 0.03)
        else:
            folded("Ridge cap" if kind == "ridge" else "Hip cap", a, b, sides, 0.17, 0.025, coll, cap_mat, 0.02)


def drip_edge(roof_edges, coll, mat):
    """Metal drip edge along every eave and rake."""
    up = Vector((0, 0, 1))
    for e in roof_edges:
        if e["kind"] not in ("eave", "rake"):
            continue
        a, b = Vector(e["from"]), Vector(e["to"])
        out = eave_out(a, b) if e["kind"] == "eave" else Vector((0, -1, 0))
        beam("Drip edge", a + out * 0.012 - up * 0.02, b + out * 0.012 - up * 0.02, 0.012, 0.06, up, coll, mat)


def eave_out(a, b):
    """The level direction away from the roof at an eave a-b."""
    d = (b - a).normalized()
    out = Vector((d.y, -d.x, 0))
    probe = ((a + b) / 2 + out * 0.5) / FT  # half a metre to one side, in feet: under the roof or not?
    under = (X0 < probe.x < X1 and Y0 < probe.y < Y1) or (GX0 < probe.x < GX1 and GY0 < probe.y < Y0)
    return -out if under else out


def build_roof_trim(roof_edges, coll, mats):
    """Fascia, gutters and downspouts, placed on the measured roof lines (the same in every phase)."""
    up = Vector((0, 0, 1))
    for e in roof_edges:
        a, b = Vector(e["from"]), Vector(e["to"])
        if e["kind"] == "rake":
            out = Vector((0, -1, 0))  # the only rakes are on the garage front gable
            beam("Rake fascia", a + out * 0.03 - up * 0.1, b + out * 0.03 - up * 0.1, 0.03, 0.2, up, coll, mats["trim"])
        elif e["kind"] == "eave":
            out = eave_out(a, b)
            beam("Fascia", a + out * 0.015 - up * 0.1, b + out * 0.015 - up * 0.1, 0.03, 0.2, up, coll, mats["trim"])
            beam("Gutter", a + out * 0.09 - up * 0.1, b + out * 0.09 - up * 0.1, 0.13, 0.12, up, coll, mats["gutter"])
            beam("Gutter channel", a + out * 0.09 - up * 0.039, b + out * 0.09 - up * 0.039, 0.10, 0.001, up, coll, mats["pipe"])
    # Downspouts at the outside wall corners, each with an elbow run back to the gutter corner.
    z_top = Z_EAVE * FT - 0.17
    for cx, cy, dx, dy in ((0, 0, -1, -1), (0, HOUSE_D, -1, 1), (HOUSE_W, HOUSE_D, 1, 1), (HOUSE_W, 0, 1, -1),
                           (GAR_X0, GAR_FRONT, -1, -1), (GAR_X1, GAR_FRONT, 1, -1)):
        foot = P(cx, cy, 0) + Vector((dx, dy, 0)) * 0.07
        box("Downspout", (foot.x, foot.y, z_top / 2), (0.08, 0.08, z_top), coll, mats["gutter"])
        corner = P(cx + dx * OH, cy + dy * OH, 0) - Vector((dx, dy, 0)) * 0.12
        beam("Downspout elbow", Vector((foot.x, foot.y, z_top)), Vector((corner.x, corner.y, z_top + 0.05)), 0.08, 0.08, up, coll, mats["gutter"])


PIPES = ((18.0, 21.0), (36.0, 22.0))  # plumbing vents on the back plane, feet
BOX_VENTS = ((24.0, 24.0), (30.0, 24.0))
FLUE = (10.0, 19.0)
BACK_TILT = Matrix.Rotation(-math.atan(SM), 3, "X")  # lies flat on the back (north) plane
FRONT_TILT = Matrix.Rotation(math.atan(SM), 3, "X")  # lies flat on the main front (south) plane


def on_back(x, y, lift=0.0):
    return P(x, y, main_back(x, y)) + Vector((0, 0, lift))


def on_front(x, y, lift=0.0):
    return P(x, y, main_front(x, y)) + Vector((0, 0, lift))


def add_roof_items(coll, mats):
    """The plumbing vent pipes and the wood-stove flue on the back (north) plane (the same in every phase)."""
    for x, y in PIPES:
        cylinder("Plumbing vent", on_back(x, y) - Vector((0, 0, 0.1)), 0.045, 0.45, coll, mats["pipe"])
    flue = on_back(*FLUE)
    cylinder("Stove flue", flue - Vector((0, 0, 0.1)), 0.10, 1.2, coll, mats["flue"])
    cylinder("Flue cap", flue + Vector((0, 0, 1.06)), 0.18, 0.12, coll, mats["flue"])  # sits on the pipe top (1.10)


def boots_and_flashing(coll, boot_mat, box_vent_mat=None):
    """Pipe boots and flue flashing; box vents only on the old roof (the new one has a ridge vent instead)."""
    for x, y in PIPES:
        box("Vent boot", on_back(x, y, 0.01), (0.32, 0.32, 0.03), coll, boot_mat, BACK_TILT)
    box("Flue flashing", on_back(*FLUE, 0.01), (0.6, 0.6, 0.03), coll, boot_mat, BACK_TILT)
    if box_vent_mat is not None:
        for x, y in BOX_VENTS:
            box("Box vent", on_back(x, y, 0.09), (0.45, 0.45, 0.18), coll, box_vent_mat, BACK_TILT)


# Damage on the old roof, in feet: missing shingles (felt showing) and creased tabs on the main front plane.
MISSING = ((8.0, 4.0), (10.5, 3.2), (34.0, 21.5))
CREASED = ((12.0, 6.0), (13.5, 5.5))
LIFTED_CAP_X = 22.0
DENT_X = 4.0  # along the front gutter, west of the porch


def build_phase_before(roof, coll, mats):
    caps_and_valleys(roof, coll, mats["old_cap"], mats["old_valley"])
    boots_and_flashing(coll, mats["rust"], mats["rust"])
    for i, (x, y) in enumerate(MISSING):
        tilt, at = (FRONT_TILT, on_front) if y < YM else (BACK_TILT, on_back)
        box(f"Missing shingle {i + 1}", at(x, y, 0.004), (0.92, 0.29, 0.004), coll, mats["felt"], tilt)
    for i, (x, y) in enumerate(CREASED):
        lift = Matrix.Rotation(math.atan(SM) + math.radians(14), 3, "X")
        box(f"Creased tab {i + 1}", on_front(x, y, 0.03), (0.33, 0.15, 0.008), coll, mats["old_tab"], lift)
    # A ridge cap piece blown loose: lifted 25 degrees at its downwind end.
    a = P(LIFTED_CAP_X, YM, Z_RIDGE) + Vector((0, 0, 0.05))
    box("Lifted ridge cap", a, (0.33, 0.34, 0.02), coll, mats["old_cap"], Matrix.Rotation(math.radians(25), 3, "Y"))
    # A dent in the front gutter: a pushed-in, darker crease on its face.
    face = P(DENT_X, Y0, Z_EAVE) + Vector((0, -0.14, -0.1))
    box("Gutter dent", face, (0.55, 0.03, 0.1), coll, mats["dent"], Matrix.Rotation(math.radians(16), 3, "Z"))


def build_phase_during(roof, edges, coll, mats):
    """Tear-off and dry-in: deck, ice and water, underlayment, new drip edge, a dumpster and yard protection."""
    for kind, a, b, sides in folded_strips(roof, ("valley",)):
        folded("Valley ice and water", a, b, sides, 0.46, 0.003, coll, mats["ice"], 0.001)
    drip_edge(edges, coll, mats["drip"])
    # Two replaced deck sheets on the torn-off back plane (fresh OSB), 4 x 8 ft each.
    for i, (x, y) in enumerate(((20.0, 24.0), (32.0, 20.0))):
        box(f"New deck sheet {i + 1}", on_back(x, y, 0.004), (8 * FT, 4 * FT, 0.004), coll, mats["new_osb"], BACK_TILT)
    # Shingle bundles staged near the main ridge.
    for i, x in enumerate((17.0, 19.0, 21.0, 23.0)):
        box(f"Shingle bundle {i + 1}", on_front(x, 12.0, 0.06), (1.0, 0.33, 0.1), coll, mats["bundle"], FRONT_TILT)
    # A 20-yard roll-off dumpster in the driveway, on boards, with the tear-off inside.
    dx, dy, L, Wd, H, t = GXM * FT, -34.0 * FT, 6.1, 2.44, 1.37, 0.06
    for name, c, size in (("Dumpster floor", (dx, dy, 0.12), (Wd, L, 0.08)),
                          ("Dumpster side", (dx - Wd / 2, dy, H / 2 + 0.1), (t, L, H)), ("Dumpster side", (dx + Wd / 2, dy, H / 2 + 0.1), (t, L, H)),
                          ("Dumpster end", (dx, dy - L / 2, H / 2 + 0.1), (Wd, t, H)), ("Dumpster end", (dx, dy + L / 2, H / 2 + 0.1), (Wd, t, H))):
        box(name, c, size, coll, mats["dumpster"])
    box("Tear-off", (dx, dy, 0.85), (Wd - 0.1, L - 0.1, 1.2), coll, mats["felt"])
    rnd = random.Random(11)
    for i in range(40):
        p = Vector((dx + rnd.uniform(-1.0, 1.0), dy + rnd.uniform(-2.8, 2.8), 1.47 + rnd.uniform(0, 0.12)))
        rot = Matrix.Rotation(rnd.uniform(-0.5, 0.5), 3, "X") @ Matrix.Rotation(rnd.uniform(0, 3.1), 3, "Z")
        box(f"Old shingle {i + 1}", p, (0.9, 0.3, 0.01), coll, mats["old_tab"] if i % 3 else mats["felt"], rot)
    for i, off in enumerate((-1.6, 1.6)):
        box(f"Driveway board {i + 1}", (dx, dy + off, 0.06), (2.9, 1.2, 0.02), coll, mats["new_osb"])
    # Tarps over the shrubs and along the front foundation; a ladder at the front-west corner.
    for i, x in enumerate((2.5, 8.5, 18.0)):
        box(f"Shrub tarp {i + 1}", (x * FT, -0.8, 0.45), (1.6, 1.25, 0.9), coll, mats["tarp"])
    box("Ground tarp", (13.5 * FT, -1.9, 0.015), (27 * FT, 1.6, 0.01), coll, mats["tarp"])
    lx, top = 1.2, Z_EAVE * FT + 0.9
    for side in (-0.22, 0.22):
        beam("Ladder rail", Vector((lx + side, -2.0, 0)), Vector((lx + side, Y0 * FT - 0.18, top)), 0.03, 0.07, Vector((0, 1, 0)), coll, mats["ladder"])
    for r in range(1, 12):
        t = r / 12
        y, z = -2.0 + (Y0 * FT - 0.18 + 2.0) * t, top * t
        beam("Ladder rung", Vector((lx - 0.22, y, z)), Vector((lx + 0.22, y, z)), 0.03, 0.03, Vector((0, 0, 1)), coll, mats["ladder"])


def build_phase_after(roof, edges, coll, mats):
    caps_and_valleys(roof, coll, mats["cap"], mats["valley_metal"], ridge_vent_mat=mats["ridge_vent"])
    drip_edge(edges, coll, mats["drip"])
    boots_and_flashing(coll, mats["boot"])


def build_site(coll, mats):
    random.seed(7)
    noise.seed_set(7)
    # Lawn, driveway, front walk, sidewalk and street.
    mesh_obj("Lawn", [(-1000, -1000, 0), (1000, -1000, 0), (1000, 1000, 0), (-1000, 1000, 0)], [(0, 1, 2, 3)], coll, mats["lawn"])
    dw_y0, dw_y1 = GAR_FRONT * FT, -44 * FT
    box("Driveway", (GXM * FT, (dw_y0 + dw_y1) / 2, 0.02), (20 * FT, dw_y0 - dw_y1, 0.06), coll, mats["concrete"])
    box("Front walk", (23.0 * FT, -10 * FT, 0.02), (4 * FT, 16 * FT, 0.06), coll, mats["concrete"])
    box("Walk to drive", ((25.0 + GXM - 10.0) / 2 * FT, -17 * FT, 0.02), ((GXM - 10.0 - 25.0) * FT, 4 * FT, 0.06), coll, mats["concrete"])
    box("Sidewalk", (27 * FT, -46 * FT, 0.03), (300, 5 * FT, 0.07), coll, mats["concrete"])
    box("Boulevard", (27 * FT, -52 * FT, 0.01), (300, 7 * FT, 0.03), coll, mats["lawn"])
    box("Street", (27 * FT, -72 * FT, 0.0), (300, 34 * FT, 0.04), coll, mats["asphalt"])
    # Conifers (ponderosa pine and Douglas fir shapes) around the yard, clear of the camera lines.
    spots = [(-40, -24, 60), (-34, 46, 70), (-10, 74, 52), (104, 72, 66), (84, -34, 48), (112, 4, 40), (-46, 22, 44), (22, 84, 74), (118, 40, 58)]
    for i, (x, y, h) in enumerate(spots):
        x, y, h = x * FT, y * FT, h * FT * (1 + 0.15 * (random.random() - 0.5))  # heights in feet
        cylinder(f"Trunk {i + 1}", (x, y, 0), 0.04 * h ** 0.8, h * 0.3, coll, mats["bark"], segments=8)
        tiers = 9
        for t in range(tiers):
            frac = t / (tiers - 1)
            r = h * 0.2 * (1 - frac * 0.85) * (0.9 + 0.2 * random.random())
            cone(f"Conifer {i + 1}.{t + 1}", (x, y, h * (0.12 + 0.09 * t)), r, h * 0.2, coll, mats["conifer"], segments=18, jitter=0.5)
    # Shrubs along the front wall.
    for i, x in enumerate((2.5, 8.5, 18.0)):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.55, location=(x * FT, -0.8, 0.35))
        sh = bpy.context.active_object
        sh.name = f"Shrub {i + 1}"
        sh.scale = (1.3, 1.0, 0.8)
        sh.data.materials.append(mats["conifer"])
        for c in sh.users_collection:
            c.objects.unlink(sh)
        coll.objects.link(sh)
    # Mountains on every side, as around a valley town: a ring of noise terrain 0.9 to 4 km out.
    nt, nr = 240, 28
    verts, faces = [], []
    for j in range(nr):
        r = 900 + 3100 * (j / (nr - 1)) ** 1.3
        for i in range(nt):
            th = 2 * math.pi * i / nt
            p = Vector((math.cos(th), math.sin(th), 0)) * 2.2
            h = noise.fractal(p + Vector((0, 0, r / 1400.0)), 0.8, 2.1, 5)
            ramp = min(1.0, (r - 900) / 700.0)
            z = -40 + ramp * (380 + 260 * h) * (0.75 + 0.35 * math.sin(th * 3 + 1.2))
            verts.append((r * math.cos(th) + 8, r * math.sin(th) + 4, z))
    for j in range(nr - 1):
        for i in range(nt):
            a, b = j * nt + i, j * nt + (i + 1) % nt
            faces.append((a, b, b + nt, a + nt))
    mtn = mesh_obj("Mountains", verts, faces, coll, mats["mountains"])
    for poly in mtn.data.polygons:
        poly.use_smooth = True


# ---------------------------------------------------------------------------------------------------------------------
# Phases of the roof replacement, and the shots the app's photo steps ask for (packages/domain/src/photos.ts,
# packages/domain/src/inspection.ts, docs/spec/photo-contract.md 7 and 7a)
# ---------------------------------------------------------------------------------------------------------------------
PHASES = ("before", "during", "after")
ROOF_SLOTS = ("new", "old", "deck", "underlay", "partial")  # the roof's material slots, in build_roof order
PHASE_ROOF = {
    "before": lambda pid: "old",
    "during": lambda pid: {"main-back": "deck", "main-front": "partial"}.get(pid, "underlay"),
    "after": lambda pid: "new",
}
CAPTURE_DAY = {"before": 0, "during": 1, "after": 2}  # days after the first visit, for a sample job's capture times


def apply_phase(phase, roof, colls):
    for name, c in colls.items():
        c.hide_render = name != phase
    layer = roof.data.attributes["plane"]
    for poly in roof.data.polygons:
        pid = ROOF_PLANES[layer.data[poly.index].value][0]
        poly.material_index = ROOF_SLOTS.index(PHASE_ROOF[phase](pid))


def house_centre():
    return Vector((HOUSE_W / 2 * FT, (HOUSE_D + GAR_FRONT) / 2 * FT, 2.6))


def cam_spec(loc, target, lens=28.0, ortho=None):
    return {"loc": Vector(loc), "target": Vector(target), "lens": lens, "ortho": ortho}


def base_cams():
    """The eight base views (the finished house), by file name."""
    c = house_centre()
    sh = on_back(30.0, 21.0)
    vm = P(GX0, Y0, Z_EAVE).lerp(P(GXM, GY_MEET, Z_GRIDGE), 0.55)
    pv = on_back(18.0, 21.0)
    ge = P(GX0, GAR_FRONT + 2.0, Z_EAVE)
    hp = P(X0 + HW, YM, Z_RIDGE)  # the west ridge end, away from where the garage valleys meet
    mid = ((X0 + X1) / 2 * FT, (GY0 + Y1) / 2 * FT)
    return {
        "front-3q": (cam_spec((-5.0, -17.0, 1.7), c + Vector((-0.5, 0, 0.9)), 24), (1280, 853)),
        "rear-3q": (cam_spec((25.0, 21.0, 1.8), c + Vector((0.5, 2.5, 1.0)), 24), (1280, 853)),
        "top-down": (cam_spec((*mid, 60.0), (*mid, 0), ortho=19.5), (1024, 1024)),
        "closeup-shingles": (cam_spec(sh + Vector((0.4, -0.9, 1.1)), sh + Vector((0, 0.5, 0))), (1024, 768)),
        "closeup-valley": (cam_spec(vm + Vector((-2.2, -2.0, 1.6)), vm + Vector((0.2, 0.2, -0.3))), (1024, 768)),
        "closeup-vent": (cam_spec(pv + Vector((0.9, -0.9, 0.9)), pv + Vector((0, 0, 0.2)), 30), (1024, 768)),
        "closeup-gutter": (cam_spec(ge + Vector((-1.6, -2.4, 0.15)), ge + Vector((0, 1.5, -0.1)), 26), (1024, 768)),
        "closeup-hip-ridge": (cam_spec(hp + Vector((-1.8, -2.6, 1.3)), hp + Vector((0.4, 0, -0.2))), (1024, 768)),
    }


# The base views as photos of the finished job (phase "after"): shot, §7a group, description.
BASE_SHOTS = {
    "front-3q": ("walk-around-front", "side:front", "Final walk-around: the front and the garage, clean yard"),
    "rear-3q": ("walk-around-back", "side:back", "Final walk-around: the back and the deck"),
    "top-down": ("drone-straight-down", "drone:straight-down", "Straight down over the whole finished roof"),
    "closeup-shingles": ("shingles-closeup", "roof-section:main-back", "New laminated shingles and box-vent-free back slope"),
    "closeup-valley": ("valley", "accessory:valley-west", "New open metal valley where the garage roof meets the main roof"),
    "closeup-vent": ("pipe-boot", "accessory:plumbing-vent-1", "New pipe boot on a plumbing vent"),
    "closeup-gutter": ("gutter-drip-edge", "accessory:gutter-garage", "Drip edge, fascia and gutter at the garage front corner"),
    "closeup-hip-ridge": ("hip-and-ridge-caps", "accessory:ridge", "Hip and ridge caps where the west hips meet the ridge, with the stove flue"),
}


def elevation_cams():
    return {
        "front": cam_spec((8.2, -27.0, 1.7), (8.2, 0.0, 3.0), 28),
        "back": cam_spec((8.2, 21.5, 1.7), (8.2, 4.0, 3.0), 20),
        "left": cam_spec((-10.3, 1.5, 1.7), (0.0, 1.5, 2.8), 20),
        "right": cam_spec((28.0, 1.0, 1.7), (16.0, 1.0, 2.8), 22),
    }


def drone_angle_cams():
    c = house_centre()
    return {side: cam_spec(c + Vector((dx, dy, 0)) * 20 + Vector((0, 0, 21)), c + Vector((0, 0, 1.0)), 30)
            for side, dx, dy in (("front", 0, -1), ("back", 0, 1), ("left", -1, 0), ("right", 1, 0))}


def plane_cams(roof):
    layer = roof.data.attributes["plane"]
    cams = {}
    for poly in roof.data.polygons:
        pid = ROOF_PLANES[layer.data[poly.index].value][0]
        c = roof.matrix_world @ poly.center
        cams[pid] = cam_spec(c + poly.normal * 12.0, c, 24)
    return cams


def shot(phase, name, stage, group, desc, spec, res=(1024, 683), line=None, finding=None):
    return {"phase": phase, "shot": name, "stage": stage, "group": group, "inspectionLine": line, "finding": finding,
            "description": desc, "spec": spec, "res": res, "file": f"renders/{phase}/{name}.jpg"}


def phase_shots(phase, roof):
    """Every shot for one phase. Stages are the app's upload stages; groups are photo-contract 7a's sections."""
    shots = []
    sides, drones, planes, base = elevation_cams(), drone_angle_cams(), plane_cams(roof), base_cams()
    names = {pid: name for pid, name, _f, _o in ROOF_PLANES}
    close = (960, 720)
    if phase in ("before", "after"):
        stage = "before_work" if phase == "before" else "finished_cleanup"
        word = "Before work" if phase == "before" else "Finished"
        for side, spec in sides.items():
            shots.append(shot(phase, f"side-{side}", stage, f"side:{side}", f"{word}: the {side} of the house", spec))
        for side, spec in drones.items():
            shots.append(shot(phase, f"drone-angle-{side}", stage, "drone:angle", f"{word}: about 45 degrees over the {side} of the house", spec))
        for pid, spec in planes.items():
            st = "inspection" if phase == "before" else stage
            shots.append(shot(phase, f"plane-{pid}", st, f"roof-section:{pid}", f"{word}: {names[pid]}, from above", spec))
    if phase == "before":
        top, _ = base["top-down"]
        shots.append(shot(phase, "drone-straight-down", "before_work", "drone:straight-down", "The old roof, straight down", top, (1024, 1024)))
        dmg = "pre_existing_damage"
        def near(target, off, lens=28):
            return cam_spec(target + Vector(off), target, lens)
        shots += [
            shot(phase, "hail-bruises", "inspection", "roof-section:main-back", "Hail bruises and granule loss on the back slope",
                 base["closeup-shingles"][0], close, finding=dmg),
            shot(phase, "missing-shingles", "inspection", "roof-section:main-front", "Wind-blown missing shingles, felt showing",
                 near(on_front(8.6, 4.3), (0.4, -1.4, 1.3)), close, finding=dmg),
            shot(phase, "creased-tabs", "inspection", "roof-section:main-front", "Creased and lifted shingle tabs",
                 near(on_front(12.7, 5.8), (0.4, -1.3, 1.1)), close, finding=dmg),
            shot(phase, "lifted-ridge-cap", "inspection", "accessory:ridge", "A ridge cap lifted by wind",
                 near(P(LIFTED_CAP_X, YM, Z_RIDGE), (1.2, -1.8, 0.9)), close, finding=dmg),
            shot(phase, "box-vent-rust", "inspection", "accessory:box-vent-1", "Rusted box vent",
                 near(on_back(*BOX_VENTS[0]), (0.7, 1.4, 1.4)), close, line="ventilation", finding=dmg),
            shot(phase, "pipe-boot-worn", "inspection", "accessory:plumbing-vent-1", "Worn, rusted pipe flashing",
                 base["closeup-vent"][0], close, line="flashing"),
            shot(phase, "valley-worn", "inspection", "accessory:valley-west", "The worn valley where the garage meets the main roof",
                 base["closeup-valley"][0], close, line="flashing"),
            shot(phase, "gutter-dent", "inspection", "accessory:gutter-front", "A dent in the front gutter",
                 near(P(DENT_X, Y0, Z_EAVE) + Vector((0, -0.14, -0.1)), (0.9, -2.0, 0.4), 30), close, line="gutters", finding=dmg),
            shot(phase, "access-driveway", "inspection", None, "Access: the driveway and the street side for the dumpster",
                 base["front-3q"][0], line="access"),
        ]
    if phase == "during":
        top, _ = base["top-down"]
        eave_pt = P(GX0 + 2.0, -10.0, gar_west(GX0 + 2.0, -10.0))
        shots += [
            shot(phase, "drone-straight-down", "decking_repairs", "drone:straight-down",
                 "Tear-off: the deck exposed on the back slope, the rest dried in", top, (1024, 1024)),
            shot(phase, "walk-around-front", "decking_repairs", "side:front", "Work in progress from the street", base["front-3q"][0]),
            shot(phase, "dumpster-yard-protection", "decking_repairs", None, "The dumpster on boards in the drive, tarps over the shrubs and lawn",
                 cam_spec((-2.0, -17.0, 2.4), (8.0, -5.0, 1.2), 24), line="access"),
            shot(phase, "plane-main-back", "decking_repairs", "roof-section:main-back", "The back slope torn off to the deck",
                 planes["main-back"]),
            shot(phase, "deck-replaced-sheets", "decking_repairs", "roof-section:main-back", "Two rotted deck sheets replaced with new OSB",
                 cam_spec(on_back(20.0, 24.0) + Vector((0.5, 2.6, 2.6)), on_back(20.0, 24.0), 24), close, line="decking"),
            shot(phase, "ice-water-eave", "underlayment_flashing", "accessory:eaves", "Ice and water shield 3 ft up from the eave, drip edge on",
                 cam_spec(eave_pt + Vector((-2.0, -0.6, 1.4)), eave_pt, 26), close, line="flashing"),
            shot(phase, "valley-ice-water", "underlayment_flashing", "accessory:valley-west", "Ice and water shield down the valley",
                 base["closeup-valley"][0], close, line="flashing"),
            shot(phase, "drip-edge", "underlayment_flashing", "accessory:drip-edge", "New drip edge at the eave and rake",
                 base["closeup-gutter"][0], close, line="flashing"),
            shot(phase, "plane-main-west", "underlayment_flashing", "roof-section:main-west", "Synthetic underlayment on the west hip",
                 planes["main-west"]),
            shot(phase, "plane-main-front", "underlayment_flashing", "roof-section:main-front", "Starter and the first courses of new shingles going on",
                 planes["main-front"]),
        ]
    if phase == "after":
        rv = P(27.0, YM, Z_RIDGE)
        shots.append(shot(phase, "ridge-vent", "finished_cleanup", "accessory:ridge", "The new ridge vent on the main ridge",
                          cam_spec(rv + Vector((1.0, -2.2, 1.2)), rv, 28), close))
    return shots


def write_manifest(out, roof):
    photos = []
    for phase in PHASES:
        for sh in phase_shots(phase, roof):
            photos.append({k: sh[k] for k in ("phase", "shot", "stage", "group", "inspectionLine", "finding", "description", "file")}
                          | {"width": sh["res"][0], "height": sh["res"][1], "captureDay": CAPTURE_DAY[phase]})
    for name, (spec, res) in base_cams().items():
        sname, group, desc = BASE_SHOTS[name]
        photos.append({"phase": "after", "shot": sname, "stage": "finished_cleanup", "group": group, "inspectionLine": None, "finding": None,
                       "description": desc, "file": f"renders/{name}.jpg", "width": res[0], "height": res[1], "captureDay": CAPTURE_DAY["after"]})
    manifest = {
        "synthetic": True,
        "note": "Synthetic sample house, not a real property. Rendered photos for a sample roof replacement; stage keys are the app's "
                "upload stages (packages/domain/src/photos.ts), groups follow docs/spec/photo-contract.md 7a, inspectionLine and finding "
                "are packages/domain/src/inspection.ts keys. captureDay is days after the first visit.",
        "photos": photos,
    }
    with open(os.path.join(out, "renders", "manifest.json"), "w") as fh:
        json.dump(manifest, fh, indent=1)
        fh.write("\n")


def setup_world_and_render(samples):
    scene = bpy.context.scene
    world = bpy.data.worlds.new("Overcast")
    scene.world = world
    if bpy.app.version < (5, 0, 0):
        world.use_nodes = True
    nt = world.node_tree
    bg = next(n for n in nt.nodes if n.type == "BACKGROUND")
    # Soft high overcast: a bright grey-blue dome, lighter at the horizon.
    tc = nt.nodes.new("ShaderNodeTexCoord")
    grad = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Generated"], grad.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = (0.80, 0.83, 0.86, 1)
    ramp.color_ramp.elements[1].position = 0.6
    ramp.color_ramp.elements[1].color = (0.50, 0.58, 0.70, 1)
    nt.links.new(grad.outputs["Z"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = 1.1
    sun = bpy.data.lights.new("Sun", "SUN")
    sun.energy = 1.6
    sun.angle = math.radians(18)  # a thin overcast: soft shadow edges
    sun_obj = bpy.data.objects.new("Sun", sun)
    scene.collection.objects.link(sun_obj)
    sun_obj.rotation_euler = (math.radians(50), 0, math.radians(-35))
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.03
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    try:
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
    except TypeError:
        pass
    scene.cycles.seed = 7
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 82
    scene.render.film_transparent = False
    try:
        scene.view_settings.view_transform = "AgX"
    except TypeError:
        pass


def render(name, spec, out, res, only, quality=82):
    if only and name != only:
        return
    scene = bpy.context.scene
    cam = camera(name, spec["loc"], spec["target"], spec["lens"], spec["ortho"])
    scene.camera = cam
    scene.render.image_settings.quality = quality
    scene.render.resolution_x, scene.render.resolution_y = res
    scene.render.resolution_percentage = 100
    scene.render.filepath = os.path.join(out, "renders", name + ".jpg")
    t = time.time()
    bpy.ops.render.render(write_still=True)
    print(f"sample-house: rendered {name} in {time.time() - t:.0f} s", flush=True)


def point_on(zfn, x, y, lift=0.0):
    return P(x, y, zfn(x, y)) + Vector((0, 0, lift))


def export_glb(out, colls, roof):
    """The house alone (no site, trees or mountains), with plain colours, no textures and a zero-thickness roof."""
    roof.modifiers.clear()
    for m in bpy.data.materials:
        if "export_color" not in m:
            continue
        b = principled(m)
        for link in list(b.inputs["Base Color"].links):
            m.node_tree.links.remove(link)
        b.inputs["Base Color"].default_value = (*m["export_color"], 1.0)
        for link in list(b.inputs["Normal"].links):
            m.node_tree.links.remove(link)
    bpy.ops.object.select_all(action="DESELECT")
    for c in colls:
        for o in c.all_objects:
            o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(out, "sample-house.glb"),
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_texcoords=False,
        export_normals=False,
        export_attributes=False,
        export_extras=False,
    )


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser(prog="build_house.py")
    ap.add_argument("--out", required=True)
    ap.add_argument("--samples", type=int, default=48)
    ap.add_argument("--skip-render", action="store_true")
    ap.add_argument("--only")
    ap.add_argument("--views", choices=("all", "base", "phases"), default="all")
    args = ap.parse_args(argv)
    out = os.path.abspath(args.out)
    os.makedirs(os.path.join(out, "renders"), exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    house = collection("House")
    site = collection("Site")
    new_a, new_b = (0.075, 0.068, 0.062), (0.16, 0.145, 0.125)  # weathered-wood laminate
    mats = {
        "shingle": shingle_material("Shingles", new_a, new_b),
        "old_shingle": add_wear(shingle_material("Old shingles", (0.15, 0.14, 0.13), (0.27, 0.25, 0.22))),
        "deck_osb": deck_material(),
        "underlay": underlay_material(),
        "partial": partial_material(new_a, new_b, 2.6),
        "cap": material("Ridge cap", (0.10, 0.095, 0.09), rough=0.9),
        "ridge_vent": material("Ridge vent", (0.08, 0.075, 0.07), rough=0.85),
        "old_cap": material("Old ridge cap", (0.22, 0.21, 0.19), rough=0.95),
        "valley_metal": material("Valley metal", (0.13, 0.10, 0.08), rough=0.45, metal=0.5),
        "old_valley": material("Old valley metal", (0.30, 0.20, 0.12), rough=0.8, metal=0.3),
        "rust": material("Rusted metal", (0.20, 0.10, 0.055), rough=0.85),
        "felt": material("Old felt", (0.025, 0.025, 0.028), rough=0.9),
        "old_tab": material("Old shingle tab", (0.20, 0.19, 0.17), rough=0.95),
        "dent": material("Gutter dent", (0.16, 0.16, 0.15), rough=0.6),
        "ice": material("Ice and water shield", (0.035, 0.035, 0.04), rough=0.6),
        "drip": material("Drip edge", (0.85, 0.85, 0.82), rough=0.35, metal=0.3),
        "new_osb": material("New OSB", (0.74, 0.60, 0.38), rough=0.8),
        "bundle": material("Shingle bundle wrap", (0.55, 0.56, 0.58), rough=0.4),
        "dumpster": material("Dumpster steel", (0.06, 0.20, 0.26), rough=0.6),
        "tarp": material("Blue tarp", (0.04, 0.16, 0.50), rough=0.5),
        "ladder": material("Ladder aluminium", (0.75, 0.76, 0.78), rough=0.3, metal=1.0),
        "siding": siding_material("Siding", (0.42, 0.47, 0.40)),  # sage green lap siding
        "trim": material("Trim", (0.85, 0.84, 0.80), rough=0.5),
        "foundation": material("Concrete", (0.50, 0.49, 0.46), rough=0.9),
        "concrete": material("Flatwork", (0.60, 0.59, 0.56), rough=0.9),
        "asphalt": material("Asphalt", (0.07, 0.07, 0.075), rough=0.9),
        "glass": material("Glass", (0.03, 0.04, 0.05), rough=0.05),
        "door": material("Front door", (0.32, 0.09, 0.06), rough=0.4),
        "garage_door": garage_door_material(),
        "vent": material("Gable vent", (0.15, 0.15, 0.15), rough=0.6),
        "gutter": material("Gutter", (0.80, 0.80, 0.77), rough=0.35, metal=0.3),
        "pipe": material("Vent pipe", (0.05, 0.05, 0.05), rough=0.5),
        "boot": material("Flashing", (0.06, 0.06, 0.06), rough=0.6),
        "flue": material("Flue", (0.55, 0.56, 0.57), rough=0.3, metal=1.0),
        "deck": material("Cedar", (0.36, 0.22, 0.13), rough=0.7),
        "lawn": grass_material(),
        "bark": material("Bark", (0.20, 0.12, 0.08), rough=0.9),
        "conifer": conifer_material(),
        "mountains": mountain_material(),
    }

    roof = build_roof(house, [mats[k] for k in ("shingle", "old_shingle", "deck_osb", "underlay", "partial")])
    planes, edges, totals, area = measure_roof(roof)
    project = write_measurements(out, planes, edges, totals, area)
    print("sample-house: measured", json.dumps(project["measured"]), "waste", project["waste"]["pct"], "pitches", project["measure"]["gauges"], flush=True)

    solid = roof.modifiers.new("Thickness", "SOLIDIFY")
    solid.thickness = 0.06
    solid.offset = -1.0
    build_house(house, mats)
    build_roof_trim(edges, house, mats)
    add_roof_items(house, mats)
    phases = {p: collection("Phase " + p) for p in PHASES}
    build_phase_before(roof, phases["before"], mats)
    build_phase_during(roof, edges, phases["during"], mats)
    build_phase_after(roof, edges, phases["after"], mats)

    if not args.skip_render:
        build_site(site, mats)
        setup_world_and_render(args.samples)
        if args.views in ("all", "base"):
            apply_phase("after", roof, phases)
            for name, (spec, res) in base_cams().items():
                render(name, spec, out, res, args.only)
        if args.views in ("all", "phases"):
            for phase in PHASES:
                os.makedirs(os.path.join(out, "renders", phase), exist_ok=True)
                apply_phase(phase, roof, phases)
                for sh in phase_shots(phase, roof):
                    render(f"{phase}/{sh['shot']}", sh["spec"], out, sh["res"], args.only, quality=80)
        if not args.only:
            write_manifest(out, roof)

    apply_phase("after", roof, phases)
    export_glb(out, [house, phases["after"]], roof)
    print("sample-house: wrote", out, flush=True)

if __name__ == "__main__":  # Blender runs -P scripts as __main__; culdesac.py imports this file as a library
    main()
