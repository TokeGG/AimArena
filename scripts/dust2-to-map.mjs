#!/usr/bin/env node
// Derive the free-for-all Dust2 map from the Dust2 model: footprint, floors, ramps and cover as the map editor's own pieces.
//   node scripts/dust2-to-map.mjs <de_dust2.glb> [out.js] [preview.png]
// What it does (all on a 0.5 m grid, the model scaled to the game's metres):
//   1. rasterise every near-horizontal triangle into 16-unit cells and flood-fill the floors that connect (a step of at most 24 units),
//      which drops roofs, ceilings and the sky-box scenery and keeps the places a player can stand;
//   2. every floor is put on one of three levels (low ground, the main level, the high level); the ground stays the arena floor, the
//      other two become raised decks, joined by ramps that are given a walkable slope (the heights are relaxed along rows and columns);
//   3. whatever is not floor becomes wall (as tall as the level next to it needs), small isolated tops next to a floor become crates;
//   4. cells are merged into as few rectangles as possible and written as the compact piece list maps.js reads.
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const [src, out = 'dust2data.js', previewPath] = process.argv.slice(2);
if (!src) { console.error('usage: node scripts/dust2-to-map.mjs <de_dust2.glb> [out.js] [preview.png]'); process.exit(1); }

// ------------------------------------------------------------------ the model
const buf = readFileSync(src);
let off = 12, json = null, bin = null;
while (off < buf.length) {
  const len = buf.readUInt32LE(off), type = buf.readUInt32LE(off + 4), d = buf.subarray(off + 8, off + 8 + len);
  if (type === 0x4e4f534a) json = JSON.parse(d.toString()); else if (type === 0x004e4942) bin = d;
  off += 8 + len;
}
const acc = (i) => {
  const a = json.accessors[i], bv = json.bufferViews[a.bufferView], n = { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type];
  const o0 = (bv.byteOffset || 0) + (a.byteOffset || 0), sz = { 5126: 4, 5125: 4, 5123: 2, 5121: 1 }[a.componentType], stride = bv.byteStride || n * sz, r = [];
  for (let k = 0; k < a.count; k++) for (let j = 0; j < n; j++) {
    const p = o0 + k * stride + j * sz;
    r.push(a.componentType === 5126 ? bin.readFloatLE(p) : a.componentType === 5125 ? bin.readUInt32LE(p) : a.componentType === 5123 ? bin.readUInt16LE(p) : bin[p]);
  }
  return r;
};
const tris = []; // raw model units: x east, y up, z south (the top of the radar is -z)
for (const node of json.nodes) {
  if (node.mesh === undefined) continue;
  for (const pr of json.meshes[node.mesh].primitives) {
    const P = acc(pr.attributes.POSITION), I = pr.indices !== undefined ? acc(pr.indices) : [...Array(P.length / 3).keys()];
    for (let t = 0; t < I.length; t += 3) tris.push([0, 1, 2].map((k) => [P[I[t + k] * 3], P[I[t + k] * 3 + 1], P[I[t + k] * 3 + 2]]));
  }
}

// ------------------------------------------------------------------ 1. floors
const RC = 16, X0 = -2560, Z0 = -1536, RW = Math.ceil(4480 / RC) + 1, RH = Math.ceil(5312 / RC) + 1;
const layers = Array.from({ length: RH * RW }, () => new Set());
for (const [a, b, c] of tris) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const ny = uz * vx - ux * vz, nx = uy * vz - uz * vy, nz = ux * vy - uy * vx, nl = Math.hypot(nx, ny, nz);
  if (nl < 1e-6 || Math.abs(ny) / nl < 0.6) continue;
  const xs = [a[0], b[0], c[0]], zs = [a[2], b[2], c[2]];
  const ix0 = Math.max(0, Math.floor((Math.min(...xs) - X0) / RC)), ix1 = Math.min(RW - 1, Math.floor((Math.max(...xs) - X0) / RC));
  const iz0 = Math.max(0, Math.floor((Math.min(...zs) - Z0) / RC)), iz1 = Math.min(RH - 1, Math.floor((Math.max(...zs) - Z0) / RC));
  const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
  if (Math.abs(d) < 1e-9) continue;
  for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
    const px = X0 + (ix + 0.5) * RC, pz = Z0 + (iz + 0.5) * RC;
    const A = ((b[2] - c[2]) * (px - c[0]) + (c[0] - b[0]) * (pz - c[2])) / d, B = ((c[2] - a[2]) * (px - c[0]) + (a[0] - c[0]) * (pz - c[2])) / d, C = 1 - A - B;
    if (A < -0.02 || B < -0.02 || C < -0.02) continue;
    layers[iz * RW + ix].add(Math.round((A * a[1] + B * b[1] + C * c[1]) / 8) * 8);
  }
}
// flood the (cell, height) nodes: neighbours join when their heights are within 24 units
const comp = new Map(), compNodes = [];
const key = (iz, ix, h) => (iz * RW + ix) * 4096 + (h + 2048);
for (let iz = 0; iz < RH; iz++) for (let ix = 0; ix < RW; ix++) for (const h of layers[iz * RW + ix]) {
  if (comp.has(key(iz, ix, h))) continue;
  const id = compNodes.length, list = [[iz, ix, h]], q = [[iz, ix, h]];
  comp.set(key(iz, ix, h), id);
  while (q.length) {
    const [a, b, hh] = q.pop();
    for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a2 = a + da, b2 = b + db;
      if (a2 < 0 || b2 < 0 || a2 >= RH || b2 >= RW) continue;
      for (const h2 of layers[a2 * RW + b2]) if (Math.abs(h2 - hh) <= 24 && !comp.has(key(a2, b2, h2))) { comp.set(key(a2, b2, h2), id); q.push([a2, b2, h2]); list.push([a2, b2, h2]); }
    }
  }
  compNodes.push(list);
}
const biggest = compNodes.reduce((m, l, i) => (l.length > compNodes[m].length ? i : m), 0);
const bb = (list) => list.reduce((r, [a, b]) => [Math.min(r[0], a), Math.max(r[1], a), Math.min(r[2], b), Math.max(r[3], b)], [1e9, -1e9, 1e9, -1e9]);
const mainBox = bb(compNodes[biggest]);
const keep = new Set(), small = new Set();
compNodes.forEach((list, i) => {
  const [a0, a1, b0, b1] = bb(list), ca = (a0 + a1) / 2, cb = (b0 + b1) / 2, lo = Math.min(...list.map((n) => n[2]));
  const inside = ca >= mainBox[0] && ca <= mainBox[1] && cb >= mainBox[2] && cb <= mainBox[3];
  if (i === biggest || (list.length >= 100 && lo >= -260 && inside)) keep.add(i); else if (inside && list.length < 100) small.add(i); // outside scenery is left out
});
const floorH = new Float32Array(RH * RW).fill(NaN); // lowest kept floor of each raster cell (model units)
for (const [k, id] of comp) {
  if (!keep.has(id)) continue;
  const c = Math.floor(k / 4096), h = (k % 4096) - 2048;
  if (!(floorH[c] <= h)) floorH[c] = h;
}
const topH = new Float32Array(RH * RW).fill(NaN); // tops of small things (crates) that are not floor
for (const [k, id] of comp) {
  if (!small.has(id)) continue;
  const c = Math.floor(k / 4096), h = (k % 4096) - 2048;
  if (!(topH[c] >= h)) topH[c] = h;
}

// ------------------------------------------------------------------ 2. the game grid
const S = Number(process.env.DUST_SCALE) || 0.026; // metres per model unit (the real map is about 0.0254)
const CELL = 0.5;
let ix0 = 1e9, ix1 = -1, iz0 = 1e9, iz1 = -1;
for (let iz = 0; iz < RH; iz++) for (let ix = 0; ix < RW; ix++) if (!Number.isNaN(floorH[iz * RW + ix])) { ix0 = Math.min(ix0, ix); ix1 = Math.max(ix1, ix); iz0 = Math.min(iz0, iz); iz1 = Math.max(iz1, iz); }
const cxu = X0 + ((ix0 + ix1 + 1) / 2) * RC, czu = Z0 + ((iz0 + iz1 + 1) / 2) * RC; // model units of the middle of the footprint
const wm = (ix1 - ix0 + 1) * RC * S, hm = (iz1 - iz0 + 1) * RC * S;
const MARGIN = 4;
const HALF = Math.ceil(Math.max(wm, hm) / 2 + MARGIN); // arena half-extent in metres
const N = HALF * 2 / CELL; // cells per side
const toRaster = (gi, gj) => { // game cell -> raster cell index (or -1)
  const x = (-HALF + (gi + 0.5) * CELL) / S + cxu, z = (-HALF + (gj + 0.5) * CELL) / S + czu;
  const rx = Math.floor((x - X0) / RC), rz = Math.floor((z - Z0) / RC);
  return rx < 0 || rz < 0 || rx >= RW || rz >= RH ? -1 : rz * RW + rx;
};
const open = new Uint8Array(N * N), floorU = new Float32Array(N * N), crate = new Float32Array(N * N); // crate: top above the floor next to it, in metres
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const r = toRaster(i, j);
  if (r < 0) continue;
  if (!Number.isNaN(floorH[r])) { open[j * N + i] = 1; floorU[j * N + i] = floorH[r]; }
}
// close one-cell nicks and drop one-cell specks of floor
const at = (a, i, j) => (i < 0 || j < 0 || i >= N || j >= N ? 0 : a[j * N + i]);
for (let pass = 0; pass < 2; pass++) {
  const next = open.slice();
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const n4 = at(open, i - 1, j) + at(open, i + 1, j) + at(open, i, j - 1) + at(open, i, j + 1);
    if (!open[j * N + i] && n4 >= 3) { next[j * N + i] = 1; floorU[j * N + i] = Math.min(...[[-1, 0], [1, 0], [0, -1], [0, 1]].filter(([a, b]) => at(open, i + a, j + b)).map(([a, b]) => floorU[(j + b) * N + i + a])); }
    if (open[j * N + i] && n4 <= 1) next[j * N + i] = 0;
  }
  open.set(next);
}
// crates: a small top beside a floor, between 0.3 m and 4 m above it
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  if (open[j * N + i]) continue;
  const r = toRaster(i, j);
  if (r < 0 || Number.isNaN(topH[r])) continue;
  let f = NaN;
  for (let dj = -3; dj <= 3 && Number.isNaN(f); dj++) for (let di = -3; di <= 3; di++) if (at(open, i + di, j + dj)) { f = floorU[(j + dj) * N + i + di]; break; }
  if (Number.isNaN(f)) continue;
  const hgt = (topH[r] - f) * S;
  if (hgt >= 0.3 && hgt <= 4) crate[j * N + i] = hgt;
}

// ------------------------------------------------------------------ 3. levels and slopes
const LEVEL = [0, 2.6, 5.2]; // metres of the three levels
const level = (u) => (u <= -90 ? 0 : u <= 60 ? 1 : 2);
const g = new Float32Array(N * N);
for (let c = 0; c < N * N; c++) if (open[c]) g[c] = LEVEL[level(floorU[c])];
const SLOPE = 0.2; // rise per 0.5 m cell (a slope of 0.4)
// relax: no neighbouring floor cells differ by more than a walkable slope (the higher one comes down), along rows and columns separately
// so every slope is a plain ramp; then a joint pass removes any remaining step
const relax1d = (a, horizontal) => {
  const out = a.slice();
  for (let u = 0; u < N; u++) {
    const idx = (k) => (horizontal ? u * N + k : k * N + u);
    for (const dir of [1, -1]) {
      for (let k = dir > 0 ? 1 : N - 2; k >= 0 && k < N; k += dir) {
        const c = idx(k), p = idx(k - dir);
        if (open[c] && open[p] && out[c] > out[p] + SLOPE) out[c] = out[p] + SLOPE;
      }
    }
  }
  return out;
};
const gx = relax1d(g, true), gz = relax1d(g, false);
const g2 = new Float32Array(N * N);
for (let c = 0; c < N * N; c++) g2[c] = open[c] ? Math.min(gx[c], gz[c]) : 0;
for (let it = 0; it < 80; it++) {
  let changed = false;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const c = j * N + i;
    if (!open[c]) continue;
    for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      if (!at(open, i + a, j + b)) continue;
      const nb = g2[(j + b) * N + i + a] + SLOPE;
      if (g2[c] > nb + 1e-6) { g2[c] = nb; changed = true; }
    }
  }
  if (!changed) break;
}
for (let c = 0; c < N * N; c++) if (open[c]) g2[c] = Math.round(g2[c] * 40) / 40;

// ------------------------------------------------------------------ 4. pieces
const pieces = []; // { minX, maxX, minZ, maxZ, h, kind, y0?, ramp? } in metres
const X = (i) => +(-HALF + i * CELL).toFixed(2);
// the slope of every raised cell: along x, along z, or flat
const kindOf = new Uint8Array(N * N); // 0 none, 1 flat, 2 slopes along x, 3 slopes along z
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const c = j * N + i;
  if (!open[c] || g2[c] < 0.04) continue;
  const gxn = (at(open, i + 1, j) ? g2[c + 1] : g2[c]) - (at(open, i - 1, j) ? g2[c - 1] : g2[c]);
  const gzn = (at(open, i, j + 1) ? g2[c + N] : g2[c]) - (at(open, i, j - 1) ? g2[c - N] : g2[c]);
  kindOf[c] = Math.abs(gxn) < 1e-3 && Math.abs(gzn) < 1e-3 ? 1 : Math.abs(gxn) >= Math.abs(gzn) ? 2 : 3;
}
// runs along a line of cells (rows for x, columns for z): cut where the slope changes; same-extent runs on neighbouring lines are merged
const lineRuns = (alongX, want) => {
  const groups = new Map();
  for (let u = 0; u < N; u++) {
    let v = 0;
    while (v < N) {
      const c = alongX ? u * N + v : v * N + u;
      if (kindOf[c] !== want) { v++; continue; }
      let k = v, d = null;
      while (k + 1 < N) {
        const c2 = alongX ? u * N + k + 1 : (k + 1) * N + u;
        if (kindOf[c2] !== want) break;
        const dd = Math.round((g2[c2] - g2[alongX ? u * N + k : k * N + u]) * 1000) / 1000;
        if (d === null) d = dd; else if (Math.abs(dd - d) > 0.004) break;
        k++;
      }
      if (k === v) d = 0;
      // a flat run of slope cells is a flat piece; a sloping one is a ramp
      const sig = `${v}|${k}|${g2[c].toFixed(3)}|${d.toFixed(3)}`;
      if (!groups.has(sig)) groups.set(sig, []);
      groups.get(sig).push({ u, v0: v, v1: k, a: g2[c], d });
      v = k + 1;
    }
  }
  const res = [];
  for (const list of groups.values()) {
    list.sort((p, q) => p.u - q.u);
    let st = 0;
    for (let n = 1; n <= list.length; n++) {
      if (n < list.length && list[n].u === list[n - 1].u + 1) continue;
      res.push({ ...list[st], u1: list[n - 1].u });
      st = n;
    }
  }
  return res;
};
const addRamp = (r, alongX) => {
  const x0 = X(alongX ? r.v0 : r.u), x1 = X(alongX ? r.v1 + 1 : r.u1 + 1), z0 = X(alongX ? r.u : r.v0), z1 = X(alongX ? r.u1 + 1 : r.v1 + 1);
  const lo = r.a - r.d / 2, hi = r.a + r.d * (r.v1 - r.v0) + r.d / 2, top = Math.max(lo, hi), bot = Math.min(lo, hi);
  const h = +Math.max(top, 0.4).toFixed(2), y0 = +Math.max(0, Math.min(bot, h - 0.31)).toFixed(2);
  const dir = alongX ? (r.d >= 0 ? 'px' : 'nx') : (r.d >= 0 ? 'pz' : 'nz');
  pieces.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, h, y0, kind: 'ramp', ramp: dir });
};
for (const r of lineRuns(true, 2)) addRamp(r, true);
for (const r of lineRuns(false, 3)) addRamp(r, false);
// flat decks: maximal rectangles of one height
{
  const done = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const c = j * N + i;
    if (kindOf[c] !== 1 || done[c]) continue;
    const hh = g2[c], same = (cc) => kindOf[cc] === 1 && !done[cc] && Math.abs(g2[cc] - hh) < 0.004;
    let w = 1; while (i + w < N && same(j * N + i + w)) w++;
    let h = 1; grow: while (j + h < N) { for (let k = 0; k < w; k++) if (!same((j + h) * N + i + k)) break grow; h++; }
    for (let b = 0; b < h; b++) for (let a = 0; a < w; a++) done[(j + b) * N + i + a] = 1;
    if (hh >= 2.4) pieces.push({ minX: X(i), maxX: X(i + w), minZ: X(j), maxZ: X(j + h), h: +hh.toFixed(2), y0: 2.2, kind: 'walkway' });
    else pieces.push({ minX: X(i), maxX: X(i + w), minZ: X(j), maxZ: X(j + h), h: +Math.max(hh, 0.4).toFixed(2), y0: +Math.max(0, hh - 0.31).toFixed(2), kind: 'ramp', ramp: 'px' });
  }
}
// heights of walls and crates
const reach = 6; // the wall height follows the floors within this many cells (3 m)
const wallLevel = new Uint8Array(N * N); // 0 none, otherwise the wall height class (1..3)
const crateOf = new Int16Array(N * N); // crate height in 0.5 m steps
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const c = j * N + i;
  if (open[c]) continue;
  let best = -1, near = false;
  for (let dj = -reach; dj <= reach; dj++) for (let di = -reach; di <= reach; di++) {
    if (at(open, i + di, j + dj)) { near = true; best = Math.max(best, level(floorU[(j + dj) * N + i + di])); }
  }
  if (!near) { wallLevel[c] = 1; continue; } // deep inside the walls: filled so nothing is hollow (one big block, however far it reaches)
  if (crate[c] > 0) {
    // a crate stands on the floor beside it
    let f = 0;
    for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) if (at(open, i + di, j + dj)) f = Math.max(f, g2[(j + dj) * N + i + di]);
    crateOf[c] = Math.max(1, Math.round(crate[c] * 2)) + Math.round(f * 2);
    continue;
  }
  wallLevel[c] = best + 1;
}
const WALL_H = [0, 4.2, 6.8, 9.4];
// merge equal cells into rectangles
function rects(label) {
  const done = new Uint8Array(N * N), res = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const c = j * N + i, v = label(c);
    if (!v || done[c]) continue;
    let w = 1;
    while (i + w < N && label(j * N + i + w) === v && !done[j * N + i + w]) w++;
    let h = 1;
    grow: while (j + h < N) {
      for (let k = 0; k < w; k++) if (label((j + h) * N + i + k) !== v || done[(j + h) * N + i + k]) break grow;
      h++;
    }
    for (let b = 0; b < h; b++) for (let a = 0; a < w; a++) done[(j + b) * N + i + a] = 1;
    res.push({ i, j, w, h, v });
  }
  return res;
}
for (const r of rects((c) => wallLevel[c])) pieces.push({ minX: X(r.i), maxX: X(r.i + r.w), minZ: X(r.j), maxZ: X(r.j + r.h), h: WALL_H[r.v], kind: 'cover', wall: 1 });
for (const r of rects((c) => crateOf[c])) {
  const h = r.v / 2;
  pieces.push({ minX: X(r.i), maxX: X(r.i + r.w), minZ: X(r.j), maxZ: X(r.j + r.h), h, kind: h < 2 ? 'low' : 'cover', crate: 1 });
}

// ------------------------------------------------------------------ spawns: spread over the floor, level or not
const solidAt = new Uint8Array(N * N);
for (let c = 0; c < N * N; c++) solidAt[c] = open[c] ? 0 : 1;
// distance (cells) to the nearest non-floor cell
const clear = new Float32Array(N * N).fill(99);
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  if (solidAt[j * N + i]) { clear[j * N + i] = 0; continue; }
  for (let r = 1; r <= 8; r++) {
    let hit = false;
    for (let dj = -r; dj <= r && !hit; dj++) for (let di = -r; di <= r; di++) if (Math.max(Math.abs(di), Math.abs(dj)) === r && (at(solidAt, i + di, j + dj) || i + di < 0 || j + dj < 0 || i + di >= N || j + dj >= N)) { hit = true; break; }
    if (hit) { clear[j * N + i] = r; break; }
  }
}
const cands = [];
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (clear[j * N + i] >= 5 && open[j * N + i] && (g2[j * N + i] < 0.1 || Math.abs(g2[j * N + i] - LEVEL[1]) < 0.05 || Math.abs(g2[j * N + i] - LEVEL[2]) < 0.05)) cands.push({ x: -HALF + (i + 0.5) * CELL, z: -HALF + (j + 0.5) * CELL });
const spawns = [];
const seedP = cands.reduce((m, p) => (p.x + p.z > m.x + m.z ? p : m), cands[0]);
spawns.push(seedP);
while (spawns.length < 20) {
  let best = null, bd = 0;
  for (const p of cands) { const d = Math.min(...spawns.map((s) => Math.hypot(s.x - p.x, s.z - p.z))); if (d > bd) { bd = d; best = p; } }
  if (!best || bd < 14) break;
  spawns.push(best);
}

// ------------------------------------------------------------------ write
const code = { cover: 0, low: 1, ramp: 2, walkway: 3 };
const rows = pieces.map((p) => [p.minX, p.maxX, p.minZ, p.maxZ, p.h, code[p.kind], p.kind === 'ramp' ? ['px', 'nx', 'pz', 'nz'].indexOf(p.ramp) : 0, p.y0 || 0].join(','));
const outText = `// Generated by scripts/dust2-to-map.mjs from the Dust2 model (scale ${S} m per model unit). Do not edit by hand: change the map in the editor.
// Each piece: minX,maxX,minZ,maxZ,h,kind (0 cover, 1 low, 2 ramp, 3 walkway),ramp (0 px, 1 nx, 2 pz, 3 nz),y0
export const DUST2_SIZE = ${HALF};
export const DUST2_SPAWNS = ${JSON.stringify(spawns.map((p) => ({ x: +p.x.toFixed(2), z: +p.z.toFixed(2) })))};
export const DUST2_PIECES = \`${rows.join('\n')}\`;
`;
writeFileSync(out, outText);
console.log(`half ${HALF} m, ${pieces.length} pieces (${pieces.filter((p) => p.wall).length} wall, ${pieces.filter((p) => p.crate).length} crate, ${pieces.filter((p) => p.kind === 'ramp').length} ramp, ${pieces.filter((p) => p.kind === 'walkway').length} deck), ${spawns.length} spawns, ${(outText.length / 1024).toFixed(0)} KB`);

// ------------------------------------------------------------------ preview
if (previewPath) {
  const SC = 4, W = N * SC, img = Buffer.alloc(W * W * 3);
  const put = (x, y, r, gg, b) => { const o = (y * W + x) * 3; img[o] = r; img[o + 1] = gg; img[o + 2] = b; };
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) put(x, y, 20, 20, 24);
  const px = (m) => Math.round((m + HALF) / CELL * SC);
  for (const p of [...pieces].sort((a, b) => (a.y0 || 0) + (a.wall ? -9 : 0) - ((b.y0 || 0) + (b.wall ? -9 : 0)))) {
    let col;
    if (p.wall) col = [70, 62, 56]; else if (p.crate) col = [200, 150, 60]; else if (p.skirt) col = [90, 40, 40]; else if (p.kind === 'ramp') { const t = Math.min(1, p.h / 5.5); col = [60 + 160 * t, 200 - 80 * t, 90]; } else col = [100 + 30 * (p.h > 4 ? 1 : 0), 170, 230];
    for (let y = px(p.minZ); y < px(p.maxZ); y++) for (let x = px(p.minX); x < px(p.maxX); x++) put(x, y, ...col);
  }
  for (const s of spawns) for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) put(px(s.x) + x, px(s.z) + y, 255, 40, 40);
  const raw = Buffer.alloc((W * 3 + 1) * W);
  for (let y = 0; y < W; y++) { raw[y * (W * 3 + 1)] = 0; img.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3); }
  const crc = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return (b) => { let c = 0xffffffff; for (const v of b) c = t[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }; })();
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(W, 4); ihdr[8] = 8; ihdr[9] = 2;
  writeFileSync(previewPath, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
