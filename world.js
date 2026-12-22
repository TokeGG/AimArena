// Visual themes for every arena (see maps.js for the theme data): night sky, dark stone, gold trim, torch light.
// Everything here is decoration; collision comes from the map's walls in maps.js.
import * as THREE from 'three';
import { MAPS, DEFAULT_MAP, wallTop, gateFrac, gateBox } from './sim.js';
import { makeSurfaceSet, TILE } from './textures.js';
import { dressMaterial } from './kit.js';
import { buildCharacter, lookKey, setCharacterDetail, characterDetail } from './character.js';
import { buildWarrior } from './warrior.js';
import { buildKnight, loadKnight, RIGGED_LOOKS } from './knight.js';
import { addArenaModel, setShadows, setAnisotropy } from './arenamodel.js';
import { buildHall } from './hall.js';
import { initFx, addFire } from './firefx.js';
export { lookKey, setCharacterDetail };

export const TEAM_COLOR = [0x4c8dff, 0xff2e4d];
const css = (hex) => `#${hex.toString(16).padStart(6, '0')}`;
const mix = (a, b, t) => {
  const ch = (h, sh) => (h >> sh) & 255;
  const m = (sh) => Math.round(ch(a, sh) + (ch(b, sh) - ch(a, sh)) * t);
  return (m(16) << 16) | (m(8) << 8) | m(0);
};

const mat = (color, roughness = 0.6, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
// stone / trim materials of the arena currently being built (replaced by applyTheme)
let MARBLE, MARBLE_DARK, SAND, SAND_DARK, GOLD_MAT;
let THEME = null;
let STYLE = 'marble';
let floorTint = null, curMapId = null;
const tintCache = new Map(); // '#rrggbb' -> the stone materials of a piece with its own tint
let texList = []; // textures of the current arena (disposed with it, anisotropy set by setQuality)
const STYLE_BY_MAP = { hubplaza: 'dust', cellblock: 'duststeel', highline: 'dustcobble', dust2: 'dust', range: 'dust' };
function tex(canvas, repeat = true, srgb = true) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; }
  texList.push(t);
  return t;
}
function texMat(surf, roughness, metalness, bumpScale = 1.4) {
  return new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex(surf.color), bumpMap: tex(surf.bump, true, false), bumpScale, roughness, metalness });
}
let SURF = null;
let dressGen = 0; // bumped per arena so a late texture pack skips an arena that is already gone
let SNOW, EMBER, MOSS;
function applyTheme(t, mapId) {
  THEME = t;
  STYLE = MAPS[mapId]?.style || STYLE_BY_MAP[mapId] || STYLE_BY_MAP[MAPS[mapId]?.from] || 'marble'; // custom maps wear the look of the map they were made from
  for (const x of texList) x.dispose();
  texList = [];
  SURF = makeSurfaceSet(STYLE, t, t.floor, 512);
  MARBLE = texMat(SURF.wall, 0.4, 0.08);
  MARBLE_DARK = texMat(SURF.wallDark, 0.5, 0.05);
  SAND = texMat(SURF.sand, 0.85, 0);
  SAND_DARK = texMat(SURF.sandDark, 0.9, 0);
  SNOW = mat(0xeaf3ff, 0.9);
  EMBER = new THREE.MeshBasicMaterial({ color: t.accent });
  MOSS = mat(0x3f6a45, 0.95);
  GOLD_MAT = mat(t.gold, 0.35, 0.6);
  GOLD_MAT.emissive = new THREE.Color(mix(t.gold, 0x000000, 0.8));
  const gen = ++dressGen, cur = () => gen === dressGen, keep = (c) => texList.push(c);
  dressMaterial(MARBLE, STYLE, 'wall', 1, cur, keep); dressMaterial(MARBLE_DARK, STYLE, 'wallDark', 1, cur, keep);
  dressMaterial(SAND, STYLE, 'sand', 1, cur, keep); dressMaterial(SAND_DARK, STYLE, 'sandDark', 1, cur, keep);
  const own = MAPS[mapId] && MAPS[mapId].colors; // a custom map's own colours multiply the style's textures
  if (own && own.stone) { MARBLE.color.set(own.stone); MARBLE_DARK.color.set(own.stone); }
  if (own && own.sand) { SAND.color.set(own.sand); SAND_DARK.color.set(own.sand); }
  floorTint = own && own.floor ? own.floor : null;
  const ownTex = MAPS[mapId] && MAPS[mapId].textures; // a custom map's own uploaded pictures replace the style's textures (wall, sand); the floor one is read where the floor is made
  if (ownTex) {
    const put = (url, mats) => new THREE.TextureLoader().load(url, (t) => {
      if (gen !== dressGen) { t.dispose(); return; }
      t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; texList.push(t);
      for (const mt of mats) { mt.map = t; mt.bumpMap = null; mt.needsUpdate = true; }
    });
    if (ownTex.wall) put(ownTex.wall, [MARBLE, MARBLE_DARK]);
    if (ownTex.sand) put(ownTex.sand, [SAND, SAND_DARK]);
  }
  tintCache.clear(); curMapId = mapId;
}

function canvasTexture(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

function skyTexture(t) {
  return canvasTexture(1024, 512, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    for (const [at, color] of t.sky) grad.addColorStop(at, color);
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    if (t.stars) {
      for (let i = 0; i < 380; i++) {
        const y = Math.random() * h * 0.46;
        g.fillStyle = `rgba(255,255,255,${0.25 + Math.random() * 0.7})`;
        const r = Math.random() < 0.12 ? 2 : 1;
        g.fillRect(Math.random() * w, y, r, r);
      }
    }
  });
}

/** Transparent overlay on the floor: spawn markers, centre emblem and a dark edge. The stone itself is a tiled texture. */
function decalTexture(t, map) {
  const size = map.size;
  const S = 1024, k = S / (size * 2);
  return canvasTexture(S, S, (g) => {
    g.clearRect(0, 0, S, S);
    const spot = (x, z, r, rgba) => {
      g.fillStyle = rgba;
      g.beginPath(); g.arc((x + size) * k, (z + size) * k, r * k, 0, Math.PI * 2); g.fill();
    };
    for (const sp of map.spawns || []) {
      spot(sp.x, sp.z, 3.2, 'rgba(59,130,255,.34)');
      if (!map.spawns2) spot(-sp.x, -sp.z, 3.2, 'rgba(255,84,54,.34)');
    }
    for (const sp of map.spawns2 || []) spot(sp.x, sp.z, 3.2, 'rgba(255,84,54,.34)');
    for (const sp of map.ffaSpawns || []) spot(sp.x, sp.z, 1.6, 'rgba(212,167,58,.26)');
    // centre emblem: accent rings + rays (not on the Dust2 styles)
    if (!(map.style || '').startsWith('dust')) {
    g.save();
    g.translate(S / 2, S / 2);
    const ek = Math.min(1, size / 30);
    g.strokeStyle = css(mix(t.accent, 0x000000, 0.2));
    g.globalAlpha = 0.85;
    g.lineWidth = 7;
    for (const r of [10.5 * ek, 8.2 * ek]) { g.beginPath(); g.arc(0, 0, r * k, 0, Math.PI * 2); g.stroke(); }
    g.lineWidth = 4;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      g.beginPath(); g.moveTo(Math.cos(a) * 8.6 * ek * k, Math.sin(a) * 8.6 * ek * k); g.lineTo(Math.cos(a) * 10.1 * ek * k, Math.sin(a) * 10.1 * ek * k); g.stroke();
    }
    g.restore();
    }
    // darker edge so the arena sits inside its walls
    const vg = g.createRadialGradient(S / 2, S / 2, S * 0.38, S / 2, S / 2, S * 0.75);
    vg.addColorStop(0, 'rgba(0,0,10,0)');
    vg.addColorStop(1, 'rgba(0,0,10,.55)');
    g.fillStyle = vg;
    g.fillRect(0, 0, S, S);
  });
}

function bannerTexture(colorHex) {
  const css = `#${colorHex.toString(16).padStart(6, '0')}`;
  return canvasTexture(128, 256, (g, w, h) => {
    g.fillStyle = css; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#d4a73a'; g.lineWidth = 8; g.strokeRect(6, 6, w - 12, h - 12);
    g.fillStyle = '#d4a73a';
    g.beginPath(); g.arc(w / 2, h * 0.42, 30, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#d4a73a'; g.lineWidth = 5;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.beginPath(); g.moveTo(w / 2 + Math.cos(a) * 36, h * 0.42 + Math.sin(a) * 36); g.lineTo(w / 2 + Math.cos(a) * 52, h * 0.42 + Math.sin(a) * 52); g.stroke();
    }
    g.fillStyle = 'rgba(0,0,0,.25)';
    g.beginPath(); g.moveTo(10, h - 10); g.lineTo(w / 2, h - 50); g.lineTo(w - 10, h - 10); g.lineTo(w - 10, h - 10); g.fill();
  });
}

// ------------------------------------------------------------------ pieces
// Static scenery boxes added straight to the scene are collected and merged into a few big meshes
// (one per material) so the GPU draws a few dozen things instead of hundreds.
let batchScene = null;
const batches = [new Map(), new Map()]; // [shadowed, unshadowed]: material -> boxes [[w,h,d,x,y,z]]

function mergeBoxes(list) {
  const pos = [], nor = [], uv = [], idx = [];
  let base = 0;
  for (const [w, h, d, x, y, z] of list) {
    const g = new THREE.BoxGeometry(w, h, d);
    const p = g.attributes.position.array, n = g.attributes.normal.array, ix = g.index.array;
    // world-space UVs so every surface gets the same texel density (one texture tile = TILE metres)
    for (let i = 0; i < p.length; i += 3) {
      const wx = p[i] + x, wy = p[i + 1] + y, wz = p[i + 2] + z;
      pos.push(wx, wy, wz);
      const ax = Math.abs(n[i]), ay = Math.abs(n[i + 1]);
      if (ax > 0.5) uv.push(wz / TILE, wy / TILE);
      else if (ay > 0.5) uv.push(wx / TILE, wz / TILE);
      else uv.push(wx / TILE, wy / TILE);
    }
    for (let i = 0; i < n.length; i++) nor.push(n[i]);
    for (let i = 0; i < ix.length; i++) idx.push(ix[i] + base);
    base += p.length / 3;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(idx);
  out.computeBoundingSphere();
  return out;
}

function flushBatches(scene) {
  batches.forEach((map, i) => {
    for (const [material, boxes] of map) {
      const m = new THREE.Mesh(mergeBoxes(boxes), material);
      m.castShadow = i === 0; m.receiveShadow = i === 0;
      scene.add(m);
    }
    map.clear();
  });
  for (const [material, list] of rampBatches) {
    const pos = [], uv = [];
    for (const g of list) { pos.push(...g.attributes.position.array); uv.push(...g.attributes.uv.array); g.dispose(); }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    out.computeVertexNormals();
    const m = new THREE.Mesh(out, material); m.castShadow = true; m.receiveShadow = true;
    scene.add(m);
  }
  rampBatches.clear();
  batchScene = null;
}

function box(parent, w, h, d, x, y, z, material, shadows = true) {
  if (parent === batchScene) {
    const map = batches[shadows ? 0 : 1];
    if (!map.has(material)) map.set(material, []);
    map.get(material).push([w, h, d, x, y, z]);
    return null;
  }
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  m.castShadow = shadows; m.receiveShadow = shadows;
  parent.add(m);
  return m;
}

const torchLights = [];
// Flames are pooled flipbook sprites (firefx.js). A map's theme can set their strength (fireI, 1 = normal) and a colour (fire; none = the sheet's orange).
const fireI = () => (typeof THEME.fireI === 'number' ? THEME.fireI : 1);
const fireCol = () => (typeof THEME.fire === 'number' ? THEME.fire : null);
function torch(scene, x, z, h = 1.25, lit = false) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, h, 10), MARBLE);
  ped.position.y = h / 2; ped.castShadow = true;
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.25, 0.28, 12), GOLD_MAT);
  bowl.position.y = h + 0.1;
  g.add(ped, bowl);
  const em = addFire({ kind: 'torch', x: 0, y: h + 0.2, z: 0, size: 1, i: fireI(), color: fireCol(), anchor: g });
  if (lit) { // real lights are costly: only the four central braziers get one
    const light = new THREE.PointLight(THEME.torch, 55, 24, 2);
    light.position.set(0, h + 0.9, 0);
    g.add(light);
    torchLights.push(light);
    em.light = light; em.lightBase = 55 * Math.min(1.5, fireI());
  }
  scene.add(g);
}
const barrelMat = new THREE.MeshStandardMaterial({ color: 0x3a3430, roughness: 0.7, metalness: 0.5 });
const coalMat = new THREE.MeshBasicMaterial({ color: 0x1a0c06 });
/** A burning barrel standing at height y (on top of a container), or a ring of coals on the ground (barrel false): purely visual, nothing to collide with. */
function fireProp(scene, x, y, z, size, barrel) {
  const g = new THREE.Group(); g.position.set(x, y, z);
  if (barrel) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.3 * size, 0.27 * size, 0.85 * size, 10), barrelMat); b.position.y = 0.42 * size;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.3 * size, 0.035, 5, 12), coalMat); rim.rotation.x = Math.PI / 2; rim.position.y = 0.85 * size;
    g.add(b, rim);
  } else {
    const c = new THREE.Mesh(new THREE.CircleGeometry(0.62 * size, 14), coalMat); c.rotation.x = -Math.PI / 2; c.position.y = 0.03;
    const r = new THREE.Mesh(new THREE.TorusGeometry(0.62 * size, 0.09 * size, 5, 14), barrelMat); r.rotation.x = Math.PI / 2; r.position.y = 0.06;
    g.add(c, r);
  }
  scene.add(g);
  addFire({ kind: barrel ? 'barrel' : 'torch', x: 0, y: barrel ? 0.8 * size : 0.08, z: 0, size: size * (barrel ? 0.8 : 0.9), i: fireI(), color: fireCol(), anchor: g });
}

function column(parent, w, d, h, x, z, material = MARBLE) {
  box(parent, w + 0.5, 0.35, d + 0.5, x, 0.175, z, MARBLE_DARK); // plinth
  box(parent, w, h - 0.9, d, x, 0.35 + (h - 0.9) / 2, z, material); // shaft
  box(parent, w + 0.1, 0.1, d + 0.1, x, h - 0.5, z, GOLD_MAT); // gold ring
  box(parent, w + 0.55, 0.45, d + 0.55, x, h - 0.225, z, MARBLE_DARK); // capital
}

let teamOfWall = () => 0;
/** Per-map extras on ordinary walls: snow caps, glowing seams, moss, stone ledges. */
function styleAccent(scene, w, cx, cz, sx, sz) {
  if (STYLE === 'ice') box(scene, sx + 0.14, 0.18, sz + 0.14, cx, w.h + 0.09, cz, SNOW);
  else if (STYLE === 'forge') box(scene, sx + 0.05, 0.08, sz + 0.05, cx, w.h * 0.55, cz, EMBER, false);
  else if (STYLE === 'crypt') box(scene, sx + 0.07, 0.4, sz + 0.07, cx, 0.2, cz, MOSS);
  else if (STYLE === 'brick') box(scene, sx + 0.16, 0.14, sz + 0.16, cx, w.h + 0.07, cz, SAND_DARK);
}
/** A ramp: a wedge from the ground (or `y0`) up to `h`, rising the way `w.ramp` says. Flat-shaded, with world-space texture coordinates. */
function rampGeometry(w) {
  const top = (x, z) => wallTop(w, x, z);
  const C = [[w.minX, w.minZ], [w.maxX, w.minZ], [w.maxX, w.maxZ], [w.minX, w.maxZ]];
  const P = (i, up) => [C[i][0], up ? top(C[i][0], C[i][1]) : 0, C[i][1]];
  const quads = [[P(0, 1), P(3, 1), P(2, 1), P(1, 1)], [P(0, 0), P(1, 0), P(2, 0), P(3, 0)]]; // top, bottom
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; quads.push([P(i, 0), P(j, 0), P(j, 1), P(i, 1)]); } // sides
  const pos = [], uv = [];
  for (const q of quads) for (const k of [0, 1, 2, 0, 2, 3]) { const v = q[k]; pos.push(...v); uv.push((v[0] + v[2]) * 0.25, v[1] * 0.25 + (v[0] - v[2]) * 0.1); }
  // every triangle must face away from the middle of the wedge: the quads above are not all wound the same way, which made parts of a ramp invisible (see-through) from the other side
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < pos.length; i += 3) { cx += pos[i]; cy += pos[i + 1]; cz += pos[i + 2]; }
  const nv = pos.length / 3; cx /= nv; cy /= nv; cz /= nv;
  for (let t = 0; t < pos.length; t += 9) {
    const ax = pos[t], ay = pos[t + 1], az = pos[t + 2], bx = pos[t + 3], by = pos[t + 4], bz = pos[t + 5], qx = pos[t + 6], qy = pos[t + 7], qz = pos[t + 8];
    const nx = (by - ay) * (qz - az) - (bz - az) * (qy - ay), ny = (bz - az) * (qx - ax) - (bx - ax) * (qz - az), nz = (bx - ax) * (qy - ay) - (by - ay) * (qx - ax);
    const mx = (ax + bx + qx) / 3 - cx, my = (ay + by + qy) / 3 - cy, mz = (az + bz + qz) / 3 - cz;
    if (nx * mx + ny * my + nz * mz < 0) { // facing inward: swap the 2nd and 3rd corner (and their uvs)
      pos[t + 3] = qx; pos[t + 4] = qy; pos[t + 5] = qz; pos[t + 6] = bx; pos[t + 7] = by; pos[t + 8] = bz;
      const u = t / 3 * 2; const u1x = uv[u + 2], u1y = uv[u + 3]; uv[u + 2] = uv[u + 4]; uv[u + 3] = uv[u + 5]; uv[u + 4] = u1x; uv[u + 5] = u1y;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}
const rampMesh = (w, material) => { const m = new THREE.Mesh(rampGeometry(w), material); m.castShadow = true; m.receiveShadow = true; return m; };
const rampBatches = new Map(); // material -> geometries (a big map has hundreds of ramps: they are merged like the boxes)
/** Add a ramp to the arena: merged into one mesh per material while the arena is being built, a mesh of its own otherwise. */
function addRamp(parent, w, material) {
  if (parent !== batchScene) { parent.add(rampMesh(w, material)); return; }
  if (!rampBatches.has(material)) rampBatches.set(material, []);
  rampBatches.get(material).push(rampGeometry(w));
}
/** The four stone materials in one piece's own tint (made once per colour; the kit textures are put on them too). */
function tintedSet(hex) {
  if (!tintCache.has(hex)) {
    const gen = dressGen, cur = () => gen === dressGen, keep = (c) => texList.push(c);
    const mk = (base, surface) => { const m = base.clone(); m.color.set(hex); dressMaterial(m, STYLE, surface, 1, cur, keep); return m; };
    tintCache.set(hex, [mk(MARBLE, 'wall'), mk(MARBLE_DARK, 'wallDark'), mk(SAND, 'sand'), mk(SAND_DARK, 'sandDark')]);
  }
  return tintCache.get(hex);
}
function buildWallMesh(scene, w) {
  if (!w.tint) return buildWallMesh0(scene, w);
  const keep = [MARBLE, MARBLE_DARK, SAND, SAND_DARK];
  [MARBLE, MARBLE_DARK, SAND, SAND_DARK] = tintedSet(w.tint);
  try { return buildWallMesh0(scene, w); } finally { [MARBLE, MARBLE_DARK, SAND, SAND_DARK] = keep; }
}
/** The Dust2 styles: plain textured blocks (brick walls, crates, plank decks) without the marble trim of the other arenas. */
function buildDustMesh(scene, w) {
  const sx = w.maxX - w.minX, sz = w.maxZ - w.minZ;
  const cx = (w.minX + w.maxX) / 2, cz = (w.minZ + w.maxZ) / 2;
  if (w.ramp) { addRamp(scene, w, MARBLE_DARK); return true; }
  if (w.y0) { // a deck: a plaster slab with a plank top
    const th = w.h - w.y0;
    box(scene, sx, th - 0.06, sz, cx, w.y0 + (th - 0.06) / 2, cz, MARBLE_DARK);
    box(scene, sx + 0.04, 0.08, sz + 0.04, cx, w.h - 0.04, cz, SAND_DARK);
    return true;
  }
  if (w.kind === 'low') { box(scene, sx, w.h, sz, cx, w.h / 2, cz, SAND); return true; } // crates
  if (w.kind === 'cover') { box(scene, sx, w.h, sz, cx, w.h / 2, cz, MARBLE); return true; }
  return false; // shields and blocks keep their trim (team stripes, stepped base)
}
function buildWallMesh0(scene, w) {
  const sx = w.maxX - w.minX, sz = w.maxZ - w.minZ;
  const cx = (w.minX + w.maxX) / 2, cz = (w.minZ + w.maxZ) / 2;
  if (STYLE.startsWith('dust') && buildDustMesh(scene, w)) return;
  if (w.ramp) { // a ramp: marble slope with a gold lip along its high edge
    addRamp(scene, w, MARBLE);
    const alongX = w.ramp === 'px' || w.ramp === 'nx';
    const sgn = w.ramp === 'px' || w.ramp === 'pz' ? 1 : -1;
    if (alongX) box(scene, 0.25, 0.2, sz + 0.1, sgn > 0 ? w.maxX - 0.125 : w.minX + 0.125, w.h + 0.1, cz, GOLD_MAT);
    else box(scene, sx + 0.1, 0.2, 0.25, cx, w.h + 0.1, sgn > 0 ? w.maxZ - 0.125 : w.minZ + 0.125, GOLD_MAT);
    return;
  }
  if (w.y0) { // a walkway: a floating slab (no posts: players walk under it), gold trim round the top edge
    const th = w.h - w.y0;
    box(scene, sx, th, sz, cx, w.y0 + th / 2, cz, MARBLE);
    box(scene, sx + 0.2, 0.12, sz + 0.2, cx, w.h + 0.06, cz, GOLD_MAT);
    box(scene, sx + 0.1, 0.16, sz + 0.1, cx, w.y0 - 0.08, cz, MARBLE_DARK);
    return;
  }
  if (w.kind === 'temple') {
    box(scene, sx + 1.4, 0.3, sz + 1.4, cx, 0.15, cz, SAND_DARK);
    box(scene, sx + 0.7, 0.3, sz + 0.7, cx, 0.45, cz, SAND);
    box(scene, sx, w.h - 0.6, sz, cx, 0.6 + (w.h - 0.6) / 2, cz, MARBLE);
    box(scene, sx + 0.35, 0.28, sz + 0.35, cx, w.h + 0.14, cz, GOLD_MAT);
    box(scene, sx + 0.05, 0.12, sz + 0.05, cx, 1.9, cz, GOLD_MAT); // gold band
    return;
  }
  if (w.kind === 'shield') {
    const long = Math.max(sx, sz);
    const alongX = sx >= sz;
    const team = teamOfWall(cx, cz);
    box(scene, sx + 0.2, 0.3, sz + 0.2, cx, 0.15, cz, MARBLE_DARK);
    box(scene, sx, w.h - 0.3, sz, cx, 0.3 + (w.h - 0.3) / 2, cz, MARBLE);
    box(scene, sx + 0.25, 0.25, sz + 0.25, cx, w.h + 0.125, cz, GOLD_MAT);
    // team colour stripe on both faces
    const stripe = new THREE.MeshBasicMaterial({ color: team < 0 ? 0xd4a73a : TEAM_COLOR[team] });
    if (alongX) { for (const s of [-1, 1]) box(scene, sx - 0.4, 0.45, 0.06, cx, w.h - 0.7, cz + s * (sz / 2 + 0.03), stripe, false); }
    else { for (const s of [-1, 1]) box(scene, 0.06, 0.45, sz - 0.4, cx + s * (sx / 2 + 0.03), w.h - 0.7, cz, stripe, false); }
    // pilasters
    const n = Math.max(2, Math.floor(long / 4));
    for (let i = 0; i < n; i++) {
      const t = ((i + 0.5) / n - 0.5) * long;
      if (alongX) box(scene, 0.5, w.h - 0.3, sz + 0.3, cx + t, 0.3 + (w.h - 0.3) / 2, cz, MARBLE_DARK);
      else box(scene, sx + 0.3, w.h - 0.3, 0.5, cx, 0.3 + (w.h - 0.3) / 2, cz + t, MARBLE_DARK);
    }
    return;
  }
  if (w.kind === 'low') {
    box(scene, sx, w.h, sz, cx, w.h / 2, cz, SAND);
    box(scene, sx + 0.12, 0.1, sz + 0.12, cx, w.h + 0.05, cz, GOLD_MAT);
    styleAccent(scene, w, cx, cz, sx, sz);
    return;
  }
  // cover
  if (Math.max(sx, sz) <= 3.2) { column(scene, sx, sz, w.h, cx, cz); return; }
  box(scene, sx + 0.2, 0.3, sz + 0.2, cx, 0.15, cz, MARBLE_DARK);
  box(scene, sx, w.h - 0.3, sz, cx, 0.3 + (w.h - 0.3) / 2, cz, MARBLE);
  box(scene, sx + 0.2, 0.2, sz + 0.2, cx, w.h + 0.1, cz, GOLD_MAT);
  styleAccent(scene, w, cx, cz, sx, sz);
}

// ------------------------------------------------------------------ world
/** Same theme, but with lighter stone, a neutral light colour and brighter lights so textures actually read. */
function brighten(t) {
  const WHITE = 0xffffff;
  const lightCss = (c, a) => css(mix(parseInt(c.slice(1), 16), WHITE, a));
  return {
    ...t,
    haze: mix(t.haze, WHITE, 0.12),
    marble: mix(t.marble, WHITE, 0.42), marbleDark: mix(t.marbleDark, WHITE, 0.4),
    sand: mix(t.sand, WHITE, 0.32), sandDark: mix(t.sandDark, WHITE, 0.3),
    floor: lightCss(t.floor, 0.3),
    ground: mix(t.ground, WHITE, 0.2),
    hemi: [mix(t.hemi[0], WHITE, 0.5), mix(t.hemi[1], WHITE, 0.3), t.hemi[2] * 2.1],
    moon: [mix(t.moon[0], WHITE, 0.35), t.moon[1] * 1.9],
  };
}

export function buildWorld(parent, mapId = DEFAULT_MAP) {
  const map = MAPS[mapId] || MAPS[DEFAULT_MAP];
  const T0 = brighten(map.theme);
  const ARENA = map.size; // half-extent of THIS map
  const bk = Math.max(1, ARENA / 30); // scale factor for lights, fog and shadows on big maps
  applyTheme(T0, mapId);
  if (map.spawns) {
    const ax = map.spawns.reduce((a, q) => a + q.x, 0), az = map.spawns.reduce((a, q) => a + q.z, 0);
    teamOfWall = (x, z) => (x * ax + z * az > 0 ? 0 : 1);
  } else teamOfWall = () => -1;
  torchLights.length = 0;
  if (map.visual && map.visual.pbr) { initFx(parent); return buildHall(parent, map); } // a fully modelled arena brings its own light, sky and model (hall.js)
  const scene = new THREE.Group(); // everything we build lives in here so a different arena can replace it
  parent.add(scene);
  initFx(parent);
  batchScene = scene;
  parent.background = new THREE.Color(T0.haze);
  const fogR = map.theme.fog || [70, 230]; // [near, far] in metres per 30 of map size (never so thick it hides an enemy)
  parent.fog = new THREE.Fog(T0.haze, fogR[0] * bk, fogR[1] * bk);

  // sky dome follows the camera
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(260, 32, 16),
    new THREE.MeshBasicMaterial({ map: skyTexture(T0), side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  sky.renderOrder = -10;
  scene.add(sky);
  // sun disc + halo, low on the horizon
  const sunDir = new THREE.Vector3(...(map.theme.sunDir || [-0.5, 0.42, -0.76])).normalize();
  const sunDisc = new THREE.Mesh(new THREE.CircleGeometry(11, 32), new THREE.MeshBasicMaterial({ color: T0.moonDisc, fog: false, depthWrite: false }));
  const halo = new THREE.Mesh(new THREE.CircleGeometry(40, 32), new THREE.MeshBasicMaterial({ color: T0.moonHalo, transparent: true, opacity: 0.16, fog: false, depthWrite: false }));
  for (const m of [sunDisc, halo]) { m.position.copy(sunDir).multiplyScalar(240); m.lookAt(0, 0, 0); scene.add(m); }
  halo.renderOrder = -9; sunDisc.renderOrder = -8;

  // lights
  const hemi = new THREE.HemisphereLight(T0.hemi[0], T0.hemi[1], T0.hemi[2]);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(T0.moon[0], T0.moon[1]);
  sun.position.copy(sunDir).multiplyScalar(80 * bk);
  // a soft cool/warm fill from the other side so soldiers keep a readable edge against walls and floor in every mood
  const fill = new THREE.DirectionalLight(T0.accent || 0xffffff, 0.5);
  fill.position.set(-sunDir.x * 50, 30, -sunDir.z * 50);
  if (!map.visual) scene.add(fill);
  const sh = ARENA * 1.2 + 6;
  sun.shadow.camera.left = -sh; sun.shadow.camera.right = sh;
  sun.shadow.camera.top = sh; sun.shadow.camera.bottom = -sh;
  sun.shadow.camera.near = 5; sun.shadow.camera.far = 170 * bk + 40;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun);

  // floor
  // floor: tiled stone texture (one tile = TILE metres) plus a transparent decal with spawn markers and the emblem
  const reps = (ARENA * 2) / TILE;
  const floorMap = tex(SURF.floor.color), floorBump = tex(SURF.floor.bump, true, false);
  floorMap.repeat.set(reps, reps); floorBump.repeat.set(reps, reps);
  const floorMat = new THREE.MeshStandardMaterial({ color: floorTint || 0xffffff, map: floorMap, bumpMap: floorBump, bumpScale: 1.2, roughness: 0.88 });
  if (SURF.floor.emissive) { // glowing cracks (forge style)
    const em = tex(SURF.floor.emissive);
    em.repeat.set(reps, reps);
    floorMat.emissiveMap = em; floorMat.emissive = new THREE.Color(0xffffff); floorMat.emissiveIntensity = 0.9;
  }
  { const g = dressGen; if (!SURF.floor.emissive) dressMaterial(floorMat, STYLE, 'floor', reps, () => g === dressGen, (c) => texList.push(c)); }
  { const fu = MAPS[curMapId] && MAPS[curMapId].textures && MAPS[curMapId].textures.floor, g = dressGen; // a custom map's own floor picture
    if (fu) new THREE.TextureLoader().load(fu, (t) => { if (g !== dressGen) { t.dispose(); return; } t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(reps, reps); texList.push(t); floorMat.map = t; floorMat.bumpMap = null; floorMat.needsUpdate = true; }); }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(ARENA * 2, ARENA * 2), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  const visual = map.visual || null; // a map with a real model draws that instead of its collision pieces (arenamodel.js)
  if (visual) floor.position.y = -0.1; // under the model's own floors
  scene.add(floor);
  const decalTex = decalTexture(T0, map);
  texList.push(decalTex);
  const decal = new THREE.Mesh(new THREE.PlaneGeometry(ARENA * 2, ARENA * 2), new THREE.MeshBasicMaterial({ map: decalTex, transparent: true, depthWrite: false, color: 0xb8b8c8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  decal.rotation.x = -Math.PI / 2;
  decal.position.y = 0.012;
  decal.renderOrder = 1;
  decal.visible = !visual;
  scene.add(decal);
  // ground outside the arena
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshStandardMaterial({ color: T0.ground, roughness: 1 }));
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = visual ? -0.2 : -0.02;
  scene.add(outer);

  // gameplay walls (or the real model)
  let highQuality = false, arenaModel = null;
  if (visual) arenaModel = addArenaModel(scene, visual, () => highQuality, map.walls, wallTop);
  else for (const w of map.walls) if (!w.gate) buildWallMesh(scene, w);
  // gates are not merged into the static batches: each is a slab (and two light strips) that the gate clock reshapes every frame
  const gates = [];
  for (const w of map.walls) if (w.gate) {
    const slab = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), MARBLE_DARK);
    slab.castShadow = slab.receiveShadow = true;
    const strips = [0.3, 0.7].map(() => new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: T0.accent })));
    scene.add(slab, ...strips);
    gates.push({ w, slab, strips });
  }
  /** Show every gate as it is at gate clock t (-1 = closed). */
  function setGate(t) {
    for (const { w, slab, strips } of gates) {
      const e = gateBox(w, w.gate, gateFrac(w.gate, t));
      slab.visible = !e.off;
      for (const st of strips) st.visible = !e.off;
      if (e.off) continue;
      const sx = e.maxX - e.minX, sz = e.maxZ - e.minZ, th = e.h - e.y0, cx = (e.minX + e.maxX) / 2, cz = (e.minZ + e.maxZ) / 2;
      slab.scale.set(sx, th, sz); slab.position.set(cx, e.y0 + th / 2, cz);
      strips.forEach((st, i) => { const y = e.y0 + th * (i ? 0.78 : 0.22); st.scale.set(sx + 0.06, 0.18, sz + 0.06); st.position.set(cx, y, cz); });
    }
  }
  setGate(-1);

  const clearProp = (x, z) => !map.walls.some((w) => x > w.minX - 1.2 && x < w.maxX + 1.2 && z > w.minZ - 1.2 && z < w.maxZ + 1.2) && !(map.spawns || map.ffaSpawns || []).some((q) => Math.hypot(x - q.x, z - q.z) < 3);
  // outer colonnade wall with pilasters and a gold frieze
  const T = 2, H = 9;
  const sides = [
    [0, -ARENA - T / 2, ARENA * 2 + T * 2, T], [0, ARENA + T / 2, ARENA * 2 + T * 2, T],
    [-ARENA - T / 2, 0, T, ARENA * 2], [ARENA + T / 2, 0, T, ARENA * 2],
  ];
  const plain = STYLE.startsWith('dust'); // the Dust2 styles have a plain wall: no gold frieze, no pilasters
  for (const [x, z, w, d] of sides) {
    if (plain) { box(scene, w, H + 2, d, x, (H + 2) / 2, z, MARBLE); box(scene, w + 0.3, 0.5, d + 0.3, x, H + 2.25, z, SAND_DARK); continue; }
    box(scene, w, H, d, x, H / 2, z, MARBLE_DARK);
    box(scene, w + 0.3, 0.4, d + 0.3, x, H + 0.2, z, GOLD_MAT);
    box(scene, w + 0.1, 0.25, d + 0.1, x, H - 1.2, z, GOLD_MAT);
    box(scene, w + 0.5, 0.6, d + 0.5, x, 0.3, z, SAND_DARK); // plinth along the foot of the wall
  }
  if (!plain) for (let i = -ARENA + 3; i <= ARENA - 3; i += 6) {
    for (const [px, pz] of [[i, -ARENA + 0.45], [i, ARENA - 0.45], [-ARENA + 0.45, i], [ARENA - 0.45, i]]) {
      box(scene, 0.9, H - 1.7, 0.9, px, (H - 1.7) / 2 + 0.6, pz, MARBLE);
      box(scene, 1.3, 0.6, 1.3, px, 0.3, pz, SAND);        // base block
      box(scene, 1.25, 0.45, 1.25, px, H - 1.35, pz, SAND); // capital
    }
  }
  // purely visual props along the foot of the outer wall (never in the playable area: they sit inside the wall's own margin, no collision)
  if (!map.visual) {
    const crate = STYLE.startsWith('dust') ? SAND_DARK : MARBLE_DARK;
    let k = 0;
    for (let i = -ARENA + 5; i <= ARENA - 5; i += 7.5, k++) {
      for (const [px, pz, ax] of [[i, -ARENA + 0.45, 0], [i + 3, ARENA - 0.45, 0], [-ARENA + 0.45, i + 3, 1], [ARENA - 0.45, i, 1]]) {
        const j = (k * 7 + Math.abs(Math.round(px * 3 + pz))) % 5;
        if (j > 2 || Math.hypot(px, pz) < 3) continue;
        if (!clearProp(px, pz)) continue;
        const sz = 0.7 + j * 0.15;
        box(scene, ax ? 0.8 : sz, sz, ax ? sz : 0.8, px, sz / 2, pz, crate);
        box(scene, ax ? 0.86 : sz + 0.06, 0.08, ax ? sz + 0.06 : 0.86, px, sz * 0.8, pz, GOLD_MAT, false);
        if (j === 0) box(scene, ax ? 0.6 : 0.6, 0.55, 0.6, px, sz + 0.28, pz, MARBLE);
      }
    }
  }
  // glowing trim and wall lamps along the inside of the outer wall (one unshadowed batch, no collision, no real lights)
  if (!map.visual) {
    const glowMat = new THREE.MeshBasicMaterial({ color: mix(T0.accent, 0xffffff, 0.25) });
    for (const [ax, sgn] of [[0, -1], [0, 1], [1, -1], [1, 1]]) {
      const L = ARENA * 2, off = sgn * (ARENA - 0.04);
      box(scene, ax ? 0.08 : L, 0.14, ax ? L : 0.08, ax ? off : 0, 4.4, ax ? 0 : off, glowMat, false);
      for (let i = -ARENA + 6; i <= ARENA - 6; i += 12) {
        const px = ax ? off : i, pz = ax ? i : off, ox = ax ? -sgn * 0.12 : 0, oz = ax ? 0 : -sgn * 0.12;
        box(scene, ax ? 0.3 : 0.5, 0.9, ax ? 0.5 : 0.3, px + ox, 3.0, pz + oz, MARBLE_DARK);
        box(scene, ax ? 0.16 : 0.34, 0.5, ax ? 0.34 : 0.16, px + ox * 1.6, 3.0, pz + oz * 1.6, glowMat, false);
      }
    }
  }
  flushBatches(scene);
  // team banners on the wall behind each team's spawn (none in free-for-all)
  if (map.spawns && !visual) {
    const cx = map.spawns.reduce((a, q) => a + q.x, 0) / map.spawns.length;
    const cz = map.spawns.reduce((a, q) => a + q.z, 0) / map.spawns.length;
    for (const team of [0, 1]) {
      const sgn = team === 0 ? 1 : -1;
      const bx = cx * sgn, bz = cz * sgn;
      const onZ = Math.abs(bz) >= Math.abs(bx);
      const tex = bannerTexture(TEAM_COLOR[team]);
      const b = new THREE.Mesh(new THREE.PlaneGeometry(5, 8.5), new THREE.MeshBasicMaterial({ map: tex, color: 0xb0b0b8, side: THREE.DoubleSide }));
      if (onZ) { b.position.set(bx, 4.9, Math.sign(bz) * (ARENA - 0.1)); b.rotation.y = bz < 0 ? 0 : Math.PI; }
      else { b.position.set(Math.sign(bx) * (ARENA - 0.1), 4.9, bz); b.rotation.y = bx < 0 ? Math.PI / 2 : -Math.PI / 2; }
      scene.add(b);
    }
  }

  // torches: decorative braziers around the walls, and (costly) real lights on only four of them
  const clear = (x, z) => !map.walls.some((w) => x > w.minX - 0.9 && x < w.maxX + 0.9 && z > w.minZ - 0.9 && z < w.maxZ + 0.9)
    && !(map.hazards || []).some((h) => Math.hypot(x - h.x, z - h.z) < h.r + 1.2);
  const edge = ARENA - 1.4;
  const q = ARENA * 0.45;
  const deco = [[q, -edge], [-q, -edge], [q, edge], [-q, edge]];
  if (ARENA >= 40) deco.push([-edge, q], [-edge, -q], [edge, q], [edge, -q]); // big maps: a few more so the walls are not bare
  if (!visual) {
    for (const [x, z] of deco) if (clear(x, z)) torch(scene, x, z);
    for (const [x, z] of [[-edge, 0], [edge, 0], [0, -edge], [0, edge]]) if (clear(x, z)) torch(scene, x, z, 1.25, true);
  }

  // hazards (lava pits): glowing animated disc, dark rim stones and flames
  const lava = [];
  const lavaTex = [];
  const bigHaz = [...(map.hazards || [])].sort((a, b) => b.r - a.r).slice(0, 2); // only the two biggest pits get a real light
  for (const h of map.hazards || []) {
    h.lit = bigHaz.includes(h);
    const lt = tex(SURF.lava.color);
    lt.repeat.set(Math.max(1, h.r / 2.2), Math.max(1, h.r / 2.2));
    lavaTex.push(lt);
    const lm = new THREE.MeshBasicMaterial({ color: 0xffffff, map: lt });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(h.r, 48), lm);
    disc.rotation.x = -Math.PI / 2; disc.position.set(h.x, 0.04, h.z);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(h.r + 0.15, 0.22, 8, 48), SAND_DARK);
    rim.rotation.x = Math.PI / 2; rim.position.set(h.x, 0.1, h.z);
    scene.add(disc, rim);
    lava.push(lm);
    const hem = addFire({ kind: 'pit', x: h.x, y: 0.06, z: h.z, r: h.r, size: 1, i: fireI(), color: fireCol(), anchor: scene });
    if (h.lit) {
      const glow = new THREE.PointLight(0xff5a1a, 90, 26, 2);
      glow.position.set(h.x, 2.2, h.z);
      scene.add(glow);
      torchLights.push(glow);
      hem.light = glow; hem.lightBase = 90 * Math.min(1.5, fireI());
    }
  }
  // fires placed on the map (custom maps) and the burning barrels on Harbor Yard's containers: visual only
  for (const d of map.decor || []) if (d.k === 'fire' && Math.abs(d.x) <= ARENA && Math.abs(d.z) <= ARENA) fireProp(scene, d.x, 0, d.z, d.s || 1, false);
  if (mapId === 'harbor' || map.from === 'harbor') {
    const tops = map.walls.filter((w) => w.kind === 'cover' && !w.y0 && w.h >= 1.2 && w.h <= 3.3 && w.maxX - w.minX <= 3.5 && w.maxZ - w.minZ <= 3.5 && Math.hypot((w.minX + w.maxX) / 2, (w.minZ + w.maxZ) / 2) > 10).sort((a, b) => ((a.minX * 7 + a.minZ * 13) % 11) - ((b.minX * 7 + b.minZ * 13) % 11));
    const placed = [];
    for (const w of tops) {
      const cx = (w.minX + w.maxX) / 2, cz = (w.minZ + w.maxZ) / 2;
      if (placed.length >= 8 || placed.some((p) => Math.hypot(p[0] - cx, p[1] - cz) < 14)) continue;
      placed.push([cx, cz]); fireProp(scene, cx, w.h, cz, 1, true);
    }
  }

  // distant mountains (hazy silhouettes)
  if (!visual) {
    const mtnMat = new THREE.MeshStandardMaterial({ color: T0.mountain, roughness: 1, flatShading: true });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + Math.random() * 0.2;
      const r = 150 + Math.random() * 30;
      const h = 45 + Math.random() * 55;
      const m = new THREE.Mesh(new THREE.ConeGeometry(34 + Math.random() * 30, h, 7), mtnMat);
      m.position.set(Math.cos(a) * r, h / 2 - 2, Math.sin(a) * r);
      scene.add(m);
    }
  }
  // drifting clouds
  const clouds = [];
  const cloudMat = new THREE.MeshBasicMaterial({ color: T0.cloud, transparent: true, opacity: 0.35, fog: false, depthWrite: false });
  for (let i = 0; i < 9; i++) {
    const c = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), cloudMat);
    c.scale.set(24 + Math.random() * 20, 4 + Math.random() * 3, 9 + Math.random() * 6);
    const a = Math.random() * Math.PI * 2, r = 110 + Math.random() * 80;
    c.position.set(Math.cos(a) * r, 55 + Math.random() * 40, Math.sin(a) * r);
    c.userData.speed = 0.4 + Math.random() * 0.5;
    scene.add(c);
    clouds.push(c);
  }

  function update(now, camera) {
    sky.position.copy(camera.position);
    for (const lm of lava) lm.color.setRGB(0.9 + 0.1 * Math.sin(now / 260), 0.8 + 0.2 * Math.sin(now / 410 + 1), 0.8);
    for (let i = 0; i < lavaTex.length; i++) { lavaTex[i].offset.x = (now / 14000) * (i % 2 ? -1 : 1); lavaTex[i].offset.y = now / 20000; }
    for (const c of clouds) {
      c.position.x += c.userData.speed * 0.016;
      if (c.position.x > 200) c.position.x = -200;
    }
  }

  /** 'high' = shadows + full resolution, 'low' = no shadows, capped resolution. */
  function setQuality(renderer, q) {
    const high = q === 'high';
    highQuality = high;
    renderer.setPixelRatio(high ? Math.min(window.devicePixelRatio || 1, 1.5) : 0.75);
    renderer.shadowMap.enabled = high;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    sun.castShadow = high;
    for (const l of torchLights) l.visible = high;
    sun.shadow.mapSize.set(visual ? 2048 : 1024, visual ? 2048 : 1024);
    const aniso = high ? Math.min(8, renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1) : 1;
    for (const t of texList) { t.anisotropy = aniso; t.needsUpdate = true; }
    if (arenaModel) { setShadows(arenaModel.group, high); setAnisotropy(arenaModel.group, aniso); }
    for (const c of clouds) c.visible = high;
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    scene.traverse((o) => {
      if (!o.material) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.needsUpdate = true;
    });
  }

  /** Remove this arena from the scene (used when the next match is on another map). */
  function dispose() { parent.remove(scene); scene.traverse((o) => { if (o.skeleton) o.skeleton.dispose(); if (o.geometry) o.geometry.dispose(); for (const m of o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []) { for (const k in m) { const v = m[k]; if (v && v.isTexture) v.dispose(); } m.dispose(); } }); torchLights.length = 0; for (const t of texList) t.dispose(); texList = []; }

  return { update, setQuality, setGate, sun, dispose, map, ready: arenaModel ? arenaModel.ready : Promise.resolve() }; // ready: the arena's model (if the map has one) is in
}

// ------------------------------------------------------------------ menu showroom
// A podium just outside the arena wall; the menu camera looks at it with the arena wall behind.
const SHOWROOM_BASE_Z = 46;
export const SHOWROOM = { x: 0, z: SHOWROOM_BASE_Z, y: 0.4, face: 1, size: 1.35, inside: false }; // face: the side of the model the camera stands on (1 = +z, -1 = -z)
/** Put the podium 16m outside the wall of the arena being previewed (the menu camera looks at it with that wall behind). */
export function placeShowroom(map) {
  const show = map.visual && map.visual.show; // a fully modelled arena names a spot inside itself: the model stands on its floor, at its real size
  if (show) Object.assign(SHOWROOM, { x: show.x, y: 0, z: show.z, face: show.face, size: 1, inside: true });
  else Object.assign(SHOWROOM, { x: 0, y: 0.4, z: map.size + 16, face: 1, size: 1.35, inside: false });
}
export function buildShowroom(parent) {
  const scene = new THREE.Group(); // the whole podium lives in one group so it can be hidden during matches
  parent.add(scene);
  initFx(parent);
  if (SHOWROOM.inside) return scene;
  const g = new THREE.Group();
  g.position.set(SHOWROOM.x, 0, SHOWROOM_BASE_Z);
  const step = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.2, 0.16, 40), SAND);
  step.position.y = 0.08;
  const top = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.6, 0.24, 40), MARBLE);
  top.position.y = 0.28;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.06, 8, 48), GOLD_MAT);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.4;
  for (const m of [step, top, ring]) { m.castShadow = false; m.receiveShadow = false; g.add(m); }
  // columns behind the podium
  for (const x of [-6.5, 6.5]) column(g, 1.3, 1.3, 7, x, -4);
  scene.add(g);
  torch(scene, SHOWROOM.x - 3.6, SHOWROOM_BASE_Z + 1.5, 1.4);
  torch(scene, SHOWROOM.x + 3.6, SHOWROOM_BASE_Z + 1.5, 1.4);
  scene.position.z = SHOWROOM.z - SHOWROOM_BASE_Z; // follows the arena size (see placeShowroom)
  return scene;
}

// ------------------------------------------------------------------ player models
// Characters are built in character.js (detailed, customizable, same hitbox for everyone).
export function buildModel(look, teamColor) {
  if (RIGGED_LOOKS.includes(look.model)) {
    const k = buildKnight(teamColor, undefined, look.model, look); // MMO's rigged bodies, once their files have loaded
    if (k) return k;
    loadKnight(look.model); // rim light: main.js turns it off for the menu's own figure
    if (look.model === 'warrior') return buildWarrior(teamColor, { outlines: characterDetail() > 0.7 });
  }
  return buildCharacter(look, teamColor);
}
