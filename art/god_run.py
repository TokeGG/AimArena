# blender -b --factory-startup --python art/god_run.py -- zeus [test]   (one god from the generated mesh to art/gods/<god>.glb + .json)
import sys, os, time, faulthandler
faulthandler.dump_traceback_later(float(os.environ.get('LIMIT', '100')), exit=True)
here = os.path.join(os.getcwd(), 'art'); T0 = time.time()
for f in ('god_body.py', 'god_rig.py', 'god_hands.py', 'god_faces.py'): exec(compile(open(os.path.join(here, f), encoding='utf8').read(), f, 'exec'))
def timed(fn):
    def g(*a, **k): t = time.time(); r = fn(*a, **k); print(f'  [{fn.__name__} {time.time() - t:.1f}s]', flush=True); return r
    return g
for n in ('load', 'body', 'joints', 'fingers', 'rest', 'weigh', 'posed', 'store', 'shoot', 'take_off', 'put_on', 'grip'): globals()[n] = timed(globals()[n])
args = sys.argv[sys.argv.index('--') + 1:]
pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'OPTIX'; pr.get_devices(); [setattr(d, 'use', True) for d in pr.devices]
for god in args:
    if god not in GODS: continue
    [bpy.data.objects.remove(x) for x in list(scene().objects) if x.type in ('MESH', 'ARMATURE')]; o = load(god)
    if 'ruler' in args: ruler(o, views='fs')
    if 'look' in args: look(o)
    if 'face' in args: shot(god); continue
    if god in MARKS and 'ruler' not in args: rig(god, test='test' in args)
print('all', round(time.time() - T0, 1), 's')
