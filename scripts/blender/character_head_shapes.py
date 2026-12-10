"""Formatos de rosto: o mesmo campo de deformação vira shape key em todas as peças.

Como a cabeça, os remendos e todas as peças recebem o mesmo campo, um vértice
de borda anda igual em todos eles e os encaixes continuam fechados em qualquer
formato de rosto. O crânio acima das orelhas não muda, para o cabelo servir.
"""

import numpy

FACE_SHAPES = ('rosto_largo', 'rosto_longo', 'rosto_redondo', 'rosto_quadrado', 'rosto_coracao', 'queixo_forte')
CHIN_BELOW_EYES_M = 0.11
NECK_FADE_M = 0.02
MIN_SHAPE_OFFSET_M = 0.0001


def _smooth_step(value, low, high):
    t = numpy.clip((value - low) / (high - low), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def _bump(value, center, width):
    return numpy.exp(-(((value - center) / width) ** 2))


class FaceField:
    """Coordenadas de rosto relativas aos olhos de uma cabeça-base."""

    def __init__(self, eye_center):
        self.eye = numpy.array(tuple(eye_center))

    def local(self, points):
        rise = points[:, 2] - self.eye[2]
        neck = _smooth_step(rise, -CHIN_BELOW_EYES_M - NECK_FADE_M, -CHIN_BELOW_EYES_M + 0.01)
        front = 1.0 - _smooth_step(points[:, 1], self.eye[1] + 0.06, self.eye[1] + 0.12)
        return rise, neck, front

    def wide(self, points):
        rise, neck, _ = self.local(points)
        band = 1.0 - _smooth_step(rise, -0.03, 0.01)
        delta = numpy.zeros_like(points)
        delta[:, 0] = points[:, 0] * 0.10 * band * neck
        return delta

    def long(self, points):
        rise, neck, front = self.local(points)
        lower = numpy.clip(-rise / CHIN_BELOW_EYES_M, 0.0, 1.0)
        delta = numpy.zeros_like(points)
        delta[:, 2] = -0.014 * lower * front * neck
        delta[:, 1] = -0.003 * lower**2 * front * neck
        return delta

    def round(self, points):
        rise, neck, front = self.local(points)
        cheeks = _bump(rise, -0.05, 0.035) * front * neck
        outward = points[:, :2] - numpy.array([0.0, self.eye[1] + 0.06])
        outward /= numpy.maximum(numpy.linalg.norm(outward, axis=1), 1e-6)[:, None]
        delta = numpy.zeros_like(points)
        delta[:, :2] = outward * (0.007 * cheeks)[:, None]
        delta[:, 2] += 0.005 * _bump(rise, -CHIN_BELOW_EYES_M + 0.01, 0.02) * neck
        return delta

    def square(self, points):
        rise, neck, _ = self.local(points)
        jaw = _bump(rise, -0.085, 0.025) * numpy.clip(numpy.abs(points[:, 0]) / 0.05, 0.0, 1.0)
        delta = numpy.zeros_like(points)
        delta[:, 0] = points[:, 0] * 0.18 * jaw * neck
        return delta

    def heart(self, points):
        rise, neck, front = self.local(points)
        delta = numpy.zeros_like(points)
        delta[:, 0] = points[:, 0] * (0.06 * _bump(rise, -0.01, 0.03) - 0.15 * _bump(rise, -0.08, 0.03)) * neck
        chin = _bump(rise, -CHIN_BELOW_EYES_M + 0.005, 0.02) * numpy.exp(-((points[:, 0] / 0.02) ** 2))
        delta[:, 2] -= 0.006 * chin * front * neck
        return delta

    def strong_chin(self, points):
        rise, neck, front = self.local(points)
        chin = _bump(rise, -CHIN_BELOW_EYES_M + 0.012, 0.018) * numpy.exp(-((points[:, 0] / 0.025) ** 2))
        delta = numpy.zeros_like(points)
        delta[:, 1] = -0.008 * chin * front * neck
        return delta

    def deltas(self, points):
        fields = (self.wide, self.long, self.round, self.square, self.heart, self.strong_chin)
        deltas = {}
        for name, field in zip(FACE_SHAPES, fields):
            delta = field(points)
            delta[numpy.linalg.norm(delta, axis=1) < MIN_SHAPE_OFFSET_M] = 0.0
            deltas[name] = delta
        return deltas


def write_face_shapes(obj, field):
    mesh = obj.data
    points = numpy.empty(len(mesh.vertices) * 3)
    mesh.vertices.foreach_get('co', points)
    points = points.reshape(-1, 3)
    deltas = field.deltas(points)
    if obj.data.shape_keys is None:
        obj.shape_key_add(name='Basis', from_mix=False)
    for name in FACE_SHAPES:
        key = obj.shape_key_add(name=name, from_mix=False)
        key.value = 0.0
        key.data.foreach_set('co', (points + deltas[name]).reshape(-1))
