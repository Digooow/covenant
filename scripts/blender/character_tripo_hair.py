"""Ajusta os cabelos do kit à cabeça do Tripo (mesma armadura, mesmo esqueleto).

Uso: python character_tripo_hair.py -- <cabeca.blend> <kit_body.glb> <male|female> <saida.blend> <pasta_cabelos_glb_sem_draco>
"""
import glob
import sys

import bpy  # noqa: I001
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

MIN_GAP = 0.0025
BLEND, KIT, SEX, OUT, HAIR_DIR = sys.argv[sys.argv.index('--') + 1:][:5]
bpy.ops.wm.open_mainfile(filepath=BLEND)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
head = bpy.data.objects['cabeca']
HP = np.array([head.matrix_world @ v.co for v in head.data.vertices])


def import_glb(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.data.objects if o not in before]


def frame_of(points, eye_z):
    top = points[:, 2].max()
    band = points[np.abs(points[:, 2] - (eye_z + 0.03)) < 0.02]
    return dict(top=top, eye=eye_z, w=np.abs(band[:, 0]).max(), y0=band[:, 1].min(), y1=band[:, 1].max())


kit_objs = import_glb(KIT)
kh = next(o for o in kit_objs if o.name.startswith('Body_head'))
ke = next(o for o in kit_objs if o.name.startswith('Eyes'))
KP = np.array([kh.matrix_world @ v.co for v in kh.data.vertices])
kit_eye = float(np.mean([(ke.matrix_world @ v.co).z for v in ke.data.vertices]))
# olho da cabeça do Tripo: centro das faces que usam o atlas de olhos
eye_obj = bpy.data.objects['olho_amendoa_esq']
ez = [(eye_obj.matrix_world @ eye_obj.data.vertices[i].co).z for p in eye_obj.data.polygons if p.material_index == 1 for i in p.vertices]
tri_eye = float(np.mean(ez))
K = frame_of(KP, kit_eye)
T = frame_of(HP, tri_eye)
print('kit', {k: round(float(v), 4) for k, v in K.items()})
print('tripo', {k: round(float(v), 4) for k, v in T.items()})
kit_surf = BVHTree.FromPolygons([Vector(p) for p in KP], [list(p.vertices) for p in kh.data.polygons])
for o in kit_objs:
    bpy.data.objects.remove(o, do_unlink=True)

surf = BVHTree.FromPolygons([Vector(p) for p in HP], [list(p.vertices) for p in head.data.polygons])


def remap(p):
    x = p[0] * T['w'] / K['w']
    y = T['y0'] + (p[1] - K['y0']) * (T['y1'] - T['y0']) / (K['y1'] - K['y0'])
    z = T['eye'] + (p[2] - K['eye']) * (T['top'] - T['eye']) / (K['top'] - K['eye'])
    return Vector((x, y, z))


for path in sorted(glob.glob(f'{HAIR_DIR}/chr_kit_hair_*-{SEX}.glb')):
    style = path.split('chr_kit_hair_')[1].split('-')[0]
    objs = import_glb(path)
    hair = next(o for o in objs if o.type == 'MESH' and not o.name.startswith('Icosphere'))
    hair_arm = next(o for o in objs if o.type == 'ARMATURE')
    mw = hair.matrix_world.copy()
    hair.parent = arm
    hair.matrix_world = mw
    for v in hair.data.vertices:
        q = mw @ v.co
        kloc, knrm, _, kd = kit_surf.find_nearest(q)
        off = (q - kloc).dot(knrm)
        anchor = remap(np.array(kloc))
        loc, nrm, _, _ = surf.find_nearest(anchor)
        p_s = loc + nrm * max(off, MIN_GAP)
        p_r = remap(np.array(q))
        w_ = float(np.clip(1 - (off - 0.006) / 0.02, 0, 1))
        p = p_s * w_ + p_r * (1 - w_)
        if w_ < 1:
            l2, n2, _, _ = surf.find_nearest(p)
            if (p - l2).dot(n2) < MIN_GAP:
                p = l2 + n2 * MIN_GAP
        v.co = mw.inverted() @ p
    for m in hair.modifiers:
        if m.type == 'ARMATURE':
            m.object = arm
    hair.name = f'cabelo_{style}'
    for o in objs:
        if o is not hair:
            bpy.data.objects.remove(o, do_unlink=True)
    print('cabelo', style, len(hair.data.vertices))
bpy.ops.wm.save_as_mainfile(filepath=OUT)
