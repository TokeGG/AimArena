// The sidearm: a Glock 17 (models/glock.pak) and its paint jobs. A skin recolours the gun's own texture by brightness, so the slide
// serrations, the grip texture and the edge wear all stay, the way Counter-Strike's finishes sit on the same model.
// The gun points down -Z with the top of the slide up (+Y), and its origin is the middle of the grip, about 0.26 long.
// While the file loads (or if it cannot) a plain box pistol stands in, and the asset version bump rebuilds everything that holds one.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { fetchModel } from './modelpack.js';
import { parseGlb, decode } from './kit.js';
import { bumpAssetVer } from './assets.js';
import { gunNum } from './rigfx.js';

const GUN_FILE = '/models/glock.glb';
const LEN = 0.5, MUZZLE = 0.4; // the file's own units: the gun is 0.5 long and its muzzle is 0.4 from the grip point (see scripts/models/weapons.json)
const GRIP = [-0.115, 0.045, 0]; // the middle of the handle in the file's frame (x = toward the top of the slide when the muzzle is up)
export const GUN_SCALE = 0.52; // 0.5 file units -> a 0.26 m pistol in the hand

// ------------------------------------------------------------------ skins
const hash = (x, y, s) => { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 2147483647)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const smooth = (t) => t * t * (3 - 2 * t);
/** Value noise, 0..1. */
function noise(x, y, s = 0) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = smooth(x - x0), fy = smooth(y - y0);
  const a = hash(x0, y0, s), b = hash(x0 + 1, y0, s), c = hash(x0, y0 + 1, s), d = hash(x0 + 1, y0 + 1, s);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
const fbm = (x, y, s) => noise(x, y, s) * 0.55 + noise(x * 2.1, y * 2.1, s + 7) * 0.3 + noise(x * 4.3, y * 4.3, s + 13) * 0.15;
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const ramp = (stops, t) => { t = Math.max(0, Math.min(1, t)); for (let i = 1; i < stops.length; i++) if (t <= stops[i][0]) { const [t0, c0] = stops[i - 1], [t1, c1] = stops[i]; return mix(c0, c1, (t - t0) / (t1 - t0 || 1)); } return stops[stops.length - 1][1]; };
const hexRgb = (h) => { const n = parseInt(String(h).slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

/**
 * paint(u, v, L, slide, glow): the colour of one texel. L is the base texture's own brightness (0..1, detail), slide is 1 on the dark slide
 * and 0 on the lighter frame, (u, v) the texture position, glow the player's glow colour as [r, g, b].
 * Order MUST match LOOK_PARTS.gun in sim.js. `unlock` levels are in LOOK_UNLOCK.gun.
 */
export const SKINS = [
  { name: 'Factory Issue', keep: true, rough: 0.55, met: 0.25 },
  { name: 'Dune Camo', rough: 0.9, met: 0.1, paint: (u, v, L, sl) => { const n = fbm(u * 9, v * 9, 3); const c = n < 0.42 ? [150, 118, 74] : n < 0.58 ? [201, 170, 118] : [96, 78, 52]; return mix(c, c.map((x) => x * 0.55), sl * 0.5).map((x) => x * (0.45 + L * 1.1)); } },
  { name: 'Candy Apple', rough: 0.2, met: 0.55, paint: (u, v, L, sl) => mix([210, 20, 36], [110, 6, 18], sl).map((x) => x * (0.5 + L * 1.05)) },
  { name: 'Aqua Spirit', rough: 0.25, met: 0.5, paint: (u, v, L, sl) => { const w = fbm(u * 6 + Math.sin(v * 9) * 0.6, v * 6, 11); const c = ramp([[0, [8, 60, 120]], [0.5, [20, 150, 205]], [0.8, [190, 240, 255]], [1, [255, 255, 255]]], w * 1.25); return mix(c, c.map((x) => x * 0.5), sl * 0.55).map((x) => x * (0.5 + L)); } },
  { name: 'Ember Burner', rough: 0.4, met: 0.4, glowy: true, paint: (u, v, L, sl) => { const t = 1 - v + (fbm(u * 8, v * 5, 5) - 0.5) * 0.7; const c = ramp([[0, [16, 10, 10]], [0.35, [150, 30, 6]], [0.65, [255, 120, 20]], [1, [255, 215, 90]]], t); return c.map((x) => x * (0.45 + L * 0.95)); } },
  { name: 'Sunset Fade', rough: 0.3, met: 0.45, paint: (u, v, L, sl) => { const t = u * 0.8 + v * 0.4 + (noise(u * 5, v * 5, 2) - 0.5) * 0.12; const c = ramp([[0, [255, 205, 40]], [0.4, [255, 120, 70]], [0.7, [225, 60, 150]], [1, [110, 60, 200]]], t); return mix(c, c.map((x) => x * 0.6), sl * 0.45).map((x) => x * (0.5 + L)); } },
  { name: 'Neon Noir', rough: 0.35, met: 0.5, glowy: true, paint: (u, v, L, sl, gl) => { const line = Math.abs(Math.sin((u * 1.4 + v) * 38)) > 0.93 ? 1 : 0; const base = sl ? [12, 12, 16] : [24, 24, 30]; const c = line ? gl : base; return c.map((x, i) => (line ? x : x + (L * 40))); } },
  { name: 'Gamma Burst', rough: 0.3, met: 0.45, glowy: true, paint: (u, v, L) => { const n = fbm(u * 7 + fbm(u * 3, v * 3, 4) * 2, v * 7, 9); const c = ramp([[0, [6, 40, 36]], [0.45, [20, 160, 90]], [0.7, [140, 230, 60]], [1, [220, 255, 140]]], n * 1.2); return c.map((x) => x * (0.5 + L * 0.9)); } },
  { name: 'Night Galaxy', rough: 0.25, met: 0.6, glowy: true, paint: (u, v, L) => { const n = fbm(u * 6, v * 6, 21); const c = ramp([[0, [14, 8, 44]], [0.5, [60, 30, 130]], [1, [150, 90, 220]]], n * 1.3); const star = hash(Math.floor(u * 260), Math.floor(v * 260), 5) > 0.992 ? 255 : 0; return c.map((x) => Math.min(255, x * (0.45 + L * 0.9) + star)); } },
  { name: 'Dragon Ink', rough: 0.3, met: 0.5, paint: (u, v, L, sl) => { const gx = u * 46, gy = v * 46 + (Math.floor(gx) % 2) * 0.5; const fx = gx - Math.floor(gx), fy = gy - Math.floor(gy); const scale = Math.hypot(fx - 0.5, fy - 0.5) < 0.42 ? 1 : 0; const c = scale ? mix([190, 24, 28], [120, 10, 16], hash(Math.floor(gx), Math.floor(gy), 3)) : [14, 10, 10]; return mix(c, c.map((x) => x * 0.5), sl * 0.5).map((x) => x * (0.5 + L)); } },
];

const matCache = new Map();
let sourceImage = null; // the gun's own texture
function skinMaterial(skinIdx, glow) {
  const sk = SKINS[skinIdx] || SKINS[0];
  const key = `${skinIdx}|${sk.glowy && skinIdx === 6 ? glow : ''}`;
  if (matCache.has(key)) return matCache.get(key);
  let mat;
  if (sk.keep || !sourceImage || typeof document === 'undefined') {
    mat = new THREE.MeshStandardMaterial({ roughness: sk.rough, metalness: sk.met });
    if (sourceImage) { const t = new THREE.Texture(sourceImage); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true; mat.map = t; }
    else mat.color = new THREE.Color(0x3a3a3f);
  } else {
    const S = 512, cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.drawImage(sourceImage, 0, 0, S, S);
    const img = g.getImageData(0, 0, S, S), d = img.data, gl = hexRgb(glow);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const L = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
      const sat = Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
      const slide = L < 0.3 && sat < 55 ? 1 : 0; // the black slide against the tan frame
      const c = sk.paint(x / S, y / S, Math.min(1, L * 1.5), slide, gl);
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
    }
    g.putImageData(img, 0, 0);
    const map = new THREE.CanvasTexture(cv);
    map.flipY = false; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
    mat = new THREE.MeshStandardMaterial({ map, roughness: sk.rough, metalness: sk.met });
    if (sk.glowy) { mat.emissive = new THREE.Color(0xffffff); mat.emissiveMap = map; mat.emissiveIntensity = 0.55; }
  }
  matCache.set(key, mat);
  return mat;
}

// ------------------------------------------------------------------ the model
let gunGeo = null, loading = null;
export const gunReady = () => !!gunGeo;
/** Fetch and parse the Glock once; bumps the asset version so guns already built rebuild with it. */
export function loadGun() {
  if (!loading) {
    loading = fetchModel(GUN_FILE).then(async (buf) => {
      const gltf = await new Promise((ok, no) => new GLTFLoader().parse(buf, '', ok, no));
      // decode the texture ourselves: an image element only needs blob: images (a strict page policy can refuse the loader's own route)
      const { json, bin } = parseGlb(buf);
      const im = json.images[0], bv = json.bufferViews[im.bufferView];
      sourceImage = await decode(bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength), im.mimeType);
      gltf.scene.traverse((o) => { if (o.isMesh && !gunGeo) gunGeo = o.geometry; });
      matCache.clear();
      bumpAssetVer();
      return !!gunGeo;
    }).catch(() => false);
  }
  return loading;
}

const boxMat = (c, r = 0.5, m = 0.4) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
/** The box pistol shown until the Glock file has arrived. */
function placeholder() {
  const g = new THREE.Group();
  const add = (w, h, l, y, z, m) => { const me = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), m); me.position.set(0, y, z); g.add(me); };
  add(0.026, 0.034, 0.2, 0.03, -0.07, boxMat(0x23252b));
  add(0.024, 0.07, 0.04, -0.03, 0.02, boxMat(0x3a3a3f));
  return g;
}

/** Build the Glock. opts.flash adds the muzzle-flash mesh (userData.flash); opts.shadow makes it cast shadows. */
export function buildRifle(skinIdx = 0, glow = '#35e0ff', opts = {}) {
  const root = new THREE.Group();
  const inner = new THREE.Group();
  if (gunGeo) {
    const mesh = new THREE.Mesh(gunGeo, skinMaterial(skinIdx, glow));
    if (opts.shadow) mesh.castShadow = true;
    // file frame (muzzle +Y, slide top +X, side +Z) -> game frame (muzzle -Z, top +Y), the middle of the handle at the origin
    mesh.position.set(-GRIP[0], -GRIP[1], -GRIP[2]);
    inner.add(mesh);
    inner.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0)));
    inner.scale.setScalar(GUN_SCALE);
  } else { inner.add(placeholder()); loadGun(); }
  if (opts.view) { root.userData.viewInner = inner; root.userData.viewBase = { q: inner.quaternion.clone(), s: inner.scale.x }; applyView(root, 0); }
  root.add(inner);
  // a small sight dot in the player's glow colour
  const accent = new THREE.MeshBasicMaterial({ color: glow });
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0035, 6, 4), accent);
  dot.position.set(0, 0.153, -(MUZZLE - GRIP[1]) * GUN_SCALE * 0.9);
  root.add(dot);
  root.userData.accent = accent;
  if (opts.flash) {
    const flash = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe9a0 }));
    flash.position.set(gunNum('fx'), 0.13 + gunNum('fy'), -(MUZZLE - GRIP[1]) * GUN_SCALE - 0.02 - gunNum('fz')); root.userData.flashBase = [0, 0.13, -(MUZZLE - GRIP[1]) * GUN_SCALE - 0.02]; // the dev panel can move the flash point (Models > Pistol)
    flash.visible = false;
    root.add(flash);
    root.userData.flash = flash;
  }
  return root;
}
/** The first-person numbers at grip amount k (0 one hand, 1 both): the pistol's tilt, size and place in your hands, and the muzzle flash point. */
function applyView(root, k) {
  const inner = root.userData.viewInner, b = root.userData.viewBase; if (!inner || !b) return;
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(gunNum('vrx', k) * Math.PI / 180, gunNum('vry', k) * Math.PI / 180, gunNum('vrz', k) * Math.PI / 180)), size = gunNum('vsize', k);
  inner.quaternion.copy(b.q).premultiply(q); inner.scale.setScalar(b.s * size); inner.position.set(gunNum('vpx', k), gunNum('vpy', k), gunNum('vpz', k));
  root.userData.viewE = q;
}
export function updateViewGun(root, k) {
  if (!root) return; applyView(root, k);
  const f = root.userData.flash, fb = root.userData.flashBase, inner = root.userData.viewInner;
  // the muzzle flash rides with the pistol (its turn, size and place in the hand), then the dev's own flash-point nudge
  if (f && fb) { f.position.set(fb[0], fb[1], fb[2]).multiplyScalar(gunNum('vsize', k)).applyQuaternion(root.userData.viewE || new THREE.Quaternion()).add(inner ? inner.position : new THREE.Vector3()).add(new THREE.Vector3(gunNum('fx', k), gunNum('fy', k), -gunNum('fz', k))); }
}
export { LEN as GUN_LENGTH };
