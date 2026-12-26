"""Fotos dos cartazes das plantas pequenas de longe (pedido do Rodrigo, 2026-12-25).

Roda dentro do Blender: para cada planta, carrega o OBJ do -ultra (ver plant-glb-to-obj.py),
põe a base no chão com a altura do catálogo e tira três fotos ortográficas (frente, lado e de
cima) só com a cor da textura, sem luz, com fundo transparente. O jogo acende o cartaz com a luz da cena.
Uso: blender -b --python build-plant-card-atlas.py -- <pasta-dos-obj> <saida> <arquivo:altura[:largura[:r,g,b]]>...
`largura` e `r,g,b` repetem o `slim` e o `tint` do catálogo (ex.: o trigo, 0.55 e 1,0.8,0.4).
Escreve <saida>/<arquivo>_<0|1|2>.png e <saida>/frames.json com a meia largura de cada foto.
"""

import json
import math
import sys

import bpy
import mathutils

TILE_PX = 120


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 64
    scene.cycles.use_denoising = False
    scene.view_settings.view_transform = 'Standard'
    scene.render.film_transparent = True
    scene.render.resolution_x = scene.render.resolution_y = TILE_PX
    world = bpy.data.worlds.new('sem-luz')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[1].default_value = 0
    scene.world = world
    return scene


def unlit_material(png, tint=(1.0, 1.0, 1.0)):
    material = bpy.data.materials.new('cor')
    material.use_nodes = True
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    nodes.remove(nodes['Principled BSDF'])
    texture = nodes.new('ShaderNodeTexImage')
    texture.image = bpy.data.images.load(png)
    emission = nodes.new('ShaderNodeEmission')
    tinted = nodes.new('ShaderNodeMixRGB')
    tinted.blend_type = 'MULTIPLY'
    tinted.inputs['Fac'].default_value = 1.0
    tinted.inputs['Color2'].default_value = (*tint, 1.0)
    links.new(texture.outputs['Color'], tinted.inputs['Color1'])
    links.new(tinted.outputs['Color'], emission.inputs['Color'])
    links.new(emission.outputs[0], nodes['Material Output'].inputs['Surface'])
    return material


def place_plant(obj_path, png, height, slim=1.0, tint=(1.0, 1.0, 1.0)):
    bpy.ops.wm.obj_import(filepath=obj_path)
    plant = bpy.context.selected_objects[0]
    plant.data.materials.clear()
    plant.data.materials.append(unlit_material(png, tint))
    bpy.context.view_layer.update()
    corners = [plant.matrix_world @ mathutils.Vector(c) for c in plant.bound_box]
    scale = height / (max(v.z for v in corners) - min(v.z for v in corners))
    plant.scale = (scale * slim, scale * slim, scale)
    bpy.context.view_layer.update()
    corners = [plant.matrix_world @ mathutils.Vector(c) for c in plant.bound_box]
    plant.location = (
        -(min(v.x for v in corners) + max(v.x for v in corners)) / 2,
        -(min(v.y for v in corners) + max(v.y for v in corners)) / 2,
        -min(v.z for v in corners),
    )
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    corners = [mathutils.Vector(c) for c in plant.bound_box]
    half_width = max(max(abs(v.x) for v in corners), max(abs(v.y) for v in corners))
    return max(half_width, height / 2) * 1.04


def shoot(scene, half, out_png, angle_deg):
    camera = bpy.data.cameras.new('foto')
    camera.type = 'ORTHO'
    camera.ortho_scale = 2 * half
    holder = bpy.data.objects.new('foto', camera)
    scene.collection.objects.link(holder)
    scene.camera = holder
    if angle_deg is None:
        # De cima: visto do alto, as duas fotos em pé ficam de lado e quase somem.
        holder.location = (0, 0, 20)
        holder.rotation_euler = (0, 0, 0)
    else:
        angle = math.radians(angle_deg)
        holder.location = (math.sin(angle) * 20, -math.cos(angle) * 20, half)
        holder.rotation_euler = (math.radians(90), 0, angle)
    scene.render.filepath = out_png
    bpy.ops.render.render(write_still=True)


def main(args):
    source_dir, out_dir, *specs = args
    frames = {}
    for spec in specs:
        name, height, *extra = spec.split(':')
        slim = float(extra[0]) if extra else 1.0
        tint = tuple(float(v) for v in extra[1].split(',')) if len(extra) > 1 else (1.0, 1.0, 1.0)
        scene = reset_scene()
        half = place_plant(f'{source_dir}/{name}.obj', f'{source_dir}/{name}.png', float(height), slim, tint)
        for view, angle in enumerate((0, 90, None)):
            shoot(scene, half, f'{out_dir}/{name}_{view}.png', angle)
        frames[name] = {'halfM': round(half, 4), 'heightM': float(height)}
    json.dump(frames, open(f'{out_dir}/frames.json', 'w'), indent=2)


main(sys.argv[sys.argv.index('--') + 1:])
