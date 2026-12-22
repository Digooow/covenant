"""Renderiza um atlas RGBA 4x4 (1024x1024) com as silhuetas pintadas das espécies
de árvores ativas em world-nature-kit.data.json (as do sorteio da floresta mais o
pinheiro e o retorcido das árvores mortas), com o mesmo ganho de brilho das árvores 3D. Atualiza no JSON do horizonte
só grid, atlas, species, treeWeights, pineCell e speciesFallback; o resto (regras, shaders) fica.

Uso (Blender 5.3 headless):
  blender --background --factory-startup --python-exit-code 1 \
    --python scripts/blender/build-tree-impostor-atlas.py -- <out_webp> <out_json>
"""
import json
import math
import os
import sys

import bpy
from mathutils import Vector

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
# COVENANT_TREES_DIR aponta para cópias sem Draco quando o Blender não tem o decodificador.
TREES_DIR = os.environ.get('COVENANT_TREES_DIR') or os.path.join(
    REPO_ROOT, 'apps', 'web', 'public', 'assets', 'game', 'models', 'env', 'arvores',
)
KIT_DATA = os.path.join(
    REPO_ROOT, 'apps', 'web', 'src', 'app', 'features', 'world-sandbox', 'services',
    'world-nature-kit.data.json',
)

GRID = 4
CELL_PX = 256
ATLAS_PX = GRID * CELL_PX


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_unlit(obj, gain=1.0):
    for slot in obj.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes:
            continue
        tree = mat.node_tree
        tex_node = next((n for n in tree.nodes if n.type == 'TEX_IMAGE' and n.image), None)
        out_node = next((n for n in tree.nodes if n.type == 'OUTPUT_MATERIAL'), None)
        if not tex_node or not out_node:
            continue
        emit = tree.nodes.new('ShaderNodeEmission')
        emit.inputs['Strength'].default_value = gain
        tree.links.new(tex_node.outputs['Color'], emit.inputs['Color'])
        alpha_in = tex_node.outputs.get('Alpha')
        if alpha_in:
            transp = tree.nodes.new('ShaderNodeBsdfTransparent')
            mix = tree.nodes.new('ShaderNodeMixShader')
            thresh = tree.nodes.new('ShaderNodeMath')
            thresh.operation = 'GREATER_THAN'
            thresh.inputs[1].default_value = 0.45
            tree.links.new(alpha_in, thresh.inputs[0])
            tree.links.new(thresh.outputs['Value'], mix.inputs['Fac'])
            tree.links.new(transp.outputs['BSDF'], mix.inputs[1])
            tree.links.new(emit.outputs['Emission'], mix.inputs[2])
            tree.links.new(mix.outputs['Shader'], out_node.inputs['Surface'])
        else:
            tree.links.new(emit.outputs['Emission'], out_node.inputs['Surface'])


def world_bounds(meshes):
    xs, ys, zs = [], [], []
    for obj in meshes:
        for corner in obj.bound_box:
            p = obj.matrix_world @ Vector(corner)
            xs.append(p.x)
            ys.append(p.y)
            zs.append(p.z)
    return (
        Vector((min(xs), min(ys), min(zs))),
        Vector((max(xs), max(ys), max(zs))),
    )


def render_species(glb_path, out_png, gain=1.0):
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=glb_path)
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    if not meshes:
        raise RuntimeError(f'Sem malhas em {glb_path}')
    for obj in meshes:
        make_unlit(obj, gain)
    lo, hi = world_bounds(meshes)
    height = max(hi.z - lo.z, 0.001)
    width = max(hi.x - lo.x, hi.y - lo.y, 0.001)
    center = (lo + hi) * 0.5
    pad = 1.06
    ortho = max(height, width) * pad

    cam_data = bpy.data.cameras.new('ImpostorCam')
    cam_data.type = 'ORTHO'
    cam_data.ortho_scale = ortho
    cam_data.clip_start = 0.01
    cam_data.clip_end = ortho * 10.0
    cam_obj = bpy.data.objects.new('ImpostorCam', cam_data)
    bpy.context.scene.collection.objects.link(cam_obj)
    cam_z = lo.z + ortho * 0.5 - height * 0.015
    cam_obj.location = (center.x, center.y - ortho * 2.5, cam_z)
    cam_obj.rotation_euler = (math.pi * 0.5, 0.0, 0.0)
    bpy.context.scene.camera = cam_obj

    scene = bpy.context.scene
    # Sem GPU (nuvem): COVENANT_IMPOSTOR_ENGINE=CYCLES; a cor é só emissão, então o resultado é igual.
    scene.render.engine = os.environ.get('COVENANT_IMPOSTOR_ENGINE', 'BLENDER_EEVEE')
    if scene.render.engine == 'CYCLES':
        scene.cycles.device = 'CPU'
        scene.cycles.samples = 16
        scene.cycles.use_denoising = False
    scene.render.resolution_x = CELL_PX
    scene.render.resolution_y = CELL_PX
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.filepath = out_png
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    bpy.ops.render.render(write_still=True)

    return round(ortho / height, 4), round(width / height, 4)


def bleed_pixel(prev, pixels, x, y):
    idx = (y * ATLAS_PX + x) * 4
    if prev[idx + 3] > 0.05:
        return
    r = g = b = cnt = 0.0
    for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
        nb = ((y + dy) * ATLAS_PX + (x + dx)) * 4
        if prev[nb + 3] > 0.05:
            r += prev[nb]
            g += prev[nb + 1]
            b += prev[nb + 2]
            cnt += 1.0
    if cnt > 0.0:
        pixels[idx] = r / cnt
        pixels[idx + 1] = g / cnt
        pixels[idx + 2] = b / cnt


def dilate_alpha_edges(pixels, passes=4):
    for _ in range(passes):
        prev = pixels[:]
        for y in range(1, ATLAS_PX - 1):
            for x in range(1, ATLAS_PX - 1):
                bleed_pixel(prev, pixels, x, y)


def pack_atlas(cell_pngs, out_webp):
    clear_scene()
    atlas = bpy.data.images.new('Atlas', width=ATLAS_PX, height=ATLAS_PX, alpha=True)
    pixels = [0.0] * (ATLAS_PX * ATLAS_PX * 4)
    for idx, png_path in enumerate(cell_pngs):
        img = bpy.data.images.load(png_path)
        src = list(img.pixels[:])
        col = idx % GRID
        row = GRID - 1 - (idx // GRID)
        for y in range(CELL_PX):
            dst_base = ((row * CELL_PX + y) * ATLAS_PX + col * CELL_PX) * 4
            src_base = y * CELL_PX * 4
            pixels[dst_base:dst_base + CELL_PX * 4] = src[src_base:src_base + CELL_PX * 4]
        bpy.data.images.remove(img)
    dilate_alpha_edges(pixels)
    atlas.pixels.foreach_set(pixels)
    atlas.filepath_raw = out_webp
    atlas.file_format = 'WEBP'
    bpy.context.scene.render.image_settings.quality = 86
    atlas.save()
    bpy.data.images.remove(atlas)


def main():
    argv = sys.argv[sys.argv.index('--') + 1:]
    out_webp = os.path.abspath(argv[0])
    out_json = os.path.abspath(argv[1])
    with open(KIT_DATA, 'r', encoding='utf-8') as f:
        kit = json.load(f)
    active = [key for key, _ in kit['treeWeights']]
    # Pinheiro para as coníferas e retorcido para os cartazes das árvores mortas.
    for extra in ('pinheiro', 'retorcido'):
        if extra not in active:
            active.append(extra)
    if len(active) > GRID * GRID:
        raise RuntimeError(f'{len(active)} espécies não cabem no atlas {GRID}x{GRID}')
    trees = [(key, kit['trees'][key]) for key in active]
    os.makedirs(os.path.dirname(out_webp), exist_ok=True)
    tmp_dir = os.path.join(os.path.dirname(out_webp), '.tmp-impostors')
    os.makedirs(tmp_dir, exist_ok=True)
    cell_pngs = []
    meta = []
    try:
        for idx, (key, entry) in enumerate(trees):
            slug, height_m = entry[0], entry[1]
            gain = float(entry[2]) if len(entry) > 2 else 1.0
            glb = os.path.join(TREES_DIR, f'env_arvore_{slug}-balanced.glb')
            png = os.path.join(tmp_dir, f'{idx:02d}-{slug}.png')
            cell_scale, aspect = render_species(glb, png, gain)
            cell_pngs.append(png)
            meta.append({
                'key': key,
                'slug': slug,
                'heightM': height_m,
                'cell': idx,
                'cellScale': cell_scale,
                'aspect': aspect,
            })
            print(f'[impostor {idx:02d}] {slug}: cellScale={cell_scale} aspect={aspect}')
        pack_atlas(cell_pngs, out_webp)
        horizon = {}
        if os.path.exists(out_json):
            with open(out_json, 'r', encoding='utf-8') as f:
                horizon = json.load(f)
        cell_of = {key: idx for idx, (key, _) in enumerate(trees)}
        horizon.update({
            'grid': GRID,
            'atlas': '/assets/game/textures/env/tex_env_arvores_impostor.webp',
            'species': meta,
            'treeWeights': [[cell_of[key], weight] for key, weight in kit['treeWeights']],
            'pineCell': cell_of['pinheiro'],
            'speciesFallback': {},
        })
        with open(out_json, 'w', encoding='utf-8') as f:
            json.dump(horizon, f, indent=2, ensure_ascii=False)
            f.write('\n')
    finally:
        for p in cell_pngs:
            if os.path.exists(p):
                os.remove(p)
        if os.path.isdir(tmp_dir):
            os.rmdir(tmp_dir)


if __name__ == '__main__':
    main()
