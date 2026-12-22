# The weapons of the gods, one file (models/god-arms.glb). Each stands along +Z with the fist at the origin; one shared 1024 texture sheet of eight strips.
# In Blender: exec this file, then build(); look(out); export_arms().
import bpy, bmesh, math, os
import numpy as np
from mathutils import Vector, Matrix
ROOT = os.getcwd()
exec(open(ROOT + r'\art\colosseum_look.py', encoding='utf8').read().split('def looks():')[0])
BANDS = ['gold', 'iron', 'silver', 'darkwood', 'leather', 'ash', 'bronze', 'coal']; N = len(BANDS)


def sheet(w=1024, h=1024):
    """Eight strips: worn gold, black iron, silver, dark wood, leather cord, pale ash wood, bronze, cracked coal."""
    n = 1024; b = h // N; big, mid, fin, scr = soft(n, 1.7, 31), soft(n, 1.2, 32, 6), soft(n, 0.7, 33, 40), soft(n, 1.0, 34, 3)
    y, x = np.mgrid[0:h, 0:w]; col = np.zeros((h, w, 3)); ro = np.zeros((h, w)); me = np.zeros((h, w)); ht = np.zeros((h, w))
    streak = np.repeat(soft(n, 0.9, 35, 8)[:, :8].mean(1, keepdims=True), w, 1) * 0.5 + np.repeat(np.repeat(soft(n, 0.8, 36, 4)[:, ::16], 16, 1)[:, :w], 1, 0) * 0.5
    for i, name in enumerate(BANDS):
        s = slice(i * b, (i + 1) * b); B, Mi, F, S = big[s], mid[s], fin[s], scr[s]; pit = np.clip((Mi - 1.1) * 0.8, 0, 1)
        if name in ('gold', 'bronze', 'silver'):
            c0 = {'gold': (0.83, 0.58, 0.22), 'bronze': (0.6, 0.36, 0.17), 'silver': (0.78, 0.79, 0.82)}[name]; dark = {'gold': (0.3, 0.17, 0.06), 'bronze': (0.13, 0.13, 0.08), 'silver': (0.24, 0.25, 0.3)}[name]
            t = np.clip(0.16 + 0.17 * B + 0.12 * Mi, 0, 0.85)[..., None]; col[s] = np.array(c0) * (1 - t) + np.array(dark) * t; ro[s] = 0.24 + 0.06 * Mi + 0.03 * F + 0.12 * B.clip(0, 2) + 0.12 * pit; me[s] = 1 - 0.25 * pit; ht[s] = 0.07 * Mi + 0.05 * F - 0.16 * pit
        elif name == 'iron':
            t = np.clip(0.4 + 0.2 * B + 0.16 * Mi, 0, 1)[..., None]; col[s] = np.array((0.09, 0.085, 0.09)) * (1 - t) + np.array((0.24, 0.23, 0.235)) * t; ro[s] = 0.46 + 0.1 * Mi + 0.2 * pit; me[s] = 0.95; ht[s] = 0.22 * Mi + 0.1 * F - 0.3 * pit
        elif name in ('darkwood', 'ash'):
            g = np.sin((y[s] + 9 * B + 3 * Mi) * 0.62) * 0.5 + 0.5; c0, c1 = ((0.12, 0.065, 0.04), (0.27, 0.15, 0.085)) if name == 'darkwood' else ((0.52, 0.4, 0.26), (0.76, 0.64, 0.46)); t = np.clip(0.55 * g + 0.25 + 0.12 * streak[s], 0, 1)[..., None]
            col[s] = np.array(c0) * (1 - t) + np.array(c1) * t; ro[s] = 0.5 + 0.12 * g; ht[s] = 0.5 * g + 0.1 * F
        elif name == 'leather':
            k = (x[s] * 1.0 + (y[s] - i * b) * 0.35) % 32 / 32; r = np.sin(np.pi * k) ** 0.6; col[s] = np.array((0.2, 0.09, 0.05)) * (0.45 + 0.75 * r + 0.1 * Mi)[..., None]; ro[s] = 0.62 + 0.08 * F; ht[s] = 3.2 * r + 0.15 * F
        else:
            v = np.exp(-np.abs(sample(soft(n, 1.25, 37, 4), big * 22, mid * 22)[s]) / 0.1); col[s] = np.array((0.05, 0.035, 0.03)) + np.array((0.95, 0.24, 0.03)) * (v ** 1.5)[..., None]; ro[s] = 0.8; ht[s] = -1.5 * v + 0.3 * Mi
    dx = np.roll(ht, -1, 1) - np.roll(ht, 1, 1); dy = np.roll(ht, -1, 0) - np.roll(ht, 1, 0); nr = np.dstack([-dx * 0.5, dy * 0.5, np.ones_like(ht)]); nr = nr / np.linalg.norm(nr, axis=2, keepdims=True) * 0.5 + 0.5
    save('arms_base', np.clip(col, 0, 1) ** (1 / 1.0)); save('arms_orm', orm(ro, me), False); save('arms_nor', nr, False); em = np.zeros_like(col); i = BANDS.index('coal'); em[i * b:(i + 1) * b] = np.clip(col[i * b:(i + 1) * b] - 0.12, 0, 1); save('arms_emit', em)


class Part:
    """Collects faces with texture places; band = the strip, u runs along the piece."""
    def __init__(self): self.bm = bmesh.new(); self.uv = self.bm.loops.layers.uv.new('UVMap')
    def quad(self, vs, uvs):
        if len({v.index if v.index >= 0 else id(v) for v in vs}) < 3 or len(set(map(id, vs))) < 3: return
        ids, keep = set(), []
        for v, t in zip(vs, uvs):
            if id(v) not in ids: ids.add(id(v)); keep.append((v, t))
        try: f = self.bm.faces.new([v for v, _ in keep])
        except ValueError: return
        f.smooth = True
        for l, (_, t) in zip(f.loops, keep): l[self.uv].uv = t
    def grid(self, rings, us, band, closed=True, cap=(True, True)):
        """rings: lists of points of equal length; us: u per ring."""
        i = BANDS.index(band); lo, hi = 1 - (i + 1) / N + 0.006, 1 - i / N - 0.006; n = len(rings[0]); V = [[self.bm.verts.new(p) for p in r] for r in rings]; v = lambda j: lo + (hi - lo) * (1 - abs(2 * j / n - 1))
        for a in range(len(rings) - 1):
            for j in range(n if closed else n - 1): k = (j + 1) % n; self.quad([V[a][j], V[a][k], V[a + 1][k], V[a + 1][j]], [(us[a], v(j)), (us[a], v(j + 1)), (us[a + 1], v(j + 1)), (us[a + 1], v(j))])
        for e, on in ((0, cap[0]), (-1, cap[1])):
            if on and closed:
                r = V[e] if e else V[e][::-1]; c = Vector(sum((x.co for x in r), Vector()) / n); m = self.bm.verts.new(c)
                for j in range(n): self.quad([r[j], r[(j + 1) % n], m], [(us[e], lo + 0.02), (us[e] + 0.02, lo + 0.02), (us[e] + 0.01, lo + 0.04)])
    def lathe(self, prof, band, seg=20, at=(0, 0, 0), rep=1.6):
        """prof: [(radius, z)] from bottom to top. A repeated point makes a hard edge."""
        s, us, last = 0, [], None
        for p in prof: s += 0 if last is None else math.hypot(p[0] - last[0], p[1] - last[1]); us.append(s * rep); last = p
        o = Vector(at); self.grid([[o + Vector((r * math.cos(t * math.tau / seg), r * math.sin(t * math.tau / seg), z)) for t in range(seg)] for r, z in prof], us, band)
    def sweep(self, path, radii, band, seg=12, flat=1.0, up=(0, 1, 0), rep=1.6):
        """A tube along points; flat < 1 squashes it along `up`."""
        P = [Vector(p) for p in path]; rings, us, s = [], [], 0; U = Vector(up)
        for i, p in enumerate(P):
            d = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized(); a = d.cross(U).normalized(); b = a.cross(d).normalized(); r = radii[i] if isinstance(radii, (list, tuple)) else radii; s += (p - P[i - 1]).length if i else 0; us.append(s * rep)
            rings.append([p + a * (math.cos(t * math.tau / seg) * r) + b * (math.sin(t * math.tau / seg) * r * flat) for t in range(seg)])
        self.grid(rings, us, band)
    def blade(self, half, z0, thick, band, x=0.0, smooth=0):
        """A leaf blade in the XZ plane: half = [(half width, z)] bottom to top, a ridge down the middle and a ground edge."""
        if smooth: half = [(max(0.0004, q.x), q.z) for q in curve([(w, 0, z) for w, z in half], smooth)]
        rings, us = [], []
        for w, z in half:
            t = thick * (0.35 + 0.65 * min(1, w / max(h[0] for h in half))); e = w * 0.62
            rings.append([Vector((w, 0, z0 + z)), Vector((e, t * 0.5, z0 + z)), Vector((0.0, t, z0 + z)), Vector((-e, t * 0.5, z0 + z)), Vector((-w, 0, z0 + z)), Vector((-e, -t * 0.5, z0 + z)), Vector((0.0, -t, z0 + z)), Vector((e, -t * 0.5, z0 + z))]); us.append(z * 2.2)
        rings = [[p + Vector((x, 0, 0)) for p in r] for r in rings]
        self.grid(rings, us, band)
    def done(self, name, mat, head=None):
        if head: # a bigger head on the shaft: (where it starts, where it is full, how much wider, how much longer)
            z0, z1, kx, kz = head
            for v in self.bm.verts:
                t = min(1, max(0, (v.co.z - z0) / (z1 - z0))); t = t * t * (3 - 2 * t); w = 1 + (kx - 1) * t; v.co = Vector((v.co.x * w, v.co.y * (1 + (kx - 1) * t * 0.6), v.co.z if v.co.z < z1 else z1 + (v.co.z - z1) * kz))
        if head: # held higher up: the head comes down towards the fist and the butt goes down to the sand (the leather stays where the hand is)
            for v in self.bm.verts:
                z = v.co.z
                if z > 0.1: v.co.z = 0.1 + (z - 0.1) * 0.4 if z < 0.3 else z - 0.12
                elif z < -0.1: v.co.z = z - 0.12 * min(1, (-0.1 - z) / 0.2)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces); me = bpy.data.meshes.new(name); self.bm.to_mesh(me); self.bm.free(); me.materials.append(mat); o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
        me.set_sharp_from_angle(angle=math.radians(38)); return o


def ring(p, z, r, band='gold', h=0.012): p.lathe([(r * 0.72, z - h), (r * 0.98, z - h * 0.8), (r * 1.12, z - h * 0.35), (r * 1.12, z + h * 0.35), (r * 0.98, z + h * 0.8), (r * 0.72, z + h)], band)
def beads(p, z, r, n=12, s=0.0042, band='gold'):
    for i in range(n): a = i * math.tau / n; c = Vector((r * math.cos(a), r * math.sin(a), z)); p.lathe([(0.0005, -s), (s * 0.75, -s * 0.65), (s, 0), (s * 0.75, s * 0.65), (0.0005, s)], band, 7, c)
def shaft(p, top, bottom, wood, metal, r=0.0135):
    p.lathe([(r, -bottom + 0.1), (r * 1.04, -0.25), (r * 1.08, 0), (r * 1.02, top * 0.6), (r * 0.98, top)], wood, 18, rep=2.4)
    p.lathe([(r * 1.02, -0.085), (r * 1.17, -0.08), (r * 1.19, 0), (r * 1.17, 0.08), (r * 1.02, 0.085)], 'leather', 20, rep=9); ring(p, -0.09, r * 1.4, metal, 0.007); ring(p, 0.09, r * 1.4, metal, 0.007)
    p.lathe([(0.0008, -bottom), (0.005, -bottom + 0.03), (0.0095, -bottom + 0.075), (r * 0.9, -bottom + 0.1), (r * 1.5, -bottom + 0.105), (r * 1.55, -bottom + 0.118), (r * 1.2, -bottom + 0.13), (r * 1.15, -bottom + 0.19), (r, -bottom + 0.2)], metal, 18)
    ring(p, -0.28, r * 1.25, metal, 0.008); ring(p, top * 0.55, r * 1.25, metal, 0.008); beads(p, top * 0.55 + 0.014, r * 1.08, 12, 0.0034, metal)
def socket(p, z, metal, r=0.0135, h=0.1): p.lathe([(r * 1.02, z - h), (r * 1.6, z - h + 0.004), (r * 1.62, z - h + 0.016), (r * 1.22, z - h + 0.024), (r * 1.16, z - h * 0.45), (r * 1.34, z - h * 0.3), (r * 1.75, z - h * 0.18), (r * 1.72, z - h * 0.06), (r * 1.1, z)], metal, 20); beads(p, z - h * 0.24, r * 1.62, 12, 0.0038, metal)
def curve(pts, n=16):
    """A smooth line through the points."""
    P = [Vector(p) for p in pts]; P = [2 * P[0] - P[1]] + P + [2 * P[-1] - P[-2]]; out = []
    for i in range(1, len(P) - 2):
        for k in range(n): t = k / n; a, b, c, d = P[i - 1:i + 3]; out.append(0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return out + [P[-2]]
def taper(n, a, b, k=1.0): return [a + (b - a) * (i / (n - 1)) ** k for i in range(n)]


def skull(p, c, r):
    """A skull facing both ways out of the fork: a cranium pushed into shape, with sockets, nose, cheeks and teeth."""
    for f in (1, -1):
        nu, nv = 30, 30; rows = []
        for j in range(nv + 1):
            th = math.pi * j / nv; row = []
            for i in range(nu):
                ph = math.pi * (i / (nu - 1)) ; d = Vector((math.cos(ph) * math.sin(th), -math.sin(ph) * math.sin(th), -math.cos(th))); q = Vector((d.x * 0.78, d.y * 0.62, d.z)); jaw = max(0.0, -d.z - 0.15); q.x *= 1 - 0.55 * jaw; q.y *= 1 - 0.1 * jaw
                g = lambda x, z, w, h: math.exp(-(((d.x - x) / w) ** 2 + ((d.z - z) / h) ** 2)); push = 0.42 * (g(0.34, 0.02, 0.17, 0.17) + g(-0.34, 0.02, 0.17, 0.17)) + 0.24 * g(0, -0.3, 0.09, 0.14) - 0.09 * (g(0.4, 0.27, 0.3, 0.08) + g(-0.4, 0.27, 0.3, 0.08)) - 0.1 * (g(0.55, -0.24, 0.15, 0.1) + g(-0.55, -0.24, 0.15, 0.1)) + 0.12 * (g(0.62, -0.55, 0.2, 0.2) + g(-0.62, -0.55, 0.2, 0.2))
                if -0.86 < d.z < -0.6: push += 0.05 * (0.5 + 0.5 * math.cos(d.x * 46)) * (1 if abs(d.x) < 0.42 else 0)
                q *= 1 - push * (0.2 + 0.8 * max(0, -d.y)); row.append(c + Vector((q.x * r, q.y * r * f, q.z * r)))
            rows.append(row[::f])
        p.grid(rows, [k * 0.01 for k in range(nv + 1)], 'silver', closed=False)


def zeus(m):
    p = Part(); p.lathe([(0.012, -0.075), (0.0175, -0.07), (0.0185, 0), (0.0175, 0.07), (0.012, 0.075)], 'leather', 20, rep=9)
    for s in (1, -1):
        z = lambda v: v * s; o = lambda pr: [(r, z(h)) for r, h in pr][::s]
        p.lathe(o([(0.012, 0.072), (0.024, 0.074), (0.0275, 0.082), (0.024, 0.09), (0.017, 0.094), (0.019, 0.104), (0.027, 0.114), (0.024, 0.124), (0.01, 0.13)]), 'gold', 22); beads(p, z(0.098), 0.0195, 14, 0.0036)
        for i in range(6): # petals of the bud the lightning grows from
            a = i * math.tau / 6; d = Vector((math.cos(a), math.sin(a), 0)); c = curve([d * 0.017 + Vector((0, 0, z(0.112))), d * 0.037 + Vector((0, 0, z(0.142))), d * 0.034 + Vector((0, 0, z(0.18))), d * 0.05 + Vector((0, 0, z(0.21)))], 6); n = len(c); p.sweep(c, [0.0035 + 0.011 * math.sin(math.pi * min(1, (i2 + 1) / n)) ** 0.8 * (1 - 0.35 * i2 / n) for i2 in range(n)], 'gold', 10, 0.3, up=tuple(d))
        for a in range(3): # three twisted tines that meet again at the tip
            q = []; T = 40
            for k in range(T + 1): t = k / T; w = 0.03 * math.sin(math.pi * min(1, t * 1.02)) ** 0.7; g = a * math.tau / 3 + t * 4.4; q.append(Vector((math.cos(g) * w, math.sin(g) * w, z(0.12 + 0.2 * t))))
            p.sweep(q, taper(T + 1, 0.0066, 0.0016), 'gold', 9, up=(0, 0.3, 1))
        p.sweep([(0, 0, z(0.12 + 0.24 * k / 14)) for k in range(15)], taper(15, 0.008, 0.0008), 'gold', 10)
    return p.done('zeus', m)


def poseidon(m):
    p = Part(); shaft(p, 0.44, 0.78, 'darkwood', 'bronze'); socket(p, 0.46, 'bronze')
    p.sweep(curve([(-0.088, 0, 0.545), (-0.083, 0, 0.5), (-0.045, 0, 0.468), (0, 0, 0.463), (0.045, 0, 0.468), (0.083, 0, 0.5), (0.088, 0, 0.545)], 8), 0.0088, 'bronze', 12, 0.8)
    def prong(x, z0, z1, w):
        n = 10; p.sweep([(x, 0, z0 + (z1 - 0.07 - z0) * i / (n - 1)) for i in range(n)], taper(n, 0.0086, 0.0062), 'bronze', 10); p.blade([(0.005, -0.004), (0.006, 0.0), (w, -0.018), (w * 0.8, 0.006), (w * 0.5, 0.035), (w * 0.22, 0.062), (0.0006, 0.08)], z1 - 0.08, 0.0068, 'bronze', x)
    prong(0, 0.46, 0.715, 0.024); prong(-0.088, 0.54, 0.665, 0.02); prong(0.088, 0.54, 0.665, 0.02)
    for s in (1, -1): # little waves curling off the crossbar
        q = [Vector((s * (0.04 + 0.017 * math.cos(t) * (1 - t / 9)), 0, 0.497 + 0.017 * math.sin(t) * (1 - t / 9))) for t in [i * 0.42 - 1.4 for i in range(16)]]; p.sweep(q, taper(16, 0.0052, 0.0018), 'bronze', 8)
    p.lathe([(0.001, 0.448), (0.0165, 0.452), (0.02, 0.466), (0.0165, 0.48), (0.009, 0.486)], 'bronze', 20); beads(p, 0.466, 0.0205, 14, 0.0036, 'bronze'); return p.done('poseidon', m, (0.33, 0.43, 1.5, 1.45))


def athena(m):
    p = Part(); shaft(p, 0.44, 0.78, 'ash', 'gold'); socket(p, 0.47, 'gold', h=0.12)
    p.lathe([(0.009, 0.462), (0.0125, 0.47), (0.0105, 0.49), (0.007, 0.51), (0.002, 0.53)], 'gold', 16)
    p.blade([(0.007, 0.0), (0.015, 0.012), (0.031, 0.04), (0.034, 0.062), (0.028, 0.1), (0.019, 0.145), (0.009, 0.19), (0.0007, 0.23)], 0.478, 0.0084, 'gold', smooth=3)
    for s in (1, -1): # wings of the owl on the socket
        for k in range(4): a = 0.5 + k * 0.32; p.sweep(curve([(s * 0.013, 0, 0.415 + k * 0.007), (s * (0.03 + 0.004 * k), 0, 0.42 + k * 0.012), (s * (0.047 - 0.006 * k), 0, 0.45 + k * 0.02)], 6), [0.003 + 0.0035 * math.sin(math.pi * i / 12) for i in range(13)], 'gold', 8, 0.5)
    return p.done('athena', m, (0.34, 0.45, 1.4, 1.3))


def ares(m):
    p = Part(); shaft(p, 0.42, 0.78, 'darkwood', 'iron', 0.0145); socket(p, 0.45, 'iron', 0.0145, 0.11)
    p.blade([(0.013, -0.02), (0.016, 0.0), (0.05, 0.035), (0.037, 0.062), (0.049, 0.092), (0.032, 0.122), (0.039, 0.148), (0.022, 0.185), (0.0145, 0.225), (0.0008, 0.285)], 0.45, 0.0125, 'iron', smooth=5)
    p.blade([(0.004, 0.0), (0.012, 0.025), (0.0135, 0.08), (0.0095, 0.15), (0.0006, 0.215)], 0.462, 0.0142, 'coal', smooth=3)
    for s in (1, -1):
        p.sweep(curve([(s * 0.012, 0, 0.445), (s * 0.05, 0, 0.43), (s * 0.072, 0, 0.452), (s * 0.07, 0, 0.492)], 7), taper(22, 0.0085, 0.001), 'iron', 10, 0.7)
    for i in range(6): a = i * math.tau / 6; d = Vector((math.cos(a), math.sin(a), 0)); p.sweep([d * 0.014 + Vector((0, 0, 0.37)), d * 0.026 + Vector((0, 0, 0.373)), d * 0.036 + Vector((0, 0, 0.384))], [0.0055, 0.0035, 0.0005], 'iron', 8, up=(0, 0, 1))
    return p.done('ares', m)


def hades(m):
    p = Part(); shaft(p, 0.42, 0.78, 'iron', 'iron', 0.014); socket(p, 0.45, 'silver', 0.014, 0.1)
    for s in (1, -1):
        c = curve([(s * 0.006, 0, 0.445), (s * 0.05, 0, 0.468), (s * 0.077, 0, 0.52), (s * 0.062, 0, 0.6), (s * 0.034, 0, 0.665), (s * 0.04, 0, 0.725)], 8); n = len(c); p.sweep(c, [0.0105 * (1 - (i / (n - 1)) ** 2.2) + 0.0006 for i in range(n)], 'iron', 12, 0.65)
        for k, t in ((14, 1), (20, 0.8), (26, 0.6)): b = Vector(c[k]); p.sweep([b, b + Vector((s * 0.014 * t, 0, 0.004)), b + Vector((s * 0.026 * t, 0, 0.018))], [0.006 * t, 0.004 * t, 0.0004], 'iron', 7, 0.6)
    skull(p, Vector((0, 0, 0.482)), 0.03)
    return p.done('hades', m, (0.33, 0.43, 1.45, 1.3))


def artemis(m):
    p = Part(); p.lathe([(0.011, -0.075), (0.0165, -0.07), (0.0172, 0), (0.0165, 0.07), (0.011, 0.075)], 'leather', 20, rep=9); ring(p, 0.08, 0.018, 'silver', 0.008); ring(p, -0.08, 0.018, 'silver', 0.008)
    for s in (1, -1): # limbs that bend back towards the archer (+Y) and curl forward at the ends
        c = curve([(0, 0, s * 0.07), (0, -0.014, s * 0.14), (0, 0.004, s * 0.26), (0, 0.075, s * 0.39), (0, 0.125, s * 0.47), (0, 0.12, s * 0.53), (0, 0.088, s * 0.55)], 8); n = len(c)
        p.sweep(c, [0.021 * (1 - 0.66 * (i / (n - 1)) ** 1.3) for i in range(n)], 'silver', 16, 0.42, up=(0, 1, 0.001))
        for k in (9, 17, 25): r = Vector(c[k]); w = 0.0225 - 0.0004 * k; p.lathe([(w * 0.6, -0.007), (w * 0.95, -0.005), (w, 0), (w * 0.95, 0.005), (w * 0.6, 0.007)], 'gold', 18, r)
        for g in (1, -1): p.sweep(curve([(0, -0.012, s * 0.1), (g * 0.018, -0.026, s * 0.125), (g * 0.014, -0.034, s * 0.16), (0, -0.026, s * 0.175)], 6), taper(19, 0.0042, 0.0014), 'silver', 8)
    # no string here: the game draws it, because it moves (weapon.js setString, tied at STRING = (0, 0.123, +-0.505))
    p.sweep(curve([(-0.034, -0.012, 0.118), (-0.03, -0.02, 0.094), (0, -0.03, 0.084), (0.03, -0.02, 0.094), (0.034, -0.012, 0.118)], 6), [0.0006 + 0.0058 * math.sin(math.pi * i / 24) for i in range(25)], 'silver', 10) # the crescent above the hand
    return p.done('artemis', m)


def arms_material():
    m = bpy.data.materials.get('GodArms') or bpy.data.materials.new('GodArms'); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); N, L = t.nodes.new, t.links.new; pic = {}
    out = N('ShaderNodeOutputMaterial'); b = N('ShaderNodeBsdfPrincipled'); L(b.outputs[0], out.inputs[0])
    for q in ('base', 'orm', 'nor', 'emit'): pic[q] = N('ShaderNodeTexImage'); pic[q].image = bpy.data.images['arms_' + q]
    sp = N('ShaderNodeSeparateColor'); nm = N('ShaderNodeNormalMap'); L(pic['base'].outputs[0], b.inputs['Base Color']); L(pic['orm'].outputs[0], sp.inputs[0]); L(sp.outputs[1], b.inputs['Roughness']); L(sp.outputs[2], b.inputs['Metallic'])
    L(pic['nor'].outputs[0], nm.inputs[1]); L(nm.outputs[0], b.inputs['Normal']); L(pic['emit'].outputs[0], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = 3.0; m.use_backface_culling = True
    return m


def build():
    sc = bpy.data.scenes.get('Arms') or bpy.data.scenes.new('Arms'); bpy.context.window.scene = sc
    for o in list(sc.objects): bpy.data.objects.remove(o)
    sheet(); m = arms_material()
    return [f(m) for f in (poseidon, athena, hades, artemis)] # zeus throws with his bare hands; ares (a war spear) rests with his god


def export_arms():
    sc = bpy.data.scenes['Arms']; bpy.context.window.scene = sc; keep = {o.name: o.matrix_world.copy() for o in sc.objects if o.type == 'MESH'}
    for o in sc.objects: o.select_set(o.type == 'MESH'); o.location = (0, 0, 0) if o.type == 'MESH' else o.location; o.rotation_euler = (0, 0, 0) if o.type == 'MESH' else o.rotation_euler
    bpy.context.view_layer.update(); bpy.ops.export_scene.gltf(filepath=ROOT + r'\models\god-arms.glb', export_format='GLB', use_selection=True, use_active_scene=True, export_yup=True, export_image_format='WEBP', export_image_quality=88, export_tangents=False, export_animations=False)
    return {o.name: len(o.data.loop_triangles) if o.data.loop_triangles else len(o.data.polygons) for o in sc.objects if o.type == 'MESH'}
