"""Gera os 14 arquivos env_arvore_<especie>-far.glb (600 tris, textura 256 WebP, Draco)
a partir dos -lite.glb ja limpos e assados, sem precisar do gltfpack CLI.

Uso (Blender 5.3 headless):
  blender --background --factory-startup --python-exit-code 1 \
    --python scripts/blender/build-far-trees.py
"""
import os

import bpy

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
TREES_DIR = os.path.join(
    REPO_ROOT, 'apps', 'web', 'public', 'assets', 'game', 'models', 'env', 'arvores',
)
TARGET_TRIS = 600
TARGET_TEX_PX = 256
WEBP_QUALITY = 80


def triangle_count(obj):
    mesh = obj.data
    mesh.calc_loop_triangles()
    return len(mesh.loop_triangles)


def decimate_object(obj, target_tris):
    tris = triangle_count(obj)
    if tris <= target_tris:
        return tris
    mod = obj.modifiers.new(name='FarDecimate', type='DECIMATE')
    mod.decimate_type = 'COLLAPSE'
    mod.ratio = max(0.05, min(1.0, target_tris / float(tris)))
    mod.use_collapse_triangulate = True
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)
    return triangle_count(obj)


def downscale_images(target_px):
    for img in bpy.data.images:
        if img.size[0] > target_px or img.size[1] > target_px:
            img.scale(target_px, target_px)
            img.pack()


def build_one(lite_name):
    src = os.path.join(TREES_DIR, lite_name)
    dst = os.path.join(TREES_DIR, lite_name.replace('-lite.glb', '-far.glb'))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src)
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    if not meshes:
        raise RuntimeError(f'Sem malhas em {src}')
    total_before = sum(triangle_count(o) for o in meshes)
    total_after = 0
    for obj in meshes:
        share = max(80, int(round(TARGET_TRIS * (triangle_count(obj) / max(1, total_before)))))
        total_after += decimate_object(obj, share)
    downscale_images(TARGET_TEX_PX)
    bpy.ops.export_scene.gltf(
        filepath=dst,
        export_format='GLB',
        export_apply=True,
        export_image_format='WEBP',
        export_image_quality=WEBP_QUALITY,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=11,
        export_draco_normal_quantization=8,
        export_draco_texcoord_quantization=10,
        export_materials='EXPORT',
    )
    size_kb = os.path.getsize(dst) / 1024.0
    print(f'[far] {os.path.basename(dst)}: {total_before} -> {total_after} tris ({size_kb:.1f} KB)')


def main():
    lite_files = sorted(f for f in os.listdir(TREES_DIR) if f.endswith('-lite.glb'))
    if not lite_files:
        raise RuntimeError(f'Nenhum *-lite.glb encontrado em {TREES_DIR}')
    for lite_name in lite_files:
        build_one(lite_name)


if __name__ == '__main__':
    main()
