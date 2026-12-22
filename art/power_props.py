# Things the powers put into the arena, modelled by script: the ram a player turns into (Polymorph) and the bronze hook of the grapple. Run in Blender:
#   blender -b --factory-startup --python art/power_props.py
# writes models/power-props.glb (one mesh per thing, colours in the vertices); then node scripts/pack-fleche.mjs.
import bpy, bmesh, math, random, os
from mathutils import Vector, Matrix, noise
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(); random.seed(7)

def ball(bm, c, r, seg=10):
    m = Matrix.Translation(c) @ Matrix.Diagonal((r[0], r[1], r[2], 1)) if hasattr(r, '__len__') else Matrix.Translation(c) @ Matrix.Diagonal((r, r, r, 1))
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=max(6, seg - 3), radius=1, matrix=m)
def solid(bm, voxel, smooth, tris):
    """Melt overlapping balls into one skin."""
    me = bpy.data.meshes.new('t'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('t', me); bpy.context.scene.collection.objects.link(o); bpy.context.view_layer.objects.active = o; o.select_set(True)
    r = o.modifiers.new('r', 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = voxel
    if smooth: s = o.modifiers.new('s', 'SMOOTH'); s.factor = 0.5; s.iterations = smooth
    bpy.context.view_layer.update(); n = len(o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.polygons) * 2
    d = o.modifiers.new('d', 'DECIMATE'); d.ratio = min(1, tris / n)
    e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); out = bpy.data.meshes.new_from_object(e); bpy.data.objects.remove(o); return out
def paint(me, f):
    a = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    for v in me.vertices: c = f(v.co, v.normal); a.data[v.index].color = (*c, 1)
    for p in me.polygons: p.use_smooth = True
    return me
def lin(h): return tuple(((int(h[i:i + 2], 16) / 255) ** 2.2) for i in (1, 3, 5))
def mix(a, b, t): t = min(1, max(0, t)); return tuple(x + (y - x) * t for x, y in zip(a, b))
def join(name, meshes, rough, metal=0.0):
    bm = bmesh.new()
    for m in meshes: bm.from_mesh(m)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); me.color_attributes.active_color_index = 0; me.color_attributes.render_color_index = 0
    for p in me.polygons: p.use_smooth = True
    mat = bpy.data.materials.new(name); mat.use_nodes = True; b = mat.node_tree.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    vc = mat.node_tree.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Color'; mat.node_tree.links.new(vc.outputs[0], b.inputs['Base Color']); me.materials.append(mat)
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); return o
def tube(points, radii, seg=10, up=(0, 0, 1)):
    bm = bmesh.new(); rings = []; up = Vector(up); n = len(points); P = [Vector(p) for p in points]
    for i, p in enumerate(P):
        t = (P[min(n - 1, i + 1)] - P[max(0, i - 1)]).normalized(); u = t.cross(up); u = (u if u.length > 1e-3 else t.cross(Vector((1, 0, 0)))).normalized(); w = u.cross(t).normalized()
        rings.append([bm.verts.new(p + (u * math.cos(k * math.tau / seg) + w * math.sin(k * math.tau / seg)) * radii[i]) for k in range(seg)])
    for a, b in zip(rings, rings[1:]):
        for k in range(seg): bm.faces.new((a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); me = bpy.data.meshes.new('tube'); bm.to_mesh(me); bm.free(); return me

# ---- the ram: looks along -Y, stands on z = 0
def fleece(c, r, n, s, seed=0):
    bm = bmesh.new(); ball(bm, c, r, 24); g = math.pi * (3 - math.sqrt(5))
    for i in range(n):
        y = 1 - 2 * (i + 0.5) / n; q = math.sqrt(1 - y * y); a = i * g + seed; d = Vector((q * math.cos(a), y, q * math.sin(a))); k = 0.9 + random.random() * 0.16
        ball(bm, c + Vector((d.x * r[0], d.y * r[1], d.z * r[2])) * k if c.length == 0 else c + Vector((d.x * r[0] * k, d.y * r[1] * k, d.z * r[2] * k)), s * (0.75 + random.random() * 0.55), 8)
    return bm
WOOL, WOOL2, FACE, HOOF, HORN, HORN2 = lin('#efe4cb'), lin('#b7a27c'), lin('#3a2d25'), lin('#15110f'), lin('#c79a4c'), lin('#6a4a22')
BC, BR = Vector((0, 0.04, 0.63)), (0.27, 0.42, 0.26)
def wool_colour(c, r):
    def f(p, n):
        d = p - c; q = math.sqrt((d.x / r[0]) ** 2 + (d.y / r[1]) ** 2 + (d.z / r[2]) ** 2); return mix(mix(WOOL2, WOOL, (q - 0.84) / 0.14), WOOL2, 0.35 * max(0, -n.z) + 0.12 * noise.noise(p * 9))
    return f
body = paint(solid(fleece(BC, BR, 780, 0.039), 0.0125, 1, 15000), wool_colour(BC, BR))
CC, CR = Vector((0, -0.47, 0.93)), (0.085, 0.085, 0.06); cap = paint(solid(fleece(CC, CR, 90, 0.022, 2), 0.0085, 1, 2400), wool_colour(CC, CR))
TC = Vector((0, 0.5, 0.62)); tail = paint(solid(fleece(TC, (0.05, 0.05, 0.085), 26, 0.034, 5), 0.013, 2, 700), wool_colour(TC, (0.05, 0.05, 0.085)))
bm = bmesh.new() # neck, skull, muzzle, cheeks, brow
for c, r in [((0, -0.36, 0.78), (0.115, 0.13, 0.15)), ((0, -0.49, 0.86), (0.082, 0.11, 0.09)), ((0, -0.6, 0.8), (0.058, 0.1, 0.056)), ((0, -0.67, 0.775), (0.05, 0.05, 0.044)), ((0.045, -0.53, 0.82), (0.042, 0.07, 0.05)), ((-0.045, -0.53, 0.82), (0.042, 0.07, 0.05)), ((0.05, -0.53, 0.888), (0.03, 0.045, 0.022)), ((-0.05, -0.53, 0.888), (0.03, 0.045, 0.022))]: ball(bm, Vector(c), r, 18)
head = paint(solid(bm, 0.0105, 5, 2600), lambda p, n: mix(FACE, lin('#120d0b'), max(0, (-p.y - 0.655) / 0.05)))
parts = [body, cap, tail, head]
for s in (1, -1):
    e = bmesh.new(); ball(e, Vector(), (1, 1, 1), 12); ear = bpy.data.meshes.new('e'); e.to_mesh(ear); e.free()
    ear.transform(Matrix.Translation((s * 0.135, -0.445, 0.862)) @ Matrix.Rotation(s * 0.45, 4, 'Y') @ Matrix.Rotation(-s * 0.35, 4, 'Z') @ Matrix.Diagonal((0.075, 0.018, 0.034, 1))); parts.append(paint(ear, lambda p, n: FACE))
    y = bmesh.new(); ball(y, Vector((s * 0.0665, -0.552, 0.858)), 0.0185, 14); eye = bpy.data.meshes.new('y'); y.to_mesh(eye); y.free(); parts.append(paint(eye, lambda p, n: (0.004, 0.003, 0.003) if abs(p.z - 0.858) < 0.0065 and abs(p.y + 0.552) < 0.0125 else lin('#c98f2a')))
    H = [] # horns: a flat spiral that leans outward, ribbed
    N = 74
    for i in range(N): t = i / (N - 1); a = 0.55 + t * 6.6; r = 0.135 * (1 - t) ** 0.62 + 0.028; H.append((s * (0.06 + 0.115 * t ** 0.8 + 0.02), -0.475 + 0.075 - math.cos(a) * r * -1 - 0.075 + 0.02, 0.86 + math.sin(a) * r + 0.012))
    R = [0.0405 * (1 - i / (N - 1)) ** 0.75 + 0.0045 + 0.0026 * math.sin(i * 1.55) for i in range(N)]; parts.append(paint(tube(H, R, 12), lambda p, n: mix(HORN2, HORN, 0.5 + 0.5 * math.sin((p - Vector((s * 0.1, -0.455, 0.872))).length * 210) * 0.6 + 0.3 * n.z)))
    for fy in (-0.2, 0.27):
        b = 0.035 if fy > 0 else -0.012; L = [(s * 0.15, fy, 0.56), (s * 0.15, fy + b * 0.3, 0.44), (s * 0.15, fy + b, 0.31), (s * 0.15, fy + b * 1.1, 0.27), (s * 0.15, fy + b * 0.55, 0.15), (s * 0.15, fy + b * 0.1, 0.075), (s * 0.15, fy - 0.004, 0.055), (s * 0.15, fy - 0.012, 0.0)]
        parts.append(paint(tube(L, [0.078, 0.058, 0.036, 0.034, 0.025, 0.024, 0.031, 0.037], 14, (0, 1, 0)), lambda p, n: HOOF if p.z < 0.058 else mix(FACE, WOOL2, (p.z - 0.42) / 0.12)))
join('sheep', parts, 0.88)
# ---- the hook: a bronze ring, a stem and three barbed claws; the rope comes from +Z, it bites at -Z
BZ, BZ2 = lin('#b8853a'), lin('#3d2812'); bz = lambda p, n: mix(BZ2, BZ, 0.55 + 0.45 * noise.noise(p * 60) + 0.3 * n.z)
hp = [tube([(0.026 * math.cos(a), 0, 0.105 + 0.026 * math.sin(a)) for a in [i * math.tau / 24 for i in range(25)]], [0.0062] * 25, 8), tube([(0, 0, 0.08), (0, 0, 0.06), (0, 0, 0.052), (0, 0, 0.02), (0, 0, -0.045), (0, 0, -0.06)], [0.007, 0.0115, 0.0085, 0.009, 0.0125, 0.004], 12)]
for k in range(3):
    a = k * math.tau / 3; X = Vector((math.cos(a), math.sin(a), 0)); C = [X * r + Vector((0, 0, z)) for r, z in [(0, -0.03), (0.024, -0.052), (0.052, -0.05), (0.075, -0.026), (0.086, 0.006), (0.084, 0.03)]]
    hp.append(tube(C, [0.0085, 0.0085, 0.0078, 0.0068, 0.005, 0.0008], 10)); hp.append(tube([X * 0.084 + Vector((0, 0, 0.018)), X * 0.07 + Vector((0, 0, 0.004)), X * 0.058 + Vector((0, 0, 0.004))], [0.0046, 0.0036, 0.0006], 8))
join('hook', [paint(m, bz) for m in hp], 0.36, 1.0)
# ---- one link of its chain, along Z
lk = []
for i in range(29): a = i * math.tau / 28; lk.append((0.0125 * math.cos(a), 0, 0.0125 * math.sin(a) + (0.0125 if math.sin(a) > 0 else -0.0125)))
join('link', [paint(tube(lk, [0.0036] * 29, 7), bz)], 0.4, 1.0)
for o in bpy.data.objects: o.select_set(True); print('PROP', o.name, len(o.data.polygons), [round(x, 3) for x in o.dimensions])
bpy.ops.export_scene.gltf(filepath=os.path.join(ROOT, 'models', 'power-props.glb'), export_format='GLB', use_selection=True, export_yup=True, export_animations=False, export_vertex_color='MATERIAL')
