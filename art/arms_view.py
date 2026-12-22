# Pictures of the six weapons for checking (exec after god_arms.py): view(out_dir)
def view(out, samples=40):
    sc = bpy.data.scenes['Arms']; objs = [o for o in sc.objects if o.type == 'MESH']; order = ['zeus', 'poseidon', 'athena', 'ares', 'hades', 'artemis']
    for o in objs: k = order.index(o.name.split('.')[0]); o.location = (k * 0.3 - 0.75, 0, 0); o.rotation_euler = (0, 0, math.radians(90) if k == 5 else math.radians(-14))
    w = bpy.data.worlds.get('ArmsW') or bpy.data.worlds.new('ArmsW'); sc.world = w; w.use_nodes = True; bg = w.node_tree.nodes.get('Background'); bg.inputs[0].default_value = (0.10, 0.12, 0.17, 1); bg.inputs[1].default_value = 0.35
    for n, loc, rot, size, e, col in (('k', (-1.6, -1.8, 1.6), (55, 0, -40), 1.0, 110, (1, 0.86, 0.68)), ('r', (1.8, 1.4, 1.2), (-65, 0, -50), 0.8, 120, (0.6, 0.75, 1)), ('f', (0.8, -2.2, 0.1), (88, 0, 18), 1.6, 16, (1, 1, 1))):
        l = bpy.data.lights.new(n, 'AREA'); l.energy = e; l.size = size; l.color = col; o = bpy.data.objects.new(n, l); sc.collection.objects.link(o); o.location = loc; o.rotation_euler = [math.radians(a) for a in rot]
    c = bpy.data.cameras.new('ac'); co = bpy.data.objects.new('ac', c); sc.collection.objects.link(co); sc.camera = co; co.rotation_euler = (math.radians(90), 0, 0)
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'GPU'; sc.cycles.samples = samples; sc.cycles.use_denoising = True; sc.view_settings.view_transform = 'AgX'; sc.render.resolution_x = 1500
    for name, loc, lens, h in (('arms1', (0, -3.2, -0.03), 60, 1300), ('arms2', (0, -1.9, 0.54), 38, 640)):
        co.location = loc; c.lens = lens; sc.render.resolution_y = h; sc.render.filepath = os.path.join(out, name + '.png'); bpy.ops.render.render(write_still=True, scene='Arms')
