"""Pinta a casca reduzida da árvore com a cor original do Tripo.

Importa o .glb original do Tripo (alto) e a casca reduzida (baixa), abre UV
na casca (Smart UV), assa a cor difusa do alto no baixo (Cycles, selecionado
para ativo), centra a base na origem e exporta .glb com Draco + WebP.

Uso (Blender 5.2+ ou bpy):
  blender -b -P env_tree_tripo_bake.py -- <tripo.glb> <casca.glb> <saida.glb> <textura>
Textura por perfil: ultra 1024, balanced 512, lite 256.
"""

import sys

import bpy
from mathutils import Vector

UV_ANGLE = 1.15
UV_MARGIN = 0.03
CAGE_SHARE = 0.06
RAY_SHARE = 0.2
MIN_MARGIN_PX = 8
ROUGHNESS = 0.9


def import_single(path):
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    meshes = [obj for obj in bpy.context.scene.objects if obj not in before and obj.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for obj in meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    merged = bpy.context.view_layer.objects.active
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for obj in [obj for obj in bpy.context.scene.objects if obj not in before and obj is not merged]:
        bpy.data.objects.remove(obj, do_unlink=True)
    return merged


def unwrap(low):
    bpy.ops.object.select_all(action='DESELECT')
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    bpy.ops.object.shade_smooth()
    while low.data.uv_layers:
        low.data.uv_layers.remove(low.data.uv_layers[0])
    low.data.uv_layers.new(name='UV')
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=UV_ANGLE, island_margin=UV_MARGIN)
    bpy.ops.object.mode_set(mode='OBJECT')


def baked_material(low, size):
    image = bpy.data.images.new('arvore_cor', size, size)
    material = bpy.data.materials.new('arvore_pintada')
    material.use_nodes = True
    nodes = material.node_tree
    shader = nodes.nodes['Principled BSDF']
    texture = nodes.nodes.new('ShaderNodeTexImage')
    texture.image = image
    nodes.nodes.active = texture
    shader.inputs['Roughness'].default_value = ROUGHNESS
    nodes.links.new(texture.outputs['Color'], shader.inputs['Base Color'])
    low.data.materials.clear()
    low.data.materials.append(material)
    return image


def bake(high, low, size):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 1
    reach = max(high.dimensions)
    bake_settings = scene.render.bake
    bake_settings.use_selected_to_active = True
    bake_settings.cage_extrusion = reach * CAGE_SHARE
    bake_settings.max_ray_distance = reach * RAY_SHARE
    bake_settings.margin = max(MIN_MARGIN_PX, size // 24)
    bake_settings.margin_type = 'EXTEND'
    bpy.ops.object.select_all(action='DESELECT')
    high.select_set(True)
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'})


def center_base(low):
    coords = [vertex.co for vertex in low.data.vertices]
    low_x, high_x = min(c.x for c in coords), max(c.x for c in coords)
    low_y, high_y = min(c.y for c in coords), max(c.y for c in coords)
    offset = Vector(((low_x + high_x) / 2, (low_y + high_y) / 2, min(c.z for c in coords)))
    for vertex in low.data.vertices:
        vertex.co -= offset


def main(argv):
    source, shell_path, out_path, size = argv[0], argv[1], argv[2], int(argv[3])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    high = import_single(source)
    low = import_single(shell_path)
    unwrap(low)
    image = baked_material(low, size)
    bake(high, low, size)
    image.pack()
    bpy.data.objects.remove(high, do_unlink=True)
    center_base(low)
    bpy.ops.object.select_all(action='DESELECT')
    low.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        use_selection=True,
        export_format='GLB',
        export_draco_mesh_compression_enable=True,
        export_image_format='WEBP',
    )
    print('PRONTO', len(low.data.polygons), 'triângulos')


if __name__ == '__main__':
    main(sys.argv[sys.argv.index('--') + 1:])
