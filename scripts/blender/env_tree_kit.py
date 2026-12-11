"""Gera o kit de arvores do mundo (Covenant) a partir de pecas: tronco, galhos e copa.

Uso (Blender 5.x headless ou bpy do pip):
    python scripts/blender/env_tree_kit.py -- --out <pasta> [--species carvalho,bordo] [--lod ultra]

Cada especie sai em um .glb (Draco) com dois materiais: casca (textura de casca)
e folhas (cartoes de folhas pintadas com recorte alfa). As texturas sao pintadas
por codigo com Pillow; nada vem de IA nem de pacote de terceiros.
"""

import argparse
import math
import os
import random
import sys

import bpy
import bmesh
from mathutils import Vector
from PIL import Image, ImageDraw, ImageFilter

TEXTURE_SIZE = 512
BARK_SIZE = (128, 256)
LOD_CLUSTERS = {"ultra": 1.0, "balanced": 0.5, "lite": 0.22}
LOD_SIDES = {"ultra": 7, "balanced": 5, "lite": 4}

SPECIES = {
    "carvalho": {
        "height": 7.0, "trunk": 0.3, "crown": (3.4, 3.6), "crown_base": 0.36,
        "branches": 7, "clusters": 84, "card": 1.71, "kind": "broadleaf",
        "leaf": ((44, 92, 30), (86, 140, 46), (160, 196, 82)), "bark": ((74, 52, 36), (112, 82, 58)),
    },
    "bordo": {
        "height": 6.0, "trunk": 0.22, "crown": (2.8, 3.2), "crown_base": 0.34,
        "branches": 6, "clusters": 69, "card": 1.52, "kind": "broadleaf",
        "leaf": ((120, 26, 22), (186, 52, 34), (236, 120, 64)), "bark": ((68, 50, 42), (104, 80, 66)),
    },
    "betula": {
        "height": 8.5, "trunk": 0.17, "crown": (2.0, 4.6), "crown_base": 0.36,
        "branches": 8, "clusters": 62, "card": 1.35, "kind": "broadleaf",
        "leaf": ((108, 120, 30), (176, 172, 52), (236, 222, 110)), "bark": ((196, 190, 178), (232, 228, 218)),
    },
    "ipe": {
        "height": 5.0, "trunk": 0.2, "crown": (2.6, 2.4), "crown_base": 0.42,
        "branches": 6, "clusters": 52, "card": 1.44, "kind": "broadleaf",
        "leaf": ((150, 92, 24), (226, 156, 40), (250, 214, 96)), "bark": ((70, 56, 46), (108, 88, 72)),
    },
    "muda": {
        "height": 3.0, "trunk": 0.09, "crown": (1.2, 1.6), "crown_base": 0.4,
        "branches": 5, "clusters": 26, "card": 0.9, "kind": "broadleaf",
        "leaf": ((52, 104, 34), (100, 156, 52), (176, 210, 96)), "bark": ((82, 60, 42), (120, 92, 64)),
    },
    "pinheiro": {
        "height": 9.0, "trunk": 0.24, "crown": (2.3, 7.0), "crown_base": 0.18,
        "branches": 9, "clusters": 0, "card": 1.6, "kind": "conifer",
        "leaf": ((22, 62, 40), (40, 96, 58), (96, 150, 92)), "bark": ((70, 48, 34), (104, 72, 50)),
    },
}


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--species", default=",".join(SPECIES))
    parser.add_argument("--lod", default="ultra", choices=sorted(LOD_CLUSTERS))
    parser.add_argument("--seed", type=int, default=7)
    return parser.parse_args(argv)


def mix(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def paint_leaf_card(palette, path, conifer, rng):
    size = TEXTURE_SIZE
    image = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    dark, mid, light = palette
    centre = size / 2
    if conifer:
        for _ in range(420):
            angle = rng.uniform(0, math.tau)
            reach = rng.uniform(0.15, 0.48) * size
            x0 = centre + math.cos(angle) * reach * 0.15
            y0 = centre + math.sin(angle) * reach * 0.15
            x1 = centre + math.cos(angle) * reach
            y1 = centre + math.sin(angle) * reach * 0.8
            tone = mix(dark, light, rng.random() ** 1.4)
            draw.line((x0, y0, x1, y1), fill=tone + (255,), width=rng.randint(3, 6))
    else:
        for twig in range(5):
            angle = twig * 1.26 + rng.uniform(-0.3, 0.3)
            draw.line((centre, size * 0.95, centre + math.cos(angle) * size * 0.35,
                       centre - math.sin(abs(angle)) * size * 0.3), fill=(78, 58, 40, 255), width=5)
        for _ in range(260):
            radius = rng.uniform(0, 1) ** 0.6 * 0.44 * size
            angle = rng.uniform(0, math.tau)
            x = centre + math.cos(angle) * radius
            y = centre + math.sin(angle) * radius * 0.85
            height_share = 1 - y / size
            tone = mix(mix(dark, mid, min(1, height_share * 1.4)), light,
                       max(0, height_share - 0.45) * rng.uniform(0.6, 1.4))
            leaf = Image.new("RGBA", (64, 36), (0, 0, 0, 0))
            leaf_draw = ImageDraw.Draw(leaf)
            leaf_draw.ellipse((2, 4, 62, 32), fill=tone + (255,))
            leaf_draw.line((6, 18, 58, 18), fill=mix(tone, dark, 0.5) + (255,), width=2)
            leaf = leaf.rotate(rng.uniform(0, 360), expand=True, resample=Image.BICUBIC)
            scale = rng.uniform(0.6, 1.15)
            leaf = leaf.resize((int(leaf.width * scale), int(leaf.height * scale)))
            image.alpha_composite(leaf, (int(x - leaf.width / 2), int(y - leaf.height / 2)))
    alpha = image.getchannel("A").filter(ImageFilter.GaussianBlur(0.6))
    image.putalpha(alpha.point(lambda value: 255 if value > 110 else 0))
    image.save(path)


def paint_bark(palette, path, rng):
    width, height = BARK_SIZE
    image = Image.new("RGB", (width, height), palette[0])
    draw = ImageDraw.Draw(image)
    for _ in range(90):
        x = rng.uniform(0, width)
        top = rng.uniform(0, height)
        tone = mix(palette[0], palette[1], rng.random())
        draw.line((x, top, x + rng.uniform(-3, 3), top + rng.uniform(20, 90)),
                  fill=tone, width=rng.randint(2, 7))
    image.save(path)


def make_material(name, texture_path, leaves):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    nodes = material.node_tree.nodes
    bsdf = nodes.get("Principled BSDF")
    texture = nodes.new("ShaderNodeTexImage")
    texture.image = bpy.data.images.load(texture_path)
    links = material.node_tree.links
    links.new(texture.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.9
    if leaves:
        links.new(texture.outputs["Alpha"], bsdf.inputs["Alpha"])
        material.use_backface_culling = False
    return material


def bend_path(rng, start, direction, length, steps, wobble):
    points = [Vector(start)]
    heading = Vector(direction).normalized()
    for _ in range(steps):
        heading = (heading + Vector((rng.uniform(-wobble, wobble), rng.uniform(-wobble, wobble) * 0.3,
                                     rng.uniform(-wobble, wobble)))).normalized()
        points.append(points[-1] + heading * (length / steps))
    return points


def add_tube(bm, uv_layer, points, radii, sides):
    rings = []
    for index, point in enumerate(points):
        ahead = points[min(index + 1, len(points) - 1)] - points[max(index - 1, 0)]
        axis = ahead.normalized() if ahead.length > 0 else Vector((0, 0, 1))
        side = axis.orthogonal().normalized()
        other = axis.cross(side).normalized()
        ring = []
        for step in range(sides):
            angle = math.tau * step / sides
            offset = (side * math.cos(angle) + other * math.sin(angle)) * radii[index]
            ring.append(bm.verts.new(point + offset))
        rings.append(ring)
    for index in range(len(rings) - 1):
        for step in range(sides):
            nxt = (step + 1) % sides
            face = bm.faces.new((rings[index][step], rings[index][nxt],
                                 rings[index + 1][nxt], rings[index + 1][step]))
            face.material_index = 0
            for loop, (u, v) in zip(face.loops, ((step, index), (step + 1, index),
                                                 (step + 1, index + 1), (step, index + 1))):
                loop[uv_layer].uv = (u / sides, v * 0.35)


def add_card(bm, uv_layer, centre, size, yaw, pitch):
    half = size / 2
    corners = [Vector((-half, 0, -half)), Vector((half, 0, -half)), Vector((half, 0, half)), Vector((-half, 0, half))]
    rotated = []
    for corner in corners:
        x = corner.x * math.cos(yaw) - corner.y * math.sin(yaw)
        y = corner.x * math.sin(yaw) + corner.y * math.cos(yaw)
        z = corner.z
        y, z = y * math.cos(pitch) - z * math.sin(pitch), y * math.sin(pitch) + z * math.cos(pitch)
        rotated.append(bm.verts.new(centre + Vector((x, y, z))))
    face = bm.faces.new(rotated)
    face.material_index = 1
    for loop, uv in zip(face.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        loop[uv_layer].uv = uv


def crown_blobs(rng, spec, tips):
    radius, height = spec["crown"]
    centre = Vector((0, 0, spec["height"] - height * 0.5))
    blobs = [(centre, min(radius, height) * 0.62)]
    for tip in tips[::2]:
        offset = tip - centre
        offset.z *= 0.8
        blobs.append((centre + offset * 0.9, min(radius, height) * rng.uniform(0.38, 0.52)))
    top = Vector((rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), spec["height"] - height * 0.12))
    blobs.append((top, min(radius, height) * 0.4))
    return blobs


def sphere_directions(count, rng):
    golden = math.pi * (3 - math.sqrt(5))
    directions = []
    for index in range(count):
        z = 1 - 2 * (index + 0.5) / count
        ring = math.sqrt(max(0.0, 1 - z * z))
        angle = index * golden + rng.uniform(-0.2, 0.2)
        directions.append(Vector((math.cos(angle) * ring, math.sin(angle) * ring, z)))
    return directions


def add_surface_card(bm, uv_layer, centre, normal, size, roll):
    tangent = normal.orthogonal().normalized()
    bitangent = normal.cross(tangent).normalized()
    cos_roll, sin_roll = math.cos(roll), math.sin(roll)
    axis_u = tangent * cos_roll + bitangent * sin_roll
    axis_v = bitangent * cos_roll - tangent * sin_roll
    half = size / 2
    corners = [centre + (axis_u * su + axis_v * sv) * half for su, sv in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    face = bm.faces.new([bm.verts.new(corner) for corner in corners])
    face.material_index = 1
    for loop, uv in zip(face.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        loop[uv_layer].uv = uv


def leafy_crown(bm, uv_layer, rng, spec, tips, density):
    blobs = crown_blobs(rng, spec, tips)
    for centre, radius in blobs:
        count = max(6, int(spec["clusters"] * density * (radius / spec["crown"][0]) ** 1.2))
        for direction in sphere_directions(count, rng):
            tilt = Vector((rng.uniform(-0.35, 0.35), rng.uniform(-0.35, 0.35), rng.uniform(-0.2, 0.35)))
            normal = (direction + tilt).normalized()
            point = centre + direction * radius * rng.uniform(0.7, 0.95)
            add_surface_card(bm, uv_layer, point, normal, spec["card"] * rng.uniform(0.85, 1.2), rng.uniform(0, math.tau))
    return blobs


def grow_branches(bm, uv_layer, rng, spec, sides):
    tips = []
    count = spec["branches"]
    for index in range(count):
        share = spec["crown_base"] + (1 - spec["crown_base"]) * (index + rng.random()) / (count + 1)
        start = Vector((0, 0, spec["height"] * share * 0.92))
        yaw = index * 2.39996 + rng.uniform(-0.3, 0.3)
        rise = 0.35 if spec["kind"] == "conifer" else rng.uniform(0.7, 1.2)
        direction = Vector((math.cos(yaw), math.sin(yaw), rise))
        if spec["kind"] == "conifer":
            reach = (spec["crown"][0] * (1 - (share - spec["crown_base"]) / (1 - spec["crown_base"])) + 0.35) * 0.45
        else:
            reach = spec["crown"][0] * rng.uniform(0.6, 0.95)
        path = bend_path(rng, start, direction, reach, 4, 0.25)
        base_radius = spec["trunk"] * 0.45
        add_tube(bm, uv_layer, path, [base_radius * (1 - i / len(path)) + 0.01 for i in range(len(path))], sides)
        tips.extend([path[-1], path[len(path) // 2]])
    return tips


def conifer_tiers(bm, uv_layer, rng, spec):
    radius, crown = spec["crown"]
    tiers = 9
    for tier in range(tiers + 1):
        share = tier / tiers
        z = spec["height"] * spec["crown_base"] + crown * share
        width = radius * (1 - share) + 0.35
        for index in range(7):
            yaw = index * math.tau / 7 + tier * 0.45 + rng.uniform(-0.15, 0.15)
            centre = Vector((math.cos(yaw) * width * 0.5, math.sin(yaw) * width * 0.5, z))
            add_card(bm, uv_layer, centre, width * 1.15, yaw + math.pi / 2, -0.35)
        add_card(bm, uv_layer, Vector((0, 0, z + 0.2)), width * 0.9, rng.uniform(0, math.pi), -1.45)


def build_tree(name, spec, lod, rng, textures):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    sides = LOD_SIDES[lod]
    trunk = bend_path(rng, (0, 0, -0.2), (0, 0, 1), spec["height"] * 0.92, 7, 0.06)
    radii = [spec["trunk"] * (1.35 if i == 0 else 1 - 0.75 * i / len(trunk)) for i in range(len(trunk))]
    add_tube(bm, uv_layer, trunk, radii, sides)
    tips = grow_branches(bm, uv_layer, rng, spec, max(3, sides - 2))
    if spec["kind"] == "conifer":
        conifer_tiers(bm, uv_layer, rng, spec)
    blobs = []
    if spec["kind"] != "conifer":
        blobs = leafy_crown(bm, uv_layer, rng, spec, tips, LOD_CLUSTERS[lod])
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(make_material(f"{name}_casca", textures["bark"], False))
    obj.data.materials.append(make_material(f"{name}_folhas", textures["leaf"], True))
    shade_crown(obj, spec, blobs)
    return obj


def shade_crown(obj, spec, blobs):
    mesh = obj.data
    crown_centre = Vector((0, 0, spec["height"] - spec["crown"][1] * 0.5))
    normals = [mesh.vertices[loop.vertex_index].normal.copy() for loop in mesh.loops]
    for polygon in mesh.polygons:
        if polygon.material_index != 1:
            continue
        for loop_index in polygon.loop_indices:
            position = mesh.vertices[mesh.loops[loop_index].vertex_index].co
            nearest = min(blobs, key=lambda blob: (position - blob[0]).length)[0] if blobs else crown_centre
            local = (position - nearest).normalized()
            overall = (position - crown_centre).normalized()
            normals[loop_index] = (local * 0.45 + overall * 0.55 + Vector((0, 0, 0.25))).normalized()
    mesh.normals_split_custom_set(normals)


def export_tree(obj, path):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_normals=True,
        export_draco_mesh_compression_enable=True, export_image_format="WEBP", export_apply=True,
    )


def main():
    args = parse_args()
    os.makedirs(args.out, exist_ok=True)
    texture_dir = os.path.join(args.out, "texturas")
    os.makedirs(texture_dir, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for species in args.species.split(","):
        spec = SPECIES[species]
        rng = random.Random(f"{species}-{args.seed}")
        textures = {
            "leaf": os.path.join(texture_dir, f"{species}_folhas.png"),
            "bark": os.path.join(texture_dir, f"{species}_casca.png"),
        }
        paint_leaf_card(spec["leaf"], textures["leaf"], spec["kind"] == "conifer", rng)
        paint_bark(spec["bark"], textures["bark"], rng)
        obj = build_tree(f"env_arvore_{species}", spec, args.lod, rng, textures)
        suffix = "" if args.lod == "ultra" else f"-{args.lod}"
        export_tree(obj, os.path.join(args.out, f"env_arvore_{species}{suffix}.glb"))
        triangles = sum(len(polygon.vertices) - 2 for polygon in obj.data.polygons)
        print(f"{species} {args.lod}: {triangles} triangulos")


if __name__ == "__main__":
    main()
