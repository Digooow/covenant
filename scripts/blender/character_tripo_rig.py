"""Encaixa uma base do Tripo (A-pose, sem rig) no esqueleto do kit (T-pose).

Mede ombro, cotovelo, punho e pernas na malha do Tripo, monta uma armadura
nessa pose, gera pesos por calor e leva a malha para o rest do kit, que as
animações do jogo esperam (elas gravam posição de todos os ossos).

Uso: python character_tripo_rig.py -- <kit_body.glb> <tripo.glb> <saida.glb> [--debug-dir d]
"""
import math
import sys

import bpy  # noqa: I001 (o bpy precisa vir antes do bmesh fora do Blender)
import bmesh
import numpy as np
from mathutils import Matrix, Vector

ARGS = sys.argv[sys.argv.index('--') + 1:]
KIT_PATH, TRIPO_PATH, OUT_PATH = ARGS[:3]
SAMPLES = 400_000
SLICE = 0.004
ARM_INNER_MIN = 0.24


def import_glb(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.data.objects if o not in before]


def surface_samples(obj, count):
    me = obj.data
    me.calc_loop_triangles()
    mw = obj.matrix_world
    verts = np.array([mw @ v.co for v in me.vertices])
    tris = np.array([t.vertices[:] for t in me.loop_triangles])
    a, b, c = verts[tris[:, 0]], verts[tris[:, 1]], verts[tris[:, 2]]
    area = np.linalg.norm(np.cross(b - a, c - a), axis=1)
    rng = np.random.default_rng(7)
    idx = rng.choice(len(tris), count, p=area / area.sum())
    u, v = rng.random(count), rng.random(count)
    flip = u + v > 1
    u[flip], v[flip] = 1 - u[flip], 1 - v[flip]
    return a[idx] + (b[idx] - a[idx]) * u[:, None] + (c[idx] - a[idx]) * v[:, None]


def runs_at(points, z, gap=0.012):
    sl = points[np.abs(points[:, 2] - z) < SLICE]
    if len(sl) < 10:
        return []
    order = np.argsort(sl[:, 0])
    sl = sl[order]
    cuts = np.where(np.diff(sl[:, 0]) > gap)[0]
    return np.split(sl, cuts + 1)


def outer_run(points, z, side, inner_min):
    runs = runs_at(points, z)
    if len(runs) < 2:
        return None
    run = runs[-1] if side > 0 else runs[0]
    inner = run[:, 0].min() if side > 0 else -run[:, 0].max()
    return run if inner > inner_min else None


def point_at(poly, arc, seg, frac):
    t = frac * arc[-1]
    i = min(np.searchsorted(arc, t) - 1, len(seg) - 1)
    return poly[i] + (poly[i + 1] - poly[i]) * (t - arc[i]) / seg[i]


def fit_line(pts):
    c = pts.mean(axis=0)
    _, _, vt = np.linalg.svd(pts - c)
    d = vt[0]
    return c, d


# ---------- kit
bpy.ops.wm.read_factory_settings(use_empty=True)
kit_objs = import_glb(KIT_PATH)
kit = next(o for o in kit_objs if o.type == 'ARMATURE')
kit_meshes = [o for o in kit_objs if o.type == 'MESH' and not o.name.startswith('Icosphere')]
kit_top = max((o.matrix_world @ v.co).z for o in kit_meshes for v in o.data.vertices)
kit_arm_tip = max((o.matrix_world @ v.co).x for o in kit_meshes for v in o.data.vertices)
kit_pts = np.vstack([surface_samples(o, 60_000) for o in kit_meshes])
B = {b.name: b for b in kit.data.bones}


def head(name):
    return Vector(B[name].head_local)


# ---------- tripo
tri_objs = import_glb(TRIPO_PATH)
tri = next(o for o in tri_objs if o.type == 'MESH')
tri.parent = None
for o in tri_objs:
    if o is not tri:
        bpy.data.objects.remove(o, do_unlink=True)
bpy.context.view_layer.objects.active = tri
tri.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
_bm = bmesh.new()
_bm.from_mesh(tri.data)
bmesh.ops.remove_doubles(_bm, verts=_bm.verts, dist=1e-5)
_bm.to_mesh(tri.data)
_bm.free()
P0 = np.array([v.co for v in tri.data.vertices])
height = P0[:, 2].max() - P0[:, 2].min()
scale = kit_top / height
rot = Matrix.Rotation(-math.pi / 2, 4, 'Z')
tri.data.transform(Matrix.Translation((0, 0, 0)) @ rot @ Matrix.Scale(scale, 4))
zmin = min(v.co.z for v in tri.data.vertices)
tri.data.transform(Matrix.Translation((0, 0, -zmin)))
pts = surface_samples(tri, SAMPLES)
# alinhar frente/trás pela pelve e pelo peito
dz = []
for zz in (head('pelvis').z, head('spine_03').z):
    k = kit_pts[np.abs(kit_pts[:, 2] - zz) < SLICE]
    t = pts[np.abs(pts[:, 2] - zz) < SLICE]
    k, t = k[np.abs(k[:, 0]) < 0.12], t[np.abs(t[:, 0]) < 0.12]
    dz.append((k[:, 1].max() + k[:, 1].min()) / 2 - (t[:, 1].max() + t[:, 1].min()) / 2)
dy = float(np.mean(dz))
tri.data.transform(Matrix.Translation((0, dy, 0)))
pts[:, 1] += dy
print('escala', round(scale, 3), 'dy', round(dy, 4))

# ---------- braços
kit_S = head('upperarm_l')
kit_len = kit_arm_tip - kit_S.x
fr_elbow = (head('lowerarm_l').x - kit_S.x) / kit_len
fr_wrist = (head('hand_l').x - kit_S.x) / kit_len
arm_fit = {}
for side, suf in ((1, 'l'), (-1, 'r')):
    centers, arm_runs = [], []
    for z in np.arange(0.4, kit_S.z - 0.08, 0.005):
        run = outer_run(pts, z, side, ARM_INNER_MIN)
        if run is not None:
            centers.append([run[:, 0].mean(), run[:, 1].mean(), z])
            arm_runs.append(run)
    centers = np.array(centers)
    arm_pts = np.vstack(arm_runs)
    S = np.array([kit_S.x * side, kit_S.y, kit_S.z])
    F = arm_pts[np.argmax(np.linalg.norm(arm_pts - S, axis=1))]
    clean = centers[centers[:, 2] < centers[:, 2].max() - 0.06]
    clean = clean[np.argsort(-clean[:, 2])]
    poly = np.vstack([S, clean, F])
    seg = np.linalg.norm(np.diff(poly, axis=0), axis=1)
    arc = np.r_[0, np.cumsum(seg)]

    E, W = point_at(poly, arc, seg, fr_elbow), point_at(poly, arc, seg, fr_wrist)
    arm_fit[suf] = (Vector(S), Vector(E), Vector(W), Vector(F))
    print('braço', suf, 'S', np.round(S, 3), 'E', np.round(E, 3), 'W', np.round(W, 3), 'F', np.round(F, 3))

# ---------- pernas
leg_fit = {}
for side, suf in ((1, 'l'), (-1, 'r')):
    centers = []
    for z in np.arange(0.15, head('thigh_l').z - 0.15, 0.01):
        runs = runs_at(pts, z)
        cand = [r for r in runs if r[:, 0].mean() * side > 0.02]
        if not cand:
            continue
        r = min(cand, key=lambda r: abs(r[:, 0].mean()))
        centers.append([r[:, 0].mean(), r[:, 1].mean(), z])
    centers = np.array(centers)
    leg_fit[suf] = float(np.median(centers[:, 0]))
    print('perna', suf, 'x', round(leg_fit[suf], 3), 'kit', round(head('thigh_' + suf).x, 3))

# ---------- armadura ajustada (rest = pose do Tripo)
bpy.ops.object.select_all(action='DESELECT')
fit = kit.copy()
fit.data = kit.data.copy()
fit.name = 'fit'
bpy.context.scene.collection.objects.link(fit)
for o in kit_meshes:
    bpy.data.objects.remove(o, do_unlink=True)
bpy.context.view_layer.objects.active = fit
bpy.ops.object.mode_set(mode='EDIT')
eb = fit.data.edit_bones
for b in eb:
    b.use_connect = False
    b.inherit_scale = 'NONE'


def subtree(name):
    out = [eb[name]]
    out += list(eb[name].children_recursive)
    return out


for side, suf in ((1, 'l'), (-1, 'r')):
    S, E, W, F = arm_fit[suf]
    kS, kE, kW = (Vector(eb[n + suf].head) for n in ('upperarm_', 'lowerarm_', 'hand_'))
    kF = kW + (kW - kE).normalized() * (kit_arm_tip - head('hand_l').x)
    for (a0, a1, b0, b1), names in (((kS, kE, S, E), ['upperarm_' + suf]),
                                    ((kE, kW, E, W), ['lowerarm_' + suf]),
                                    ((kW, kF, W, F), ['hand_' + suf])):
        R = (a1 - a0).normalized().rotation_difference((b1 - b0).normalized()).to_matrix().to_4x4()
        T = Matrix.Translation(b0) @ R @ Matrix.Scale((b1 - b0).length / (a1 - a0).length, 4) @ Matrix.Translation(-a0)
        moved = [eb[names[0]]]
        if names[0].startswith('hand_'):
            moved += list(eb[names[0]].children_recursive)
        else:
            moved += [c for c in eb[names[0]].children if not c.name.startswith(('lowerarm_', 'hand_'))]
        for bone in moved:
            bone.transform(T, scale=True, roll=True)
    dx = leg_fit[suf] - eb['thigh_' + suf].head.x
    for b in subtree('thigh_' + suf):
        b.transform(Matrix.Translation((dx, 0, 0)), scale=False, roll=False)
for b in eb:
    if 'leaf' in b.name:
        b.use_deform = False
bpy.ops.object.mode_set(mode='OBJECT')

# ---------- pesos por calor
bpy.ops.object.select_all(action='DESELECT')
tri.select_set(True)
fit.select_set(True)
bpy.context.view_layer.objects.active = fit
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
print('grupos', len(tri.vertex_groups), 'com peso', sum(1 for v in tri.data.vertices if any(g.weight>0.01 for g in v.groups)), 'de', len(tri.data.vertices))

# ---------- posar no rest do kit e aplicar
bpy.ops.object.mode_set(mode='POSE')
for pb in fit.pose.bones:
    pb.rotation_mode = 'QUATERNION'
bones_sorted = sorted(fit.pose.bones, key=lambda p: len(p.parent_recursive))
for pb in bones_sorted:
    kb = B[pb.name]
    fb = fit.data.bones[pb.name]
    ratio = kb.length / fb.length if fb.length > 1e-6 else 1.0
    pb.matrix = kb.matrix_local @ Matrix.Diagonal((1, ratio, 1, 1))
    bpy.context.view_layer.update()
bpy.ops.object.mode_set(mode='OBJECT')
bpy.context.view_layer.objects.active = tri
mod = next(m for m in tri.modifiers if m.type == 'ARMATURE')
bpy.ops.object.modifier_apply(modifier=mod.name)
tri.parent = kit
mod = tri.modifiers.new('Armature', 'ARMATURE')
mod.object = kit
bpy.data.objects.remove(fit, do_unlink=True)
for b in kit.data.bones:
    if 'leaf' in b.name:
        b.use_deform = False
tri.name = 'Corpo'
bpy.ops.object.select_all(action='DESELECT')
kit.select_set(True)
tri.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT_PATH, use_selection=True, export_animations=False,
                          export_skins=True, export_yup=True)
print('ok', OUT_PATH)
