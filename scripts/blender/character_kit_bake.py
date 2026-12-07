import math
import os
import re

import bmesh
import bpy
import numpy

BASE_COLOR_INPUT = 'Base Color'
NORMAL_SOURCE_PATTERN = re.compile(r'(Superhero_(?:Female|Male)|Regular_(?:Female|Male)|Ranger|Peasant|Hair_[12])')
NORMAL_KEY = 'normal_key'
SKIPPED_ROLES = ('brows', 'eyes')
BAKE_PX = 1024
BAKE_SAMPLES = 4
CAGE_EXTRUSION_M = 0.015
MAX_RAY_M = 0.04
SHELL_CAGE_M = 0.05
SHELL_RAY_M = 0.1
COLOR_CAGE_M = 0.03
COLOR_RAY_M = 0.08
SHELL_VOXEL_M = 0.008
SHELL_THICKNESS_M = 0.004
SHELL_INSET_M = -0.004
SHELL_UV_ANGLE = 60
SHELL_TEXTURE_PX = 256
STRAY_ISLAND_SHARE = 0.05
BAKE_MARGIN_PX = 6
FLAT_NORMAL = (0.5, 0.5, 1.0, 1.0)
MIN_NORMAL_BLUE = 0.6
SHELL_FALLBACK_COLOR = (0.8, 0.8, 0.8, 1.0)
options = {'normals_dir': None}
_official = {}


def normal_source_key(material):
    names = [material.name]
    if material.node_tree is not None:
        names += [n.image.name for n in material.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image]
    for name in names:
        match = NORMAL_SOURCE_PATTERN.search(name)
        if match:
            return match.group(1)
    return None


def tag_normal_sources(objects, role_of):
    for obj in objects:
        if obj.type != 'MESH':
            continue
        for slot in obj.material_slots:
            material = slot.material
            if material is None or NORMAL_KEY in material:
                continue
            if role_of(material, obj.name) in SKIPPED_ROLES:
                continue
            key = normal_source_key(material)
            if key is not None:
                material[NORMAL_KEY] = key


def strip_vertex_colors(objects):
    for obj in objects:
        if obj.type != 'MESH':
            continue
        for name in [layer.name for layer in obj.data.uv_layers][1:]:
            obj.data.uv_layers.remove(obj.data.uv_layers[name])
        if obj.data.uv_layers:
            obj.data.uv_layers.active_index = 0
            obj.data.uv_layers[0].active_render = True
        for name in [attribute.name for attribute in obj.data.color_attributes]:
            obj.data.color_attributes.remove(obj.data.color_attributes[name])
        for slot in obj.material_slots:
            if slot.material is not None:
                unlink_vertex_color(slot.material)


def _unlink_vertex_mix(tree, link):
    mix = link.to_node
    if mix.type != 'MIX':
        return
    texture = next((conn.from_socket for conn in mix.inputs[6].links), None)
    if texture is None:
        return
    for out_link in tuple(mix.outputs[2].links):
        tree.links.new(texture, out_link.to_socket)
    tree.nodes.remove(mix)


def unlink_vertex_color(material):
    tree = material.node_tree
    if tree is None:
        return
    for node in tuple(tree.nodes):
        if node.type != 'VERTEX_COLOR':
            continue
        for link in tuple(node.outputs['Color'].links):
            _unlink_vertex_mix(tree, link)
        tree.nodes.remove(node)


def official_normal(key, size):
    cache_key = (key, size)
    if cache_key in _official:
        return _official[cache_key]
    path = os.path.join(options['normals_dir'], f'T_{key}_Normal.png')
    image = bpy.data.images.load(path, check_existing=False)
    image.name = f'T_{key}_Normal_{size}'
    image.colorspace_settings.name = 'Non-Color'
    if size and max(image.size) > size:
        image.scale(size, size)
    image.pack()
    _official[cache_key] = image
    return image


def reset_cache():
    _official.clear()


def principled(material):
    return next(n for n in material.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')


def hook_normal(material, image):
    tree = material.node_tree
    texture = tree.nodes.new('ShaderNodeTexImage')
    texture.image = image
    normal_map = tree.nodes.new('ShaderNodeNormalMap')
    tree.links.new(texture.outputs['Color'], normal_map.inputs['Color'])
    tree.links.new(normal_map.outputs['Normal'], principled(material).inputs['Normal'])
    return texture


def hook_color(material, image):
    tree = material.node_tree
    texture = tree.nodes.new('ShaderNodeTexImage')
    texture.image = image
    tree.links.new(texture.outputs['Color'], principled(material).inputs[BASE_COLOR_INPUT])
    return texture


def enabled():
    return options['normals_dir'] is not None


def materials_of(meshes):
    seen = {}
    for obj in meshes:
        for slot in obj.material_slots:
            if slot.material is not None:
                seen[slot.material.name] = slot.material
    return list(seen.values())


def attach_official(meshes, size):
    if not enabled():
        return
    for material in materials_of(meshes):
        key = material.get(NORMAL_KEY)
        if key and not material.get('normal_attached'):
            material['normal_attached'] = True
            hook_normal(material, official_normal(key, size))


def snapshot(meshes):
    if not enabled():
        return []
    copies = []
    materials = {}
    for obj in meshes:
        copy = obj.copy()
        copy.data = obj.data.copy()
        copy.name = f'{obj.name}_bake_source'
        bpy.context.scene.collection.objects.link(copy)
        for slot in copy.material_slots:
            source = slot.material
            if source is None:
                continue
            if source.name not in materials:
                materials[source.name] = source.copy()
            slot.material = materials[source.name]
        copies.append(copy)
    attach_official(copies, None)
    return copies


def discard(objects):
    for obj in objects:
        material_names = [s.material.name for s in obj.material_slots if s.material]
        bpy.data.objects.remove(obj, do_unlink=True)
        for name in material_names:
            material = bpy.data.materials.get(name)
            if material is not None and material.users == 0:
                bpy.data.materials.remove(material)


def configure_bake(cage, ray, clear):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = BAKE_SAMPLES
    scene.cycles.device = 'CPU'
    bake = scene.render.bake
    bake.use_selected_to_active = True
    bake.cage_extrusion = cage
    bake.max_ray_distance = ray
    bake.margin = BAKE_MARGIN_PX
    bake.use_clear = clear
    bake.normal_space = 'TANGENT'
    bake.use_pass_direct = False
    bake.use_pass_indirect = False
    bake.use_pass_color = True


def new_bake_image(name, kind):
    image = bpy.data.images.new(name, BAKE_PX, BAKE_PX, alpha=False)
    if kind == 'NORMAL':
        image.colorspace_settings.name = 'Non-Color'
        image.generated_color = FLAT_NORMAL
    return image


def run_bake(target, sources, kind):
    bpy.ops.object.select_all(action='DESELECT')
    for source in sources:
        source.select_set(True)
    target.select_set(True)
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.bake(type=kind)


def base_image(material):
    links = principled(material).inputs[BASE_COLOR_INPUT].links
    node = links[0].from_node if links else None
    return node.image if node is not None and node.type == 'TEX_IMAGE' else None


def fallback_image(material, kind):
    name = f'{material.name}_{kind.lower()}_bake'
    source = base_image(material) if kind == 'DIFFUSE' else None
    if source is None:
        return new_bake_image(name, kind)
    image = source.copy()
    image.name = name
    image.scale(BAKE_PX, BAKE_PX)
    return image


def bake_pass(targets, sources, kind, wanted, finish, reach=(CAGE_EXTRUSION_M, MAX_RAY_M)):
    images = {}
    for material in materials_of(targets):
        if wanted(material):
            images[material.name] = fallback_image(material, kind)
    if not images:
        return
    nodes = {}
    for material in materials_of(targets):
        image = images.get(material.name)
        if image is not None:
            texture = material.node_tree.nodes.new('ShaderNodeTexImage')
            texture.image = image
            nodes[material.name] = texture
    configure_bake(reach[0], reach[1], False)
    for target in targets:
        used = [s.material for s in target.material_slots if s.material and s.material.name in nodes]
        if not used:
            continue
        for material in used:
            material.node_tree.nodes.active = nodes[material.name]
        run_bake(target, sources, kind)
    for name, texture in nodes.items():
        finish(bpy.data.materials[name], texture)


def bake_normals(targets, sources, max_px):
    if not sources:
        return

    def finish(material, texture):
        flatten_flipped(texture.image)
        texture.image.scale(max_px, max_px)
        texture.image.pack()
        normal_map = material.node_tree.nodes.new('ShaderNodeNormalMap')
        material.node_tree.links.new(texture.outputs['Color'], normal_map.inputs['Color'])
        material.node_tree.links.new(normal_map.outputs['Normal'], principled(material).inputs['Normal'])

    bake_pass(targets, sources, 'NORMAL', lambda m: bool(m.get(NORMAL_KEY)), finish)


def flatten_flipped(image):
    width, height = image.size
    pixels = numpy.empty(width * height * 4, dtype=numpy.float32)
    image.pixels.foreach_get(pixels)
    rgba = pixels.reshape(-1, 4)
    rgba[rgba[:, 2] < MIN_NORMAL_BLUE] = FLAT_NORMAL
    image.pixels.foreach_set(rgba.reshape(-1))


def bake_colors(targets, sources, wanted):
    if not sources:
        return

    def finish(material, texture):
        material.node_tree.links.new(texture.outputs['Color'], principled(material).inputs[BASE_COLOR_INPUT])

    bake_pass(targets, sources, 'DIFFUSE', wanted, finish, (COLOR_CAGE_M, COLOR_RAY_M))


def build_hair_shell(hair, target_tris, material_name):
    shell = hair.copy()
    shell.data = hair.data.copy()
    shell.name = hair.name
    bpy.context.scene.collection.objects.link(shell)
    shell.data.materials.clear()
    rig = next((m.object for m in shell.modifiers if m.type == 'ARMATURE'), None)
    for modifier in tuple(shell.modifiers):
        shell.modifiers.remove(modifier)
    bpy.context.view_layer.objects.active = shell
    for kind, settings in shell_modifiers(target_tris, shell):
        apply_modifier(shell, kind, settings)
    keep_largest_island(shell)
    transfer_weights(shell, hair)
    if rig is not None:
        shell.modifiers.new('armature', 'ARMATURE').object = rig
    unwrap(shell)
    material = bpy.data.materials.new(material_name)
    material.use_nodes = True
    shell.data.materials.append(material)
    return shell


def apply_modifier(obj, kind, settings):
    modifier = obj.modifiers.new(kind.lower(), kind)
    for attribute, value in settings.items():
        setattr(modifier, attribute, value)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=modifier.name)


def keep_largest_island(obj):
    mesh = bmesh.new()
    mesh.from_mesh(obj.data)
    islands = sorted(face_islands(mesh), key=len)
    doomed = [face for island in islands[:-1] if len(island) < len(islands[-1]) * STRAY_ISLAND_SHARE for face in island]
    if doomed:
        bmesh.ops.delete(mesh, geom=doomed, context='FACES')
        mesh.to_mesh(obj.data)
    mesh.free()


def _enqueue_neighbour_faces(face, seen, stack):
    for edge in face.edges:
        for neighbour in edge.link_faces:
            if neighbour.index not in seen:
                seen.add(neighbour.index)
                stack.append(neighbour)


def face_islands(mesh):
    seen = set()
    for face in mesh.faces:
        if face.index in seen:
            continue
        seen.add(face.index)
        stack = [face]
        island = []
        while stack:
            current = stack.pop()
            island.append(current)
            _enqueue_neighbour_faces(current, seen, stack)
        yield island


def transfer_weights(shell, hair):
    modifier = shell.modifiers.new('weights', 'DATA_TRANSFER')
    modifier.object = hair
    modifier.use_vert_data = True
    modifier.data_types_verts = {'VGROUP_WEIGHTS'}
    modifier.vert_mapping = 'POLYINTERP_NEAREST'
    modifier.layers_vgroup_select_src = 'ALL'
    modifier.layers_vgroup_select_dst = 'NAME'
    bpy.context.view_layer.objects.active = shell
    bpy.ops.object.datalayout_transfer(modifier=modifier.name)
    bpy.ops.object.modifier_apply(modifier=modifier.name)


def shell_modifiers(target_tris, shell):
    yield 'SOLIDIFY', {'thickness': SHELL_THICKNESS_M, 'offset': 0.0}
    yield 'REMESH', {'mode': 'VOXEL', 'voxel_size': SHELL_VOXEL_M, 'use_smooth_shade': True}
    total = sum(len(p.vertices) - 2 for p in shell.data.polygons)
    yield 'DECIMATE', {'ratio': min(1.0, target_tris / max(total, 1)), 'use_collapse_triangulate': True}
    yield 'DISPLACE', {'strength': SHELL_INSET_M, 'mid_level': 0.0}


def unwrap(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(SHELL_UV_ANGLE), island_margin=0.01)
    bpy.ops.object.mode_set(mode='OBJECT')


def bake_hair_shell(shell, hair, max_px):
    material = shell.data.materials[0]
    configure_bake(SHELL_CAGE_M, SHELL_RAY_M, True)
    color = new_bake_image(f'{shell.name}_color', 'DIFFUSE')
    color.generated_color = SHELL_FALLBACK_COLOR
    material.node_tree.nodes.active = hook_color(material, color)
    run_bake(shell, [hair], 'DIFFUSE')
    normal = new_bake_image(f'{shell.name}_normal', 'NORMAL')
    material.node_tree.nodes.active = hook_normal(material, normal)
    run_bake(shell, [hair], 'NORMAL')
    flatten_flipped(normal)
    for image in (color, normal):
        image.scale(min(max_px, SHELL_TEXTURE_PX), min(max_px, SHELL_TEXTURE_PX))
        image.pack()
