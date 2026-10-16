// Turns a 3D model of a map (the triangles of a .glb) into a playable, editable Aim Arena map: collision pieces (floors with real slopes,
// walls, crates, bridges, ceilings, windows), spawn points and a report of how well the pieces agree with the model.
// It is the general form of what scripts/dust2-build.mjs and scripts/dust2-verify.mjs did by hand for Dust 2 (see those for the story).
// Pure JavaScript with no browser or Node features, so it runs in a Web Worker (mapconv-worker.js), in the page and in the tests.
//
//   prepareModel(scene, opts)            orient, scale and squash the triangles into game metres            -> model
//   analyse(model, grid)                 per grid cell: surfaces, floors, thin walls (the slow part)         -> A
//   findFloorRegions(A)                  the connected areas a player can walk (for choosing the seed)       -> regions
//   convert(model, A, opts, progress)    pieces, spawns, report                                              -> result
//   autoConvert(scene, opts, progress)   all of the above, coarsening the grid until the pieces fit the cap
//
// Coordinates: x east, y up, z south (as the game), metres. A grid of square cells covers -size..size on x and z; each cell is one column.
import { cleanWallPiece, MAX_PIECES, MAX_PIECE_H, packWalls } from './maps.js';

export const MIN_SIZE = 16, MAX_SIZE = 100; // arena half-extent, whole metres (the bots' navigation grid is 1 m cells)
export const PIECE_BUDGET = MAX_PIECES - 400; // leave room to edit
export const HEAD = 1.83; // free height a player needs (a body is 1.8 m)
export const STEP = 0.5; // the biggest step between neighbouring floor cells that is still walked (the game steps 0.45 m, stairs get a little more)
export const WALK_NY = 0.69; // steepest walkable surface (a rise of 1 per 1 run)
export const THIN = 0.28; // a triangle narrower than this is an edge of something, not a surface to stand under or on
const SLICE = 0.2, SLICES = 100; // window scan: slices of 0.2 m
const MAX_H = MAX_PIECE_H;

// ------------------------------------------------------------------ the model in game metres

/** How the file's own axes map to the game's: `up` says which way is up. */
export const UP_AXES = ['auto', 'y', '-y', 'z', '-z'];
const AXIS = { y: (x, y, z) => [x, y, z], '-y': (x, y, z) => [x, -y, -z], z: (x, y, z) => [x, z, -y], '-z': (x, y, z) => [x, -z, y] };
const YAW = [(x, z) => [x, z], (x, z) => [-z, x], (x, z) => [-x, -z], (x, z) => [z, -x]];

function bboxOf(prims, f) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of prims) {
    const used = new Uint8Array(p.pos.length / 3);
    for (const i of p.idx) used[i] = 1;
    for (let i = 0; i < used.length; i++) {
      if (!used[i]) continue;
      const q = f(p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]);
      for (let a = 0; a < 3; a++) { if (q[a] < lo[a]) lo[a] = q[a]; if (q[a] > hi[a]) hi[a] = q[a]; }
    }
  }
  return { lo, hi };
}
/** Which axis is up: the one the model is flattest along, the side that has more floor-like (up-facing) surface. */
export function guessUp(scene) {
  const { lo, hi } = bboxOf(scene.prims, (x, y, z) => [x, y, z]);
  const ext = [0, 1, 2].map((a) => hi[a] - lo[a]);
  const axis = ext[1] <= ext[0] * 1.15 && ext[1] <= ext[2] * 1.15 ? 1 : ext[2] < ext[0] && ext[2] < ext[1] ? 2 : ext[0] < ext[1] && ext[0] < ext[2] ? 0 : 1;
  if (axis === 0) return 'y'; // (a model lying on its side: nothing sensible to guess)
  let up = 0, down = 0;
  for (const p of scene.prims) for (let t = 0; t < p.idx.length; t += 3) {
    const a = p.idx[t] * 3, b = p.idx[t + 1] * 3, c = p.idx[t + 2] * 3;
    const ux = p.pos[b] - p.pos[a], uy = p.pos[b + 1] - p.pos[a + 1], uz = p.pos[b + 2] - p.pos[a + 2], vx = p.pos[c] - p.pos[a], vy = p.pos[c + 1] - p.pos[a + 1], vz = p.pos[c + 2] - p.pos[a + 2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx][axis];
    if (n > 0) up += n; else down -= n;
  }
  return axis === 1 ? (up >= down ? 'y' : '-y') : (up >= down ? 'z' : '-z');
}

/**
 * Orient, scale and squash a scene (from extractScene) into game metres, centred on x and z.
 * opts: up ('auto' | 'y' | '-y' | 'z' | '-z'), yaw (0 | 90 | 180 | 270), upm (model units per metre) or fitSize (arena half-extent to fill),
 * squash (vertical scale, 0.4 .. 1), flip (reverse the faces: a model that is inside out), mats ({ [materialIndex]: 'solid' | 'decor' | 'hide' }).
 * Returns { tris, n, lo, hi, upm, up, size, outside } where tris holds, per triangle, nine coordinates, a unit normal with its area and flags.
 */
export function prepareModel(scene, opts = {}) {
  const up = opts.up && opts.up !== 'auto' && AXIS[opts.up] ? opts.up : guessUp(scene);
  const yaw = YAW[((Math.round((opts.yaw || 0) / 90) % 4) + 4) % 4], orient = AXIS[up];
  const f = (x, y, z) => { const [a, b, c] = orient(x, y, z); const [d, e] = yaw(a, c); return [d, b, e]; };
  const { lo: l0, hi: h0 } = bboxOf(scene.prims, f);
  const span = Math.max(h0[0] - l0[0], h0[2] - l0[2], 1e-9);
  const size = Math.round(Math.min(MAX_SIZE, Math.max(MIN_SIZE, opts.size || 40)));
  const upm = Number(opts.upm) > 0 ? Number(opts.upm) : span / Math.max(4, 2 * (opts.fitSize || size) - 4);
  const sq = Math.min(1, Math.max(0.4, Number(opts.squash) || 1)), k = 1 / upm;
  const cx = (h0[0] + l0[0]) / 2, cz = (h0[2] + l0[2]) / 2;
  let count = 0;
  for (const p of scene.prims) count += p.idx.length / 3;
  const P = new Float32Array(count * 9), NR = new Float32Array(count * 4), MAT = new Int16Array(count), FLAG = new Uint8Array(count);
  let n = 0, outside = 0;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const mats = opts.mats || {};
  for (const p of scene.prims) {
    const kind = mats[p.mat] || 'solid';
    if (kind === 'hide') continue;
    const g = new Float32Array(p.pos.length);
    for (let i = 0; i < g.length; i += 3) { const q = f(p.pos[i], p.pos[i + 1], p.pos[i + 2]); g[i] = (q[0] - cx) * k; g[i + 1] = q[1] * k * sq; g[i + 2] = (q[2] - cz) * k; }
    for (let t = 0; t < p.idx.length; t += 3) {
      let a = p.idx[t] * 3, b = p.idx[t + 1] * 3, c = p.idx[t + 2] * 3;
      if (opts.flip) { const s = b; b = c; c = s; }
      const o = n * 9;
      for (let q = 0; q < 3; q++) { const i = [a, b, c][q]; P[o + q * 3] = g[i]; P[o + q * 3 + 1] = g[i + 1]; P[o + q * 3 + 2] = g[i + 2]; }
      const ux = P[o + 3] - P[o], uy = P[o + 4] - P[o + 1], uz = P[o + 5] - P[o + 2], vx = P[o + 6] - P[o], vy = P[o + 7] - P[o + 1], vz = P[o + 8] - P[o + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz);
      if (!(l > 1e-9)) continue;
      NR[n * 4] = nx / l; NR[n * 4 + 1] = ny / l; NR[n * 4 + 2] = nz / l; NR[n * 4 + 3] = l / 2;
      MAT[n] = p.mat; FLAG[n] = kind === 'decor' ? 1 : 0;
      for (let q = 0; q < 3; q++) {
        const x = P[o + q * 3], y = P[o + q * 3 + 1], z = P[o + q * 3 + 2];
        if (x < lo[0]) lo[0] = x; if (y < lo[1]) lo[1] = y; if (z < lo[2]) lo[2] = z;
        if (x > hi[0]) hi[0] = x; if (y > hi[1]) hi[1] = y; if (z > hi[2]) hi[2] = z;
      }
      if (Math.abs(P[o]) > size || Math.abs(P[o + 2]) > size) outside++;
      n++;
    }
  }
  return { P, NR, MAT, FLAG, n, lo, hi, upm, up, size, sq, yaw: opts.yaw || 0, centre: [cx, cz], outside: n ? outside / n : 0, move: { f, cx, cz, k, sq } };
}

// ------------------------------------------------------------------ the grid

/** The grid for an arena of half-extent `size` with square cells of `cell` metres. */
export function makeGrid(size, cell) { const N = Math.round((2 * size) / cell); return { size, cell, N, NN: N * N, cps: 1 / cell }; }
/** The cell size for an arena: fine where it is affordable. `level` 0 is the finest. */
export function cellFor(size, level = 0) { const c = [0.25, 0.5, 1][Math.min(2, Math.max(0, level))]; return c; }
export function levelFor(size) { return (2 * size) / 0.25 <= 420 ? 0 : (2 * size) / 0.5 <= 420 ? 1 : 2; }

const gx = (G, i) => -G.size + (i + 0.5) * G.cell, gz = gx;
const cellOf = (G, x, z) => { const i = Math.floor((x + G.size) / G.cell), j = Math.floor((z + G.size) / G.cell); return i < 0 || j < 0 || i >= G.N || j >= G.N ? -1 : j * G.N + i; };

// ------------------------------------------------------------------ analysis: surfaces per column

/**
 * Per grid column: the surfaces a vertical line meets. Where the model is a hollow shell (only the faces next to open space are drawn, as in
 * a compiled map), going down a column the faces alternate between "top of something solid" (facing up) and "underside" (facing down); a
 * state machine over them gives the solid stretches of the column. Returns solids[c] = [{ b, t, ny }] from the top down (b may be -Infinity,
 * t may be Infinity), kept sparse (a Map) because most columns of a big arena are empty.
 */
function buildColumns(model, G, progress) {
  const { P, NR, FLAG, n } = model, { N, cell, size } = G;
  const count = new Int32Array(G.NN + 1);
  const each = (fn) => {
    for (let k = 0; k < n; k++) {
      if (FLAG[k] || Math.abs(NR[k * 4 + 1]) < 0.02) continue;
      const o = k * 9, ax = P[o], az = P[o + 2], bx = P[o + 3], bz = P[o + 5], cx = P[o + 6], cz = P[o + 8];
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(d) < 1e-12) continue;
      const ix0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) + size) / cell)), ix1 = Math.min(N - 1, Math.floor((Math.max(ax, bx, cx) + size) / cell));
      const iz0 = Math.max(0, Math.floor((Math.min(az, bz, cz) + size) / cell)), iz1 = Math.min(N - 1, Math.floor((Math.max(az, bz, cz) + size) / cell));
      let thin = null;
      for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
        const px = -size + (ix + 0.5) * cell, pz = -size + (iz + 0.5) * cell;
        const A = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / d, B = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / d, C = 1 - A - B;
        if (A < -1e-7 || B < -1e-7 || C < -1e-7) continue;
        if (thin === null) thin = thinTri(P, o, NR[k * 4 + 3]);
        fn(iz * N + ix, A * P[o + 1] + B * P[o + 4] + C * P[o + 7], NR[k * 4 + 1], thin);
      }
    }
  };
  each((c) => { count[c + 1]++; });
  for (let c = 0; c < G.NN; c++) count[c + 1] += count[c];
  const total = count[G.NN], HY = new Float32Array(total), HN = new Float32Array(total), HT = new Uint8Array(total), fill = count.slice(0, G.NN);
  each((c, y, ny, thin) => { const p = fill[c]++; HY[p] = y; HN[p] = ny; HT[p] = thin ? 1 : 0; });
  const solids = new Map();
  for (let c = 0; c < G.NN; c++) {
    if (count[c] === count[c + 1]) continue;
    const h = [];
    for (let p = count[c]; p < count[c + 1]; p++) h.push([HY[p], HN[p] > 0 ? 1 : -1, HN[p], HT[p] === 1]);
    solids.set(c, solidsOf(h));
  }
  return solids;
}
function thinTri(P, o, area) {
  let m = 0;
  for (const [i, j] of [[0, 1], [1, 2], [2, 0]]) m = Math.max(m, Math.hypot(P[o + i * 3] - P[o + j * 3], P[o + i * 3 + 1] - P[o + j * 3 + 1], P[o + i * 3 + 2] - P[o + j * 3 + 2]));
  return (2 * area) / m < THIN;
}
/** The state machine: air above; an up-facing face enters solid, a down-facing face leaves it (extra faces of the same kind are ignored). */
export function solidsOf(h) {
  // slivers (the top edge of a door, a rail) hanging above a real floor are not solid: no air gap or floor comes of them
  let lowest = Infinity; for (const q of h) if (!q[3] && q[1] > 0 && q[0] < lowest) lowest = q[0];
  const s = h.filter((q) => !q[3] || q[0] <= lowest + 1e-6).sort((p, q) => q[0] - p[0]);
  const out = [];
  let state = 0, top = 0, topNy = 1;
  for (const [y, f, ny] of s) {
    if (state === 0) {
      if (f > 0) { state = 1; top = y; topNy = ny; } else out.push({ b: y, t: Infinity, ny: 0 }); // an underside with nothing above it: solid up to the sky
    } else if (f < 0) { out.push({ b: y, t: top, ny: topNy }); state = 0; }
    else if (y > top - 1e-6) { top = Math.max(top, y); topNy = Math.max(topNy, ny); }
  }
  if (state === 1) out.push({ b: -Infinity, t: top, ny: topNy });
  return out;
}

/**
 * Faces that stand up (nearly vertical) cut the line between two neighbouring cell centres; that is what thin walls, fences and door frames
 * standing on a floor look like to the column scan (the floor runs on under them).
 */
class Walls {
  constructor(model, G) {
    const { P, NR, FLAG, n } = model;
    this.size = G.size; this.cell = 2; this.gn = Math.ceil((2 * G.size) / this.cell) + 1;
    this.segs = [];
    for (let k = 0; k < n; k++) {
      if (FLAG[k] || Math.abs(NR[k * 4 + 1]) > 0.25) continue;
      const o = k * 9, v = [0, 1, 2].map((q) => [P[o + q * 3], P[o + q * 3 + 1], P[o + q * 3 + 2]]);
      let best = 0, bi = 0, bj = 1;
      for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) { const l = Math.hypot(v[i][0] - v[j][0], v[i][2] - v[j][2]); if (l > best) { best = l; bi = i; bj = j; } }
      if (best < 1e-6) continue;
      const px = v[bi][0], pz = v[bi][2], ux = (v[bj][0] - px) / best, uz = (v[bj][2] - pz) / best;
      this.segs.push({ px, pz, ux, uz, len: best, pts: v.map((q) => [(q[0] - px) * ux + (q[2] - pz) * uz, q[1]]), minX: Math.min(v[0][0], v[1][0], v[2][0]), maxX: Math.max(v[0][0], v[1][0], v[2][0]), minZ: Math.min(v[0][2], v[1][2], v[2][2]), maxZ: Math.max(v[0][2], v[1][2], v[2][2]) });
    }
    this.grid = new Map();
    this.segs.forEach((s, k) => {
      for (let iz = Math.max(0, Math.floor((s.minZ - 0.06 + G.size) / this.cell)); iz <= Math.min(this.gn - 1, Math.floor((s.maxZ + 0.06 + G.size) / this.cell)); iz++)
        for (let ix = Math.max(0, Math.floor((s.minX - 0.06 + G.size) / this.cell)); ix <= Math.min(this.gn - 1, Math.floor((s.maxX + 0.06 + G.size) / this.cell)); ix++) { const key = iz * this.gn + ix; const l = this.grid.get(key); if (l) l.push(k); else this.grid.set(key, [k]); }
    });
  }
  /** Vertical extents [lo, hi] of faces crossing the horizontal segment (x0,z0)-(x1,z1). */
  cross(x0, z0, x1, z1) {
    const out = [], seen = new Set(), S = this.size, gn = this.gn;
    const ix0 = Math.max(0, Math.floor((Math.min(x0, x1) + S) / this.cell)), ix1 = Math.min(gn - 1, Math.floor((Math.max(x0, x1) + S) / this.cell));
    const iz0 = Math.max(0, Math.floor((Math.min(z0, z1) + S) / this.cell)), iz1 = Math.min(gn - 1, Math.floor((Math.max(z0, z1) + S) / this.cell));
    const dx = x1 - x0, dz = z1 - z0;
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
      const list = this.grid.get(iz * gn + ix);
      if (!list) continue;
      for (const k of list) {
        if (seen.has(k)) continue; seen.add(k);
        const s = this.segs[k], den = dx * s.uz - dz * s.ux;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((s.px - x0) * s.uz - (s.pz - z0) * s.ux) / den, sp = (dz * (s.px - x0) - dx * (s.pz - z0)) / den;
        if (t < 0 || t > 1 || sp < -0.014 || sp > s.len + 0.014) continue;
        const r = verticalSpan(s.pts, sp);
        if (r) out.push(r);
      }
    }
    return out;
  }
}
function verticalSpan(pts, s) {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < 3; i++) {
    const [s1, y1] = pts[i], [s2, y2] = pts[(i + 1) % 3];
    if ((s1 - s) * (s2 - s) > 0) continue;
    if (Math.abs(s2 - s1) < 1e-9) { lo = Math.min(lo, y1, y2); hi = Math.max(hi, y1, y2); continue; }
    const y = y1 + ((y2 - y1) * (s - s1)) / (s2 - s1);
    lo = Math.min(lo, y); hi = Math.max(hi, y);
  }
  return hi >= lo ? [lo, hi] : null;
}

/** Ray casts against the model's triangles (double sided), through a coarse grid. */
class MeshRay {
  constructor(model, G) {
    const { P, FLAG, n } = model;
    this.P = P; this.size = G.size; this.cell = 2; this.gn = Math.ceil((2 * G.size) / this.cell) + 1;
    this.ids = []; this.grid = new Map();
    for (let k = 0; k < n; k++) {
      if (FLAG[k]) continue;
      const o = k * 9, id = this.ids.length;
      this.ids.push(k);
      const x0 = Math.min(P[o], P[o + 3], P[o + 6]), x1 = Math.max(P[o], P[o + 3], P[o + 6]), z0 = Math.min(P[o + 2], P[o + 5], P[o + 8]), z1 = Math.max(P[o + 2], P[o + 5], P[o + 8]);
      for (let j = Math.max(0, Math.floor((z0 + G.size) / this.cell)); j <= Math.min(this.gn - 1, Math.floor((z1 + G.size) / this.cell)); j++)
        for (let i = Math.max(0, Math.floor((x0 + G.size) / this.cell)); i <= Math.min(this.gn - 1, Math.floor((x1 + G.size) / this.cell)); i++) { const key = j * this.gn + i; const l = this.grid.get(key); if (l) l.push(id); else this.grid.set(key, [id]); }
    }
    this.stamp = new Int32Array(this.ids.length); this.tick = 0;
  }
  /** Distance (in the units of `d`, a unit direction) to the nearest face within maxT, or Infinity. */
  first(ox, oy, oz, dx, dy, dz, maxT) {
    const mark = ++this.tick, P = this.P; let best = Infinity;
    const horiz = Math.hypot(dx, dz), steps = Math.ceil((maxT * horiz) / (this.cell / 2)) + 1;
    let last = -1;
    for (let s = 0; s <= steps; s++) {
      const t = Math.min(maxT, (s / steps) * maxT);
      const ci = Math.floor((ox + dx * t + this.size) / this.cell), cj = Math.floor((oz + dz * t + this.size) / this.cell);
      if (ci < 0 || cj < 0 || ci >= this.gn || cj >= this.gn) continue;
      const cc = cj * this.gn + ci;
      if (cc === last) continue;
      last = cc;
      const list = this.grid.get(cc);
      if (!list) continue;
      for (const id of list) {
        if (this.stamp[id] === mark) continue;
        this.stamp[id] = mark;
        const o = this.ids[id] * 9;
        const e1x = P[o + 3] - P[o], e1y = P[o + 4] - P[o + 1], e1z = P[o + 5] - P[o + 2], e2x = P[o + 6] - P[o], e2y = P[o + 7] - P[o + 1], e2z = P[o + 8] - P[o + 2];
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-12) continue;
        const tx = ox - P[o], ty = oy - P[o + 1], tz = oz - P[o + 2], u = (tx * px + ty * py + tz * pz) / det;
        if (u < 0 || u > 1) continue;
        const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x, w = (dx * qx + dy * qy + dz * qz) / det;
        if (w < 0 || u + w > 1) continue;
        const tt = (e2x * qx + e2y * qy + e2z * qz) / det;
        if (tt > 0.001 && tt < best && tt < maxT) best = tt;
      }
    }
    return best;
  }
}

/** Floors, thin walls and the connected walking areas of a model on a grid: the slow part, done once per grid. */
export function analyse(model, G, progress = () => {}) {
  progress(0.02, 'Scanning the surfaces');
  const solids = buildColumns(model, G);
  progress(0.3, 'Finding floors');
  const walls = new Walls(model, G);
  const floors = new Map();
  for (const [c, S] of solids) {
    const f = [];
    for (let i = 0; i < S.length; i++) {
      if (!Number.isFinite(S[i].t)) continue;
      const above = i > 0 ? S[i - 1] : null;
      f.push({ h: S[i].t, head: above ? above.b - S[i].t : Infinity, ny: S[i].ny, b: S[i].b, up: above });
    }
    if (f.length) floors.set(c, f);
  }
  const mx = (i) => gx(G, i), mz = (j) => gz(G, j);
  const blockedEdge = (a, b, ha, hb) => {
    const ia = a % G.N, ja = (a - ia) / G.N, ib = b % G.N, jb = (b - ib) / G.N, M = Math.max(ha, hb);
    for (const [lo, hi] of walls.cross(mx(ia), mz(ja), mx(ib), mz(jb))) if (hi > M + 0.22 && lo < M + 1.65) return hi;
    return 0;
  };
  const standable = (f) => f.head >= HEAD && f.ny >= WALK_NY;
  progress(0.4, 'Looking for walkable areas');
  const A = { G, solids, floors, walls, blockedEdge, standable, mesh: new MeshRay(model, G), model };
  A.regions = findFloorRegions(A);
  return A;
}

const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
/** Flood a walk from (cell c, floor index k): marks `reach` (Map c -> Uint8Array per floor) and returns the cell count. */
function flood(A, c0, k0, reach) {
  const { G, floors, standable, blockedEdge } = A, N = G.N;
  const q = [[c0, k0]]; reach.get(c0)[k0] = 1; let count = 1;
  while (q.length) {
    const [c, k] = q.pop(), f = floors.get(c)[k], ix = c % N, iz = (c - ix) / N;
    for (const [dx, dz] of DIRS4) {
      const x = ix + dx, z = iz + dz;
      if (x < 0 || z < 0 || x >= N || z >= N) continue;
      const cc = z * N + x, list = floors.get(cc);
      if (!list) continue;
      const mark = reach.get(cc);
      for (let kk = 0; kk < list.length; kk++) {
        const g = list[kk];
        if (!mark[kk] && standable(g) && Math.abs(g.h - f.h) <= STEP && !blockedEdge(c, cc, f.h, g.h)) { mark[kk] = 1; q.push([cc, kk]); count++; }
      }
    }
  }
  return count;
}
const newReach = (A) => { const r = new Map(); for (const [c, f] of A.floors) r.set(c, new Uint8Array(f.length)); return r; };

/** The connected walking areas, largest first: [{ cells, c, k, x, z }] (a start cell and floor each, and its area in cells). */
export function findFloorRegions(A) {
  const seen = newReach(A), out = [];
  for (const [c, list] of A.floors) {
    for (let k = 0; k < list.length; k++) {
      if (seen.get(c)[k] || !A.standable(list[k])) continue;
      const cells = flood(A, c, k, seen);
      if (cells >= 40) { const i = c % A.G.N, j = (c - i) / A.G.N; out.push({ cells, c, k, x: gx(A.G, i), z: gz(A.G, j), h: list[k].h }); }
    }
  }
  out.sort((a, b) => b.cells - a.cells);
  return out.slice(0, 12);
}
/** Walk areas reachable from the floor nearest (x, z) (or the biggest area when no point is given): { reach, seed } or null. */
export function reachFrom(A, x, z) {
  const reach = newReach(A);
  let c0 = -1, k0 = -1, seed = null;
  if (Number.isFinite(x) && Number.isFinite(z)) {
    let bd = Infinity;
    const ci = cellOf(A.G, x, z);
    const i0 = ci < 0 ? 0 : ci % A.G.N, j0 = ci < 0 ? 0 : (ci - i0) / A.G.N, R = Math.ceil(6 / A.G.cell);
    for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) {
      const i = i0 + di, j = j0 + dj;
      if (i < 0 || j < 0 || i >= A.G.N || j >= A.G.N) continue;
      const list = A.floors.get(j * A.G.N + i);
      if (!list) continue;
      list.forEach((f, k) => { const d = Math.hypot(di, dj); if (A.standable(f) && d < bd) { bd = d; c0 = j * A.G.N + i; k0 = k; } });
    }
  }
  if (c0 < 0) { const r = A.regions[0]; if (!r) return null; c0 = r.c; k0 = r.k; }
  const i = c0 % A.G.N, j = (c0 - i) / A.G.N;
  seed = { x: gx(A.G, i), z: gz(A.G, j) };
  const cells = flood(A, c0, k0, reach);
  return { reach, seed, cells };
}

// ------------------------------------------------------------------ the fields: floors, decks, ceilings, solids, windows

function fieldsOf(model, A, reach, opts, progress) {
  const { G, floors, walls, blockedEdge, mesh } = A, { N, NN, cell, size } = G;
  const nan = () => new Float32Array(NN).fill(NaN);
  const floor = nan(), deckBottom = nan(), deckTop = nan(), ceilB = nan(), ceilT = nan(), own = nan();
  for (const [c, list] of floors) {
    const R = [];
    list.forEach((f, k) => { if (reach.get(c)[k]) R.push(f); });
    R.sort((a, b) => a.h - b.h);
    if (R.length) {
      floor[c] = R[0].h;
      if (R.length > 1) { deckBottom[c] = R[1].b; deckTop[c] = R[1].h; } else if (R[0].up) { ceilB[c] = R[0].up.b; ceilT[c] = R[0].up.t; }
    }
    let top = -Infinity;
    for (const f of list) if (Number.isFinite(f.h)) top = Math.max(top, f.h);
    if (top > -Infinity) own[c] = top;
  }
  let base = Infinity;
  for (let g = 0; g < NN; g++) if (floor[g] < base) base = floor[g];
  if (!Number.isFinite(base)) throw new Error('No walkable floor was found. Try the other up direction, or turn the faces round.');
  if (Number.isFinite(opts.groundY)) base = opts.groundY;
  // thin walls between two floor cells: the cell nearer to the face becomes solid
  progress(0.5, 'Thin walls');
  const thin = nan();
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const c = j * N + i;
    if (Number.isNaN(floor[c])) continue;
    const ha = floor[c];
    for (const [dx, dz] of [[1, 0], [0, 1]]) {
      const i2 = i + dx, j2 = j + dz;
      if (i2 >= N || j2 >= N) continue;
      const c2 = j2 * N + i2;
      if (Number.isNaN(floor[c2])) continue;
      const hb = floor[c2];
      if (Math.abs(ha - hb) > STEP) continue;
      const hi = blockedEdge(c, c2, ha, hb);
      if (hi) { const t = Math.max(hi, ha, hb), tgt = (i + j) & 1 ? c : c2; thin[tgt] = Math.max(Number.isNaN(thin[tgt]) ? -Infinity : thin[tgt], t); }
    }
  }
  // face tops: the highest point of any near-vertical face in each cell (for walls whose top is not drawn)
  const faceTop = nan();
  for (const s of walls.segs) {
    let top = -Infinity; for (const p of s.pts) top = Math.max(top, p[1]);
    const steps = Math.max(1, Math.ceil(s.len / (cell / 2)));
    for (let k = 0; k <= steps; k++) {
      const t = (k / steps) * s.len, c = cellOf(G, s.px + s.ux * t, s.pz + s.uz * t);
      if (c >= 0 && !(faceTop[c] >= top)) faceTop[c] = top;
    }
  }
  // openings in walls (windows, gaps in fences): for every straight line from one floor cell to the next across solid cells, which heights
  // are free of the model's faces. SLICES slices of 0.2 m above the base; `closed` marks a slice a face blocks.
  progress(0.55, 'Windows and openings');
  const windows = new Map(), span = Math.ceil(3 / cell);
  const isP = (g) => !Number.isNaN(floor[g]) && Number.isNaN(thin[g]);
  for (let gj = 0; gj < N; gj++) {
    if (gj % 40 === 0) progress(0.55 + 0.2 * (gj / N), 'Windows and openings');
    for (let gi = 0; gi < N; gi++) {
      const g = gj * N + gi;
      if (!isP(g)) continue;
      for (const [dx, dz] of [[1, 0], [0, 1]]) {
        let k = 1, g2 = -1;
        for (; k <= span; k++) { const x = gi + dx * k, z = gj + dz * k; if (x >= N || z >= N) break; const gg = z * N + x; if (isP(gg)) { g2 = gg; break; } }
        if (g2 < 0 || k < 2) continue;
        const lo = Math.max(floor[g], floor[g2]), ax = gx(G, gi), az = gz(G, gj), len = k * cell, closed = new Uint8Array(SLICES);
        for (let s = 0; s < SLICES; s++) {
          const y = base + (s + 0.5) * SLICE;
          if (y < lo + 0.11) { closed[s] = 1; continue; }
          if (mesh.first(ax, y, az, dx, 0, dz, len) < len) closed[s] = 1;
        }
        for (let t = 1; t < k; t++) {
          const gc = (gj + dz * t) * N + gi + dx * t, cur = windows.get(gc);
          if (!cur) windows.set(gc, closed.slice()); else for (let s = 0; s < SLICES; s++) cur[s] |= closed[s];
        }
      }
    }
  }
  return { floor, deckBottom, deckTop, ceilB, ceilT, own, thin, faceTop, base, windows };
}

// ------------------------------------------------------------------ rectangles

/**
 * Rectangles that cover every cell with a key, tallest first: a rectangle may run over cells that are taller (they are already solid there),
 * so a diagonal wall needs a few big pieces instead of a staircase of small ones. `cap` limits how far a rectangle runs over other cells.
 */
function layeredRects(key, N, cap) {
  const levels = [...new Set(key)].filter((k) => k > 0).sort((a, b) => b - a);
  const done = new Uint8Array(N * N), out = [], byLevel = new Map(levels.map((l) => [l, []]));
  for (let c = 0; c < N * N; c++) if (key[c] > 0) byLevel.get(key[c]).push(c);
  for (const L of levels) {
    for (const c0 of byLevel.get(L)) {
      if (done[c0]) continue;
      const i = c0 % N, j = (c0 - i) / N, fits = (c) => key[c] >= L;
      let w = 1, lastNeed = 1, over = 0;
      while (i + w < N && fits(c0 + w)) { const need = key[c0 + w] === L && !done[c0 + w]; over = need ? 0 : over + 1; if (over > cap) break; w++; if (need) lastNeed = w; }
      w = lastNeed;
      let h = 1, lastRow = 1;
      outer: for (; j + h < N; h++) {
        let need = false;
        for (let x = 0; x < w; x++) { const cc = (j + h) * N + i + x; if (!fits(cc)) break outer; if (key[cc] === L && !done[cc]) need = true; }
        if (need) lastRow = h + 1; else if (h + 1 - lastRow > cap) break;
      }
      h = lastRow;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const cc = (j + y) * N + i + x; if (key[cc] === L) done[cc] = 1; }
      out.push({ i, j, w, h, key: L });
    }
  }
  return out;
}
/** Merge cells with the same non-zero key into rectangles (rows first, then down while whole rows match). */
function rectsOf(key, N) {
  const used = new Uint8Array(N * N), out = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const c = j * N + i;
    if (used[c] || key[c] === 0) continue;
    const k = key[c];
    let w = 1;
    while (i + w < N && !used[c + w] && key[c + w] === k) w++;
    let h = 1;
    outer: for (; j + h < N; h++) for (let x = 0; x < w; x++) { const cc = (j + h) * N + i + x; if (used[cc] || key[cc] !== k) break outer; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) used[(j + y) * N + i + x] = 1;
    out.push({ i, j, w, h, key: k });
  }
  return out;
}

/**
 * Cover the floor heights (metres, NaN where there is none) with rectangles that are flat or slope along x or z (within a tolerance).
 * Cells already covered (ground, or not floor) are `skip`. A rectangle may run over solid cells (`solidTop`, metres, NaN elsewhere) that
 * stand at least `margin` above the plane there: the wall is solid anyway, and the rectangle stays one piece.
 */
function planes(hf, skip, N, cell, { tolFlat = 0.09, tolSlope = 0.2, maxSlope = 1.0, minRise = 0.4, solidTop = null, margin = 0.4 } = {}) {
  const used = Uint8Array.from(skip), out = [];
  const treadMax = Math.max(2, Math.round(1 / cell)), cap = Math.max(3, Math.round(2.5 / cell)), minRun = Math.max(2, Math.round(0.75 / cell));
  const SLOPES = [...new Set([0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4].map((m) => Math.max(1, Math.round(m / cell))))];
  const fit = (c, ph, tol) => {
    const v = hf[c];
    if (!Number.isNaN(v)) return !used[c] && Math.abs(v - ph) <= tol ? 2 : 0;
    return solidTop && solidTop[c] >= ph + margin ? 1 : 0;
  };
  const free = (c) => !used[c] && !Number.isNaN(hf[c]);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const c = j * N + i;
    if (!free(c)) continue;
    const h0 = hf[c];
    let best = null, bestScore = 0;
    const take = (cand) => { const score = cand.score * (cand.kind === 'flat' ? 1.02 : 1) - cand.w * cand.h * 0.02; if (score > bestScore) { best = cand; bestScore = score; } };
    const grow = (kind, planeAt, tol, runAxis, maxRun) => {
      let L = 1, last = 1, over = 0, flatRun = 0;
      for (; L < maxRun; L++) {
        const dx = runAxis === 'x' ? L : 0, dz = runAxis === 'x' ? 0 : L, cc = (j + dz) * N + i + dx, f = fit(cc, planeAt(dx, dz), tol);
        if (!f) break;
        over = f === 2 ? 0 : over + 1; if (over > cap) break;
        if (kind !== 'flat' && f === 2) { // a slope is not a staircase with a flat floor on the end: stop where the treads turn into floor
          const prev = cc - (runAxis === 'x' ? 1 : N);
          flatRun = !Number.isNaN(hf[prev]) && Math.abs(hf[cc] - hf[prev]) <= 0.02 ? flatRun + 1 : 0;
          if (flatRun > treadMax) { last = L + 1 - flatRun; break; }
        }
        if (f === 2) last = L + 1;
      }
      L = last;
      let W = 1, lastW = 1, overW = 0;
      for (; ; W++) {
        let any = false, all = true;
        for (let t = 0; t < L; t++) {
          const dx = runAxis === 'x' ? t : W, dz = runAxis === 'x' ? W : t, ii = i + dx, jj = j + dz;
          if (ii >= N || jj >= N) { all = false; break; }
          const f = fit(jj * N + ii, planeAt(dx, dz), tol);
          if (!f) { all = false; break; }
          if (f === 2) any = true;
        }
        if (!all) break;
        overW = any ? 0 : overW + 1; if (overW > cap) break;
        if (any) lastW = W + 1;
      }
      W = lastW;
      let score = 0;
      for (let t = 0; t < L; t++) for (let u = 0; u < W; u++) { const dx = runAxis === 'x' ? t : u, dz = runAxis === 'x' ? u : t; if (fit((j + dz) * N + i + dx, planeAt(dx, dz), tol) === 2) score++; }
      return runAxis === 'x' ? { kind, w: L, h: W, score } : { kind, w: W, h: L, score };
    };
    take(grow('flat', () => h0, tolFlat, 'x', N));
    for (const axis of ['x', 'z']) {
      const step = axis === 'x' ? 1 : N, lim = axis === 'x' ? N - i : N - j;
      for (const k of SLOPES) {
        if (k >= lim) break;
        const c1 = c + k * step;
        if (!free(c1)) continue;
        const s = (hf[c1] - h0) / k;
        if (Math.abs(s) < 0.012 * (cell / 0.25) || Math.abs(s) > maxSlope * cell * 1.04) continue;
        const cand = grow(axis, (dx, dz) => h0 + s * (axis === 'x' ? dx : dz), tolSlope, axis, lim);
        if ((axis === 'x' ? cand.w : cand.h) < minRun || Math.abs(s) * (axis === 'x' ? cand.w : cand.h) < minRise) continue;
        cand.s = s; cand.h0 = h0;
        take(cand);
      }
    }
    const cand = best, cells = [];
    for (let y = 0; y < cand.h; y++) for (let x = 0; x < cand.w; x++) {
      const cc = (j + y) * N + i + x, ph = cand.kind === 'flat' ? h0 : h0 + cand.s * (cand.kind === 'x' ? x : y);
      if (fit(cc, ph, cand.kind === 'flat' ? tolFlat : tolSlope) === 2) { cells.push(cc); used[cc] = 1; }
    }
    out.push(fitPiece(hf, cells, i, j, cand, N));
  }
  return out;
}
/** Least-squares plane through a rectangle's cells (along its slope axis only), as piece fields. */
function fitPiece(hf, cells, i, j, cand, N) {
  const { w, h, kind } = cand;
  let a, s = 0;
  if (kind === 'flat') { let lo = Infinity, hi = -Infinity; for (const c of cells) { lo = Math.min(lo, hf[c]); hi = Math.max(hi, hf[c]); } a = (lo + hi) / 2; }
  else {
    let st = 0, sv = 0, stt = 0, stv = 0, n = 0;
    for (const c of cells) { const ci = c % N, cj = (c - ci) / N, t = kind === 'x' ? ci - i : cj - j; st += t; sv += hf[c]; stt += t * t; stv += t * hf[c]; n++; }
    const det = n * stt - st * st;
    s = Math.abs(det) < 1e-9 ? 0 : (n * stv - st * sv) / det;
    a = (sv - s * st) / n;
  }
  let lowEdge, highEdge, dir;
  const len = kind === 'x' ? w : kind === 'z' ? h : 1;
  if (kind === 'flat') { lowEdge = highEdge = a; dir = 'px'; }
  else {
    const e0 = a - s * 0.5, e1 = a + s * (len - 0.5);
    dir = kind === 'x' ? (s >= 0 ? 'px' : 'nx') : (s >= 0 ? 'pz' : 'nz');
    lowEdge = Math.min(e0, e1); highEdge = Math.max(e0, e1);
  }
  return { i, j, w, h, kind, ramp: dir, y0: lowEdge, top: highEdge };
}

/** Chebyshev distance (in cells) from the cells in `mask`, up to `max`. */
function distanceFrom(mask, N, max) {
  const d = new Uint8Array(N * N).fill(255), q = [];
  for (let c = 0; c < N * N; c++) if (mask[c]) { d[c] = 0; q.push(c); }
  for (let h = 0; h < q.length; h++) {
    const c = q[h], i = c % N, j = (c - i) / N;
    if (d[c] >= max) continue;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const x = i + di, y = j + dj;
      if (x < 0 || y < 0 || x >= N || y >= N) continue;
      const cc = y * N + x;
      if (d[cc] === 255) { d[cc] = d[c] + 1; q.push(cc); }
    }
  }
  return d;
}

// ------------------------------------------------------------------ pieces

const r2 = (v) => Math.round(v * 100) / 100;
/** The collision pieces from the fields. Returns { pieces, stats, P (floor mask), hf (floor height, metres), base }. */
function buildPieces(F, G, opts, progress) {
  const { N, NN, cell, size } = G, { floor, deckBottom, deckTop, ceilB, ceilT, own, thin, faceTop, base } = F;
  const cellBox = (r) => ({ minX: r2(-size + r.i * cell), maxX: r2(-size + (r.i + r.w) * cell), minZ: r2(-size + r.j * cell), maxZ: r2(-size + (r.j + r.h) * cell) });
  const toM = (u) => u - base, cps = 1 / cell;
  const P = new Uint8Array(NN), hf = new Float32Array(NN).fill(NaN);
  for (let c = 0; c < NN; c++) if (!Number.isNaN(floor[c]) && Number.isNaN(thin[c])) { P[c] = 1; hf[c] = toM(floor[c]); }
  const dist = distanceFrom(P, N, Math.ceil(12.5 * cps) + 1);
  const pieces = [], stats = { floors: 0, ramps: 0, flats: 0, decks: 0, ceilings: 0, solids: 0, sills: 0, lintels: 0, windowCells: 0 };
  const cap = Math.max(4, Math.round(6 / cell));
  // ---- solid cells: height of whatever is there (metres)
  progress(0.78, 'Walls and crates');
  const wallM = new Float32Array(NN).fill(NaN), known = [];
  for (let c = 0; c < NN; c++) {
    if (P[c]) continue;
    let t = -Infinity;
    if (!Number.isNaN(own[c])) t = Math.max(t, own[c]);
    if (!Number.isNaN(faceTop[c])) t = Math.max(t, faceTop[c]);
    else { // a wall face stands on the line between two cells: both sides get its height
      const i = c % N, j = (c - i) / N;
      for (const [di, dj] of DIRS4) { const x = i + di, y = j + dj; if (x >= 0 && y >= 0 && x < N && y < N && !Number.isNaN(faceTop[y * N + x]) && P[y * N + x]) t = Math.max(t, faceTop[y * N + x]); }
    }
    if (!Number.isNaN(thin[c])) t = Math.max(t, thin[c]);
    if (t > -Infinity) { wallM[c] = toM(t); known.push(c); }
  }
  { // the model is hollow behind its walls: fill from the nearest known height (rings outwards from the known cells)
    const q = known.slice();
    for (let h = 0; h < q.length; h++) {
      const c = q[h], i = c % N, j = (c - i) / N;
      for (const [di, dj] of DIRS4) { const x = i + di, y = j + dj; if (x < 0 || y < 0 || x >= N || y >= N) continue; const cc = y * N + x; if (!P[cc] && Number.isNaN(wallM[cc])) { wallM[cc] = wallM[c]; q.push(cc); } }
    }
  }
  // a solid cell is at least as high as the floor next to it (so it still stops whoever stands there)
  for (let c = 0; c < NN; c++) {
    if (!P[c]) continue;
    const i = c % N, j = (c - i) / N;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const x = i + di, y = j + dj;
      if (x < 0 || y < 0 || x >= N || y >= N) continue;
      const cc = y * N + x;
      if (!P[cc] && !(wallM[cc] >= hf[c] + 0.6)) wallM[cc] = hf[c] + 0.6;
    }
  }
  // the height of the floor nearest each solid cell, to tell a low step or crate (which a player can jump onto: exact heights) from a wall
  const near6 = Math.round(1.5 * cps), floorNear = new Float32Array(NN).fill(NaN);
  {
    const q = [];
    for (let c = 0; c < NN; c++) if (P[c]) { floorNear[c] = hf[c]; q.push(c); }
    for (let h = 0; h < q.length; h++) {
      const c = q[h], i = c % N, j = (c - i) / N;
      for (const [di, dj] of DIRS4) { const x = i + di, y = j + dj; if (x >= 0 && y >= 0 && x < N && y < N && Number.isNaN(floorNear[y * N + x]) && dist[y * N + x] <= near6) { floorNear[y * N + x] = floorNear[c]; q.push(y * N + x); } }
    }
  }
  const solidKey = new Int32Array(NN);
  for (let c = 0; c < NN; c++) {
    if (P[c]) continue;
    let t = Number.isNaN(wallM[c]) ? 6 : wallM[c];
    const dm = dist[c] * cell, low = dm <= 1.5 && t - floorNear[c] <= 1.55 && t - floorNear[c] > 0; // something a jump gets onto
    const q = low ? 0.25 : dm <= 4 ? 0.5 : dm <= 12 ? 1 : 2;
    t = Math.min(MAX_H, Math.max(0.5, (low ? Math.round(t / q) : dm <= 1 ? Math.ceil(t / q - 1e-6) : Math.round(t / q)) * q)); // next to the floor: round up (it must stop people); farther out: nearest
    solidKey[c] = Math.round(t * 100);
  }
  // walls with windows: solid below the sill (and a lintel above the opening) instead of solid all the way up
  const sillKey = new Int32Array(NN), lintelKey = new Int32Array(NN);
  for (const [c, closed] of F.windows) {
    if (P[c] || !solidKey[c]) continue;
    const top = solidKey[c] / 100;
    let s0 = -1, s1 = -1;
    for (let s = 0; s < closed.length; s++) {
      if (s * SLICE >= top) break;
      if (!closed[s]) { if (s0 < 0) s0 = s; s1 = s + 1; } else if (s0 >= 0) break;
    }
    if (s0 < 0 || (s1 - s0) * SLICE < 0.4) continue;
    const sill = Math.floor(s0 * SLICE * 4) / 4, lintel = Math.ceil(s1 * SLICE * 4) / 4;
    if (lintel >= top - 0.05) solidKey[c] = 0; else { lintelKey[c] = Math.round(Math.max(lintel, 2.2) * 4) * 4096 + Math.round(top * 4); solidKey[c] = 0; }
    if (sill >= 0.4) sillKey[c] = Math.round(sill * 100);
    stats.windowCells++;
  }
  const solidTop = new Float32Array(NN).fill(NaN);
  for (let c = 0; c < NN; c++) if (solidKey[c]) solidTop[c] = solidKey[c] / 100; else if (sillKey[c]) solidTop[c] = sillKey[c] / 100;
  for (const r of layeredRects(solidKey, N, cap)) { const h = r.key / 100; pieces.push({ ...cellBox(r), h, kind: h < 2 ? 'low' : 'cover' }); stats.solids++; }
  for (const r of layeredRects(sillKey, N, cap)) { const h = r.key / 100; pieces.push({ ...cellBox(r), h, kind: h < 2 ? 'low' : 'cover' }); stats.sills++; }
  for (const r of rectsOf(lintelKey, N)) {
    const y0 = Math.floor(r.key / 4096) / 4, top = Math.max(y0 + 0.3, (r.key % 4096) / 4);
    pieces.push({ ...cellBox(r), h: Math.min(MAX_H, top), kind: 'walkway', y0, roof: true });
    stats.lintels++;
  }
  // ---- floors: flat and sloped ramps over everything above the ground
  progress(0.86, 'Floors and ramps');
  const skip = new Uint8Array(NN);
  for (let c = 0; c < NN; c++) if (!P[c] || hf[c] <= 0.4) skip[c] = 1; // a floor under 0.4 m is the ground
  for (const r of planes(hf, skip, N, cell, { solidTop, tolFlat: opts.tolFlat, tolSlope: opts.tolSlope })) {
    const y0 = Math.max(0, r.y0), top = Math.max(y0, r.top);
    pieces.push({ ...cellBox(r), h: r2(top), kind: 'ramp', ramp: r.ramp, y0: r2(r.kind === 'flat' ? top : y0) });
    stats.floors++; if (r.kind === 'flat') stats.flats++; else stats.ramps++;
  }
  // ---- bridges: decks above a lower floor
  const deckKey = new Int32Array(NN);
  for (let c = 0; c < NN; c++) {
    if (Number.isNaN(deckTop[c]) || !P[c]) continue;
    const top = Math.round(toM(deckTop[c]) * 20) / 20, bot = Math.min(top - 0.2, Math.max(hf[c] + 1.9, Math.floor(toM(deckBottom[c]) * 10) / 10));
    deckKey[c] = Math.round(top * 20) * 4096 + Math.round(Math.max(2.2, bot) * 10);
  }
  for (const r of rectsOf(deckKey, N)) { pieces.push({ ...cellBox(r), h: Math.floor(r.key / 4096) / 20, kind: 'walkway', y0: (r.key % 4096) / 10 }); stats.decks++; }
  // ---- ceilings and lintels over floors
  progress(0.9, 'Ceilings');
  const ceilKey = new Int32Array(NN);
  for (let c = 0; c < NN; c++) {
    if (!P[c] || Number.isNaN(ceilB[c]) || !Number.isNaN(deckTop[c])) continue;
    const y0 = toM(ceilB[c]);
    if (y0 - hf[c] > 6) continue; // high roofs over open yards: nobody can see or shoot them from below
    const y0q = Math.max(2.5, Math.ceil(y0 * 2 - 1e-6) / 2), topM = Number.isFinite(ceilT[c]) ? toM(ceilT[c]) : y0q + 1, topq = Math.min(MAX_H, Math.max(y0q + 0.5, Math.ceil(topM)));
    ceilKey[c] = Math.round(topq * 4) * 4096 + Math.round(y0q * 2);
  }
  for (const r of rectsOf(ceilKey, N)) { pieces.push({ ...cellBox(r), h: Math.floor(r.key / 4096) / 4, kind: 'walkway', y0: (r.key % 4096) / 2, roof: true }); stats.ceilings++; }
  return { pieces, stats, P, hf, base };
}

// ------------------------------------------------------------------ the pieces as a solid-point test (what the game collides with)

/** Fast "what does the game do here" over a piece list: solid points, the floor under a point, straight sight lines. */
export class PieceIndex {
  constructor(walls, size) {
    this.walls = walls; this.size = size; this.gr = 2; this.gn = Math.ceil((2 * size) / this.gr) + 1;
    this.b = Array.from({ length: this.gn * this.gn }, () => []);
    for (const w of walls) {
      for (let j = Math.max(0, Math.floor((w.minZ + size) / this.gr)); j <= Math.min(this.gn - 1, Math.floor((w.maxZ + size) / this.gr)); j++)
        for (let i = Math.max(0, Math.floor((w.minX + size) / this.gr)); i <= Math.min(this.gn - 1, Math.floor((w.maxX + size) / this.gr)); i++) this.b[j * this.gn + i].push(w);
    }
  }
  near(x, z) { const i = Math.floor((x + this.size) / this.gr), j = Math.floor((z + this.size) / this.gr); return i < 0 || j < 0 || i >= this.gn || j >= this.gn ? [] : this.b[j * this.gn + i]; }
  top(w, x, z) {
    if (!w.ramp) return w.h;
    const lo = w.y0 || 0, cx = Math.min(Math.max(x, w.minX), w.maxX), cz = Math.min(Math.max(z, w.minZ), w.maxZ);
    const u = w.ramp === 'px' ? (cx - w.minX) / (w.maxX - w.minX) : w.ramp === 'nx' ? (w.maxX - cx) / (w.maxX - w.minX) : w.ramp === 'pz' ? (cz - w.minZ) / (w.maxZ - w.minZ) : (w.maxZ - cz) / (w.maxZ - w.minZ);
    return lo + (w.h - lo) * u;
  }
  solidAt(x, y, z) {
    if (y <= 0.001) return true;
    if (Math.abs(x) >= this.size || Math.abs(z) >= this.size) return true;
    for (const w of this.near(x, z)) {
      if (x < w.minX || x > w.maxX || z < w.minZ || z > w.maxZ) continue;
      if (w.ramp) { if (y <= this.top(w, x, z)) return true; } else if (y >= (w.y0 || 0) && y <= w.h) return true;
    }
    return false;
  }
  /** The floor a walker at height y stands on at (x, z): the highest surface not more than a step above his feet (ceilings never hold anybody). */
  floorAt(x, z, y, step = 0.45) {
    let f = 0;
    for (const w of this.near(x, z)) {
      if (w.roof || x < w.minX || x > w.maxX || z < w.minZ || z > w.maxZ) continue;
      const t = this.top(w, x, z);
      if (t <= y + step && t > f) f = t;
    }
    return f;
  }
  /** Is the straight line (ax,ay,az)-(bx,by,bz) free of pieces? */
  clear(ax, ay, az, bx, by, bz) {
    const len = Math.hypot(bx - ax, by - ay, bz - az), steps = Math.max(2, Math.ceil(len / 0.12));
    for (let s = 1; s < steps; s++) { const t = s / steps; if (this.solidAt(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t)) return false; }
    return true;
  }
}

// ------------------------------------------------------------------ spawns

/** Candidate spawn cells: floor with room around it, flat, not under a deck or a low ceiling. */
function spawnCandidates(R, F, G, strict = true) {
  const { N, cell } = G, { P, hf } = R;
  const open = new Uint8Array(N * N); for (let c = 0; c < N * N; c++) open[c] = P[c] ? 0 : 1;
  const clear = distanceFrom(open, N, 12), need = Math.max(2, Math.ceil((strict ? 1.75 : 1.1) / cell)), arm = Math.max(1, Math.round(0.75 / cell));
  const out = [];
  for (let j = arm; j < N - arm; j++) for (let i = arm; i < N - arm; i++) {
    const c = j * N + i;
    if (!P[c] || clear[c] < need || !Number.isNaN(F.deckTop[c]) || (!Number.isNaN(F.ceilB[c]) && hf[c] < 2.4)) continue;
    let flat = true;
    for (let dj = -arm; dj <= arm && flat; dj += arm) for (let di = -arm; di <= arm; di += arm) if (!(Math.abs(hf[c + dj * N + di] - hf[c]) <= 0.12)) { flat = false; break; }
    if (flat) out.push(c);
  }
  return out;
}

/**
 * Spawn points. Free-for-all: spread over the whole map (the spot farthest from those chosen so far, preferring spots no other spawn can see).
 * Teams: two clusters as far apart as the map allows, each out of sight of the other (every pair checked at eye height against the pieces).
 * Everything stands on floor that is walkable from the seed, so every spawn is reachable.
 */
function chooseSpawns(R, F, G, pieces, opts, seed) {
  const { N, size } = G, pidx = new PieceIndex(pieces, size);
  let cand = spawnCandidates(R, F, G, true);
  if (cand.length < 12) cand = spawnCandidates(R, F, G, false);
  const warn = [], EYE = 1.6;
  if (!cand.length) return { ffa: [], team0: [], team1: [], warn: ['No flat open floor was found for spawn points.'] };
  const stride = Math.max(1, Math.floor(cand.length / 2500)), pool = stride > 1 ? cand.filter((_, k) => k % stride === 0) : cand;
  const pos = (c) => { const i = c % N, j = (c - i) / N; return [gx(G, i), gz(G, j), R.hf[c]]; };
  const see = (a, b) => { const [ax, az, ah] = pos(a), [bx, bz, bh] = pos(b); return pidx.clear(ax, ah + EYE, az, bx, bh + EYE, bz); };
  const place = (c) => { const [x, z] = pos(c); return { x: +x.toFixed(2), z: +z.toFixed(2) }; };
  // free-for-all
  const want = Math.max(2, Math.min(40, opts.ffaCount || 24));
  const gap = Math.max(5, Math.min(12, size / 5)); // (the game keeps 12 m between free-for-all spawns on big maps)
  const pick = [];
  const startAt = seed ? pool.reduce((b, c) => (Math.hypot(pos(c)[0] - seed.x, pos(c)[1] - seed.z) < Math.hypot(pos(b)[0] - seed.x, pos(b)[1] - seed.z) ? c : b), pool[0]) : pool[0];
  pick.push(startAt);
  const dmin = new Float32Array(pool.length).fill(Infinity);
  const update = (c) => { const [x, z] = pos(c); for (let k = 0; k < pool.length; k++) { const [px, pz] = pos(pool[k]); const d = Math.hypot(px - x, pz - z); if (d < dmin[k]) dmin[k] = d; } };
  update(startAt);
  while (pick.length < want) {
    const order = []; for (let k = 0; k < pool.length; k++) if (dmin[k] >= gap) order.push(k);
    if (!order.length) break;
    order.sort((a, b) => dmin[b] - dmin[a]);
    let best = order[0];
    for (const k of order.slice(0, 40)) { if (dmin[k] < dmin[order[0]] * 0.55) break; if (!pick.some((p) => Math.hypot(pos(p)[0] - pos(pool[k])[0], pos(p)[1] - pos(pool[k])[1]) < 40 && see(pool[k], p))) { best = k; break; } }
    pick.push(pool[best]); update(pool[best]);
  }
  const ffa = pick.map(place);
  if (ffa.length < want) warn.push(`Only ${ffa.length} of ${want} free-for-all spawn points fit with enough room between them.`);
  // teams
  const team = { team0: [], team1: [] };
  if (opts.teams) {
    const n = Math.max(1, Math.min(8, opts.teamCount || 3)), dirs = 16, ext = [];
    for (let d = 0; d < dirs; d++) {
      const a = (d / dirs) * Math.PI * 2, ux = Math.cos(a), uz = Math.sin(a);
      let b = pool[0], bv = -Infinity;
      for (const c of pool) { const [x, z] = pos(c), v = x * ux + z * uz; if (v > bv) { bv = v; b = c; } }
      ext.push(b);
    }
    let bestPair = null, bestScore = -1;
    for (let i = 0; i < ext.length; i++) for (let j = i + 1; j < ext.length; j++) {
      const [ax, az] = pos(ext[i]), [bx, bz] = pos(ext[j]), d = Math.hypot(ax - bx, az - bz), s = d * (see(ext[i], ext[j]) ? 0.35 : 1);
      if (s > bestScore) { bestScore = s; bestPair = [ext[i], ext[j]]; }
    }
    const [a0, b0] = bestPair;
    const cluster = (anchor, avoid, taken) => {
      const [ax, az] = pos(anchor), out = [];
      for (const radius of [8, 14, 22, 32]) {
        const near = pool.filter((c) => Math.hypot(pos(c)[0] - ax, pos(c)[1] - az) <= radius).sort((p, q) => Math.hypot(pos(p)[0] - ax, pos(p)[1] - az) - Math.hypot(pos(q)[0] - ax, pos(q)[1] - az));
        for (const c of near) {
          if (out.length >= n) break;
          if (out.includes(c) || out.some((o) => Math.hypot(pos(o)[0] - pos(c)[0], pos(o)[1] - pos(c)[1]) < 2.4)) continue;
          if (avoid.some((e) => see(c, e)) || taken.includes(c)) continue;
          out.push(c);
        }
        if (out.length >= n) break;
      }
      return out;
    };
    let t0 = cluster(a0, [b0], []), t1 = cluster(b0, t0.length ? t0 : [a0], []);
    // every pair must be out of sight; drop the second team's spawns that still see one, then the first's
    t1 = t1.filter((c) => !t0.some((e) => see(c, e)));
    t0 = t0.filter((c) => !t1.some((e) => see(c, e)));
    if (!t1.length && !t0.length) { t0 = [a0]; t1 = [b0]; warn.push('The two team bases can see each other; the map has no hidden corners far enough apart.'); }
    if (t0.length < n) warn.push(`Team 1 has ${t0.length} safe spawn point${t0.length === 1 ? '' : 's'} (${n} asked for).`);
    if (t1.length < n) warn.push(`Team 2 has ${t1.length} safe spawn point${t1.length === 1 ? '' : 's'} (${n} asked for).`);
    const centre = (list) => list.reduce((a, c) => [a[0] + pos(c)[0] / list.length, a[1] + pos(c)[1] / list.length], [0, 0]);
    const c0 = centre(t0.length ? t0 : [a0]), c1 = centre(t1.length ? t1 : [b0]);
    const face = (c, toward) => { const [x, z] = pos(c); const yaw = Math.atan2(-(toward[0] - x), -(toward[1] - z)); return +(((yaw % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)).toFixed(3); };
    team.team0 = (t0.length ? t0 : [a0]).map((c) => ({ ...place(c), yaw: face(c, c1) }));
    team.team1 = (t1.length ? t1 : [b0]).map((c) => ({ ...place(c), yaw: face(c, c0) }));
    let seen = 0;
    for (const a of t0) for (const b of t1) if (see(a, b)) seen++;
    team.hidden = seen === 0;
  }
  return { ffa, ...team, warn };
}

// ------------------------------------------------------------------ the report: how well the pieces agree with the model

let rngState = 1;
const rnd = () => { rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0; return rngState / 4294967296; };
/**
 * The same three checks scripts/dust2-verify.mjs makes, on samples: floors (the walking height the pieces give against the model's own),
 * walls (points on the model that border open floor: is something solid right behind them and nothing in front?) and sight (random lines
 * between two standing eyes: blocked by the model if and only if blocked by the pieces).
 */
function makeReport(model, A, R, pieces, opts, progress) {
  rngState = 12345;
  const { G } = A, { N, size } = G, pidx = new PieceIndex(pieces, size), base = R.base;
  const floorCells = []; for (let c = 0; c < N * N; c++) if (R.P[c]) floorCells.push(c);
  const rep = { floorCells: floorCells.length };
  const cellPos = (c) => { const i = c % N, j = (c - i) / N; return [gx(G, i), gz(G, j)]; };
  // floors
  progress(0.93, 'Checking floors');
  {
    let ok1 = 0, ok2 = 0, ok3 = 0, worst = 0; const n = Math.min(floorCells.length, 12000), stride = Math.max(1, Math.floor(floorCells.length / n));
    let cnt = 0;
    for (let k = 0; k < floorCells.length; k += stride) {
      const c = floorCells[k], [x, z] = cellPos(c), e = Math.abs(pidx.floorAt(x, z, R.hf[c] + 0.3) - R.hf[c]);
      cnt++; if (e <= 0.1) ok1++; if (e <= 0.25) ok2++; if (e <= 0.45) ok3++; if (e > worst) worst = e;
    }
    rep.floor = { within10: 100 * ok1 / cnt, within25: 100 * ok2 / cnt, within45: 100 * ok3 / cnt, worst, over45: 100 - 100 * ok3 / cnt };
  }
  // walks between neighbouring floor cells
  {
    let pairs = 0, stuck = 0; const dirs = [[1, 0], [0, 1]], stride = Math.max(1, Math.floor(floorCells.length / 8000));
    for (let k = 0; k < floorCells.length; k += stride) {
      const c = floorCells[k], i = c % N, j = (c - i) / N;
      for (const [dx, dz] of dirs) {
        const c2 = (j + dz) * N + i + dx;
        if (i + dx >= N || j + dz >= N || !R.P[c2] || Math.abs(R.hf[c2] - R.hf[c]) > 0.45) continue;
        const [x, z] = cellPos(c), [x2, z2] = cellPos(c2);
        // the model's own walk: not cut by a thin wall
        const modelWalk = !A.blockedEdge(c, c2, R.hf[c] + base, R.hf[c2] + base);
        if (!modelWalk) continue;
        pairs++;
        const y = Math.max(R.hf[c], R.hf[c2]);
        let blocked = false;
        for (const h of [0.55, 1.2, 1.7]) if (pidx.solidAt((x + x2) / 2, y + h, (z + z2) / 2) || pidx.solidAt(x2, R.hf[c2] + h, z2)) { blocked = true; break; }
        if (blocked) stuck++;
      }
    }
    rep.walk = { pairs, stuck, pct: pairs ? 100 * stuck / pairs : 0 };
  }
  // surface probes
  progress(0.95, 'Checking walls');
  {
    const { P, NR, FLAG, n } = model;
    let total = 0; for (let k = 0; k < n; k++) if (!FLAG[k] && NR[k * 4 + 3] > 0.015) total += NR[k * 4 + 3];
    const samples = opts.samples || 40000, step = total / samples;
    let acc = rnd() * step, bordering = 0, seeThrough = 0, invisible = 0;
    for (let k = 0; k < n; k++) {
      if (FLAG[k] || NR[k * 4 + 3] <= 0.015) continue;
      acc -= NR[k * 4 + 3];
      let guard = 0;
      while (acc < 0 && guard++ < 400) {
        acc += step;
        let a = rnd(), b = rnd(); if (a + b > 1) { a = 1 - a; b = 1 - b; }
        const o = k * 9, px = P[o] + (P[o + 3] - P[o]) * a + (P[o + 6] - P[o]) * b, py = P[o + 1] + (P[o + 4] - P[o + 1]) * a + (P[o + 7] - P[o + 1]) * b - base, pz = P[o + 2] + (P[o + 5] - P[o + 2]) * a + (P[o + 8] - P[o + 2]) * b;
        const nx = NR[k * 4], ny = NR[k * 4 + 1], nz = NR[k * 4 + 2];
        const fx = px + nx * 0.4, fy = py + ny * 0.4, fz = pz + nz * 0.4, fc = cellOf(G, fx, fz);
        if (fc < 0 || !R.P[fc] || fy < R.hf[fc] + 0.1 || fy > R.hf[fc] + 1.8) continue;
        bordering++;
        let behind = false;
        for (let d = 0; d <= 0.5 && !behind; d += 0.05) behind = pidx.solidAt(px - nx * d + nx * 0.05, py - ny * d + ny * 0.05, pz - nz * d + nz * 0.05);
        if (!behind) seeThrough++;
        if (pidx.solidAt(fx, fy, fz)) invisible++;
      }
    }
    rep.surface = { bordering, seeThrough: bordering ? 100 * seeThrough / bordering : 0, invisible: bordering ? 100 * invisible / bordering : 0 };
  }
  // sight lines
  progress(0.97, 'Checking sight lines');
  {
    const rays = opts.rays || 2500, mesh = A.mesh;
    let used = 0, agree = 0, thru = 0, wall = 0;
    for (let tries = 0; tries < rays * 5 && used < rays && floorCells.length > 1; tries++) {
      const c1 = floorCells[Math.floor(rnd() * floorCells.length)], c2 = floorCells[Math.floor(rnd() * floorCells.length)];
      const [x1, z1] = cellPos(c1), [x2, z2] = cellPos(c2), dist = Math.hypot(x2 - x1, z2 - z1);
      if (dist < 3 || dist > size * 1.2) continue;
      const y1 = R.hf[c1] + 1.65, y2 = R.hf[c2] + 1.65 - rnd() * 1.2;
      used++;
      const L = Math.hypot(x2 - x1, y2 - y1, z2 - z1), simClear = pidx.clear(x1, y1, z1, x2, y2, z2);
      const meshClear = mesh.first(x1, y1 + base, z1, (x2 - x1) / L, (y2 - y1) / L, (z2 - z1) / L, L) === Infinity;
      if (simClear === meshClear) agree++; else if (!meshClear) thru++; else wall++;
    }
    rep.sight = { used, agree: used ? 100 * agree / used : 100, seeThrough: used ? 100 * thru / used : 0, invisible: used ? 100 * wall / used : 0 };
  }
  const bad = [];
  if (rep.floor.over45 > 0.5) bad.push('floor heights');
  if (rep.walk.pct > 1.5) bad.push('walkways');
  if (rep.surface.seeThrough > 2.5) bad.push('see-through walls');
  if (rep.surface.invisible > 2.5) bad.push('invisible walls');
  if (rep.sight.seeThrough > 4 || rep.sight.invisible > 4) bad.push('sight lines');
  rep.verdict = bad.length === 0 ? 'good' : bad.length <= 2 ? 'fair' : 'poor';
  rep.issues = bad;
  return rep;
}

// ------------------------------------------------------------------ the whole conversion

/**
 * Pieces, spawns and report for a model whose columns have been analysed on grid A.G.
 * opts: seed ({ x, z } or none = the biggest walkable area), ffaCount, teams (bool), teamCount, groundY, report (bool).
 * Returns { pieces, stats, spawns: { ffa, team0, team1 }, base, seed, report, warn, text (packWalls), grid }.
 */
export function convert(model, A, opts = {}, progress = () => {}) {
  const { G } = A;
  progress(0.45, 'Walking the map from the start point');
  const rf = reachFrom(A, opts.seed && opts.seed.x, opts.seed && opts.seed.z);
  if (!rf) throw new Error('No floor a player could stand on was found. Check the up direction and the scale.');
  const F = fieldsOf(model, A, rf.reach, opts, progress);
  const R = buildPieces(F, G, opts, progress);
  const pieces = [], warn = [];
  let dropped = 0;
  for (const p of R.pieces) { const c = cleanWallPiece(p, G.size + 4); if (c.wall) pieces.push(c.wall); else dropped++; }
  if (dropped) warn.push(`${dropped} pieces were left out because they did not fit the editor's rules.`);
  progress(0.92, 'Choosing spawn points');
  const sp = chooseSpawns(R, F, G, pieces, opts, rf.seed);
  warn.push(...sp.warn);
  const report = opts.report === false ? null : makeReport(model, A, R, pieces, opts, progress);
  progress(1, 'Done');
  return { pieces, stats: { ...R.stats, pieces: pieces.length, reachableCells: rf.cells, floorCells: report ? report.floorCells : 0 }, spawns: { ffa: sp.ffa, team0: sp.team0 || [], team1: sp.team1 || [], hidden: sp.hidden }, base: R.base, seed: rf.seed, report, warn, text: packWalls(pieces), grid: { size: G.size, cell: G.cell, N: G.N }, hf: R.hf, P: R.P };
}

/**
 * Everything in one call. Starts on the finest grid that is affordable and, when there are more pieces than the editor allows, runs again on a
 * coarser one. opts as prepareModel and convert, plus `cell` to force a cell size. progress(fraction, text) is optional.
 */
export function autoConvert(scene, opts = {}, progress = () => {}) {
  const model = prepareModel(scene, opts);
  if (!model.n) throw new Error('The model has no surfaces to use.');
  let level = opts.cell ? [0.25, 0.5, 1].indexOf(opts.cell) : levelFor(model.size);
  if (level < 0) level = levelFor(model.size);
  for (; level <= 2; level++) {
    const G = makeGrid(model.size, cellFor(model.size, level));
    const sub = (a, b) => (f, t) => progress(a + (b - a) * f, t);
    const A = analyse(model, G, sub(0, 0.3));
    const r = convert(model, A, opts, sub(0.3, 1));
    if (r.pieces.length <= PIECE_BUDGET || level === 2 || opts.cell) {
      if (r.pieces.length > MAX_PIECES) throw new Error(`The map needs ${r.pieces.length} pieces and a map can have ${MAX_PIECES}. Make the arena smaller or the model simpler.`);
      return { model, A, result: r, level };
    }
    progress(0, `${r.pieces.length} pieces is too many; trying bigger cells`);
  }
  throw new Error('The map needs too many pieces.');
}
