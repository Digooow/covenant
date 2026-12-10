"""Encaixes da cabeça modular: recorta nariz, boca, olhos e orelhas da cabeça-base.

Cada encaixe vira um buraco de borda fixa na cabeça. Toda peça do encaixe (e o
remendo liso "vazio") termina exatamente nessa borda, então qualquer peça serve
em qualquer cabeça sem emenda.
"""

import math

import bmesh
import numpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HEAD_BONES = ('Head', 'neck_01')
HEAD_WEIGHT = 0.5
WELD_DISTANCE_M = 1e-5
REFERENCE_EYE = Vector((0.0338, -0.0659, 1.6986))
SOCKET_SHAPES = {
    'nariz': ((0.0, -0.100, 1.664), (0.023, 0.060, 0.030)),
    'boca': ((0.0, -0.090, 1.616), (0.036, 0.050, 0.021)),
    'olho_esq': ((0.035, -0.070, 1.700), (0.022, 0.050, 0.015)),
    'olho_dir': ((-0.035, -0.070, 1.700), (0.022, 0.050, 0.015)),
    'orelha_esq': ((0.078, 0.012, 1.690), (0.016, 0.040, 0.052)),
    'orelha_dir': ((-0.078, 0.012, 1.690), (0.016, 0.040, 0.052)),
}
SOCKETS = tuple(SOCKET_SHAPES)
REGION_CLEANUP_PASSES = 4
LOOP_SMOOTH_PASSES = 30
TAUBIN_SHRINK = 0.5
TAUBIN_INFLATE = -0.53
FILL_RINGS = 4


class HeadFrame:
    """Posição dos olhos e dos encaixes de uma cabeça-base."""

    def __init__(self, eye_center, eye_radius):
        self.eye_center = eye_center
        self.eye_radius = eye_radius
        shift = Vector((0.0, eye_center.y - REFERENCE_EYE.y, eye_center.z - REFERENCE_EYE.z))
        self.sockets = {
            name: (Vector(center) + shift, Vector(radii)) for name, (center, radii) in SOCKET_SHAPES.items()
        }

    def socket_center(self, name):
        return self.sockets[name][0]


def frame_from_eyes(eyes):
    left = [eyes.matrix_world @ vertex.co for vertex in eyes.data.vertices if vertex.co.x > 0]
    low = Vector([min(point[axis] for point in left) for axis in range(3)])
    high = Vector([max(point[axis] for point in left) for axis in range(3)])
    return HeadFrame((low + high) / 2, (high.x - low.x) / 2)


def extract_head(body):
    head = bmesh.new()
    head.from_mesh(body.data)
    bmesh.ops.remove_doubles(head, verts=head.verts, dist=WELD_DISTANCE_M)
    deform = head.verts.layers.deform.active
    indices = [body.vertex_groups[name].index for name in HEAD_BONES]
    keep = {vertex for vertex in head.verts if sum(vertex[deform].get(i, 0.0) for i in indices) > HEAD_WEIGHT}
    outside = [face for face in head.faces if not all(vertex in keep for vertex in face.verts)]
    bmesh.ops.delete(head, geom=outside, context='FACES')
    bmesh.ops.delete(head, geom=[vertex for vertex in head.verts if not vertex.link_faces], context='VERTS')
    head.faces.index_update()
    return head


def _ellipsoid_distance(point, center, radii):
    return math.sqrt(sum(((point[axis] - center[axis]) / radii[axis]) ** 2 for axis in range(3)))


def _socket_of(point, frame):
    for name, (center, radii) in frame.sockets.items():
        if _ellipsoid_distance(point, center, radii) < 1.0:
            return name
    return None


def _neighbour_regions(face, regions):
    return [regions.get(other) for edge in face.edges for other in edge.link_faces if other is not face]


def _cleanup_pass(head, regions):
    for face in head.faces:
        around = _neighbour_regions(face, regions)
        mine = regions.get(face)
        if mine is not None:
            if around.count(mine) <= 1:
                regions.pop(face)
            continue
        named = [name for name in around if name]
        best = max(set(named), key=named.count, default=None)
        if best and named.count(best) >= 2:
            regions[face] = best


def _touches_other_region(face, regions):
    mine = regions[face]
    return any(regions.get(other) not in (None, mine) for edge in face.edges for other in edge.link_faces)


def _separate_regions(regions):
    clashing = [face for face in regions if _touches_other_region(face, regions)]
    while clashing:
        for face in clashing:
            if face in regions and _touches_other_region(face, regions):
                regions.pop(face)
        clashing = [face for face in regions if _touches_other_region(face, regions)]


def assign_regions(head, frame):
    regions = {}
    for face in head.faces:
        socket = _socket_of(face.calc_center_median(), frame)
        if socket:
            regions[face] = socket
    for _ in range(REGION_CLEANUP_PASSES):
        _cleanup_pass(head, regions)
    _separate_regions(regions)
    return regions


def faces_of(regions, socket):
    return [face for face, name in regions.items() if name == socket]


def ordered_loop(faces):
    inside = set(faces)
    following = {}
    for face in faces:
        for loop in face.loops:
            if sum(1 for other in loop.edge.link_faces if other in inside) == 1:
                following[loop.vert] = loop.link_loop_next.vert
    start = next(iter(following))
    border = [start]
    while following[border[-1]] is not start:
        border.append(following[border[-1]])
        if len(border) > len(following):
            raise RuntimeError('Borda do encaixe não fecha num laço único.')
    return border


def smooth_socket_borders(head, regions):
    surface = BVHTree.FromBMesh(head)
    for socket in SOCKETS:
        border = ordered_loop(faces_of(regions, socket))
        count = len(border)
        for _ in range(LOOP_SMOOTH_PASSES):
            for factor in (TAUBIN_SHRINK, TAUBIN_INFLATE):
                targets = [(border[i - 1].co + border[(i + 1) % count].co) / 2 for i in range(count)]
                for vertex, target in zip(border, targets):
                    vertex.co = vertex.co + (target - vertex.co) * factor
        for vertex in border:
            vertex.co = surface.find_nearest(vertex.co)[0]


def _fill_topology(count):
    rings = [list(range(i * count, (i + 1) * count)) for i in range(FILL_RINGS)]
    center = FILL_RINGS * count
    faces = []
    for outer, inner in zip(rings, rings[1:]):
        faces += [(outer[i], outer[(i + 1) % count], inner[(i + 1) % count], inner[i]) for i in range(count)]
    faces += [(rings[-1][i], rings[-1][(i + 1) % count], center) for i in range(count)]
    return faces, center + 1


def _neighbours(faces, vertex_count):
    around = [set() for _ in range(vertex_count)]
    for face in faces:
        for i, vertex in enumerate(face):
            other = face[(i + 1) % len(face)]
            around[vertex].add(other)
            around[other].add(vertex)
    return around


def blank_patch(border):
    """Remendo liso (harmônico) que fecha a borda: o encaixe "vazio"."""
    count = len(border)
    faces, total = _fill_topology(count)
    around = _neighbours(faces, total)
    positions = numpy.zeros((total, 3))
    positions[:count] = [tuple(vertex.co) for vertex in border]
    free = list(range(count, total))
    column = {vertex: i for i, vertex in enumerate(free)}
    system = numpy.zeros((len(free), len(free)))
    known = numpy.zeros((len(free), 3))
    for row, vertex in enumerate(free):
        system[row, row] = -1.0
        share = 1.0 / len(around[vertex])
        for other in around[vertex]:
            if other in column:
                system[row, column[other]] += share
            else:
                known[row] -= positions[other] * share
    positions[free] = numpy.linalg.solve(system, known)
    return positions, faces


def split_head(head, regions):
    """Devolve a cabeça com buracos e o recorte original de cada encaixe."""
    parts = {}
    for name in ('cabeca',) + SOCKETS:
        part = head.copy()
        part.faces.ensure_lookup_table()
        wanted = {face.index for face in head.faces if regions.get(face, 'cabeca') == name}
        bmesh.ops.delete(part, geom=[face for face in part.faces if face.index not in wanted], context='FACES')
        bmesh.ops.delete(part, geom=[vertex for vertex in part.verts if not vertex.link_faces], context='VERTS')
        parts[name] = part
    return parts
