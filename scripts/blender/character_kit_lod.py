import re

import bmesh
import bpy

LOD_BUDGETS = {
    'studio': {
        'body_head': 900, 'body_rest': 1300, 'Eyes': 80, 'Eyebrows': 60, 'hair': 1200,
        'head': 600, 'torso': 750, 'arms': 500, 'legs': 400, 'feet': 400, 'facial_hair': 250,
    },
    'world': {
        'body_head': 300, 'body_rest': 420, 'Eyes': 40, 'Eyebrows': 40, 'hair': 350,
        'head': 250, 'torso': 380, 'arms': 260, 'legs': 180, 'feet': 150, 'facial_hair': 100,
    },
}
TEXTURE_PX = {'world': 512}
SHELL_HAIR_LODS = ('world',)
FACIAL_HAIR = ('beard',)
BAKED_LODS = ('studio', 'world')
SMALL_ISLAND_M = {'studio': 0.012, 'world': 0.03}
MIN_ISLAND_TRIS = 6
ISLAND_FLOOR_SHARE = 0.6
PLUG_MAX_EDGES = 24
PLUG_MAX_PERIMETER_M = 0.2
ACCESSORY_DROP_LODS = ('world',)
RECOLOR_LODS = ('studio', 'world')
ACCESSORY_PATTERN = re.compile(r'_Belt|_Bracer')
DETAIL_BONE = 'Head'
WEIGHT_GROUP = 'lod_weight'
HEAD_SPLIT_WEIGHT = 0.5


def triangle_count(obj):
    return sum(len(polygon.vertices) - 2 for polygon in obj.data.polygons)


def decimate_object(obj, target_tris, group_name=None):
    total = triangle_count(obj)
    if total <= target_tris or total == 0:
        return
    modifier = obj.modifiers.new('lod', 'DECIMATE')
    modifier.ratio = target_tris / total
    modifier.use_collapse_triangulate = True
    if group_name is not None:
        modifier.vertex_group = group_name
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=modifier.name)


def decimate_group(meshes, target_tris):
    total = sum(triangle_count(obj) for obj in meshes)
    if total <= target_tris or total == 0:
        return
    for obj in meshes:
        decimate_object(obj, triangle_count(obj) * target_tris / total)


def head_weights(obj):
    head = obj.vertex_groups.get(DETAIL_BONE)
    if head is None:
        return [0.0] * len(obj.data.vertices)
    return [next((e.weight for e in v.groups if e.group == head.index), 0.0) for v in obj.data.vertices]


def region_triangles(obj):
    weights = head_weights(obj)
    head = 0
    for polygon in obj.data.polygons:
        share = sum(weights[i] for i in polygon.vertices) / len(polygon.vertices)
        if share >= HEAD_SPLIT_WEIGHT:
            head += len(polygon.vertices) - 2
    return head, triangle_count(obj) - head


def lock_group(obj, lock_head):
    weights = head_weights(obj)
    group = obj.vertex_groups.new(name=WEIGHT_GROUP)
    for index, weight in enumerate(weights):
        movable = 1.0 - weight if lock_head else weight
        group.add([index], movable, 'REPLACE')
    return group.name


def drop_group(obj):
    leftover = obj.vertex_groups.get(WEIGHT_GROUP)
    if leftover is not None:
        obj.vertex_groups.remove(leftover)


def decimate_body(lod, body):
    if lod is None:
        return
    budget = LOD_BUDGETS[lod]
    for lock_head in (True, False):
        head, rest = region_triangles(body)
        target = head + budget['body_rest'] if lock_head else budget['body_head'] + rest
        decimate_object(body, target, lock_group(body, lock_head))
        drop_group(body)


def apply_budget(lod, key, meshes):
    if lod is None:
        return
    decimate_group(meshes, LOD_BUDGETS[lod][key])


def apply_island_budget(lod, key, meshes):
    if lod is None:
        return
    decimate_islands(meshes, LOD_BUDGETS[lod][key])


def hair_budget_key(name):
    return 'facial_hair' if name in FACIAL_HAIR else 'hair'


def bakes_detail(lod):
    return lod in BAKED_LODS


def recolors_detail(lod):
    return lod in RECOLOR_LODS


def uses_hair_shell(lod):
    return lod in SHELL_HAIR_LODS


def _append_unseen_neighbors(face, seen, stack):
    for edge in face.edges:
        for neighbour in edge.link_faces:
            if neighbour.index not in seen:
                seen.add(neighbour.index)
                stack.append(neighbour)


def _trace_face_island(start_face, seen):
    stack = [start_face]
    island = []
    while stack:
        current = stack.pop()
        island.append(current)
        _append_unseen_neighbors(current, seen, stack)
    return island


def island_faces(mesh):
    seen = set()
    for face in mesh.faces:
        if face.index not in seen:
            seen.add(face.index)
            yield _trace_face_island(face, seen)


def island_size(island):
    points = [vertex.co for face in island for vertex in face.verts]
    low = [min(point[axis] for point in points) for axis in range(3)]
    high = [max(point[axis] for point in points) for axis in range(3)]
    return sum((high[axis] - low[axis]) ** 2 for axis in range(3)) ** 0.5


def cull_islands(obj, doomed_when):
    mesh = bmesh.new()
    mesh.from_mesh(obj.data)
    doomed = [face for island in island_faces(mesh) if doomed_when(island) for face in island]
    if doomed:
        bmesh.ops.delete(mesh, geom=doomed, context='FACES')
        mesh.to_mesh(obj.data)
    mesh.free()
    return len(obj.data.polygons) > 0


def island_triangles(island):
    return sum(len(face.verts) - 2 for face in island)


def drop_emptied(meshes, doomed_when):
    emptied = [obj for obj in tuple(meshes) if not cull_islands(obj, doomed_when)]
    for obj in emptied:
        meshes.remove(obj)
    return emptied


def plug_small_holes(meshes):
    for obj in meshes:
        mesh = bmesh.new()
        mesh.from_mesh(obj.data)
        before = len(mesh.faces)
        boundary = [edge for edge in mesh.edges if edge.is_boundary]
        bmesh.ops.holes_fill(mesh, edges=boundary, sides=PLUG_MAX_EDGES)
        mesh.faces.ensure_lookup_table()
        added = [mesh.faces[i] for i in range(before, len(mesh.faces))]
        oversized = [face for face in added if face.calc_perimeter() > PLUG_MAX_PERIMETER_M]
        if oversized:
            bmesh.ops.delete(mesh, geom=oversized, context='FACES_ONLY')
        mesh.to_mesh(obj.data)
        mesh.free()


def drop_small_islands(lod, key, meshes):
    limit = SMALL_ISLAND_M.get(lod)
    if limit is None:
        return []
    emptied = drop_emptied(meshes, lambda island: island_size(island) < limit)
    budget = LOD_BUDGETS[lod][key] * ISLAND_FLOOR_SHARE
    sizes = sorted((size, min(tris, MIN_ISLAND_TRIS)) for obj in meshes for size, tris in island_stats(obj))
    floor_total = sum(floor for _, floor in sizes)
    cutoff = 0.0
    for size, floor in sizes:
        if floor_total <= budget:
            break
        floor_total -= floor
        cutoff = size
    if cutoff > 0.0:
        emptied += drop_emptied(meshes, lambda island: island_size(island) <= cutoff)
    plug_small_holes(meshes)
    return emptied


def island_stats(obj):
    mesh = bmesh.new()
    mesh.from_mesh(obj.data)
    stats = [(island_size(island), island_triangles(island)) for island in island_faces(mesh)]
    mesh.free()
    return stats


def decimate_islands(meshes, target_tris):
    total = sum(triangle_count(obj) for obj in meshes)
    if total <= target_tris or total == 0:
        return
    for obj in tuple(meshes):
        parts = separate_loose(obj)
        counts = [triangle_count(part) for part in parts]
        share = target_tris * sum(counts) / total
        ratio = island_ratio(counts, share)
        for part, count in zip(parts, counts):
            decimate_object(part, max(min(count, MIN_ISLAND_TRIS), count * ratio))
        join_parts(obj, parts)


def island_ratio(counts, target):
    low, high = 0.0, 1.0
    for _ in range(30):
        middle = (low + high) / 2
        kept = sum(max(min(count, MIN_ISLAND_TRIS), count * middle) for count in counts)
        low, high = (middle, high) if kept < target else (low, middle)
    return low


def separate_loose(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.separate(type='LOOSE')
    bpy.ops.object.mode_set(mode='OBJECT')
    return [o for o in bpy.context.selected_objects if o.type == 'MESH']


def join_parts(obj, parts):
    bpy.ops.object.select_all(action='DESELECT')
    for part in parts:
        part.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.join()


def drop_accessories(lod, meshes):
    if lod not in ACCESSORY_DROP_LODS:
        return []
    dropped = [obj for obj in meshes if ACCESSORY_PATTERN.search(obj.name)]
    for obj in dropped:
        meshes.remove(obj)
    return dropped
