# Faces: the picture-to-3D generator leaves eyes and lips smudged on some gods. shot() takes a straight-on picture of the head's bare colours, art/face_draw.py sharpens it with the
# picture generator (little enough freedom that every feature stays where the head has it), and face() puts the sharpened picture back on the head's texture.
# exec after god_body.py and god_rig.py; body() there calls face() for every god with a picture in art/faces.
FACE = {'athena': dict(x=.0, z=1.615, wide=.30), 'athena2': dict(x=.0, z=1.615, wide=.30), 'artemis': dict(x=.0, z=1.625, wide=.30), 'artemis2': dict(x=.0, z=1.625, wide=.30)}   # the middle of the square picture and its width, metres, on the levelled body
FACES = os.path.join(ROOT, 'art', 'faces')


def colour_image(o):
    n = next(x for x in o.data.materials[0].node_tree.nodes if x.type == 'BSDF_PRINCIPLED'); return n.inputs['Base Color'].links[0].from_node.image


def shot(god, size=1024):
    """art/faces/<god>-raw.png: the head from the front, colours only, no light."""
    os.makedirs(FACES, exist_ok=True); F = FACE[god]; o = body(god); im = colour_image(o); sc = bpy.context.scene
    for x in sc.objects: x.hide_render = x is not o
    m = bpy.data.materials.new('flat'); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); a = t.nodes.new('ShaderNodeTexImage'); a.image = im; e = t.nodes.new('ShaderNodeEmission'); out = t.nodes.new('ShaderNodeOutputMaterial'); t.links.new(a.outputs[0], e.inputs[0]); t.links.new(e.outputs[0], out.inputs[0]); o.data.materials.clear(); o.data.materials.append(m)
    c = bpy.data.cameras.new('c'); c.type = 'ORTHO'; c.ortho_scale = F['wide']; co = bpy.data.objects.new('c', c); co.location = (F['x'], -2, F['z']); co.rotation_euler = (math.pi / 2, 0, 0); sc.collection.objects.link(co); sc.camera = co
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.4, .4, .4, 1)
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 16; sc.cycles.use_denoising = False; sc.view_settings.view_transform = 'Standard'; sc.render.resolution_x = sc.render.resolution_y = size; sc.render.resolution_percentage = 100; sc.render.image_settings.file_format = 'PNG'; sc.render.filepath = os.path.join(FACES, god + '-raw.png'); bpy.ops.render.render(write_still=True)


def face(o, god):
    """Paint art/faces/<god>.png onto the skin that looks forward."""
    path = os.path.join(FACES, god + '.png')
    if god not in FACE or not os.path.exists(path): return
    F = FACE[god]; pic = bpy.data.images.load(path, check_existing=False); W = pic.size[0]; q = np.empty(W * W * 4, np.float32); pic.pixels.foreach_get(q); q = q.reshape(W, W, 4)[:, :, :3]; msk = bpy.data.images.load(os.path.join(FACES, god + '-mask.png'), check_existing=False); k = np.empty(W * W * 4, np.float32); msk.pixels.foreach_get(k); k = k.reshape(W, W, 4)[:, :, 0]
    im = colour_image(o); w, h = im.size; p = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(p); p = p.reshape(h, w, 4); a = verts(o); uv = np.empty(len(o.data.loops) * 2, np.float32); o.data.uv_layers.active.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2); half = F['wide'] / 2; met = pixels(pictures(o)[1])
    tree = BVHTree.FromPolygons([v.co.copy() for v in o.data.vertices], [tuple(f.vertices) for f in o.data.polygons]); vn = np.empty(len(a) * 3, np.float32); o.data.vertices.foreach_get('normal', vn); vn = vn.reshape(-1, 3); n = 0
    for f in o.data.polygons:
        vs = list(f.vertices); P = a[vs]
        if P[:, 1].min() > .02 or np.abs(P[:, 0] - F['x']).max() > half or np.abs(P[:, 2] - F['z']).max() > half or f.normal.y > -.15: continue
        c = P.mean(0); hit = tree.ray_cast(Vector((float(c[0]), -1.0, float(c[2]))), Vector((0, 1, 0)))
        if hit[0] is None or hit[0].y < c[1] - .004: continue     # something in front of it
        t = uv[list(f.loop_indices)] * (w, h); x0, y0 = np.floor(t.min(0)).astype(int) - 2; x1, y1 = np.ceil(t.max(0)).astype(int) + 3; X, Y = np.meshgrid(np.arange(max(x0, 0), min(x1, w)), np.arange(max(y0, 0), min(y1, h))); A, B, C = t; d = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1])
        if abs(d) < 1e-9: continue
        l0 = ((B[1] - C[1]) * (X + .5 - C[0]) + (C[0] - B[0]) * (Y + .5 - C[1])) / d; l1 = ((C[1] - A[1]) * (X + .5 - C[0]) + (A[0] - C[0]) * (Y + .5 - C[1])) / d; l2 = 1 - l0 - l1; m = (l0 > -.08) & (l1 > -.08) & (l2 > -.08)
        if not m.any(): continue
        L = np.stack([l0[m], l1[m], l2[m]], 1); S = L @ P; ny = -(L @ vn[vs])[:, 1]; gx = ((S[:, 0] - F['x']) / F['wide'] + .5) * W - .5; gy = ((S[:, 2] - F['z']) / F['wide'] + .5) * W - .5; ix, iy = np.clip(np.floor(gx).astype(int), 0, W - 2), np.clip(np.floor(gy).astype(int), 0, W - 2); fx, fy = (gx - ix)[:, None], (gy - iy)[:, None]
        g = lambda z: (z[iy, ix] * (1 - fx) + z[iy, ix + 1] * fx) * (1 - fy) + (z[iy + 1, ix] * (1 - fx) + z[iy + 1, ix + 1] * fx) * fy
        u = met[np.clip((Y[m] / h * met.shape[0]).astype(int), 0, met.shape[0] - 1), np.clip((X[m] / w * met.shape[1]).astype(int), 0, met.shape[1] - 1), 2]; s = (g(k[:, :, None])[:, 0] * np.clip((ny - .22) / .3, 0, 1) * (u < .4))[:, None]; p[Y[m], X[m], :3] = p[Y[m], X[m], :3] * (1 - s) + g(q) * s; n += 1
    im.pixels.foreach_set(p.ravel()); im.update(); print(god, 'face painted on', n, 'faces')
