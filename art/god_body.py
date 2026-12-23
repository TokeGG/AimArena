# A god from the picture-to-3D generator (E:/AI/gods/out/3d) to a game body. In Blender: exec this file, then
#   o = load('zeus'); look(o, out)          import, stand it up facing -Y, feet on the floor; pictures from every side
import bpy, bmesh, math, os, glob
import numpy as np
from mathutils import Vector, Matrix
ROOT = os.getcwd(); RAW = r'E:\AI\gods\out\3d'; OUT = __import__('tempfile').gettempdir()
GODS = ['zeus', 'poseidon', 'athena', 'ares', 'hades', 'artemis', 'zeus2', 'poseidon2', 'athena2', 'hades2', 'artemis2'] # with a 2: the legendary skins


def scene(name='God'):
    sc = bpy.data.scenes.get(name) or bpy.data.scenes.new(name); bpy.context.window.scene = sc; return sc


def verts(o): a = np.empty(len(o.data.vertices) * 3, np.float32); o.data.vertices.foreach_get('co', a); return a.reshape(-1, 3)


def load(god, path=None, height=1.85):
    sc = scene(); [bpy.data.objects.remove(o) for o in list(sc.objects) if o.name.startswith(god)]
    path = path or os.path.join(RAW, god + '_p_00001_.glb'); old = set(sc.objects); bpy.ops.import_scene.gltf(filepath=path); new = [o for o in sc.objects if o not in old]
    me = [o for o in new if o.type == 'MESH']; bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in me]; bpy.context.view_layer.objects.active = me[0]
    if len(me) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; m = o.matrix_world.copy(); o.parent = None; o.data.transform(m); o.matrix_world = Matrix(); [bpy.data.objects.remove(x) for x in new if x.name in sc.objects and x != o]
    a = verts(o); lo, hi = a.min(0), a.max(0); s = height / (hi[2] - lo[2]); o.data.transform(Matrix.Scale(s, 4) @ Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]))); o.name = o.data.name = god
    print(god, os.path.basename(path), len(o.data.vertices), 'verts', len(o.data.polygons), 'faces', 'size', ((hi - lo) * s).round(3), [i.name + str(tuple(i.size)) for i in bpy.data.images if i.users and i.size[0]][:6]); return o


def studio(sc):
    if 'st_key' in bpy.data.objects: return
    w = bpy.data.worlds.new('Studio'); w.use_nodes = True; b = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); b.inputs[0].default_value = (0.2, 0.22, 0.27, 1); b.inputs[1].default_value = 0.7; sc.world = w
    for n, p, e, s, c in (('st_key', (-2.2, -3.0, 3.0), 210, 1.6, (1, 0.93, 0.84)), ('st_fill', (2.8, -2.4, 1.4), 70, 2.0, (0.8, 0.88, 1)), ('st_rim', (1.4, 3.0, 2.8), 260, 1.2, (0.75, 0.85, 1)), ('st_rim2', (-2.2, 2.6, 1.8), 120, 1.2, (1, 0.8, 0.6))):
        l = bpy.data.lights.new(n, 'AREA'); l.energy = e; l.size = s; l.color = c; o = bpy.data.objects.new(n, l); sc.collection.objects.link(o); o.location = p; o.rotation_euler = (Vector((0, 0, 1.0)) - Vector(p)).to_track_quat('-Z', 'Y').to_euler()


def shoot(name, eye, at, lens=60, size=(700, 1000), samples=24, ortho=0):
    sc = bpy.context.scene; studio(sc); c = bpy.data.objects.get('st_cam')
    if not c: c = bpy.data.objects.new('st_cam', bpy.data.cameras.new('st_cam')); sc.collection.objects.link(c)
    c.data.type = 'ORTHO' if ortho else 'PERSP'; c.data.ortho_scale = ortho or 1; c.data.lens = lens; c.location = eye; c.rotation_euler = (Vector(at) - Vector(eye)).to_track_quat('-Z', 'Y').to_euler(); sc.camera = c
    r = sc.render; r.engine = 'CYCLES'; sc.cycles.device = 'GPU'; sc.cycles.samples = samples; sc.cycles.use_denoising = True; sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'; r.resolution_x, r.resolution_y = size; r.image_settings.file_format = 'JPEG'; r.image_settings.quality = 90; r.filepath = os.path.join(OUT, name + '.jpg'); bpy.ops.render.render(write_still=True, scene=sc.name)


def look(o, tag=None):
    t = tag or o.name; h = verts(o)[:, 2].max()
    for n, e in (('front', (0, -5, 1.0)), ('side', (5, 0, 1.0)), ('back', (0, 5, 1.0))): shoot(f'{t}-{n}', e, (0, 0, h * 0.5), size=(760, 1000), ortho=h * 1.08)
    shoot(f'{t}-face', (-0.35, -1.5, h * 0.93), (0, 0, h * 0.88), lens=85, size=(760, 760)); a = verts(o); x = a[:, 0].max(); hand = a[a[:, 0] > x - 0.17].mean(0); shoot(f'{t}-hand', (hand[0] + 0.45, -0.75, hand[2] + 0.12), hand, lens=70, size=(760, 760))


def ruler(o, tag=None, views='fsh'):
    """Pictures with a 5 cm grid to read joints from: f = front (x right in the picture = the god's left), s = from his left side, h = his left hand."""
    import subprocess; t = tag or o.name; mg = os.path.expanduser(r'~\tools\imagemagick\magick.exe')
    def grid(name, cx, cz, span, w, h, step):
        px = max(w, h) / span; d = []; k = math.ceil((cx - w / px / 2) / step)
        while k * step < cx + w / px / 2: x = (k * step - cx) * px + w / 2; d.append(f'line {x:.0f},0 {x:.0f},{h}'); d.append(f"text {x + 2:.0f},12 '{k * step:.2f}'"); k += 1
        k = math.ceil((cz - h / px / 2) / step)
        while k * step < cz + h / px / 2: y = h / 2 - (k * step - cz) * px; d.append(f'line 0,{y:.0f} {w},{y:.0f}'); d.append(f"text 2,{y - 2:.0f} '{k * step:.2f}'"); k += 1
        f = os.path.join(OUT, name + '.jpg'); subprocess.run([mg, f, '-fill', '#ffff66', '-stroke', 'none', '-pointsize', '12', '-draw', ' '.join(d), f], check=True, stdin=subprocess.DEVNULL)
    a = verts(o); hh = a[:, 2].max()
    if 'f' in views: shoot(t + '-rf', (0, -5, hh / 2), (0, 0, hh / 2), size=(1150, 1500), ortho=1.95, samples=12); grid(t + '-rf', 0, hh / 2, 1.95, 1150, 1500, 0.1)
    if 's' in views: shoot(t + '-rs', (5, 0, hh / 2), (0, 0, hh / 2), size=(700, 1500), ortho=1.95, samples=12); grid(t + '-rs', 0, hh / 2, 1.95, 700, 1500, 0.1)
    if 'h' in views:
        x = a[:, 0].max(); c = a[a[:, 0] > x - 0.15].mean(0)
        shoot(t + '-hf', (c[0], -5, c[2]), c, size=(800, 800), ortho=0.4, samples=12); grid(t + '-hf', c[0], c[2], 0.4, 800, 800, 0.05)
        shoot(t + '-hs', (5, c[1], c[2]), c, size=(800, 800), ortho=0.4, samples=12); grid(t + '-hs', c[1], c[2], 0.4, 800, 800, 0.05)
