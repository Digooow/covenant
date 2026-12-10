"""Variações das peças do rosto, feitas deformando o recorte original do encaixe.

A deformação é medida a partir do remendo liso do encaixe ("vazio") e some na
borda, então toda variação continua fechando o buraco da cabeça sem emenda.
"""

import numpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

BORDER_FADE_M = 0.007
LIFT_FADE_M = 0.004


class PieceFrame:
    """Recorte de um encaixe medido contra o remendo liso dele."""

    def __init__(self, positions, blank_positions, blank_faces, border, side):
        tree = BVHTree.FromPolygons([Vector(p) for p in blank_positions], blank_faces)
        self.points = numpy.array(positions)
        nearest = [tree.find_nearest(Vector(point)) for point in self.points]
        self.surface = numpy.array([tuple(hit[0]) for hit in nearest])
        self.normals = numpy.array([tuple(hit[1]) for hit in nearest])
        border_points = numpy.array(border)
        self.center = border_points.mean(0)
        to_border = numpy.min(numpy.linalg.norm(self.points[:, None] - border_points[None], axis=2), axis=1)
        lift = numpy.linalg.norm(self.points - self.surface, axis=1)
        weight = numpy.clip(numpy.maximum(to_border / BORDER_FADE_M, lift / LIFT_FADE_M), 0.0, 1.0)
        self.weight = weight * weight * (3 - 2 * weight)
        self.side = side

    @property
    def relief(self):
        return self.points - self.surface

    def blend(self, moved):
        return self.points + self.weight[:, None] * (moved - self.points)

    def scaled_about_center(self, factor, axes=(1.0, 1.0, 1.0)):
        return self.blend(self.center + (self.points - self.center) * factor * numpy.array(axes))


def _widened(frame, factor):
    moved = frame.points.copy()
    moved[:, 0] = frame.center[0] + (frame.points[:, 0] - frame.center[0]) * factor
    return frame.blend(moved)


def _relief_scaled(frame, factor):
    return frame.surface + frame.relief * factor


def nose_long(frame):
    moved = _relief_scaled(frame, 1.25)
    below = numpy.clip((frame.center[2] - frame.points[:, 2]) / 0.02 + 0.5, 0.0, 1.0)
    moved[:, 2] -= 0.008 * frame.weight * below
    return moved


def nose_hooked(frame):
    bridge = numpy.exp(-(((frame.points[:, 2] - frame.center[2] - 0.008) / 0.012) ** 2))
    bridge *= numpy.exp(-((frame.points[:, 0] / 0.01) ** 2))
    moved = frame.points + frame.normals * (0.006 * bridge * frame.weight)[:, None]
    moved[:, 2] -= 0.004 * frame.weight * numpy.clip((frame.center[2] - frame.points[:, 2]) / 0.02, 0.0, 1.0)
    return moved


def nose_upturned(frame):
    depth = numpy.einsum('ij,ij->i', frame.relief, frame.normals)
    tip = numpy.clip((frame.center[2] - frame.points[:, 2]) / 0.025 + 0.3, 0.0, 1.0)
    tip *= numpy.clip(depth / 0.02, 0.0, 1.0)
    moved = frame.points.copy()
    moved[:, 2] += 0.008 * tip * frame.weight
    moved[:, 1] += 0.004 * tip * frame.weight
    return moved


def _mouth_corners(frame):
    across = numpy.abs(frame.points[:, 0] - frame.center[0])
    return numpy.clip((across - 0.008) / 0.02, 0.0, 1.0)


def mouth_smile(frame):
    corner = _mouth_corners(frame)
    moved = frame.points.copy()
    moved[:, 2] += 0.009 * corner**1.5 * frame.weight
    moved[:, 1] += 0.004 * corner * frame.weight
    moved[:, 0] = frame.center[0] + (moved[:, 0] - frame.center[0]) * (1 + 0.12 * frame.weight)
    return moved


def mouth_sad(frame):
    moved = frame.points.copy()
    moved[:, 2] -= 0.008 * _mouth_corners(frame) ** 1.5 * frame.weight
    return moved


def _eyelid_opening(frame, factor):
    moved = frame.points.copy()
    moved[:, 2] = frame.center[2] + (frame.points[:, 2] - frame.center[2]) * (1 + (factor - 1) * frame.weight)
    return moved


def _eye_outer(frame):
    return (frame.points[:, 0] - frame.center[0]) * frame.side


def eye_upturned(frame):
    moved = frame.points.copy()
    moved[:, 2] += 0.006 * frame.weight * numpy.clip(_eye_outer(frame) / 0.015, -1.0, 1.0)
    return moved


def eye_droopy(frame):
    moved = frame.points.copy()
    moved[:, 2] -= 0.005 * frame.weight * numpy.clip(_eye_outer(frame) / 0.015, 0.0, 1.0)
    return moved


def _pointed_ear(frame, reach):
    rise = numpy.clip((frame.points[:, 2] - frame.center[2] + 0.005) / 0.03, 0.0, 1.0) ** 1.5
    moved = frame.points.copy()
    moved[:, 2] += frame.weight * rise * 0.040 * reach
    moved[:, 1] += frame.weight * rise * 0.028 * reach
    moved[:, 0] += frame.side * frame.weight * rise * 0.010
    return moved


def ear_elf(frame):
    return _pointed_ear(frame, 1.0)


def ear_monster(frame):
    pointed = _pointed_ear(frame, 0.67)
    moved = frame.center + (pointed - frame.center) * 1.35
    flare = numpy.clip((numpy.abs(frame.points[:, 0]) - 0.07) / 0.01, 0.0, 1.0)
    moved[:, 0] += frame.side * 0.012 * flare
    return frame.blend(moved)


VARIANTS = {
    'nariz': {
        'reto': lambda frame: frame.points,
        'pequeno': lambda frame: _relief_scaled(frame, 0.6),
        'largo': lambda frame: _widened(frame, 1.35),
        'comprido': nose_long,
        'adunco': nose_hooked,
        'arrebitado': nose_upturned,
    },
    'boca': {
        'neutra': lambda frame: frame.points,
        'sorriso': mouth_smile,
        'triste': mouth_sad,
        'carnuda': lambda frame: _relief_scaled(frame, 1.5),
        'fina': lambda frame: _relief_scaled(frame, 0.5),
        'larga': lambda frame: _widened(frame, 1.25),
    },
    'olho': {
        'amendoa': lambda frame: frame.points,
        'redondo': lambda frame: _eyelid_opening(frame, 1.35),
        'estreito': lambda frame: _eyelid_opening(frame, 0.65),
        'puxado': eye_upturned,
        'caido': eye_droopy,
    },
    'orelha': {
        'humana': lambda frame: frame.points,
        'pequena': lambda frame: frame.scaled_about_center(0.8),
        'grande': lambda frame: frame.scaled_about_center(1.25),
        'elfo': ear_elf,
        'monstro': ear_monster,
    },
}


def piece_kind(socket):
    return socket.split('_')[0]
