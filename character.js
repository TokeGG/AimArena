// Procedural soldier stand-in and the cosmetic gear (headwear, shoulder rigs, packs, uniform finishes), built procedurally from core three.js primitives.
// Every part is transformed and merged per material, so one character is <= 7 meshes.
//
// Conventions: origin at the feet, faces -Z, gun hand on +X. Everything stays inside a
// cylinder of radius 0.5 and height 1.8.
import * as THREE from 'three';

const PI = Math.PI;
// Level of detail: 1 = full, ~0.55 on 'Fast' graphics (fewer segments on every round part). Applies to characters built afterwards.
let DETAIL = 1;
export const characterDetail = () => DETAIL;
export function setCharacterDetail(v) { DETAIL = Math.max(0.4, Math.min(1, Number(v) || 1)); }
const sg = (n, min = 4) => Math.max(min, Math.round(n * DETAIL));
const HELMS = 8, SHOULDERS = 6, BACKS = 7, MATS = 8;
const HEXRE = /^#[0-9a-f]{6}$/i;
const MODEL_NAMES = ['warrior', 'striker', 'vanguard', 'phantom', 'warden'];
// the soldiers' own bodies are rigged files; until one has loaded (or when it fails) the plain striker body stands in
const FALLBACK_BODY = { zeus: 'striker', poseidon: 'striker', athena: 'striker', hades: 'striker', artemis: 'striker' };

// ---------------------------------------------------------------- body style table
// Heights (ankle/knee/hip/waist/chest/neck/head) are shared by every style, so hitboxes match.
const STYLES = {
  striker: { sx: 0.235, chest: [0.19, 0.19, 0.125], waist: 0.115, hip: 0.165, hx: 0.095, thigh: 0.082, shin: 0.06, arm: 0.048, fore: 0.054, hs: 1.0, vw: 1.0, pk: 1.0 },
  vanguard: { sx: 0.3, chest: [0.25, 0.205, 0.16], waist: 0.14, hip: 0.19, hx: 0.115, thigh: 0.095, shin: 0.07, arm: 0.062, fore: 0.07, hs: 1.08, vw: 1.1, pk: 1.25 },
  phantom: { sx: 0.19, chest: [0.15, 0.18, 0.095], waist: 0.09, hip: 0.135, hx: 0.08, thigh: 0.066, shin: 0.048, arm: 0.038, fore: 0.04, hs: 0.93, vw: 0.7, pk: 0.8 },
  warden: { sx: 0.215, chest: [0.17, 0.185, 0.115], waist: 0.105, hip: 0.15, hx: 0.085, thigh: 0.075, shin: 0.055, arm: 0.045, fore: 0.049, hs: 1.0, vw: 1.0, pk: 0.95 },
};
const HEAD_Y = 1.585; // head centre

// ---------------------------------------------------------------- look helpers
const clampIdx = (v, n) => (Number.isFinite(v) ? Math.max(0, Math.min(n - 1, Math.floor(v))) : 0);
const hexOr = (v, d) => (typeof v === 'string' && HEXRE.test(v) ? v.toLowerCase() : d);

function normLook(look) {
  const r = look && typeof look === 'object' ? look : {};
  return {
    model: FALLBACK_BODY[r.model] || (MODEL_NAMES.includes(r.model) ? r.model : 'striker'),
    helm: clampIdx(r.helm, HELMS),
    shoulder: clampIdx(r.shoulder, SHOULDERS),
    back: clampIdx(r.back, BACKS),
    mat: clampIdx(r.mat, MATS),
    c1: hexOr(r.c1, '#2b2f3a'),
    c2: hexOr(r.c2, '#14161c'),
    glow: hexOr(r.glow, '#35e0ff'),
  };
}

/** String that changes whenever the look changes. */
export function lookKey(look) {
  const l = normLook(look);
  return `${DETAIL}|${look && look.model}|${(look && look.skin) || ''}|${l.model}|${l.helm}|${l.shoulder}|${l.back}|${l.mat}|${l.c1}|${l.c2}|${l.glow}`;
}

// ---------------------------------------------------------------- colour + PRNG utils
function hexRgb(h) {
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}
function mixRgb(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
function css(c, a = 1) {
  const q = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return `rgba(${q(c[0])},${q(c[1])},${q(c[2])},${a})`;
}
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) + s.charCodeAt(i)) >>> 0;
  return h;
}

// ---------------------------------------------------------------- uniform finishes (procedural textures)
const TEX_SIZE = 128;
const TEX_CACHE_MAX = 64;
const texCache = new Map(); // key -> { map } | null (shared, never disposed by disposeCharacter)

/** One 128 px tile of a uniform finish: 0 Standard (plain cloth in the main colour), 1 Woodland, 2 Desert, 3 Urban grey, 4 Night black, 5 Arctic white, 6 Gold-trim, 7 Digital. */
function paintFinish(ctx, S, mat, c1, rng) {
  const hexes = (a) => a.map(hexRgb);
  const blobs = (cols, n, rmin, rmax) => {
    for (let i = 0; i < n; i++) {
      const x = rng() * S, y = rng() * S, rx = rmin + rng() * (rmax - rmin), ry = rx * (0.4 + rng() * 0.5), rot = rng() * PI;
      ctx.fillStyle = css(cols[i % cols.length]);
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
        const px = x + ox, py = y + oy;
        if (px + rx < 0 || px - rx > S || py + rx < 0 || py - rx > S) continue;
        ctx.save(); ctx.translate(px, py); ctx.rotate(rot); ctx.scale(1, ry / rx);
        ctx.beginPath(); ctx.arc(0, 0, rx, 0, PI * 2); ctx.fill(); ctx.restore();
      }
    }
  };
  const speckle = (n, a) => { for (let i = 0; i < n; i++) { ctx.fillStyle = css(rng() < 0.5 ? [255, 255, 255] : [0, 0, 0], a * (0.4 + rng())); ctx.fillRect(Math.floor(rng() * S), Math.floor(rng() * S), 1, 1); } };
  const fill = (c) => { ctx.fillStyle = css(c); ctx.fillRect(0, 0, S, S); };
  if (mat === 1) { // Woodland
    const [g, d, b, k] = hexes(['#4b5a2e', '#2e3b1e', '#6f5a36', '#17190f']);
    fill(g); blobs([b, d, k], 36, 7, 22); blobs([g], 10, 4, 9); speckle(400, 0.05);
  } else if (mat === 2) { // Desert
    const [t, a, b, c] = hexes(['#c4aa78', '#a58a5a', '#dccba0', '#8b7248']);
    fill(t); blobs([a, b, c], 34, 7, 22); speckle(400, 0.05);
  } else if (mat === 3) { // Urban grey: angular patches
    const cols = hexes(['#7b8087', '#5b6068', '#9ba1a8', '#3d4147']);
    fill(cols[0]);
    for (let i = 0; i < 38; i++) {
      const x = rng() * S, y = rng() * S, r = 6 + rng() * 18, a0 = rng() * PI;
      ctx.fillStyle = css(cols[1 + (i % 3)]);
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
        ctx.beginPath();
        for (let k = 0; k < 5; k++) { const a = a0 + k * 1.26 + rng() * 0.3, rr = r * (0.6 + rng() * 0.5); const px = x + ox + Math.cos(a) * rr, py = y + oy + Math.sin(a) * rr; if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
        ctx.closePath(); ctx.fill();
      }
    }
    speckle(300, 0.05);
  } else if (mat === 4) { // Night black: ripstop weave
    fill(hexRgb('#15171b'));
    ctx.strokeStyle = css(hexRgb('#262a31')); ctx.lineWidth = 1;
    for (let i = 0; i <= S; i += 8) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, S); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(S, i); ctx.stroke(); }
    speckle(500, 0.06);
  } else if (mat === 5) { // Arctic white
    const [w, a, b] = hexes(['#e9edf0', '#c8d1da', '#a9b6c3']);
    fill(w); blobs([a, b, a], 24, 8, 24); speckle(300, 0.03);
  } else if (mat === 6) { // Gold trim: gold cloth with darker gold bands and fine dark pinstripes
    const gold = [226, 158, 24];
    fill(gold);
    ctx.fillStyle = css([158, 112, 22]);
    for (let i = -S; i <= S * 2; i += 32) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 10, 0); ctx.lineTo(i + 10 + S, S); ctx.lineTo(i + S, S); ctx.closePath(); ctx.fill(); }
    ctx.strokeStyle = css(mixRgb(gold, [255, 255, 235], 0.55), 0.9); ctx.lineWidth = 1.2;
    for (let i = -S; i <= S * 2; i += 32) { ctx.beginPath(); ctx.moveTo(i + 16, 0); ctx.lineTo(i + 16 + S, S); ctx.stroke(); }
    ctx.strokeStyle = css(mixRgb(c1, [0, 0, 0], 0.7), 0.8); ctx.lineWidth = 1;
    for (let i = -S; i <= S * 2; i += 32) { ctx.beginPath(); ctx.moveTo(i + 24, 0); ctx.lineTo(i + 24 + S, S); ctx.stroke(); }
    speckle(300, 0.05);
  } else if (mat === 7) { // Digital: pixel blocks
    const cols = hexes(['#2f3b4a', '#56677a', '#1d242d', '#8b98a8']);
    const cell = 6;
    for (let gy = 0; gy < Math.ceil(S / cell); gy++) for (let gx = 0; gx < Math.ceil(S / cell); gx++) {
      const v = rng(); ctx.fillStyle = css(cols[v < 0.4 ? 0 : v < 0.65 ? 1 : v < 0.9 ? 2 : 3]); ctx.fillRect(gx * cell, gy * cell, cell, cell);
    }
  } else { // Standard: plain weave in the main colour, darkened
    fill(mixRgb(c1, [0, 0, 0], 0.55));
    ctx.strokeStyle = css([255, 255, 255], 0.05);
    for (let i = 0; i <= S; i += 4) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, S); ctx.stroke(); }
    speckle(500, 0.06);
  }
}

function makeCanvas() {
  if (typeof document === 'undefined' || !document.createElement) return null;
  const cv = document.createElement('canvas');
  cv.width = TEX_SIZE; cv.height = TEX_SIZE;
  const ctx = cv.getContext && cv.getContext('2d');
  return ctx ? { cv, ctx } : null;
}
function wrapTex(cv, rep) {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rep, rep);
  return t;
}
function getTextures(look) {
  if (typeof document === 'undefined') return null;
  const key = `${look.mat}|${look.mat === 0 || look.mat === 6 ? look.c1 : ''}`;
  if (texCache.has(key)) return texCache.get(key);
  let res = null;
  try {
    const c = makeCanvas();
    if (c) { paintFinish(c.ctx, TEX_SIZE, look.mat, hexRgb(look.c1), mulberry32(hashStr(key))); res = { map: wrapTex(c.cv, 2), emissive: null }; }
  } catch (e) { res = null; }
  texCache.set(key, res);
  if (texCache.size > TEX_CACHE_MAX) {
    const oldest = texCache.keys().next().value;
    const old = texCache.get(oldest);
    texCache.delete(oldest);
    if (old) old.map.dispose();
  }
  return res;
}
const patCache = {};
/** The tile of finish `mat` (1..7) as a texture, for the rigged bodies' shader overlay (rigdress.js); null without a canvas. */
export function finishTexture(mat) {
  if (patCache[mat] !== undefined) return patCache[mat];
  let t = null;
  try { const c = makeCanvas(); if (c) { paintFinish(c.ctx, TEX_SIZE, mat, hexRgb('#2b2f3a'), mulberry32(7000 + mat)); t = wrapTex(c.cv, 1); } } catch (e) { t = null; }
  return (patCache[mat] = t);
}

// ---------------------------------------------------------------- geometry merge (core three only)
function mergeGeometries(list) {
  let vc = 0, ic = 0;
  for (const g of list) {
    const pos = g.getAttribute('position');
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.count * 2), 2));
    if (!g.index) {
      const a = new Uint32Array(pos.count);
      for (let i = 0; i < a.length; i++) a[i] = i;
      g.setIndex(new THREE.BufferAttribute(a, 1));
    }
    vc += pos.count;
    ic += g.index.count;
  }
  const P = new Float32Array(vc * 3), N = new Float32Array(vc * 3), U = new Float32Array(vc * 2);
  const I = vc > 65535 ? new Uint32Array(ic) : new Uint16Array(ic);
  let vo = 0, io = 0;
  for (const g of list) {
    const pos = g.getAttribute('position'), nor = g.getAttribute('normal'), uv = g.getAttribute('uv');
    P.set(pos.array, vo * 3);
    N.set(nor.array, vo * 3);
    U.set(uv.array, vo * 2);
    const idx = g.index.array;
    for (let i = 0; i < idx.length; i++) I[io + i] = idx[i] + vo;
    vo += pos.count;
    io += idx.length;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  out.setIndex(new THREE.BufferAttribute(I, 1));
  return out;
}

// ---------------------------------------------------------------- part kit
const ZERO = [0, 0, 0], ONE = [1, 1, 1];
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const mir = (p) => [-p[0], p[1], p[2]];
function mx(p, r, s) {
  _e.set(r[0], r[1], r[2], 'XYZ');
  _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(_p.set(p[0], p[1], p[2]), _q, _s.set(s[0], s[1], s[2]));
}
const vec3 = (v) => (Array.isArray(v) ? v : [v, v, v]);

class Kit {
  constructor() { this.lists = {}; this.only = 0; } // only = -1 / 1 keeps just the parts on that side of x = 0 (for items carried by one arm)
  push(slot, geo, m) {
    if (this.only && Math.sign(m.elements[12]) !== this.only) { geo.dispose(); return; }
    geo.applyMatrix4(m);
    (this.lists[slot] || (this.lists[slot] = [])).push(geo);
  }
  /** Place geometry; o.m mirrors it across x = 0. */
  put(slot, geo, p, r, s, m) {
    if (m) this.push(slot, geo.clone(), mx(mir(p), [r[0], -r[1], -r[2]], s));
    this.push(slot, geo, mx(p, r, s));
  }
  blob(slot, p, rad, o = {}) {
    this.put(slot, new THREE.SphereGeometry(1, sg(o.w || 10, 5), sg(o.h || 7, 3)), p, o.r || ZERO, vec3(rad), o.m);
  }
  cyl(slot, p, rt, rb, h, o = {}) {
    this.put(slot, new THREE.CylinderGeometry(rt, rb, h, sg(o.n || 8), 1, !!o.open), p, o.r || ZERO, o.s || ONE, o.m);
  }
  torus(slot, p, R, tube, o = {}) {
    this.put(slot, new THREE.TorusGeometry(R, tube, sg(o.rs || 6, 3), sg(o.ts || 14, 6), o.arc || PI * 2), p, o.r || ZERO, o.s || ONE, o.m);
  }
  box(slot, p, w, h, d, o = {}) {
    this.put(slot, new THREE.BoxGeometry(w, h, d), p, o.r || ZERO, o.s || ONE, o.m);
  }
  /** Tapered limb from a (radius ra) to b (radius rb). o.flat squashes the local z (cloth strips). */
  seg(slot, a, b, ra, rb, o = {}) {
    if (o.m) this.seg(slot, mir(a), mir(b), ra, rb, { ...o, m: false });
    const A = new THREE.Vector3(a[0], a[1], a[2]);
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = d.length();
    if (len < 1e-6) return;
    const q = new THREE.Quaternion().setFromUnitVectors(_up, d.clone().normalize());
    const mid = A.clone().addScaledVector(d, 0.5);
    const geo = new THREE.CylinderGeometry(rb, ra, len, sg(o.n || 8), 1, !!o.open);
    this.push(slot, geo, new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, o.flat || 1)));
  }
  /** Cone with its base centre at `base`, pointing along `dir`. */
  cone(slot, base, dir, rad, len, o = {}) {
    if (o.m) this.cone(slot, mir(base), mir(dir), rad, len, { ...o, m: false });
    const d = new THREE.Vector3(dir[0], dir[1], dir[2]).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(_up, d);
    const c = new THREE.Vector3(base[0], base[1], base[2]).addScaledVector(d, len / 2);
    const geo = new THREE.ConeGeometry(rad, len, sg(o.n || 6, 3), 1);
    this.push(slot, geo, new THREE.Matrix4().compose(c, q, new THREE.Vector3(1, 1, o.flat || 1)));
  }
  /** Lathe surface of revolution (profile ascends in y so the outside faces out). */
  lathe(slot, pts, segs, phiStart, phiLen, s) {
    const v = pts.map((p) => new THREE.Vector2(p[0], p[1]));
    this.put(slot, new THREE.LatheGeometry(v, sg(segs, 6), phiStart, phiLen), ZERO, ZERO, s || ONE, false);
  }
}

// ---------------------------------------------------------------- body
function buildBody(K, L, st) {
  const { sx, chest, waist, hip, hx, thigh, shin, arm, fore } = st;
  const [cw, ch, cd] = chest;
  const cy = 1.24;
  const M = L.model;
  const chestZ = (x, dy) => -cd * Math.sqrt(Math.max(0.02, 1 - (x / cw) ** 2 - (dy / ch) ** 2));

  // ---- legs (mirrored)
  K.seg('suit', [hx, 0.93, 0], [hx * 0.97, 0.5, -0.01], thigh * 0.95, thigh * 0.75, { m: true });
  K.blob('armor', [hx, 0.72, -thigh * 0.55], [thigh * 0.95, 0.21, thigh * 0.5], { m: true, w: 10, h: 6 });
  K.blob('suit', [hx * 0.97, 0.5, -0.01], thigh * 0.78, { m: true, w: 8, h: 6 });
  K.blob('armor', [hx * 0.96, 0.5, -thigh * 0.75], [thigh * 0.72, thigh * 0.8, thigh * 0.42], { m: true, w: 10, h: 6 });
  K.seg('armor', [hx * 0.96, 0.45, -0.012], [hx * 0.9, 0.17, -0.005], shin * 1.12, shin * 0.82, { m: true, n: 10 });
  K.blob('suit', [hx * 0.9, 0.125, 0], shin * 0.72, { m: true, w: 8, h: 6 });
  K.blob('trim', [hx * 0.9, 0.058, -0.04], [thigh * 0.82, 0.058, 0.125], { m: true, w: 10, h: 7 });
  K.blob('armor', [hx * 0.9, 0.05, -0.115], [thigh * 0.6, 0.04, 0.06], { m: true, w: 8, h: 6 });
  K.seg('glow', [hx + thigh * 0.98, 0.9, -0.01], [hx + thigh * 0.8, 0.56, -0.02], 0.006, 0.006, { m: true, n: 5 });

  // ---- pelvis, belt
  K.blob('armor', [0, 0.93, 0], [hip, 0.09, hip * 0.72], { w: 12, h: 7 });
  K.blob('armor', [0, 0.85, -hip * 0.5], [0.055, 0.08, 0.035], { w: 8, h: 6 });
  const beltR = waist * 1.2;
  K.torus('trim', [0, 1.0, 0], beltR, 0.02, { rs: 5, ts: 16, r: [PI / 2, 0, 0], s: [1, 0.8, 1] });
  K.blob('glow', [0, 1.0, -(beltR * 0.8 + 0.005)], [0.025, 0.022, 0.012], { w: 8, h: 5 });
  K.blob('team', [beltR + 0.008, 1.0, 0], [0.014, 0.018, 0.014], { m: true, w: 6, h: 5 });
  K.blob('team', [0.05, 1.0, beltR * 0.8 + 0.008], [0.014, 0.016, 0.012], { m: true, w: 6, h: 5 });

  // ---- torso
  K.cyl('suit', [0, 1.1, 0], waist * 1.12, waist, 0.26, { n: 12, open: true, s: [1, 1, 0.8] });
  K.cyl('armor', [0, 1.14, 0], cw * 0.93, waist * 1.3, 0.2, { n: 14, open: true, s: [1, 1, (cd / cw) * 0.95] });
  K.blob('armor', [0, cy, 0], [cw, ch, cd], { w: 16, h: 10 });
  // chest core, ring, vents and glowing seams
  K.blob('glow', [0, cy + 0.025, -cd * 0.985], [0.032, 0.032, 0.02], { w: 8, h: 6 });
  K.torus('trim', [0, cy + 0.025, -cd * 0.975], 0.048, 0.008, { rs: 5, ts: 16 });
  for (let k = 0; k < 3; k++) {
    const dy = -0.045 - 0.04 * k, x = cw * 0.5;
    K.box('trim', [x, cy + dy, chestZ(x, dy) - 0.002], 0.055, 0.012, 0.02, { m: true, r: [0, -0.5, 0] });
  }
  const seam = [[0.72, 0.1], [0.5, 0.085], [0.28, 0.06], [0.1, 0.035]].map(([u, dy]) => {
    const x = cw * u;
    return [x, cy + dy, chestZ(x, dy) - 0.003];
  });
  for (let i = 0; i < seam.length - 1; i++) K.seg('glow', seam[i], seam[i + 1], 0.005, 0.005, { m: true, n: 5 });

  // ---- neck + gorget
  K.cyl('suit', [0, 1.47, 0], 0.045, 0.05, 0.1, { n: 8 });
  if (M !== 'vanguard' && M !== 'warden') K.cyl('armor', [0, 1.43, 0], 0.075, 0.1, 0.07, { n: 12, open: true, s: [1, 1, 0.9] });

  // ---- arms (mirrored); band on the LEFT (-x) upper arm only
  K.blob('suit', [sx, 1.36, 0], arm * 1.3, { m: true, w: 10, h: 7 });
  K.seg('suit', [sx, 1.35, 0], [sx + 0.012, 1.12, -0.02], arm, arm * 0.82, { m: true });
  K.blob('suit', [sx + 0.012, 1.12, -0.02], arm * 0.88, { m: true, w: 8, h: 6 });
  K.blob('armor', [sx + 0.02, 1.115, -0.02 + arm * 0.7], [arm * 0.7, arm * 0.8, arm * 0.5], { m: true, w: 8, h: 6 });
  const sleeve = M === 'warden' ? 1.3 : 1.2;
  K.seg('armor', [sx + 0.012, 1.115, -0.025], [sx + 0.022, 0.9, -0.1], fore * sleeve, fore * (M === 'warden' ? 1.1 : 0.95), { m: true, n: 10 });
  K.blob('suit', [sx + 0.022, 0.875, -0.112], fore * 0.95, { m: true, w: 8, h: 6 });
  K.blob('suit', [sx + 0.022, 0.84, -0.13], [fore * 0.9, 0.045, 0.05], { m: true, w: 8, h: 6 });
  K.cyl('team', [-(sx + 0.005), 1.2, -0.009], arm * 1.05, arm * 1.05, 0.04, { n: 12, open: true });

  // ---- style specific
  if (M === 'striker') {
    for (let k = 0; k < 3; k++) K.blob('armor', [0, 1.05 + 0.05 * k, -0.07], [0.085, 0.022, 0.04], { w: 10, h: 5 });
    K.blob('armor', [cw * 0.95, cy - 0.04, 0], [0.03, 0.1, cd * 0.7], { m: true, w: 8, h: 6 });
  } else if (M === 'vanguard') {
    K.blob('armor', [0, cy + 0.015, -cd * 0.6], [cw * 0.82, 0.15, cd * 0.42], { w: 14, h: 8 });
    K.blob('trim', [hip + 0.01, 0.92, 0], [0.06, 0.1, 0.09], { m: true, w: 8, h: 6 });
    K.cyl('armor', [0, 1.44, 0], 0.1, 0.13, 0.09, { n: 12, open: true, s: [1, 1, 0.9] });
    K.blob('armor', [sx + 0.05, 1.0, -0.065], [0.05, 0.14, 0.075], { m: true, w: 10, h: 7 });
    K.seg('glow', [sx + 0.095, 1.06, -0.07], [sx + 0.085, 0.94, -0.085], 0.007, 0.007, { m: true, n: 5 });
    K.blob('armor', [sx + 0.014, 1.31, -0.01], [arm * 1.3, 0.06, arm * 1.3], { m: true, w: 10, h: 6 });
  } else if (M === 'phantom') {
    K.torus('suit', [0, 1.46, 0.0], 0.07, 0.03, { rs: 6, ts: 12, r: [PI / 2, 0, 0] });
    const path = [[1.46, 0.075, 0.03], [1.36, 0.14, 0.04], [1.22, 0.19, 0.045], [1.05, 0.225, 0.045], [0.88, 0.245, 0.04], [0.72, 0.245, 0.03]];
    for (let i = 0; i < path.length - 1; i++) {
      K.seg('suit', [0, path[i][0], path[i][1]], [0, path[i + 1][0], path[i + 1][1]], path[i][2], path[i + 1][2], { flat: 0.12 });
    }
    K.seg('glow', [sx + fore * 1.1, 1.08, -0.06], [sx + fore * 1.0, 0.94, -0.1], 0.005, 0.005, { m: true, n: 5 });
    K.seg('glow', [cw * 0.9, 1.02, -0.04], [cw * 0.9, 0.92, -0.05], 0.005, 0.005, { m: true, n: 5 });
  } else if (M === 'warden') {
    // coat: open at the front, hangs to the knees
    const g = 0.5;
    const prof = [[0.262, 0.46], [0.255, 0.52], [0.235, 0.64], [0.205, 0.78], [0.172, 0.9], [0.145, 0.98], [0.128, 1.02]];
    K.lathe('cloth', prof, 22, -(PI - g), 2 * (PI - g));
    K.lathe('trim', [[0.256, 0.46], [0.264, 0.46], [0.266, 0.5], [0.256, 0.5]], 22, -(PI - g), 2 * (PI - g));
    // tabard panel with a glowing stripe
    K.seg('suit', [0, 1.0, -0.158], [0, 0.55, -0.255], 0.07, 0.085, { flat: 0.1 });
    K.seg('glow', [0, 0.99, -0.164], [0, 0.56, -0.26], 0.006, 0.006, { n: 5 });
    // high collar
    K.cyl('armor', [0, 1.5, 0.01], 0.125, 0.105, 0.13, { n: 14, open: true, s: [1, 1, 0.9] });
    K.torus('trim', [0, 1.435, 0], 0.105, 0.012, { rs: 5, ts: 16, r: [PI / 2, 0, 0], s: [1, 0.9, 1] });
  }
}

// ---------------------------------------------------------------- headgear
// Worn on top of the body's own head (the rigged soldiers keep their face and helmet underneath; the procedural stand-in gets a bare head
// for every option but the first). Head space: origin = head centre, facing -Z, skull radius 0.125.
function buildHelm(K, L, st, bare) {
  const hs = st.hs, vw = st.vw, HY = HEAD_Y;
  const P = (p) => [p[0] * hs, HY + p[1] * hs, p[2] * hs];
  const R3 = (r) => vec3(r).map((v) => v * hs);
  const blob = (slot, p, r, o) => K.blob(slot, P(p), R3(r), o);
  const seg = (slot, a, b, ra, rb, o) => K.seg(slot, P(a), P(b), ra * hs, rb * hs, o);
  const cyl = (slot, p, rt, rb, h, o) => K.cyl(slot, P(p), rt * hs, rb * hs, h * hs, o);
  const torus = (slot, p, Rr, t, o) => K.torus(slot, P(p), Rr * hs, t * hs, o);
  const box = (slot, p, w, h, d, o) => K.box(slot, P(p), w * hs, h * hs, d * hs, o);
  /** Upper cap of a sphere (rim plane at the sphere's equator when th = PI/2). */
  const dome = (slot, p, r, sy, th) => K.put(slot, new THREE.SphereGeometry(1, sg(16, 8), sg(8, 4), 0, PI * 2, 0, th), P(p), ZERO, R3([r, r * sy, r * 1.06]), false);
  /** Band of a cylinder open at the front (gap = half angle of the opening). */
  const skirt = (slot, p, rt, rb, h, gap) => K.put(slot, new THREE.CylinderGeometry(rt * hs, rb * hs, h * hs, sg(16, 8), 1, true, -(PI - gap), 2 * (PI - gap)), P(p), ZERO, ONE, false);

  if (bare) { // the stand-in body has no head of its own
    blob('skin', [0, 0, 0], [0.105, 0.125, 0.115], { w: 14, h: 9 });
    blob('skin', [0, -0.085, -0.035], [0.06, 0.06, 0.06], { w: 8, h: 6 });
    blob('skin', [0, -0.01, -0.112], [0.014, 0.025, 0.02], { w: 6, h: 4 });
    blob('skin', [0.103, -0.01, 0.0], [0.014, 0.03, 0.02], { m: true, w: 6, h: 4 });
    blob('trim', [0, 0.045, -0.095], [0.1, 0.012, 0.03], { w: 8, h: 5 }); // brows
  }
  switch (L.helm) {
    case 0: // Standard issue: the body's own helmet; the stand-in draws a plain one
      if (bare) {
        blob('armor', [0, 0.02, 0.005], [0.132, 0.125, 0.14], { w: 16, h: 10 });
        blob('trim', [0, 0.03, -0.12], [0.1 * vw, 0.02, 0.02], { w: 8, h: 5 });
        seg('suit', [0.1, -0.02, -0.04], [0.06, -0.12, -0.03], 0.006, 0.006, { m: true, n: 5 });
      }
      break;
    case 1: // Tactical beanie
      dome('suit', [0, 0.038, 0.01], 0.142, 0.95, PI / 2 + 0.04);
      skirt('suit', [0, -0.012, 0.01], 0.142, 0.132, 0.1, 1.25);
      torus('suit', [0, 0.036, 0.01], 0.142, 0.017, { rs: 5, ts: 18, r: [PI / 2, 0, 0], s: [1, 1.05, 1] });
      blob('team', [0, 0.07, -0.142], [0.022, 0.014, 0.008], { w: 6, h: 4 });
      break;
    case 2: // Boonie hat
      cyl('cloth', [0, 0.085, 0.01], 0.108, 0.136, 0.095, { n: 16 });
      dome('cloth', [0, 0.132, 0.01], 0.108, 0.4, PI / 2);
      cyl('cloth', [0, 0.04, 0.01], 0.185, 0.215, 0.02, { n: 20 });
      torus('suit', [0, 0.06, 0.01], 0.135, 0.01, { rs: 4, ts: 18, r: [PI / 2, 0, 0] });
      break;
    case 3: // Night-vision goggles
      box('trim', [0, 0.05, -0.145], 0.05, 0.05, 0.035);
      seg('suit', [0, 0.07, -0.13], [0, 0.11, -0.04], 0.012, 0.012, { n: 5 });
      box('trim', [0, 0.0, -0.135], 0.1, 0.03, 0.03);
      cyl('trim', [0.043, -0.003, -0.158], 0.03, 0.036, 0.085, { m: true, n: 10, r: [PI / 2, 0, 0] });
      torus('suit', [0.043, -0.003, -0.2], 0.028, 0.006, { m: true, rs: 4, ts: 10 });
      cyl('glow', [0.043, -0.003, -0.198], 0.025, 0.025, 0.008, { m: true, n: 10, r: [PI / 2, 0, 0] });
      break;
    case 4: // Gas mask
      blob('suit', [0, -0.045, -0.098], [0.098, 0.088, 0.05], { w: 12, h: 8 });
      blob('trim', [0.046, 0.012, -0.112], [0.043, 0.032, 0.016], { m: true, w: 8, h: 6, r: [0, 0, -0.2] });
      cyl('trim', [0, -0.07, -0.158], 0.043, 0.05, 0.07, { n: 10, r: [PI / 2, 0, 0] });
      torus('suit', [0, -0.07, -0.193], 0.044, 0.007, { rs: 4, ts: 12 });
      cyl('trim', [0.088, -0.07, -0.1], 0.016, 0.016, 0.03, { m: true, n: 6, r: [0, 0, PI / 2] });
      torus('suit', [0, -0.02, 0.01], 0.128, 0.01, { rs: 4, ts: 18, r: [PI / 2, 0, 0] });
      torus('suit', [0, 0.05, 0.01], 0.136, 0.008, { rs: 4, ts: 18, r: [PI / 2, 0.35, 0] });
      break;
    case 5: // Ballistic faceguard
      blob('armor', [0, -0.07, -0.098], [0.098, 0.062, 0.05], { w: 12, h: 8 });
      blob('armor', [0, 0.05, -0.108], [0.118, 0.02, 0.05], { w: 12, h: 6 });
      for (const x of [0.045, 0.1]) box('trim', [x, -0.07, -0.145], 0.016, 0.07, 0.012, { m: true });
      seg('trim', [0.115, 0.045, -0.06], [0.1, -0.09, -0.08], 0.011, 0.011, { m: true, n: 6 });
      blob('trim', [0, -0.015, -0.141], [0.012, 0.012, 0.01], { w: 5, h: 4 });
      torus('suit', [0, -0.03, 0.01], 0.128, 0.008, { rs: 4, ts: 18, r: [PI / 2, 0, 0] });
      break;
    case 6: // Cap + shades
      dome('cloth', [0, 0.034, 0.01], 0.142, 0.92, PI / 2 + 0.03);
      K.put('cloth', new THREE.CylinderGeometry(0.17 * hs, 0.17 * hs, 0.014 * hs, sg(14, 6), 1, false, PI - 1.15, 2.3), P([0, 0.034, -0.01]), ZERO, ONE, false);
      torus('suit', [0, 0.034, 0.01], 0.141, 0.007, { rs: 4, ts: 18, r: [PI / 2, 0, 0] });
      blob('team', [0, 0.085, -0.139], [0.02, 0.02, 0.008], { w: 6, h: 5 });
      blob('trim', [0.044, 0.0, -0.126], [0.043, 0.027, 0.01], { m: true, w: 8, h: 6 });
      box('trim', [0, 0.009, -0.128], 0.034, 0.008, 0.01);
      seg('trim', [0.088, 0.004, -0.115], [0.118, 0.004, -0.02], 0.005, 0.005, { m: true, n: 5 });
      break;
    default: // Beret
      blob('suit', [0.032, 0.095, 0.0], [0.162, 0.05, 0.152], { w: 14, h: 8, r: [0, 0, -0.2] });
      torus('trim', [0, 0.048, 0.008], 0.133, 0.008, { rs: 4, ts: 18, r: [PI / 2, 0, 0] });
      blob('suit', [0.052, 0.146, 0.0], [0.011, 0.012, 0.011], { w: 5, h: 4 });
      blob('team', [-0.07, 0.085, -0.115], [0.022, 0.024, 0.01], { w: 6, h: 5 });
      break;
  }
}

// ---------------------------------------------------------------- shoulders
function buildShoulders(K, L, st) {
  const k = st.pk, sx = st.sx;
  switch (L.shoulder) {
    case 1: { // Shoulder armour plates
      K.blob('armor', [sx + 0.01, 1.418, 0], [0.105 * k, 0.05 * k, 0.115 * k], { m: true, w: 12, h: 8, r: [0, 0, -0.32] });
      K.blob('armor', [sx + 0.032, 1.375, 0], [0.095 * k, 0.04 * k, 0.108 * k], { m: true, w: 12, h: 8, r: [0, 0, -0.55] });
      K.torus('trim', [sx + 0.005, 1.402, 0], 0.078 * k, 0.007 * k, { m: true, rs: 4, ts: 14, r: [PI / 2, 0, -0.32], s: [1, 1.1, 1] });
      K.blob('trim', [sx + 0.0, 1.466, 0], [0.012, 0.01, 0.012], { m: true, w: 6, h: 4 });
      break;
    }
    case 2: { // Radio + mic (off-hand shoulder)
      const x = -(sx + 0.005);
      K.blob('suit', [x, 1.455, 0.015], [0.075, 0.02, 0.06], { w: 10, h: 6, r: [0, 0, 0.3] });
      K.box('trim', [x + 0.025, 1.5, 0.025], 0.045, 0.085, 0.032, { r: [0, 0, 0.2] });
      K.blob('glow', [x + 0.02, 1.535, 0.0], [0.007, 0.007, 0.007], { w: 5, h: 4 });
      K.seg('trim', [x + 0.03, 1.54, 0.03], [x + 0.045, 1.74, 0.04], 0.005, 0.003, { n: 5 });
      K.seg('suit', [x + 0.03, 1.495, 0.0], [-0.1, 1.5, -0.075], 0.006, 0.006, { n: 5 });
      K.seg('suit', [-0.1, 1.5, -0.075], [-0.07, 1.515, -0.105], 0.005, 0.005, { n: 5 });
      K.blob('trim', [-0.064, 1.515, -0.112], [0.012, 0.012, 0.012], { w: 6, h: 5 });
      break;
    }
    case 3: { // Rank tabs
      for (const z of [-0.022, 0, 0.022]) K.box('team', [sx + 0.005, 1.476, z], 0.052, 0.006, 0.011, { m: true, r: [0, 0, -0.3] });
      K.box('armor', [sx + 0.005, 1.466, 0], 0.075, 0.013, 0.07, { m: true, r: [0, 0, -0.3] });
      break;
    }
    case 4: { // Tac light (off-hand shoulder)
      const x = -(sx + 0.0);
      K.blob('suit', [x, 1.455, -0.01], [0.07, 0.02, 0.06], { w: 10, h: 6, r: [0, 0, 0.3] });
      K.box('trim', [x, 1.472, -0.02], 0.05, 0.02, 0.05, { r: [0, 0, 0.3] });
      K.cyl('trim', [x, 1.494, -0.035], 0.021, 0.027, 0.1, { n: 10, r: [PI / 2, 0, 0.3] });
      K.cyl('glow', [x - 0.001, 1.494, -0.087], 0.022, 0.022, 0.008, { n: 10, r: [PI / 2, 0, 0.3] });
      K.torus('suit', [x - 0.001, 1.494, -0.084], 0.026, 0.005, { rs: 4, ts: 10, r: [0, 0, 0] });
      K.blob('suit', [x + 0.0, 1.494, 0.016], [0.018, 0.018, 0.012], { w: 6, h: 5 });
      break;
    }
    default: { // Flag + patch rig: strap loop over each shoulder and a patch on the outer arm
      K.box('suit', [sx + 0.0, 1.462, 0], 0.07, 0.012, 0.045, { m: true, r: [0, 0, -0.3] });
      K.box('suit', [sx + 0.062, 1.385, 0], 0.012, 0.075, 0.095, { m: true, r: [0, 0, -0.1] });
      K.box('trim', [sx + 0.07, 1.4, 0.0], 0.01, 0.014, 0.085, { m: true, r: [0, 0, -0.1] });
      K.box('team', [sx + 0.07, 1.384, 0.0], 0.01, 0.016, 0.085, { m: true, r: [0, 0, -0.1] });
      K.box('glow', [sx + 0.07, 1.367, 0.0], 0.01, 0.016, 0.085, { m: true, r: [0, 0, -0.1] });
      break;
    }
  }
}

// ---------------------------------------------------------------- back items
function buildBack(K, L, st) {
  const B = st.chest[2];
  const Z = B + 0.0;
  switch (L.back) {
    case 1: { // Assault pack
      K.box('cloth', [0, 1.255, Z + 0.095], 0.27, 0.32, 0.17);
      K.box('cloth', [0, 1.425, Z + 0.1], 0.25, 0.04, 0.18, { r: [0.0, 0, 0] });
      K.box('cloth', [0.15, 1.2, Z + 0.085], 0.07, 0.17, 0.11, { m: true });
      for (const y of [1.15, 1.25, 1.35]) K.box('suit', [0, y, Z + 0.183], 0.24, 0.012, 0.008);
      K.box('suit', [0.06, 1.28, Z + 0.185], 0.022, 0.34, 0.01, { m: true });
      K.box('trim', [0, 1.4, Z + 0.192], 0.035, 0.03, 0.012);
      K.box('suit', [0.1, 1.41, Z + 0.02], 0.03, 0.05, 0.03, { m: true });
      break;
    }
    case 2: { // Sling bag
      K.seg('suit', [0.14, 1.44, Z + 0.012], [-0.13, 1.1, Z + 0.03], 0.022, 0.022, { n: 6, flat: 0.3 });
      K.box('cloth', [-0.1, 1.06, Z + 0.065], 0.23, 0.17, 0.11);
      K.box('armor', [-0.1, 1.13, Z + 0.07], 0.23, 0.05, 0.12);
      K.box('trim', [-0.1, 1.1, Z + 0.133], 0.04, 0.03, 0.01);
      K.box('trim', [-0.2, 1.06, Z + 0.065], 0.012, 0.1, 0.06);
      break;
    }
    case 3: { // Radio pack
      K.box('suit', [0, 1.26, Z + 0.035], 0.29, 0.31, 0.04);
      K.box('trim', [0, 1.26, Z + 0.1], 0.25, 0.26, 0.1);
      K.box('armor', [0, 1.26, Z + 0.155], 0.2, 0.17, 0.012);
      for (const x of [-0.07, 0.0, 0.07]) K.cyl('glow', [x, 1.36, Z + 0.165], 0.012, 0.012, 0.015, { n: 8, r: [PI / 2, 0, 0] });
      K.cyl('team', [0.1, 1.31, Z + 0.158], 0.014, 0.014, 0.012, { n: 8, r: [PI / 2, 0, 0] });
      K.seg('trim', [0.1, 1.39, Z + 0.1], [0.115, 1.76, Z + 0.12], 0.007, 0.004, { n: 5 });
      K.blob('trim', [0.1, 1.395, Z + 0.1], [0.018, 0.016, 0.018], { w: 6, h: 5 });
      K.box('suit', [-0.15, 1.2, Z + 0.1], 0.03, 0.16, 0.06);
      break;
    }
    case 4: { // Bedroll + canteen
      K.box('suit', [0, 1.28, Z + 0.03], 0.22, 0.28, 0.04);
      K.cyl('cloth', [0, 1.44, Z + 0.075], 0.062, 0.062, 0.36, { n: 12, r: [0, 0, PI / 2] });
      K.torus('trim', [0.18, 1.44, Z + 0.075], 0.055, 0.008, { m: true, rs: 4, ts: 12, r: [0, PI / 2, 0] });
      K.torus('suit', [0.1, 1.44, Z + 0.075], 0.064, 0.01, { m: true, rs: 4, ts: 12, r: [0, PI / 2, 0] });
      K.cyl('armor', [-0.13, 1.03, Z + 0.06], 0.058, 0.058, 0.055, { n: 12, r: [PI / 2, 0, 0] });
      K.cyl('trim', [-0.13, 1.03, Z + 0.093], 0.024, 0.03, 0.025, { n: 8, r: [PI / 2, 0, 0] });
      K.box('suit', [-0.13, 1.0, Z + 0.04], 0.13, 0.06, 0.06);
      break;
    }
    case 5: { // Medic bag
      K.box('cloth', [0, 1.26, Z + 0.085], 0.3, 0.3, 0.15);
      K.box('armor', [0, 1.42, Z + 0.085], 0.28, 0.035, 0.16);
      K.box('trim', [0, 1.27, Z + 0.164], 0.17, 0.17, 0.008);
      K.box('team', [0, 1.27, Z + 0.17], 0.13, 0.04, 0.008);
      K.box('team', [0, 1.27, Z + 0.17], 0.04, 0.13, 0.008);
      K.torus('trim', [0, 1.445, Z + 0.085], 0.05, 0.007, { rs: 4, ts: 12, arc: PI, r: [0, 0, 0] });
      K.box('suit', [0.15, 1.4, Z + 0.02], 0.03, 0.06, 0.03, { m: true });
      break;
    }
    default: { // Sniper-rifle case, slung diagonally
      const a = 0.38, ca = Math.cos(a), sa = Math.sin(a);
      const at = (t, dz = 0) => [0.03 - sa * t, 1.2 + ca * t, Z + 0.05 + dz];
      K.box('trim', at(0), 0.1, 0.8, 0.075, { r: [0, 0, a] });
      for (const t of [-0.24, 0.0, 0.24]) K.box('suit', at(t, 0.0), 0.108, 0.032, 0.083, { r: [0, 0, a] });
      for (const t of [-0.12, 0.12]) K.box('armor', at(t, 0.04), 0.03, 0.022, 0.01, { r: [0, 0, a] });
      K.box('cloth', at(0.4), 0.1, 0.02, 0.075, { r: [0, 0, a] });
      K.box('cloth', at(-0.4), 0.1, 0.02, 0.075, { r: [0, 0, a] });
      break;
    }
  }
}

// ---------------------------------------------------------------- assemble
function makeMaterials(L, teamColor, textures) {
  // [metalness, roughness] per uniform finish: cloth for the camos, a little sheen on the gold trim
  const MAT_PARAMS = [[0.1, 0.8], [0.05, 0.9], [0.05, 0.9], [0.1, 0.85], [0.15, 0.7], [0.05, 0.9], [0.8, 0.35], [0.1, 0.85]];
  const mp = MAT_PARAMS[L.mat];
  const armorParams = { color: textures ? 0xffffff : L.c1, metalness: mp[0], roughness: mp[1] };
  if (textures) armorParams.map = textures.map;
  const armor = new THREE.MeshStandardMaterial(armorParams);
  const clothParams = { color: textures ? 0xffffff : L.c1, metalness: Math.min(mp[0], 0.15), roughness: Math.max(0.8, mp[1]), side: THREE.DoubleSide };
  if (textures) clothParams.map = textures.map;
  return {
    armor,
    cloth: new THREE.MeshStandardMaterial(clothParams),
    suit: new THREE.MeshStandardMaterial({ color: L.c2, metalness: 0.05, roughness: 0.9, side: THREE.DoubleSide }),
    trim: new THREE.MeshStandardMaterial({ color: 0x2a2e34, metalness: 0.7, roughness: 0.4 }),
    skin: new THREE.MeshStandardMaterial({ color: 0xb5a695, metalness: 0, roughness: 0.8 }),
    glow: new THREE.MeshBasicMaterial({ color: L.glow }),
    team: new THREE.MeshBasicMaterial({ color: Number.isFinite(teamColor) ? teamColor : 0xffffff }),
  };
}

/** Shoulder options that ride on the upper arms (plates, tabs, patches); the others stay on the chest. */
const SHOULDER_ON_ARM = [1, 3, 5];
const SLOT_ORDER = ['armor', 'cloth', 'suit', 'trim', 'glow', 'team', 'skin'];

/** Build the soldier. `look` as returned by sanitizeLook; `teamColor` is 0xrrggbb. */
export function buildCharacter(look, teamColor) {
  const L = normLook(look);
  const st = STYLES[L.model];
  const K = new Kit();
  buildBody(K, L, st);
  buildHelm(K, L, st, true);
  buildShoulders(K, L, st);
  buildBack(K, L, st);

  const mats = makeMaterials(L, teamColor, getTextures(L));
  const group = new THREE.Group();
  group.name = 'character';
  group.userData.lookKey = lookKey(L);
  for (const slot of SLOT_ORDER) {
    const list = K.lists[slot];
    if (!list || !list.length) { mats[slot].dispose(); continue; }
    const mesh = new THREE.Mesh(mergeGeometries(list), mats[slot]);
    mesh.name = slot === 'armor' ? 'armor' : slot;
    mesh.castShadow = true;
    group.add(mesh);
  }
  return group;
}

/**
 * The helm, shoulders and back item of a look as three separate groups (character space: feet at the origin, facing -Z), built on the
 * Striker's proportions whatever the model, for dressing the rigged bodies (rigdress.js). Materials are shared between the groups.
 */
export const shoulderOnArm = (i) => SHOULDER_ON_ARM.includes(i);
export function buildCosmeticParts(look, teamColor) {
  const L = normLook(look);
  const st = STYLES.striker;
  const mats = makeMaterials(L, teamColor, getTextures(L));
  const out = { mats };
  const jobs = [['helm', buildHelm, 0], ['shoulders', buildShoulders, 0], ['back', buildBack, 0], ['armNeg', buildShoulders, -1], ['armPos', buildShoulders, 1]];
  for (const [name, fn, only] of jobs) {
    if ((name === 'armNeg' || name === 'armPos') && !SHOULDER_ON_ARM.includes(L.shoulder)) continue;
    const K = new Kit();
    K.only = only;
    fn(K, L, st);
    const g = new THREE.Group();
    g.name = `cosmetic:${name}`;
    for (const slot of SLOT_ORDER) {
      const list = K.lists[slot];
      if (!list || !list.length) continue;
      const mesh = new THREE.Mesh(mergeGeometries(list), mats[slot]);
      mesh.castShadow = true;
      g.add(mesh);
    }
    out[name] = g;
  }
  return out;
}

/** Dispose geometries and materials made by buildCharacter (cached textures are shared and kept). */
export function disposeCharacter(group) {
  if (!group || !group.traverse) return;
  group.traverse((o) => {
    if (!o.isMesh) return;
    if (o.geometry) o.geometry.dispose();
    const ms = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of ms) if (m && m.dispose) m.dispose();
  });
}
