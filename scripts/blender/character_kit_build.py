import argparse
import json
import os
import re
import sys

import bpy
import bmesh
import numpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import character_kit_bake  # noqa: E402
import character_kit_lod  # noqa: E402
import character_kit_morphs  # noqa: E402

BODY_REGIONS = ('head', 'torso', 'arms', 'legs', 'feet')
OUTFIT_SLOTS = ('head', 'torso', 'arms', 'legs', 'feet')
BONE_REGION_RULES = (
    (re.compile(r'^(Head|neck_01)$'), 'head'),
    (re.compile(r'^(spine_0\d|clavicle_[lr])$'), 'torso'),
    (re.compile(r'^(upperarm|lowerarm|hand|index|middle|pinky|ring|thumb)'), 'arms'),
    (re.compile(r'^(pelvis|thigh|calf)'), 'legs'),
    (re.compile(r'^(foot|ball)'), 'feet'),
)
OUTFIT_SLOT_RULES = (
    (re.compile(r'_Head_|_Head$|_Hood|_Helmet|_Hat'), 'head'),
    (re.compile(r'_Arms'), 'arms'),
    (re.compile(r'_Legs'), 'legs'),
    (re.compile(r'_Feet'), 'feet'),
    (re.compile(r'_Body|_Acc'), 'torso'),
)
ANIMATION_CLIPS = {
    'Idle_Loop': 'idle',
    'Walk_Loop': 'walk',
    'Jog_Fwd_Loop': 'run',
    'Sprint_Loop': 'sprint',
    'Jump_Start': 'jump_start',
    'Jump_Loop': 'jump',
    'Jump_Land': 'jump_land',
    'Sword_Idle': 'sword_idle',
    'Sword_Attack': 'sword_attack',
    'Spell_Simple_Shoot': 'spell_cast',
    'Hit_Chest': 'hit',
    'Death01': 'death',
    'Interact': 'interact',
    'Roll': 'roll',
}


MATERIAL_ROLES = (
    (re.compile(r'^MI_(Superhero|Regular|Teen)_'), 'skin'),
    (re.compile(r'^MI_Eyes'), 'eyes'),
)
NEUTRAL_TARGET_LUMA = 0.92
MAX_TEXTURE_PX = 512
RIG_ROOT_BONE = 'root'
RIG_TOP_BONE = 'pelvis'
FILE_PREFIX = 'chr_kit'
PALETTE_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'atlas-palette.json')
HEAD_BONE = 'Head'
SKULL_WEIGHT = 0.95
SHELL_MIN_ISLANDS = 20
HAIR_SOURCE_BODY = {'long': 'female', 'buns': 'female', 'buzzedfemale': 'female'}
head_bounds = {}
morph_fields = {}
build_options = {'lod': None, 'morphs': False}
_neutral_cache = {}
_atlas_cache = {}
_hair_textures = {}


def neutralize_image(image):
    cached = _neutral_cache.get(image.name)
    if cached is not None:
        return cached
    rgba, width, height = read_pixels(image)
    luma = rgba[:, 0] * 0.2126 + rgba[:, 1] * 0.7152 + rgba[:, 2] * 0.0722
    scale = NEUTRAL_TARGET_LUMA / max(float(numpy.median(luma)), 1e-4)
    gray = numpy.clip(luma * scale, 0.0, 1.0)
    rgba[:, 0] = gray
    rgba[:, 1] = gray
    rgba[:, 2] = gray
    neutral = bpy.data.images.new(f'{image.name}_Neutral', width, height, alpha=True)
    neutral.pixels.foreach_set(rgba.reshape(-1))
    neutral.pack()
    _neutral_cache[image.name] = neutral
    return neutral


def texture_limit():
    return character_kit_lod.TEXTURE_PX.get(build_options['lod'], MAX_TEXTURE_PX)


def read_pixels(image):
    width, height = image.size
    limit = texture_limit()
    if max(width, height) > limit:
        image.scale(min(width, limit), min(height, limit))
        width, height = image.size
    pixels = numpy.empty(width * height * 4, dtype=numpy.float32)
    image.pixels.foreach_get(pixels)
    return pixels.reshape(-1, 4), width, height


def linear_to_oklab(rgb):
    lms = rgb @ numpy.array(
        [
            [0.4122214708, 0.2119034982, 0.0883024619],
            [0.5363325363, 0.6806995451, 0.2817188376],
            [0.0514459929, 0.1073969566, 0.6299787005],
        ],
        dtype=numpy.float32,
    )
    lms = numpy.cbrt(lms)
    return lms @ numpy.array(
        [
            [0.2104542553, 1.9779984951, 0.0259040371],
            [0.7936177850, -2.4285922050, 0.7827717662],
            [-0.0040720468, 0.4505937099, -0.8086757660],
        ],
        dtype=numpy.float32,
    )


def srgb_to_linear(srgb):
    return numpy.where(srgb <= 0.04045, srgb / 12.92, ((srgb + 0.055) / 1.055) ** 2.4)


def atlas_palette():
    if 'linear' in _atlas_cache:
        return _atlas_cache['linear'], _atlas_cache['lab']
    with open(PALETTE_PATH, encoding='utf-8') as handle:
        raw = json.load(handle)
    hexes = [h for f in raw['familias'].values() for h in f['passos']]
    hexes += [h for p in raw['peles'].values() for h in p['passos']]
    hexes += [e['hex'] for e in raw['especiais'].values()]
    srgb = numpy.array([[int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)] for h in hexes], dtype=numpy.float32)
    linear = srgb_to_linear(srgb).astype(numpy.float32)
    _atlas_cache['linear'] = linear
    _atlas_cache['lab'] = linear_to_oklab(linear)
    return _atlas_cache['linear'], _atlas_cache['lab']


def quantize_to_atlas(image):
    cached = _neutral_cache.get(f'atlas:{image.name}')
    if cached is not None:
        return cached
    rgba, width, height = read_pixels(image)
    linear, lab = atlas_palette()
    pixel_lab = linear_to_oklab(numpy.clip(rgba[:, :3], 0.0, 1.0))
    nearest = numpy.empty(len(pixel_lab), dtype=numpy.int64)
    for start in range(0, len(pixel_lab), 65536):
        chunk = pixel_lab[start:start + 65536]
        distances = ((chunk[:, None, :] - lab[None, :, :]) ** 2).sum(axis=2)
        nearest[start:start + 65536] = distances.argmin(axis=1)
    rgba[:, :3] = linear[nearest]
    quantized = bpy.data.images.new(f'{image.name}_Atlas', width, height, alpha=True)
    quantized.pixels.foreach_set(rgba.reshape(-1))
    quantized.pack()
    _neutral_cache[f'atlas:{image.name}'] = quantized
    return quantized


def material_role(material, obj_name):
    for pattern, role in MATERIAL_ROLES:
        if pattern.search(material.name):
            return role
    if material.name.startswith('MI_Hair'):
        return 'brows' if obj_name.startswith('Eyebrows') else 'hair'
    return None


def normalize_materials(objects):
    renamed = {}
    for obj in objects:
        if obj.type != 'MESH':
            continue
        for slot in obj.material_slots:
            material = slot.material
            if material is None:
                continue
            role = material_role(material, obj.name)
            if role is None:
                quantize_material(material)
                continue
            if material.name in renamed:
                slot.material = renamed[material.name]
                continue
            target = material.copy()
            target.name = role
            renamed[material.name] = target
            slot.material = target
            if role in ('hair', 'brows'):
                attach_hair_texture(material.name, target)
            if role in ('skin', 'hair', 'brows'):
                for node in target.node_tree.nodes:
                    if node.type == 'TEX_IMAGE' and node.image is not None:
                        node.image = neutralize_image(node.image)


def quantize_material(material):
    if material.get('atlas_quantized'):
        return
    material['atlas_quantized'] = True
    for node in material.node_tree.nodes:
        if node.type != 'TEX_IMAGE' or node.image is None:
            continue
        if node.image.colorspace_settings.name != 'sRGB':
            continue
        node.image = quantize_to_atlas(node.image)


def attach_hair_texture(source_name, material):
    texture_index = source_name.removeprefix('MI_Hair_')[:1]
    image = _hair_textures.get(texture_index)
    if image is None:
        return
    nodes = material.node_tree.nodes
    if any(node.type == 'TEX_IMAGE' for node in nodes):
        return
    shader = next(node for node in nodes if node.type == 'BSDF_PRINCIPLED')
    texture = nodes.new('ShaderNodeTexImage')
    texture.image = image
    material.node_tree.links.new(texture.outputs['Color'], shader.inputs['Base Color'])
    shader.inputs['Base Color'].default_value = (1.0, 1.0, 1.0, 1.0)


def load_hair_textures(texture_dir):
    _hair_textures.clear()
    if not texture_dir:
        return
    for index in ('1', '2'):
        path = os.path.join(texture_dir, f'T_Hair_{index}_BaseColor.png')
        if os.path.exists(path):
            _hair_textures[index] = bpy.data.images.load(path)


def reset_scene(hair_texture_dir=None):
    _neutral_cache.clear()
    character_kit_bake.reset_cache()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    load_hair_textures(hair_texture_dir)


def drop_rig_root(armature, objects):
    if RIG_ROOT_BONE not in armature.data.bones:
        return
    for obj in objects:
        if obj.type == 'MESH':
            merge_vertex_group(obj, RIG_ROOT_BONE, RIG_TOP_BONE)
    select_only(armature)
    bpy.ops.object.mode_set(mode='EDIT')
    edit_bones = armature.data.edit_bones
    edit_bones[RIG_TOP_BONE].parent = None
    edit_bones.remove(edit_bones[RIG_ROOT_BONE])
    bpy.ops.object.mode_set(mode='OBJECT')


def merge_vertex_group(obj, source_name, target_name):
    source = obj.vertex_groups.get(source_name)
    if source is None:
        return
    target = obj.vertex_groups.get(target_name) or obj.vertex_groups.new(name=target_name)
    for vertex in obj.data.vertices:
        for element in vertex.groups:
            if element.group == source.index and element.weight > 0.0:
                target.add([vertex.index], element.weight, 'ADD')
    obj.vertex_groups.remove(source)


def import_glb(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    imported = [obj for obj in bpy.data.objects if obj not in before]
    for obj in tuple(imported):
        if obj.type == 'MESH' and obj.name.startswith('Icosphere'):
            bpy.data.objects.remove(obj, do_unlink=True)
            imported.remove(obj)
    character_kit_bake.strip_vertex_colors(imported)
    character_kit_bake.tag_normal_sources(imported, material_role)
    normalize_materials(imported)
    armatures = [obj for obj in imported if obj.type == 'ARMATURE']
    for armature in armatures:
        drop_rig_root(armature, imported)
    return imported


def armature_of(objects):
    return next(obj for obj in objects if obj.type == 'ARMATURE')


def region_of_bone(name):
    for pattern, region in BONE_REGION_RULES:
        if pattern.search(name):
            return region
    return 'torso'


def face_regions(obj):
    group_region = {group.index: region_of_bone(group.name) for group in obj.vertex_groups}
    vertex_region = []
    for vertex in obj.data.vertices:
        totals = {}
        for element in vertex.groups:
            region = group_region.get(element.group, 'torso')
            totals[region] = totals.get(region, 0.0) + element.weight
        vertex_region.append(max(totals, key=totals.get) if totals else 'torso')
    regions = []
    for polygon in obj.data.polygons:
        votes = {}
        for index in polygon.vertices:
            region = vertex_region[index]
            votes[region] = votes.get(region, 0) + 1
        regions.append(max(votes, key=votes.get))
    return regions


def select_only(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def split_body(obj, gender):
    regions = face_regions(obj)
    select_only(obj)
    parts = {}
    for region in BODY_REGIONS:
        bpy.ops.object.mode_set(mode='EDIT')
        mesh = bmesh.from_edit_mesh(obj.data)
        mesh.faces.ensure_lookup_table()
        has_faces = False
        for face in mesh.faces:
            selected = face.index < len(regions) and regions[face.index] == region
            face.select_set(selected)
            has_faces = has_faces or selected
        bmesh.update_edit_mesh(obj.data)
        if not has_faces:
            bpy.ops.object.mode_set(mode='OBJECT')
            continue
        bpy.ops.mesh.separate(type='SELECTED')
        bpy.ops.object.mode_set(mode='OBJECT')
        regions = face_regions_after_separate(regions, region)
        separated = [o for o in bpy.context.selected_objects if o != obj][0]
        separated.name = f'Body_{region}'
        separated.data.name = f'Body_{region}'
        parts[region] = separated
        select_only(obj)
    if len(obj.data.polygons) == 0:
        bpy.data.objects.remove(obj, do_unlink=True)
    return parts


def face_regions_after_separate(regions, removed):
    return [region for region in regions if region != removed]


def export_selection(objects, path, with_animations=False):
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
        export_animations=with_animations,
        export_animation_mode='ACTIONS',
        export_force_sampling=True,
        export_frame_step=2,
        export_optimize_animation_size=True,
        export_image_format='WEBP',
        export_image_quality=80,
        export_yup=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )


def build_body(src, out, gender, manifest):
    reset_scene()
    objects = import_glb(src)
    armature = armature_of(objects)
    body = next(o for o in objects if o.type == 'MESH' and o.name not in ('Eyes', 'Eyebrows'))
    lod = build_options['lod']
    sources = bake_sources([body])
    character_kit_lod.decimate_body(lod, body)
    for obj in objects:
        if obj.type == 'MESH' and obj.name in ('Eyes', 'Eyebrows'):
            character_kit_lod.apply_budget(lod, obj.name, [obj])
    finish_detail([body], sources)
    if build_options['morphs']:
        add_body_morphs(body, armature, objects, gender)
    parts = split_body(body, gender)
    keep = [armature] + [o for o in bpy.data.objects if o.type == 'MESH']
    export_selection(keep, os.path.join(out, f'{FILE_PREFIX}_body_{gender}.glb'))
    manifest['bodies'][gender] = {
        'file': f'{FILE_PREFIX}_body_{gender}.glb',
        'regions': sorted(parts.keys()),
    }
    head_bounds[gender] = skull_bounds(parts['head'])


def add_body_morphs(body, armature, objects, gender):
    head_group = body.vertex_groups.get(HEAD_BONE)
    head_points = [
        vertex.co.copy()
        for vertex in body.data.vertices
        if any(e.group == head_group.index and e.weight > 0.5 for e in vertex.groups)
    ]
    eyes = next(o for o in objects if o.type == 'MESH' and o.name.startswith('Eyes'))
    frame = character_kit_morphs.face_frame(head_points, [v.co for v in eyes.data.vertices])
    belly_z = armature.data.bones['spine_01'].head_local.z
    deltas = character_kit_morphs.compute_body_deltas(body, frame, belly_z)
    morph_fields[gender] = character_kit_morphs.BodyMorphField(body, deltas)
    character_kit_morphs.write_shape_keys(body, deltas)
    for obj in objects:
        if obj.type == 'MESH' and obj is not body:
            morph_fields[gender].transfer(obj)


def transfer_morphs(objects, gender):
    if not build_options['morphs']:
        return
    for obj in objects:
        if obj.type == 'MESH':
            morph_fields[gender].transfer(obj)


def skull_bounds(obj):
    head_group = obj.vertex_groups.get(HEAD_BONE)
    points = [
        vertex.co.copy()
        for vertex in obj.data.vertices
        if any(e.group == head_group.index and e.weight >= SKULL_WEIGHT for e in vertex.groups)
    ]
    low = [min(point[axis] for point in points) for axis in range(3)]
    high = [max(point[axis] for point in points) for axis in range(3)]
    return low, high


def fit_to_skull(objects, source, target):
    src_low, src_high = head_bounds[source]
    dst_low, dst_high = head_bounds[target]
    ratio = [(dst_high[a] - dst_low[a]) / (src_high[a] - src_low[a]) for a in range(3)]
    src_mid = [(src_high[a] + src_low[a]) / 2 for a in range(3)]
    dst_mid = [(dst_high[a] + dst_low[a]) / 2 for a in range(3)]
    for obj in objects:
        if obj.type != 'MESH':
            continue
        for vertex in obj.data.vertices:
            for axis in range(3):
                vertex.co[axis] = dst_mid[axis] + (vertex.co[axis] - src_mid[axis]) * ratio[axis]


def build_hair(src, out, name, manifest, hair_texture_dir):
    source = HAIR_SOURCE_BODY.get(name, 'male')
    for target in head_bounds:
        reset_scene(hair_texture_dir)
        objects = import_glb(src)
        if target != source:
            fit_to_skull(objects, source, target)
        objects = reduce_hair(objects, character_kit_lod.hair_budget_key(name))
        transfer_morphs(objects, target)
        export_selection(objects, os.path.join(out, f'{FILE_PREFIX}_hair_{name}-{target}.glb'))
    manifest['hairs'].append(name)


def slot_of_mesh(name):
    for pattern, slot in OUTFIT_SLOT_RULES:
        if pattern.search(name):
            return slot
    return 'torso'


def outfit_slots(src):
    reset_scene()
    return sorted({slot_of_mesh(o.name) for o in import_glb(src) if o.type == 'MESH'})


def build_outfit(src, out, gender, outfit, manifest):
    entries = manifest['outfits'].setdefault(outfit, {})
    for slot in outfit_slots(src):
        reset_scene()
        objects = import_glb(src)
        armature = armature_of(objects)
        meshes = []
        for obj in [o for o in objects if o.type == 'MESH']:
            if slot_of_mesh(obj.name) == slot:
                meshes.append(obj)
            else:
                bpy.data.objects.remove(obj, do_unlink=True)
        meshes = reduce_outfit_slot(slot, meshes)
        transfer_morphs(meshes, gender)
        file_name = f'{FILE_PREFIX}_outfit_{outfit}-{gender}-{slot}.glb'
        export_selection([armature] + meshes, os.path.join(out, file_name))
        entries.setdefault(slot, {})[gender] = file_name


def bake_sources(meshes):
    if not character_kit_lod.bakes_detail(build_options['lod']):
        return []
    return character_kit_bake.snapshot(meshes)


def finish_detail(meshes, sources, recolor=False):
    if not sources:
        character_kit_bake.attach_official(meshes, texture_limit())
        return
    character_kit_bake.bake_normals(meshes, sources, texture_limit())
    if recolor:
        character_kit_bake.bake_colors(meshes, sources, is_outfit_material, quantize_to_atlas)
    character_kit_bake.discard(sources)


def is_outfit_material(material):
    return material_role(material, '') is None and bool(material.get(character_kit_bake.NORMAL_KEY))


def reduce_outfit_slot(slot, meshes):
    lod = build_options['lod']
    sources = bake_sources(meshes)
    dropped = character_kit_lod.drop_accessories(lod, meshes)
    dropped += character_kit_lod.drop_small_islands(lod, slot, meshes)
    character_kit_lod.apply_island_budget(lod, slot, meshes)
    finish_detail(meshes, sources, recolor=character_kit_lod.recolors_detail(lod))
    for obj in dropped:
        bpy.data.objects.remove(obj, do_unlink=True)
    return meshes


def reduce_hair(objects, budget_key):
    lod = build_options['lod']
    meshes = [o for o in objects if o.type == 'MESH']
    rest = [o for o in objects if o.type != 'MESH']
    if character_kit_lod.uses_hair_shell(lod) and all(island_count(o) >= SHELL_MIN_ISLANDS for o in meshes):
        return rest + [shell_of(hair, character_kit_lod.LOD_BUDGETS[lod][budget_key]) for hair in meshes]
    sources = bake_sources(meshes)
    character_kit_lod.apply_budget(lod, budget_key, meshes)
    finish_detail(meshes, sources)
    return objects


def shell_of(hair, target_tris):
    material_name = hair.material_slots[0].material.name
    hair.material_slots[0].material.name = f'{material_name}_cards'
    shell = character_kit_bake.build_hair_shell(hair, target_tris, material_name)
    character_kit_bake.bake_hair_shell(shell, hair, texture_limit())
    name = hair.name
    bpy.data.objects.remove(hair, do_unlink=True)
    shell.name = name
    return shell


def island_count(obj):
    mesh = bmesh.new()
    mesh.from_mesh(obj.data)
    seen = set()
    islands = 0
    for face in mesh.faces:
        if face.index in seen:
            continue
        islands += 1
        stack = [face]
        seen.add(face.index)
        while stack:
            current = stack.pop()
            for edge in current.edges:
                for neighbour in edge.link_faces:
                    if neighbour.index not in seen:
                        seen.add(neighbour.index)
                        stack.append(neighbour)
    mesh.free()
    return islands


def build_animations(sources, out, manifest):
    reset_scene()
    armature = None
    for src in sources:
        objects = import_glb(src)
        if armature is None:
            armature = armature_of(objects)
        for obj in objects:
            if obj is not armature:
                bpy.data.objects.remove(obj, do_unlink=True)
    for action in tuple(bpy.data.actions):
        clip = ANIMATION_CLIPS.get(action.name)
        if clip is None:
            bpy.data.actions.remove(action)
            continue
        action.name = clip
    if armature.animation_data:
        armature.animation_data.action = None
    export_selection([armature], os.path.join(out, f'{FILE_PREFIX}_animations_base.glb'), with_animations=True)
    manifest['animations'] = sorted(a.name for a in bpy.data.actions)


def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument('--src', required=True)
    parser.add_argument('--out', required=True)
    parser.add_argument('--hair-textures', default=None)
    parser.add_argument('--lod', choices=sorted(character_kit_lod.LOD_BUDGETS), default=None)
    parser.add_argument('--morphs', action='store_true')
    parser.add_argument('--normals', default=None)
    return parser.parse_args(argv)


def main():
    args = parse_args()
    build_options['lod'] = args.lod
    build_options['morphs'] = args.morphs
    character_kit_bake.options['normals_dir'] = args.normals
    manifest = {'bodies': {}, 'hairs': [], 'outfits': {}, 'animations': []}
    bodies = {'female': 'characters/Superhero_Female.glb', 'male': 'characters/Superhero_Male.glb'}
    for gender, rel in bodies.items():
        build_body(os.path.join(args.src, rel), args.out, gender, manifest)
    hair_dir = os.path.join(args.src, 'hair')
    for file_name in sorted(os.listdir(hair_dir)):
        name = file_name.removeprefix('Hair_').removesuffix('.glb').lower()
        build_hair(os.path.join(hair_dir, file_name), args.out, name, manifest, args.hair_textures)
    outfit_dir = os.path.join(args.src, 'outfits')
    for file_name in sorted(os.listdir(outfit_dir)):
        gender_label, outfit = file_name.removesuffix('.glb').split('_', 1)
        build_outfit(os.path.join(outfit_dir, file_name), args.out, gender_label.lower(), outfit.lower(), manifest)
    animation_dir = os.path.join(args.src, 'animations')
    build_animations([os.path.join(animation_dir, f) for f in sorted(os.listdir(animation_dir))], args.out, manifest)
    with open(os.path.join(args.out, 'kit-manifest.json'), 'w', encoding='utf-8') as handle:
        json.dump(manifest, handle, indent=2, ensure_ascii=False)


if __name__ == '__main__':
    main()
