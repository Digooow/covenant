"""Gera a cabeça modular do kit humano: cabeça com encaixes + peças trocáveis.

Uso (Blender 5.2+):
  blender -b -P scripts/blender/character_head_kit.py -- \
    --src art-source/ubc-mirror --out apps/web/public/assets/game/models/kit/studio \
    --neck-from apps/web/public/assets/game/models/kit/studio

Sai um `chr_kit_cabeca_<corpo>.glb` por corpo-base, no mesmo esqueleto do kit,
com a cabeça vazia, os remendos lisos de cada encaixe, todas as variações de
nariz, boca, olhos, orelhas e sobrancelhas, os globos oculares e os formatos de
rosto como shape keys. As cores vêm do atlas de paleta (um material só).
"""

import argparse
import os
import sys

import bpy  # noqa: I001 (o bpy precisa vir antes do bmesh fora do Blender)
import bmesh
import numpy
from mathutils import Vector
from mathutils.kdtree import KDTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import character_head_paint as paint
import character_head_shapes as shapes
import character_head_sockets as sockets
import character_head_variants as variants
import character_kit_build as kit

BODIES = {'male': 'characters/Superhero_Male.glb', 'female': 'characters/Superhero_Female.glb'}
FILE_NAME = 'chr_kit_rosto_{group}-{body}.glb'
HEAD_BONE = 'Head'
SIDE_OF = {'esq': 1, 'dir': -1}
NECK_SNAP_M = 0.012


def new_object(name, mesh, armature):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = armature
    obj.modifiers.new('Armature', 'ARMATURE').object = armature
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    return obj


def object_from_bmesh(name, part, armature, group_names):
    mesh = bpy.data.meshes.new(name)
    part.to_mesh(mesh)
    obj = new_object(name, mesh, armature)
    for group in group_names:
        obj.vertex_groups.new(name=group)
    return obj


def object_from_arrays(name, positions, faces, armature):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(point) for point in positions], [], faces)
    mesh.update()
    obj = new_object(name, mesh, armature)
    obj.vertex_groups.new(name=HEAD_BONE).add(list(range(len(mesh.vertices))), 1.0, 'REPLACE')
    return obj


def bind_to_head(obj):
    group = obj.vertex_groups.get(HEAD_BONE) or obj.vertex_groups.new(name=HEAD_BONE)
    group.add(list(range(len(obj.data.vertices))), 1.0, 'REPLACE')


def mesh_arrays(part):
    positions = numpy.array([tuple(vertex.co) for vertex in part.verts])
    faces = [[vertex.index for vertex in face.verts] for face in part.faces]
    return positions, faces


def build_socket(socket, regions, parts, armature):
    border = sockets.ordered_loop(sockets.faces_of(regions, socket))
    blank_positions, blank_faces = sockets.blank_patch(border)
    blank = object_from_arrays(f'vazio_{socket}', blank_positions, blank_faces, armature)
    paint.paint_skin(blank)
    built = [blank]
    part = parts[socket]
    part.verts.index_update()
    positions, faces = mesh_arrays(part)
    kind, _, side_label = socket.partition('_')
    frame = variants.PieceFrame(
        positions, blank_positions, blank_faces, [tuple(v.co) for v in border], SIDE_OF.get(side_label, 1)
    )
    for variant, deform in variants.VARIANTS[kind].items():
        suffix = f'_{side_label}' if side_label else ''
        piece = object_from_arrays(f'{kind}_{variant}{suffix}', deform(frame), faces, armature)
        paint.paint_piece(piece, kind, frame)
        built.append(piece)
    return built


def build_eyes(frame, armature):
    eyes = []
    for label, side in SIDE_OF.items():
        center = frame.eye_center.copy()
        center.x *= side
        eye = new_object(f'globo_ocular_{label}', paint.eyeball_mesh(center, frame.eye_radius, side), armature)
        bind_to_head(eye)
        eyes.append(eye)
    return eyes


def build_brows(source, armature):
    if source is None:
        return []
    brows = []
    for variant, deform in paint.BROW_VARIANTS.items():
        mesh = source.data.copy()
        obj = new_object(f'sobrancelha_{variant}', mesh, armature)
        paint.deform_brows(obj, deform)
        paint.reduce_brows(obj)
        paint.paint_brows(obj)
        bind_to_head(obj)
        brows.append(obj)
    return brows


def neck_ring_points(studio_dir, body):
    path = os.path.join(studio_dir, f'chr_kit_body_{body}.glb')
    if not studio_dir or not os.path.exists(path):
        return []
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    imported = [obj for obj in bpy.data.objects if obj not in before]
    torso = next((obj for obj in imported if obj.name.startswith('Body_torso')), None)
    points = []
    if torso is not None:
        ring = bmesh.new()
        ring.from_mesh(torso.data)
        top = max(vertex.co.z for vertex in ring.verts)
        points = [torso.matrix_world @ e.verts[0].co for e in ring.edges if e.is_boundary and e.verts[0].co.z > top - 0.08]
        ring.free()
    for obj in imported:
        bpy.data.objects.remove(obj, do_unlink=True)
    return points


def snap_neck(head_obj, ring):
    if not ring:
        return
    tree = KDTree(len(ring))
    for index, point in enumerate(ring):
        tree.insert(point, index)
    tree.balance()
    mesh = bmesh.new()
    mesh.from_mesh(head_obj.data)
    for vertex in mesh.verts:
        if not vertex.is_boundary:
            continue
        point, _, distance = tree.find(head_obj.matrix_world @ vertex.co)
        if distance < NECK_SNAP_M:
            vertex.co = head_obj.matrix_world.inverted() @ point
    mesh.to_mesh(head_obj.data)
    mesh.free()


def build_body(src, out, body, studio_dir):
    kit.reset_scene()
    ring = neck_ring_points(studio_dir, body)
    objects = kit.import_glb(src)
    armature = kit.armature_of(objects)
    meshes = {obj.name.split('.')[0]: obj for obj in objects if obj.type == 'MESH'}
    eyes = meshes.pop('Eyes')
    brows = meshes.pop('Eyebrows', None)
    source = next(iter(meshes.values()))
    frame = sockets.frame_from_eyes(eyes)
    head = sockets.extract_head(source)
    regions = sockets.assign_regions(head, frame)
    sockets.smooth_socket_borders(head, regions)
    parts = sockets.split_head(head, regions)
    head_obj = object_from_bmesh('cabeca', parts['cabeca'], armature, [g.name for g in source.vertex_groups])
    paint.paint_skin(head_obj)
    snap_neck(head_obj, ring)
    built = [head_obj]
    for socket in sockets.SOCKETS:
        built += build_socket(socket, regions, parts, armature)
    built += build_eyes(frame, armature)
    built += build_brows(brows, armature)
    field = shapes.FaceField(frame.eye_center)
    for obj in built:
        shapes.write_face_shapes(obj, field)
    for obj in objects:
        if obj.type == 'MESH':
            bpy.data.objects.remove(obj, do_unlink=True)
    groups = piece_groups(built)
    for group, members in groups.items():
        export(members + [armature], os.path.join(out, FILE_NAME.format(group=group, body=body)))
    return sorted(groups)


def group_of(name):
    if name.startswith('globo_ocular'):
        return 'globos'
    for side in SIDE_OF:
        name = name.removesuffix(f'_{side}')
    return name.replace('_', '-')


def piece_groups(objects):
    groups = {}
    for obj in objects:
        obj.data.name = obj.name
        groups.setdefault(group_of(obj.name), []).append(obj)
    return groups


def export(objects, path):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format='GLB',
        use_selection=True,
        export_skins=True,
        export_morph=True,
        export_morph_normal=False,
        export_animations=False,
        export_image_format='AUTO',
        export_yup=True,
        export_draco_mesh_compression_enable=build_flags['draco'],
        export_draco_mesh_compression_level=6,
    )


build_flags = {'draco': True}


def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument('--src', required=True)
    parser.add_argument('--out', required=True)
    parser.add_argument('--neck-from', default=None)
    parser.add_argument('--no-draco', action='store_true')
    return parser.parse_args(argv)


def main():
    args = parse_args()
    build_flags['draco'] = not args.no_draco
    for body, rel in BODIES.items():
        names = build_body(os.path.join(args.src, rel), args.out, body, args.neck_from)
        print(f'{body}: {len(names)} arquivos: {" ".join(names)}')


if __name__ == '__main__':
    main()
