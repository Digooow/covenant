"""Copia os pesos do corpo do kit para o herói já encaixado no esqueleto do kit.

Os pesos por calor deixavam o ombro do herói achatado nas animações; o corpo do kit
tem pesos feitos à mão para essas mesmas animações. Solda só vértices coincidentes
(costuras de UV, para não abrir frestas), copia por interpolação da face mais próxima,
suaviza, limita a 4 ossos e normaliza. A forma da malha não muda.

Uso: python character_hero_weights.py -- <heroi-rig.glb> <corpo-kit-descomprimido.glb> <saida.glb>
"""

import sys

import bpy

RIG, KIT, OUT = sys.argv[sys.argv.index('--') + 1 :][:3]
WELD_DISTANCE = 1e-5
MAX_INFLUENCES = 4


def import_glb(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [obj.name for obj in bpy.data.objects if obj not in before]


def joined_kit_body(names):
    parts = [bpy.data.objects[n] for n in names if n.startswith('Body_')]
    bpy.ops.object.select_all(action='DESELECT')
    for part in parts:
        part.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    return bpy.context.view_layer.objects.active


def weld(mesh_obj):
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=WELD_DISTANCE)
    bpy.ops.object.mode_set(mode='OBJECT')


def transfer_weights(mesh_obj, source):
    mesh_obj.vertex_groups.clear()
    transfer = mesh_obj.modifiers.new('pesos_kit', 'DATA_TRANSFER')
    transfer.object = source
    transfer.use_vert_data = True
    transfer.data_types_verts = {'VGROUP_WEIGHTS'}
    transfer.vert_mapping = 'POLYINTERP_NEAREST'
    transfer.layers_vgroup_select_src = 'ALL'
    transfer.layers_vgroup_select_dst = 'NAME'
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.datalayout_transfer(modifier=transfer.name)
    bpy.ops.object.modifier_move_to_index(modifier=transfer.name, index=0)
    bpy.ops.object.modifier_apply(modifier=transfer.name)
    bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
    bpy.ops.object.vertex_group_smooth(group_select_mode='ALL', factor=0.5, repeat=2)
    bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=MAX_INFLUENCES)
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    bpy.ops.object.mode_set(mode='OBJECT')


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    kit_names = import_glb(KIT)
    source = joined_kit_body(kit_names)
    source_name = source.name
    hero_names = import_glb(RIG)
    for name in hero_names:
        obj = bpy.data.objects.get(name)
        if obj and obj.type == 'MESH' and name.startswith('Icosphere'):
            bpy.data.objects.remove(obj, do_unlink=True)
            continue
        if obj and obj.type == 'MESH':
            weld(obj)
            transfer_weights(obj, source)
    for name in [*kit_names, source_name]:
        obj = bpy.data.objects.get(name)
        if obj:
            bpy.data.objects.remove(obj, do_unlink=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT,
        export_format='GLB',
        export_animations=False,
        export_skins=True,
        export_yup=True,
    )


main()
