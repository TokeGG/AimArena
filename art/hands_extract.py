# Cuts clean hands out of the MakeHuman base body (CC0: mesh, shapes, weights and the system skins) for art/god_hands.py.  Run with a Python that has numpy and Pillow:
#   python art/hands_extract.py <mpfb data folder> <mpfb user data folder>     -> art/hands/<kind>.npz + <kind>.png
import sys, os, json, gzip
import numpy as np
from PIL import Image
DATA, USER = sys.argv[1:3]; SIZE = 1024; OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'hands')
V, UV, F, FT, G, g = [], [], [], [], {}, ''
for ln in open(os.path.join(DATA, '3dobjs', 'base.obj')):
    p = ln.split()
    if not p: continue
    if p[0] == 'v': V.append([float(x) for x in p[1:4]])
    elif p[0] == 'vt': UV.append([float(x) for x in p[1:3]])
    elif p[0] == 'g': g = p[1]
    elif p[0] == 'f':
        c = [q.split('/') for q in p[1:]]; v = [int(q[0]) - 1 for q in c]; G.setdefault(g, set()).update(v)
        if g == 'body': F.append(v); FT.append([int(q[1]) - 1 for q in c])
V, UV = np.array(V), np.array(UV)
def shape(*names):
    a = V.copy()
    for n, k in names:
        for ln in gzip.open(os.path.join(DATA, 'targets', n + '.target.gz'), 'rt'):
            p = ln.split()
            if len(p) == 4 and p[0][0] != '#': a[int(p[0])] += k * np.array([float(x) for x in p[1:]])
    return a * .1                                             # decimetres -> metres
W = json.load(open(os.path.join(DATA, 'rigs', 'standard', 'weights.game_engine.json')))['weights']
BONES = ['forearm', 'hand'] + [f'{f}_{k}' for f in ('thumb', 'index', 'middle', 'ring', 'pinky') for k in (1, 2, 3)]
SRC = ['lowerarm_r', 'hand_r'] + [f'{f}_0{k}_r' for f in ('thumb', 'index', 'middle', 'ring', 'pinky') for k in (1, 2, 3)]
w = np.zeros((len(V), len(BONES)), np.float32)
for i, s in enumerate(SRC):
    for v, x in W[s]: w[int(v), i] = x
KINDS = {'elder': ('male', 'old', 'maxmuscle', 'old_caucasian_male'), 'man': ('male', 'young', 'maxmuscle', 'middleage_caucasian_male'), 'woman': ('female', 'young', 'averagemuscle', 'middleage_caucasian_female')}
for kind, (sex, age, mus, skin) in KINDS.items():
    a = shape((f'macrodetails/caucasian-{sex}-{age}', 1), (f'macrodetails/universal-{sex}-{age}-{mus}-averageweight', 1)); J = {}
    for n, k in [('hand', 'joint-r-hand'), ('forearm', 'joint-r-elbow')] + [(f'{f}_{i}', f'joint-r-finger-{q + 1}-{i}') for q, f in enumerate(('thumb', 'index', 'middle', 'ring', 'pinky')) for i in (1, 2, 3, 4)]: J[n] = a[sorted(G[k])].mean(0)
    ax = J['hand'] - J['forearm']; ax /= np.linalg.norm(ax); along = (a - J['hand']) @ ax; ok = (w.sum(1) > .2) & (along > -.055) & (a[:, 0] < 0)
    keep = [i for i, f in enumerate(F) if all(ok[v] for v in f)]; ids = sorted({v for i in keep for v in F[i]}); at = {v: i for i, v in enumerate(ids)}
    uv = np.array([UV[FT[i]] for i in keep]); d = os.path.join(USER, 'skins', skin); im = Image.open(os.path.join(d, next(x for x in os.listdir(d) if x.endswith('.png')))).convert('RGB'); T = im.size[0]
    # the hand and the forearm are two separate patches of the body's skin picture: put them side by side in a picture of their own
    par = {}; find = lambda x: x if par.setdefault(x, x) == x else find(par[x])
    for i in keep:
        t = FT[i]; [par.__setitem__(find(t[0]), find(q)) for q in t[1:]]
    roots = [find(FT[i][0]) for i in keep]; big = sorted(set(roots), key=lambda r: -roots.count(r)); print(kind, 'patches', [roots.count(r) for r in big])
    out = Image.new('RGB', (SIZE, SIZE)); new = np.zeros_like(uv); boxes = [(0, 0, .80, 1.0), (.81, 0, .19, 1.0)]
    for k, r in enumerate(big[:2]):
        m = np.array([x == r for x in roots]); q = uv[m].reshape(-1, 2); lo, hi = q.min(0) - .003, q.max(0) + .003; bx, by, bw, bh = boxes[k]
        crop = im.crop((int(lo[0] * T), int((1 - hi[1]) * T), int(hi[0] * T), int((1 - lo[1]) * T))); size = (int(bw * SIZE), int(bh * SIZE)); out.paste(crop.resize(size, Image.LANCZOS), (int(bx * SIZE), 0)); new[m] = (uv[m] - lo) / (hi - lo) * [bw, bh] + [bx, by]
    out.save(os.path.join(OUT, kind + '.png')); uv = new
    ww = w[ids]; ww = ww / ww.sum(1, keepdims=True); chain = lambda f: sum(np.linalg.norm(J[f'{f}_{i + 1}'] - J[f'{f}_{i}']) for i in (1, 2, 3))
    np.savez_compressed(os.path.join(OUT, kind + '.npz'), v=a[ids].astype(np.float32), f=np.array([[at[v] for v in F[i]] for i in keep], np.int32), uv=uv.astype(np.float32), w=ww, bones=np.array(BONES), jn=np.array(list(J)), jp=np.array(list(J.values()), np.float32))
    print(kind, len(ids), 'verts', len(keep), 'quads', 'texture', T, 'wrist to middle tip', round(float(np.linalg.norm(J['middle_4'] - J['hand'])), 3), 'palm', round(float(np.linalg.norm(J['middle_1'] - J['hand'])), 3), 'middle', round(float(chain('middle')), 3), 'height', round(float(a[:, 1].max() - a[:, 1].min()), 2))
