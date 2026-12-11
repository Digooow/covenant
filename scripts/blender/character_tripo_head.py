"""Protótipo: encaixes do rosto numa base do Tripo já no esqueleto do kit.

Uso: python tripo_head.py -- <base-rig.glb> <kit_body.glb> <saida.blend> <textura_limpa.png>
"""
import os
import sys

import bpy  # noqa: I001
import bmesh
import cv2
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import character_head_paint as paint
import character_head_shapes as shapes
import character_head_sockets as sockets
import character_head_variants as variants

RIG, KIT, OUT_BLEND, OUT_TEX = sys.argv[sys.argv.index('--') + 1:][:4]
SIDE_OF = {'esq': 1, 'dir': -1}
EYE_OPEN = (0.0150, 0.0072)
EYE_DEPTH = 0.0105
EYE_R = 0.0130

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=RIG)
body = next(o for o in bpy.data.objects if o.name == 'Corpo')
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o is not body:
        bpy.data.objects.remove(o, do_unlink=True)
mat = body.active_material
img = next(n.image for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE')
TW, TH = img.size
tex = np.array(img.pixels[:], dtype=np.float32).reshape(TH, TW, 4)[..., :3]  # linha 0 = v 0

me = body.data
P = np.array([v.co for v in me.vertices])
uvl = me.uv_layers.active.data
vuv = np.zeros((len(P), 2))
cnt = np.zeros(len(P))
for loop in me.loops:
    vuv[loop.vertex_index] += uvl[loop.index].uv
    cnt[loop.vertex_index] += 1
vuv /= np.maximum(cnt, 1)[:, None]


def texel(uv):
    x = np.clip((uv[..., 0] * TW).astype(int), 0, TW - 1)
    y = np.clip((uv[..., 1] * TH).astype(int), 0, TH - 1)
    return tex[y, x]


def raster(values, vertex_ids):
    """Pinta valores por vértice na UV (interpolação baricêntrica)."""
    wanted = set(int(v) for v in vertex_ids)
    img_ = np.zeros((TH, TW, values.shape[1]), np.float32)
    msk = np.zeros((TH, TW), np.uint8)
    for tri in me.loop_triangles:
        vi = list(tri.vertices)
        if not any(v in wanted for v in vi):
            continue
        uv = np.array([uvl[li].uv[:] for li in tri.loops]) * [TW, TH]
        x0, y0 = np.floor(uv.min(0)).astype(int)
        x1, y1 = np.ceil(uv.max(0)).astype(int)
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        pp = np.stack([xs.ravel() + 0.5, ys.ravel() + 0.5], 1)
        m_ = np.array([[uv[1, 0] - uv[0, 0], uv[2, 0] - uv[0, 0]], [uv[1, 1] - uv[0, 1], uv[2, 1] - uv[0, 1]]])
        if abs(np.linalg.det(m_)) < 1e-9:
            continue
        bc = np.linalg.solve(m_, (pp - uv[0]).T).T
        w0 = 1 - bc.sum(1)
        inside = (bc[:, 0] >= -0.02) & (bc[:, 1] >= -0.02) & (w0 >= -0.02)
        px_, py_ = xs.ravel()[inside].clip(0, TW - 1), ys.ravel()[inside].clip(0, TH - 1)
        img_[py_, px_] = w0[inside, None] * values[vi[0]] + bc[inside, :1] * values[vi[1]] + bc[inside, 1:] * values[vi[2]]
        msk[py_, px_] = 255
    return img_, msk


me.calc_loop_triangles()
col = texel(vuv)
bright = col.mean(1)
hd = P[:, 2] > P[:, 2].max() - 0.34

# ---------- marcos do rosto
front = hd & (np.abs(P[:, 0]) < 0.015)
nose = P[front][np.argmin(P[front][:, 1])]
dark = hd & (bright < 0.25) & (P[:, 2] > nose[2] + 0.02) & (P[:, 2] < nose[2] + 0.055) & (P[:, 1] < nose[1] + 0.07) & (np.abs(P[:, 0]) > 0.01)
eyes = [P[dark & (P[:, 0] * s > 0)].mean(0) for s in (1, -1)]
eye = Vector(((eyes[0][0] - eyes[1][0]) / 2, (eyes[0][1] + eyes[1][1]) / 2, (eyes[0][2] + eyes[1][2]) / 2))
red = hd & (col[:, 0] - col[:, 1] > 0.25) & (P[:, 2] < nose[2] - 0.012) & (np.abs(P[:, 0]) < 0.03) & (P[:, 1] < nose[1] + 0.05)
lip = P[red].mean(0)
ear = []
for s in (1, -1):
    q = P[hd & (P[:, 0] * s > 0.074) & (P[:, 2] > nose[2] - 0.045) & (P[:, 2] < nose[2] + 0.085)]
    ear.append((q.min(0), q.max(0)))
lo, hi = ear[0]
print('olho', eye, 'nariz', nose.round(3), 'boca', lip.round(3), 'orelha', lo.round(3), hi.round(3))

eye_r = (0.026, 0.05, 0.018)
frame = sockets.HeadFrame(eye, 0.016)
frame.sockets = {
    'nariz': (Vector((0, nose[1] + 0.028, nose[2] + 0.008)), Vector((0.024, 0.045, 0.030))),
    'boca': (Vector((0, lip[1] + 0.012, lip[2])), Vector((0.040, 0.045, 0.021))),
    'olho_esq': (Vector((eye.x, eye.y, eye.z)), Vector(eye_r)),
    'olho_dir': (Vector((-eye.x, eye.y, eye.z)), Vector(eye_r)),
    'orelha_esq': (Vector((hi[0], (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2)),
                   Vector((hi[0] - lo[0] + 0.01, (hi[1] - lo[1]) / 2 + 0.008, (hi[2] - lo[2]) / 2 + 0.008))),
}
c, r = frame.sockets['orelha_esq']
frame.sockets['orelha_dir'] = (Vector((-c.x, c.y, c.z)), r)


# ---------- textura: lado claro demais -> copia o lado bom espelhado (texel a texel)
from mathutils.bvhtree import BVHTree
from mathutils.geometry import barycentric_transform
tris_all = [tuple(t.vertices) for t in me.loop_triangles]
tri_loops = [tuple(t.loops) for t in me.loop_triangles]
bvh = BVHTree.FromPolygons([Vector(p) for p in P], tris_all)
src_tex = tex.copy()


def sat_of(c):
    mx_ = c.max(-1)
    return (mx_ - c.min(-1)) / np.maximum(mx_, 1e-3)


mirrored = 0
for ti, (vi, li) in enumerate(zip(tris_all, tri_loops)):
    ps = P[list(vi)]
    if abs(ps[:, 0].mean()) < 0.004:
        continue
    uv = np.array([uvl[k].uv[:] for k in li]) * [TW, TH]
    x0, y0 = np.floor(uv.min(0)).astype(int)
    x1, y1 = np.ceil(uv.max(0)).astype(int)
    xs, ys = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
    pp = np.stack([xs.ravel() + 0.5, ys.ravel() + 0.5], 1)
    m_ = np.array([[uv[1, 0] - uv[0, 0], uv[2, 0] - uv[0, 0]], [uv[1, 1] - uv[0, 1], uv[2, 1] - uv[0, 1]]])
    if abs(np.linalg.det(m_)) < 1e-9:
        continue
    bc = np.linalg.solve(m_, (pp - uv[0]).T).T
    w0 = 1 - bc.sum(1)
    inside = (bc[:, 0] >= -0.03) & (bc[:, 1] >= -0.03) & (w0 >= -0.03)
    if not inside.any():
        continue
    px_, py_ = xs.ravel()[inside].clip(0, TW - 1), ys.ravel()[inside].clip(0, TH - 1)
    pos = w0[inside, None] * ps[0] + bc[inside, :1] * ps[1] + bc[inside, 1:] * ps[2]
    mir = pos * [-1, 1, 1]
    out = np.zeros((len(pos), 3), np.float32)
    ok = np.zeros(len(pos), bool)
    for k, q in enumerate(mir):
        loc, _, fi, dist = bvh.find_nearest(Vector(q), 0.01)
        if loc is None:
            continue
        a, b, c = (Vector(P[i]) for i in tris_all[fi])
        ua, ub, uc = (Vector((*uvl[j].uv, 0)) for j in tri_loops[fi])
        u_ = barycentric_transform(loc, a, b, c, ua, ub, uc)
        out[k] = texel(np.array([u_.x, u_.y]))
        ok[k] = True
    here = src_tex[py_, px_]
    gain = np.clip((sat_of(out) - sat_of(here)) / 0.12, 0, 1)
    gain *= np.clip((np.abs(pos[:, 0]) - 0.004) / 0.012, 0, 1) * ok
    gain *= (np.abs(out.mean(1) - here.mean(1)) < 0.45)
    tex[py_, px_] = here + gain[:, None] * (out - here)
    mirrored += int((gain > 0.5).sum())
col = texel(vuv)
print('texels espelhados', mirrored)

# ---------- olhos pintados: medir a abertura numa vista de frente da textura
def bake_front(cx, cz, A, B, w, h):
    img_ = np.zeros((h, w, 3), np.float32)
    for j in range(h):
        for i in range(w):
            x = cx - A + (i + 0.5) / w * 2 * A
            z = cz - B + (j + 0.5) / h * 2 * B
            hit = bvh.ray_cast(Vector((x, -0.5, z)), Vector((0, 1, 0)))
            if hit[0] is None:
                continue
            a, b, c = (Vector(P[k]) for k in tris_all[hit[2]])
            ua, ub, uc = (Vector((*uvl[k].uv, 0)) for k in tri_loops[hit[2]])
            u_ = barycentric_transform(hit[0], a, b, c, ua, ub, uc)
            img_[j, i] = texel(np.array([u_.x, u_.y]))
    return img_


EYE_FIT = {}
SA, SB, SW, SH = 0.026, 0.020, 208, 160
for label, side in SIDE_OF.items():
    big = bake_front(eye.x * side, eye.z, SA, SB, SW, SH)
    lum = big.mean(2)
    scl = (lum > 0.55) & (sat_of(big) < 0.28)
    n_, lab_, stats_, _ = cv2.connectedComponentsWithStats(scl.astype(np.uint8), connectivity=8)
    keep_ = [k for k in range(1, n_) if stats_[k, cv2.CC_STAT_AREA] > 15]
    scl = np.isin(lab_, keep_)
    yy_, xx_ = np.mgrid[0:SH, 0:SW]
    xm_all = eye.x * side - SA + (xx_ + 0.5) / SW * 2 * SA
    zm_all = eye.z - SB + (yy_ + 0.5) / SH * 2 * SB
    near = np.hypot(xm_all - eye.x * side, zm_all - eye.z) < 0.022
    scl &= near
    x0, x1 = np.percentile(xm_all[scl], [1, 99])
    sz0, sz1 = np.percentile(zm_all[scl], [1, 99])
    core = (lum < 0.25) & (xm_all > x0) & (xm_all < x1) & (zm_all > sz0 - 0.003) & (zm_all < sz1 + 0.003)
    zz = zm_all[scl | core]
    z0, z1 = np.percentile(zz, [1, 99])
    EYE_FIT[label] = [np.array([(x0 + x1) / 2, eye.y, (z0 + z1) / 2]), (x1 - x0) / 2 + 0.0008, (z1 - z0) / 2 + 0.0008]
    print('abertura pintada', label, np.round(EYE_FIT[label][0], 4), round(EYE_FIT[label][1], 4), round(EYE_FIT[label][2], 4))
best_ = max(EYE_FIT, key=lambda k: EYE_FIT[k][1])
cx_ = abs(EYE_FIT[best_][0][0])
cz_ = EYE_FIT[best_][0][2]
EA, EB = EYE_FIT[best_][1], EYE_FIT[best_][2]
EYE_FIT = {lb: (np.array([cx_ * sd, eye.y, cz_]), EA, EB) for lb, sd in SIDE_OF.items()}
print('olho', round(cx_, 4), round(cz_, 4), round(EA, 4), round(EB, 4))

TILE_W, TILE_H = 192, 120
IRIS = {
    'castanho': (0.36, 0.20, 0.10), 'mel': (0.60, 0.40, 0.14), 'verde': (0.22, 0.46, 0.22),
    'musgo': (0.33, 0.40, 0.20), 'azul': (0.20, 0.42, 0.72), 'cinza': (0.46, 0.50, 0.55),
    'violeta': (0.46, 0.28, 0.62), 'rubi': (0.62, 0.12, 0.14),
    'serpente': (0.85, 0.70, 0.10), 'demonio': (0.85, 0.08, 0.05), 'cego': None, 'abismo': None,
}
SLIT = {'serpente', 'demonio'}
IRIS_R = 0.0062


def bake_eye_tile(label):
    oc, A, B = EYE_FIT[label]
    return bake_front(oc[0], oc[2], A, B, TILE_W, TILE_H)


def iris_center(tile):
    h, w = tile.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    mx_ = (xx + 0.5) / w * 2 * EA - EA
    mz_ = (yy + 0.5) / h * 2 * EB - EB
    m = (tile.mean(2) < 0.30) & (np.hypot(mx_, mz_) < 0.009)
    return (float(mx_[m].mean()), float(mz_[m].mean())) if m.sum() > 3 else (0.0, 0.0)


ANIME_SX, ANIME_SZ = 1.18, 1.65


def paint_eye(name, center, ss=2):
    """Olho estilo anime: íris grande e oval, pupila alta, dois brilhos, linha de cílios."""
    w, h = TILE_W * ss, TILE_H * ss
    yy, xx = np.mgrid[0:h, 0:w]
    ex = ((xx + 0.5) / w * 2 - 1)
    ez = ((yy + 0.5) / h * 2 - 1)
    cx = center[0] / EA
    cz = -0.05
    # no 3D a cena é esticada (ANIME_SX, ANIME_SZ); desenho em coordenadas do 3D
    X = (ex - cx) * EA * ANIME_SX
    Z = (ez - cz) * EB * ANIME_SZ
    RZ = EB * ANIME_SZ * 0.86
    RX = RZ * 0.80
    q = np.hypot(X / RX, Z / RZ)
    ang = np.arctan2(Z, X)
    out = np.zeros((h, w, 3), np.float32)
    out[:] = [0.96, 0.95, 0.94]
    out *= (1 - 0.12 * np.clip(np.abs(ex), 0, 1) ** 2)[..., None]
    if name == 'abismo':
        out[:] = 0.02
    elif name == 'cego':
        ir = q < 1
        out[ir] = np.array([0.82, 0.86, 0.90]) * (0.9 + 0.1 * np.cos(ang[ir] * 13))[:, None]
    else:
        tgt = np.array(IRIS[name])
        ir = q < 1
        t = q[ir]
        vert = np.clip((Z[ir] / RZ + 1) / 2, 0, 1)
        shade = 0.45 + 0.85 * (1 - vert)
        streak = 0.9 + 0.1 * np.sin(ang[ir] * 21)
        base = tgt * shade[:, None] * streak[:, None]
        base = np.where((t > 0.86)[:, None], base * 0.35, base)
        out[ir] = np.clip(base, 0, 1)
        if name in SLIT:
            pup = (np.abs(X) < RX * 0.16 * np.sqrt(np.clip(1 - (Z / (RZ * 0.85)) ** 2, 0, 1))) & ir
        else:
            pup = np.hypot(X / (RX * 0.42), (Z - RZ * 0.05) / (RZ * 0.50)) < 1
        out[pup] = np.array(IRIS[name]) * 0.12
    # sombra da pálpebra de cima e linha de cílios
    lid = np.clip((ez - 0.15) / 0.75, 0, 1)
    out *= (1 - 0.40 * lid)[..., None]
    rim = np.hypot(ex, ez)
    lash = (rim > 0.80) & (ez > -0.10)
    out[lash] = out[lash] * 0.15 + np.array([0.05, 0.03, 0.03]) * 0.85
    hl1 = np.hypot((X + RX * 0.35) / (RX * 0.28), (Z - RZ * 0.40) / (RZ * 0.22)) < 1
    hl2 = np.hypot((X - RX * 0.38) / (RX * 0.12), (Z + RZ * 0.42) / (RZ * 0.10)) < 1
    for m_ in (hl1, hl2):
        out[m_] = out[m_] * 0.1 + 0.95
    return cv2.resize(out, (TILE_W, TILE_H), interpolation=cv2.INTER_AREA)


def enlarge_eye(part, label):
    """Abre o olho no formato anime: estica a abertura, some até a borda do encaixe."""
    oc, A, B = EYE_FIT[label]
    c = np.array([oc[0], oc[2] - B * 0.15])
    for v in part.verts:
        e = np.hypot((v.co.x - oc[0]) / A, (v.co.z - oc[2]) / B)
        w_ = 1.0 if e <= 1.0 else float(np.clip(1 - (e - 1.0) / 0.7, 0, 1))
        w_ = w_ * w_ * (3 - 2 * w_)
        v.co.x = c[0] + (v.co.x - c[0]) * (1 + (ANIME_SX - 1) * w_)
        v.co.z = c[1] + (v.co.z - c[1]) * (1 + (ANIME_SZ - 1) * w_)
        v.co.y -= 0.0012 * w_


eye_tiles = {lb: bake_eye_tile(lb) for lb in SIDE_OF}
names = list(IRIS)
centers = {lb: iris_center(eye_tiles[lb]) for lb in SIDE_OF}
print('centro da íris', centers)
atlas_e = np.concatenate([np.concatenate([paint_eye(n, centers[lb]) for n in names], axis=1) for lb in SIDE_OF], axis=0)
eye_png = os.path.splitext(OUT_TEX)[0] + '-olhos.png'
cv2.imwrite(eye_png, cv2.cvtColor((np.clip(atlas_e, 0, 1) * 255 + 0.5).astype(np.uint8)[::-1], cv2.COLOR_RGB2BGR))
eye_mat = bpy.data.materials.new('olhos')
eye_mat.use_nodes = True
tn = eye_mat.node_tree.nodes.new('ShaderNodeTexImage')
tn.image = bpy.data.images.load(eye_png)
eye_mat.node_tree.links.new(tn.outputs[0], eye_mat.node_tree.nodes['Principled BSDF'].inputs[0])
eye_mat.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.35
print('atlas de olhos', atlas_e.shape, names)

clean = (np.clip(tex, 0, 1) * 255 + 0.5).astype(np.uint8)
cv2.imwrite(OUT_TEX, cv2.cvtColor(clean[::-1], cv2.COLOR_RGB2BGR))
next(n for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE').image = bpy.data.images.load(OUT_TEX)

# ---------- cortar encaixes
head = sockets.extract_head(body)
regions = sockets.assign_regions(head, frame)
sockets.smooth_socket_borders(head, regions)
parts = sockets.split_head(head, regions)


def to_object(name, part, materials=(None,)):
    mesh = bpy.data.meshes.new(name)
    part.to_mesh(mesh)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = arm
    obj.modifiers.new('Armature', 'ARMATURE').object = arm
    for g in body.vertex_groups:
        obj.vertex_groups.new(name=g.name)
    mesh.materials.append(mat)
    if len(part.faces) and any(f.material_index for f in part.faces):
        mesh.materials.append(eye_mat)
    for p in mesh.polygons:
        p.use_smooth = True
    return obj


def bind_head(obj):
    g = obj.vertex_groups.get('Head') or obj.vertex_groups.new(name='Head')
    g.add(list(range(len(obj.data.vertices))), 1.0, 'REPLACE')


def densify_eye(part, label, rounds=3):
    """Malha do olho fica densa (bordas do encaixe intactas) para a abertura sair lisa."""
    oc, A, B = EYE_FIT[label]
    for _ in range(rounds):
        edges = [e for e in part.edges if not e.is_boundary and any(
            ((v.co.x - oc[0]) / A) ** 2 + ((v.co.z - oc[2]) / B) ** 2 < 2.2 for v in e.verts)]
        if not edges:
            return
        bmesh.ops.subdivide_edges(part, edges=edges, cuts=1, use_grid_fill=True)
        bmesh.ops.triangulate(part, faces=[f for f in part.faces if len(f.verts) > 4])


def eye_uvs(part, label):
    """Faces do olho pintado passam para o atlas de olhos (íris trocável)."""
    oc, A, B = EYE_FIT[label]
    row = list(SIDE_OF).index(label)
    uvp = part.loops.layers.uv.active
    moved = 0
    for f in part.faces:
        p = f.calc_center_median()
        if ((p.x - oc[0]) / A) ** 2 + ((p.z - oc[2]) / B) ** 2 >= 1.0:
            continue
        f.material_index = 1
        for lp in f.loops:
            u = (lp.vert.co.x - (oc[0] - A)) / (2 * A)
            v = (lp.vert.co.z - (oc[2] - B)) / (2 * B)
            u, v = min(max(u, 0.01), 0.99), min(max(v, 0.01), 0.99)
            lp[uvp].uv = (u / len(IRIS), (row + v) / 2)
        moved += 1
    return moved


built = [to_object('cabeca', parts['cabeca'])]
forehead = [lp for f in parts['cabeca'].faces for lp in f.loops
            if f.calc_center_median().z > eye.z + 0.05 and f.calc_center_median().y < -0.06]
skin_uv = tuple(forehead[0][parts['cabeca'].loops.layers.uv.active].uv)
STRENGTH = {'': 0.45, '_medonho': 1.0}
NORMAL_EARS = {'humana', 'pequena', 'grande', 'elfo'}

for socket in sockets.SOCKETS:
    border = sockets.ordered_loop(sockets.faces_of(regions, socket))
    bpos, bfaces = sockets.blank_patch(border)
    m = bpy.data.meshes.new('vazio_' + socket)
    m.from_pydata([tuple(p) for p in bpos], [], bfaces)
    m.uv_layers.new()
    for d in m.uv_layers[0].data:
        d.uv = skin_uv
    blank = bpy.data.objects.new('vazio_' + socket, m)
    bpy.context.scene.collection.objects.link(blank)
    blank.parent = arm
    blank.modifiers.new('Armature', 'ARMATURE').object = arm
    m.materials.append(mat)
    bind_head(blank)
    built.append(blank)
    part = parts[socket]
    kind, _, side_label = socket.partition('_')
    if kind == 'olho':
        densify_eye(part, side_label)
        print(socket, 'faces no atlas de olhos', eye_uvs(part, side_label))
        enlarge_eye(part, side_label)
    part.verts.index_update()
    positions = np.array([tuple(v.co) for v in part.verts])
    pf = variants.PieceFrame(positions, bpos, bfaces, [tuple(v.co) for v in border], SIDE_OF.get(side_label, 1))
    if kind == 'orelha':
        lift = np.linalg.norm(pf.points - pf.surface, axis=1)
        w_ = np.clip(lift / 0.006, 0, 1)
        pf.weight = w_ * w_ * (3 - 2 * w_)
    first = True
    for variant, deform in variants.VARIANTS[kind].items():
        full = deform(pf)
        for tag, k in STRENGTH.items():
            if first and tag:
                continue
            if kind == 'orelha' and not tag and variant not in NORMAL_EARS:
                continue
            moved = positions + (full - positions) * (0.0 if first else k)
            copy = part.copy()
            copy.verts.ensure_lookup_table()
            for v, p in zip(copy.verts, moved):
                v.co = Vector(p)
            suffix = f'_{side_label}' if side_label else ''
            obj = to_object(f'{kind}_{variant}{tag}{suffix}', copy)
            bind_head(obj)
            built.append(obj)
        first = False

field = shapes.FaceField(eye)
for obj in built:
    shapes.write_face_shapes(obj, field)

# corpo sem cabeça
bm = bmesh.new()
bm.from_mesh(me)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
dl = bm.verts.layers.deform.active
idx = [body.vertex_groups[n].index for n in sockets.HEAD_BONES]
keep = {v for v in bm.verts if sum(v[dl].get(i, 0.0) for i in idx) > sockets.HEAD_WEIGHT}
bmesh.ops.delete(bm, geom=[f for f in bm.faces if all(v in keep for v in f.verts)], context='FACES')
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
bm.to_mesh(me)
bm.free()
print('pecas', len(built), sorted(o.name for o in built if not o.name.endswith('_dir'))[:80])
bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
