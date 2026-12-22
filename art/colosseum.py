# Builds the Colosseum in Blender. Run inside Blender (blender-studio run_python: exec(open(...).read())).
# Blender (x, y, z) = game (x, -z, y). The ring is made of 12 sectors of 30 degrees: each part is modelled once, flat, then bent round the arena.
# Cover pieces come from maps-fleche.js (art/colosseum.json, written by scripts/dump-layout.mjs), so what you see is what you hit.
import bpy, bmesh, math, json, random, os
import numpy as np
from mathutils import Vector, Matrix

ROOT = os.getcwd()
R = 26.0; SECT = 12; W = 2 * math.pi * R / SECT  # a sector is 13.6 m wide at the wall
rnd = random.Random(7)
S = bpy.data.scenes.get('Colosseum') or bpy.data.scenes.new('Colosseum')

MATS = ['Travertine', 'DarkMarble', 'Bronze', 'Iron', 'Sand', 'Slab', 'Meander', 'Relief', 'ClothBlue', 'ClothRed', 'Ember', 'Pitch', 'Bone']
MI = {n: i for i, n in enumerate(MATS)}
TILE = {'Travertine': 3.0, 'DarkMarble': 2.4, 'Bronze': 1.0, 'Iron': 1.0, 'Sand': 3.2, 'Slab': 3.0, 'Pitch': 1.0, 'Bone': 2.4, 'Ember': 1.0}


class Part:
    """A mesh being built: faces carry a material and, when given, their own picture coordinates; the rest is mapped by the metre."""
    def __init__(self):
        self.bm = bmesh.new(); self.uv = self.bm.loops.layers.uv.new('UVMap'); self.done = self.bm.faces.layers.int.new('mapped')

    def face(self, pts, mat, uvs=None):
        f = self.bm.faces.new([self.bm.verts.new(p) for p in pts]); f.material_index = MI[mat]
        if uvs:
            for l, c in zip(f.loops, uvs): l[self.uv].uv = c
            f[self.done] = 1
        return f

    def box(self, x0, x1, y0, y1, z0, z1, mat, bevel=0.025, nx=1):
        """A block; nx cuts it along x so it can bend."""
        g = bmesh.ops.create_cube(self.bm, size=1); v = g['verts']
        for p in v: p.co = Vector(((x0 + x1) / 2 + p.co.x * (x1 - x0), (y0 + y1) / 2 + p.co.y * (y1 - y0), (z0 + z1) / 2 + p.co.z * (z1 - z0)))
        fs = {f for p in v for f in p.link_faces}
        for f in fs: f.material_index = MI[mat]
        es = list({e for p in v for e in p.link_edges})
        if bevel > 0:
            b = min(bevel, 0.4 * min(x1 - x0, y1 - y0, z1 - z0))
            r = bmesh.ops.bevel(self.bm, geom=es, offset=b, segments=1, affect='EDGES', profile=0.5, clamp_overlap=True)
            for f in r['faces']: f.material_index = MI[mat]
        if nx > 1:
            for i in range(1, nx):
                x = x0 + (x1 - x0) * i / nx
                geo = [e for e in self.bm.edges if e.is_valid and min(a.co.x for a in e.verts) < x - 1e-6 < max(a.co.x for a in e.verts) and x0 - 1e-5 <= min(a.co.x for a in e.verts) and max(a.co.x for a in e.verts) <= x1 + 1e-5 and all(y0 - 1e-5 <= a.co.y <= y1 + 1e-5 and z0 - 1e-5 <= a.co.z <= z1 + 1e-5 for a in e.verts)]
                fs = {f for e in geo for f in e.link_faces}; vs = {a for e in geo for a in e.verts}
                bmesh.ops.bisect_plane(self.bm, geom=list(vs) + geo + list(fs), plane_co=(x, 0, 0), plane_no=(1, 0, 0))

    def prism(self, prof, x0, x1, mat, nx=8, caps=True, mats=None):
        """An outline [(y, z), ...] pulled along x. mats: a material per outline segment."""
        n = len(prof); cols = [[self.bm.verts.new((x0 + (x1 - x0) * i / nx, y, z)) for y, z in prof] for i in range(nx + 1)]
        for i in range(nx):
            for k in range(n - 1):
                f = self.bm.faces.new((cols[i][k], cols[i + 1][k], cols[i + 1][k + 1], cols[i][k + 1])); f.material_index = MI[(mats[k] if mats else mat)]
        if caps:
            for c, flip in ((cols[0], 1), (cols[-1], 0)):
                try:
                    f = self.bm.faces.new([self.bm.verts.new(v.co) for v in (reversed(c) if not flip else c)]); f.material_index = MI[mat]
                except ValueError: pass

    def block(self, x0, x1, y0, y1, prof, mat, mats=None, top=True):
        """Mouldings run round a rectangle: prof [(offset outward, z), ...] from the bottom up, corners mitred."""
        loops = [[self.bm.verts.new(p) for p in ((x0 - o, y0 - o, z), (x1 + o, y0 - o, z), (x1 + o, y1 + o, z), (x0 - o, y1 + o, z))] for o, z in prof]
        for k in range(len(prof) - 1):
            for q in range(4):
                f = self.bm.faces.new((loops[k][q], loops[k][(q + 1) % 4], loops[k + 1][(q + 1) % 4], loops[k + 1][q])); f.material_index = MI[(mats[k] if mats else mat)]
        if top: f = self.bm.faces.new(loops[-1]); f.material_index = MI[mat]

    def lathe(self, prof, cx, cy, seg, mat, sx=1.0, flutes=0, depth=0.06, zone=None, mats=None, cap=True):
        """A turned shape; flutes are cut between the heights in `zone`."""
        if flutes: seg = flutes * 4
        rows = []
        for r, z in prof:
            row = []
            for i in range(seg):
                a = 2 * math.pi * i / seg; q = r
                if flutes and zone and zone[0] <= z <= zone[1]: q = r * (1 - depth * (0.5 - 0.5 * math.cos(flutes * a)) ** 0.7)
                row.append(self.bm.verts.new((cx + math.cos(a) * q * sx, cy + math.sin(a) * q, z)))
            rows.append(row)
        for k in range(len(rows) - 1):
            for i in range(seg):
                f = self.bm.faces.new((rows[k][i], rows[k][(i + 1) % seg], rows[k + 1][(i + 1) % seg], rows[k + 1][i])); f.material_index = MI[(mats[k] if mats else mat)]; f.smooth = True
        if cap: f = self.bm.faces.new(rows[-1]); f.material_index = MI[mats[-1] if mats else mat]

    def arch(self, x0, x1, y0, y1, z0, z1, cx, rx, rz, spring, mat, back=None, n=14, trim=True, inner=None):
        """A wall x0..x1 with a round-headed opening; back: a material closes the opening at y1 (a niche)."""
        inner = inner or mat
        P = [(cx - rx, z0)] + [(cx - rx * math.cos(math.pi * i / n), spring + rz * math.sin(math.pi * i / n)) for i in range(n + 1)] + [(cx + rx, z0)]
        for y, s in ((y0, 1), (y1, -1)):
            for a, b in ((x0, cx - rx), (cx + rx, x1)):
                q = [(a, y, z0), (b, y, z0), (b, y, z1), (a, y, z1)]; self.face(q if s > 0 else q[::-1], mat)
            for i in range(1, len(P) - 2):
                (xa, za), (xb, zb) = P[i], P[i + 1]; q = [(xa, y, za), (xb, y, zb), (xb, y, z1), (xa, y, z1)]; self.face(q if s > 0 else q[::-1], mat)
        for i in range(len(P) - 1):
            (xa, za), (xb, zb) = P[i], P[i + 1]; self.face([(xa, y0, za), (xa, y1, za), (xb, y1, zb), (xb, y0, zb)], inner)
        self.face([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], mat)
        if back:
            for i in range(1, len(P) - 2):
                (xa, za), (xb, zb) = P[i], P[i + 1]; self.face([(xa, y1 - 0.02, z0), (xb, y1 - 0.02, z0), (xb, y1 - 0.02, zb), (xa, y1 - 0.02, za)], back)
        if trim:  # the ring of wedge stones and its keystone
            t = 0.16
            for i in range(n):
                g = 0.012
                a0, a1 = math.pi * i / n + g, math.pi * (i + 1) / n - g; key = i in (n // 2 - 1, n // 2); h = t * (1.7 if key else 1.25) * 1.6; d = 0.09 if key else 0.05
                pt = lambda a, e: (cx - (rx + e * rx / rz) * math.cos(a), spring + (rz + e) * math.sin(a))
                q = [pt(a0, 0), pt(a1, 0), pt(a1, h), pt(a0, h)]; f = [(x, y0 - d, z) for x, z in q]; b = [(x, y0 + 0.01, z) for x, z in q]
                self.face(f, mat); [self.face([f[k], b[k], b[(k + 1) % 4], f[(k + 1) % 4]], mat) for k in range(4)]

    def finish(self, name, bend=False, tint=None, mat_xform=None):
        bm = self.bm; bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bm.normal_update()
        rad = lambda y: (R + y) / R if bend else 1.0
        for f in bm.faces:
            if f[self.done]: continue
            n = f.normal; m = MATS[f.material_index]; t = TILE.get(m, 2.0)
            for l in f.loops:
                p = l.vert.co; x = p.x * rad(p.y)
                if abs(n.z) >= max(abs(n.x), abs(n.y)): u = (x, p.y)
                elif abs(n.y) >= abs(n.x): u = (x, p.z)
                else: u = (p.y, p.z)
                l[self.uv].uv = (u[0] / t, u[1] / t)
        if bend:
            for v in bm.verts:
                th = v.co.x / R; r = R + v.co.y; v.co.x, v.co.y = r * math.sin(th), r * math.cos(th)
        me = bpy.data.meshes.get(name) or bpy.data.meshes.new(name); want = [f.material_index for f in bm.faces]; bm.to_mesh(me); bm.free()
        idx = np.array(want, np.int32); used = sorted(set(want)); me.materials.clear()  # (clearing the list also resets every face's number)
        for u in used: me.materials.append(bpy.data.materials.get('CO_' + MATS[u]) or bpy.data.materials.new('CO_' + MATS[u]))
        re = {u: i for i, u in enumerate(used)}; me.polygons.foreach_set('material_index', np.array([re[i] for i in idx], np.int32))
        me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool)); me.set_sharp_from_angle(angle=math.radians(34)); me.update()
        o = bpy.data.objects.get(name) or bpy.data.objects.new(name, me); o.data = me
        if o.name not in S.collection.all_objects: S.collection.objects.link(o)
        paint(me, tint)
        return o


def paint(me, tint):
    """Broad stains so tiled stone never looks tiled: a soft noise in the vertex colours (the game multiplies the picture by it)."""
    from mathutils import noise
    n = len(me.vertices); co = np.empty(n * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3); c = np.ones((n, 4), np.float32)
    for i, p in enumerate(co):
        v = Vector(p); a = noise.fractal(v * 0.22, 1.0, 2.0, 3) * 0.5 + noise.fractal(v * 0.9 + Vector((9, 3, 1)), 1.0, 2.0, 2) * 0.22; k = 0.86 + 0.34 * a
        soot = 1.0 if tint is None else tint(p); c[i, :3] = np.clip(np.array([k, k * (0.985 + 0.02 * a), k * (0.95 + 0.05 * a)]) * soot, 0.12, 1.0)
    at = me.color_attributes.get('Col') or me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); at.data.foreach_set('color', c.ravel()); me.color_attributes.active_color = at


COLUMN = lambda r, h: [(r * 1.42, 0), (r * 1.42, 0.12), (r * 1.36, 0.14), (r * 1.4, 0.2), (r * 1.32, 0.27), (r * 1.1, 0.29), (r * 1.2, 0.35), (r * 1.08, 0.41), (r, 0.44), (r, 0.46), (r * 0.99, h * 0.4), (r * 0.86, h - 0.42), (r * 0.86, h - 0.4), (r * 0.93, h - 0.38), (r * 0.88, h - 0.35), (r * 0.9, h - 0.3), (r * 1.26, h - 0.12), (r * 1.3, h - 0.1), (r * 1.3, h)]


def column(P, x, y, z, r, h, mat='Travertine', sx=1.0, flutes=16):
    pr = COLUMN(r, h); P.lathe([(a, z + b) for a, b in pr], x, y, 24, mat, sx=sx, flutes=flutes, depth=0.13, zone=(z + 0.455, z + h - 0.405))
    P.box(x - r * 1.45 * sx, x + r * 1.45 * sx, y - r * 1.45, y + r * 1.45, z + h, z + h + 0.12, mat, 0.02)


# ------------------------------------------------------------------ the wall round the sand
def podium(gate):
    P = Part(); g = 3.35 if gate else 0
    spans = [(-W / 2, -g), (g, W / 2)] if gate else [(-W / 2, W / 2)]
    for a, b in spans:
        nx = 8 if not gate else 4
        P.prism([(0.9, 0), (0, 0), (0, 0.42), (0.05, 0.47), (0.05, 0.56), (0.17, 0.62), (0.17, 2.86), (0.1, 2.9), (0.1, 2.98)], a, b, 'Travertine', nx, False, ['Travertine', 'Travertine', 'Travertine', 'Travertine', 'Travertine', 'DarkMarble', 'Travertine', 'Travertine'])
        n = round((b - a) * nx); h = 0.24; k = max(1, round((b - a) / h))
        for i in range(nx):  # the key pattern under the cornice
            u0, u1 = k * i / nx, k * (i + 1) / nx; xa, xb = a + (b - a) * i / nx, a + (b - a) * (i + 1) / nx
            P.face([(xa, 0.1, 2.98), (xb, 0.1, 2.98), (xb, 0.1, 2.98 + h), (xa, 0.1, 2.98 + h)], 'Meander', [(u0, 0), (u1, 0), (u1, 1), (u0, 1)])
        P.prism([(0.1, 3.22), (0.02, 3.25), (0.02, 3.3), (-0.06, 3.38), (-0.12, 3.4), (-0.12, 3.54), (-0.08, 3.6), (1.0, 3.6)], a, b, 'Travertine', nx, False)
        for i in range(round((b - a) / 0.34)):  # dentils
            x = a + 0.17 + i * 0.34; P.box(x - 0.085, x + 0.085, -0.02, 0.12, 3.235, 3.35, 'Travertine', 0.0)
    bay = W / 4
    for i in range(-2, 3):
        x = i * bay
        if gate and abs(x) < 4.4: continue
        half = 0.34; xa, xb = max(-W / 2, x - half), min(W / 2, x + half)
        P.box(xa, xb, 0.02, 0.2, 0.56, 2.72, 'Travertine', 0.03)
        for f in range(4):
            fx = x - 0.21 + f * 0.14
            if xa + 0.03 < fx < xb - 0.03: P.box(fx - 0.035, fx + 0.035, -0.012, 0.05, 0.72, 2.5, 'Travertine', 0.018)
        P.box(max(-W / 2, x - 0.4), min(W / 2, x + 0.4), -0.02, 0.2, 2.66, 2.88, 'Travertine', 0.04)
    for i in range(4):
        x = (i - 1.5) * bay
        if gate and abs(x) < 3.4: continue
        if (i + (1 if gate else 0)) % 2 == 0 or gate:  # a bronze shield on the dark panel
            P.lathe([(0.52, 0), (0.52, 0.03), (0.47, 0.055), (0.44, 0.04), (0.38, 0.045), (0.2, 0.12), (0.17, 0.17), (0.08, 0.21), (0.0, 0.215)][:-1], 0, 0, 32, 'Bronze')
            vs = [v for v in P.bm.verts if v.is_valid and abs(v.co.x) < 0.6 and abs(v.co.y) < 0.6 and v.co.z < 0.25 and not v.tag and len(v.link_faces) and all(MATS[f.material_index] == 'Bronze' for f in v.link_faces)]
            for v in vs: v.co = Vector((x + v.co.x, 0.17 - v.co.z, 1.72 + v.co.y)); v.tag = True
        else:
            P.box(x - 0.62, x + 0.62, 0.1, 0.2, 0.95, 2.5, 'DarkMarble', 0.05); P.box(x - 0.5, x + 0.5, 0.085, 0.12, 1.07, 2.38, 'Relief', 0.0)
    for a, b in spans:  # the bronze rail
        n = max(2, round((b - a) / 1.7))
        for i in range(n + 1):
            x = min(b - 0.04, max(a + 0.04, a + (b - a) * i / n)); P.lathe([(0.05, 3.6), (0.035, 3.66), (0.03, 4.3), (0.055, 4.36), (0.03, 4.42)], x, 0.2, 8, 'Bronze')
        for z in (3.95, 4.3): P.prism([(0.18, z - 0.02), (0.18, z + 0.02), (0.22, z + 0.02), (0.22, z - 0.02), (0.18, z - 0.02)], a, b, 'Bronze', nx, False)
    if gate:
        P.arch(-2.55, 2.55, 0.55, 2.0, 0, 4.75, 0, 1.75, 1.75, 2.35, 'Travertine', None, 16, True, 'DarkMarble')
        for sx in (-1, 1):
            P.block(min(sx * 2.62, sx * 3.35), max(sx * 2.62, sx * 3.35), 0.02 + 0.03, 0.78, [(0.02, 0), (0.02, 0.5), (-0.03, 0.55), (-0.03, 0.62)], 'Travertine'); column(P, sx * 2.98, 0.42, 0.62, 0.27, 4.0)
            P.box(min(sx * 2.4, sx * 3.4), max(sx * 2.4, sx * 3.4), 0.75, 2.6, 0, 4.75, 'Travertine', 0.02)
        P.prism([(2.6, 4.75), (0.08, 4.75), (0.08, 4.95), (0.03, 4.97), (0.03, 5.02), (0.12, 5.04), (0.12, 5.46), (0.02, 5.5), (-0.1, 5.6), (-0.1, 5.68), (2.6, 5.68)], -3.55, 3.55, 'Travertine', 6)
        P.face([(-3.4, 0.11, 5.09), (3.4, 0.11, 5.09), (3.4, 0.11, 5.42), (-3.4, 0.11, 5.42)], 'Meander', [(0, 0), (21, 0), (21, 1), (0, 1)])
        ap = 7.15
        for y in (0.22,): P.face([(-3.3, y, 5.68), (3.3, y, 5.68), (0, y, ap - 0.1)], 'DarkMarble')
        P.face([(3.4, 2.6, 5.68), (-3.4, 2.6, 5.68), (0, 2.6, ap)], 'Travertine')
        for sx in (-1, 1):  # the sloping cornices
            a, b = Vector((sx * 3.62, 0, 5.68)), Vector((0, 0, ap + 0.04)); d = (b - a).normalized(); up = Vector((-d.z * sx, 0, d.x * sx)); prof = [(2.6, 0), (0.1, 0), (0.1, 0.07), (-0.08, 0.13), (-0.08, 0.22), (2.6, 0.22), (2.6, 0)]
            for k in range(len(prof) - 1):
                (y0, h0), (y1, h1) = prof[k], prof[k + 1]; q = [a + up * h0 + Vector((0, y0, 0)), b + up * h0 + Vector((0, y0, 0)), b + up * h1 + Vector((0, y1, 0)), a + up * h1 + Vector((0, y1, 0))]
                P.face([tuple(v) for v in (q if sx < 0 else q[::-1])], 'Travertine')
        for x, z in ((0, ap + 0.2), (-3.5, 5.86), (3.5, 5.86)): P.lathe([(0.16, z), (0.1, z + 0.08), (0.2, z + 0.3), (0.13, z + 0.52), (0.02, z + 0.8)], x, 0.3, 10, 'Bronze')
        P.lathe([(0.45, 0), (0.45, 0.03), (0.38, 0.06), (0.2, 0.1), (0.06, 0.18)], 0, 0, 28, 'Bronze')
        for v in P.bm.verts:
            if v.is_valid and not v.tag and abs(v.co.x) < 0.5 and abs(v.co.y) < 0.5 and v.co.z < 0.2 and v.link_faces and all(MATS[f.material_index] == 'Bronze' for f in v.link_faces): v.co = Vector((v.co.x, 0.22 - v.co.z, 6.2 + v.co.y)); v.tag = True
        for i in range(9): x = -1.6 + i * 0.4; P.lathe([(0.04, 0.05), (0.04, 4.05)], x, 1.45, 8, 'Iron')  # the portcullis
        for z in (0.5, 1.2, 1.9, 2.6, 3.3): P.box(-1.75, 1.75, 1.42, 1.48, z - 0.045, z + 0.045, 'Iron', 0.01)
        P.box(-1.8, 1.8, 1.9, 2.0, 0, 4.2, 'Pitch', 0)
    o = P.finish('CO_podium_' + ('gate' if gate else 'wall'), True); return o


# ------------------------------------------------------------------ the seats
def cavea():
    P = Part(); rise, run = 0.44, 0.74; prof = [(0.9, 3.6)]; y, z = 0.9, 3.6
    def rows(n):
        nonlocal y, z
        for _ in range(n): prof.extend([(y, z + rise - 0.1), (y - 0.045, z + rise - 0.09), (y - 0.045, z + rise - 0.01), (y - 0.03, z + rise), (y + run, z + rise)]); y += run; z += rise
    y0, z0 = y, z; rows(9); P.prism(prof, -W / 2, W / 2, 'Travertine', 10, False); y1, z1 = y, z
    for i in range(9):  # half steps: the aisles
        for sx in (-1, 1): P.box(min(sx * W / 2, sx * (W / 2 - 0.5)), max(sx * W / 2, sx * (W / 2 - 0.5)), y0 + i * run - run * 0.5, y0 + i * run + 0.02, z0 + i * rise, z0 + i * rise + rise * 0.5, 'Travertine', 0.02)
    # the wall between the tiers, with doorways and lamp niches
    zt = z1 + 2.7; bay = W / 4; f = (R + y1) / R
    for i in range(4): cx = (i - 1.5) * bay; P.arch(cx - bay / 2, cx + bay / 2, y1, y1 + 0.75, z1, zt, cx, 0.62 / f if i % 3 else 0.42 / f, 0.62 if i % 3 else 0.42, z1 + 1.35, 'Travertine', 'Pitch' if i % 3 else 'DarkMarble', 10)
    P.prism([(y1, zt - 0.02), (y1 - 0.06, zt), (y1 - 0.16, zt + 0.12), (y1 - 0.16, zt + 0.24), (y1 + 1.3, zt + 0.24)], -W / 2, W / 2, 'Travertine', 10, False)
    prof = [(y1 + 1.25, zt + 0.24)]; y, z = y1 + 1.25, zt + 0.24; y2, z2 = y, z; rows(8); prof.append((y + 0.2, z)); P.prism(prof, -W / 2, W / 2, 'Travertine', 10, False)
    for i in range(8):
        for sx in (-1, 1): P.box(min(sx * W / 2, sx * (W / 2 - 0.42)), max(sx * W / 2, sx * (W / 2 - 0.42)), y2 + i * run - run * 0.5, y2 + i * run + 0.02, z2 + i * rise, z2 + i * rise + rise * 0.5, 'Travertine', 0.02)
    P.finish('CO_seats', True); return y1, z1, y, z


# ------------------------------------------------------------------ the arcade on top, whole or ruined
def arcade(name, y, z, broken):
    P = Part(); f = (R + y) / R; bay = W / 4; r2 = random.Random(name); top = 6.4
    keep = {0: [1, 1, 1, 1], 1: [1, 1, 1, 0.55], 2: [0.45, 0, 0.35, 1]}[broken]
    for i in range(4):
        cx = (i - 1.5) * bay; k = keep[i]
        if k == 1:
            P.arch(cx - bay / 2, cx + bay / 2, y, y + 1.5, z, z + top, cx, 1.42 / f, 1.42, z + 3.4, 'Travertine')
            P.box(cx - bay / 2, cx + bay / 2, y - 0.02, y + 1.52, z + 3.28, z + 3.42, 'Travertine', 0.0) if False else None
        elif k > 0:  # a broken pier: blocks laid in courses, fewer the higher they go
            for c in range(int(top * k / 0.55)):
                w = bay * 0.5 * (0.9 - 0.62 * c / (top * k / 0.55)) * (0.8 + 0.4 * r2.random()); side = -1 if (i < 3 and keep[i + 1] != 1) or i == 3 else 1; xe = cx + side * bay / 2
                P.box(min(xe, xe - side * w), max(xe, xe - side * w), y + 0.05 * r2.random(), y + 1.45, z + c * 0.55, z + c * 0.55 + 0.545, 'Travertine', 0.05)
        else:
            for _ in range(9): s = 0.3 + 0.5 * r2.random(); x = cx + (r2.random() - 0.5) * bay * 0.8; yy = y + r2.random() * 1.2; P.box(x - s / 2, x + s / 2, yy, yy + s, z - 0.02, z + s * 0.7, 'Travertine', 0.06)
    for i in range(5):
        whole = (i > 0 and keep[i - 1] == 1) or (i < 4 and keep[i] == 1); x = (i - 2) * bay
        if not whole or i == 4: continue
        P.box(x - 0.36 / f, x + 0.36 / f, y - 0.5, y + 0.05, z, z + 0.5, 'Travertine', 0.03); column(P, x, y - 0.2, z + 0.5, 0.26, top - 0.75, sx=1 / f, flutes=12)
    whole = [i for i in range(4) if keep[i] == 1]
    if whole:
        a, b = (whole[0] - 2) * bay, (whole[-1] - 1) * bay; t = z + top; n = 2 * len(whole)
        P.prism([(y + 1.5, t), (y - 0.45, t), (y - 0.45, t + 0.3), (y - 0.38, t + 0.34), (y - 0.38, t + 0.74), (y - 0.5, t + 0.8), (y - 0.72, t + 0.95), (y - 0.72, t + 1.06), (y + 1.6, t + 1.06), (y + 1.6, t)], a, b, 'Travertine', n)
        t += 1.06; bw = 0.95 / f; cols = round((b - a) / bw)
        laid = {(c0, q0) for c0 in (-1,) for q0 in range(-1, cols + 1)}
        for c in range(4):  # the attic: big blocks, some gone; none without the course below it
            for q in range(cols):
                edge = min(q, cols - 1 - q) if broken else 9; gone = 0.03 + c * 0.04 + (0.55 if broken and edge < c * 1.4 else 0)
                if r2.random() < gone and c > 0: continue
                off = 0.5 * bw * (c % 2); x = a + q * bw + off
                if x + bw > b + 0.01 or not ((c - 1, q) in laid and (c - 1, q + (1 if c % 2 else -1)) in laid or c == 0): continue
                laid.add((c, q))
                P.box(x + 0.006, x + bw - 0.006, y + 0.1, y + 1.2, t + c * 0.62, t + c * 0.62 + 0.612, 'Travertine', 0.035)
    return P.finish(name, True)


# ------------------------------------------------------------------ fire bowls and the great altar
def bowl(P, x, y, z, s, mat='Bronze', sx=1.0):
    P.lathe([(0.34 * s, z), (0.34 * s, z + 0.06 * s), (0.2 * s, z + 0.12 * s), (0.11 * s, z + 0.26 * s), (0.15 * s, z + 0.36 * s), (0.1 * s, z + 0.44 * s), (0.3 * s, z + 0.55 * s), (0.56 * s, z + 0.74 * s), (0.68 * s, z + 0.96 * s), (0.74 * s, z + 1.0 * s), (0.72 * s, z + 1.05 * s), (0.62 * s, z + 1.02 * s), (0.5 * s, z + 0.86 * s)], x, y, 28, mat, sx=sx, cap=False)
    P.lathe([(0.52 * s, z + 0.88 * s), (0.3 * s, z + 0.96 * s), (0.08 * s, z + 1.0 * s)], x, y, 14, 'Ember')


def rail_bowl():
    P = Part(); P.block(-0.46, 0.46, -0.02, 0.9, [(0, 3.6), (0, 3.72), (-0.06, 3.76), (-0.06, 3.86), (0, 3.92), (0, 3.98)], 'DarkMarble'); bowl(P, 0, 0.44, 3.98, 0.82); return P.finish('CO_bowl', True)


# ------------------------------------------------------------------ the pillars and the great fire (round, and as wide as the server's circles)
def turned(P, prof, seg, flutes=0, zones=(), depth=0.05, top=None, cap='Travertine', reps=None):
    """A turned shape. prof: [(radius, height, material of the stretch above it, picture)]; picture = None (by the metre) or (repeats round, v0, v1).
    top(angle) -> the height a broken end reaches there; the stretch above the last band is squeezed to it."""
    rows = []; seg = flutes * 4 if flutes else seg; zt = prof[-1][1]; zb = max([z for r, z, *_ in prof if z < zt * 0.75] or [0])
    for r, z, *_ in prof:
        row = []
        for i in range(seg):
            a = 2 * math.pi * i / seg; q = r; h = z
            if flutes and any(lo <= z <= hi for lo, hi in zones): q = r * (1 - depth * (0.5 - 0.5 * math.cos(flutes * a)) ** 0.6)
            if top and z > zb: h = zb + (z - zb) * (top(a) - zb) / (zt - zb)
            row.append((math.cos(a) * q, math.sin(a) * q, h))
        rows.append(row)
    for k in range(len(rows) - 1):
        (r0, z0, mat, pic), (r1, z1, *_) = prof[k], prof[k + 1]; t = TILE.get(mat, 2.0); n = pic[0] if pic else max(1, round(2 * math.pi * max(r0, r1) / t)); flat = abs(z1 - z0) < abs(r1 - r0)
        s0 = sum(math.hypot(prof[j + 1][0] - prof[j][0], prof[j + 1][1] - prof[j][1]) for j in range(k)); s1 = s0 + math.hypot(r1 - r0, z1 - z0); v0, v1 = (pic[1], pic[2]) if pic else (s0 / t, s1 / t)
        for i in range(seg):
            j = (i + 1) % seg; q = [rows[k][i], rows[k][j], rows[k + 1][j], rows[k + 1][i]]; u0, u1 = n * i / seg, n * (i + 1) / seg; P.face(q, mat, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
    if cap:  # the end: rings of rubble inside a break, a flat disc otherwise
        from mathutils import noise
        last = rows[-1]; c = [(p[0], p[1], p[2]) for p in last]; t = TILE.get(cap, 2.0); rings = (0.82, 0.55, 0.28) if top or top is not None else ()
        for k in rings:
            new = [(p[0] * k, p[1] * k, p[2] * 0.55 + (sum(q[2] for q in last) / seg) * 0.45 - 0.12 + 0.3 * noise.noise(Vector((p[0] * k * 2.1, p[1] * k * 2.1, 3.3)))) for p in last]
            for i in range(seg): j = (i + 1) % seg; q = [c[i], c[j], new[j], new[i]]; P.face(q, cap, [(p[0] / t, p[1] / t) for p in q])
            c = new
        P.face(c, cap, [(p[0] / t, p[1] / t) for p in c])


def foot(P, r0, r1, z=0.02):
    """The ring of paving a pillar stands on."""
    n = 64; reps = round(2 * math.pi * r1 / 0.8)
    for i in range(n):
        a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n; c = lambda r, a, h: (r * math.cos(a), r * math.sin(a), h); u0, u1 = reps * i / n * 0.33, reps * (i + 1) / n * 0.33
        P.face([c(r0, a0, z), c(r1, a0, z), c(r1, a1, z), c(r0, a1, z)], 'Slab', [(u0, 0), (u0, (r1 - r0) / 1.4), (u1, (r1 - r0) / 1.4), (u1, 0)]); P.face([c(r1, a0, z), c(r1 + 0.03, a0, 0), c(r1 + 0.03, a1, 0), c(r1, a1, z)], 'Slab', [(u0, 0.9), (u0, 0.93), (u1, 0.93), (u1, 0.9)])


def pillar(name, R, stone, trim, fire=True, h=7.2):
    """A whole one: base, fluted shaft with a golden band at shoulder height above the players, a wide capital, a fire bowl."""
    P = Part(); k = R; n = round(2 * math.pi * k / 0.34)
    prof = [(k, 0, stone, None), (k, 0.2, stone, None), (k * 0.985, 0.215, trim, None), (k, 0.25, trim, None), (k, 0.33, trim, None), (k * 0.985, 0.36, stone, None), (k * 0.99, 0.46, stone, None), (k * 0.985, 0.5, stone, None), (k * 0.985, 0.52, stone, None), (k * 0.98, 2.58, stone, None), (k * 0.98, 2.6, stone, None),
            (k * 0.985, 2.64, trim, None), (k * 1.0, 2.67, trim, None), (k * 0.99, 2.71, 'Meander', (n, 0, 1)), (k * 0.99, 3.05, trim, None), (k * 1.0, 3.09, trim, None), (k * 0.96, 3.13, stone, None), (k * 0.945, 3.18, stone, None), (k * 0.94, 3.2, stone, None), (k * 0.9, 4.8, stone, None), (k * 0.84, h - 0.92, stone, None), (k * 0.84, h - 0.9, stone, None),
            (k * 0.86, h - 0.86, trim, None), (k * 0.9, h - 0.82, trim, None), (k * 0.86, h - 0.77, stone, None), (k * 0.9, h - 0.7, stone, None), (k * 1.06, h - 0.5, stone, None), (k * 1.2, h - 0.32, stone, None), (k * 1.24, h - 0.26, stone, None), (k * 1.18, h - 0.23, trim, None), (k * 1.3, h - 0.2, 'Meander', (round(n * 1.2), 0, 1)), (k * 1.3, h - 0.02, trim, None), (k * 1.27, h, stone, None)]
    turned(P, prof, 96, 20, ((0.52, 2.58), (3.2, h - 0.92)), 0.055, None, stone); foot(P, k * 0.99, k + 0.62)
    if fire: bowl(P, 0, 0, h, 1.25)
    return P.finish(name)


def broken(name, R, h):
    """One that broke off high up."""
    from mathutils import noise
    P = Part(); k = R; J = lambda z: [(k * 0.978, z - 0.02, 'Travertine', None), (k * 0.955, z - 0.012, 'Travertine', None), (k * 0.955, z + 0.012, 'Travertine', None), (k * 0.976, z + 0.02, 'Travertine', None)]
    prof = [(k, 0, 'Travertine', None), (k, 0.2, 'Travertine', None), (k * 0.975, 0.24, 'Travertine', None), (k, 0.3, 'Travertine', None), (k, 0.42, 'Travertine', None), (k * 0.975, 0.48, 'Travertine', None), (k * 0.98, 0.52, 'Travertine', None), *J(1.55), *J(2.75), (k * 0.96, 3.3, 'Travertine', None), (k * 0.955, h - 0.35, 'Travertine', None), (k * 0.93, h, 'Travertine', None)]
    top = lambda a: h - 0.05 + 0.75 * noise.noise(Vector((math.cos(a) * 1.3, math.sin(a) * 1.3, 7.7))) + 0.16 * noise.noise(Vector((math.cos(a) * 6, math.sin(a) * 6, 1.1)))
    turned(P, prof, 96, 20, ((0.52, h),), 0.055, top, 'Travertine'); foot(P, k * 0.99, k + 0.62); rubble(P, k + 0.75, 9, 5); return P.finish(name)


def stump(name, R, h):
    """Worn down to something you can jump on: its top is as flat as the server says."""
    from mathutils import noise
    P = Part(); k = R; prof = [(k, 0, 'Travertine', None), (k, 0.2, 'Travertine', None), (k * 0.975, 0.24, 'Travertine', None), (k, 0.3, 'Travertine', None), (k, 0.42, 'Travertine', None), (k * 0.975, 0.48, 'Travertine', None), (k * 0.98, 0.52, 'Travertine', None), (k * 0.98, h - 0.1, 'Travertine', None), (k * 0.955, h - 0.02, 'Travertine', None), (k * 0.93, h, 'Travertine', None)]
    turned(P, prof, 96, 20, ((0.52, h - 0.02),), 0.055, None, 'Travertine'); foot(P, k * 0.99, k + 0.62); rubble(P, k + 0.8, 16, 11); return P.finish(name)


def rubble(P, r, n, seed):
    """Chips too small to matter to anyone's feet."""
    q = random.Random(seed)
    for _ in range(n):
        a, d, s = q.random() * 6.283, r + abs(q.gauss(0, 0.55)), 0.05 + 0.09 * q.random() ** 2; x, y = math.cos(a) * d, math.sin(a) * d; before = set(P.bm.verts); P.box(-s, s, -s * 0.7, s * 0.7, -s * 0.5, s * 0.6, 'Travertine', s * 0.35)
        new = [v for v in P.bm.verts if v not in before]; m = Matrix.Translation((x, y, s * 0.35)) @ Matrix.Rotation(q.random() * 6.283, 4, 'Z') @ Matrix.Rotation(q.random() * 0.8 - 0.4, 4, 'X'); bmesh.ops.transform(P.bm, matrix=m, verts=new)


def altar():
    """The great fire: a round altar with carved scenes all the way round and a bronze bowl as wide as a cart."""
    P = Part(); k = 2.3; n = round(2 * math.pi * k / 0.4)
    prof = [(k, 0, 'DarkMarble', None), (k, 0.34, 'DarkMarble', None), (k * 0.985, 0.37, 'Bronze', None), (k, 0.41, 'Bronze', None), (k, 0.47, 'Bronze', None), (k * 0.985, 0.5, 'DarkMarble', None), (k * 0.985, 0.66, 'DarkMarble', None), (k * 0.955, 0.7, 'Relief', (2, 0, 1)), (k * 0.955, 2.36, 'DarkMarble', None), (k * 0.98, 2.4, 'Bronze', None), (k * 0.995, 2.43, 'Bronze', None), (k * 0.985, 2.47, 'Meander', (n, 0, 1)), (k * 0.985, 2.83, 'Bronze', None), (k, 2.87, 'Bronze', None), (k, 2.92, 'DarkMarble', None), (k, 3.02, 'DarkMarble', None), (k * 0.97, 3.06, 'DarkMarble', None), (k * 0.6, 3.1, 'DarkMarble', None)]
    turned(P, prof, 128, 0, (), 0, None, 'DarkMarble'); bowl(P, 0, 0, 3.1, 2.2)
    for i in range(8):  # bronze masks' places: plain bosses between the scenes
        a = math.radians(45 * i + 22.5); before = set(P.bm.verts); P.lathe([(0.17, 0), (0.16, 0.05), (0.11, 0.09), (0.05, 0.13)], 0, 0, 20, 'Bronze'); new = [v for v in P.bm.verts if v not in before]
        bmesh.ops.transform(P.bm, matrix=Matrix.Rotation(a, 4, 'Z') @ Matrix.Translation((k * 0.985, 0, 0.58)) @ Matrix.Rotation(math.pi / 2, 4, 'Y') @ Matrix.Scale(0.45, 4), verts=new)
    return P.finish('CO_altar')


# ------------------------------------------------------------------ the ground
def ground():
    P = Part(); rings = [0, 2.6] + [2.6 + i * 0.8 for i in range(1, 26)]; rings = [r for r in rings if r < 23.2] + [23.2]; seg = 144; prev = None; bm = P.bm; c = bm.verts.new((0, 0, 0))
    for r in rings[1:]:
        cur = [bm.verts.new((r * math.sin(2 * math.pi * i / seg), r * math.cos(2 * math.pi * i / seg), 0)) for i in range(seg)]
        for i in range(seg):
            j = (i + 1) % seg; f = bm.faces.new((c, cur[j], cur[i]) if prev is None else (prev[i], prev[j], cur[j], cur[i])); f.material_index = MI['Sand']
            if f.normal.z < 0: f.normal_flip()
        prev = cur
    # stone ring along the wall, mapped round the circle, and a mosaic ring round the altar
    def ringface(r0, r1, z, mat, reps, rows=1):
        for i in range(seg):
            a0, a1 = 2 * math.pi * i / seg, 2 * math.pi * (i + 1) / seg; q = [(r0 * math.sin(a0), r0 * math.cos(a0), z), (r0 * math.sin(a1), r0 * math.cos(a1), z), (r1 * math.sin(a1), r1 * math.cos(a1), z), (r1 * math.sin(a0), r1 * math.cos(a0), z)]
            u0, u1 = reps * i / seg, reps * (i + 1) / seg; f = P.face(q, mat, [(u0, 0), (u1, 0), (u1, rows), (u0, rows)]); f.normal_update()
            if f.normal.z < 0: f.normal_flip()
    ringface(23.2, 26.3, 0.012, 'Slab', 52, 1.03); ringface(23.05, 23.28, 0.014, 'Bone', 200, 1); ringface(2.2, 3.0, 0.02, 'Slab', 6, 0.6); ringface(3.0, 3.12, 0.022, 'Bone', 60, 1); ringface(3.12, 4.0, 0.02, 'Meander', 26, 1); ringface(4.0, 4.12, 0.022, 'Bone', 60, 1); ringface(4.12, 4.6, 0.014, 'Slab', 9, 0.35)
    def damp(p): r = math.hypot(p[0], p[1]); return 1.0 - 0.28 * max(0, min(1, (r - 17) / 6)) - 0.12 * math.exp(-((r - 8) / 3) ** 2)
    return P.finish('CO_ground', False, damp)


def banner(name, mat):
    P = Part(); nx, nz = 10, 16; wd, ht = 0.66, 3.5; vs = {}
    for i in range(nx + 1):
        for k in range(nz + 1):
            u, v = i / nx, k / nz; x = (u - 0.5) * 2 * wd; z = 6.9 - v * ht - (0.35 * (1 - abs(u - 0.5) * 2) if k == nz else 0); y = -0.32 + 0.055 * math.sin(u * 9 + v * 2.2) * (0.3 + v) + 0.05 * math.sin(v * 5); vs[i, k] = (x, y, z, u, 1 - v)
    for i in range(nx):
        for k in range(nz):
            q = [vs[i, k + 1], vs[i + 1, k + 1], vs[i + 1, k], vs[i, k]]; P.face([p[:3] for p in q], mat, [p[3:] for p in q])
    P.lathe([(0.035, 0), (0.035, 1.6)], 0, 0, 8, 'Bronze')
    for v in P.bm.verts:
        if v.link_faces and all(MATS[f.material_index] == 'Bronze' for f in v.link_faces): v.co = Vector((v.co.z - 0.8, -0.32 + v.co.y, 6.93 + v.co.x))
    return P.finish(name, True)


def place():
    """The whole ring: every sector is the same mesh turned round the centre."""
    for o in list(S.collection.objects):
        if o.name.startswith('I_'): bpy.data.objects.remove(o)
    def inst(src, k, half=0, tag=''):
        o = bpy.data.objects.new(f'I_{src[3:]}{tag}_{k:02d}', bpy.data.objects[src].data); o.rotation_euler = (0, 0, -math.radians(30 * k + half)); S.collection.objects.link(o); return o
    arc = [0, 0, 1, 2, 1, 0, 0, 1, 0, 0, 1, 2]
    for k in range(SECT):
        g = k % 3 == 0; inst('CO_podium_gate' if g else 'CO_podium_wall', k); inst('CO_seats', k); inst(f'CO_arcade_{arc[k]}', k); inst('CO_bowl', k, 15)
        if g:
            for s in (-1, 1): inst('CO_banner_blue' if k in (0, 3) else 'CO_banner_red', k, s * 9.6, 'L' if s < 0 else 'R')
    for w in json.load(open(os.path.join(ROOT, 'art', 'colosseum.json'))):
        if w['piece'] == 'altar': continue
        first = {'pillar': 22.5, 'broken': 67.5, 'outer': 45, 'stump': 135}[w['piece']]; o = bpy.data.objects.new(f"I_{w['piece']}_{round(w['deg'] - first):03d}", bpy.data.objects['CO_' + w['piece']].data); o.location = (w['x'], -w['z'], 0); o.rotation_euler = (0, 0, math.radians(w['deg'] - first)); S.collection.objects.link(o)
    for n in ('CO_pillar', 'CO_broken', 'CO_outer', 'CO_stump', 'CO_podium_gate', 'CO_podium_wall', 'CO_seats', 'CO_bowl', 'CO_arcade_0', 'CO_arcade_1', 'CO_arcade_2', 'CO_banner_blue', 'CO_banner_red'): bpy.data.objects[n].hide_render = True; bpy.data.objects[n].hide_viewport = True


def build():
    for o in list(S.collection.objects):
        if o.name == 'CO_cover': bpy.data.objects.remove(o)
    podium(False); podium(True); y1, z1, y2, z2 = cavea()
    for b in range(3): arcade(f'CO_arcade_{b}', y2 + 0.2, z2, b)
    rail_bowl(); altar(); pillar('CO_pillar', 1.15, 'DarkMarble', 'Bronze'); broken('CO_broken', 1.15, 4.6); pillar('CO_outer', 1.3, 'DarkMarble', 'Bronze', True, 7.2); stump('CO_stump', 1.3, 1.1); ground(); banner('CO_banner_blue', 'ClothBlue'); banner('CO_banner_red', 'ClothRed'); place()
    tri = lambda o: sum(len(p.vertices) - 2 for p in o.data.polygons)
    print({o.name: tri(o) for o in S.objects if o.name.startswith('CO_')}, 'total', sum(tri(o) for o in S.objects if o.type == 'MESH' and not o.hide_render)); print('tiers', y1, z1, y2, z2)
