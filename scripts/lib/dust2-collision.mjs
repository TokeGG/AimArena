// Turns the Dust2 model into the game's collision pieces (the map editor's boxes, ramps and walkways) on a 0.25 m grid.
//
//   1. floors: every surface a player can stand on (not too steep, a body's height of free space above it) and walk to from the spawns
//      (steps of at most 18 units, thin walls and fences in the way stop the walk);
//   2. everything else is solid. Its height is the model's own (crate tops, wall tops, rims) or, where the model is hollow, that of the
//      nearest wall face;
//   3. floors become flat or sloped ramp pieces (planes fitted to the real heights: a staircase becomes one slope through its treads),
//      bridges and low ceilings become walkways, solid ground becomes boxes; neighbouring cells with the same description are merged.
import * as G from './dust2-geom.mjs';

const { GW, GH, X0, Z0, CELL_U, U, YS, SIZE, OX, OZ, HEAD_U, STEP_U, WALK_NY } = G;
export const CELL = G.CELL;
export const N = Math.round(2 * SIZE / CELL); // game grid: cells per side (608)
const OFF_I = Math.round((X0 / U + OX + SIZE) / CELL), OFF_J = Math.round((Z0 / U + OZ + SIZE) / CELL); // model cell (i, j) is game cell (i + OFF_I, j + OFF_J)
export const gx = (gi) => -SIZE + (gi + 0.5) * CELL, gz = (gj) => -SIZE + (gj + 0.5) * CELL; // cell centres in metres
export const SEEDS = [[-1661, 634]]; // model-space points on the floor where the walk starts (the T side)
const MAX_H = 20; // the tallest piece, metres
const SLICES = 100, SLICE_U = 0.2 / G.YS; // window scan: slices of 0.2 m
const WINDOW_SPAN = 12; // the thickest wall (in cells) that is scanned for openings

/** Floors, walkable reach, thin walls: everything the piece builder needs, per model cell. */
export function analyse(model, seeds = SEEDS) {
  const { hits, solids } = G.buildColumns(model.tris);
  const walls = new G.Walls(model.tris);
  const floors = new Array(GW * GH);
  for (let k = 0; k < GW * GH; k++) {
    const S = solids[k], f = [];
    for (let i = 0; i < S.length; i++) {
      if (!Number.isFinite(S[i].t)) continue;
      const above = i > 0 ? S[i - 1] : null;
      f.push({ h: S[i].t, head: above ? above.b - S[i].t : Infinity, ny: S[i].ny, b: S[i].b, up: above });
    }
    floors[k] = f;
  }
  const mx = (i) => X0 + (i + 0.5) * CELL_U, mz = (j) => Z0 + (j + 0.5) * CELL_U;
  const blockedEdge = (a, b, ha, hb) => {
    const ia = a % GW, ja = (a - ia) / GW, ib = b % GW, jb = (b - ib) / GW, M = Math.max(ha, hb);
    for (const [lo, hi] of walls.cross(mx(ia), mz(ja), mx(ib), mz(jb))) if (hi > M + 8 && lo < M + 60) return hi;
    return 0;
  };
  const standable = (f) => f.head >= HEAD_U && f.ny >= WALK_NY;
  const reach = floors.map((f) => f.map(() => 0));
  for (const [sx, sz] of seeds) {
    const c0 = Math.floor((sz - Z0) / CELL_U) * GW + Math.floor((sx - X0) / CELL_U);
    const k0 = floors[c0].findIndex(standable);
    if (k0 < 0) throw new Error(`no floor at the seed ${sx},${sz}`);
    const q = [[c0, k0]]; reach[c0][k0] = 1;
    while (q.length) {
      const [c, k] = q.pop(), f = floors[c][k], ix = c % GW, iz = (c - ix) / GW;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = ix + dx, z = iz + dz;
        if (x < 0 || z < 0 || x >= GW || z >= GH) continue;
        const cc = z * GW + x;
        floors[cc].forEach((g, kk) => { if (!reach[cc][kk] && standable(g) && Math.abs(g.h - f.h) <= STEP_U && !blockedEdge(c, cc, f.h, g.h)) { reach[cc][kk] = 1; q.push([cc, kk]); } });
      }
    }
  }
  return { hits, solids, floors, reach, walls, blockedEdge, mx, mz, mesh: new G.MeshRay(model.tris) };
}

/** A grid of the game's size filled with one value. */
const grid = (Type, v = 0) => new Type(N * N).fill(v);
const gidx = (i, j) => (j + OFF_J) * N + (i + OFF_I); // model cell -> game cell

/**
 * Per game cell: the floor (model units, NaN where there is none), what hangs over it, bridge decks, solid tops.
 * `base` is the height that becomes y = 0 (the lowest floor).
 */
export function fields(model, A) {
  const { floors, reach, walls, blockedEdge } = A;
  const floor = grid(Float32Array, NaN), deckBottom = grid(Float32Array, NaN), deckTop = grid(Float32Array, NaN), ceilB = grid(Float32Array, NaN), ceilT = grid(Float32Array, NaN), own = grid(Float32Array, NaN);
  const cellOfModel = new Int32Array(GW * GH).fill(-1);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) { const gi = i + OFF_I, gj = j + OFF_J; if (gi >= 0 && gj >= 0 && gi < N && gj < N) cellOfModel[j * GW + i] = gj * N + gi; }
  for (let c = 0; c < GW * GH; c++) {
    const g = cellOfModel[c];
    if (g < 0) continue;
    const R = [];
    floors[c].forEach((f, k) => { if (A.reach[c][k]) R.push(f); });
    R.sort((a, b) => a.h - b.h);
    if (R.length) {
      floor[g] = R[0].h;
      if (R.length > 1) { deckBottom[g] = R[1].b; deckTop[g] = R[1].h; }
      else if (R[0].up) { ceilB[g] = R[0].up.b; ceilT[g] = R[0].up.t; }
    }
    // tops of solid things here (crates, rims, wall tops), for the cells that are not floor
    let top = -Infinity;
    for (const f of floors[c]) if (Number.isFinite(f.h)) top = Math.max(top, f.h);
    if (top > -Infinity) own[g] = top;
  }
  let base = Infinity;
  for (let g = 0; g < N * N; g++) if (floor[g] < base) base = floor[g];
  // thin walls between two floor cells: the cell nearer to the face becomes solid
  const thin = grid(Float32Array, NaN);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const c = j * GW + i, g = cellOfModel[c];
    if (g < 0 || Number.isNaN(floor[g])) continue;
    const ha = floor[g];
    for (const [dx, dz] of [[1, 0], [0, 1]]) {
      const i2 = i + dx, j2 = j + dz;
      if (i2 >= GW || j2 >= GH) continue;
      const g2 = cellOfModel[j2 * GW + i2];
      if (g2 < 0 || Number.isNaN(floor[g2])) continue;
      const hb = floor[g2];
      if (Math.abs(ha - hb) > STEP_U) continue; // not a walk anyway
      const hi = blockedEdge(c, j2 * GW + i2, ha, hb);
      if (hi) { const t = Math.max(hi, ha, hb); const tgt = ((i + j) & 1) ? g : g2; thin[tgt] = Math.max(Number.isNaN(thin[tgt]) ? -Infinity : thin[tgt], t); }
    }
  }
  // face tops: the highest point of any near-vertical face in each cell (for walls whose top is not drawn)
  const faceTop = grid(Float32Array, NaN);
  for (const s of walls.segs) {
    let top = -Infinity; for (const p of s.pts) top = Math.max(top, p[1]);
    const steps = Math.max(1, Math.ceil(s.len / (CELL_U / 2)));
    for (let k = 0; k <= steps; k++) {
      const t = (k / steps) * s.len, x = s.px + s.ux * t, z = s.pz + s.uz * t;
      const gi = Math.floor((x - X0) / CELL_U) + OFF_I, gj = Math.floor((z - Z0) / CELL_U) + OFF_J;
      if (gi < 0 || gj < 0 || gi >= N || gj >= N) continue;
      const g = gj * N + gi;
      if (!(faceTop[g] >= top)) faceTop[g] = top;
    }
  }
  // openings in walls (windows, gaps in fences): for every straight line from one floor cell to the next across solid cells, which heights
  // are free of the model's faces. SLICES slices of 0.2 m above the base; `closed` marks a slice a face blocks.
  const windows = new Map();
  const isP = (g) => !Number.isNaN(floor[g]) && Number.isNaN(thin[g]);
  const mesh = A.mesh;
  for (let gj = 0; gj < N; gj++) for (let gi = 0; gi < N; gi++) {
    const g = gj * N + gi;
    if (!isP(g)) continue;
    for (const [dx, dz] of [[1, 0], [0, 1]]) {
      let k = 1, g2 = -1;
      for (; k <= WINDOW_SPAN; k++) {
        const x = gi + dx * k, z = gj + dz * k;
        if (x >= N || z >= N) break;
        const gg = z * N + x;
        if (isP(gg)) { g2 = gg; break; }
      }
      if (g2 < 0 || k < 2) continue;
      const lo = Math.max(floor[g], floor[g2]);
      const ax = (-SIZE + (gi + 0.5) * CELL - OX) * U, az = (-SIZE + (gj + 0.5) * CELL - OZ) * U;
      const len = k * CELL_U, closed = new Uint8Array(SLICES);
      for (let s = 0; s < SLICES; s++) {
        const y = base + (s + 0.5) * SLICE_U;
        if (y < lo + 4) { closed[s] = 1; continue; }
        if (mesh.first(ax, y, az, dx, 0, dz, len) < len) closed[s] = 1;
      }
      for (let t = 1; t < k; t++) {
        const gc = (gj + dz * t) * N + gi + dx * t;
        const cur = windows.get(gc);
        if (!cur) windows.set(gc, closed.slice()); else for (let s = 0; s < SLICES; s++) cur[s] |= closed[s];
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
export function layeredRects(key, cap = 24) {
  const levels = [...new Set(key)].filter((k) => k > 0).sort((a, b) => b - a);
  const done = new Uint8Array(N * N), out = [];
  const byLevel = new Map(levels.map((l) => [l, []]));
  for (let c = 0; c < N * N; c++) if (key[c] > 0) byLevel.get(key[c]).push(c);
  for (const L of levels) {
    for (const c0 of byLevel.get(L)) {
      if (done[c0]) continue;
      const i = c0 % N, j = (c0 - i) / N;
      const fits = (c) => key[c] >= L;
      // the run to the right: stop after `cap` cells that are already solid, and end on a cell that still needs covering
      let w = 1, lastNeed = 1, over = 0;
      while (i + w < N && fits(c0 + w)) { const need = key[c0 + w] === L && !done[c0 + w]; over = need ? 0 : over + 1; if (over > cap) break; w++; if (need) lastNeed = w; }
      w = lastNeed;
      let h = 1, lastRow = 1;
      outer: for (; j + h < N; h++) {
        let need = false;
        for (let x = 0; x < w; x++) { const cc = (j + h) * N + i + x; if (!fits(cc)) break outer; if (key[cc] === L && !done[cc]) need = true; }
        if (need) lastRow = h + 1;
        else if (h + 1 - lastRow > cap) break;
      }
      h = lastRow;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const cc = (j + y) * N + i + x; if (key[cc] === L) done[cc] = 1; }
      out.push({ i, j, w, h, key: L });
    }
  }
  return out;
}

/** Merge cells with the same non-zero key into rectangles (rows first, then down while whole rows match). */
export function rectsOf(key, valid = (k) => k !== 0) {
  const used = new Uint8Array(N * N), out = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const c = j * N + i;
    if (used[c] || !valid(key[c])) continue;
    const k = key[c];
    let w = 1;
    while (i + w < N && !used[c + w] && key[c + w] === k) w++;
    let h = 1;
    outer: for (; j + h < N; h++) { for (let x = 0; x < w; x++) { const cc = (j + h) * N + i + x; if (used[cc] || key[cc] !== k) break outer; } }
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
export function planes(hf, skip, { tolFlat = 0.09, tolSlope = 0.2, maxSlope = 1.0, minRise = 0.4, treadMax = 4, solidTop = null, margin = 0.4, cap = 10 } = {}) {
  const used = Uint8Array.from(skip), out = [];
  const SLOPES = [1, 2, 3, 4, 6, 8, 12, 16];
  // 2 = a floor cell on the plane (needs covering), 1 = solid cell the plane may run over, 0 = no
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
    // a rectangle of `w` x `h` cells in the plane value(t, k) given as a function of the cell's offsets (dx, dz)
    const grow = (kind, planeAt, tol, runAxis, maxRun) => {
      // run along the slope axis first (for flat: along x)
      let L = 1, last = 1, over = 0, flatRun = 0;
      for (; L < maxRun; L++) {
        const dx = runAxis === 'x' ? L : 0, dz = runAxis === 'x' ? 0 : L;
        const cc = (j + dz) * N + i + dx;
        const f = fit(cc, planeAt(dx, dz), tol);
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
      // then sideways: whole rows (or columns) of the run have to fit
      let W = 1, lastW = 1, overW = 0;
      for (; ; W++) {
        let any = false, all = true;
        for (let t = 0; t < L; t++) {
          const dx = runAxis === 'x' ? t : W, dz = runAxis === 'x' ? W : t;
          const ii = i + dx, jj = j + dz;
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
      for (let t = 0; t < L; t++) for (let u = 0; u < W; u++) {
        const dx = runAxis === 'x' ? t : u, dz = runAxis === 'x' ? u : t;
        if (fit((j + dz) * N + i + dx, planeAt(dx, dz), tol) === 2) score++;
      }
      return runAxis === 'x' ? { kind, w: L, h: W, score } : { kind, w: W, h: L, score };
    };
    take({ ...grow('flat', () => h0, tolFlat, 'x', N), });
    for (const axis of ['x', 'z']) {
      const step = axis === 'x' ? 1 : N, lim = axis === 'x' ? N - i : N - j;
      for (const k of SLOPES) {
        if (k >= lim) break;
        const c1 = c + k * step;
        if (!free(c1)) continue;
        const s = (hf[c1] - h0) / k; // metres per cell
        if (Math.abs(s) < 0.012 || Math.abs(s) > maxSlope * CELL * 1.04) continue;
        const cand = grow(axis, (dx, dz) => h0 + s * (axis === 'x' ? dx : dz), tolSlope, axis, lim);
        if ((axis === 'x' ? cand.w : cand.h) < 3 || Math.abs(s) * (axis === 'x' ? cand.w : cand.h) < minRise) continue;
        cand.s = s; cand.h0 = h0;
        take(cand);
      }
    }
    const cand = best;
    const cells = [];
    for (let y = 0; y < cand.h; y++) for (let x = 0; x < cand.w; x++) {
      const cc = (j + y) * N + i + x;
      const ph = cand.kind === 'flat' ? h0 : h0 + cand.s * (cand.kind === 'x' ? x : y);
      if (fit(cc, ph, cand.kind === 'flat' ? tolFlat : tolSlope) === 2) { cells.push(cc); used[cc] = 1; }
    }
    out.push(fitPiece(hf, cells, i, j, cand));
  }
  return out;
}

/** Least-squares plane through a rectangle's cells (along its slope axis only), as piece fields. */
function fitPiece(hf, cells, i, j, cand) {
  const { w, h, kind } = cand;
  let a, s = 0;
  if (kind === 'flat') {
    let lo = Infinity, hi = -Infinity; for (const c of cells) { lo = Math.min(lo, hf[c]); hi = Math.max(hi, hf[c]); }
    a = (lo + hi) / 2;
  } else {
    // value = a + s * t where t is the cell index along the axis
    let st = 0, sv = 0, stt = 0, stv = 0, n = 0;
    for (const c of cells) { const ci = c % N, cj = (c - ci) / N, t = kind === 'x' ? ci - i : cj - j; st += t; sv += hf[c]; stt += t * t; stv += t * hf[c]; n++; }
    const det = n * stt - st * st;
    s = Math.abs(det) < 1e-9 ? 0 : (n * stv - st * sv) / det;
    a = (sv - s * st) / n;
  }
  // heights at the piece's edges: a at the first cell's centre
  let lowEdge, highEdge, dir;
  const len = kind === 'x' ? w : kind === 'z' ? h : 1;
  if (kind === 'flat') { lowEdge = highEdge = a; dir = 'px'; }
  else {
    const e0 = a - s * 0.5, e1 = a + s * (len - 0.5);
    if (kind === 'x') { dir = s >= 0 ? 'px' : 'nx'; } else { dir = s >= 0 ? 'pz' : 'nz'; }
    lowEdge = Math.min(e0, e1); highEdge = Math.max(e0, e1);
  }
  return { i, j, w, h, kind, ramp: dir, y0: lowEdge, top: highEdge };
}

// ------------------------------------------------------------------ pieces

const r2 = (v) => Math.round(v * 100) / 100;
const cellBox = (r) => ({ minX: r2(-SIZE + r.i * CELL), maxX: r2(-SIZE + (r.i + r.w) * CELL), minZ: r2(-SIZE + r.j * CELL), maxZ: r2(-SIZE + (r.j + r.h) * CELL) });

/** Chebyshev distance (in cells) from the floor cells, up to `max`. */
function distanceFrom(mask, max) {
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

/** The collision pieces. Returns { pieces, base, stats, P (floor mask), hf, wallM (solid tops in metres) }. */
export function buildPieces(F, opts = {}) {
  const { floor, deckBottom, deckTop, ceilB, ceilT, own, thin, faceTop, base } = F;
  const toM = (u) => (u - base) * YS;
  const P = new Uint8Array(N * N), hf = grid(Float32Array, NaN);
  for (let c = 0; c < N * N; c++) if (!Number.isNaN(floor[c]) && Number.isNaN(thin[c])) { P[c] = 1; hf[c] = toM(floor[c]); }
  const dist = distanceFrom(P, 40);
  const pieces = [];
  const stats = { floors: 0, ramps: 0, flats: 0, decks: 0, ceilings: 0, solids: 0 };

  // ---- solid cells: height of whatever is there (metres)
  const wallM = grid(Float32Array, NaN);
  const known = [];
  for (let c = 0; c < N * N; c++) {
    if (P[c]) continue;
    let t = -Infinity;
    if (!Number.isNaN(own[c])) t = Math.max(t, own[c]);
    if (!Number.isNaN(faceTop[c])) t = Math.max(t, faceTop[c]);
    else { // a wall face stands on the line between two cells: both sides get its height
      const i = c % N, j = (c - i) / N;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = i + di, y = j + dj; if (x >= 0 && y >= 0 && x < N && y < N && !Number.isNaN(faceTop[y * N + x]) && P[y * N + x]) t = Math.max(t, faceTop[y * N + x]); }
    }
    if (!Number.isNaN(thin[c])) t = Math.max(t, thin[c]);
    if (t > -Infinity) { wallM[c] = toM(t); known.push(c); }
  }
  // the model is hollow behind its walls: fill from the nearest known height (rings outwards from the known cells)
  {
    const q = known.slice();
    for (let h = 0; h < q.length; h++) {
      const c = q[h], i = c % N, j = (c - i) / N;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = i + di, y = j + dj;
        if (x < 0 || y < 0 || x >= N || y >= N) continue;
        const cc = y * N + x;
        if (!P[cc] && Number.isNaN(wallM[cc])) { wallM[cc] = wallM[c]; q.push(cc); }
      }
    }
  }
  // a solid cell is at least as high as the floor next to it (so it still stops whoever stands there)
  for (let c = 0; c < N * N; c++) {
    if (!P[c]) continue;
    const i = c % N, j = (c - i) / N;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const x = i + di, y = j + dj;
      if (x < 0 || y < 0 || x >= N || y >= N) continue;
      const cc = y * N + x;
      if (!P[cc] && !(wallM[cc] >= hf[c] + 0.6)) wallM[cc] = hf[c] + 0.6;
    }
  }
  // quantise: fine next to the floor, coarse far away
  // the height of the floor nearest each solid cell, to tell a low step or crate (which a player can jump onto: exact heights) from a wall
  const floorNear = new Float32Array(N * N).fill(NaN);
  {
    const q = [];
    for (let c = 0; c < N * N; c++) if (P[c]) { floorNear[c] = hf[c]; q.push(c); }
    for (let h = 0; h < q.length; h++) {
      const c = q[h], i = c % N, j = (c - i) / N;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = i + di, y = j + dj;
        if (x >= 0 && y >= 0 && x < N && y < N && Number.isNaN(floorNear[y * N + x]) && dist[y * N + x] <= 6) { floorNear[y * N + x] = floorNear[c]; q.push(y * N + x); }
      }
    }
  }
  const solidKey = new Int32Array(N * N);
  for (let c = 0; c < N * N; c++) {
    if (P[c]) continue;
    let t = Number.isNaN(wallM[c]) ? 6 : wallM[c];
    const d = dist[c], low = d <= 6 && t - floorNear[c] <= 1.55 && t - floorNear[c] > 0; // something a jump gets onto
    const q = low ? 0.25 : d <= 16 ? 0.5 : d <= 48 ? 1 : 2;
    t = Math.min(MAX_H, Math.max(0.5, (low ? Math.round(t / q) : d <= 4 ? Math.ceil(t / q - 1e-6) : Math.round(t / q)) * q)); // next to the floor: round up (it must stop people); farther out: nearest
    solidKey[c] = Math.round(t * 100);
  }
  // walls with windows: solid below the sill (and a lintel above the opening) instead of solid all the way up
  const sillKey = new Int32Array(N * N), lintelKey = new Int32Array(N * N);
  for (const [c, closed] of F.windows) {
    if (P[c] || !solidKey[c]) continue;
    const top = solidKey[c] / 100;
    let s0 = -1, s1 = -1;
    for (let s = 0; s < closed.length; s++) {
      if (s * 0.2 >= top) break;
      if (!closed[s]) { if (s0 < 0) s0 = s; s1 = s + 1; } else if (s0 >= 0) break;
    }
    if (s0 < 0 || (s1 - s0) * 0.2 < 0.4) continue; // no opening worth a gap: the wall stays solid
    const sill = Math.floor(s0 * 0.2 * 4) / 4, lintel = Math.ceil(s1 * 0.2 * 4) / 4;
    if (lintel >= top - 0.05) solidKey[c] = 0; else { lintelKey[c] = Math.round(Math.max(lintel, 2.2) * 4) * 4096 + Math.round(top * 4); solidKey[c] = 0; }
    if (sill >= 0.4) sillKey[c] = Math.round(sill * 100);
    stats.windowCells = (stats.windowCells || 0) + 1;
  }
  const solidTop = grid(Float32Array, NaN);
  for (let c = 0; c < N * N; c++) if (solidKey[c]) solidTop[c] = solidKey[c] / 100; else if (sillKey[c]) solidTop[c] = sillKey[c] / 100;
  for (const r of layeredRects(solidKey)) {
    const h = r.key / 100;
    pieces.push({ ...cellBox(r), h, kind: h < 2 ? 'low' : 'cover' });
    stats.solids++;
  }
  for (const r of layeredRects(sillKey)) { const h = r.key / 100; pieces.push({ ...cellBox(r), h, kind: h < 2 ? 'low' : 'cover' }); stats.sills = (stats.sills || 0) + 1; }
  for (const r of rectsOf(lintelKey)) {
    const y0 = Math.floor(r.key / 4096) / 4, top = Math.max(y0 + 0.3, (r.key % 4096) / 4);
    pieces.push({ ...cellBox(r), h: Math.min(MAX_H, top), kind: 'walkway', y0, roof: true });
    stats.lintels = (stats.lintels || 0) + 1;
  }

  // ---- floors: flat and sloped ramps over everything above the ground
  const skip = new Uint8Array(N * N);
  for (let c = 0; c < N * N; c++) if (!P[c] || hf[c] <= 0.4) skip[c] = 1; // a floor under 0.4 m is the ground
  const fl = planes(hf, skip, { solidTop, ...opts.planes });
  for (const r of fl) {
    const y0 = Math.max(0, r.y0), top = Math.max(y0, r.top);
    pieces.push({ ...cellBox(r), h: r2(top), kind: 'ramp', ramp: r.ramp, y0: r2(r.kind === 'flat' ? top : y0) });
    stats.floors++; if (r.kind === 'flat') stats.flats++; else stats.ramps++;
  }

  // ---- bridges: decks above a lower floor
  const deckKey = new Int32Array(N * N);
  for (let c = 0; c < N * N; c++) {
    if (Number.isNaN(deckTop[c]) || !P[c]) continue;
    const top = Math.round(toM(deckTop[c]) * 20) / 20, bot = Math.min(top - 0.2, Math.max(hf[c] + 1.9, Math.floor(toM(deckBottom[c]) * 10) / 10));
    deckKey[c] = Math.round(top * 20) * 4096 + Math.round(Math.max(2.2, bot) * 10);
  }
  for (const r of rectsOf(deckKey)) {
    const top = Math.floor(r.key / 4096) / 20, y0 = (r.key % 4096) / 10;
    pieces.push({ ...cellBox(r), h: top, kind: 'walkway', y0 });
    stats.decks++;
  }

  // ---- ceilings and lintels over floors
  const ceilKey = new Int32Array(N * N);
  for (let c = 0; c < N * N; c++) {
    if (!P[c] || Number.isNaN(ceilB[c]) || !Number.isNaN(deckTop[c])) continue;
    const y0 = toM(ceilB[c]);
    if (y0 - hf[c] > 6) continue; // high roofs over open yards: nobody can see or shoot them from below
    const y0q = Math.max(2.5, Math.ceil(y0 * 2 - 1e-6) / 2);
    const topM = Number.isFinite(ceilT[c]) ? toM(ceilT[c]) : y0q + 1;
    const topq = Math.min(MAX_H, Math.max(y0q + 0.5, Math.ceil(topM)));
    ceilKey[c] = Math.round(topq * 4) * 4096 + Math.round(y0q * 2);
  }
  for (const r of rectsOf(ceilKey)) {
    const top = Math.floor(r.key / 4096) / 4, y0 = (r.key % 4096) / 2;
    pieces.push({ ...cellBox(r), h: top, kind: 'walkway', y0, roof: true });
    stats.ceilings++;
  }
  return { pieces, base, stats, P, hf, wallM, dist };
}

// ------------------------------------------------------------------ spawns

/** Per floor cell: how many cells away the nearest cell without floor is (up to 12). */
export function clearance(R) {
  const open = new Uint8Array(N * N);
  for (let c = 0; c < N * N; c++) open[c] = R.P[c] ? 0 : 1;
  return distanceFrom(open, 12);
}

/**
 * Free-for-all spawns: flat floor with room around it, spread over the whole map by taking, one after another, the spot farthest from
 * the ones already chosen (starting at the T and CT ends, the two sites and mid).
 */
export function chooseSpawns(R, F, count = 26, minGap = 11) {
  const { P, hf } = R;
  const near = (x, z) => ({ i: Math.floor((x + SIZE) / CELL), j: Math.floor((z + SIZE) / CELL) });
  const clear = clearance(R);
  const ok = new Uint8Array(N * N);
  for (let j = 3; j < N - 3; j++) for (let i = 3; i < N - 3; i++) {
    const c = j * N + i;
    if (!P[c] || clear[c] < 7 || !Number.isNaN(F.deckTop[c]) || (!Number.isNaN(F.ceilB[c]) && hf[c] < 2.4)) continue; // (not under a deck or a low ceiling down in the pit)
    let flat = true;
    for (let dj = -3; dj <= 3 && flat; dj += 3) for (let di = -3; di <= 3; di += 3) if (!(Math.abs(hf[c + dj * N + di] - hf[c]) <= 0.12)) { flat = false; break; }
    if (flat) ok[c] = 1;
  }
  const cand = [];
  for (let c = 0; c < N * N; c++) if (ok[c]) cand.push(c);
  const pos = (c) => { const i = c % N, j = (c - i) / N; return [gx(i), gz(j)]; };
  const pick = [];
  const addNear = (x, z) => { // the candidate nearest a wanted spot
    let best = -1, bd = Infinity;
    for (const c of cand) { const [px, pz] = pos(c), d = Math.hypot(px - x, pz - z); if (d < bd) { bd = d; best = c; } }
    if (best >= 0 && !pick.includes(best)) pick.push(best);
  };
  for (const [x, z] of (R.seedSpots || [])) addNear(x, z);
  const minD = (c) => { let m = Infinity; const [x, z] = pos(c); for (const p of pick) { const [qx, qz] = pos(p); m = Math.min(m, Math.hypot(x - qx, z - qz)); } return m; };
  while (pick.length < count) {
    let best = -1, bd = -1;
    for (const c of cand) { const d = minD(c); if (d > bd) { bd = d; best = c; } }
    if (best < 0 || bd < minGap) break;
    pick.push(best);
  }
  return pick.map((c) => { const [x, z] = pos(c); return { x: +x.toFixed(2), z: +z.toFixed(2) }; });
}
