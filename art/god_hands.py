# Real hands for the gods: the picture-to-3D generator melts fingers together, so its hands come off at the cuff and clean ones (art/hands, cut from the CC0 MakeHuman body by
# hands_extract.py) go in, in the size, direction and skin colour of the god. grip() then closes every finger joint by joint until its skin meets the shaft of the god's own weapon.
# exec after god_body.py and god_rig.py; rig() there calls take_off(), put_on(), hand_weights() and grip().
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
HANDS = {}
FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky']
# kind: which hand; size: wrist to middle fingertip (metres); radius: the weapon's grip in the hand (its own radius times its size in weapon.js); skin: a colour to use instead of the old hand's
HAND = {
  'zeus': dict(kind='elder', size=.197, radius=.0213), 'poseidon': dict(kind='man', size=.196, radius=.0185), 'ares': dict(kind='man', size=.198, radius=.0190),
  'hades': dict(kind='elder', size=.196, radius=.0185, skin=(.56, .56, .66)), 'athena': dict(kind='woman', size=.180, radius=.0180), 'artemis': dict(kind='woman', size=.180, radius=.0175),
}
HAND.update({  # the legendary skins hold the same weapons
  'zeus2': dict(HAND['zeus'], skin=(.68, .43, .33), pale=False), 'poseidon2': dict(HAND['poseidon'], pale=True), 'athena2': dict(HAND['athena'], skin=(.80, .72, .66)), 'hades2': dict(kind='elder', size=.196, radius=.0185, pale=True), 'artemis2': HAND['artemis'],
})
smooth = lambda x, lo, hi: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - lo) / (hi - lo), 0, 1))
def wristmix(along): return smooth(along, -.030, .022)          # how much of the skin round the wrist goes with the hand (the rest with the forearm); the same for cuff and hand, so they never part


def source(kind):
    if kind not in HANDS:
        z = np.load(os.path.join(ROOT, 'art', 'hands', kind + '.npz')); b = lambda a: np.stack([a[:, 0], -a[:, 2], a[:, 1]], 1).astype(float)
        HANDS[kind] = dict(v=b(z['v']), f=z['f'], uv=z['uv'], w=z['w'], bones=[str(x) for x in z['bones']], J=dict(zip([str(x) for x in z['jn']], b(z['jp']))))
    return HANDS[kind]


def pixels(im): w, h = im.size; p = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(p); return p.reshape(h, w, 4)
def pictures(o):
    """The colour and the metal picture of a god."""
    t = o.data.materials[0].node_tree; n = next(x for x in t.nodes if x.type == 'BSDF_PRINCIPLED')
    def back(s):
        while s.links:
            f = s.links[0].from_node
            if f.type == 'TEX_IMAGE': return f.image
            s = next((i for i in f.inputs if i.links), None)
            if s is None: return None
    return back(n.inputs['Base Color']), back(n.inputs['Metallic'])


def take_off(god, o, P):
    """Remove the generated hands (everything that is not metal beyond the wrist) and turn the edge of the cuff inwards, so it has thickness. Returns the colour of the skin."""
    col, met = pictures(o); C, M = pixels(col), pixels(met); bm = bmesh.new(); bm.from_mesh(o.data); bm.faces.ensure_lookup_table(); bm.verts.ensure_lookup_table(); uvl = bm.loops.layers.uv.active; tones = []
    for s in 'lr':
        wr, el = P['hand_' + s], P['forearm_' + s]; ax = unit(wr - el); reg = {}
        for f in bm.faces:
            c = np.array(f.calc_center_median()); al = (c - wr) @ ax
            if al > -.034 and np.linalg.norm(c - wr - ax * .10) < .165:
                u = np.mean([l[uvl].uv for l in f.loops], 0) % 1; y, x = int(u[1] * (C.shape[0] - 1)), int(u[0] * (C.shape[1] - 1)); m = M[int(u[1] * (M.shape[0] - 1)), int(u[0] * (M.shape[1] - 1))]; rgb = C[y, x, :3]; reg[f] = (al, m[2], rgb)
        soft = {f for f, (al, m, c) in reg.items() if m < .5 and c[0] < 2.6 * max(.02, c[1])}; far = max(reg, key=lambda f: reg[f][0]); seen = {far}; st = [far]
        while st:                                                # walk over the skin from a fingertip; metal and red cloth stop it
            f = st.pop()
            for e in f.edges:
                for g in e.link_faces:
                    if g not in seen and g in reg and (g in soft or reg[g][0] > .10): seen.add(g); st.append(g)
        t = np.array([reg[f][2] for f in seen if reg[f][1] < .4 and reg[f][0] > .03]); tones.append(np.median(t, 0)); bmesh.ops.delete(bm, geom=list(seen), context='FACES')
        left = {f for f in bm.faces if np.linalg.norm(np.array(f.calc_center_median()) - wr - ax * .06) < .15}
        while left:                                              # scraps that hang on nothing
            f = left.pop(); part = {f}; st = [f]
            while st and len(part) < 400:
                for e in st.pop().edges:
                    for g in e.link_faces:
                        if g not in part: part.add(g); st.append(g)
            left -= part
            if len(part) < 400: bmesh.ops.delete(bm, geom=list(part), context='FACES')
        for q in range(3):                                       # crumbs left behind and single teeth along the edge
            loose = [f for f in bm.faces if f.is_valid and sum(len(e.link_faces) == 1 for e in f.edges) >= 2 and (np.array(f.calc_center_median()) - wr) @ ax > -.05 and np.linalg.norm(np.array(f.calc_center_median()) - wr) < .16]; bmesh.ops.delete(bm, geom=loose, context='FACES')
        rim = [e for e in bm.edges if len(e.link_faces) == 1 and np.linalg.norm(np.array(e.verts[0].co) - wr) < .16 and (np.array(e.verts[0].co) - wr) @ ax > -.06]
        near = {v for e in rim for v in e.verts}                 # an even edge
        for _ in range(3):
            new = {v: v.co * .5 + sum((e.other_vert(v).co for e in v.link_edges if len(e.link_faces) == 1), Vector()) / max(1, sum(len(e.link_faces) == 1 for e in v.link_edges)) * .5 for v in near}
            for v, c in new.items(): v.co = c
        r = bmesh.ops.extrude_edge_only(bm, edges=rim); vs = [v for v in r['geom'] if isinstance(v, bmesh.types.BMVert)]
        for v in vs: p = np.array(v.co); al = (p - wr) @ ax; foot = wr + ax * al; v.co = Vector((foot + (p - foot) * .55 - ax * .010).tolist())
        new = [x for x in r['geom'] if isinstance(x, bmesh.types.BMFace)]
        for f in new:                                            # one plain colour each: that of the metal it grows from
            src = next(g for e in f.edges for g in e.link_faces if g not in new); u = sum((l[uvl].uv for l in src.loops), Vector((0, 0))) / len(src.loops); f.smooth = True
            for l in f.loops: l[uvl].uv = u
        print(god, s, 'took off', len(seen), 'faces, rim', len(rim), 'skin', np.round(tones[-1], 3))
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS'); bmesh.ops.recalc_face_normals(bm, faces=bm.faces) if False else None; bm.to_mesh(o.data); bm.free(); o.data.update(); return np.mean(tones, 0)


def put_on(god, o, P, tone, surf):
    """The clean hands in the god's stance. P gets their finger joints. `surf`: the old surface, whose wrist the new one follows."""
    H = HAND[god]; S = source(H['kind']); jm = S['J']; me = bpy.data.meshes.new(god + '_h'); VV, FF, UU, WW, AL = [], [], [], [], []; off = 0
    for s, c in (('r', -1), ('l', 1)):
        flip = np.array([-c, 1, 1.]) if c > 0 else np.ones(3); v = S['v'] * flip; J = {n: p * flip for n, p in jm.items()}; wr, el = P['hand_' + s], P['forearm_' + s]
        F = frame((P['middle_1_' + s] + P['ring_1_' + s]) / 2 - wr, P['pinky_1_' + s] - P['index_1_' + s]) @ frame((J['middle_1'] + J['ring_1']) / 2 - J['hand'], J['pinky_1'] - J['index_1']).T
        k = H['size'] / np.linalg.norm(J['middle_4'] - J['hand']); ax = unit(wr - el); T = turn(F @ unit(J['hand'] - J['forearm']), ax) @ F; wf = S['w'][:, 0]
        a = wr + k * ((v - J['hand']) @ F.T); b = wr + k * ((v - J['hand']) @ T.T); e = smooth(wf, .15, .95)[:, None]; a = a * (1 - e) + b * e; al = (a - wr) @ ax
        for i in np.where(al < .045)[0]:                         # thickness round the wrist: that of the old one, and inside the cuff a little less
            foot = wr + ax * al[i]; d = a[i] - foot; r = np.linalg.norm(d); hit = surf.ray_cast(Vector((foot + d / r * .004).tolist()), Vector((d / r).tolist()), .09)
            if hit[0] is None: continue
            D = (Vector(hit[0]) - Vector(foot.tolist())).length; want = min(max(D * .97, r * .88), r * 1.12) if al[i] > .012 else min(r, D * .80); q = 1 - smooth(al[i], .022, .045); a[i] = foot + d / r * (r + (want - r) * q)
        for f in FINGERS:
            for i in (1, 2, 3, 4): P[f'{f}_{i}_{s}'] = wr + k * (F @ (J[f'{f}_{i}'] - J['hand']))
        f = S['f'][:, ::-1] if c > 0 else S['f']; u = S['uv'][:, ::-1] if c > 0 else S['uv']; VV.append(a); FF.append(f + off); UU.append(u); w = np.zeros((len(a), len(JOINTS)), np.float32)
        for i, n in enumerate(S['bones']): w[:, JI[f'{n}_{s}']] = S['w'][:, i]
        WW.append(w); off += len(a)
    V, F_, U, W = np.concatenate(VV), np.concatenate(FF), np.concatenate(UU), np.concatenate(WW); me.from_pydata(V.tolist(), [], F_.tolist()); uv = me.uv_layers.new(name=o.data.uv_layers.active.name); uv.data.foreach_set('uv', U.astype(np.float32).ravel()); h = bpy.data.objects.new(god + '_h', me); bpy.context.scene.collection.objects.link(h)
    for i, n in enumerate(JOINTS):
        m = np.where(W[:, i] > 0)[0]
        if len(m): g = h.vertex_groups.new(name=n); [g.add([int(x)], float(W[x, i]), 'REPLACE') for x in m]
    sb = h.modifiers.new('s', 'SUBSURF'); sb.levels = sb.render_levels = 1; dc = h.modifiers.new('d', 'DECIMATE'); dc.ratio = .5; dc.use_collapse_triangulate = True; tr = h.modifiers.new('t', 'TRIANGULATE'); dg = bpy.context.evaluated_depsgraph_get(); new = bpy.data.meshes.new_from_object(h.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg); h.modifiers.clear(); h.data = new
    W = np.zeros((len(new.vertices), len(JOINTS)), np.float32); names = [JI[g.name] for g in h.vertex_groups]
    for v in new.vertices:
        for g in v.groups: W[v.index, names[g.group]] = g.weight
    A = verts(h)                                                 # which way is out
    n = np.empty(len(new.polygons) * 3, np.float32); new.polygons.foreach_get('normal', n); n = n.reshape(-1, 3); ce = np.empty(len(new.polygons) * 3, np.float32); new.polygons.foreach_get('center', ce); vol = float((n * (ce.reshape(-1, 3) - A.mean(0))).sum())
    if vol < 0: new.flip_normals()
    new.polygons.foreach_set('use_smooth', np.ones(len(new.polygons), bool)); new.materials.clear(); new.materials.append(skin(god, H, tone)); h.vertex_groups.clear(); print(god, 'hands', len(new.vertices), 'verts', len(new.polygons), 'triangles'); return h, W / np.maximum(W.sum(1, keepdims=True), 1e-6)


def skin(god, H, tone):
    """The hand's skin picture in the god's own colour, and a fine relief taken from its creases."""
    im = bpy.data.images.load(os.path.join(ROOT, 'art', 'hands', H['kind'] + '.png'), check_existing=False); p = pixels(im).copy(); rgb = p[:, :, :3]; me = np.median(rgb[300:900, 250:600].reshape(-1, 3), 0); want = np.array(H.get('skin', tone), float); pale = H.get('pale', 'skin' in H)
    d = rgb / me; y = d.mean(2, keepdims=True)
    if pale: d = y + (d - y) * .45                                # the dead do not blush
    p[:, :, :3] = np.clip(want * np.power(d, 1.25), 0, 1); im.pixels.foreach_set(p.ravel()); im.name = god + '_hand'; im.update(); im.pack()
    g = np.power(np.clip(rgb.mean(2), 0, 1), 1.0)
    def blur(a, r):
        for ax in (0, 1): c = np.cumsum(np.pad(a, [(r + 1, r) if i == ax else (0, 0) for i in (0, 1)], mode='edge'), axis=ax); a = (np.take(c, range(2 * r + 1, c.shape[ax]), ax) - np.take(c, range(0, c.shape[ax] - 2 * r - 1), ax)) / (2 * r + 1)
        return a
    hgt = blur(g, 1) - blur(blur(g, 12), 12); hgt = np.clip(hgt, -.12, .08); rng = np.random.default_rng(3); pore = blur(rng.standard_normal(g.shape), 1) * .010; hgt = hgt + pore; gx = (np.roll(hgt, -1, 1) - np.roll(hgt, 1, 1)); gy = (np.roll(hgt, -1, 0) - np.roll(hgt, 1, 0)); k = 5.5; n = np.dstack([-gx * k, -gy * k, np.ones_like(g)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
    nm = bpy.data.images.new(god + '_hand_n', g.shape[1], g.shape[0]); nm.colorspace_settings.name = 'Non-Color'; q = np.ones(g.shape + (4,), np.float32); q[:, :, :3] = n * .5 + .5; nm.pixels.foreach_set(q.ravel()); nm.update(); nm.pack()
    m = bpy.data.materials.new(god + '_hand'); m.use_nodes = True; t = m.node_tree; b = next(x for x in t.nodes if x.type == 'BSDF_PRINCIPLED'); b.inputs['Roughness'].default_value = .52; b.inputs['Metallic'].default_value = 0
    a = t.nodes.new('ShaderNodeTexImage'); a.image = im; t.links.new(a.outputs[0], b.inputs['Base Color']); a = t.nodes.new('ShaderNodeTexImage'); a.image = nm; mp = t.nodes.new('ShaderNodeNormalMap'); t.links.new(a.outputs[0], mp.inputs['Color']); t.links.new(mp.outputs[0], b.inputs['Normal']); return m


def cuff_weights(o, W, P):
    """Skin and cuff round the wrist: the same mix of forearm and hand as the new hands have there."""
    a = verts(o)
    for s in 'lr':
        wr, el = P['hand_' + s], P['forearm_' + s]; ax = unit(wr - el); al = (a - wr) @ ax; m = (al > -.10) & (np.linalg.norm(a - wr, axis=1) < .17); t = wristmix(al[m]); q = np.zeros((m.sum(), W.shape[1]), np.float32); q[:, JI['hand_' + s]] = t; q[:, JI['forearm_' + s]] = 1 - t; k = smooth(al[m], -.10, -.06)[:, None]; W[m] = W[m] * (1 - k) + q * k
    return W


def hand_weights(h, W, P):
    a = verts(h); W = W.copy()
    for s in 'lr':
        wr, el = P['hand_' + s], P['forearm_' + s]; ax = unit(wr - el); f, d = JI['forearm_' + s], JI['hand_' + s]; m = (W[:, f] + W[:, d]) > 0; sm = W[m][:, f] + W[m][:, d]; t = wristmix((a[m] - wr) @ ax); W[m, f] = sm * (1 - t); W[m, d] = sm * t
    return W


# ------------------------------------------------------------------ the grip
def rot(axis, deg): return np.array(Matrix.Rotation(math.radians(deg), 3, Vector(np.asarray(axis, float).tolist())))
def rv(v): n = float(np.linalg.norm(v)); return np.eye(3) if n < 1e-9 else np.array(Matrix.Rotation(n, 3, Vector((np.asarray(v) / n).tolist())))


def grip(god, h, W, P, Q, R):
    """Close the right hand round a shaft that runs front to back through the palm. Returns {joint: 3x3 turn}, the middle of the shaft (from the wrist, at rest) and what it measured."""
    rad = HAND[god]['radius'] / (1.85 / 1.85); a = verts(h); s = 'r'; idx = {n: JI[f'{n}_{s}'] for n in ['forearm', 'hand'] + [f'{f}_{k}' for f in FINGERS for k in (1, 2, 3)]}; m = W[:, list(idx.values())].sum(1) > .9; m &= a[:, 0] < 0; X = a[m]; w = W[m]; q = lambda n: Q[f'{n}_{s}']; inside = 1.0   # the palm faces +x
    local = {n: (X - P[f'{n}_{s}']) @ R[f'{n}_{s}'].T for n in idx}
    def pose(turns, parts=None):
        out = np.zeros_like(X); at = {'forearm': (np.eye(3), q('forearm')), 'hand': (np.eye(3), q('hand'))}
        for f in FINGERS:
            pr = 'hand'
            for k in (1, 2, 3): n = f'{f}_{k}'; Rp, tp = at[pr]; at[n] = (Rp @ turns.get(n, np.eye(3)), tp + Rp @ (q(n) - q(pr))); pr = n
        for n, i in idx.items():
            z = w[:, i] > 0
            if z.any(): out[z] += w[z, i][:, None] * (local[n][z] @ at[n][0].T + at[n][1])
        return out
    dom = np.array(list(idx))[w[:, list(idx.values())].argmax(1)]; X0 = pose({}); kn = np.mean([q(f'{f}_1') for f in FINGERS[1:]], 0); cz = kn[2] + .006; palm = X0[(dom == 'hand') & (X0[:, 0] > q('hand')[0] - .02)]; palm = palm[(np.abs(palm[:, 2] - cz) < rad) & (palm[:, 1] > min(q('index_1')[1], q('pinky_1')[1]) - .01) & (palm[:, 1] < max(q('index_1')[1], q('pinky_1')[1]) + .01)]
    cx = float(np.quantile(palm[:, 0] + np.sqrt(np.maximum(0, rad ** 2 - (palm[:, 2] - cz) ** 2)), .97)) - .0015; c = np.array([cx, cz]); deep = lambda Y: rad - np.hypot(Y[:, 0] - c[0], Y[:, 2] - c[1])
    sg = 1 if (rot((0, 1, 0), 30) @ np.array([0, 0, -1.]))[0] > 0 else -1; turns = {}; rep = {}
    for f in FINGERS[1:]:
        ang = [0., 0., 0.]; free = [True] * 3; lim = (92, 108, 78); rate = (1.0, 1.05, .62); sel = [dom == f'{f}_{k}' for k in (1, 2, 3)]; make = lambda g: {**turns, **{f'{f}_{k + 1}': rot((0, 1, 0), sg * g[k]) for k in range(3)}}
        for _ in range(160):
            if not any(free): break
            for k in range(3):
                if not free[k]: continue
                g = list(ang); g[k] = min(lim[k], g[k] + rate[k] * 1.2); Y = pose(make(g)); hit = [float(np.sort(deep(Y[z]))[-4]) > .0012 for z in sel[k:]]
                if any(hit): free[k] = False
                else: ang = g; free[k] = g[k] < lim[k]
        turns = make(ang); Y = pose(turns); rep[f] = [round(x) for x in ang] + [round(float(deep(Y[z]).max()) * 1000, 1) for z in sel]
    # the thumb: over the shaft from the other side, its pad resting on the shaft or on the first two fingers
    Y = pose(turns); others = Y[np.isin(dom, [f'{f}_{k}' for f in ('index', 'middle', 'ring') for k in (1, 2, 3)])]; kd = KDTree(len(others)); [kd.insert(Vector(p.tolist()), i) for i, p in enumerate(others)]; kd.balance(); seg = [dom == f'thumb_{k}' for k in (1, 2, 3)]; tip0 = pose(turns)[seg[2]]; far = np.argsort(tip0[:, 2])[:40]
    d1 = unit(P['thumb_3_r'] - P['thumb_2_r']); d2 = unit(P['thumb_4_r'] - P['thumb_3_r']); bend = np.cross(d1, d2); flex = R['thumb_2_r'] @ unit(bend) if np.linalg.norm(bend) > .05 else np.array([0, 1., 0]) * sg
    tdir = unit(q('thumb_3') - q('thumb_2')); flex = unit(flex - tdir * (flex @ tdir)); goal_y = q('index_1')[1] * .35 + q('middle_1')[1] * .65
    def tt(x): return {**turns, 'thumb_1': rv(x[:3]), 'thumb_2': rot(flex, x[3]), 'thumb_3': rot(flex, x[4])}
    sub = np.isin(dom, ['thumb_1', 'thumb_2', 'thumb_3'])
    def cost(x):
        Y = pose(tt(x)); T = Y[sub]; pen = np.maximum(0, deep(T) - .001); e = float((pen ** 2).sum()) * 4e4; pad = Y[seg[2]]; near = -float(np.sort(deep(pad))[-6]); e += (max(0, near) * 180) ** 2
        z = T[::3]; g = 0.0
        for p in z:
            d = kd.find(Vector(p.tolist()))[2]
            if d < .0045: g += (.0045 - d) ** 2
        e += g * 6e4; e += ((pad[:, 1].mean() - goal_y) * 14) ** 2 + (max(0, c[0] - .004 - pad[:, 0].mean()) * 40) ** 2 + (max(0, pad[:, 2].mean() - c[1] - .012) * 25) ** 2; e += .10 * float(x[:3] @ x[:3]) + .00006 * (x[3] ** 2 + x[4] ** 2); return e + (max(0, -x[3] - 5) * .1) ** 2 + (max(0, -x[4]) * .1) ** 2 + (max(0, x[3] - 60) * .1) ** 2 + (max(0, x[4] - 75) * .1) ** 2
    best = None; rng = np.random.default_rng(1)
    for st in ([0, 0, 0, 10, 15], [0, .5, 0, 20, 30], [.5, 0, .4, 20, 25], [-.5, 0, -.4, 20, 25], [0, -.5, .5, 20, 30]):
        x = np.array(st, float); e = cost(x); step = np.array([.3, .3, .3, 14, 14])
        for _ in range(26):
            moved = False
            for i in range(5):
                for sgn in (1, -1):
                    y = x.copy(); y[i] += sgn * step[i]; f = cost(y)
                    if f < e: x, e, moved = y, f, True; break
            if not moved: step *= .5
            if step[0] < .01: break
        if best is None or e < best[0]: best = (e, x)
    turns = tt(best[1]); Y = pose(turns); rep['thumb'] = [round(best[0], 2), np.round(best[1], 2).tolist(), round(float(deep(Y[sub]).max()) * 1000, 1)]
    mid = np.array([c[0], (q('index_1')[1] + q('pinky_1')[1]) / 2, c[1]]); print(god, 'grip (degrees, then mm of skin pressed into the shaft):', rep); return turns, mid - q('hand')


def quat_game(m): b = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float); q = Matrix((b @ m @ b.T).tolist()).to_quaternion(); return [round(float(x), 5) for x in (q.x, q.y, q.z, q.w)]
