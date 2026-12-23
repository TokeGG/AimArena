# Which spot of a god is what: art/god_parts.py [god...]  (python with numpy and pillow; needs models/god-<god>.glb from scripts/rig-god.mjs)
# Reads the finished model, lays position and bone of every triangle into its picture, sorts every pixel by colour, metal and place, and writes models/god-<god>-parts.webp for the outfits (godskin.js):
# red the main cloth, green the second cloth and leather, blue the metal, all three the hair, black the skin and whatever keeps its colours. Prints how bright each part is (BRIGHT in godskin.js).
import sys, json, struct, io, os
import numpy as np
from PIL import Image, ImageFilter
N = 1024

def glb(path):
    b = open(path, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); return j, b[20 + n + 8:]
def acc(j, bin, i):
    a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]; T = {5121: 'u1', 5123: '<u2', 5125: '<u4', 5126: '<f4'}[a['componentType']]; k = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]; o = v.get('byteOffset', 0) + a.get('byteOffset', 0); s = v.get('byteStride') or np.dtype(T).itemsize * k
    r = np.lib.stride_tricks.as_strided(np.frombuffer(bin, T, offset=o, count=1), (a['count'], k), (s, np.dtype(T).itemsize)).copy(); return r.astype(np.float32) / (np.iinfo(T).max if a.get('normalized') else 1)
def image(j, bin, tex): i = j['images'][j['textures'][tex].get('source', j['textures'][tex].get('extensions', {}).get('EXT_texture_webp', {}).get('source', 0))]; v = j['bufferViews'][i['bufferView']]; o = v.get('byteOffset', 0); return Image.open(io.BytesIO(bin[o:o + v['byteLength']])).convert('RGB')

def spread(j, bin, p):
    """Position and strongest bone for every pixel of the picture."""
    P = acc(j, bin, p['attributes']['POSITION']); U = acc(j, bin, p['attributes']['TEXCOORD_0']) * N; J = acc(j, bin, p['attributes']['JOINTS_0']); W = acc(j, bin, p['attributes']['WEIGHTS_0']); B = J[np.arange(len(J)), W.argmax(1)].astype(int); lod = p.get('extras', {}).get('lod'); I = acc(j, bin, p['indices'])[:, 0].astype(int); I = (I[:lod[0][1]] if lod else I).reshape(-1, 3)
    pos = np.zeros((N, N, 3), np.float32); bone = np.full((N, N), -1, np.int16)
    for a, b, c in I:
        u = U[[a, b, c]]; x0, y0 = np.floor(u.min(0)).astype(int) - 1; x1, y1 = np.ceil(u.max(0)).astype(int) + 1; x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, N - 1), min(y1, N - 1)
        if x1 < x0 or y1 < y0: continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1) + .5, np.arange(y0, y1 + 1) + .5); d = (u[1, 0] - u[0, 0]) * (u[2, 1] - u[0, 1]) - (u[2, 0] - u[0, 0]) * (u[1, 1] - u[0, 1])
        if abs(d) < 1e-9: continue
        w1 = ((X - u[0, 0]) * (u[2, 1] - u[0, 1]) - (u[2, 0] - u[0, 0]) * (Y - u[0, 1])) / d; w2 = ((u[1, 0] - u[0, 0]) * (Y - u[0, 1]) - (X - u[0, 0]) * (u[1, 1] - u[0, 1])) / d; w0 = 1 - w1 - w2; m = (w0 > -.12) & (w1 > -.12) & (w2 > -.12)
        if not m.any(): continue
        q = w0[..., None] * P[a] + w1[..., None] * P[b] + w2[..., None] * P[c]; pos[y0:y1 + 1, x0:x1 + 1][m] = q[m]; bone[y0:y1 + 1, x0:x1 + 1][m] = B[a]
    return pos, bone

def main(god):
    j, bin = glb(f'models/god-{god}.glb'); p = next(p for m in j['meshes'] for p in m['primitives'] if j['materials'][p['material']]['name'] == 'Material_0'); mat = j['materials'][p['material']]['pbrMetallicRoughness']
    col = np.asarray(image(j, bin, mat['baseColorTexture']['index']).resize((N, N), Image.LANCZOS), np.float32) / 255; orm = np.asarray(image(j, bin, mat['metallicRoughnessTexture']['index']).resize((N, N), Image.LANCZOS), np.float32) / 255
    pos, bone = spread(j, bin, p); names = [j['nodes'][i]['name'] for i in j['skins'][0]['joints']]; is_ = lambda *k: np.isin(bone, [i for i, n in enumerate(names) if any(n.startswith(x) for x in k)])
    mx, mn = col.max(2), col.min(2); v = mx; s = (mx - mn) / np.maximum(mx, 1e-3); r, g, b = col[..., 0], col[..., 1], col[..., 2]; h = np.where(mx == r, ((g - b) / np.maximum(mx - mn, 1e-4)) % 6, np.where(mx == g, (b - r) / np.maximum(mx - mn, 1e-4) + 2, (r - g) / np.maximum(mx - mn, 1e-4) + 4)) * 60
    metal = orm[..., 2] > .45; y = pos[..., 1]; head = is_('head') ; arm = is_('upperarm', 'forearm', 'hand'); leg = is_('thigh', 'shin', 'foot'); skinny = (h > 6) & (h < 38) & (s > .22) & (s < .72) & (v > .32) & ~metal; on = bone >= 0
    A = np.zeros((N, N), bool); B = A.copy(); C = A.copy(); D = A.copy()
    if god == 'zeus':
        C = metal | ((h > 30) & (h < 58) & (s > .42) & ~arm & ~head & (v > .25)); hairy = (is_('head', 'neck') | ((y > 1.36) & (np.abs(pos[..., 0]) < .17) & (pos[..., 2] > .02))) & (s < .24) & (v > .3) & ~metal; D = hairy; B = (((h > 185) & (h < 268) & (s > .17)) | ((b > r * 1.04) & (v < .5))) & ~arm & ~D & ~head; A = ~C & ~D & ~B & (s < .3) & (v > .34) & ~arm & ~head & (y > .55); B |= is_('foot', 'shin') & ~C & ~skinny & (v < .4)
    elif god == 'poseidon':
        teal = (h > 90) & (h < 215) & (s > .12); D = head & (v < .36) & ~metal & ~((h < 25) & (s > .5)); A = ~head & (teal | ((v < .28) & (s < .5))) & ~leg & (y > .92); B = ~head & (teal | (v < .3)) & ~A; C = metal & ~A & ~B & ~D
    elif god == 'athena':
        D = is_('head', 'neck', 'chest', 'spine') & (v < .26) & ~metal & (pos[..., 2] < .05); C = metal & ~D; pale = (s < .34) & (v > .42) & ~metal; A = pale & ~D; B = ~metal & ~A & ~D & ~skinny & (v < .5)
    elif god == 'hades':
        D = head & (v < .3) & ~metal; bone_ = (v > .5) & (s < .4) & (~metal | is_('chest', 'spine', 'hips')); trim = is_('head', 'neck', 'shoulder', 'upperarm', 'forearm', 'hand', 'shin', 'foot'); C = metal & ~D & ~bone_ & (trim | (v > .36)); violet = (h > 235) & (h < 335) & (s > .2); B = ~C & ~D & ~bone_ & ~head & (violet | ((h < 40) & (s > .3))); A = ~C & ~D & ~bone_ & ~head & ~B
    elif god == 'artemis':
        D = ((s < .22) & (v > .26) & ~metal & (y > 1.15)); green = (h > 75) & (h < 175) & (s > .16); C = metal & ~D & ~green; A = green & ~D; B = ~C & ~D & ~A & ~head & ~(skinny & arm & (v > .45)) & ~is_('hand') & ~((y > 1.36) & skinny)
    for m in (A, B, C, D): m &= on
    out = np.zeros((N, N, 3), np.float32); out[A] = (1, 0, 0); out[B] = (0, 1, 0); out[C] = (0, 0, 1); out[D] = (1, 1, 1)
    im = Image.fromarray((out * 255).astype(np.uint8)); im = im.filter(ImageFilter.ModeFilter(5)); a = np.asarray(im).copy(); off = ~on
    for _ in range(6): # into the empty space round every piece, so no edge shows
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)): sh = np.roll(a, (dy, dx), (0, 1)); so = np.roll(off, (dy, dx), (0, 1)); f = off & ~so; a[f] = sh[f]; off = off & ~f
    Image.fromarray(a).filter(ImageFilter.GaussianBlur(.7)).resize((768, 768), Image.LANCZOS).save(f'models/god-{god}-parts.webp', quality=88, method=6)
    lin = ((col <= .04045) * col / 12.92 + (col > .04045) * ((col + .055) / 1.055) ** 2.4) @ np.array([.3, .59, .11]); print(god, 'bright', [round(float(np.median(lin[m])), 3) if m.any() else .2 for m in (A, B, C, D)], 'share', [round(float(m.sum() / on.sum()), 2) for m in (A, B, C, D)], os.path.getsize(f'models/god-{god}-parts.webp') // 1024, 'KB')
for g in sys.argv[1:] or ['zeus', 'poseidon', 'athena', 'hades', 'artemis']: main(g)
