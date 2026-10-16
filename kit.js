// Real surface textures from the arena packs copied from MMO (/models/arenas/*.pak), with the canvas textures staying
// in place until a pack has arrived (or for good when it cannot be loaded).
import * as THREE from 'three';
import { fetchModel } from './modelpack.js';

const registry = new Map(); // material name -> { map, normalMap, emissiveMap }
const loading = new Map(); // pack file -> Promise<boolean>

export function parseGlb(buf) {
  const dv = new DataView(buf);
  let off = 12, json = null, bin = new Uint8Array(0);
  while (off < buf.byteLength) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    const data = new Uint8Array(buf, off + 8, len);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(data));
    else if (type === 0x004e4942) bin = data;
    off += 8 + len;
  }
  return { json, bin };
}
export function decode(bytes, mime) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type: mime }));
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('texture could not be decoded')); };
    img.src = url;
  });
}

async function register(buf) {
  const { json, bin } = parseGlb(buf);
  const cache = new Map();
  const tex = (index, srgb) => {
    if (index === undefined) return undefined;
    const src = json.textures[index].source, key = src * 2 + (srgb ? 1 : 0);
    if (!cache.has(key)) {
      const im = json.images[src], bv = json.bufferViews[im.bufferView];
      const bytes = bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
      cache.set(key, decode(bytes, im.mimeType).then((img) => {
        const t = new THREE.Texture(img);
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = 4;
        t.needsUpdate = true;
        return t;
      }));
    }
    return cache.get(key);
  };
  const swatches = new Set(json.nodes.map((n) => n.name).filter((n) => n && n.startsWith('mat_')));
  for (const m of json.materials) {
    if (!swatches.has('mat_' + m.name)) continue;
    const base = tex(m.pbrMetallicRoughness?.baseColorTexture?.index, true);
    if (!base) continue;
    const [map, normalMap, emissiveMap] = await Promise.all([base, tex(m.normalTexture?.index, false), tex(m.emissiveTexture?.index, true)]);
    registry.set(m.name, { map, normalMap, emissiveMap, emissive: emissiveMap ? new THREE.Color().fromArray(m.emissiveFactor ?? [1, 1, 1]) : null });
  }
}

/** Fetch a pack once; resolves false when it cannot be loaded. */
export function loadKit(file) {
  if (!loading.has(file)) loading.set(file, fetchModel('/models/arenas/' + file.replace(/\.pak$/, '.glb')).then(register).then(() => true).catch(() => false));
  return loading.get(file);
}

/** Which kit textures dress which surface, per arena style (surfaces: wall, wallDark, sand, sandDark, floor). */
export const KIT_STYLES = {
  marble: { pack: 'kit.pak', wall: 'carved', wallDark: 'obeliskstone', sand: 'sandstone', sandDark: 'sandbrick', floor: 'flagstone' },
  ice: { pack: 'kit.pak', wall: 'frostbrick', wallDark: 'ice', sand: 'snow', sandDark: 'frostbrick', floor: 'snow' },
  sandstone: { pack: 'kit.pak', wall: 'sandstone', wallDark: 'carved', sand: 'sand', sandDark: 'sandbrick', floor: 'flagstone' },
  brick: { pack: 'kit.pak', wall: 'sandbrick', wallDark: 'sandstone', sand: 'sand', sandDark: 'dirt', floor: 'cobble' },
  crypt: { pack: 'kit.pak', wall: 'mossbrick', wallDark: 'obeliskstone', sand: 'dirt', sandDark: 'cobble', floor: 'flagstone' },
  forge: { pack: 'forge.pak', wall: 'blackbrick', wallDark: 'basalt', sand: 'greybrick', sandDark: 'basalt', floor: 'basalt' },
  // the Dust2 textures (dust.pak, made by scripts/dust2-pack.mjs): the plain ones, and two other mixes of them that maps tint further
  dust: { pack: 'dust.pak', wall: 'brick', wallDark: 'plaster', sand: 'crate', sandDark: 'plank', floor: 'sand' },
  duststeel: { pack: 'dust.pak', wall: 'steel', wallDark: 'rust', sand: 'steelhazard', sandDark: 'steelb', floor: 'rock' },
  forum: { pack: 'kit.pak', wall: 'carved', wallDark: 'sandstone', sand: 'sandbrick', sandDark: 'obeliskstone', floor: 'sand' },
  dustroof: { pack: 'dust.pak', wall: 'brickvent', wallDark: 'steelb', sand: 'plywood', sandDark: 'steel', floor: 'rock' },
  glacier: { pack: 'kit.pak', wall: 'ice', wallDark: 'frostbrick', sand: 'snow', sandDark: 'frostbrick', floor: 'snow' },
  smelter: { pack: 'forge.pak', wall: 'greybrick', wallDark: 'blackbrick', sand: 'basalt', sandDark: 'blackbrick', floor: 'basalt' },
  dustplaza: { pack: 'dust.pak', wall: 'plasterx', wallDark: 'brickB', sand: 'cratedark', sandDark: 'plank', floor: 'sandfine' },
  overgrown: { pack: 'kit.pak', wall: 'mossbrick', wallDark: 'cobble', sand: 'dirt', sandDark: 'planks', floor: 'flagstone' },
  // the big free-for-all maps: market town (plaster, brick, crates, cobbles), village (sandbrick, mossy brick, planks, dirt), harbor (steel, rust, hazard stripes)
  dustbazaar: { pack: 'dust.pak', wall: 'plasterx', wallDark: 'brick', sand: 'crate', sandDark: 'plywood', floor: 'cobble' },
  dustvillage: { pack: 'kit.pak', wall: 'sandbrick', wallDark: 'mossbrick', sand: 'planks', sandDark: 'dirt', floor: 'cobble' },
  dustharbor: { pack: 'dust.pak', wall: 'steelb', wallDark: 'rust', sand: 'steelhazard', sandDark: 'steel', floor: 'rock' },
  dustcobble: { pack: 'dust.pak', wall: 'plaster', wallDark: 'brick', sand: 'cratedark', sandDark: 'plank', floor: 'cobble' },
};

/**
 * Put the real textures on a material once its pack is in. `repeat` is how many times the map tiles across the surface
 * (1 for the boxes, whose UVs already follow world size). `isCurrent()` lets a late pack skip an arena that is gone.
 */
export async function dressMaterial(mat, style, surface, repeat, isCurrent, onTexture) {
  const def = KIT_STYLES[style];
  if (!def) return;
  if (!(await loadKit(def.pack)) || !isCurrent()) return;
  const set = registry.get(def[surface]);
  if (!set) return;
  const put = (t) => { const c = t.clone(); c.repeat.set(repeat, repeat); c.wrapS = c.wrapT = THREE.RepeatWrapping; c.anisotropy = 4; c.needsUpdate = true; onTexture?.(c); return c; };
  mat.map = put(set.map);
  mat.bumpMap = null;
  if (set.normalMap) { mat.normalMap = put(set.normalMap); mat.normalScale.set(0.8, 0.8); }
  if (set.emissiveMap) { mat.emissiveMap = put(set.emissiveMap); mat.emissive = set.emissive.clone(); mat.emissiveIntensity = 0.9; }
  mat.needsUpdate = true;
}
