import bpy

LOD_BUDGETS = {
    'studio': {
        'body': 3000, 'Eyes': 150, 'Eyebrows': 150, 'hair': 600,
        'head': 600, 'torso': 900, 'arms': 800, 'legs': 500, 'feet': 500,
    },
    'world': {
        'body': 1100, 'Eyes': 60, 'Eyebrows': 60, 'hair': 250,
        'head': 250, 'torso': 350, 'arms': 300, 'legs': 200, 'feet': 200,
    },
}


def triangle_count(obj):
    return sum(len(polygon.vertices) - 2 for polygon in obj.data.polygons)


DETAIL_BONE = 'Head'
DETAIL_KEEP = 0.85
WEIGHT_GROUP = 'lod_weight'


def protect_detail(obj):
    head = obj.vertex_groups.get(DETAIL_BONE)
    if head is None:
        return None
    group = obj.vertex_groups.new(name=WEIGHT_GROUP)
    for vertex in obj.data.vertices:
        head_weight = next((e.weight for e in vertex.groups if e.group == head.index), 0.0)
        group.add([vertex.index], 1.0 - DETAIL_KEEP * head_weight, 'REPLACE')
    return group


def decimate_group(meshes, target_tris):
    total = sum(triangle_count(obj) for obj in meshes)
    if total <= target_tris or total == 0:
        return
    ratio = target_tris / total
    for obj in meshes:
        modifier = obj.modifiers.new('lod', 'DECIMATE')
        modifier.ratio = ratio
        modifier.use_collapse_triangulate = True
        group = protect_detail(obj)
        if group is not None:
            modifier.vertex_group = group.name
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=modifier.name)
        leftover = obj.vertex_groups.get(WEIGHT_GROUP)
        if leftover is not None:
            obj.vertex_groups.remove(leftover)


def apply_budget(lod, key, meshes):
    if lod is None:
        return
    decimate_group(meshes, LOD_BUDGETS[lod][key])
