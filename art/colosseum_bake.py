# Night sky, baked firelight, reflections and the finished model of the Colosseum (run after colosseum.py and colosseum_look.py in the same Blender session).
import bpy, math, os, glob, json, time
import numpy as np
from mathutils import Vector
ART = os.path.join(os.getcwd(), 'art')
SKY_SRC = os.path.expanduser(r'~\.blender_studio\assets\polyhaven\hdris\kloppenheim_07_puresky')
SUN = (-0.42, 0.83, -0.55)  # game axes; the moon in the sky picture is turned and lifted to stand here
SIZE = 3072
UNIQUE = ['CO_ground', 'CO_altar', 'CO_pillar', 'CO_broken', 'CO_outer', 'CO_stump', 'CO_podium_wall', 'CO_podium_gate', 'CO_seats', 'CO_arcade_0', 'CO_arcade_1', 'CO_arcade_2', 'CO_bowl', 'CO_banner_blue', 'CO_banner_red']
DENSITY = {'CO_ground': 0.8, 'CO_altar': 1.4, 'CO_pillar': 1.6, 'CO_broken': 1.6, 'CO_outer': 1.3, 'CO_stump': 1.6, 'CO_seats': 0.6, 'CO_arcade_0': 0.5, 'CO_arcade_1': 0.5, 'CO_arcade_2': 0.5}
lum = lambda a: a @ np.array([0.2126, 0.7152, 0.0722], np.float32)


def pixels(im):
    w, h = im.size; p = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(p); return p.reshape(h, w, 4)


def bilinear(a, y, x):
    h, w = a.shape[:2]; y = np.clip(y, 0, h - 1.001); y0 = y.astype(int); x0 = np.floor(x).astype(int); fy, fx = (y - y0)[..., None], (x - x0)[..., None]; x0 %= w; x1 = (x0 + 1) % w
    return (a[y0, x0] * (1 - fx) + a[y0, x1] * fx) * (1 - fy) + (a[y0 + 1, x0] * (1 - fx) + a[y0 + 1, x1] * fx) * fy


def grade_sky(w=4096):
    """The photographed sky, made darker and bluer, its moon moved to where the game's moon stands. Rows from the bottom up, columns in Blender's order."""
    src = sorted(glob.glob(SKY_SRC + r'\**\*.hdr', recursive=True), key=os.path.getsize)[-1]; a = pixels(bpy.data.images.load(src, check_existing=True))[..., :3]; H, W = a.shape[:2]
    s = lum(a); k = np.unravel_index(s.argmax(), s.shape); el0, az0 = (k[0] / H - 0.5) * math.pi, k[1] / W
    v = Vector((SUN[0], -SUN[2], SUN[1])).normalized(); el1 = math.asin(v.z); az1 = (0.5 - math.atan2(v.y, v.x) / (2 * math.pi)) % 1  # Blender: u = 0.5 - atan2(y, x) / 2pi
    h = w // 2; el = ((np.arange(h) + 0.5) / h - 0.5) * math.pi; e = np.where(el > el1, el0 + (el - el1) * (math.pi / 2 - el0) / (math.pi / 2 - el1), np.where(el > 0, el * el0 / el1, 0.002)); u = (np.arange(w) + 0.5) / w - az1 + az0
    o = bilinear(a, np.repeat(((e / math.pi + 0.5) * H - 0.5)[:, None], w, 1), np.repeat((u * W - 0.5)[None], h, 0))
    l = lum(o)[..., None]; c = l * (1 - 0.65) + o * 0.65; x = np.clip(l / 0.75, 0, 4) ** 0.75  # more contrast, less brown
    cold, pale = np.array([0.30, 0.44, 0.78]), np.array([0.86, 0.95, 1.08]); tone = cold + (pale - cold) * np.clip(l / 1.3, 0, 1) ** 0.8; g = c * tone * x * 0.62
    fade = np.clip(np.sin(np.maximum(el, 0)) / 0.25, 0, 1)[:, None, None]; g = g * (0.55 + 0.45 * fade); g[el < 0] = np.array([0.012, 0.014, 0.022]); return np.clip(g, 0, 60).astype(np.float32)


def new_image(name, a, floaty=True):
    h, w = a.shape[:2]; old = bpy.data.images.get(name)
    if old: bpy.data.images.remove(old)
    im = bpy.data.images.new(name, w, h, float_buffer=floaty); b = np.ones((h, w, 4), np.float32); b[..., :3] = a; im.pixels.foreach_set(b.ravel()); im.update(); im.pack() if floaty else None; return im


def to_srgb(a): a = np.clip(a, 0, 1); return np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055)


def save_webp(name, srgb, path, q=88):
    """srgb: 0..1 as it should be stored, rows from the TOP."""
    h, w = srgb.shape[:2]; old = bpy.data.images.get(name)
    if old: bpy.data.images.remove(old)
    im = bpy.data.images.new(name, w, h); im.colorspace_settings.name = 'sRGB'; b = np.ones((h, w, 4), np.float32); b[..., :3] = srgb[::-1]; im.pixels.foreach_set(b.ravel()); im.filepath_raw = path; im.file_format = 'WEBP'; im.save(quality=q); print(os.path.basename(path), os.path.getsize(path) // 1024, 'KB')


def atlas(S):
    """A second set of picture coordinates, all parts on one sheet."""
    vl = S.view_layers[0]; bpy.context.window.scene = S
    if bpy.context.object and bpy.context.object.mode != 'OBJECT': bpy.ops.object.mode_set(mode='OBJECT')
    obs = [bpy.data.objects[n] for n in UNIQUE]; hid = {o: o.hide_viewport for o in obs}
    for o in S.objects: o.select_set(False)
    for o in obs:
        o.hide_viewport = False; o.select_set(True); u = o.data.uv_layers
        if 'Light' not in u: u.new(name='Light')
        u.active = u['Light']
    vl.objects.active = obs[0]; bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, area_weight=0.6, correct_aspect=False, scale_to_bounds=False); bpy.ops.uv.average_islands_scale(); bpy.ops.object.mode_set(mode='OBJECT')
    for o in obs:
        k = DENSITY.get(o.name, 1.0); l = o.data.uv_layers['Light'].data; a = np.empty(len(l) * 2, np.float32); l.foreach_get('uv', a); l.foreach_set('uv', a * k)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method='FRACTION', margin=0.0011, shape_method='AABB'); bpy.ops.object.mode_set(mode='OBJECT')
    for o in obs:
        o.hide_viewport = hid[o]; o.select_set(False); o.data.uv_layers.active = o.data.uv_layers['UVMap']; o.data.uv_layers['UVMap'].active_render = True


def bake(S, samples=384):
    """Sky glow and firelight with their bounces, without the moon (the game's moon is a real light)."""
    t0 = time.time(); bpy.context.window.scene = S; im = bpy.data.images.get('co_light')
    if im: bpy.data.images.remove(im)
    im = bpy.data.images.new('co_light', SIZE, SIZE, float_buffer=True, alpha=True); im.generated_color = (0, 0, 0, 0); im.colorspace_settings.name = 'Non-Color'
    S.render.engine = 'CYCLES'; S.cycles.device = 'GPU'; S.cycles.samples = samples; S.cycles.use_denoising = False; S.cycles.max_bounces = 6; S.cycles.diffuse_bounces = 5; S.cycles.sample_clamp_indirect = 6; moon_o = bpy.data.objects['L0_moon']; moon_o.hide_render = True
    b = S.render.bake; b.use_pass_direct = True; b.use_pass_indirect = True; b.use_pass_color = False; b.margin = 6; b.margin_type = 'EXTEND'; b.use_clear = False; b.use_selected_to_active = False
    back = []; sky = pixels(bpy.data.images['co_sky'])[..., :3]; img = S.world.node_tree.nodes; env = next(q for q in img if q.type == 'TEX_ENVIRONMENT'); real = env.image; env.image = new_image('co_sky_even', np.repeat(sky.mean(1, keepdims=True), 64, 1))  # the same sky all round: repeated parts share their light
    for m in {s.material for n in UNIQUE for s in bpy.data.objects[n].material_slots}:
        t = m.node_tree; n = t.nodes.new('ShaderNodeTexImage'); n.image = im; n.name = 'BAKE'; t.nodes.active = n; p = next(q for q in t.nodes if q.type == 'BSDF_PRINCIPLED'); i = p.inputs['Metallic']; l = i.links[0].from_socket if i.links else None; v = i.default_value; back.append((t, n, i, l, v))
        if l: t.links.remove(i.links[0])
        i.default_value = 0
    shown = {'CO_ground': 'CO_ground', 'CO_altar': 'CO_altar', 'CO_pillar': 'I_pillar_000', 'CO_broken': 'I_broken_000', 'CO_outer': 'I_outer_000', 'CO_stump': 'I_stump_000', 'CO_podium_wall': 'I_podium_wall_01', 'CO_podium_gate': 'I_podium_gate_00', 'CO_seats': 'I_seats_01', 'CO_arcade_0': 'I_arcade_0_00', 'CO_arcade_1': 'I_arcade_1_04', 'CO_arcade_2': 'I_arcade_2_03', 'CO_bowl': 'I_bowl_01', 'CO_banner_blue': 'I_banner_blueL_00', 'CO_banner_red': 'I_banner_redL_06'}
    for n in UNIQUE:
        o = bpy.data.objects[shown[n]]
        for q in S.objects: q.select_set(False)
        o.select_set(True); S.view_layers[0].objects.active = o; o.data.uv_layers.active = o.data.uv_layers['Light']; bpy.ops.object.bake(type='DIFFUSE'); o.data.uv_layers.active = o.data.uv_layers['UVMap']; print(n, round(time.time() - t0, 1))
    for t, n, i, l, v in back:
        t.nodes.remove(n); i.default_value = v
        if l: t.links.new(l, i)
    env.image = real; moon_o.hide_render = False; np.save(os.path.join(ART, 'co-light.npy'), pixels(im).astype(np.float16))


def finish_light(top=6.0):
    a = np.load(os.path.join(ART, 'co-light.npy')).astype(np.float32); m = (a[..., 3] > 0.5).astype(np.float32); c = np.clip(a[..., :3] * math.pi, 0, 30)
    med = c.copy()  # knock out single bright dots, then soften inside each island
    sh = [np.roll(np.roll(c, i, 0), j, 1) for i in (-1, 0, 1) for j in (-1, 0, 1)]; med = np.median(np.stack(sh), 0); hot = lum(c) > 1.6 * lum(med) + 0.05; c[hot] = med[hot]
    num, den = np.zeros_like(c), np.zeros_like(m)
    for i in range(-2, 3):
        for j in range(-2, 3): w = math.exp(-(i * i + j * j) / 2.4); r = np.roll(np.roll(m, i, 0), j, 1); num += w * r[..., None] * np.roll(np.roll(c, i, 0), j, 1); den += w * r
    c = np.where((m > 0)[..., None], num / np.maximum(den, 1e-6)[..., None], 0); print('light: middle', np.percentile(lum(c[m > 0]), [5, 50, 95, 99.5]))
    c = c * 0.84 + lum(c)[..., None] * 0.16  # firelight a little less orange than the lamps give
    for _ in range(5):  # bleed past the edges
        g = (lum(c) <= 0); n = np.zeros_like(c); d = np.zeros_like(m)
        for i, j in ((0, 1), (0, -1), (1, 0), (-1, 0)): r = np.roll(np.roll(c, i, 0), j, 1); k = (lum(r) > 0).astype(np.float32); n += r * k[..., None]; d += k
        c = np.where((g & (d > 0))[..., None], n / np.maximum(d, 1)[..., None], c)
    rng = np.random.default_rng(1); s = to_srgb(c / top) + (rng.random(c.shape[:2])[..., None] - 0.5) / 255  # a grain of noise hides steps in the dark
    save_webp('co_light_out', np.clip(s, 0, 1)[::-1], os.path.join(ART, 'co-light.webp'), 92)


def reflections(S, eye=(8.0, 0.0, 2.2)):
    """The arena seen all round from the sand: what bronze, marble and armour mirror. Same column order as the sky picture."""
    c = bpy.data.objects.get('CoPano') or bpy.data.objects.new('CoPano', bpy.data.cameras.new('CoPano'))
    if c.name not in S.collection.objects: S.collection.objects.link(c)
    c.data.type = 'PANO'; c.data.panorama_type = 'EQUIRECTANGULAR'; c.location = eye; c.rotation_euler = (math.pi / 2, 0, -math.pi / 2); cam = S.camera; S.camera = c; 
    r = S.render; keep = (r.resolution_x, r.resolution_y, r.image_settings.file_format); r.resolution_x, r.resolution_y = 1024, 512; S.cycles.samples = 256; S.cycles.use_denoising = True; r.image_settings.file_format = 'HDR'; r.filepath = os.path.join(ART, 'co-env.hdr'); bpy.ops.render.render(write_still=True, scene=S.name)
    S.camera = cam; r.resolution_x, r.resolution_y, r.image_settings.file_format = keep


def export(S):
    """The ring's parts are written once and placed by nodes; the two flat unique pieces go in as they are."""
    bpy.context.window.scene = S
    for o in S.objects: o.select_set(False)
    for o in S.objects:
        if o.type == 'MESH' and (o.name.startswith('I_') or o.name in ('CO_altar', 'CO_ground')): o.hide_viewport = False; o.select_set(True)
    for n in UNIQUE:
        u = bpy.data.objects[n].data.uv_layers; u.active = u['UVMap']; u['UVMap'].active_render = True
    p = os.path.join(ART, 'colosseum-raw.glb')
    bpy.ops.export_scene.gltf(filepath=p, export_format='GLB', use_selection=True, export_image_format='WEBP', export_image_quality=82, export_yup=True, export_apply=False, export_animations=False, export_tangents=False, export_vertex_color='MATERIAL', export_cameras=False, export_lights=False, export_extras=False, use_active_scene=True)
    tint = {}
    for m in bpy.data.materials:
        if m.name.startswith('CO_') and m.use_nodes:
            for n in m.node_tree.nodes:
                if n.type == 'MIX' and not n.inputs[7].is_linked: tint[m.name] = list(n.inputs[7].default_value)[:3]
                elif n.type == 'MIX' and not n.inputs[6].is_linked: tint[m.name] = list(n.inputs[6].default_value)[:3]
    json.dump(tint, open(os.path.join(ART, 'colosseum-tint.json'), 'w')); print('glb', os.path.getsize(p) // 1024, 'KB', tint)


def save_sky(gain=1.2, w=4096):
    a = pixels(bpy.data.images['co_sky'])[..., :3]; s = to_srgb(np.clip(a / gain, 0, 1)); rng = np.random.default_rng(2); s = s + (rng.random(s.shape[:2])[..., None] - 0.5) / 255
    save_webp('co_sky_out', np.clip(s, 0, 1)[::-1], os.path.join(ART, 'co-sky.webp'), 86)
