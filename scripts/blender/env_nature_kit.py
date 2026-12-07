import argparse
import json
import math
import random
import sys
from pathlib import Path

import bpy
import bmesh
from mathutils import Vector, noise

PALETTE_PATH = Path(__file__).with_name('atlas-palette.json')
MATERIAL_NAME = 'M_env_nature'
COLOR_ATTRIBUTE = 'Col'
LEAF_RAMP = (('musgo', 0), ('folha', 1), ('folha', 1), ('folha', 2), ('folha', 2), ('folha', 3))
AUTUMN_RAMP = (('madeira', 1), ('latao', 0), ('latao', 1), ('rubi', 2), ('latao', 2), ('latao', 2), ('latao', 3))
PINE_RAMP = (('musgo', 0), ('folha', 0), ('musgo', 1), ('folha', 1), ('musgo', 2))
BARK_RAMP = (('madeira', 0), ('madeira', 1), ('madeira', 2), ('terra', 2))
STONE_RAMP = (('pedra', 0), ('pedra', 1), ('pedra', 2), ('pedra', 3))
MOSS_RAMP = (('musgo', 0), ('musgo', 1), ('musgo', 2))
GRASS_RAMP = (('musgo', 1), ('folha', 1), ('musgo', 2), ('folha', 2), ('musgo', 3))
FLOWER_COLORS = (('latao', 2), ('linho', 3), ('safira', 2), ('rubi', 2))
FLOWER_HEART = ('latao', 1)
SCALLOPS_PER_CLUMP = 7
LEAF_FLAP_RINGS = ((-0.15, 11, 0.4), (0.35, 9, 0.32), (0.75, 5, 0.26))


def load_palette():
    raw = json.loads(PALETTE_PATH.read_text(encoding='utf-8'))
    families = {}
    for name, family in raw['familias'].items():
        families[name] = [hex_to_linear(value) for value in family['passos']]
    return families


def hex_to_linear(value):
    channels = [int(value[index:index + 2], 16) / 255 for index in (1, 3, 5)]
    return tuple(
        channel / 12.92 if channel <= 0.04045 else ((channel + 0.055) / 1.055) ** 2.4
        for channel in channels
    )


PALETTE = load_palette()


def swatch(entry):
    family, step = entry
    return PALETTE[family][step]


def ramp_pick(ramp, t):
    index = round(max(0.0, min(1.0, t)) * (len(ramp) - 1))
    return swatch(ramp[index])


class MeshBuilder:
    def __init__(self):
        self.bm = bmesh.new()
        self.colors = self.bm.loops.layers.color.new(COLOR_ATTRIBUTE)

    def paint_face(self, face, color_for_vertex):
        for loop in face.loops:
            loop[self.colors] = (*color_for_vertex(loop.vert, face), 1.0)

    def add_faces(self, verts, faces, color_for_vertex, smooth=True):
        created = []
        for indices in faces:
            face = self.bm.faces.new([verts[index] for index in indices])
            face.smooth = smooth
            self.paint_face(face, color_for_vertex)
            created.append(face)
        return created

    def to_object(self, name):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        mesh = bpy.data.meshes.new(name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        mesh.materials.append(nature_material())
        return obj


def nature_material():
    existing = bpy.data.materials.get(MATERIAL_NAME)
    if existing:
        return existing
    material = bpy.data.materials.new(MATERIAL_NAME)
    material.use_nodes = True
    nodes = material.node_tree.nodes
    principled = next(node for node in nodes if node.type == 'BSDF_PRINCIPLED')
    principled.inputs['Roughness'].default_value = 1.0
    attribute = nodes.new('ShaderNodeVertexColor')
    attribute.layer_name = COLOR_ATTRIBUTE
    material.node_tree.links.new(attribute.outputs['Color'], principled.inputs['Base Color'])
    return material


def ico_points(subdivisions):
    scratch = bmesh.new()
    bmesh.ops.create_icosphere(scratch, subdivisions=subdivisions, radius=1.0)
    points = [vert.co.copy() for vert in scratch.verts]
    faces = [[vert.index for vert in face.verts] for face in scratch.faces]
    scratch.free()
    return points, faces


def leaf_clump(builder, center, radius, ramp, seed, squash=0.78, subdivisions=2):
    points, faces = ico_points(subdivisions)
    shaped = []
    lightness = []
    for point in points:
        lobes = noise.noise(point * 2.2 + Vector((seed, seed * 0.37, 0.0)))
        azimuth = math.atan2(point.y, point.x) + seed
        below = max(0.0, -point.z)
        scallop = 0.5 + 0.5 * math.cos(SCALLOPS_PER_CLUMP * azimuth)
        bulge = 1.0 + 0.12 * lobes + 0.1 * scallop * (1.0 - abs(point.z))
        droop = below * (0.12 + 0.22 * scallop)
        local = Vector((point.x * bulge, point.y * bulge, point.z * squash - droop))
        shaped.append(center + local * radius)
        height = (point.z + 1.0) / 2.0
        lightness.append(height ** 0.8 + 0.08 * lobes - 0.12 * below * (1.0 - scallop))
    verts = [builder.bm.verts.new(co) for co in shaped]
    index_of = {vert: index for index, vert in enumerate(verts)}
    builder.add_faces(verts, faces, lambda vert, _face: ramp_pick(ramp, lightness[index_of[vert]]))
    for ring_index, (ring_z, count, reach) in enumerate(LEAF_FLAP_RINGS):
        for step in range(count):
            azimuth = math.tau * (step + 0.5 * ring_index) / count + seed
            leaf_flap(builder, center, radius * squash, radius, azimuth, ring_z, reach, math.pi / count, ramp)


def anchored(center, offset, height):
    point = center + offset
    point.z = height
    return point


def leaf_flap(builder, center, height, radius, azimuth, ring_z, reach, half_width, ramp):
    ring_radius = radius * math.sqrt(max(0.0, 1.0 - ring_z * ring_z)) * 0.92
    out = Vector((math.cos(azimuth), math.sin(azimuth), 0.0))
    base_z = center.z + ring_z * height
    left = Vector((math.cos(azimuth - half_width), math.sin(azimuth - half_width), 0.0))
    right = Vector((math.cos(azimuth + half_width), math.sin(azimuth + half_width), 0.0))
    root_left = center + left * ring_radius
    root_right = center + right * ring_radius
    root_left.z = base_z
    root_right.z = base_z
    side = Vector((-out.y, out.x, 0.0))
    shoulder_reach = ring_radius + radius * reach * 0.6
    shoulder_width = ring_radius * half_width * 1.25
    shoulder_z = base_z - radius * reach * 0.12
    tip_reach = ring_radius + radius * reach
    tip_z = base_z - radius * reach * 0.5
    tip_width = shoulder_width * 0.35
    outline = [
        root_left,
        anchored(center, out * shoulder_reach - side * shoulder_width, shoulder_z),
        anchored(center, out * tip_reach - side * tip_width, tip_z),
        anchored(center, out * tip_reach + side * tip_width, tip_z),
        anchored(center, out * shoulder_reach + side * shoulder_width, shoulder_z),
        root_right,
    ]
    verts = [builder.bm.verts.new(co) for co in outline]
    shade = 0.2 + 0.65 * (ring_z + 0.3)
    builder.add_faces(verts, ((0, 1, 4, 5), (1, 2, 3, 4)),
                      lambda vert, _f: ramp_pick(ramp, shade + 0.3 * (vert.co.z - tip_z) / max(base_z - tip_z, 0.01)))


def tube(builder, spine, radii, sides, ramp, flare_lobes=0):
    rings = []
    for ring_index, (point, radius) in enumerate(zip(spine, radii)):
        ahead = spine[min(ring_index + 1, len(spine) - 1)] - spine[max(ring_index - 1, 0)]
        axis = ahead.normalized()
        side = axis.orthogonal().normalized()
        other = axis.cross(side)
        ring = []
        for step in range(sides):
            angle = math.tau * step / sides
            flare = 1.0 + (0.55 * max(0.0, math.cos(flare_lobes * angle)) if ring_index == 0 else 0.0)
            offset = (side * math.cos(angle) + other * math.sin(angle)) * radius * flare
            ring.append(builder.bm.verts.new(point + offset))
        rings.append(ring)
    span = max(len(rings) - 1, 1)
    for ring_index in range(len(rings) - 1):
        for step in range(sides):
            quad = (
                rings[ring_index][step],
                rings[ring_index][(step + 1) % sides],
                rings[ring_index + 1][(step + 1) % sides],
                rings[ring_index + 1][step],
            )
            face = builder.bm.faces.new(quad)
            face.smooth = True
            height = ring_index / span
            builder.paint_face(
                face,
                lambda vert, _face, h=height: ramp_pick(ramp, 0.25 + 0.6 * h + 0.25 * noise.noise(vert.co * 4.0)),
            )


def bent_spine(base, top, bend, steps):
    return [base.lerp(top, step / steps) + bend * math.sin(math.pi * step / steps) for step in range(steps + 1)]


def broadleaf_tree(name, ramp, seed):
    rng = random.Random(seed)
    builder = MeshBuilder()
    trunk_top = Vector((0.12, -0.05, 2.0))
    tube(builder, bent_spine(Vector((0, 0, -0.08)), trunk_top, Vector((0.18, 0.06, 0)), 5),
         [0.34, 0.26, 0.21, 0.18, 0.16, 0.14], 8, BARK_RAMP, flare_lobes=5)
    clumps = [(Vector((0.1, 0.0, 3.25)), 1.25)]
    for index in range(4):
        angle = math.tau * index / 4 + rng.uniform(-0.35, 0.35)
        reach = rng.uniform(1.0, 1.3)
        clumps.append((Vector((math.cos(angle) * reach, math.sin(angle) * reach, rng.uniform(2.55, 2.95))),
                       rng.uniform(0.82, 0.98)))
    for center, radius in clumps[1:]:
        tube(builder, bent_spine(trunk_top, center * 0.85 + Vector((0, 0, -0.1)), Vector((0, 0, 0.12)), 2),
             [0.12, 0.09, 0.06], 5, BARK_RAMP)
    for clump_index, (center, radius) in enumerate(clumps):
        leaf_clump(builder, center, radius, ramp, seed * 7.0 + clump_index * 3.1)
    return builder.to_object(name)


def pine_tree(name, seed):
    rng = random.Random(seed)
    builder = MeshBuilder()
    tube(builder, bent_spine(Vector((0, 0, -0.08)), Vector((0, 0, 1.2)), Vector((0, 0, 0)), 2),
         [0.22, 0.17, 0.14], 7, BARK_RAMP, flare_lobes=4)
    tiers = ((0.75, 1.35, 1.25), (1.55, 1.05, 1.1), (2.3, 0.78, 1.0), (2.95, 0.5, 0.95))
    scallops = 12
    for tier_index, (base_z, radius, height) in enumerate(tiers):
        apex = builder.bm.verts.new((0, 0, base_z + height))
        rim = []
        inner = []
        for step in range(scallops * 2):
            angle = math.tau * step / (scallops * 2) + tier_index * 0.4
            tip = step % 2 == 0
            reach = radius * (1.0 if tip else 0.78) * rng.uniform(0.94, 1.06)
            drop = -0.12 if tip else 0.05
            rim.append(builder.bm.verts.new((math.cos(angle) * reach, math.sin(angle) * reach, base_z + drop)))
            inner.append(builder.bm.verts.new((math.cos(angle) * radius * 0.35, math.sin(angle) * radius * 0.35, base_z + 0.18)))
        count = len(rim)
        top = lambda vert, _f, b=base_z, h=height: ramp_pick(PINE_RAMP, 0.35 + 0.65 * (vert.co.z - b) / h + 0.15 * noise.noise(vert.co * 3.0))
        under = lambda _v, _f: ramp_pick(PINE_RAMP, 0.0)
        for step in range(count):
            following = (step + 1) % count
            side = builder.bm.faces.new((rim[step], rim[following], apex))
            side.smooth = True
            builder.paint_face(side, top)
            belly = builder.bm.faces.new((rim[following], rim[step], inner[step], inner[following]))
            belly.smooth = True
            builder.paint_face(belly, under)
    return builder.to_object(name)


def chamfered_block(builder, center, size, yaw, seed):
    scratch = bmesh.new()
    bmesh.ops.create_cube(scratch, size=1.0)
    bmesh.ops.bevel(scratch, geom=list(scratch.edges), offset=0.14, segments=1, affect='EDGES')
    bmesh.ops.subdivide_edges(scratch, edges=list(scratch.edges), cuts=1, use_grid_fill=True)
    for vert in scratch.verts:
        jitter = noise.noise(vert.co * 2.2 + Vector((seed, 0, seed))) * 0.09
        vert.co = vert.co * (1.0 + jitter)
    coords = []
    for vert in scratch.verts:
        scaled = Vector((vert.co.x * size.x, vert.co.y * size.y, vert.co.z * size.z))
        rotated = Vector((scaled.x * math.cos(yaw) - scaled.y * math.sin(yaw),
                          scaled.x * math.sin(yaw) + scaled.y * math.cos(yaw), scaled.z))
        coords.append(center + rotated)
    faces = [[vert.index for vert in face.verts] for face in scratch.faces]
    scratch.free()
    verts = [builder.bm.verts.new(co) for co in coords]
    top_z = center.z + size.z / 2

    def stone_color(vert, face):
        normal = face_normal(face)
        moss = normal.z + 0.45 * noise.noise(vert.co * 1.7 + Vector((seed, seed, 0)))
        if moss > 0.55:
            return ramp_pick(MOSS_RAMP, 0.35 + 0.65 * (moss - 0.55) / 0.6)
        light = 0.5 + 0.45 * max(normal.z, 0.0) + 0.25 * (vert.co.z / max(top_z, 0.01))
        return ramp_pick(STONE_RAMP, light - 0.25 * max(-normal.x, 0.0))

    builder.add_faces(verts, faces, stone_color, smooth=False)


def face_normal(face):
    points = [loop.vert.co for loop in face.loops]
    normal = (points[1] - points[0]).cross(points[2] - points[0])
    return normal.normalized() if normal.length > 0 else Vector((0, 0, 1))


def mossy_rock(name, blocks, seed):
    builder = MeshBuilder()
    for index, (center, size, yaw) in enumerate(blocks):
        chamfered_block(builder, Vector(center), Vector(size), yaw, seed + index * 1.9)
    return builder.to_object(name)


def grass_tuft(name, seed, flowers):
    rng = random.Random(seed)
    builder = MeshBuilder()
    blade_color = lambda vert, _f: ramp_pick(GRASS_RAMP, vert.co.z / 0.6 + 0.1 * rng.random())
    for _ in range(40):
        angle = rng.uniform(0, math.tau)
        base_reach = rng.uniform(0.0, 0.34)
        height = rng.uniform(0.4, 0.72)
        lean = rng.uniform(0.1, 0.26)
        width = rng.uniform(0.05, 0.075)
        out = Vector((math.cos(angle), math.sin(angle), 0))
        side = Vector((-out.y, out.x, 0)) * width
        root = out * base_reach
        mid = root + out * lean * 0.45 + Vector((0, 0, height * 0.55))
        tip = root + out * lean + Vector((0, 0, height))
        verts = [builder.bm.verts.new(co) for co in (root - side, root + side, mid + side * 0.6, mid - side * 0.6, tip)]
        builder.add_faces(verts, ((0, 1, 2, 3), (3, 2, 4)), blade_color)
    for index in range(flowers):
        angle = rng.uniform(0, math.tau)
        reach = rng.uniform(0.05, 0.25)
        center = Vector((math.cos(angle) * reach, math.sin(angle) * reach, rng.uniform(0.5, 0.68)))
        petal = swatch(FLOWER_COLORS[index % len(FLOWER_COLORS)])
        heart = builder.bm.verts.new(center + Vector((0, 0, 0.012)))
        ring = []
        for step in range(10):
            spoke = math.tau * step / 10
            reach_petal = 0.1 if step % 2 == 0 else 0.04
            ring.append(builder.bm.verts.new(center + Vector((math.cos(spoke) * reach_petal, math.sin(spoke) * reach_petal, 0))))
        for step in range(10):
            face = builder.bm.faces.new((heart, ring[step], ring[(step + 1) % 10]))
            builder.paint_face(face, lambda vert, _f, h=heart, p=petal: swatch(FLOWER_HEART) if vert == h else p)
    return builder.to_object(name)


def leafy_bush(name, seed):
    rng = random.Random(seed)
    builder = MeshBuilder()
    leaf_clump(builder, Vector((0, 0, 0.42)), 0.5, LEAF_RAMP, seed, squash=0.85, subdivisions=3)
    for index in range(3):
        angle = math.tau * index / 3 + rng.uniform(-0.3, 0.3)
        leaf_clump(builder, Vector((math.cos(angle) * 0.38, math.sin(angle) * 0.38, 0.28)),
                   rng.uniform(0.3, 0.36), LEAF_RAMP, seed + index * 2.3, squash=0.85, subdivisions=2)
    return builder.to_object(name)


def build_kit():
    return [
        broadleaf_tree('tree_broadleaf', LEAF_RAMP, 3),
        broadleaf_tree('tree_autumn', AUTUMN_RAMP, 8),
        pine_tree('tree_pine', 5),
        mossy_rock('rock_mossy_large', (((0, 0, 0.45), (1.3, 1.0, 1.0), 0.2),
                                        ((0.75, 0.35, 0.28), (0.8, 0.8, 0.6), 0.7),
                                        ((-0.55, 0.5, 0.18), (0.45, 0.4, 0.38), 1.1)), 2.0),
        mossy_rock('rock_mossy_small', (((0, 0, 0.25), (0.7, 0.55, 0.52), 0.4),
                                        ((0.42, -0.2, 0.12), (0.32, 0.3, 0.26), 1.3)), 6.0),
        grass_tuft('grass_flowers', 11, 6),
        grass_tuft('grass_plain', 17, 0),
        leafy_bush('bush_leafy', 13),
    ]


def triangle_count(obj):
    return sum(len(polygon.vertices) - 2 for polygon in obj.data.polygons)


def export_kit(objects, out_path):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format='GLB',
        use_selection=True,
        export_yup=True,
        export_vertex_color='ACTIVE',
        export_all_vertex_colors=False,
        export_normals=True,
        export_texcoords=False,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )


def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    parser = argparse.ArgumentParser(description='Gera o kit de natureza estilizada (árvores, pedras, grama).')
    parser.add_argument('--out', required=True, help='Caminho do GLB de saída.')
    return parser.parse_args(argv)


def main():
    args = parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    objects = build_kit()
    for obj in objects:
        print(f'{obj.name}: {triangle_count(obj)} triângulos')
    export_kit(objects, Path(args.out))


if __name__ == '__main__':
    main()
