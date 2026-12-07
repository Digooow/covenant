"""Mesh/asset QA: z-fighting, detached parts, normals, topology, transforms, UVs, weights, materials
(faces on empty slots, unused slots, missing texture files, data maps set to sRGB).

Pass the objects of ONE asset (they are checked together: islands far from all others = floating).
Usage:
  blender -b f.blend -P qa_check.py -- [--objects A B] [--profile game|render|print|roblox]
      [--eps 0.001] [--tol 0.002] [--no-modifiers] [--max-tris 300000]
  MCP: import qa_check; print(qa_check.run(objects=["Chair"], profile="game"))
Returns {"pass": bool, "errors": [...], "warnings": [...], "objects": {name: metrics}}.
"""
import math
import os
import sys
from collections import Counter, defaultdict

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

sys.path.insert(0, os.path.dirname(__file__))
import _bpyx as bx

# check -> severity per profile ("e" error, "w" warning, None skip)
PROFILES = {
    #               zfight floating inverted inconsist nonmanif boundary degen dupes ngons scale uv  weights materials
    "game":   {"zf": "e", "fl": "e", "inv": "e", "inc": "e", "nm": "w", "bd": None, "dg": "e", "dup": "w", "ng": "w", "sc": "e", "uv": "e", "wt": "e", "mt": "e"},
    "render": {"zf": "e", "fl": "e", "inv": "w", "inc": "w", "nm": None, "bd": None, "dg": "w", "dup": "w", "ng": None, "sc": "w", "uv": "w", "wt": "w", "mt": "e"},
    "print":  {"zf": "e", "fl": "e", "inv": "e", "inc": "e", "nm": "e", "bd": "e", "dg": "e", "dup": "e", "ng": None, "sc": "w", "uv": None, "wt": None, "mt": None},
    "roblox": {"zf": "e", "fl": "e", "inv": "e", "inc": "e", "nm": "w", "bd": "w", "dg": "e", "dup": "w", "ng": "e", "sc": "e", "uv": "e", "wt": "e", "mt": "e"},
}
TRI_LIMIT = {"roblox": 20000}


DATA_INPUTS = {"Roughness", "Metallic", "Normal", "Alpha", "Specular IOR Level", "Coat Weight", "Coat Roughness",
               "Transmission Weight", "Subsurface Weight", "Anisotropic", "Sheen Weight", "IOR"}
DATA_NODES = {"NORMAL_MAP", "BUMP", "DISPLACEMENT", "VECTOR_DISPLACEMENT"}


def _feeds(sock, depth=4):
    """(node type, input name) pairs a socket reaches through up to `depth` nodes."""
    out = set()
    for lk in sock.links:
        n = lk.to_node
        out.add((n.type, lk.to_socket.name))
        if depth and n.type not in DATA_NODES and n.type != "BSDF_PRINCIPLED":
            for o in n.outputs:
                out |= _feeds(o, depth - 1)
    return out


def _image_node_issues(mat, n):
    out = []
    img = n.image
    if img is None:
        if n.outputs["Color"].is_linked or n.outputs["Alpha"].is_linked:
            out.append((False, f"{mat.name}: image node {n.name!r} has no image"))
        return out
    if img.source == "FILE" and not img.packed_file and not os.path.exists(bpy.path.abspath(img.filepath)):
        out.append((True, f"{mat.name}: missing texture file {img.filepath!r}"))
    reach = _feeds(n.outputs["Color"])
    data_use = sorted({s for t, s in reach if t == "BSDF_PRINCIPLED" and s in DATA_INPUTS}
                      | {t.lower() for t, _s in reach if t in DATA_NODES})
    if data_use and not img.colorspace_settings.is_data:
        msg = f"{mat.name}: {img.name} feeds {data_use} but is {img.colorspace_settings.name} (must be Non-Color)"
        out.append((True, msg))
    if img.colorspace_settings.is_data and ("BSDF_PRINCIPLED", "Base Color") in reach:
        out.append((False, f"{mat.name}: {img.name} is Non-Color but drives Base Color (looks washed out)"))
    return out


def _collect_slot_materials(used, slots, out):
    for i in sorted(used):
        mat = slots[i].material if i < len(slots) else None
        if mat is None or not mat.node_tree:
            continue
        for n in mat.node_tree.nodes:
            if n.type == "TEX_IMAGE":
                out.extend(_image_node_issues(mat, n))


def _material_issues(ob):
    """[(severity_is_error, message)] for slots, faces and image textures."""
    me, slots, out = ob.data, ob.material_slots, []
    if not me.polygons:
        return out
    idx = [0] * len(me.polygons)
    me.polygons.foreach_get("material_index", idx)
    used = set(idx)
    bad = sorted(i for i in used if i >= len(slots) or slots[i].material is None)
    if bad or not slots:
        out.append((True, f"{ob.name}: faces use empty/missing material slot(s) {bad or [0]} (grey in engines)"))
    unused = [s.name or str(i) for i, s in enumerate(slots) if i not in used]
    if unused:
        out.append((False, f"{ob.name}: unused material slot(s) {unused} (extra draw calls in some exporters)"))
    _collect_slot_materials(used, slots, out)
    return out


def _mesh_world(ob, use_mods):
    """bmesh of the (evaluated) object in world space, triangulated copy kept separately."""
    bm = bmesh.new()
    if use_mods:
        dg = bpy.context.evaluated_depsgraph_get()
        bm.from_object(ob, dg)
    else:
        bm.from_mesh(ob.data)
    bm.transform(ob.matrix_world)
    if ob.matrix_world.determinant() < 0:  # mirrored: Blender (and exporters) flip winding back
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    return bm


def _islands(bm):
    parent = list(range(len(bm.verts)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    for e in bm.edges:
        a, b = find(e.verts[0].index), find(e.verts[1].index)
        if a != b:
            parent[a] = b
    roots = [find(i) for i in range(len(bm.verts))]
    remap = {r: n for n, r in enumerate(dict.fromkeys(roots))}
    return [remap[r] for r in roots]


def _point_in_tri(p, a, b, c, n):
    for u, v in ((a, b), (b, c), (c, a)):
        if (v - u).cross(p - u).dot(n) < -1e-9:
            return False
    return True


def _rasterize_uv_face(f, uv, owner, over, n):
    pts = [l[uv].uv.copy() for l in f.loops]
    oob = sum(1 for p in pts if p.x < -1e-4 or p.y < -1e-4 or p.x > 1.0001 or p.y > 1.0001)
    a2 = sum(pts[i].x * pts[(i + 1) % len(pts)].y - pts[(i + 1) % len(pts)].x * pts[i].y
             for i in range(len(pts)))
    if abs(a2) < 1e-12:
        return len(pts), oob, 1
    xs, ys = [p.x for p in pts], [p.y for p in pts]
    x0, x1 = max(0, int(min(xs) * n)), min(n, int(max(xs) * n) + 1)
    y0, y1 = max(0, int(min(ys) * n)), min(n, int(max(ys) * n) + 1)
    if x0 >= x1 or y0 >= y1:
        return len(pts), oob, 0
    cx, cy = np.meshgrid((np.arange(x0, x1) + .5) / n, (np.arange(y0, y1) + .5) / n, indexing="ij")
    inside = np.zeros(cx.shape, dtype=bool)
    for i in range(1, len(pts) - 1):   # fan triangles
        t = (pts[0], pts[i], pts[i + 1])
        d = [(t[(k + 1) % 3].x - t[k].x) * (cy - t[k].y) - (t[(k + 1) % 3].y - t[k].y) * (cx - t[k].x)
             for k in range(3)]
        inside |= ((d[0] >= 0) & (d[1] >= 0) & (d[2] >= 0)) | ((d[0] <= 0) & (d[1] <= 0) & (d[2] <= 0))
    win = owner[x0:x1, y0:y1]
    over[x0:x1, y0:y1] |= inside & (win >= 0) & (win != f.index)
    win[inside & (win < 0)] = f.index
    return len(pts), oob, 0


def _uv_stats(ob, bm_local):
    me = ob.data
    if not me.uv_layers:
        return {"uv_maps": 0}
    uv = bm_local.loops.layers.uv.active
    oob = total = zero = 0
    n = 128
    owner = np.full((n, n), -1, dtype=np.int64)
    over = np.zeros((n, n), dtype=bool)
    step = max(1, len(bm_local.faces) // 30000)  # sample huge meshes
    for f in list(bm_local.faces)[::step]:
        d_total, d_oob, d_zero = _rasterize_uv_face(f, uv, owner, over, n)
        total += d_total
        oob += d_oob
        zero += d_zero
    used = int((owner >= 0).sum())
    overlap = int(over.sum())
    return {"uv_maps": len(me.uv_layers), "uv_oob_pct": round(100 * oob / max(total, 1), 2),
            "uv_zero_area_faces": zero, "uv_overlap_pct": round(100 * overlap / max(used, 1), 2),
            "uv_coverage_pct": round(100 * used / n / n, 1)}


def _check_armature_weights(ob, m, flag):
    arm_mod = next((md for md in ob.modifiers if md.type == "ARMATURE" and md.object), None)
    if not (arm_mod and ob.vertex_groups):
        return
    deform = {b.name for b in arm_mod.object.data.bones if b.use_deform}
    gidx = {g.index for g in ob.vertex_groups if g.name in deform}
    unweighted = over4 = 0
    for v in ob.data.vertices:
        ws = [g for g in v.groups if g.group in gidx and g.weight > 1e-4]
        unweighted += not ws
        over4 += len(ws) > 4
    m["unweighted_verts"], m["verts_over_4_influences"] = unweighted, over4
    if unweighted:
        flag("wt", f"{ob.name}: {unweighted} verts with no deform weights")
    if over4:
        flag("wt", f"{ob.name}: {over4} verts with >4 bone influences")


def _check_uv_coverage(ob, m, profile, flag, warnings):
    bm_l = bmesh.new()
    bm_l.from_mesh(ob.data)
    m.update(_uv_stats(ob, bm_l))
    bm_l.free()
    if m["uv_maps"] == 0:
        flag("uv", f"{ob.name}: no UV map")
        return
    if m["uv_zero_area_faces"]:
        flag("uv", f"{ob.name}: {m['uv_zero_area_faces']} zero-area UV faces")
    if m["uv_oob_pct"] > 0 and profile in ("roblox",):
        flag("uv", f"{ob.name}: {m['uv_oob_pct']}% UVs outside 0-1")
    if m["uv_overlap_pct"] > 5:
        warnings.append(
            f"{ob.name}: ~{m['uv_overlap_pct']}% UV overlap (ok only if mirrored/stacked on purpose; bakes break)",
        )


def _flag_topology(ob, m, profile, errors, flag):
    if not m["faces"]:
        errors.append(f"{ob.name}: mesh has no faces")
    if m["inside_out_islands"]:
        flag("inv", f"{ob.name}: {m['inside_out_islands']} closed parts with normals pointing inward")
    if m["inconsistent_normals_edges"]:
        flag("inc", f"{ob.name}: {m['inconsistent_normals_edges']} edges with inconsistent face winding")
    if m["nonmanifold_edges"] or m["wire_edges"]:
        flag("nm", f"{ob.name}: non-manifold edges={m['nonmanifold_edges']} wire={m['wire_edges']}")
    if m["boundary_edges"]:
        flag("bd", f"{ob.name}: {m['boundary_edges']} open boundary edges (not watertight)")
    if m["degenerate_faces"] or m["zero_length_edges"]:
        flag("dg", f"{ob.name}: degenerate faces={m['degenerate_faces']} zero-len edges={m['zero_length_edges']}")
    if m["duplicate_verts"] or m["loose_verts"]:
        flag("dup", f"{ob.name}: duplicate verts={m['duplicate_verts']} loose verts={m['loose_verts']}")
    if m["ngons"]:
        flag("ng", f"{ob.name}: {m['ngons']} n-gons")
    lim = TRI_LIMIT.get(profile)
    if lim and m["tris"] > lim:
        errors.append(f"{ob.name}: {m['tris']} tris > {profile} limit {lim}")


def _compute_mesh_topology_metrics(bm, n_isl):
    ecount = Counter(len(e.link_faces) for e in bm.edges)
    directed = Counter((l.vert.index, l.link_loop_next.vert.index) for f in bm.faces for l in f.loops)
    kd = KDTree(len(bm.verts))
    for v in bm.verts:
        kd.insert(v.co, v.index)
    kd.balance()
    return {
        "verts": len(bm.verts),
        "faces": len(bm.faces),
        "tris": sum(len(f.verts) - 2 for f in bm.faces),
        "ngons": sum(1 for f in bm.faces if len(f.verts) > 4),
        "boundary_edges": ecount.get(1, 0),
        "nonmanifold_edges": sum(c for k, c in ecount.items() if k > 2),
        "wire_edges": ecount.get(0, 0),
        "loose_verts": sum(1 for v in bm.verts if not v.link_edges),
        "degenerate_faces": sum(1 for f in bm.faces if f.calc_area() < 1e-10),
        "zero_length_edges": sum(1 for e in bm.edges if e.calc_length() < 1e-7),
        "inconsistent_normals_edges": sum(1 for c in directed.values() if c > 1),
        "duplicate_verts": sum(1 for v in bm.verts if len(kd.find_range(v.co, 1e-5)) > 1) // 2,
        "islands": n_isl,
    }


def _collect_island_volumes(bm, ob, oi, isl, n_isl, base_v, ctx):
    vol, closed = defaultdict(float), defaultdict(lambda: True)
    for e in bm.edges:
        if len(e.link_faces) != 2:
            closed[isl[e.verts[0].index]] = False
    bm_t = bm.copy()
    bmesh.ops.triangulate(bm_t, faces=bm_t.faces[:])
    bm_t.verts.ensure_lookup_table()
    ref = {}
    for v in bm.verts:
        ref.setdefault(isl[v.index], v.co.copy())
    gid_base = ctx["gid_base"]
    for f in bm_t.faces:
        g = isl[f.verts[0].index]
        o = ref[g]
        a, b, c = (v.co - o for v in f.verts)
        vol[g] += a.dot(b.cross(c)) / 6.0
        ctx["tris"].append(tuple(base_v + v.index for v in f.verts))
        ctx["tri_meta"].append((oi, gid_base + g, f.normal.copy()))
    bm_t.free()
    groups = defaultdict(list)
    for i, g in enumerate(isl):
        groups[g].append(i)
    for g, idx in groups.items():
        pts = [bm.verts[i].co for i in idx]
        lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
        hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
        ctx["island_info"][gid_base + g] = {
            "ob": ob.name, "verts": [base_v + i for i in idx],
            "center": (lo + hi) / 2, "size": (hi - lo).length, "closed": closed[g], "tris": [],
        }
    ctx["gid_base"] += n_isl
    return sum(1 for g in range(n_isl) if closed[g] and vol[g] < -1e-9)


def _check_object_scale_and_materials(ob, m, ctx):
    s = ob.scale
    m["scale"] = bx.r(tuple(s), 3)
    if any(abs(x - 1) > 1e-4 for x in s):
        ctx["flag"]("sc", f"{ob.name}: unapplied scale {m['scale']}")
    if s.x * s.y * s.z < 0:
        ctx["errors"].append(f"{ob.name}: negative scale (flips normals on export)")
    m["materials"] = len(ob.material_slots)
    for is_err, msg in _material_issues(ob):
        if is_err:
            ctx["flag"]("mt", msg)
        else:
            ctx["warnings"].append(msg)


def _collect_mesh_state(oi, ob, no_modifiers, uv, profile, ctx):
    bm = _mesh_world(ob, not no_modifiers)
    isl = _islands(bm)
    n_isl = max(isl) + 1 if isl else 0
    base_v = len(ctx["verts"])
    ctx["verts"].extend(v.co.copy() for v in bm.verts)
    if bm.verts:
        ctx["min_z"] = min(ctx["min_z"], min(v.co.z for v in bm.verts))
    m = _compute_mesh_topology_metrics(bm, n_isl)
    m["inside_out_islands"] = _collect_island_volumes(bm, ob, oi, isl, n_isl, base_v, ctx)
    _check_object_scale_and_materials(ob, m, ctx)
    _check_armature_weights(ob, m, ctx["flag"])
    if uv:
        _check_uv_coverage(ob, m, profile, ctx["flag"], ctx["warnings"])
    bm.free()
    _flag_topology(ob, m, profile, ctx["errors"], ctx["flag"])
    ctx["per"][ob.name] = m


def _find_zfighting_pairs(verts, tris, tri_meta, bvh, eps):
    tri_sets = [set(t) for t in tris]
    zf_pairs, contact_pairs = set(), set()
    for ti, t in enumerate(tris):
        n = tri_meta[ti][2]
        if n.length < 0.5:
            continue
        a, b, c = (verts[i] for i in t)
        cen = (a + b + c) / 3
        _scan_tri_overlaps(ti, (a, b, c), cen, n, verts, tris, tri_meta, tri_sets, bvh, eps, zf_pairs, contact_pairs)
    return zf_pairs, contact_pairs


def _classify_coplanar_pair(ti, tj, p, n, verts, tris, tri_meta, zf_pairs, contact_pairs):
    n2 = tri_meta[tj][2]
    d = n.dot(n2)
    if abs(d) < 0.999:
        return
    a2, b2, c2 = (verts[i] for i in tris[tj])
    q = p - n2 * n2.dot(p - a2)
    if _point_in_tri(q, a2, b2, c2, n2):
        (zf_pairs if d > 0 else contact_pairs).add((min(ti, tj), max(ti, tj)))


def _scan_tri_overlaps(ti, verts_abc, cen, n, verts, tris, tri_meta, tri_sets, bvh, eps, zf_pairs, contact_pairs):
    a, b, c = verts_abc
    for p in (cen, cen.lerp(a, .6), cen.lerp(b, .6), cen.lerp(c, .6)):
        for _, _, tj, _ in bvh.find_nearest_range(p, eps):
            if tj is not None and tj != ti and not (tri_sets[ti] & tri_sets[tj]):
                _classify_coplanar_pair(ti, tj, p, n, verts, tris, tri_meta, zf_pairs, contact_pairs)


def _island_is_touching(g, info, verts, tris, tri_island, bvh, tol):
    vs = info["verts"]
    step = max(1, len(vs) // 400)
    for vi in vs[::step]:
        if any(tj is not None and tri_island[tj] != g for _, _, tj, _ in bvh.find_nearest_range(verts[vi], tol)):
            return True
    if info["tris"]:
        sub = BVHTree.FromPolygons(verts, [tris[t] for t in info["tris"]], epsilon=0.0)
        return any(tri_island[j] != g for _, j in sub.overlap(bvh))
    return False


def _classify_floating_islands(island_info, verts, tris, tri_meta, bvh, tol):
    if len(island_info) <= 1:
        return [], []
    floating, enclosed = [], []
    tri_island = [m_[1] for m_ in tri_meta]
    biggest = max(island_info, key=lambda g: island_info[g]["size"])
    ray_dir = Vector((0.137, 0.271, 0.953)).normalized()
    for g, info in island_info.items():
        if g == biggest or _island_is_touching(g, info, verts, tris, tri_island, bvh, tol):
            continue
        p, hits = info["center"].copy(), 0
        for _ in range(64):
            loc, _, tj, _ = bvh.ray_cast(p, ray_dir)
            if loc is None:
                break
            if tri_island[tj] != g:
                hits += 1
            p = loc + ray_dir * 1e-5
        rec = {"object": info["ob"], "island_verts": len(info["verts"]), "center": bx.r(tuple(info["center"]), 3)}
        (enclosed if hits % 2 == 1 else floating).append(rec)
    return floating, enclosed


def _describe_tri_pairs(pairs, obs, tri_meta):
    out = Counter()
    for i, j in pairs:
        oa, ob_ = obs[tri_meta[i][0]].name, obs[tri_meta[j][0]].name
        out[f"{oa}<->{ob_}" if oa != ob_ else oa] += 1
    return [{"where": k, "tri_pairs": v} for k, v in out.most_common(20)]


def run(objects=None, profile="game", eps=0.001, tol=0.002, no_modifiers=False, max_tris=300000,
        uv=True, **_):
    bx.object_mode()
    sev = PROFILES[profile]
    obs = [o for o in bx.objects(objects) if o.type == "MESH"]
    if not obs:
        raise ValueError("no mesh objects to check")
    errors, warnings, per = [], [], {}

    def flag(key, msg):
        s = sev.get(key)
        if s == "e":
            errors.append(msg)
        elif s == "w":
            warnings.append(msg)

    ctx = {
        "verts": [], "tris": [], "tri_meta": [], "island_info": {},
        "gid_base": 0, "min_z": math.inf,
        "errors": errors, "warnings": warnings, "per": per, "flag": flag,
    }
    for oi, ob in enumerate(obs):
        _collect_mesh_state(oi, ob, no_modifiers, uv, profile, ctx)

    tris = ctx["tris"]
    if len(tris) > max_tris:
        warnings.append(f"{len(tris)} tris > max_tris {max_tris}: z-fighting/floating checks skipped")
        return _result(errors, warnings, per, ctx["min_z"], tol, [], [], [])

    verts, tri_meta, island_info = ctx["verts"], ctx["tri_meta"], ctx["island_info"]
    bvh = BVHTree.FromPolygons(verts, tris, epsilon=0.0)
    for ti, (_, g, _) in enumerate(tri_meta):
        island_info[g]["tris"].append(ti)

    zf_pairs, contact_pairs = _find_zfighting_pairs(verts, tris, tri_meta, bvh, eps)
    zf = _describe_tri_pairs(zf_pairs, obs, tri_meta)
    for z in zf:
        flag("zf", f"z-fighting: {z['where']} ({z['tri_pairs']} overlapping coplanar tri pairs)")
    contact = _describe_tri_pairs(contact_pairs, obs, tri_meta)
    for z in contact:
        warnings.append(f"hidden back-to-back faces: {z['where']} ({z['tri_pairs']} pairs) - delete to save tris")

    floating, enclosed = _classify_floating_islands(island_info, verts, tris, tri_meta, bvh, tol)
    for f in floating:
        flag("fl", f"floating/detached part in {f['object']} ({f['island_verts']} verts at {f['center']})")
    if enclosed:
        names = [e["object"] for e in enclosed][:5]
        warnings.append(f"{len(enclosed)} parts fully enclosed, not touching (eyes/internals?): {names}")
    return _result(errors, warnings, per, ctx["min_z"], tol, zf, floating, contact, enclosed)


def _result(errors, warnings, per, min_z, tol, zf, floating, contact, enclosed=()):
    ground = None if min_z == math.inf else round(min_z, 4)
    if ground is not None and abs(ground) > max(tol, 1e-3):
        warnings.append(f"asset lowest point z={ground} (not resting on ground plane z=0)")
    return {"ok": True, "pass": not errors, "errors": errors, "warnings": warnings,
            "ground_z": ground, "zfighting": zf, "floating": floating,
            "back_to_back": contact, "enclosed": list(enclosed), "objects": per}


if __name__ == "__main__":
    p = bx.add_common(bx.parser(__doc__), save=False)
    p.add_argument("--profile", default="game", choices=list(PROFILES))
    p.add_argument("--eps", type=float, default=0.001, help="z-fight plane distance (m)")
    p.add_argument("--tol", type=float, default=0.002, help="contact tolerance for detached parts (m)")
    p.add_argument("--no-modifiers", action="store_true")
    p.add_argument("--max-tris", type=int, default=300000)
    p.add_argument("--no-uv", dest="uv", action="store_false")
    bx.cli(run, p)
