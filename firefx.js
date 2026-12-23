// Flames and particles for the whole game: one pooled, instanced billboard system (two draw calls: additive and smoke).
// The flames play MMO's fire flipbook (fx/fire-sheet.webp, 5 x 5 frames of flame on black, drawn additively); until it has loaded
// (or when it cannot be loaded) a flame drawn on a canvas stands in. Torches, braziers, lava pits, fire barrels, the Fire Pool
// zone and burning players are emitters (add()); skill effects spawn single particles (spawn()). Nothing is allocated per frame.
import * as THREE from 'three';

export const SHEET_URL = '/fx/fire-sheet.webp?v=1';
const MAX_ADD = 1536, MAX_SMOKE = 192;
// particle modes (see the fragment shader)
export const M = { FLAME: 0, GLOW: 1, SMOKE: 2, RING: 3, GROUND_RING: 4, GROUND_DISC: 5, PLUS: 6, SHARD: 7, LEAF: 8, COIN: 9, STONE: 10 }; // the last three are solid things: spawn them in the smoke layer; they tumble as they turn (rotv)

// ---- clouds of the Smoke power hide what burns, shines or is written behind them, like they hide everything solid (skillfx.js draws the cloud itself)
export const CLOUDS = { value: [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector4(0, 0, 1, 0)) }; // x, z, radius, how thick (0: none)
/** GLSL: how much of a light at p reaches the eye through the clouds, 0..1. */
export const CLOUD_GLSL = `uniform vec4 uCloud[6];
float pastClouds(vec3 p) {
  float m = 0.0; vec3 w = p - cameraPosition; float len = max(length(w), 1e-4);
  for (int i = 0; i < 6; i++) { vec4 c = uCloud[i]; if (c.w <= 0.0) continue; vec3 R = vec3(c.z * 1.15, c.z * 0.9, c.z * 1.15), o = (cameraPosition - vec3(c.x, 1.25, c.y)) / R, d = w / len / R; float a = dot(d, d), b = dot(o, d), h = b * b - a * (dot(o, o) - 1.0); if (h <= 0.0) continue; h = sqrt(h); m += c.w * max(0.0, min(len, (h - b) / a) - max(0.0, (-b - h) / a) - 0.5); }
  return exp(-m * 1.3);
}`;
/** The same sum for things that are not particles (name plates). */
export function pastClouds(ax, ay, az, bx, by, bz) {
  let m = 0; const wx = bx - ax, wy = by - ay, wz = bz - az, len = Math.max(1e-4, Math.hypot(wx, wy, wz));
  for (const c of CLOUDS.value) { if (c.w <= 0) continue; const R = c.z * 1.15, H = c.z * 0.9, ox = (ax - c.x) / R, oy = (ay - 1.25) / H, oz = (az - c.y) / R, dx = wx / len / R, dy = wy / len / H, dz = wz / len / R; const a = dx * dx + dy * dy + dz * dz, b = ox * dx + oy * dy + oz * dz; let h = b * b - a * (ox * ox + oy * oy + oz * oz - 1); if (h <= 0) continue; h = Math.sqrt(h); m += c.w * Math.max(0, Math.min(len, (h - b) / a) - Math.max(0, (-b - h) / a) - 0.5); }
  return Math.exp(-m * 1.3);
}
const VERT = `
${CLOUD_GLSL}
attribute vec3 aPos; attribute vec2 aSize; attribute vec4 aCol; attribute vec4 aMisc;
varying vec2 vUv; varying vec4 vCol; varying vec4 vMisc; varying float vFade;
void main() {
  float mode = aMisc.y;
  vec2 q = position.xy;
  float c = cos(aMisc.w), s = sin(aMisc.w);
  vec2 r = vec2(q.x * c - q.y * s, q.x * s + q.y * c) * aSize;
  float near = (mode > 0.5 && mode < 1.5) || (mode > 2.5 && mode < 3.5) || mode > 5.5 ? clamp(distance(cameraPosition, aPos) / 1.5, 0.0, 1.0) : 1.0; r *= near; // light and sparks right before your eyes stay small (smoke does not: it is there to hide things)
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 wp;
  if (mode < 0.5) { // flame: stands on its base, leans a little towards the camera's up
    vec3 up = normalize(mix(vec3(0.0, 1.0, 0.0), camUp, 0.25));
    wp = aPos + right * (q.x * aSize.x) + up * ((q.y + 0.5) * aSize.y);
  } else if (mode > 3.5 && mode < 5.5) { // flat on the ground
    wp = aPos + vec3(r.x, 0.0, r.y);
  } else {
    wp = aPos + right * r.x + camUp * r.y;
  }
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  vUv = q + 0.5; vCol = aCol; vMisc = aMisc; vFade = pastClouds(aPos) * mix(0.3, 1.0, near);
}`;
const FRAG = `
uniform sampler2D uSheet;
varying vec2 vUv; varying vec4 vCol; varying vec4 vMisc; varying float vFade;
void main() {
  float mode = vMisc.y;
  vec2 p = vUv * 2.0 - 1.0;
  float d = length(p);
  vec3 col = vCol.rgb; float a = 0.0;
  if (mode < 0.5) {
    float f = floor(vMisc.x + 0.5);
    vec2 cell = vec2(mod(f, 5.0), 4.0 - floor(f / 5.0));
    vec3 t = texture2D(uSheet, (cell + vUv) / 5.0).rgb;
    float lum = dot(t, vec3(0.299, 0.587, 0.114));
    col = mix(t, lum * vCol.rgb * 1.7, vCol.a);
    vec2 e = smoothstep(0.0, 0.12, vUv) * (1.0 - smoothstep(0.88, 1.0, vUv));
    a = e.x * e.y;
  } else if (mode < 1.5) { a = pow(max(0.0, 1.0 - d), vMisc.x); }
  else if (mode < 2.5) { a = (1.0 - smoothstep(0.15, 1.0, d)) * (0.75 + 0.25 * sin(vUv.x * 9.0 + vMisc.x * 6.0) * sin(vUv.y * 8.0 + vMisc.x * 4.0)); }
  else if (mode < 3.5 || (mode > 3.5 && mode < 4.5)) { float w = vMisc.x; a = smoothstep(1.0 - w * 2.0, 1.0 - w, d) * (1.0 - smoothstep(1.0 - w * 0.6, 1.0, d)); }
  else if (mode < 5.5) { a = (1.0 - smoothstep(0.7, 1.0, d)) * (0.45 + 0.55 * smoothstep(0.55, 1.0, d) * vMisc.x); }
  else if (mode < 6.5) { vec2 s = abs(p); a = max(pow(max(0.0, 1.0 - s.x * 4.0), 2.0) * pow(max(0.0, 1.0 - s.y), 1.5), pow(max(0.0, 1.0 - s.y * 4.0), 2.0) * pow(max(0.0, 1.0 - s.x), 1.5)); a = max(a, pow(max(0.0, 1.0 - d * 1.6), 2.0) * 0.8); }
  else if (mode > 9.5) { // a broken piece of marble
    float k = vMisc.x * 6.3, g = atan(p.y, p.x) + 3.1416, q = floor(g / 1.2566), m = g - (q + 0.5) * 1.2566, h = fract(sin(q * 12.9 + k * 7.0) * 43.7), r = (0.5 + 0.26 * h) / cos(m);
    a = 1.0 - smoothstep(r - 0.06, r, d);
    vec2 o = p - 0.25 * vec2(cos(k), sin(k)); float w = floor((atan(o.y, o.x) + 3.1416) / 2.0944);
    col *= 0.45 + 0.65 * fract(sin(w * 5.3 + k * 3.1) * 17.3);
  } else if (mode > 8.5) { // a coin, turning over
    float t = max(0.1, abs(cos(vMisc.w * 1.9 + vMisc.x * 6.3))), c = length(vec2(p.x / t, p.y));
    a = 1.0 - smoothstep(0.9, 1.0, c);
    col *= 0.62 + 0.4 * smoothstep(0.7, 0.8, c) + 0.18 * smoothstep(0.42, 0.36, c); col += vec3(1.0, 0.9, 0.6) * pow(t, 14.0) * 0.55;
  } else if (mode > 7.5) { // a laurel leaf, turning over
    float w = 0.4 * (1.0 - p.y * p.y) * (0.25 + 0.75 * abs(cos(vMisc.w * 1.3 + vMisc.x * 6.3)));
    a = 1.0 - smoothstep(w - 0.05, w, abs(p.x));
    col *= p.x > 0.0 ? 1.12 : 0.78; col = mix(col, vec3(0.93, 0.9, 0.62), 0.55 * (1.0 - smoothstep(0.012, 0.045, abs(p.x))));
  } else { vec2 s = abs(p); a = (1.0 - smoothstep(0.55, 1.0, s.x * 2.4 + s.y * 0.85)) * (1.0 - 0.35 * s.y); col = mix(col, vec3(1.0), 0.45 * (1.0 - s.x)); }
  gl_FragColor = vec4(col, a * vMisc.z * vFade);
}`;

/** Draw a stand-in flame sheet (25 frames) on a canvas: used until the real sheet loads, or for good if it cannot. */
function canvasSheet() {
  const c = document.createElement('canvas'); c.width = c.height = 320;
  const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 320, 320);
  for (let i = 0; i < 25; i++) {
    const ox = (i % 5) * 64, oy = Math.floor(i / 5) * 64, ph = i / 25 * Math.PI * 2;
    g.save(); g.beginPath(); g.rect(ox, oy, 64, 64); g.clip();
    for (const [w, h, col] of [[22, 58, 'rgba(255,90,10,'], [15, 46, 'rgba(255,160,30,'], [8, 32, 'rgba(255,235,150,']]) {
      const bx = ox + 32 + Math.sin(ph) * 3, by = oy + 62, tip = Math.sin(ph * 2) * 5;
      const gr = g.createRadialGradient(bx, by - h * 0.35, 1, bx, by - h * 0.35, h * 0.6);
      gr.addColorStop(0, col + '0.95)'); gr.addColorStop(1, col + '0)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(bx - w / 2, by); g.quadraticCurveTo(bx - w * 0.6, by - h * 0.5, bx + tip, by - h); g.quadraticCurveTo(bx + w * 0.6, by - h * 0.5, bx + w / 2, by); g.fill();
    }
    g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

class Layer {
  constructor(max, additive) {
    this.max = max; this.n = 0; this.cursor = 0;
    const F = (k) => new Float32Array(max * k);
    this.state = new Uint8Array(max); // 0 free, 1 transient, 2 owned+shown, 3 owned+hidden
    this.px = F(1); this.py = F(1); this.pz = F(1); this.vx = F(1); this.vy = F(1); this.vz = F(1);
    this.age = F(1); this.life = F(1); this.s0 = F(1); this.s1 = F(1); this.asp = F(1);
    this.cr = F(1); this.cg = F(1); this.cb = F(1); this.tint = F(1); this.a0 = F(1);
    this.mode = F(1); this.prm = F(1); this.fr = F(1); this.fps = F(1); this.grav = F(1); this.drag = F(1);
    this.rot = F(1); this.rotv = F(1); this.fi = F(1); this.fo = F(1); this.grow = F(1);
    const geo = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    geo.index = quad.index; geo.setAttribute('position', quad.getAttribute('position'));
    const mk = (name, k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * k), k); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); return a; };
    this.iPos = mk('aPos', 3); this.iSize = mk('aSize', 2); this.iCol = mk('aCol', 4); this.iMisc = mk('aMisc', 4);
    geo.instanceCount = 0;
    this.uniforms = { uSheet: { value: null }, uCloud: CLOUDS };
    const mat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, depthTest: true, fog: false, side: THREE.DoubleSide });
    if (additive) { mat.blending = THREE.AdditiveBlending; }
    this.mesh = new THREE.Mesh(geo, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = additive ? 20 : 19;
    this.geo = geo; this.mat = mat;
  }
  /** a free slot (or -1 when the pool is full) */
  take(st) {
    const m = this.max;
    for (let k = 0; k < m; k++) { const i = (this.cursor + k) % m; if (this.state[i] === 0) { this.cursor = (i + 1) % m; this.state[i] = st; return i; } }
    return -1;
  }
}

const rgb = (h, L, i, tint) => { L.cr[i] = ((h >> 16) & 255) / 255; L.cg[i] = ((h >> 8) & 255) / 255; L.cb[i] = (h & 255) / 255; L.tint[i] = tint; };

export const fx = {
  ready: false, add: null, smoke: null,
  quality: 'high', reduced: false,
  /** how many particles a caller should spawn compared with the full amount (graphics level and the reduce-effects toggle) */
  get dens() { return this.reduced ? 0.25 : this.quality === 'low' ? 0.5 : 1; },
  emitters: [], parent: null, sheetOk: false, live: 0, camX: 0, camY: 0, camZ: 0,
};
const _v = new THREE.Vector3();

/** Attach the system to the scene (once) and start loading the flame sheet. */
export function initFx(parent) {
  if (fx.ready) { if (fx.add.mesh.parent !== parent) { parent.add(fx.add.mesh, fx.smoke.mesh); fx.parent = parent; } return fx; }
  fx.add = new Layer(MAX_ADD, true); fx.smoke = new Layer(MAX_SMOKE, false);
  const stand = canvasSheet();
  fx.add.uniforms.uSheet.value = stand; fx.smoke.uniforms.uSheet.value = stand;
  parent.add(fx.add.mesh, fx.smoke.mesh); fx.parent = parent; fx.ready = true; reslotAll();
  try {
    new THREE.TextureLoader().load(SHEET_URL, (t) => {
      t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4;
      fx.add.uniforms.uSheet.value = t; fx.smoke.uniforms.uSheet.value = t; fx.sheetOk = true; stand.dispose();
    }, undefined, () => { /* the canvas flame stays */ });
  } catch { /* the canvas flame stays */ }
  return fx;
}
export function setFxQuality(q) { const nq = q === 'low' ? 'low' : 'high'; if (nq !== fx.quality) { fx.quality = nq; reslotAll(); } }
export function setFxReduced(on) { on = !!on; if (on !== fx.reduced) { fx.reduced = on; reslotAll(); } }

/**
 * One free particle. mode: M.*; col: 0xrrggbb; vel in m/s; a0 = peak opacity. Returns the slot (-1 if the pool is full) so the caller can tune
 * the extras: fx.add.grav[i], .drag[i], .asp[i] (height / width), .rotv[i], .fps[i], .prm[i] (glow sharpness, ring thickness ...), .fi[i] (fade-in fraction).
 */
export function spawn(smoke, mode, x, y, z, vx, vy, vz, life, s0, s1, col, a0) {
  const L = smoke ? fx.smoke : fx.add; if (!L) return -1;
  const i = L.take(1); if (i < 0) return -1;
  L.px[i] = x; L.py[i] = y; L.pz[i] = z; L.vx[i] = vx; L.vy[i] = vy; L.vz[i] = vz; L.age[i] = 0; L.life[i] = life;
  L.s0[i] = s0; L.s1[i] = s1; L.asp[i] = 1; rgb(col, L, i, 0); L.a0[i] = a0; L.mode[i] = mode; L.prm[i] = mode === M.GLOW ? 2 : mode === M.SMOKE ? Math.random() : 0.15;
  L.fr[i] = 0; L.fps[i] = 0; L.grav[i] = 0; L.drag[i] = 0; L.rot[i] = 0; L.rotv[i] = 0; L.fi[i] = 0.08; L.fo[i] = 1;
  return i;
}
/** A one-off flame flicker (flipbook played once over its life). */
export function spawnFlame(x, y, z, w, h, life, a0, col = 0xffffff, tint = 0) {
  const i = spawn(false, M.FLAME, x, y, z, 0, 0, 0, life, w, w, col, a0); if (i < 0) return -1;
  fx.add.asp[i] = h / w; fx.add.tint[i] = tint; fx.add.fps[i] = 0; fx.add.fi[i] = 0.15; return i;
}

// ------------------------------------------------------------------ emitters (fires that stay)
const FIRE_KINDS = {
  // flames: [dx, dz, width, height, fps, alpha] (in units of the emitter size); ring: random spread over `r`
  torch: { flames: [[0, 0, 1.15, 1.85, 22, 1], [0.12, 0.06, 0.7, 1.2, 30, 0.85], [-0.1, -0.08, 0.6, 1.0, 26, 0.8]], halo: 3.6, ember: 5, smoke: 0.9, ground: 1.6 },
  pit: { flames: [[0, 0, 0.9, 1.35, 22, 0.95]], spread: true, halo: 0, ember: 0.9, smoke: 0.5, ground: 1 },
  zone: { flames: [[0, 0, 0.9, 1.5, 22, 1]], spread: true, halo: 0, ember: 0.7, smoke: 0.25, ground: 1 },
  barrel: { flames: [[0, 0, 0.9, 1.45, 22, 1], [0.1, 0.05, 0.55, 0.95, 28, 0.85]], halo: 3.0, ember: 4, smoke: 0.7, ground: 1.4 },
  body: { flames: [[0, 0, 0.9, 1.3, 26, 0.75], [0.7, 0.4, 0.8, 1.0, 30, 0.6], [-0.7, -0.4, 0.8, 1.1, 24, 0.6]], halo: 0, ember: 3, smoke: 0, ground: 0 },
};
let hashSeed = 1;
const hash = () => { hashSeed = (hashSeed * 16807) % 2147483647; return hashSeed / 2147483647; };

/**
 * Add a fire. spec: { kind: 'torch'|'pit'|'zone'|'barrel'|'body', x, y, z, size (1 = a brazier flame about 1.5 m tall), r (radius for pit/zone),
 * i (intensity, 1 = normal), color (0xrrggbb or null = the sheet's own orange), anchor (Object3D the position is local to) }.
 * Returns the emitter: set .x/.y/.z/.fade/.on, then remove(it) when it is gone.
 */
export function addFire(spec) {
  const k = FIRE_KINDS[spec.kind] || FIRE_KINDS.torch;
  const e = { kind: spec.kind || 'torch', def: k, x: spec.x || 0, y: spec.y || 0, z: spec.z || 0, size: spec.size || 1, r: spec.r || 0, inten: spec.i === undefined ? 1 : spec.i,
    color: spec.color == null ? 0xffffff : spec.color, tint: spec.color == null ? 0 : 0.85, anchor: spec.anchor || null, fade: 1, on: true,
    flames: [], halo: -1, ground: -1, haloA: 0, ember: 0, smokeT: 0, ph: Math.random() * 100, wx: 0, wy: 0, wz: 0, lod: 0, light: null, lightBase: 0 };
  fx.emitters.push(e); slotFire(e);
  return e;
}
export function removeFire(e) { const i = fx.emitters.indexOf(e); if (i < 0) return; unslot(e); fx.emitters.splice(i, 1); }
function unslot(e) {
  const A = fx.add; if (!A) return;
  for (const f of e.flames) A.state[f.i] = 0;
  if (e.halo >= 0) A.state[e.halo] = 0;
  if (e.ground >= 0) A.state[e.ground] = 0;
  e.flames.length = 0; e.halo = e.ground = -1;
}
function slotFire(e) {
  const A = fx.add; if (!A) return; unslot(e);
  const k = e.def, low = fx.quality === 'low', red = fx.reduced;
  let defs = k.flames;
  if (k.spread) { // lava pits and the fire pool: flames scattered over the disc
    const n = Math.max(2, Math.min(red ? 5 : low ? 9 : 20, Math.round(e.r * (red ? 1 : low ? 1.8 : 3.4))));
    hashSeed = 1 + Math.floor(e.ph * 1000) % 5000;
    defs = [];
    for (let j = 0; j < n; j++) { const a = hash() * 6.2832, d = Math.sqrt(hash()) * (e.r - 0.4); const big = 0.8 + Math.min(1.2, e.r * 0.12); defs.push([Math.cos(a) * d / e.size, Math.sin(a) * d / e.size, (0.9 + hash() * 0.7) * big, (1.5 + hash() * 1.3) * big, 18 + hash() * 14, 0.75 + hash() * 0.25]); }
  } else if (red) defs = defs.slice(0, 1); else if (low) defs = defs.slice(0, 2);
  for (const d of defs) {
    const i = A.take(2); if (i < 0) break;
    A.mode[i] = M.FLAME; A.fr[i] = 0; rgb(e.color, A, i, e.tint); A.asp[i] = 1; A.rot[i] = 0;
    e.flames.push({ i, dx: d[0], dz: d[1], w: d[2], h: d[3], fps: d[4], a: d[5], ph: hash() * 25 + Math.random() * 25 });
  }
  if (k.spread) { // dark red body of the fire and a white-hot core under every other tongue
    const n0 = e.flames.length;
    for (let j = 0; j < n0; j++) {
      const src = e.flames[j];
      const i = A.take(2); if (i < 0) break;
      const core = j % 2 === 1;
      A.mode[i] = M.GLOW; A.prm[i] = core ? 2.6 : 1.6; A.asp[i] = core ? 1.5 : 1; rgb(core ? 0xffe9a0 : 0xb01c06, A, i, 0);
      e.flames.push({ i, dx: src.dx, dz: src.dz, w: src.w * (core ? 0.55 : 1.9), h: src.h, fps: 0, a: core ? 0.55 : 0.3, ph: src.ph, g: core ? 2 : 1 });
    }
  }
  if (k.halo > 0) { const i = A.take(2); if (i >= 0) { e.halo = i; A.mode[i] = M.GLOW; A.prm[i] = 2.2; A.asp[i] = 1; rgb(e.color === 0xffffff ? 0xff7a1c : e.color, A, i, 0); } }
  if (k.ground > 0) { const i = A.take(2); if (i >= 0) { e.ground = i; A.mode[i] = M.GROUND_DISC; A.prm[i] = 0; A.asp[i] = 1; rgb(e.color === 0xffffff ? 0xff6a14 : e.color, A, i, 0); } }
}
function reslotAll() { for (const e of fx.emitters) slotFire(e); }
/** Remove every fire (a new arena). */
export function clearFires() { for (const e of [...fx.emitters]) removeFire(e); }

/** 2 = place found, 1 = hidden for now (its group is hidden), 0 = its scene is gone */
function worldOf(e) {
  if (!e.anchor) { e.wx = e.x; e.wy = e.y; e.wz = e.z; return 2; }
  let vis = true, attached = false;
  for (let o = e.anchor; o; o = o.parent) { if (!o.visible) vis = false; if (o === fx.parent) attached = true; }
  if (!attached) return 0;
  if (!vis) return 1;
  e.anchor.updateWorldMatrix(true, false);
  _v.set(e.x, e.y, e.z).applyMatrix4(e.anchor.matrixWorld); e.wx = _v.x; e.wy = _v.y; e.wz = _v.z;
  return 2;
}

function updateFires(t, dt) {
  const A = fx.add, low = fx.quality === 'low', red = fx.reduced;
  const near = low ? 28 : 55, far = low ? 60 : 105;
  for (let n = 0; n < fx.emitters.length; n++) {
    const e = fx.emitters[n], k = e.def, wo = worldOf(e);
    if (wo === 0) { removeFire(e); n--; continue; } // its arena was taken down
    if (!e.on || e.fade <= 0.01 || wo !== 2) { for (const f of e.flames) A.state[f.i] = 3; if (e.halo >= 0) A.state[e.halo] = 3; if (e.ground >= 0) A.state[e.ground] = 3; continue; }
    const dx = e.wx - fx.camX, dy = e.wy - fx.camY, dz = e.wz - fx.camZ;
    const d = Math.max(0, Math.sqrt(dx * dx + dy * dy + dz * dz) - e.r) / Math.max(0.6, Math.sqrt(e.size));
    e.lod = d < near ? 0 : d < far ? 1 : 2;
    const full = e.lod === 0 ? 1 : 0, glow = e.lod <= 1 ? 1 : 0, S = e.size, I = e.inten * e.fade;
    for (const f of e.flames) {
      const i = f.i;
      if (!full) { A.state[i] = 3; continue; }
      A.state[i] = 2;
      if (f.g) { // glow layers of a big fire: the body (dark red, wide, low) and the core (white-hot, narrow)
        const fl = 0.8 + 0.2 * Math.sin(t * 9 + f.ph);
        A.px[i] = e.wx + f.dx * S; A.py[i] = e.wy + (f.g === 2 ? 0.5 : 0.35) * f.h * S; A.pz[i] = e.wz + f.dz * S;
        A.s0[i] = f.w * S; A.a0[i] = Math.min(1, f.a * I * fl); continue;
      }
      const ph = f.ph, lick = 1 + 0.16 * Math.sin(t * 7.3 + ph) + 0.08 * Math.sin(t * 13.1 + ph * 2.1);
      const sway = 0.07 * S * Math.sin(t * 3.1 + ph * 1.7);
      A.px[i] = e.wx + f.dx * S + sway; A.py[i] = e.wy; A.pz[i] = e.wz + f.dz * S + 0.5 * sway;
      const w = f.w * S * (0.92 + 0.1 * Math.sin(t * 5 + ph)) * (0.7 + 0.3 * Math.min(1.5, e.inten));
      A.s0[i] = w; A.asp[i] = f.h * lick / f.w * (0.8 + 0.2 * Math.min(1.5, e.inten));
      A.fr[i] = Math.floor(t * f.fps + ph) % 25;
      A.a0[i] = Math.min(1, f.a * I * (0.88 + 0.12 * Math.sin(t * 17 + ph)));
    }
    if (e.halo >= 0) { // the glow around the flame; stands in for it from far away
      const i = e.halo; A.state[i] = glow ? 2 : 3;
      A.px[i] = e.wx; A.py[i] = e.wy + 0.55 * S; A.pz[i] = e.wz; A.s0[i] = k.halo * S * (full ? 1 : 1.3);
      A.a0[i] = Math.min(1, (full ? 0.22 : 0.4) * I * (0.9 + 0.1 * Math.sin(t * 11 + e.ph)));
    }
    if (e.ground >= 0) { // warm light on the ground under it
      const i = e.ground; A.state[i] = glow ? 2 : 3;
      const rr = e.r > 0 ? e.r * 1.05 : k.ground * S * 2.2;
      A.px[i] = e.wx; A.py[i] = e.wy + 0.05; A.pz[i] = e.wz; A.s0[i] = rr * 2;
      A.a0[i] = Math.min(1, (e.r > 0 ? 0.34 : 0.3) * I * (0.85 + 0.15 * Math.sin(t * 6 + e.ph)));
    }
    if (e.light) e.light.intensity = e.lightBase * (0.82 + 0.18 * Math.sin(t * 9 + e.ph) * Math.sin(t * 3.7 + e.ph * 2)) * e.fade;
    if (!full || red) continue;
    // embers and smoke (only up close, never in the fast graphics level for smoke)
    const area = e.r > 0 ? Math.max(1, e.r * e.r * 0.25) : 1;
    e.ember += dt * k.ember * S * I * area * (low ? 0.5 : 1);
    let guard = 3;
    while (e.ember >= 1 && guard-- > 0) {
      e.ember -= 1;
      const a = Math.random() * 6.2832, rr = e.r > 0 ? Math.sqrt(Math.random()) * Math.max(0, e.r - 0.3) : Math.random() * 0.25 * S;
      const i = spawn(false, M.GLOW, e.wx + Math.cos(a) * rr, e.wy + (0.4 + Math.random() * 0.6) * S, e.wz + Math.sin(a) * rr, (Math.random() - 0.5) * 0.5, (1.0 + Math.random() * 1.6) * Math.sqrt(S), (Math.random() - 0.5) * 0.5, 0.9 + Math.random() * 0.9, 0.07 * S + 0.03, 0.02, Math.random() < 0.3 ? 0xffe08a : e.color === 0xffffff ? 0xff9a2a : e.color, 0.9);
      if (i >= 0) { A.prm[i] = 1.4; A.drag[i] = 0.4; A.fi[i] = 0.02; }
    }
    if (!low && k.smoke > 0) {
      e.smokeT += dt * k.smoke * S * Math.sqrt(area);
      if (e.smokeT >= 1) {
        e.smokeT -= 1;
        const a = Math.random() * 6.2832, rr = e.r > 0 ? Math.sqrt(Math.random()) * Math.max(0, e.r - 0.3) : 0;
        const i = spawn(true, M.SMOKE, e.wx + Math.cos(a) * rr, e.wy + 1.2 * S, e.wz + Math.sin(a) * rr, (Math.random() - 0.5) * 0.3, 0.8 + Math.random() * 0.5, (Math.random() - 0.5) * 0.3, 2.6, 0.5 * S, 1.8 * S, e.tint > 0 ? 0x1c2630 : 0x2b2522, 0.2 * Math.min(1, I));
        if (i >= 0) fx.smoke.fi[i] = 0.25;
      }
    }
  }
}

function flush(L, dt, camX, camY, camZ) {
  let n = 0; const m = L.max, pos = L.iPos.array, size = L.iSize.array, col = L.iCol.array, misc = L.iMisc.array;
  for (let i = 0; i < m; i++) {
    const st = L.state[i]; if (st === 0 || st === 3) continue;
    let alpha, sz = L.s0[i];
    if (st === 1) {
      const age = L.age[i] + dt; L.age[i] = age;
      if (age < 0) continue; // waiting for its delay
      if (age >= L.life[i]) { L.state[i] = 0; continue; }
      const t = age / L.life[i];
      if (L.drag[i] > 0) { const k = Math.max(0, 1 - L.drag[i] * dt); L.vx[i] *= k; L.vy[i] *= k; L.vz[i] *= k; }
      L.vy[i] -= L.grav[i] * dt;
      L.px[i] += L.vx[i] * dt; L.py[i] += L.vy[i] * dt; L.pz[i] += L.vz[i] * dt;
      L.rot[i] += L.rotv[i] * dt;
      sz = L.s0[i] + (L.s1[i] - L.s0[i]) * t;
      alpha = L.a0[i] * Math.min(1, t / Math.max(0.001, L.fi[i])) * Math.pow(1 - t, L.fo[i]);
      if (L.mode[i] === 0) L.fr[i] = L.fps[i] > 0 ? Math.floor(age * L.fps[i]) % 25 : Math.min(24, Math.floor(t * 25));
    } else alpha = L.a0[i];
    if (alpha < 0.004 || sz <= 0) continue;
    const o3 = n * 3, o2 = n * 2, o4 = n * 4;
    pos[o3] = L.px[i]; pos[o3 + 1] = L.py[i]; pos[o3 + 2] = L.pz[i];
    size[o2] = sz; size[o2 + 1] = sz * L.asp[i];
    col[o4] = L.cr[i]; col[o4 + 1] = L.cg[i]; col[o4 + 2] = L.cb[i]; col[o4 + 3] = L.tint[i];
    misc[o4] = L.mode[i] === 0 ? L.fr[i] : L.prm[i]; misc[o4 + 1] = L.mode[i]; misc[o4 + 2] = alpha; misc[o4 + 3] = L.rot[i];
    n++;
  }
  L.n = n; L.geo.instanceCount = n;
  L.iPos.needsUpdate = L.iSize.needsUpdate = L.iCol.needsUpdate = L.iMisc.needsUpdate = true;
  return n;
}

/** Once per frame, after the camera has moved. dt in seconds. */
export function updateFx(now, camera, dt) {
  if (!fx.ready) return;
  const t = now / 1000; dt = Math.min(0.1, Math.max(0, dt)) * (fx.slow || 1); // fx.slow: test hook that slows the particles for screenshots
  fx.camX = camera.position.x; fx.camY = camera.position.y; fx.camZ = camera.position.z;
  updateFires(t, dt);
  fx.live = flush(fx.add, dt) + flush(fx.smoke, dt);
}
/** Drop the loose particles but keep the fires (leaving a match). */
export function clearParticles() { for (const L of [fx.add, fx.smoke]) if (L) for (let i = 0; i < L.max; i++) if (L.state[i] === 1) L.state[i] = 0; }
/** Free every particle and fire. */
export function resetFx() {
  clearFires();
  for (const L of [fx.add, fx.smoke]) if (L) { L.state.fill(0); L.geo.instanceCount = 0; }
}
