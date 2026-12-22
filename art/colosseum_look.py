# Materials, sky and fires of the Colosseum (run after colosseum.py in the same Blender session).
import bpy, math, os
import numpy as np
PH = os.path.expanduser(r'~\.blender_studio\assets\polyhaven\textures')
CX = os.path.expanduser(r'~\Downloads\hollow-crypt\Conflux\hollow-crypt\assets\ph\tex')
TEX = os.path.join(os.getcwd(), 'art', 'tex')


def soft(n, beta, seed, lo=1, hi=None):
    """Noise that repeats at its edges."""
    r = np.random.default_rng(seed); f = np.fft.rfft2(r.standard_normal((n, n))); ky = np.fft.fftfreq(n) * n; kx = np.fft.rfftfreq(n) * n
    k = np.hypot(ky[:, None], kx[None]); k[0, 0] = 1; a = k ** (-beta); a[(k < lo) | ((k > hi) if hi else False)] = 0; g = np.fft.irfft2(f * a, (n, n)); return (g - g.mean()) / g.std()


def sample(img, dx, dy):
    n = img.shape[0]; y, x = np.mgrid[0:n, 0:n]; return img[(y + dy.astype(int)) % n, (x + dx.astype(int)) % n]


def save(name, a, srgb=True):
    """a: rows from the top, 0..1, as they should look."""
    h, w = a.shape[:2]; b = np.ones((h, w, 4), np.float32); b[..., :a.shape[2]] = a; im = bpy.data.images.get(name) or bpy.data.images.new(name, w, h)
    if tuple(im.size) != (w, h): im.scale(w, h)
    im.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'; im.pixels.foreach_set(b[::-1].ravel()); im.filepath_raw = os.path.join(TEX, name + '.png'); im.file_format = 'PNG'; im.save(); return im


def normal_from(h, s):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * s; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * s; n = np.dstack([-dx, dy, np.ones_like(h)]); return n / np.linalg.norm(n, axis=2, keepdims=True) * 0.5 + 0.5


def orm(rough, metal, ao=None): return np.dstack([np.ones_like(rough) if ao is None else ao, np.clip(rough, 0.04, 1), np.clip(metal, 0, 1)])


def dark_marble(n=1024):
    w1, w2 = soft(n, 1.9, 1), soft(n, 1.9, 2); base = sample(soft(n, 1.7, 3), w1 * 46, w2 * 46); fine = soft(n, 1.0, 4, 20)
    v = np.exp(-np.abs(sample(soft(n, 1.55, 5), w1 * 60, w2 * 60)) / 0.035); v2 = np.exp(-np.abs(sample(soft(n, 1.3, 6, 3), w2 * 40, w1 * 40)) / 0.025) * 0.45; vein = np.clip(v * (0.35 + 0.65 * (soft(n, 2, 8) > -0.2)) + v2, 0, 1)
    dark, mid, bone = np.array([0.105, 0.098, 0.115]), np.array([0.21, 0.195, 0.205]), np.array([0.66, 0.56, 0.42]); t = np.clip(0.42 + base * 0.2 + fine * 0.03, 0, 1)[..., None]
    c = dark + (mid - dark) * t; c = c + (bone - c) * (vein * 0.72)[..., None]; r = 0.3 + 0.07 * soft(n, 1.4, 9) + 0.12 * vein
    return np.clip(c, 0, 1), orm(r, np.zeros_like(r))


def key(n=256):
    """One turn of the Greek key as a mask: 9 x 9 cells and a plain line above and below."""
    g = np.zeros((13, 9), bool); o = 2
    g[0] = True; g[12] = True; g[o:o + 9, 0] = True; g[o, 0:8] = True; g[o:o + 7, 7] = True; g[o + 6, 2:8] = True; g[o + 3:o + 7, 2] = True; g[o + 3, 2:6] = True; g[o + 8, :] = True
    y = (np.arange(n) * 13 // n); x = (np.arange(n) * 9 // n); return g[y][:, x].astype(np.float32)


def blur(a, k):
    for ax in (0, 1): a = sum(np.roll(a, i, ax) for i in range(-k, k + 1)) / (2 * k + 1)
    return a


def meander():
    m = np.tile(key(256), (1, 4)); h, w = m.shape; e = blur(m, 2); g = soft(1024, 1.4, 21)[:h, :w]; wear = np.clip(0.5 + 0.35 * g, 0, 1)
    gold = np.array([0.74, 0.5, 0.2]) * (0.72 + 0.35 * wear[..., None]); ground = np.array([0.1, 0.085, 0.085]) * (1 + 0.25 * soft(1024, 1.2, 22)[:h, :w, None]); k = (m * (0.9 + 0.1 * wear))[..., None]
    c = ground + (gold - ground) * k; c *= (0.8 + 0.2 * np.abs(2 * e - 1))[..., None]; return np.clip(c, 0, 1), orm(0.62 - 0.27 * m + 0.08 * g, m), normal_from(e, 3.0)


def cloth(col, emblem, n=(512, 1024)):
    w, h = n; y, x = np.mgrid[0:h, 0:w]; u, v = x / w, y / h; c = np.ones((h, w, 3)) * np.array(col); weave = 0.93 + 0.07 * ((x // 2 + y // 2) % 2); gold = np.array([0.8, 0.56, 0.22]); m = np.zeros((h, w))
    k = np.array(key(56)); kk = np.tile(k, (h // 56 + 1, 1))
    def strip_x(y0): m[y0:y0 + 56] = np.tile(k, (1, w // 56 + 1))[:, :w]
    strip_x(40); strip_x(h - 160); m[(np.abs(u - 0.045) < 0.008) | (np.abs(u - 0.955) < 0.008)] = 1
    def poly(P):
        ins = np.zeros((h, w), bool); q = len(P); X, Y = u * w, v * h
        for i in range(q):
            (x0, y0), (x1, y1) = P[i], P[(i + 1) % q]; cr = ((y0 > Y) != (y1 > Y)) & (X < (x1 - x0) * (Y - y0) / ((y1 - y0) or 1e-9) + x0); ins ^= cr
        return ins
    cx, cy, s = w / 2, h * 0.46, 150
    ring = np.hypot(x - cx, y - cy); m[(np.abs(ring - 1.32 * s) < 7) | (np.abs(ring - 1.45 * s) < 3)] = 1
    if emblem == 'bolt': P = [(0.18, -1.1), (-0.62, 0.12), (-0.08, 0.12), (-0.26, 1.1), (0.62, -0.24), (0.06, -0.24), (0.5, -1.1)]; m[poly([(cx + a * s, cy + b * s) for a, b in P])] = 1
    else:
        for a in (-0.7, 0.7):  # crossed spears behind a flame
            ca, sa = math.cos(a), math.sin(a); R2 = lambda X, Y: (cx + (X * ca - Y * sa) * s, cy + (X * sa + Y * ca) * s); m[poly([R2(-0.045, -0.75), R2(0.045, -0.75), R2(0.045, 1.15), R2(-0.045, 1.15)])] = 1; m[poly([R2(0, -1.2), R2(0.17, -0.8), R2(0, -0.66), R2(-0.17, -0.8)])] = 1
    g = np.clip(m, 0, 1)[..., None]; c = c + (gold - c) * g * 0.95; dirt = np.clip(1 - 0.35 * np.clip(v - 0.6, 0, 1) - 0.06 * soft(1024, 1.6, 31)[:h, :w], 0.4, 1.1)[..., None]
    return np.clip(c * weave[..., None] * dirt, 0, 1)


def image(path, srgb):
    im = bpy.data.images.load(path, check_existing=True); im.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'; return im


def material(name, base=None, ormtex=None, nor=None, tint=(1, 1, 1), rough=0.6, metal=0.0, emit=None, nscale=1.0, double=False):
    m = bpy.data.materials.get('CO_' + name) or bpy.data.materials.new('CO_' + name); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); N, L = t.nodes.new, t.links.new
    out = N('ShaderNodeOutputMaterial'); b = N('ShaderNodeBsdfPrincipled'); L(b.outputs[0], out.inputs[0]); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal; m.use_backface_culling = not double
    vc = N('ShaderNodeVertexColor'); vc.layer_name = 'Col'; mul = N('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs[0].default_value = 1
    if base:
        i = N('ShaderNodeTexImage'); i.image = base; mt = N('ShaderNodeMix'); mt.data_type = 'RGBA'; mt.blend_type = 'MULTIPLY'; mt.inputs[0].default_value = 1; L(i.outputs[0], mt.inputs[6]); mt.inputs[7].default_value = (*tint, 1); L(mt.outputs[2], mul.inputs[6])
    else: mul.inputs[6].default_value = (*tint, 1)
    L(vc.outputs[0], mul.inputs[7]); L(mul.outputs[2], b.inputs['Base Color'])
    if ormtex: i = N('ShaderNodeTexImage'); i.image = ormtex; s = N('ShaderNodeSeparateColor'); L(i.outputs[0], s.inputs[0]); L(s.outputs[1], b.inputs['Roughness']); L(s.outputs[2], b.inputs['Metallic'])
    if nor: i = N('ShaderNodeTexImage'); i.image = nor; q = N('ShaderNodeNormalMap'); q.inputs[0].default_value = nscale; L(i.outputs[0], q.inputs[1]); L(q.outputs[0], b.inputs['Normal'])
    if emit: b.inputs['Emission Color'].default_value = (*emit[0], 1); b.inputs['Emission Strength'].default_value = emit[1]
    return m


def ph(a, res='2k'):
    """A library stone: picture, packed roughness, bumps."""
    pick = lambda k, q=res: os.path.join(PH, a, q, f'{a}{k}{q}.jpg')
    r = image(pick('_rough_', '1k'), False); w, h = r.size; px = np.empty(w * h * 4, np.float32); r.pixels.foreach_get(px); px = px.reshape(h, w, 4)[::-1, :, 0]; return image(pick('_diff_'), True), save(a + '_orm', orm(px, np.zeros_like(px)), False), image(pick('_nor_gl_'), False)


def looks():
    os.makedirs(TEX, exist_ok=True); lib = lambda n: (image(f'{CX}\\{n}_diff.jpg', True), image(f'{CX}\\{n}_arm.jpg', False), image(f'{CX}\\{n}_nor.jpg', False))
    b, o, n = ph('large_sandstone_blocks_01'); material('Travertine', b, o, n, (0.66, 0.63, 0.65))
    b, o, n = ph('sand_01'); material('Sand', b, o, n, (0.5, 0.45, 0.42))
    b, o, n = lib('monastery_stone_floor'); material('Slab', b, o, n, (0.6, 0.57, 0.58))
    c, r = dark_marble(); mb, mr = save('marble_dark', c), save('marble_dark_orm', r, False); material('DarkMarble', mb, mr, None)
    c, r, nn = meander(); material('Meander', save('meander', c), save('meander_orm', r, False), save('meander_nor', nn, False))
    if not bpy.data.images.get('relief'): material('Relief', mb, mr, None, (1.5, 1.35, 1.2))
    material('Bronze', None, None, None, (0.36, 0.21, 0.09), 0.36, 1.0); material('Iron', None, None, None, (0.06, 0.055, 0.055), 0.55, 0.9); material('Pitch', None, None, None, (0.006, 0.006, 0.008), 0.95)
    material('Bone', None, None, None, (0.42, 0.35, 0.26), 0.6); material('Ember', None, None, None, (0.05, 0.02, 0.01), 0.9, 0, ((1.0, 0.32, 0.06), 9.0))
    material('ClothBlue', save('cloth_blue', cloth((0.045, 0.11, 0.3), 'bolt')), None, None, (1, 1, 1), 0.85, double=True); material('ClothRed', save('cloth_red', cloth((0.36, 0.035, 0.03), 'spears')), None, None, (1, 1, 1), 0.85, double=True)


PILLAR_FIRES = [(math.sin(math.radians(d)) * r, -math.cos(math.radians(d)) * r) for r, ds in ((11.5, (22.5, 112.5, 202.5, 292.5)), (19, (45, 225))) for d in ds]


def fires(scene, bowls=900, altar=3000, lamps=70, pillars=1100):
    for o in list(scene.collection.objects):
        if o.name.startswith('L_'): bpy.data.objects.remove(o)
    def lamp(n, x, y, z, w, col, r):
        d = bpy.data.lights.new(n, 'POINT'); d.energy = w; d.color = col; d.shadow_soft_size = r; o = bpy.data.objects.new(n, d); o.location = (x, y, z); scene.collection.objects.link(o)
    warm = (1.0, 0.42, 0.13); lamp('L_altar', 0, 0, 6.1, altar, warm, 0.6)
    for w in PILLAR_FIRES: lamp(f'L_pillar{round(w[0])}{round(w[1])}', w[0], w[1], 8.95, pillars, warm, 0.35)
    for i in range(12):
        a = math.radians(30 * i + 15); lamp(f'L_bowl{i}', 26.35 * math.sin(a), 26.35 * math.cos(a), 5.5, bowls, warm, 0.3)
        for s in (-1.5, 1.5): b = math.radians(30 * i + s * 7.5); r = 26 + 7.56 + 0.3; lamp(f'L_lamp{i}{s}', r * math.sin(b), r * math.cos(b), 9.2, lamps, warm, 0.12)


def moon(scene, power=1.0, d=(-0.42, 0.83, -0.55)):
    from mathutils import Vector
    o = bpy.data.objects.get('L0_moon') or bpy.data.objects.new('L0_moon', bpy.data.lights.new('L0_moon', 'SUN')); o.data.energy = power; o.data.color = (0.62, 0.76, 1.0); o.data.angle = 0.02; v = Vector((d[0], -d[2], d[1])); o.rotation_euler = v.to_track_quat('Z', 'Y').to_euler()
    if o.name not in scene.collection.objects: scene.collection.objects.link(o)


def night(scene, hdri=None, k=1.0, tint=(0.55, 0.7, 1.0)):
    w = scene.world or bpy.data.worlds.new('Night'); scene.world = w; w.use_nodes = True; t = w.node_tree; t.nodes.clear(); N, L = t.nodes.new, t.links.new; o = N('ShaderNodeOutputWorld'); b = N('ShaderNodeBackground'); L(b.outputs[0], o.inputs[0]); b.inputs[1].default_value = k
    if hdri: e = N('ShaderNodeTexEnvironment'); e.image = hdri; L(e.outputs[0], b.inputs[0])
    else: b.inputs[0].default_value = (*[c * 0.06 for c in tint], 1)


def sky_light(scene, img, k=1.0):
    night(scene, img, k)


def view(scene, eye, at, lens=20, size=(1280, 720), samples=48, out=None):
    from mathutils import Vector
    c = bpy.data.objects.get('CoCam') or bpy.data.objects.new('CoCam', bpy.data.cameras.new('CoCam'))
    if c.name not in scene.collection.objects: scene.collection.objects.link(c)
    c.data.lens = lens; c.data.clip_end = 600; c.data.clip_start = 0.05; c.location = eye; c.rotation_euler = (Vector(at) - Vector(eye)).to_track_quat('-Z', 'Y').to_euler(); scene.camera = c
    r = scene.render; r.engine = 'CYCLES'; scene.cycles.device = 'GPU'; scene.cycles.samples = samples; scene.cycles.use_denoising = True; r.resolution_x, r.resolution_y = size; r.resolution_percentage = 100; r.image_settings.file_format = 'JPEG'; r.image_settings.quality = 88; scene.view_settings.view_transform = 'AgX'; scene.view_settings.exposure = 0
    r.filepath = out; bpy.ops.render.render(write_still=True, scene=scene.name)
