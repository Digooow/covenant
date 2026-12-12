"""Divide o herói pronto nas regiões do corpo do kit para os trajes do kit cobrirem o corpo.

Cada face do herói vai para a região (Body_head/torso/arms/legs/feet) do corpo do kit mais
próxima; o Estúdio esconde a região coberta pelo traje, como já faz com o corpo do kit.
A malha não é esculpida: só é separada em pedaços.

Uso:
  python character_hero_regions.py -- <heroi-rig.glb> <corpo-kit-descomprimido.glb> <saida.glb>

Depois: copie scripts/blender/hero-reorder-joints.mjs para um diretório com @gltf-transform
e draco3dgltf instalados e rode `node hero-reorder-joints.mjs <traje-do-kit.glb> <saida.glb> <final.glb>` para os ossos ficarem na ordem do kit, e
gltf-transform resize 1024 + webp + draco.
"""

import sys

import bpy
import bmesh
from mathutils.bvhtree import BVHTree

HERO, KIT, OUT = sys.argv[sys.argv.index('--') + 1 :][:3]
REGION_PREFIX = 'Body_'
FAR = 9.0


def import_glb(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [obj for obj in bpy.data.objects if obj not in before]


def kit_regions(objs):
    regions = {}
    for obj in objs:
        if obj.type != 'MESH' or not obj.name.startswith(REGION_PREFIX):
            continue
        slot = obj.name.split('.')[0][len(REGION_PREFIX) :]
        mesh = bmesh.new()
        mesh.from_mesh(obj.data)
        mesh.transform(obj.matrix_world)
        regions[slot] = BVHTree.FromBMesh(mesh)
    return regions


def nearest_region(regions, point):
    return min(regions, key=lambda slot: regions[slot].find_nearest(point)[3] or FAR)


def split_by_region(mesh_obj, armature, regions):
    world = mesh_obj.matrix_world
    owner = [nearest_region(regions, world @ poly.center) for poly in mesh_obj.data.polygons]
    for slot in regions:
        part = mesh_obj.copy()
        part.data = mesh_obj.data.copy()
        bpy.context.scene.collection.objects.link(part)
        mesh = bmesh.new()
        mesh.from_mesh(part.data)
        mesh.faces.ensure_lookup_table()
        drop = [face for face in mesh.faces if owner[face.index] != slot]
        bmesh.ops.delete(mesh, geom=drop, context='FACES')
        mesh.to_mesh(part.data)
        mesh.free()
        part.name = f'{REGION_PREFIX}{slot}'
        part.data.name = part.name
        part.parent = armature
        print(part.name, len(part.data.polygons))
    bpy.data.objects.remove(mesh_obj, do_unlink=True)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    kit = import_glb(KIT)
    regions = kit_regions(kit)
    for obj in kit:
        bpy.data.objects.remove(obj, do_unlink=True)
    bpy.ops.outliner.orphans_purge(do_recursive=True)
    hero = import_glb(HERO)
    mesh_obj = next(obj for obj in hero if obj.type == 'MESH')
    armature = next(obj for obj in hero if obj.type == 'ARMATURE')
    split_by_region(mesh_obj, armature, regions)
    bpy.ops.export_scene.gltf(
        filepath=OUT,
        export_format='GLB',
        export_animations=False,
        export_skins=True,
        export_yup=True,
    )


main()
