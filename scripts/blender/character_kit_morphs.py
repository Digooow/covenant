import math

import numpy
from mathutils import Vector
from mathutils.kdtree import KDTree

FACE_MORPHS = ('face_jaw', 'face_chin', 'face_nose', 'face_cheeks', 'face_brow')
BODY_MORPHS = ('body_slim', 'body_heavy', 'body_muscular')
MORPH_NAMES = FACE_MORPHS + BODY_MORPHS

BONE_AMPLITUDE = {
    'body_slim': {
        'spine_01': -0.024, 'spine_02': -0.021, 'spine_03': -0.018, 'pelvis': -0.018,
        'thigh': -0.016, 'calf': -0.009, 'upperarm': -0.013, 'lowerarm': -0.008,
        'neck_01': -0.008, 'clavicle': -0.011,
    },
    'body_heavy': {
        'spine_01': 0.047, 'spine_02': 0.039, 'spine_03': 0.023, 'pelvis': 0.037,
        'thigh': 0.031, 'calf': 0.014, 'upperarm': 0.020, 'lowerarm': 0.011,
        'neck_01': 0.019, 'clavicle': 0.011, 'Head': 0.003,
    },
    'body_muscular': {
        'spine_02': 0.018, 'spine_03': 0.034, 'clavicle': 0.040, 'neck_01': 0.022,
        'upperarm': 0.034, 'lowerarm': 0.020, 'thigh': 0.024, 'calf': 0.016,
    },
}
BELLY_BOOST = {'body_heavy': 0.050, 'body_slim': -0.010}
BELLY_BONES = ('spine_01', 'spine_02', 'pelvis')


def bone_family(name):
    for family in ('thigh', 'calf', 'upperarm', 'lowerarm', 'clavicle'):
        if name.startswith(family):
            return family
    return name


def falloff(distance, radius):
    if distance >= radius:
        return 0.0
    ratio = distance / radius
    return 0.5 * (1.0 + math.cos(math.pi * ratio))


class FaceFrame:
    def __init__(self, eye_center, nose_tip, head_low, head_high):
        self.eye = eye_center
        self.nose = nose_tip
        self.low = head_low
        self.high = head_high
        self.depth_mid = (head_low.y + head_high.y) / 2


def face_frame(head_points, eye_points):
    low = Vector([min(p[a] for p in head_points) for a in range(3)])
    high = Vector([max(p[a] for p in head_points) for a in range(3)])
    eye = Vector([sum(p[a] for p in eye_points) / len(eye_points) for a in range(3)])
    candidates = [p for p in head_points if abs(p.x) < 0.01 and eye.z - 0.07 < p.z < eye.z]
    nose = min(candidates, key=lambda p: p.y)
    return FaceFrame(eye, nose.copy(), low, high)


def jaw_delta(point, frame):
    if point.y > frame.depth_mid + 0.02:
        return Vector()
    weight = falloff(abs(point.z - (frame.eye.z - 0.085)), 0.06) * min(abs(point.x) / 0.05, 1.0)
    return Vector((point.x * 0.16 * weight, 0.0, 0.0))


def chin_delta(point, frame):
    chin = Vector((0.0, frame.nose.y + 0.03, frame.eye.z - 0.115))
    weight = falloff((point - chin).length, 0.05)
    return Vector((0.0, -0.006 * weight, -0.012 * weight))


def nose_delta(point, frame):
    base = frame.nose + Vector((0.0, 0.025, 0.0))
    weight = falloff((point - frame.nose).length, 0.035)
    return (point - base) * 0.45 * weight


def cheeks_delta(point, frame, normal):
    side = 1.0 if point.x >= 0 else -1.0
    cheek = Vector((side * 0.045, frame.nose.y + 0.035, frame.eye.z - 0.035))
    weight = falloff((point - cheek).length, 0.035)
    return normal * 0.014 * weight


def brow_delta(point, frame):
    brow = Vector((0.0, frame.nose.y + 0.02, frame.eye.z + 0.022))
    offset = point - brow
    weight = falloff(math.hypot(offset.x * 0.45, offset.z * 1.6), 0.035) * (point.y < frame.eye.y + 0.01)
    return Vector((0.0, -0.010 * weight, -0.005 * weight))


FACE_FIELDS = {
    'face_jaw': lambda point, normal, frame: jaw_delta(point, frame),
    'face_chin': lambda point, normal, frame: chin_delta(point, frame),
    'face_nose': lambda point, normal, frame: nose_delta(point, frame),
    'face_cheeks': lambda point, normal, frame: cheeks_delta(point, frame, normal),
    'face_brow': lambda point, normal, frame: brow_delta(point, frame),
}


def body_delta(morph, groups, normal, point, belly_z):
    amplitude = 0.0
    belly = 0.0
    table = BONE_AMPLITUDE[morph]
    for name, weight in groups:
        amplitude += table.get(bone_family(name), 0.0) * weight
        if name in BELLY_BONES:
            belly += weight
    if normal.y < 0 and morph in BELLY_BOOST:
        amplitude += BELLY_BOOST[morph] * belly * (-normal.y) * falloff(abs(point.z - belly_z), 0.3)
    return normal * amplitude


def vertex_groups_of(obj, vertex):
    names = {group.index: group.name for group in obj.vertex_groups}
    return [(names[e.group], e.weight) for e in vertex.groups if e.group in names]


def compute_body_deltas(body, frame, belly_z):
    deltas = {name: numpy.zeros((len(body.data.vertices), 3)) for name in MORPH_NAMES}
    for vertex in body.data.vertices:
        groups = vertex_groups_of(body, vertex)
        for name in BODY_MORPHS:
            deltas[name][vertex.index] = body_delta(name, groups, vertex.normal, vertex.co, belly_z)
        if not any(g == 'Head' and w > 0.5 for g, w in groups):
            continue
        for name in FACE_MORPHS:
            deltas[name][vertex.index] = FACE_FIELDS[name](vertex.co, vertex.normal, frame)
    return deltas


MIN_MORPH_OFFSET_M = 0.0005


def write_shape_keys(obj, deltas):
    active = [name for name in MORPH_NAMES if numpy.abs(deltas[name]).max() >= MIN_MORPH_OFFSET_M]
    if not active:
        return
    if obj.data.shape_keys is None:
        obj.shape_key_add(name='Basis', from_mix=False)
    basis = numpy.empty(len(obj.data.vertices) * 3)
    obj.data.vertices.foreach_get('co', basis)
    basis = basis.reshape(-1, 3)
    for name in active:
        key = obj.shape_key_add(name=name, from_mix=False)
        key.slider_min = -1.0
        key.value = 0.0
        key.data.foreach_set('co', (basis + deltas[name]).reshape(-1))


class BodyMorphField:
    def __init__(self, body, deltas):
        self.deltas = deltas
        self.tree = KDTree(len(body.data.vertices))
        for vertex in body.data.vertices:
            self.tree.insert(vertex.co, vertex.index)
        self.tree.balance()

    def transfer(self, obj, offset=None):
        shift = offset or Vector()
        transferred = {name: numpy.zeros((len(obj.data.vertices), 3)) for name in MORPH_NAMES}
        for vertex in obj.data.vertices:
            _, index, _ = self.tree.find(vertex.co - shift)
            for name in MORPH_NAMES:
                transferred[name][vertex.index] = self.deltas[name][index]
        write_shape_keys(obj, transferred)
