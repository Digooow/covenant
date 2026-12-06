"""Gera o kit modular do chibi (corpo base + rostos + cabelos) e exporta um unico .glb.

Uso (bpy como modulo ou dentro do Blender):
  python scripts/blender/chibi_modular_kit.py --out <arquivo.glb>
  blender -b -P scripts/blender/chibi_modular_kit.py -- --out <arquivo.glb>

Hierarquia exportada (nomes estaveis consumidos pelo cliente Babylon):
  chibi_root > chibi_hips > chibi_leg_l | chibi_leg_r | chibi_spine
  chibi_spine > chibi_head | chibi_arm_l | chibi_arm_r
  chibi_head > face_<estilo> | hair_<estilo>
Materiais tingiveis: chibi_skin, chibi_hair, chibi_iris, chibi_outfit.
"""

import argparse
import math
import os
import sys

import bpy
import bmesh
from mathutils import Euler, Vector

FACE_STYLES = ("bright", "calm", "cheerful", "fierce")
HAIR_STYLES = ("short", "long", "braid", "curly", "hooded", "shaved")

HEAD_CENTER = Vector((0.0, 0.0, 0.735))
HEAD_RADII = Vector((0.262, 0.245, 0.235))
NECK_PIVOT = Vector((0.0, 0.0, 0.5))
HIP_PIVOT = Vector((0.0, 0.0, 0.27))
SHOULDER_PIVOT = Vector((0.152, 0.0, 0.455))
LEG_PIVOT = Vector((0.07, 0.0, 0.25))
EYE_CENTER = Vector((0.088, 0.0, 0.7))
DECAL_PLANE_Y = -0.6
METABALL_RESOLUTION = 0.014
HAIR_TRIANGLE_BUDGET = 2600
METABALL_SURFACE_RATIO = 0.575

PALETTE = {
    "skin": "#f1c9a5",
    "hair": "#2a354d",
    "iris": "#3b7dd8",
    "outfit": "#3fa66b",
    "trim": "#f6e9cd",
    "leather": "#592918",
    "boots": "#5b4130",
    "pants": "#2a354d",
    "metal": "#c49a45",
    "ink": "#16121c",
    "eye_light": "#f3ede0",
    "mouth": "#840136",
    "blush": "#e4a98e",
}


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    return parser.parse_args(argv)


def hex_to_linear(hex_str):
    clean = hex_str.lstrip("#")
    channels = [int(clean[i : i + 2], 16) / 255.0 for i in (0, 2, 4)]
    linear = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels]
    return (*linear, 1.0)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def build_materials():
    materials = {}
    for key, hex_str in PALETTE.items():
        mat = bpy.data.materials.new(f"chibi_{key}")
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        bsdf.inputs["Base Color"].default_value = hex_to_linear(hex_str)
        bsdf.inputs["Roughness"].default_value = 0.82
        bsdf.inputs["Metallic"].default_value = 0.0
        materials[key] = mat
    return materials


def new_empty(name, parent, world_location):
    empty = bpy.data.objects.new(name, None)
    empty.empty_display_size = 0.05
    bpy.context.scene.collection.objects.link(empty)
    empty["world_location"] = list(world_location)
    empty.parent = parent
    parent_location = Vector(parent["world_location"]) if parent else Vector()
    empty.location = world_location - parent_location
    return empty


def mesh_object(name, mesh, material, parent):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    if material is not None:
        mesh.materials.append(material)
    offset = Vector(parent["world_location"])
    mesh.transform(_translation(-offset))
    obj.parent = parent
    return obj


def _translation(offset):
    from mathutils import Matrix

    return Matrix.Translation(offset)


def finish_mesh(bm, name, smooth=True):
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        mesh.shade_smooth()
    return mesh


def ellipsoid_mesh(name, center, radii, segments=24, rings=12):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=rings, radius=1.0)
    for vert in bm.verts:
        vert.co = Vector((vert.co.x * radii.x, vert.co.y * radii.y, vert.co.z * radii.z)) + center
    return finish_mesh(bm, name)


def torus_mesh(name, center, major, minor, depth_scale=1.0, segments=28, sides=10):
    bm = bmesh.new()
    rings = []
    for i in range(segments):
        theta = 2 * math.pi * i / segments
        ring = []
        for j in range(sides):
            phi = 2 * math.pi * j / sides
            radial = major + minor * math.cos(phi)
            ring.append(
                bm.verts.new(
                    (
                        center.x + radial * math.cos(theta),
                        center.y + radial * math.sin(theta) * depth_scale,
                        center.z + minor * math.sin(phi),
                    )
                )
            )
        rings.append(ring)
    for i in range(segments):
        nxt = rings[(i + 1) % segments]
        cur = rings[i]
        for j in range(sides):
            bm.faces.new((cur[j], nxt[j], nxt[(j + 1) % sides], cur[(j + 1) % sides]))
    return finish_mesh(bm, name)


def lathe_mesh(name, profile, center, depth_scale=1.0, segments=24, tilt_y=0.0):
    bm = bmesh.new()
    rings = []
    for radius, height in profile:
        ring = []
        for i in range(segments):
            theta = 2 * math.pi * i / segments
            x = radius * math.cos(theta)
            y = radius * math.sin(theta) * depth_scale
            ring.append(bm.verts.new((x, y, height)))
        rings.append(ring)
    for cur, nxt in zip(rings, rings[1:]):
        for i in range(segments):
            j = (i + 1) % segments
            bm.faces.new((cur[i], cur[j], nxt[j], nxt[i]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    if tilt_y:
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=_rotation_y(tilt_y))
    bmesh.ops.translate(bm, verts=bm.verts, vec=center)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return finish_mesh(bm, name)


def _rotation_y(angle):
    from mathutils import Matrix

    return Matrix.Rotation(angle, 3, "Y")


def rounded_box_mesh(name, center, size, bevel=0.35):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for vert in bm.verts:
        vert.co = Vector((vert.co.x * size.x, vert.co.y * size.y, vert.co.z * size.z)) + center
    bmesh.ops.bevel(
        bm,
        geom=list(bm.edges),
        offset=min(size) * bevel,
        segments=3,
        affect="EDGES",
        profile=0.5,
    )
    return finish_mesh(bm, name)


def metaball_mesh(family, elements, resolution=METABALL_RESOLUTION):
    meta = bpy.data.metaballs.new(f"mb{family}")
    meta.resolution = resolution
    meta.render_resolution = resolution
    meta.threshold = 0.6
    for spec in elements:
        element = meta.elements.new(type=spec.get("type", "ELLIPSOID"))
        element.co = spec["co"]
        element.radius = spec.get("radius", 1.0)
        size = [axis / METABALL_SURFACE_RATIO for axis in spec.get("size", (1.0, 1.0, 1.0))]
        element.size_x, element.size_y, element.size_z = size
        element.stiffness = spec.get("stiffness", 2.0)
        element.use_negative = spec.get("negative", False)
        if "tilt" in spec:
            element.rotation = Euler((spec.get("pitch", 0.0), spec["tilt"], 0.0)).to_quaternion()
    obj = bpy.data.objects.new(f"mb{family}", meta)
    bpy.context.scene.collection.objects.link(obj)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    depsgraph.update()
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(depsgraph))
    bpy.data.objects.remove(obj)
    bpy.data.metaballs.remove(meta)
    mesh.shade_smooth()
    return mesh


def decimate_to_budget(obj, budget=HAIR_TRIANGLE_BUDGET):
    obj.data.calc_loop_triangles()
    triangles = len(obj.data.loop_triangles)
    if triangles <= budget:
        return
    modifier = obj.modifiers.new("decimate", "DECIMATE")
    modifier.ratio = budget / triangles
    apply_modifiers(obj)
    obj.data.shade_smooth()


def apply_modifiers(obj):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    depsgraph.update()
    evaluated = obj.evaluated_get(depsgraph)
    mesh = bpy.data.meshes.new_from_object(evaluated)
    old = obj.data
    obj.modifiers.clear()
    obj.data = mesh
    if old.users == 0:
        bpy.data.meshes.remove(old)


def polar_patch(bm, center, radii, start, end, rings=3, steps=20, rotation=0.0):
    closed = abs(end - start - 2 * math.pi) < 1e-6
    count = steps if closed else steps + 1
    hub = bm.verts.new((center[0], DECAL_PLANE_Y, center[1]))
    previous = None
    cos_r, sin_r = math.cos(rotation), math.sin(rotation)
    for ring in range(1, rings + 1):
        t = ring / rings
        current = []
        for k in range(count):
            angle = start + (end - start) * k / steps
            lx = radii[0] * t * math.cos(angle)
            lz = radii[1] * t * math.sin(angle)
            x = center[0] + lx * cos_r - lz * sin_r
            z = center[1] + lx * sin_r + lz * cos_r
            current.append(bm.verts.new((x, DECAL_PLANE_Y, z)))
        _bridge_ring(bm, hub, previous, current, closed)
        previous = current


def _bridge_ring(bm, hub, previous, current, closed):
    span = len(current) if closed else len(current) - 1
    for k in range(span):
        nxt = (k + 1) % len(current)
        if previous is None:
            bm.faces.new((hub, current[nxt], current[k]))
        else:
            bm.faces.new((previous[k], previous[nxt], current[nxt], current[k]))


def arc_strip(bm, center, radius, width, start, end, steps=16, squash=1.0, rotation=0.0):
    inner, outer = [], []
    cos_r, sin_r = math.cos(rotation), math.sin(rotation)
    for k in range(steps + 1):
        angle = start + (end - start) * k / steps
        taper = math.sin(math.pi * k / steps) * 0.6 + 0.4
        for target, rad in ((inner, radius - width * taper / 2), (outer, radius + width * taper / 2)):
            lx = rad * math.cos(angle)
            lz = rad * math.sin(angle) * squash
            x = center[0] + lx * cos_r - lz * sin_r
            z = center[1] + lx * sin_r + lz * cos_r
            target.append(bm.verts.new((x, DECAL_PLANE_Y, z)))
    for k in range(steps):
        bm.faces.new((inner[k], inner[k + 1], outer[k + 1], outer[k]))


def line_strip(bm, start, end, start_width, end_width, steps=6):
    dx, dz = end[0] - start[0], end[1] - start[1]
    length = math.hypot(dx, dz)
    nx, nz = -dz / length, dx / length
    lower, upper = [], []
    for k in range(steps + 1):
        t = k / steps
        half = (start_width + (end_width - start_width) * t) / 2
        cx, cz = start[0] + dx * t, start[1] + dz * t
        lower.append(bm.verts.new((cx - nx * half, DECAL_PLANE_Y, cz - nz * half)))
        upper.append(bm.verts.new((cx + nx * half, DECAL_PLANE_Y, cz + nz * half)))
    for k in range(steps):
        bm.faces.new((lower[k], lower[k + 1], upper[k + 1], upper[k]))


def decal(name, build, material, parent, head_obj, offset):
    bm = bmesh.new()
    build(bm)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for face in bm.faces:
        if face.normal.y > 0:
            face.normal_flip()
    mesh = finish_mesh(bm, name, smooth=False)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    mesh.materials.append(material)
    wrap = obj.modifiers.new("shrinkwrap", "SHRINKWRAP")
    wrap.target = head_obj
    wrap.wrap_method = "PROJECT"
    wrap.use_project_y = True
    wrap.use_negative_direction = True
    wrap.use_positive_direction = True
    wrap.offset = offset
    apply_modifiers(obj)
    obj.data.shade_smooth()
    obj.data.transform(_translation(-Vector(parent["world_location"])))
    obj.parent = parent
    return obj


def mirrored(builder):
    def build(bm):
        for side in (-1, 1):
            builder(bm, side)

    return build


def eye_x(side):
    return side * EYE_CENTER.x


def build_body(rig, mats):
    hips, spine, head = rig["hips"], rig["spine"], rig["head"]
    mesh_object(
        "chibi_tunic",
        lathe_mesh(
            "chibi_tunic",
            [(0.0, 0.205), (0.17, 0.205), (0.176, 0.228), (0.16, 0.3), (0.138, 0.38), (0.126, 0.45), (0.1, 0.5), (0.0, 0.515)],
            Vector(),
            depth_scale=0.8,
        ),
        mats["outfit"],
        spine,
    )
    mesh_object("chibi_hem", torus_mesh("chibi_hem", Vector((0, 0, 0.212)), 0.172, 0.014, 0.8), mats["trim"], spine)
    mesh_object("chibi_belt", torus_mesh("chibi_belt", Vector((0, 0, 0.3)), 0.158, 0.019, 0.8), mats["leather"], spine)
    mesh_object(
        "chibi_buckle",
        rounded_box_mesh("chibi_buckle", Vector((0, -0.139, 0.3)), Vector((0.05, 0.016, 0.042))),
        mats["metal"],
        spine,
    )
    mesh_object("chibi_collar", torus_mesh("chibi_collar", Vector((0, 0, 0.49)), 0.088, 0.032, 0.9), mats["trim"], spine)
    head_mesh = mesh_object("chibi_head_mesh", ellipsoid_mesh("chibi_head_mesh", HEAD_CENTER, HEAD_RADII, 40, 22), mats["skin"], head)
    for side in (-1, 1):
        ear_center = HEAD_CENTER + Vector((side * HEAD_RADII.x * 0.96, 0.02, -0.045))
        mesh_object(f"chibi_ear_{'l' if side > 0 else 'r'}", ellipsoid_mesh("ear", ear_center, Vector((0.03, 0.042, 0.05)), 14, 8), mats["skin"], head)
    for side, key in ((1, "l"), (-1, "r")):
        build_arm(rig[f"arm_{key}"], side, key, mats)
        build_leg(rig[f"leg_{key}"], side, key, mats)
    return head_mesh


def build_arm(pivot, side, key, mats):
    origin = Vector(pivot["world_location"])
    tilt = -side * 0.16
    sleeve = lathe_mesh(
        f"chibi_sleeve_{key}",
        [(0.0, 0.03), (0.05, 0.022), (0.062, -0.02), (0.054, -0.1), (0.05, -0.125), (0.0, -0.13)],
        origin,
        tilt_y=tilt,
    )
    mesh_object(f"chibi_sleeve_{key}", sleeve, mats["outfit"], pivot)
    cuff_center = origin + _rotation_y(tilt) @ Vector((0, 0, -0.118))
    cuff = torus_mesh(f"chibi_cuff_{key}", Vector(), 0.052, 0.013)
    cuff.transform(_rotation_matrix4(tilt))
    cuff.transform(_translation(cuff_center))
    mesh_object(f"chibi_cuff_{key}", cuff, mats["trim"], pivot)
    hand_center = origin + _rotation_y(tilt) @ Vector((0, 0, -0.165))
    mesh_object(f"chibi_hand_{key}", ellipsoid_mesh("hand", hand_center, Vector((0.047, 0.05, 0.052)), 16, 10), mats["skin"], pivot)


def _rotation_matrix4(angle):
    from mathutils import Matrix

    return Matrix.Rotation(angle, 4, "Y")


def build_leg(pivot, side, key, mats):
    origin = Vector(pivot["world_location"])
    pants = lathe_mesh(f"chibi_leg_{key}_mesh", [(0.0, 0.02), (0.06, 0.0), (0.056, -0.15), (0.0, -0.16)], origin)
    mesh_object(f"chibi_pants_{key}", pants, mats["pants"], pivot)
    boot_center = Vector((origin.x, -0.02, 0.058))
    mesh_object(f"chibi_boot_{key}", ellipsoid_mesh("boot", boot_center, Vector((0.068, 0.095, 0.064)), 18, 10), mats["boots"], pivot)
    mesh_object(f"chibi_boot_cuff_{key}", torus_mesh("cuff", Vector((origin.x, -0.005, 0.105)), 0.06, 0.017), mats["leather"], pivot)


def build_rig():
    root = bpy.data.objects.new("chibi_root", None)
    bpy.context.scene.collection.objects.link(root)
    root["world_location"] = [0.0, 0.0, 0.0]
    hips = new_empty("chibi_hips", root, HIP_PIVOT)
    spine = new_empty("chibi_spine", hips, HIP_PIVOT)
    head = new_empty("chibi_head", spine, NECK_PIVOT)
    rig = {"root": root, "hips": hips, "spine": spine, "head": head}
    for side, key in ((1, "l"), (-1, "r")):
        rig[f"arm_{key}"] = new_empty(f"chibi_arm_{key}", spine, Vector((side * SHOULDER_PIVOT.x, 0, SHOULDER_PIVOT.z)))
        rig[f"leg_{key}"] = new_empty(f"chibi_leg_{key}", hips, Vector((side * LEG_PIVOT.x, 0, LEG_PIVOT.z)))
    return rig


def eye_open(bm, side, rz=0.058, lids=False):
    x, z = eye_x(side), EYE_CENTER.z
    start, end = (math.pi, 2 * math.pi) if lids else (0.0, 2 * math.pi)
    polar_patch(bm, (x, z), (0.046, rz), start, end)


def face_layers(style):
    eye_rz = {"bright": 0.058, "calm": 0.05, "cheerful": 0.0, "fierce": 0.05}[style]
    layers = []
    if style == "cheerful":
        layers.append(("eyes", "ink", 0.004, mirrored(lambda bm, s: arc_strip(bm, (eye_x(s), EYE_CENTER.z - 0.012), 0.036, 0.014, 0.25, math.pi - 0.25))))
        layers.append(("mouth", "mouth", 0.004, lambda bm: polar_patch(bm, (0.0, 0.616), (0.034, 0.03), math.pi, 2 * math.pi)))
        layers.append(("blush", "blush", 0.003, mirrored(lambda bm, s: polar_patch(bm, (s * 0.142, 0.655), (0.034, 0.017), 0, 2 * math.pi))))
        layers.append(("brows", "hair", 0.004, mirrored(lambda bm, s: arc_strip(bm, (eye_x(s), EYE_CENTER.z + 0.04), 0.04, 0.01, 0.6, math.pi - 0.6))))
        return layers
    lids = style == "calm"
    layers.append(("eye_base", "ink", 0.004, mirrored(lambda bm, s: eye_open(bm, s, eye_rz, lids))))
    layers.append(("iris", "iris", 0.007, mirrored(lambda bm, s: _iris(bm, s, eye_rz, lids))))
    layers.append(("pupil", "ink", 0.01, mirrored(lambda bm, s: _pupil(bm, s, eye_rz, lids))))
    layers.append(("eye_light", "eye_light", 0.013, mirrored(lambda bm, s: _highlights(bm, s, eye_rz, lids))))
    if lids:
        layers.append(("lids", "ink", 0.014, mirrored(lambda bm, s: arc_strip(bm, (eye_x(s), EYE_CENTER.z + 0.004), 0.05, 0.012, math.pi + 0.15, 2 * math.pi - 0.15, squash=0.12))))
    layers.append(("lashes", "ink", 0.005, mirrored(lambda bm, s: _lash(bm, s, eye_rz, lids))))
    layers.append(("brows", "hair", 0.004, mirrored(lambda bm, s: _brow(bm, s, style))))
    layers.append(("mouth", "ink", 0.004, _mouth_builder(style)))
    if style == "bright":
        layers.append(("blush", "blush", 0.003, mirrored(lambda bm, s: polar_patch(bm, (s * 0.142, 0.655), (0.032, 0.016), 0, 2 * math.pi))))
    return layers


def _iris(bm, side, rz, lids):
    x, z = eye_x(side), EYE_CENTER.z - 0.006
    start, end = (math.pi, 2 * math.pi) if lids else (0.0, 2 * math.pi)
    polar_patch(bm, (x, z if not lids else EYE_CENTER.z), (0.036, rz * 0.8), start, end)


def _pupil(bm, side, rz, lids):
    x = eye_x(side)
    if lids:
        polar_patch(bm, (x, EYE_CENTER.z), (0.017, rz * 0.45), math.pi, 2 * math.pi)
        return
    polar_patch(bm, (x, EYE_CENTER.z - 0.01), (0.018, rz * 0.42), 0, 2 * math.pi)


def _highlights(bm, side, rz, lids):
    x = eye_x(side)
    if lids:
        polar_patch(bm, (x - 0.014, EYE_CENTER.z - 0.012), (0.008, 0.008), 0, 2 * math.pi, rings=2, steps=12)
        return
    polar_patch(bm, (x - 0.014, EYE_CENTER.z + rz * 0.35), (0.013, 0.015), 0, 2 * math.pi, rings=2, steps=12)
    polar_patch(bm, (x + 0.016, EYE_CENTER.z - rz * 0.45), (0.006, 0.006), 0, 2 * math.pi, rings=2, steps=10)


def _lash(bm, side, rz, lids):
    if lids:
        return
    x = eye_x(side)
    arc_strip(bm, (x, EYE_CENTER.z), 0.05, 0.012, 0.15, math.pi - 0.15, squash=rz / 0.05)
    tip_angle = 0.18 if side > 0 else math.pi - 0.18
    tip_x = x + 0.052 * math.cos(tip_angle)
    arc_strip(bm, (tip_x, EYE_CENTER.z + rz * 0.15), 0.012, 0.008, -0.5, 0.9, steps=6, rotation=0.0 if side > 0 else math.pi)


def _brow(bm, side, style):
    x = eye_x(side)
    if style == "fierce":
        line_strip(bm, (x - side * 0.04, EYE_CENTER.z + 0.05), (x + side * 0.045, EYE_CENTER.z + 0.082), 0.02, 0.009)
        return
    lift = 0.085 if style == "bright" else 0.075
    arc_strip(bm, (x, EYE_CENTER.z + lift - 0.03), 0.045, 0.011, 0.75, math.pi - 0.75, steps=10)


def _mouth_builder(style):
    if style == "calm":
        return lambda bm: arc_strip(bm, (0.0, 0.64), 0.04, 0.008, math.pi + 1.25, 2 * math.pi - 1.25, steps=8)
    if style == "fierce":
        return lambda bm: line_strip(bm, (-0.022, 0.628), (0.026, 0.636), 0.007, 0.009)
    return lambda bm: arc_strip(bm, (0.0, 0.638), 0.026, 0.008, math.pi + 0.45, 2 * math.pi - 0.45, steps=10)


def build_faces(head_pivot, head_mesh, mats):
    for style in FACE_STYLES:
        group = new_empty(f"face_{style}", head_pivot, NECK_PIVOT)
        for layer, mat_key, offset, build in face_layers(style):
            decal(f"face_{style}_{layer}", build, mats[mat_key], group, head_mesh, offset)


def hair_cap(scale=1.1, lift=0.02, back=0.025):
    return {"co": HEAD_CENTER + Vector((0, back, lift)), "size": tuple(HEAD_RADII * scale), "radius": 1.0}


def face_cutter(top=0.8, depth=0.3):
    return {
        "co": Vector((0, -depth, top - 0.2)),
        "size": (0.24, 0.22, 0.2),
        "radius": 1.0,
        "negative": True,
        "stiffness": 4.0,
    }


def bangs(count, spread, z, length, droop=0.0):
    tufts = []
    for i in range(count):
        t = (i / (count - 1)) * 2 - 1 if count > 1 else 0.0
        x = t * spread
        y = -math.sqrt(max(0.0, 1 - (x / (HEAD_RADII.x * 1.08)) ** 2)) * HEAD_RADII.y * 0.98
        tufts.append(
            {
                "co": Vector((x, y, z - abs(t) * droop)),
                "size": (0.058, 0.035, length),
                "radius": 1.0,
                "stiffness": 1.6,
                "tilt": t * 0.45 + 0.12,
                "pitch": -0.25,
            }
        )
    return tufts


def hair_elements(style):
    builders = {
        "short": lambda: [hair_cap(), face_cutter(), *bangs(5, 0.17, 0.82, 0.07, 0.03), *_spikes()],
        "long": lambda: [
            hair_cap(1.12),
            face_cutter(0.82),
            {"co": Vector((0, 0.11, 0.6)), "size": (0.25, 0.14, 0.24), "radius": 1.0},
            {"co": Vector((0.2, 0.0, 0.62)), "size": (0.07, 0.09, 0.2), "radius": 1.0},
            {"co": Vector((-0.2, 0.0, 0.62)), "size": (0.07, 0.09, 0.2), "radius": 1.0},
            *bangs(4, 0.15, 0.84, 0.07, 0.02),
        ],
        "braid": lambda: [hair_cap(1.09), face_cutter(), *bangs(3, 0.1, 0.84, 0.065, 0.02), *_braid()],
        "curly": lambda: [hair_cap(1.06), face_cutter(0.83), *_curls()],
        "hooded": lambda: [*bangs(3, 0.09, 0.82, 0.06)],
        "shaved": lambda: [],
    }
    return builders[style]()


def _spikes():
    return [
        {"co": HEAD_CENTER + Vector((0.03, -0.05, 0.235)), "size": (0.05, 0.06, 0.06), "radius": 1.0, "tilt": 0.5, "pitch": -0.4},
        {"co": HEAD_CENTER + Vector((-0.2, -0.06, 0.06)), "size": (0.05, 0.05, 0.08), "radius": 1.0, "tilt": -0.5},
        {"co": HEAD_CENTER + Vector((0.2, -0.06, 0.06)), "size": (0.05, 0.05, 0.08), "radius": 1.0, "tilt": 0.5},
        {"co": HEAD_CENTER + Vector((0.0, 0.2, -0.12)), "size": (0.12, 0.06, 0.06), "radius": 1.0},
    ]


def _braid():
    links = []
    for i in range(6):
        radius = 0.06 - i * 0.006
        links.append({"co": Vector((0, 0.27 + i * 0.012, 0.66 - i * 0.07)), "size": (radius, radius, radius * 1.15), "radius": 1.0})
    return links


def _curls():
    curls = []
    for ring_z, count, radius, scale in ((0.95, 6, 0.13, 0.075), (0.86, 10, 0.235, 0.075), (0.74, 9, 0.27, 0.07), (0.63, 7, 0.24, 0.065)):
        for i in range(count):
            angle = 2 * math.pi * i / count + ring_z
            x, y = math.sin(angle) * radius, math.cos(angle) * radius * 0.95
            if y < -0.12 and ring_z < 0.9:
                continue
            curls.append({"co": Vector((x, y, ring_z)), "size": (scale, scale, scale), "radius": 1.0, "stiffness": 2.0})
    return curls


def build_hairs(head_pivot, head_mesh, mats):
    for style in HAIR_STYLES:
        group = new_empty(f"hair_{style}", head_pivot, NECK_PIVOT)
        elements = hair_elements(style)
        if elements:
            obj = mesh_object(f"hair_{style}_mesh", metaball_mesh(f"hair{style}", elements), mats["hair"], group)
            decimate_to_budget(obj)
        if style == "hooded":
            build_hood(group, mats)
        if style == "shaved":
            build_buzz(group, mats)
        if style == "braid":
            tie = ellipsoid_mesh("tie", Vector((0, 0.335, 0.27 + 0.33)), Vector((0.045, 0.04, 0.025)), 14, 8)
            mesh_object("hair_braid_tie", tie, mats["trim"], group)


def build_hood(group, mats):
    elements = [
        {"co": HEAD_CENTER + Vector((0, 0.03, 0.02)), "size": tuple(HEAD_RADII * 1.2), "radius": 1.0},
        {"co": HEAD_CENTER + Vector((0, 0.24, 0.12)), "size": (0.06, 0.08, 0.06), "radius": 1.0},
        {"co": Vector((0, -0.29, 0.71)), "size": (0.2, 0.2, 0.17), "radius": 1.0, "negative": True, "stiffness": 4.0},
        {"co": Vector((0, 0.0, 0.5)), "size": (0.16, 0.14, 0.06), "radius": 1.0},
    ]
    obj = mesh_object("hair_hooded_hood", metaball_mesh("hood", elements), mats["outfit"], group)
    decimate_to_budget(obj)


def build_buzz(group, mats):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=40, v_segments=22, radius=1.0)
    radii = HEAD_RADII * 1.035
    doomed = []
    for vert in bm.verts:
        local = vert.co.copy()
        front_low = local.y < -0.55 and local.z < 0.35
        if local.z < -0.05 or front_low or (local.z < 0.15 and abs(local.x) > 0.8 and local.y < 0.2):
            doomed.append(vert)
        vert.co = Vector((local.x * radii.x, local.y * radii.y, local.z * radii.z)) + HEAD_CENTER
    bmesh.ops.delete(bm, geom=doomed, context="VERTS")
    obj = mesh_object("hair_shaved_mesh", finish_mesh(bm, "hair_shaved_mesh"), mats["hair"], group)
    shell = obj.modifiers.new("solidify", "SOLIDIFY")
    shell.thickness = 0.006
    apply_modifiers(obj)


def export_glb(path):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_extras=False,
        export_animations=False,
        export_cameras=False,
        export_lights=False,
    )


def build_kit():
    reset_scene()
    mats = build_materials()
    rig = build_rig()
    head_mesh = build_body(rig, mats)
    build_faces(rig["head"], head_mesh, mats)
    build_hairs(rig["head"], head_mesh, mats)
    return rig


def main():
    args = parse_args()
    build_kit()
    export_glb(args.out)


if __name__ == "__main__":
    main()
