"""Otimiza uma árvore original do Tripo AI para a web sem destruir a silhueta em voxels.

Modo A (malhas de baixo gênero topológico): solda costuras de UV, reduz com
Decimate (Collapse) mantendo a UV e a pintura originais do Tripo, redimensiona
a textura e exporta .glb com Draco + WebP.
Modo B (malhas com muitas folhas/cipós onde o Decimate atinge piso topológico):
recebe a malha já simplificada via gltfpack (-sa), abre Smart UV limpa,
assa a textura albedo original por emissão pura (Cycles EMIT sem sombra),
preenche eventuais buracos com dilatação em numpy, transfere normais suaves do
original (DATA_TRANSFER) e exporta .glb com Draco + WebP.

Uso (Blender 5.2+ com --background --factory-startup):
  blender -b --factory-startup -P env_tree_tripo_optimize.py --
    <tripo.glb> <saida.glb> <alvo_tris> <tam_tex> <gltfpack_low_ou_none>
"""

import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

WELD_DISTANCE = 1e-5
DECIMATE_TOLERANCE = 1.15
MIN_TRUNK_VERTS = 18
MIN_TRUNK_SHARE_RATIO = 0.35
TRUNK_Z_FRACTION = 0.25
UV_ANGLE = 1.15
UV_MARGIN = 0.02
CAGE_SHARE = 0.05
RAY_SHARE = 0.25
MIN_MARGIN_PX = 8
ROUGHNESS = 0.9
DILATE_ITERATIONS = 32
WEBP_QUALITY = 88
NONE_ARG = 'none'

UV_NAME = 'UV'
MAT_NAME = 'arvore_pintada'
TEX_NAME = 'arvore_cor'
NODE_PRINCIPLED = 'Principled BSDF'
NODE_TEX_IMAGE = 'ShaderNodeTexImage'
NODE_TEX_TYPE = 'TEX_IMAGE'
NODE_EMISSION = 'ShaderNodeEmission'
NODE_OUTPUT = 'ShaderNodeOutputMaterial'
SOCK_BASE_COLOR = 'Base Color'
SOCK_ROUGHNESS = 'Roughness'
SOCK_COLOR = 'Color'
SOCK_EMISSION = 'Emission'
SOCK_SURFACE = 'Surface'
EXPORT_FORMAT_GLB = 'GLB'
EXPORT_IMAGE_WEBP = 'WEBP'


def import_merged(filepath):
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=filepath)
    meshes = [
        obj for obj in bpy.context.scene.objects
        if obj not in before and obj.type == 'MESH'
    ]
    bpy.ops.object.select_all(action='DESELECT')
    for obj in meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    merged = bpy.context.view_layer.objects.active
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for obj in [
        obj for obj in bpy.context.scene.objects
        if obj not in before and obj is not merged
    ]:
        bpy.data.objects.remove(obj, do_unlink=True)
    return merged


def weld_uv_seams(mesh_obj):
    bm = bmesh.new()
    bm.from_mesh(mesh_obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=WELD_DISTANCE)
    bm.to_mesh(mesh_obj.data)
    bm.free()
    mesh_obj.data.update()


def tri_count(mesh_data):
    return sum(max(1, len(poly.vertices) - 2) for poly in mesh_data.polygons)


def trunk_stats(mesh_data):
    zs = [v.co.z for v in mesh_data.vertices]
    if not zs:
        return 0, 0.0
    z_cut = min(zs) + (max(zs) - min(zs)) * TRUNK_Z_FRACTION
    low_verts = sum(1 for v in mesh_data.vertices if v.co.z <= z_cut)
    return low_verts, low_verts / max(1, len(mesh_data.vertices))


def find_source_image(mesh_obj):
    for mat in mesh_obj.data.materials:
        if not mat or not mat.node_tree:
            continue
        for node in mat.node_tree.nodes:
            if node.type == NODE_TEX_TYPE and node.image is not None:
                return node.image
    return None


def build_painted_material(image):
    mat = bpy.data.materials.new(MAT_NAME)
    if mat.node_tree is None:
        mat.use_nodes = True
    tree = mat.node_tree
    bsdf = tree.nodes[NODE_PRINCIPLED]
    tex = tree.nodes.new(NODE_TEX_IMAGE)
    tex.image = image
    tree.nodes.active = tex
    bsdf.inputs[SOCK_ROUGHNESS].default_value = ROUGHNESS
    tree.links.new(tex.outputs[SOCK_COLOR], bsdf.inputs[SOCK_BASE_COLOR])
    return mat


def convert_to_emission(mat):
    if not mat or not mat.node_tree:
        return
    tree = mat.node_tree
    tex_node = None
    for node in tree.nodes:
        if node.type == NODE_TEX_TYPE and node.image is not None:
            tex_node = node
            break
    if tex_node is None:
        return
    out_node = next((n for n in tree.nodes if n.type == 'OUTPUT_MATERIAL'), None)
    if out_node is None:
        out_node = tree.nodes.new(NODE_OUTPUT)
    emit_node = tree.nodes.new(NODE_EMISSION)
    tree.links.new(tex_node.outputs[SOCK_COLOR], emit_node.inputs[SOCK_COLOR])
    tree.links.new(emit_node.outputs[SOCK_EMISSION], out_node.inputs[SOCK_SURFACE])


def center_base_at_origin(mesh_obj):
    coords = [v.co for v in mesh_obj.data.vertices]
    if not coords:
        return
    cx = (min(c.x for c in coords) + max(c.x for c in coords)) * 0.5
    cy = (min(c.y for c in coords) + max(c.y for c in coords)) * 0.5
    cz = min(c.z for c in coords)
    offset = Vector((cx, cy, cz))
    for v in mesh_obj.data.vertices:
        v.co -= offset


def export_tree_glb(mesh_obj, out_path, webp_quality=WEBP_QUALITY):
    bpy.ops.object.select_all(action='DESELECT')
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        use_selection=True,
        export_format=EXPORT_FORMAT_GLB,
        export_draco_mesh_compression_enable=True,
        export_image_format=EXPORT_IMAGE_WEBP,
        export_image_quality=webp_quality,
    )


def try_direct_decimate(high, target_tris, tex_size, out_path, webp_quality=WEBP_QUALITY):
    weld_uv_seams(high)
    weld_tris = tri_count(high.data)
    _, orig_trunk_share = trunk_stats(high.data)
    mod = high.modifiers.new('Decimate', 'DECIMATE')
    mod.decimate_type = 'COLLAPSE'
    mod.ratio = min(1.0, target_tris / max(1, weld_tris))
    mod.use_collapse_triangulate = True
    bpy.context.view_layer.objects.active = high
    bpy.ops.object.modifier_apply(modifier=mod.name)
    out_tris = tri_count(high.data)
    low_trunk_verts, low_trunk_share = trunk_stats(high.data)
    trunk_ok = low_trunk_verts >= MIN_TRUNK_VERTS and low_trunk_share >= orig_trunk_share * MIN_TRUNK_SHARE_RATIO
    if out_tris > int(target_tris * DECIMATE_TOLERANCE) or not trunk_ok:
        print(f'PATH_A_RESULT:NEED_GLTFPACK tris={out_tris} target={target_tris} trunk={low_trunk_verts}')
        return False
    source_img = find_source_image(high)
    if source_img is None:
        return False
    source_img.scale(tex_size, tex_size)
    source_img.pack()
    mat = build_painted_material(source_img)
    high.data.materials.clear()
    high.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    center_base_at_origin(high)
    export_tree_glb(high, out_path, webp_quality)
    print(f'DIRECT_OK tris={out_tris} tex={tex_size}')
    return True


def smart_unwrap(mesh_obj):
    bpy.ops.object.select_all(action='DESELECT')
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.shade_smooth()
    while mesh_obj.data.uv_layers:
        mesh_obj.data.uv_layers.remove(mesh_obj.data.uv_layers[0])
    mesh_obj.data.uv_layers.new(name=UV_NAME)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=UV_ANGLE, island_margin=UV_MARGIN)
    bpy.ops.object.mode_set(mode='OBJECT')


def dilate_image_holes(image, tex_size):
    arr = np.array(image.pixels[:], dtype=np.float32).reshape((tex_size, tex_size, 4))
    rgb = arr[:, :, :3].copy()
    valid = arr[:, :, 3] > 0.5
    if not np.any(valid):
        return
    shifts = ((1, 0), (-1, 0), (0, 1), (0, -1))
    for _ in range(DILATE_ITERATIONS):
        missing = ~valid
        if not np.any(missing):
            break
        acc = np.zeros_like(rgb)
        cnt = np.zeros(valid.shape, dtype=np.float32)
        for dy, dx in shifts:
            shifted_val = np.roll(valid, shift=(dy, dx), axis=(0, 1))
            shifted_rgb = np.roll(rgb, shift=(dy, dx), axis=(0, 1))
            mask = shifted_val & missing
            acc[mask] += shifted_rgb[mask]
            cnt[mask] += 1.0
        fill = missing & (cnt > 0.0)
        rgb[fill] = acc[fill] / cnt[fill, None]
        valid[fill] = True
    remaining = ~valid
    if np.any(remaining):
        rgb[remaining] = rgb[valid].mean(axis=0)
    arr[:, :, :3] = rgb
    arr[:, :, 3] = 1.0
    image.pixels[:] = arr.ravel().tolist()


def bake_gltfpack_tree(high, low_path, tex_size, out_path, webp_quality=WEBP_QUALITY):
    low = import_merged(low_path)
    weld_uv_seams(low)
    smart_unwrap(low)
    for mat in high.data.materials:
        convert_to_emission(mat)
    image = bpy.data.images.new(TEX_NAME, tex_size, tex_size, alpha=True)
    image.pixels[:] = [0.0] * (tex_size * tex_size * 4)
    mat = build_painted_material(image)
    low.data.materials.clear()
    low.data.materials.append(mat)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 1
    reach = max(high.dimensions)
    bake = scene.render.bake
    bake.use_selected_to_active = True
    bake.cage_extrusion = reach * CAGE_SHARE
    bake.max_ray_distance = reach * RAY_SHARE
    bake.margin = max(MIN_MARGIN_PX, tex_size // 24)
    bake.margin_type = 'EXTEND'
    bpy.ops.object.select_all(action='DESELECT')
    high.select_set(True)
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    bpy.ops.object.bake(type='EMIT')
    dilate_image_holes(image, tex_size)
    image.pack()
    transfer = low.modifiers.new('Normals', 'DATA_TRANSFER')
    transfer.object = high
    transfer.use_loop_data = True
    transfer.data_types_loops = {'CUSTOM_NORMAL'}
    transfer.loop_mapping = 'POLYINTERP_NEAREST'
    bpy.ops.object.select_all(action='DESELECT')
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    bpy.ops.object.modifier_apply(modifier=transfer.name)
    bpy.data.objects.remove(high, do_unlink=True)
    center_base_at_origin(low)
    export_tree_glb(low, out_path, webp_quality)
    print(f'GLTFPACK_EMIT_OK tris={tri_count(low.data)} tex={tex_size}')


def main(argv):
    src_path = argv[0]
    out_path = argv[1]
    target_tris = int(argv[2])
    tex_size = int(argv[3])
    low_arg = argv[4] if len(argv) > 4 else NONE_ARG
    webp_quality = int(argv[5]) if len(argv) > 5 else WEBP_QUALITY
    bpy.ops.wm.read_factory_settings(use_empty=True)
    high = import_merged(src_path)
    if low_arg == NONE_ARG:
        try_direct_decimate(high, target_tris, tex_size, out_path, webp_quality)
        return
    bake_gltfpack_tree(high, low_arg, tex_size, out_path, webp_quality)


if __name__ == '__main__':
    main(sys.argv[sys.argv.index('--') + 1:])
