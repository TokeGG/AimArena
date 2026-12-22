# Bones for a god: exec god_body.py first, then this file, then  rig('zeus').  Joints of the body are marked by hand (MARKS, metres, front picture of ruler()),
# fingers are found on the mesh. The mesh keeps the stance it was made in; the skeleton rests with the arms and legs hanging straight, and every bone's bind matrix
# carries the turn between the two, so nothing is bent twice. Writes art/gods/<god>.glb (skin in _SKINJ/_SKINW) and <god>.json for scripts/rig-god.mjs.
import json, heapq
from collections import defaultdict
RIG = json.load(open(os.path.join(ROOT, 'art', 'rig.json'))); JOINTS = [b['name'] for b in RIG['bones'] if b['joint']]; JI = {n: i for i, n in enumerate(JOINTS)}
SHARED = {b['name']: np.array([b['world'][12], -b['world'][14], b['world'][13]]) for b in RIG['bones']}   # the shared skeleton, in Blender's axes
FN = ['index', 'middle', 'ring', 'pinky']
# x is the god's left (+); right is mirrored and then centred in the limb. waist/hem: the skirt; extra: more lines a bone should pull on (beard, long hair, cape)
MARKS = {
  'zeus': dict(eye=1.70, hip=(.10, .96, .0), knee=(.15, .53), ankle=(.215, .10), toe=(.245, .03, -.13), clav=(.07, 1.47, .03), shoulder=(.222, 1.435, .035), elbow=(.355, 1.235), wrist=(.478, 1.045), spine=(1.14, .0), chest=(1.33, .01), neck=(1.50, .03), head=(1.60, .02), top=1.84, waist=1.06, hem=.70, leg=.085,
               extra=[('head', (0, -.09, 1.66), (0, -.11, 1.55)), ('head', (0, .10, 1.68), (0, .15, 1.50)), ('chest', (.12, .15, 1.48), (.12, .16, 1.28)), ('spine', (.12, .16, 1.26), (.12, .16, 1.10))]),
  'poseidon': dict(eye=1.70, lift=.86, hip=(.10, .95, -.01), knee=(.145, .53), ankle=(.215, .10), toe=(.245, .03, -.15), clav=(.07, 1.46, .04), shoulder=(.222, 1.42, .065), elbow=(.385, 1.225), wrist=(.53, 1.055), spine=(1.13, .0), chest=(1.32, .02), neck=(1.49, .04), head=(1.60, .02), top=1.80, waist=1.05, hem=.72, leg=.085,
               extra=[('head', (0, -.09, 1.64), (0, -.12, 1.53)), ('head', (0, .10, 1.68), (0, .15, 1.55))]),
  'athena': dict(eye=1.59, hip=(.088, .93, -.035), knee=(.10, .50), ankle=(.11, .10), toe=(.125, .03, -.17), clav=(.055, 1.37, .03), shoulder=(.17, 1.35, .03), elbow=(.335, 1.15), wrist=(.455, .99), spine=(1.09, -.02), chest=(1.25, -.01), neck=(1.42, .03), head=(1.52, .0), top=1.78, waist=1.0, hem=.77, leg=.075,
               extra=[('head', (0, -.05, 1.81), (0, .10, 1.80)), ('head', (0, .16, 1.75), (0, .205, 1.48)), ('chest', (0, .205, 1.42), (0, .20, 1.18)), ('spine', (0, .20, 1.15), (0, .20, 1.0))]),
  'ares': dict(eye=1.575, lift=.78, hip=(.10, .93, -.05), knee=(.155, .52), ankle=(.225, .115), toe=(.26, .03, -.18), clav=(.07, 1.39, -.01), shoulder=(.225, 1.345, .01), elbow=(.35, 1.115), wrist=(.425, .915), spine=(1.09, -.04), chest=(1.25, -.03), neck=(1.40, .0), head=(1.51, -.04), top=1.75, waist=.98, hem=.71, leg=.09,
               extra=[('head', (0, -.15, 1.81), (0, .05, 1.80)), ('head', (0, .08, 1.76), (0, .20, 1.61))]),
  'artemis': dict(eye=1.655, paint=((-.005, -.195, 1.722), .036, (.86, .90, 1.0), .25), hip=(.095, .97, .01), knee=(.145, .52), ankle=(.195, .12), toe=(.215, .04, -.08), clav=(.06, 1.47, .03), shoulder=(.175, 1.44, .04), elbow=(.325, 1.245), wrist=(.46, 1.07), spine=(1.14, -.03), chest=(1.31, .0), neck=(1.49, .0), head=(1.59, -.05), top=1.79, waist=1.06, hem=.80, leg=.08,
               extra=[('head', (0, .05, 1.82), (0, .14, 1.75)), ('head', (0, .15, 1.72), (0, .18, 1.50)), ('chest', (0, .12, 1.50), (0, .15, 1.32)), ('head', (.07, -.10, 1.62), (.08, -.11, 1.52)), ('chest', (.09, -.15, 1.44), (.11, -.17, 1.32))]),
  'hades': dict(eye=1.635, hip=(.10, .93, -.02), knee=(.16, .50), ankle=(.225, .115), toe=(.25, .04, -.12), clav=(.07, 1.46, -.01), shoulder=(.215, 1.41, .0), elbow=(.35, 1.17), wrist=(.445, .985), spine=(1.12, -.04), chest=(1.29, -.03), neck=(1.47, -.03), head=(1.58, -.06), top=1.78, waist=1.0, hem=.40, solid=.80, leg=.085, pale=True, lift=.72,
               extra=[('head', (0, -.16, 1.70), (0, -.16, 1.83)), ('head', (0, .09, 1.66), (0, .17, 1.52)), ('chest', (.06, .14, 1.38), (.06, .15, 1.16)), ('chest', (-.06, .14, 1.38), (-.06, .15, 1.16)), ('spine', (.06, .155, 1.13), (.06, .165, 1.02)), ('spine', (-.06, .155, 1.13), (-.06, .165, 1.02)), *[(b, (c * x, y, z), (c * x2, y2, z2)) for c in (1, -1) for b, x, y, z, x2, y2, z2 in (('head', .07, -.12, 1.62, .075, -.14, 1.52), ('chest', .08, -.15, 1.48, .085, -.18, 1.38))]]),
}


EYES = 1.66   # everyone's eyes are at this height, whatever is on the head: the hit volume in sim.js is the same for all
def level(god):
    M = MARKS[god]; k = EYES / M['eye']; f = lambda v: v * k if isinstance(v, float) else v if isinstance(v, (int, str, bool)) else type(v)(f(x) for x in v)
    return {n: (v if n in ('swing', 'soft', 'pale', 'lift') else f(v)) for n, v in M.items()}, k
def lift(o, g):
    """Dark clothes read as a black hole in a torch-lit arena: raise the shadows of the colour picture."""
    for m in o.data.materials:
        for n in m.node_tree.nodes:
            if n.type == 'BSDF_PRINCIPLED' and n.inputs['Base Color'].links:
                im = n.inputs['Base Color'].links[0].from_node.image; w, h = im.size; p = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(p); p = p.reshape(-1, 4); y = np.maximum(p[:, :3].max(1, keepdims=True), 1e-3); p[:, :3] *= np.power(y, g - 1); im.pixels.foreach_set(np.clip(p, 0, 1).ravel()); im.update()
def paint(o, at, r, col, rough):
    """Recolour whatever sits inside a small ball (Artemis's brow jewel becomes a silver moon)."""
    a = verts(o); inside = np.linalg.norm(a - np.array(at), axis=1) < r; uv = np.empty(len(o.data.loops) * 2, np.float32); o.data.uv_layers.active.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2); node = next(n for n in o.data.materials[0].node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); im = node.inputs['Base Color'].links[0].from_node.image; w, h = im.size; p = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(p); p = p.reshape(h, w, 4); n = 0
    for f in o.data.polygons:
        if not all(inside[v] for v in f.vertices): continue
        t = uv[list(f.loop_indices)] * (w, h); x0, y0 = np.floor(t.min(0)).astype(int) - 2; x1, y1 = np.ceil(t.max(0)).astype(int) + 2; X, Y = np.meshgrid(np.arange(max(x0, 0), min(x1, w)), np.arange(max(y0, 0), min(y1, h))); A, B, C = t; d = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1])
        if abs(d) < 1e-9: continue
        l0 = ((B[1] - C[1]) * (X + .5 - C[0]) + (C[0] - B[0]) * (Y + .5 - C[1])) / d; l1 = ((C[1] - A[1]) * (X + .5 - C[0]) + (A[0] - C[0]) * (Y + .5 - C[1])) / d; m = (l0 > -.15) & (l1 > -.15) & (l0 + l1 < 1.15); q = p[Y[m], X[m], :3]; y = q.mean(1, keepdims=True); p[Y[m], X[m], :3] = np.clip(np.array(col) * (.75 + 1.1 * y), 0, 1); n += 1
    im.pixels.foreach_set(p.ravel()); im.update(); print('painted', n, 'faces')
def sober(o):
    """Hades: hands the generator painted red, in the grey violet of his face."""
    for m in o.data.materials:
        for n in m.node_tree.nodes:
            if n.type == 'BSDF_PRINCIPLED' and n.inputs['Base Color'].links:
                im = n.inputs['Base Color'].links[0].from_node.image; w, h = im.size; p = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(p); p = p.reshape(-1, 4); r, g, b = p[:, 0], p[:, 1], p[:, 2]
                t = np.clip((r / np.maximum(np.maximum(g, b), .02) - 1.45) / .35, 0, 1) * np.clip((r - .12) / .1, 0, 1); y = (r * .5 + g * .3 + b * .2)[:, None]; p[:, :3] = p[:, :3] * (1 - t[:, None]) + np.clip(y * np.array([1.12, 1.14, 1.38]), 0, 1) * t[:, None]; im.pixels.foreach_set(p.ravel()); im.update(); print('sobered', int((t > .5).sum()), 'texels')


def unit(v): return v / max(1e-9, np.linalg.norm(v))
def turn(a, b): return np.array(Vector(unit(a)).rotation_difference(Vector(unit(b))).to_matrix())
def frame(d, l): z = unit(d); x = unit(l - z * (l @ z)); return np.stack([x, np.cross(z, x), z], 1)


def thin(o, tris):
    n = len(o.data.polygons)
    if n > tris: m = o.modifiers.new('d', 'DECIMATE'); m.ratio = tris / n; m.use_collapse_triangulate = True; dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(dg)); nm = o.data.name; o.modifiers.clear(); o.data = me; me.name = nm


def body(god, tris=200000):
    """The generated mesh, welded; returns the working copy."""
    src = bpy.data.objects[god]; [bpy.data.objects.remove(bpy.data.objects[n]) for n in (god + '_b',) if n in bpy.data.objects]
    o = src.copy(); o.data = src.data.copy(); o.name = o.data.name = god + '_b'; bpy.context.scene.collection.objects.link(o)
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6); bm.to_mesh(o.data); bm.free()
    thin(o, tris)
    o.data.transform(Matrix.Scale(level(god)[1], 4)); sober(o) if MARKS[god].get('pale') else None; lift(o, MARKS[god]['lift']) if 'lift' in MARKS[god] else None; paint(o, *level(god)[0]['paint']) if 'paint' in MARKS[god] else None
    o.data.polygons.foreach_set('use_smooth', np.ones(len(o.data.polygons), bool)); o.data.update(); face(o, god); return o


def graph(o, keep):
    e = np.empty(len(o.data.edges) * 2, np.int32); o.data.edges.foreach_get('vertices', e); e = e.reshape(-1, 2); a = verts(o); e = e[keep[e].all(1)]; L = np.linalg.norm(a[e[:, 0]] - a[e[:, 1]], axis=1); adj = defaultdict(list)
    for (i, j), l in zip(e.tolist(), L.tolist()): adj[i].append((j, l)); adj[j].append((i, l))
    return a, adj


def fingers(o, wrist, elbow, side):
    """Five fingertips (the far ends of the hand, walking over its surface from the wrist) and the joints of each finger."""
    a = verts(o); ax = unit(wrist - elbow); along = (a - wrist) @ ax; near = np.linalg.norm(a - (wrist + ax * .10), axis=1) < .16; keep = (along > .005) & near & (a[:, 0] * side > abs(wrist[0]) - .06); a, adj = graph(o, keep); ids = np.where(keep)[0]
    dist = {}; pq = [(0.0, int(i)) for i in ids if along[i] < .02]; heapq.heapify(pq)
    while pq:
        d, i = heapq.heappop(pq)
        if i in dist: continue
        dist[i] = d
        for j, l in adj[i]:
            if j not in dist: heapq.heappush(pq, (d + l, j))
    left = sorted(dist, key=lambda i: -dist[i]); tips = []
    for i in left:
        if len(tips) == 5: break
        if all(dist[j] <= dist[i] + 1e-9 for j, _ in adj[i]):
            # a real tip: walking 25 mm back from it does not reach a higher point
            seen = {i}; st = [i]; ok = True
            while st and ok:
                q = st.pop()
                for j, _ in adj[q]:
                    if j not in seen and dist[j] > dist[i] - .022:
                        if dist[j] > dist[i] + 1e-6: ok = False; break
                        seen.add(j); st.append(j)
            if ok: tips.append(i)
    def comp(t, lim):
        seen = {t}; st = [t]
        while st:
            q = st.pop()
            for j, _ in adj[q]:
                if j not in seen and dist[j] > lim: seen.add(j); st.append(j)
        return seen
    if len(tips) < 5:                                        # fingers that touch: slice the hand into four even ones by how far the skin is from the wrist
        print('only', len(tips), 'fingertips on side', side, '- slicing'); th = min(tips, key=lambda t: dist[t]); lo, hi = .012, dist[th]
        for _ in range(12):
            q = (lo + hi) / 2; c = comp(th, dist[th] - q); lo, hi = (lo, q) if any(u in c for u in tips if u != th) or len(c) > len(dist) * .25 else (q, hi)
        tc = np.array(sorted(comp(th, dist[th] - lo))); td = np.array([dist[int(i)] for i in tc]); mid = lambda v: a[tc[np.argsort(np.abs(td - (dist[th] - v)))[:14]]].mean(0); w0 = mid(lo - .004); back = unit(w0 - mid(lo * .7))
        r = {'thumb': [w0 + unit(back + unit(wrist - w0)) * lo * .6, w0, mid(lo * .5), a[th]]}; tcs = set(tc.tolist()); R = np.array([i for i in dist if i not in tcs]); rd = np.array([dist[int(i)] for i in R]); D = np.quantile(rd, .995); X = a[R]
        band = (rd > D * .58) & (rd < D * .82); Y = X[band] - X[band].mean(0); Y = Y - np.outer(Y @ ax, ax); l = np.linalg.svd(Y, full_matrices=False)[2][0]; l = l if l[1] > 0 else -l; u = X @ l
        for i, (n, k) in enumerate(zip(FN, (.95, 1.0, .96, .84))):
            pts = []
            for v in (.52, .73, .88, .995):
                m = np.abs(rd - D * k * v) < .008; e0, e1 = np.quantile(u[m], .03), np.quantile(u[m], .97); c = e0 + (e1 - e0) * (i + .5) / 4; q = m & (np.abs(u - c) < (e1 - e0) / 7); q = q if q.sum() > 3 else m; p = X[q].mean(0); pts.append(p + l * (c - p @ l))
            r[n] = pts
        print('side', side, {n: (np.round(v[0], 3).tolist(), np.round(v[3], 3).tolist()) for n, v in r.items()}); return r
    out = {}; info = []
    for t in tips:
        lo, hi = .012, dist[t]
        for _ in range(12):
            s = (lo + hi) / 2; c = comp(t, dist[t] - s)
            if any(u in c for u in tips if u != t): hi = s
            else: lo = s
        web = lo; c = np.array(sorted(comp(t, dist[t] - web))); dc = np.array([dist[int(i)] for i in c]); mid = lambda s, c=c, dc=dc, t=t: a[c[np.argsort(np.abs(dc - (dist[t] - s)))[:14]]].mean(0); info.append((t, web, mid))
    th = min(range(5), key=lambda k: (info[k][2](info[k][1] - .004) - wrist) @ ax)          # the thumb is the one that leaves the hand nearest the wrist
    for k, (t, web, mid) in enumerate(info):
        w0 = mid(web - .004); back = unit(mid(web * .7) - w0) * -1; tip = a[t]
        if k == th: base = w0 + unit(unit(back) + unit(wrist - w0)) * web * .75; out['thumb'] = [base, w0, mid(web * .5), tip]
        else: L = web * 1.5; dirb = unit(back * .6 + unit(wrist - w0) * .4); out[k] = [w0 + dirb * (L - web), mid(L * .54), mid(L * .26), tip]
    rest = sorted([k for k in out if k != 'thumb'], key=lambda k: out[k][3][1]); r = {'thumb': out['thumb']}
    for n, k in zip(FN, rest): r[n] = out[k]
    print('side', side, {n: (np.round(v[0], 3).tolist(), np.round(v[3], 3).tolist(), 'len', round(sum(np.linalg.norm(v[i + 1] - v[i]) for i in range(3)), 3)) for n, v in r.items()}); return r


def joints(god, o):
    M = level(god)[0]; a = verts(o); P = {'root': np.zeros(3)}
    def depth(x, z, r=.022, lim=None):
        s = a[(np.hypot(a[:, 0] - x, a[:, 2] - z) < r)]; s = s if lim is None else s[np.abs(s[:, 1]) < lim]; return (s[:, 1].min() + s[:, 1].max()) / 2
    P['hips'] = np.array([0, M['hip'][2], M['hip'][1]])
    for n in ('spine', 'chest', 'neck', 'head'): P[n] = np.array([0, M[n][1], M[n][0]])
    for s, c in (('l', 1), ('r', -1)):
        g = lambda k: np.array([M[k][0] * c, M[k][2] if len(M[k]) > 2 else depth(M[k][0] * c, M[k][1]), M[k][1]])
        def centre(p, d, r):     # move a mark to the middle of the limb it is in: the ring of skin around it, square to the limb
            for _ in range(3):
                q = a - p; t = q @ d; ring = q[(np.abs(t) < .02) & (np.linalg.norm(q, axis=1) < r)]; ring = ring - np.outer(ring @ d, d); b = unit(np.cross(d, [0, 1, 0])); e = np.cross(d, b); u, v = ring @ b, ring @ e; p = p + b * (u.min() + u.max()) / 2 + e * (v.min() + v.max()) / 2
            return p
        sh, el, wr, hp, kn, an = (g(k) for k in ('shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'))
        el = centre(el, unit(wr - sh), .10); wr = centre(wr, unit(wr - el), .07); kn = centre(kn, unit(an - hp), .12); an = centre(an, unit(an - kn), .09)
        for n, p in (('shoulder', g('clav')), ('upperarm', sh), ('forearm', el), ('hand', wr), ('thigh', hp), ('shin', kn), ('foot', an), ('toe', g('toe'))): P[f'{n}_{s}'] = p
        F = fingers(o, wr, el, c)
        for f, v in F.items():
            for k in range(4): P[f'{f}_{k + 1}_{s}'] = np.asarray(v[k])
    return P


def rest(P):
    """Where every joint rests in the game and how its bone turns to get there from the mesh's stance."""
    R = {'root': np.eye(3)}; Q = {'root': np.zeros(3)}
    for n in ('hips', 'spine', 'chest', 'neck', 'head'): R[n] = np.eye(3); Q[n] = P[n].copy()
    S = SHARED
    for s in 'lr':
        c = 1 if s == 'l' else -1; j = lambda n: f'{n}_{s}'
        R[j('shoulder')] = np.eye(3); Q[j('shoulder')] = P[j('shoulder')]
        def child(n, par, nxt=None, to=None): Q[j(n)] = Q[j(par)] + R[j(par)] @ (P[j(n)] - P[j(par)]); R[j(n)] = turn(P[j(nxt)] - P[j(n)], to if to is not None else S[j(nxt)] - S[j(n)])
        child('upperarm', 'shoulder', 'forearm'); child('forearm', 'upperarm', 'hand'); Q[j('hand')] = Q[j('forearm')] + R[j('forearm')] @ (P[j('hand')] - P[j('forearm')])
        d = (P[j('middle_1')] + P[j('ring_1')]) / 2 - P[j('hand')]; l = P[j('pinky_1')] - P[j('index_1')]; RH = frame(np.array([.08 * c, -.05, -1.]), np.array([0, 1., 0])) @ frame(d, l).T
        # half of the wrist's turn about the arm goes into the forearm, so the cuff does not wring
        ax = unit(S[j('hand')] - S[j('forearm')]); rel = RH @ R[j('forearm')].T; q = Matrix(rel.tolist()).to_quaternion(); tw = 2 * math.atan2(float(np.array(q.axis if q.angle else (0, 0, 1)) @ ax) * math.sin(q.angle / 2), math.cos(q.angle / 2)); print(s, 'wrist', round(math.degrees(q.angle)), 'of which twist', round(math.degrees(tw)))
        R[j('forearm')] = np.array(Matrix.Rotation(tw * .5, 3, Vector(ax))) @ R[j('forearm')]; R[j('hand')] = RH
        for f in FN + ['thumb']:
            prev = 'hand'
            for k in (1, 2, 3):
                n = f'{f}_{k}'; Q[j(n)] = Q[j(prev)] + R[j(prev)] @ (P[j(n)] - P[j(prev)]); d = R[j('hand')] @ (P[j(f'{f}_{k + 1}')] - P[j(n)]); to = np.array([0, 0, -1.]) if f != 'thumb' else unit(np.array([-.30 * c, -.42, -.85])); R[j(n)] = turn(d, to) @ R[j('hand')]; prev = n
                if f != 'thumb':                      # bend about the finger's own hinge: square to the plane its three bones lie in
                    p1, p2, p3, p4 = (P[j(f'{f}_{i}')] for i in (1, 2, 3, 4)); hinge = np.cross(p2 - p1, p4 - p2); side = l / np.linalg.norm(l); hinge = unit(hinge) * np.sign(hinge @ side); hinge = hinge if hinge @ side > .8 else side; R[j(n)] = frame(to, np.array([0, 1., 0])) @ frame(P[j(f'{f}_{k + 1}')] - P[j(n)], hinge).T
        Q[j('thigh')] = P[j('thigh')].copy(); R[j('thigh')] = turn(P[j('shin')] - P[j('thigh')], S[j('shin')] - S[j('thigh')])
        Q[j('shin')] = Q[j('thigh')] + R[j('thigh')] @ (P[j('shin')] - P[j('thigh')]); R[j('shin')] = turn(P[j('foot')] - P[j('shin')], S[j('foot')] - S[j('shin')])
        Q[j('foot')] = Q[j('shin')] + R[j('shin')] @ (P[j('foot')] - P[j('shin')]); t = P[j('toe')] - P[j('foot')]; t[2] = 0; R[j('foot')] = turn(t, np.array([.10 * c, -1, 0]))
    up = np.mean([P['foot_' + s][2] - Q['foot_' + s][2] for s in 'lr'])
    for n in Q:
        if n != 'root': Q[n] = Q[n] + np.array([0, 0, up])
    print('stands', round(float(up), 3), 'higher with straight legs'); return Q, R


def weigh(god, o, P):
    M = level(god)[0]; a = verts(o); n = len(a); seg = [('hips', P['hips'], P['spine']), ('spine', P['spine'], P['chest']), ('chest', P['chest'], P['neck']), ('neck', P['neck'], P['head']), ('head', P['head'], np.array([0, P['head'][1], M['top'] - .04]))]
    for s in 'lr':
        j = lambda k: P[f'{k}_{s}']; seg += [(f'shoulder_{s}', j('shoulder'), j('upperarm')), (f'upperarm_{s}', j('upperarm'), j('forearm')), (f'forearm_{s}', j('forearm'), j('hand')), (f'thigh_{s}', j('thigh'), j('shin')), (f'shin_{s}', j('shin'), j('foot')), (f'foot_{s}', j('foot'), j('toe'))]
        for f in FN: seg.append((f'hand_{s}', j('hand') + (j(f + '_1') - j('hand')) * .25, j(f + '_1')))
    seg += [(b, np.array(p, float), np.array(q, float)) for b, p, q in M.get('extra', [])]
    bad = [b for b, p, q in seg if not np.isfinite(np.r_[p, q]).all() or np.linalg.norm(q - p) < 1e-4]; assert not bad, bad
    for x in [x for x in bpy.data.objects if x.name.startswith('heat')]: bpy.data.objects.remove(x)
    arm = bpy.data.objects.new('heat', bpy.data.armatures.new('heat')); bpy.context.scene.collection.objects.link(arm); bpy.ops.object.select_all(action='DESELECT'); arm.select_set(True); bpy.context.view_layer.objects.active = arm; bpy.ops.object.mode_set(mode='EDIT')
    for i, (b, p, q) in enumerate(seg): e = arm.data.edit_bones.new(f'{i:03d}'); e.head, e.tail = p.tolist(), q.tolist()
    bpy.ops.object.mode_set(mode='OBJECT'); o.vertex_groups.clear(); bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); arm.select_set(True); bpy.context.view_layer.objects.active = arm; bpy.ops.object.parent_set(type='ARMATURE_AUTO'); o.modifiers.clear(); o.parent = None
    W = np.zeros((n, len(JOINTS)), np.float32); to = [JI[seg[int(g.name)][0]] if g.name.isdigit() else -1 for g in o.vertex_groups]
    for v in o.data.vertices:
        for g in v.groups:
            if to[g.group] >= 0: W[v.index, to[g.group]] += g.weight
    s = W.sum(1); print('no weight from heat:', int((s < .01).sum()))
    if (s < .01).any():                                      # the nearest bone line
        D = np.stack([np.linalg.norm(a - (p + np.outer(np.clip(((a - p) @ (q - p)) / max(1e-9, (q - p) @ (q - p)), 0, 1), q - p)), axis=1) for _, p, q in seg], 1); k = D.argmin(1)
        for i in np.where(s < .01)[0]: W[i, JI[seg[k[i]][0]]] = 1
    W /= W.sum(1, keepdims=True)
    # skirt and cape: below the waist the cloth follows the hips and swings with the leg on its side; the leg itself keeps its own weights
    sm = lambda x, lo, hi: (lambda t: t * t * (3 - 2 * t))(np.clip((x - lo) / (hi - lo), 0, 1)); waist, hem = M['waist'], M['hem']; armw = W[:, [i for i, b in enumerate(JOINTS) if any(b.startswith(k) for k in ('upperarm', 'forearm', 'hand', 'index', 'middle', 'ring', 'pinky', 'thumb'))]].sum(1)
    def legd(s): h, k = P['thigh_' + s], P['shin_' + s]; t = np.clip(((a - h) @ (k - h)) / ((k - h) @ (k - h)), 0, 1.0); return np.linalg.norm(a - (h + np.outer(t, k - h)), axis=1)
    d = np.minimum(legd('l'), legd('r')); low = M.get('low', hem - .06); inzone = (a[:, 2] < waist) & (a[:, 2] > low) & (armw < .5) & ((a[:, 2] > hem) | (d > M['leg'] * 1.25))
    C = np.zeros_like(W); f = sm(waist - a[:, 2], 0, waist - hem) * M.get('swing', .62) * (1 + .45 * sm(-a[:, 1], .0, .08)); left = sm(a[:, 0], -.06, .06); C[:, JI['hips']] = 1 - f; C[:, JI['thigh_l']] = f * left; C[:, JI['thigh_r']] = f * (1 - left)
    cloth = np.where(inzone, sm(d, M['leg'], M['leg'] + .03), 0) ; cloth = np.maximum(cloth, np.where(inzone & (a[:, 2] > M.get('solid', hem + .10)), 1, 0)); cloth *= sm(waist - a[:, 2], 0, .05); W = W * (1 - cloth[:, None]) + C * cloth[:, None]
    # soften where neighbours disagree (cloth over a joint), but not in the hands
    e = np.empty(len(o.data.edges) * 2, np.int32); o.data.edges.foreach_get('vertices', e); e = e.reshape(-1, 2); hand = W[:, [i for i, b in enumerate(JOINTS) if b[-3:-2].isdigit() or b.startswith('hand') or b[-1:] in 'lr' and b.split('_')[0] in ('index', 'middle', 'ring', 'pinky', 'thumb')]].sum(1); deg = np.bincount(e.ravel(), minlength=n)[:, None]
    for _ in range(M.get('soft', 4)): A = np.zeros_like(W); np.add.at(A, e[:, 0], W[e[:, 1]]); np.add.at(A, e[:, 1], W[e[:, 0]]); k = (.5 * (1 - np.clip(hand * 2, 0, 1)))[:, None]; W = W * (1 - k) + A / np.maximum(deg, 1) * k
    return cuff_weights(o, W, P)
def four(W): top = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, top, 1); w[w < .01] = 0; w /= w.sum(1, keepdims=True); return top, w


def posed(o, J, w, P, Q, R, extra=None):
    """The mesh as the game's skeleton holds it at rest (or with extra turns {joint: 3x3} on top), to look at in Blender."""
    a = verts(o); par = {b['name']: b['parent'] for b in RIG['bones']}; X = {}
    for n in JOINTS:
        loc = (extra or {}).get(n, np.eye(3))
        if par[n] in X: Rp, tp = X[par[n]]; t = tp + Rp @ (Q[n] - Q[par[n]]); X[n] = (Rp @ loc, t)
        else: X[n] = (loc, Q[n])
    out = np.zeros_like(a)
    for k in range(4):
        for i, n in enumerate(JOINTS):
            m = (J[:, k] == i) & (w[:, k] > 0)
            if m.any(): out[m] += w[m, k][:, None] * (((a[m] - P[n]) @ R[n].T) @ X[n][0].T + X[n][1])
    nm = o.name + '_p'; [bpy.data.objects.remove(bpy.data.objects[x]) for x in (nm,) if x in bpy.data.objects]; p = o.copy(); p.data = o.data.copy(); p.name = nm; bpy.context.scene.collection.objects.link(p); p.data.vertices.foreach_set('co', out.astype(np.float32).ravel()); p.data.update(); return p


def store(god, o, J, w, P, Q, R, hold=None):
    d = os.path.join(ROOT, 'art', 'gods'); os.makedirs(d, exist_ok=True)
    for nm, v in (('_SKINJ', J.astype(np.float32)), ('_SKINW', w.astype(np.float32))):
        if nm in o.data.attributes: o.data.attributes.remove(o.data.attributes[nm])
        t = o.data.attributes.new(nm, 'FLOAT_COLOR', 'POINT'); t.data.foreach_set('color', v.ravel())
    o.data.validate(clean_customdata=False)
    for m in o.data.materials:
        m.use_backface_culling = True
        for n in m.node_tree.nodes:
            if n.type == 'TEX_IMAGE' and n.image and n.image.size[0] > 2048: n.image.scale(2048, 2048)
    bpy.ops.object.select_all(action='DESELECT'); o.hide_set(False); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.export_scene.gltf(filepath=os.path.join(d, god + '.glb'), export_format='GLB', use_selection=True, use_active_scene=True, export_yup=True, export_image_format='WEBP', export_image_quality=86, export_tangents=False, export_animations=False, export_attributes=True, export_vertex_color='NONE')
    g = lambda v: [round(float(v[0]), 5), round(float(v[2]), 5), round(float(-v[1]), 5)]; B = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float); c = lambda m: (B @ m @ B.T).round(6).tolist()
    M = level(god)[0]; json.dump({'joints': {n: {'at': g(Q[n]), 'bind': g(P[n]), 'turn': c(R[n])} for n in JOINTS}, 'rig': {'height': 1.85, 'headCenter': [0, round(M['eye'], 3), .01], 'headR': .12, 'shoulderJoint': g(Q['upperarm_l']), 'fingers': 1, **({'grip': {n: quat_game(m) for n, m in hold[0].items()}, 'fist': g(hold[1])} if hold else {})}}, open(os.path.join(d, god + '.json'), 'w')); print(god, os.path.getsize(os.path.join(d, god + '.glb')) // 1024, 'KB static')


def rx(d): return np.array(Matrix.Rotation(math.radians(d), 3, 'X'))
def rz(d): return np.array(Matrix.Rotation(math.radians(d), 3, 'Y'))
# test stances: throwing with a stride, and a run
TESTS = {'throw': {'upperarm_r': rx(-85), 'forearm_r': rx(-20), 'upperarm_l': rx(20), 'forearm_l': rx(-70), 'thigh_l': rx(-35), 'shin_l': rx(30), 'thigh_r': rx(25), 'shin_r': rx(25), 'spine': rx(8), **{f'{f}_{k}_r': rz(55) for f in FN for k in (1, 2, 3)}, 'thumb_2_r': rz(30), 'thumb_3_r': rz(30)},
         'run': {'upperarm_r': rx(40), 'forearm_r': rx(-80), 'upperarm_l': rx(-45), 'forearm_l': rx(-80), 'thigh_l': rx(50), 'shin_l': rx(60), 'thigh_r': rx(-65), 'shin_r': rx(80), 'chest': rx(10)}}


def rig(god, tris=54000, test=True):
    o = body(god); P = joints(god, o); surf = BVHTree.FromPolygons([v.co.copy() for v in o.data.vertices], [tuple(p.vertices) for p in o.data.polygons]); tone = take_off(god, o, P); thin(o, tris); h, WH = put_on(god, o, P, tone, surf); Q, R = rest(P); W = weigh(god, o, P); WH = hand_weights(h, WH, P); hold = grip(god, h, WH, P, Q, R)
    nb = len(o.data.vertices); bpy.ops.object.select_all(action='DESELECT'); h.select_set(True); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.join(); assert len(o.data.vertices) == nb + len(WH); J, w = four(np.concatenate([W, WH])); store(god, o, J, w, P, Q, R, hold)
    if test:
        hide = [x for x in bpy.context.scene.objects if x.type in ('MESH', 'ARMATURE')]; h = 1.85
        for n, e in (('rest', None), *TESTS.items()):
            p = posed(o, J, w, P, Q, R, e); [setattr(x, 'hide_render', x != p) for x in hide + [p]]
            shoot(f'{god}-t-{n}', (-2.6, -4.2, 1.3), (0, 0, .95), size=(620, 900), ortho=2.15, samples=12); shoot(f'{god}-u-{n}', (2.8, 4.0, 1.3), (0, 0, .95), size=(620, 900), ortho=2.15, samples=12); bpy.data.objects.remove(p)
        [setattr(x, 'hide_render', False) for x in hide if x.name in bpy.data.objects]
    return o, P, Q, R, J, w
