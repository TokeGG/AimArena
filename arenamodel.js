// The "visual layer" of a map: a real 3D model (a scrambled .pak, see modelpack.js) drawn instead of the map's collision pieces.
// Free-for-all Dust 2 is the real Dust2 model (scripts/dust2-build.mjs); the boxes, ramps and walkways in maps.js are only what the game
// collides with. The model is parsed once and shared: every arena built from it (a match, the menu, the map editor's preview) gets its own
// copy of the scene graph, and the geometry and textures are shared.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { fetchModel } from './modelpack.js';

const cache = new Map(); // url -> Promise<THREE.Group | null>

function load(url) {
  if (!cache.has(url)) {
    cache.set(url, fetchModel(url).then((buf) => new Promise((ok, no) => new GLTFLoader().parse(buf, '', ok, no))).then((gltf) => {
      gltf.scene.traverse((o) => {
        if (!o.isMesh) return;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          m.metalness = 0; m.roughness = 1; // flat painted surfaces, no shine
          if (m.map) { m.map.colorSpace = THREE.SRGBColorSpace; m.map.anisotropy = 4; }
        }
      });
      return gltf.scene;
    }).catch((e) => { console.warn('arena model could not be loaded', e); return null; }));
  }
  return cache.get(url);
}

/**
 * Add the model (`visual.model` is its .glb url; the pack next to it is what is fetched) to `parent`, with a flat top on every solid piece of
 * `walls` (the model is a hollow shell, see addTopCaps). Returns { group, ready }: `group` is in the scene at once (empty until the model has
 * loaded) and `ready` resolves with it. If the model cannot be loaded the pieces are drawn plain instead. `shadows()` says whether the arena
 * casts shadows.
 */
/** Seed the cache with a model that is not on the server yet (the importer's preview): `glb` is the unscrambled .glb bytes. */
export function preloadArenaModel(url, glb) {
  cache.set(url, new Promise((ok, no) => new GLTFLoader().parse(glb, '', ok, no)).then((g) => { tidy(g.scene); return g.scene; }).catch(() => null));
}
function tidy(scene) {
  scene.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) { m.metalness = 0; m.roughness = 1; if (m.map) { m.map.colorSpace = THREE.SRGBColorSpace; m.map.anisotropy = 4; } }
  });
}
export function addArenaModel(parent, visual, shadows = () => false, walls = [], wallTop = null) {
  const group = new THREE.Group();
  group.name = 'arena-model';
  parent.add(group);
  const ready = load(visual.model).then((scene) => {
    if (!group.parent) return group;
    if (!scene) { if (wallTop) addPlainPieces(group, walls, wallTop); return group; } // (no model to be had: the pieces, plain)
    group.add(scene.clone(true));
    let plaster = null;
    scene.traverse((o) => { if (o.isMesh && !plaster && o.material.name === 'material_10') plaster = o.material.map; }); // the model's flat plaster texture
    addTopCaps(group, walls, plaster, visual.cap);
    setShadows(group, shadows());
    return group;
  });
  return { group, ready };
}

/** Shadows on or off for a model group (the high / low quality switch). */
export function setShadows(group, on) {
  group.traverse((o) => { if (o.isMesh) { o.castShadow = on; o.receiveShadow = on; } });
}

/** Anisotropic filtering of the model's textures. */
export function setAnisotropy(group, n) {
  group.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m.map && m.map.anisotropy !== n) { m.map.anisotropy = n; m.map.needsUpdate = true; }
  });
}

/**
 * The model is a hollow shell (only the faces next to open space exist), so from above the tops of its buildings are missing. This adds a flat
 * top to every solid piece of the map (a plain plaster colour, pushed back so the model's own faces win where they exist).
 */
export function addTopCaps(parent, walls, texture = null, color = null) {
  const pos = [], uv = [], idx = [];
  for (const w of walls) {
    if (w.ramp || w.y0 || (w.kind !== 'cover' && w.kind !== 'low')) continue;
    const y = w.h - 0.03, n = pos.length / 3;
    pos.push(w.minX, y, w.minZ, w.maxX, y, w.minZ, w.maxX, y, w.maxZ, w.minX, y, w.maxZ);
    for (let i = 0; i < 12; i += 3) uv.push(pos[n * 3 + i] / 6, pos[n * 3 + i + 2] / 3);
    idx.push(n, n + 3, n + 2, n, n + 2, n + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const map = texture ? texture.clone() : null;
  if (map) { map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace; map.needsUpdate = true; }
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map, color: map ? 0xffffff : color ? parseInt(color.slice(1), 16) : 0xc9a577, roughness: 1, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }));
  m.name = 'arena-caps';
  parent.add(m);
  return m;
}

/** The fallback when the model cannot be loaded: every piece of the map as a plain plaster block (so the walls are at least there to see). */
function addPlainPieces(parent, walls, wallTop, color = 0xc9a577) {
  const pos = [];
  const quad = (a, b, c, d) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (const w of walls) {
    if (w.roof) continue;
    const lo = w.ramp ? 0 : w.y0 || 0, C = [[w.minX, w.minZ], [w.maxX, w.minZ], [w.maxX, w.maxZ], [w.minX, w.maxZ]];
    const T = C.map(([x, z]) => [x, w.ramp ? wallTop(w, x, z) : w.h, z]), B = C.map(([x, z]) => [x, lo, z]);
    quad(T[0], T[3], T[2], T[1]); quad(B[0], B[1], B[2], B[3]);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; quad(B[i], B[j], T[j], T[i]); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 1, side: THREE.DoubleSide }));
  m.name = 'arena-plain';
  parent.add(m);
  return m;
}
