"""Protótipo: encaixes do rosto numa base do Tripo já no esqueleto do kit.

Uso: python character_tripo_head.py -- <base-rig.glb> <kit_body.glb> <saida.blend> <textura_limpa.png>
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

# ---------- textura: tirar a luz assada (um lado do rosto veio claro demais)
from mathutils.kdtree import KDTree
gi = [body.vertex_groups[n].index for n in ('Head', 'neck_01')]
wreg = np.array([sum(g.weight for g in v.groups if g.group in gi) for v in me.vertices])
# 1) texels pálidos (luz estourada): recolore com a cor da pele, mantendo o detalhe
regmask = np.zeros((TH, TW), np.uint8)
me.calc_loop_triangles()
for tri in me.loop_triangles:
    if min(wreg[v] for v in tri.vertices) > 0.3:
        poly = np.array([uvl[li].uv[:] for li in tri.loops]) * [TW, TH]
        cv2.fillPoly(regmask, [poly.astype(np.int32)], 255)
regmask = cv2.dilate(regmask, np.ones((5, 5), np.uint8))
skin_sat = np.median([(c.max() - c.min()) / max(c.max(), 1e-3) for c in col[wreg > 0.5]])
skin_col = np.median(col[(wreg > 0.5)], axis=0)
mx = tex.max(2)
sat = (mx - tex.min(2)) / np.maximum(mx, 1e-3)
lum = tex.mean(2)
pale = np.clip((skin_sat - sat) / (skin_sat * 0.5), 0, 1) * np.clip((lum - 0.45) / 0.15, 0, 1)
pale *= regmask / 255.0
pale = cv2.GaussianBlur(pale.astype(np.float32), (9, 9), 0)
lsm = cv2.GaussianBlur(lum.astype(np.float32), (31, 31), 0)
detail = np.clip(lum / np.maximum(lsm, 1e-3), 0.7, 1.3)
recol = np.clip(skin_col[None, None] * detail[..., None], 0, 1)
tex = tex + pale[..., None] * (recol - tex)
col = texel(vuv)
print('texels pálidos', int((pale > 0.5).sum()))
reg = np.where(wreg > 0.05)[0]
kd = KDTree(len(reg))
for k_, i in enumerate(reg):
    kd.insert(P[i], k_)
kd.balance()
smooth = np.zeros((len(P), 3))
for i in reg:
    near = [reg[j] for _, j, _ in kd.find_range(P[i], 0.03)]
    smooth[i] = np.median(col[near], axis=0)
target = np.median(col[reg], axis=0)
delta = np.zeros((len(P), 3))
delta[reg] = (target - smooth[reg]) * np.clip(wreg[reg] / 0.5, 0, 1)[:, None]
dimg, dmask = raster(delta, reg)
for _ in range(4):
    grown = cv2.dilate(dimg, np.ones((3, 3), np.uint8))
    shrunk = cv2.erode(dimg, np.ones((3, 3), np.uint8))
    fill = np.where(np.abs(grown) > np.abs(shrunk), grown, shrunk)
    dimg = np.where((dmask > 0)[..., None], dimg, fill)
    dmask = cv2.dilate(dmask, np.ones((3, 3), np.uint8))
tex = np.clip(tex + dimg, 0, 1)
col = texel(vuv)
print('luz assada corrigida, alvo', target.round(3))

# ---------- textura: tirar sobrancelhas pintadas (preenche com a pele vizinha, em 3D)
skin_ref = np.median(col[hd & (P[:, 2] > eye.z + 0.04) & (P[:, 1] < -0.05) & (np.abs(P[:, 0]) < 0.04)], axis=0)
zone = hd & (P[:, 2] > eye.z + 0.006) & (P[:, 2] < eye.z + 0.045) & (np.abs(P[:, 0]) > 0.004) \
    & (np.abs(P[:, 0]) < 0.085) & (P[:, 1] < eye.y + 0.03)
browv = zone & (col.mean(1) < skin_ref.mean() * 0.80)
brow_pts = P[browv]
BROW_Z = float(np.median(brow_pts[:, 2]) - eye.z) if len(brow_pts) else 0.018
BROW_X1 = float(np.percentile(np.abs(brow_pts[:, 0]), 97)) if len(brow_pts) else eye.x + 0.026
print('sobrancelha pintada: z', round(BROW_Z, 4), 'x fim', round(BROW_X1, 4), 'vertices', int(browv.sum()))
fillv = col.copy()
good = np.where(zone & ~browv | (hd & ~zone))[0]
kd2 = KDTree(len(good))
for k_, i in enumerate(good):
    kd2.insert(P[i], k_)
kd2.balance()
for i in np.where(zone)[0]:
    near = [good[j] for _, j, _ in kd2.find_n(P[i], 12)]
    fillv[i] = np.median(col[near], axis=0)
# olho pintado: medir a abertura e limpar a íris pintada que sobra nas pálpebras
EYE_FIT = {}
eye_ring = np.zeros(len(P), bool)
for label, side in SIDE_OF.items():
    ec = np.array([eye.x * side, eye.y, eye.z])
    sel = hd & (((P[:, 0] - ec[0]) / 0.018) ** 2 + ((P[:, 2] - ec[2]) / 0.010) ** 2 < 1) \
        & (np.linalg.norm(col - skin_ref, axis=1) > 0.20) & (P[:, 1] < ec[1] + 0.02)
    pa = P[sel]
    lo_, hi_ = np.percentile(pa, 2, axis=0), np.percentile(pa, 98, axis=0)
    oc = (lo_ + hi_) / 2
    oc[1] = pa[:, 1].mean()
    A = float(np.clip((hi_[0] - lo_[0]) / 2 + 0.0015, 0.012, 0.018))
    Bz = float(np.clip((hi_[2] - lo_[2]) / 2 + 0.0012, 0.0068, 0.0105))
    EYE_FIT[label] = (oc, A, Bz)
    e_ = ((P[:, 0] - oc[0]) / A) ** 2 + ((P[:, 2] - oc[2]) / Bz) ** 2
    eye_ring |= hd & (e_ > 0.8) & (e_ < 3.0) & (P[:, 1] < oc[1] + 0.02)
ocs = [EYE_FIT['esq'], EYE_FIT['dir']]
m_oc = np.array([(ocs[0][0][0] - ocs[1][0][0]) / 2, (ocs[0][0][1] + ocs[1][0][1]) / 2, (ocs[0][0][2] + ocs[1][0][2]) / 2])
m_a, m_b = (ocs[0][1] + ocs[1][1]) / 2, (ocs[0][2] + ocs[1][2]) / 2
m_oc[2] -= 0.0015
m_b += 0.0015
EYE_FIT = {lb: (m_oc * [sd, 1, 1], m_a, m_b) for lb, sd in SIDE_OF.items()}
iris_left = eye_ring & (np.linalg.norm(col - skin_ref, axis=1) > 0.15) & (col.mean(1) > 0.18)
zone = zone | eye_ring
good = np.where((hd & ~zone) | (zone & ~browv & ~iris_left))[0]
kd2 = KDTree(len(good))
for k_, i in enumerate(good):
    kd2.insert(P[i], k_)
kd2.balance()
for i in np.where(iris_left)[0]:
    near = [good[j] for _, j, _ in kd2.find_n(P[i], 12)]
    fillv[i] = np.median(col[near], axis=0)
print('olho pintado', {k: (np.round(v[0], 4).tolist(), round(v[1], 4), round(v[2], 4)) for k, v in EYE_FIT.items()}, 'limpos', int(iris_left.sum()))
fimg, fmask = raster(fillv, np.where(zone)[0])
dark_tex = ((tex.mean(2) < skin_ref.mean() * 0.88) | (np.linalg.norm(tex - skin_ref, axis=2) > 0.15)).astype(np.float32)
soft = cv2.GaussianBlur(cv2.dilate(dark_tex * (fmask > 0), np.ones((3, 3), np.uint8)), (5, 5), 0)
soft = np.clip(soft * 1.5, 0, 1) * (fmask > 0)
tex = tex + soft[..., None] * (fimg - tex)
clean = (np.clip(tex, 0, 1) * 255 + 0.5).astype(np.uint8)
cv2.imwrite(OUT_TEX, cv2.cvtColor(clean[::-1], cv2.COLOR_RGB2BGR))
clean_img = bpy.data.images.load(OUT_TEX)
next(n for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE').image = clean_img

# ---------- cortar encaixes
head = sockets.extract_head(body)
regions = sockets.assign_regions(head, frame)
sockets.smooth_socket_borders(head, regions)
parts = sockets.split_head(head, regions)
uv_layer = head.loops.layers.uv.active
skin_uv = None


def to_object(name, part):
    mesh = bpy.data.meshes.new(name)
    part.to_mesh(mesh)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = arm
    obj.modifiers.new('Armature', 'ARMATURE').object = arm
    for g in body.vertex_groups:
        obj.vertex_groups.new(name=g.name)
    mesh.materials.append(mat)
    for p in mesh.polygons:
        p.use_smooth = True
    return obj


def onto_ball(p, c):
    """Leva a borda da pálpebra para trás (+y) até encostar no globo."""
    r = EYE_R * 1.04
    d = p - c
    disc = r * r - d[0] ** 2 - d[2] ** 2
    if disc > 0:
        return np.array([p[0], c[1] - np.sqrt(disc), p[2]]) if c[1] - np.sqrt(disc) > p[1] else p + [0, 0.0015, 0]
    q = p + np.array([0, 0.004, 0])
    return c + (q - c) / np.linalg.norm(q - c) * r


def bind_head(obj):
    g = obj.vertex_groups.get('Head') or obj.vertex_groups.new(name='Head')
    g.add(list(range(len(obj.data.vertices))), 1.0, 'REPLACE')


built = [to_object('cabeca', parts['cabeca'])]
opening = {}
wall_ids = {}
forehead = [lp for f in parts['cabeca'].faces for lp in f.loops
            if f.calc_center_median().z > eye.z + 0.05 and f.calc_center_median().y < -0.06]
skin_uv = tuple(forehead[0][parts['cabeca'].loops.layers.uv.active].uv)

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
        # abre o olho: elipse limpa no centro do olho pintado, borda alisada e
        # pálpebra com espessura para dentro (o globo de verdade fica atrás)
        oc, A, Bz = EYE_FIT[side_label]
        def ell(p):
            return ((p[0] - oc[0]) / A) ** 2 + ((p[2] - oc[2]) / Bz) ** 2
        doomed = [f for f in part.faces if ell(f.calc_center_median()) < 1.0]
        bmesh.ops.delete(part, geom=doomed, context='FACES')
        bmesh.ops.delete(part, geom=[v for v in part.verts if not v.link_faces], context='VERTS')
        rim = [v for v in part.verts if v.is_boundary and ell(v.co) < 2.0]
        for v in rim:
            ang_ = np.arctan2((v.co.z - oc[2]) / Bz, (v.co.x - oc[0]) / A)
            v.co.x = oc[0] + A * np.cos(ang_)
            v.co.z = oc[2] + Bz * np.sin(ang_)
        rim_edges = [e for e in part.edges if e.is_boundary and all(v in rim for v in e.verts)]
        ext = bmesh.ops.extrude_edge_only(part, edges=rim_edges)
        newv = [g for g in ext['geom'] if isinstance(g, bmesh.types.BMVert)]
        eyeball_c = Vector((oc[0], oc[1] + EYE_DEPTH, oc[2]))
        for v in newv:
            v.co = Vector(onto_ball(np.array(v.co), np.array(eyeball_c)))
        wall_ids[socket] = newv
        opening[side_label] = oc
        print(socket, 'abertura', np.round(oc, 4), round(A, 4), round(Bz, 4), 'apagadas', len(doomed), 'borda', len(rim))
    part.verts.index_update()
    wall = [v.index for v in wall_ids.get(socket, [])]
    positions = np.array([tuple(v.co) for v in part.verts])
    pf = variants.PieceFrame(positions, bpos, bfaces, [tuple(v.co) for v in border], SIDE_OF.get(side_label, 1))
    if kind == 'orelha':
        lift = np.linalg.norm(pf.points - pf.surface, axis=1)
        w_ = np.clip(lift / 0.006, 0, 1)
        pf.weight = w_ * w_ * (3 - 2 * w_)
    for variant, deform in variants.VARIANTS[kind].items():
        moved = deform(pf)
        if wall:
            ecn = np.array([opening[side_label][0], opening[side_label][1] + EYE_DEPTH, opening[side_label][2]])
            moved[wall] = [onto_ball(p, ecn) for p in moved[wall]]
        copy = part.copy()
        copy.verts.ensure_lookup_table()
        for v, p in zip(copy.verts, moved):
            v.co = Vector(p)
        suffix = f'_{side_label}' if side_label else ''
        obj = to_object(f'{kind}_{variant}{suffix}', copy)
        bind_head(obj)
        built.append(obj)

# globos oculares: textura própria com 8 cores de íris lado a lado
from mathutils.bvhtree import BVHTree
EYE_COLORS = [(0.36, 0.22, 0.12), (0.62, 0.42, 0.16), (0.25, 0.48, 0.25), (0.33, 0.40, 0.22),
              (0.22, 0.42, 0.70), (0.45, 0.50, 0.55), (0.48, 0.30, 0.62), (0.62, 0.14, 0.16)]
T = 128
yy, xx = np.mgrid[0:T, 0:T]
rr = np.hypot(xx - T / 2 + 0.5, yy - T / 2 + 0.5) / (T / 2)
ang = np.arctan2(yy - T / 2, xx - T / 2)
IRIS, PUPIL = 0.50, 0.20
tiles = []
for c in EYE_COLORS:
    t = np.zeros((T, T, 3))
    sclera = np.array([0.93, 0.91, 0.88]) * (1 - 0.25 * np.clip((rr - 0.5) / 0.5, 0, 1))[..., None]
    streak = 0.85 + 0.15 * np.sin(ang * 23 + rr * 9)
    iris = np.array(c)[None, None] * (0.55 + 0.6 * (rr / IRIS))[..., None] * streak[..., None]
    iris = np.where((rr > IRIS * 0.82)[..., None], iris * 0.55, iris)
    t[:] = sclera
    t = np.where((rr < IRIS)[..., None], iris, t)
    t = np.where((rr < PUPIL)[..., None], 0.03, t)
    hl = np.hypot(xx - T * 0.40, yy - T * 0.60) < T * 0.05
    t[hl] = 1.0
    tiles.append(t)
eye_tex = np.concatenate(tiles, axis=1)
eye_png = os.path.splitext(OUT_TEX)[0] + '-olhos.png'
cv2.imwrite(eye_png, cv2.cvtColor((np.clip(eye_tex, 0, 1) * 255).astype(np.uint8)[::-1], cv2.COLOR_RGB2BGR))
eye_mat = bpy.data.materials.new('olhos')
eye_mat.use_nodes = True
tn = eye_mat.node_tree.nodes.new('ShaderNodeTexImage')
tn.image = bpy.data.images.load(eye_png)
bsdf = eye_mat.node_tree.nodes['Principled BSDF']
eye_mat.node_tree.links.new(tn.outputs[0], bsdf.inputs[0])
bsdf.inputs['Roughness'].default_value = 0.25
for label, side in SIDE_OF.items():
    oc = opening.get(label, np.array([eye.x * side, eye.y, eye.z]))
    center = Vector((oc[0], oc[1] + EYE_DEPTH, oc[2]))
    sb = bmesh.new()
    bmesh.ops.create_uvsphere(sb, u_segments=24, v_segments=16, radius=EYE_R)
    bmesh.ops.translate(sb, verts=sb.verts, vec=center)
    fwd = Vector((0.12 * side, -1, 0)).normalized()
    up = Vector((0, 0, 1))
    rt = fwd.cross(up).normalized()
    uvs = sb.loops.layers.uv.new()
    for f in sb.faces:
        for lp in f.loops:
            d = (lp.vert.co - center).normalized()
            th = np.arccos(np.clip(d.dot(fwd), -1, 1)) / np.pi
            ph = np.arctan2(d.dot(up), d.dot(rt))
            u = 0.5 + th * np.cos(ph)
            v = 0.5 + th * np.sin(ph)
            lp[uvs].uv = (u / len(EYE_COLORS), v)
    m = bpy.data.meshes.new(f'globo_ocular_{label}')
    sb.to_mesh(m)
    sb.free()
    m.materials.append(eye_mat)
    for p in m.polygons:
        p.use_smooth = True
    globe = bpy.data.objects.new(f'globo_ocular_{label}', m)
    bpy.context.scene.collection.objects.link(globe)
    globe.parent = arm
    globe.modifiers.new('Armature', 'ARMATURE').object = arm
    bind_head(globe)
    built.append(globe)

# sobrancelhas: faixa sobre a testa com textura de fios (cor = tinta do material)
BW, BH = 256, 64
rng = np.random.default_rng(3)
alpha = np.zeros((BH, BW), np.float32)
for _ in range(900):
    x0 = rng.uniform(0, BW)
    y0 = rng.uniform(BH * 0.15, BH * 0.85)
    ln = rng.uniform(10, 26)
    tilt = 0.35 - 0.6 * (x0 / BW)
    x1, y1 = x0 + ln, y0 + ln * tilt + rng.normal(0, 2)
    cv2.line(alpha, (int(x0), int(y0)), (int(x1), int(y1)), float(rng.uniform(0.5, 1.0)), 1, cv2.LINE_AA)
prof = np.clip(1 - np.abs(np.linspace(-1, 1, BH)) ** 2.2, 0, 1)[:, None]
ends = np.clip(np.minimum(np.linspace(0, 1, BW) / 0.08, (1 - np.linspace(0, 1, BW)) / 0.25), 0, 1)[None]
alpha = np.clip(cv2.GaussianBlur(alpha, (3, 3), 0) * 1.6, 0, 1) * prof * ends
brow_rgba = np.dstack([np.full((BH, BW, 3), 1.0), alpha])
brow_png = os.path.splitext(OUT_TEX)[0] + '-sobrancelha.png'
cv2.imwrite(brow_png, cv2.cvtColor((brow_rgba * 255).astype(np.uint8)[::-1], cv2.COLOR_RGBA2BGRA))
brow_mat = bpy.data.materials.new('sobrancelha')
brow_mat.use_nodes = True
nt = brow_mat.node_tree
bt = nt.nodes.new('ShaderNodeTexImage')
bt.image = bpy.data.images.load(brow_png)
bb = nt.nodes['Principled BSDF']
mix = nt.nodes.new('ShaderNodeMix')
mix.data_type = 'RGBA'
mix.blend_type = 'MULTIPLY'
mix.inputs[0].default_value = 1.0
mix.inputs[7].default_value = (0.09, 0.05, 0.035, 1)
nt.links.new(bt.outputs[0], mix.inputs[6])
nt.links.new(mix.outputs[2], bb.inputs[0])
nt.links.new(bt.outputs[1], bb.inputs['Alpha'])
bb.inputs['Roughness'].default_value = 0.8
surf_objs = [o for o in built if o.name in ('cabeca', 'olho_amendoa_esq', 'olho_amendoa_dir')]
verts_all, faces_all = [], []
for o in surf_objs:
    base = len(verts_all)
    verts_all += [o.matrix_world @ v.co for v in o.data.vertices]
    faces_all += [[base + i for i in p.vertices] for p in o.data.polygons]
surf = BVHTree.FromPolygons(verts_all, faces_all)
BROWS = {
    'natural': dict(base=BROW_Z, arch=0.005, rise=0.0, th=0.0042),
    'grossa': dict(base=BROW_Z, arch=0.005, rise=0.0, th=0.0062),
    'fina': dict(base=BROW_Z + 0.001, arch=0.005, rise=0.0, th=0.0026),
    'arqueada': dict(base=BROW_Z - 0.002, arch=0.010, rise=0.0, th=0.0040),
    'brava': dict(base=BROW_Z - 0.006, arch=0.002, rise=0.010, th=0.0045),
}
N, M = 18, 3
for variant, k in BROWS.items():
    vs, fs, us = [], [], []
    for side in (1, -1):
        start = len(vs)
        for i in range(N):
            t = i / (N - 1)
            x = (0.010 + t * (BROW_X1 - 0.010))
            z = eye.z + k['base'] + k['arch'] * np.sin(np.pi * t ** 0.8) + k['rise'] * t
            th = k['th'] * (1.15 - 0.5 * t)
            for j in range(M):
                a = (j / (M - 1)) * 2 - 1
                o = Vector((x * side, -0.4, z + a * th))
                hit = surf.ray_cast(o, Vector((0, 1, 0)))
                p = hit[0] + hit[1] * 0.0007 if hit[0] else o
                vs.append(p)
                us.append((t, j / (M - 1)))
        for i in range(N - 1):
            for j in range(M - 1):
                q = [start + i * M + j, start + (i + 1) * M + j, start + (i + 1) * M + j + 1, start + i * M + j + 1]
                fs.append(q if side > 0 else q[::-1])
    m = bpy.data.meshes.new(f'sobrancelha_{variant}')
    m.from_pydata([tuple(v) for v in vs], [], fs)
    uvl2 = m.uv_layers.new()
    for poly in m.polygons:
        for li, vi in zip(poly.loop_indices, poly.vertices):
            uvl2.data[li].uv = us[vi]
    m.materials.append(brow_mat)
    for p in m.polygons:
        p.use_smooth = True
    obj = bpy.data.objects.new(f'sobrancelha_{variant}', m)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = arm
    obj.modifiers.new('Armature', 'ARMATURE').object = arm
    bind_head(obj)
    built.append(obj)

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
print('pecas', len(built))
bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
