"""Cores da cabeça modular pelo atlas de paleta (um quadrado de cor por face).

O atlas tem 4 colunas (sombra, base, luz, pico) e 32 linhas de 16 px. Pele,
íris e sobrancelha são trocadas no jogo só remapeando a linha do UV.
"""

import math
import os

import bmesh
import bpy
import numpy
from mathutils import Vector

ATLAS_PATH = os.path.join(
    os.path.dirname(os.path.abspath(__file__)), '..', '..', 'apps', 'web', 'public', 'assets', 'game', 'textures',
    'atlas-paleta.png',
)
ATLAS_COLUMNS = 4
ATLAS_ROWS = 32
MATERIAL_NAME = 'atlas'
ROUGHNESS = 0.65
SHADOW, BASE = 0, 1
SKIN_ROW = 16
SCLERA = (20, 1)
PUPIL = (0, 0)
IRIS_ROW = 10
BROW = (3, 0)
PUPIL_DEGREES = 12
IRIS_DEGREES = 30
IRIS_LIGHT_DEGREES = 22
EYE_OUTWARD = 0.12
EYE_SEGMENTS = (16, 12)
LIP_LIFT_M = 0.0035
LIP_RADII = (0.024, 0.011)


def cell_uv(row, column):
    return ((column + 0.5) / ATLAS_COLUMNS, 1.0 - (row + 0.5) / ATLAS_ROWS)


def atlas_material():
    material = bpy.data.materials.get(MATERIAL_NAME)
    if material is not None:
        return material
    material = bpy.data.materials.new(MATERIAL_NAME)
    material.use_nodes = True
    tree = material.node_tree
    shader = next(node for node in tree.nodes if node.type == 'BSDF_PRINCIPLED')
    texture = tree.nodes.new('ShaderNodeTexImage')
    texture.image = bpy.data.images.load(os.path.normpath(ATLAS_PATH), check_existing=True)
    texture.interpolation = 'Closest'
    tree.links.new(texture.outputs['Color'], shader.inputs['Base Color'])
    shader.inputs['Roughness'].default_value = ROUGHNESS
    return material


def paint_faces(obj, cell_of):
    mesh = obj.data
    layer = mesh.uv_layers.new(name='UVMap') if not mesh.uv_layers else mesh.uv_layers.active
    for polygon in mesh.polygons:
        uv = cell_uv(*cell_of(polygon))
        for loop_index in polygon.loop_indices:
            layer.data[loop_index].uv = uv
    mesh.materials.clear()
    mesh.materials.append(atlas_material())


def paint_skin(obj):
    paint_faces(obj, lambda polygon: (SKIN_ROW, BASE))


def paint_piece(obj, kind, frame):
    if kind != 'boca':
        paint_skin(obj)
        return
    lift = numpy.linalg.norm(frame.points - frame.surface, axis=1)

    def lip_or_skin(polygon):
        indices = list(polygon.vertices)
        center = frame.points[indices].mean(0)
        across = (center[0] - frame.center[0]) / LIP_RADII[0]
        height = (center[2] - frame.center[2]) / LIP_RADII[1]
        on_lip = across**2 + height**2 < 1 and lift[indices].mean() > LIP_LIFT_M
        return (SKIN_ROW, SHADOW) if on_lip else (SKIN_ROW, BASE)

    paint_faces(obj, lip_or_skin)


def eyeball_mesh(center, radius, side):
    sphere = bmesh.new()
    bmesh.ops.create_uvsphere(sphere, u_segments=EYE_SEGMENTS[0], v_segments=EYE_SEGMENTS[1], radius=radius)
    bmesh.ops.translate(sphere, verts=sphere.verts, vec=center)
    mesh = bpy.data.meshes.new('globo_ocular')
    sphere.to_mesh(mesh)
    sphere.free()
    forward = Vector((EYE_OUTWARD * side, -1.0, 0.0)).normalized()

    def eye_cell(polygon):
        angle = math.degrees(math.acos(max(-1.0, min(1.0, polygon.normal.normalized().dot(forward)))))
        if angle < PUPIL_DEGREES:
            return PUPIL
        if angle < IRIS_DEGREES:
            return (IRIS_ROW, BASE if angle < IRIS_LIGHT_DEGREES else SHADOW)
        return SCLERA

    holder = bpy.data.objects.new('globo_tmp', mesh)
    paint_faces(holder, eye_cell)
    bpy.data.objects.remove(holder, do_unlink=True)
    return mesh


def _brow_centerline(points):
    bins = numpy.round(points[:, 0] / 0.004).astype(int)
    centers = {key: points[bins == key, 2].mean() for key in numpy.unique(bins)}
    return numpy.array([centers[key] for key in bins])


def _thickness(points, factor):
    moved = points.copy()
    middle = _brow_centerline(points)
    moved[:, 2] = middle + (points[:, 2] - middle) * factor
    return moved


def _arched(points):
    moved = points.copy()
    span = numpy.abs(points[:, 0])
    moved[:, 2] += 0.005 * numpy.exp(-(((span - 0.035) / 0.012) ** 2))
    return moved


def _angry(points):
    moved = points.copy()
    span = numpy.abs(points[:, 0])
    moved[:, 2] -= 0.006 * numpy.clip((0.035 - span) / 0.02, 0.0, 1.0)
    return moved


BROW_VARIANTS = {
    'natural': lambda points: points,
    'grossa': lambda points: _thickness(points, 1.6),
    'fina': lambda points: _thickness(points, 0.55),
    'arqueada': _arched,
    'brava': _angry,
}


def deform_brows(obj, deform):
    mesh = obj.data
    points = numpy.empty(len(mesh.vertices) * 3)
    mesh.vertices.foreach_get('co', points)
    points = deform(points.reshape(-1, 3))
    mesh.vertices.foreach_set('co', points.reshape(-1))
    mesh.update()


BROW_KEEP_RATIO = 0.45


def reduce_brows(obj):
    modifier = obj.modifiers.new('reduzir', 'DECIMATE')
    modifier.ratio = BROW_KEEP_RATIO
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=modifier.name)


def paint_brows(obj):
    paint_faces(obj, lambda polygon: BROW)
