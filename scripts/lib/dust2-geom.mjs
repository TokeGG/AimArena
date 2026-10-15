// Reads the Sketchfab Dust2 model and works out, on a 0.25 m grid, where a player can stand and what is solid.
// Shared by scripts/dust2-build.mjs (writes the arena pack and the collision pieces) and scripts/dust2-verify.mjs (compares the two).
//
// Model space: the file's root node turns the scene upside down; undoing that gives x east, "up" = -y, z' = -z (north is -z', the top of the
// radar). One model unit is 1/36 m (a player is 72 units tall; the game's body, speed and jump come out at the same numbers as Counter-Strike's).
import { readFileSync } from 'node:fs';
import { parseGlb, readAccessor } from './glb.mjs';

export const U = 36; // model units per metre across (x and z)
export const YS = 0.0275; // metres per model unit upwards: a touch under 1/36, so a 16-unit stair riser is exactly 0.44 m (the game steps up 0.45 m) and floors on 8-unit levels come out in whole centimetres
export const CELL_U = 9; // grid cell = 0.25 m
export const CELL = CELL_U / U;
export const X0 = -2565, Z0 = -3780; // model-space corner of the grid (a multiple of the cell)
export const GW = Math.ceil(4500 / CELL_U), GH = Math.ceil(5330 / CELL_U);
export const OX = 9, OZ = 31; // metres: game x = model x / 36 + OX, game z = model z' / 36 + OZ (keeps every cell edge on a 0.25 m line)
export const SIZE = 76; // arena half-extent in metres
/** Materials that are credits, adverts and blank placeholders: left out of the arena. */
export const DROP_MATS = new Set([5, 6, 10, 11, 17, 23]);
/** Light tubes and pipes: drawn, but not solid. */
export const DECOR_MATS = new Set([26, 27]);
export const HEAD_U = 66; // free height a player needs (a body is 1.8 m = 64.8 units)
export const STEP_U = 18; // the biggest step between neighbouring floor cells that is still walked (the game steps 0.45 m = 16 units, plus a little for stairs)
export const WALK_NY = 0.69; // steepest walkable surface (a rise of 1 per 1 run)

export const toGame = (x, up, z, base = 0) => [x / U + OX, (up - base) * YS, z / U + OZ];

/** The model as triangles in model space (x, up, z'), with the material of each. */
export function loadModel(path) {
  const { json, bin } = parseGlb(readFileSync(path));
  const prims = [];
  for (const node of json.nodes) {
    if (node.mesh === undefined) continue;
    for (const pr of json.meshes[node.mesh].primitives) {
      const P = readAccessor({ json, bin }, pr.attributes.POSITION).data, Nn = readAccessor({ json, bin }, pr.attributes.NORMAL).data;
      const UV = readAccessor({ json, bin }, pr.attributes.TEXCOORD_0).data;
      const I = pr.indices !== undefined ? readAccessor({ json, bin }, pr.indices).data : Uint32Array.from({ length: P.length / 3 }, (_, i) => i);
      const pos = new Float32Array(P.length), nrm = new Float32Array(P.length);
      for (let i = 0; i < P.length; i += 3) { pos[i] = P[i]; pos[i + 1] = -P[i + 1]; pos[i + 2] = -P[i + 2]; nrm[i] = Nn[i]; nrm[i + 1] = -Nn[i + 1]; nrm[i + 2] = -Nn[i + 2]; }
      prims.push({ mat: pr.material, pos, nrm, uv: UV, idx: I });
    }
  }
  const tris = [];
  for (const p of prims) {
    if (DROP_MATS.has(p.mat)) continue;
    for (let t = 0; t < p.idx.length; t += 3) {
      const v = [0, 1, 2].map((k) => { const i = p.idx[t + k] * 3; return [p.pos[i], p.pos[i + 1], p.pos[i + 2]]; });
      const n = normalOf(v);
      if (n[3] > 1e-6) tris.push({ v, n, mat: p.mat, decor: DECOR_MATS.has(p.mat) });
    }
  }
  const leaves = markDoorLeaves(tris);
  return { json, bin, prims, tris, leaves };
}

/**
 * The model's door leaves (mid, long and B doors) stand open at an angle in the doorways: thin slabs, two faces a few units apart. They
 * would leave only a narrow zig-zag way through, so they get no collision (like the lamps): the doorways are open. Returns how many
 * faces were set aside.
 */
export function markDoorLeaves(tris) {
  const vt = [];
  tris.forEach((t, k) => {
    if (t.decor || Math.abs(t.n[1]) > 0.1 || t.n[3] < 100) return;
    const hn = Math.hypot(t.n[0], t.n[2]), nx = t.n[0] / hn, nz = t.n[2] / hn;
    if (Math.abs(nx) < 0.2 || Math.abs(nz) < 0.2) return; // only the angled ones: doors swung open
    const xs = t.v.map((p) => p[0]), zs = t.v.map((p) => p[2]), ys = t.v.map((p) => p[1]);
    vt.push({ k, nx, nz, d: nx * t.v[0][0] + nz * t.v[0][2], x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), lo: Math.min(...ys), hi: Math.max(...ys), v0: t.v[0] });
  });
  const boxes = [];
  for (let i = 0; i < vt.length; i++) for (let j = i + 1; j < vt.length; j++) {
    const a = vt[i], b = vt[j];
    if (a.nx * b.nx + a.nz * b.nz > -0.99 || a.x1 < b.x0 - 12 || b.x1 < a.x0 - 12 || a.z1 < b.z0 - 12 || b.z1 < a.z0 - 12 || a.hi < b.lo || b.hi < a.lo) continue;
    const dist = Math.abs(a.nx * b.v0[0] + a.nz * b.v0[2] - a.d);
    if (dist < 1 || dist > 12) continue;
    boxes.push([Math.min(a.x0, b.x0) - 14, Math.max(a.x1, b.x1) + 14, Math.min(a.z0, b.z0) - 14, Math.max(a.z1, b.z1) + 14]);
    tris[a.k].decor = tris[b.k].decor = true;
  }
  let n = 0;
  for (const t of tris) {
    if (t.decor) { n++; continue; }
    const cx = (t.v[0][0] + t.v[1][0] + t.v[2][0]) / 3, cz = (t.v[0][2] + t.v[1][2] + t.v[2][2]) / 3;
    const len = Math.max(...[[0, 1], [1, 2], [2, 0]].map(([i, j]) => Math.hypot(t.v[i][0] - t.v[j][0], t.v[i][2] - t.v[j][2])));
    if (len <= 14 && boxes.some((b) => cx > b[0] && cx < b[1] && cz > b[2] && cz < b[3])) { t.decor = true; n++; } // a leaf's end cap, top and bottom edges
  }
  return n;
}

/** A triangle narrower than THIN_U (its shortest altitude): an edge of something, not a surface to stand under or on. */
export const THIN_U = 10;
export function thinTri(v, n) {
  const e = [[0, 1], [1, 2], [2, 0]].map(([i, j]) => Math.hypot(v[i][0] - v[j][0], v[i][1] - v[j][1], v[i][2] - v[j][2]));
  return 2 * n[3] / Math.max(...e) < THIN_U;
}

/** Unit normal and area of a triangle [[x,y,z]*3]. */
export function normalOf(v) {
  const [a, b, c] = v;
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz);
  return l > 0 ? [nx / l, ny / l, nz / l, l / 2] : [0, 1, 0, 0];
}

const cellCx = (i) => X0 + (i + 0.5) * CELL_U, cellCz = (j) => Z0 + (j + 0.5) * CELL_U;

/**
 * Per grid column: the surfaces a vertical line meets. Where the model is a hollow shell (only the faces that border open space are
 * drawn, as in a compiled map), going down a column the faces alternate between "top of something solid" (facing up) and "underside"
 * (facing down); a state machine over them gives the solid stretches of the column.
 * Returns { hits, solids } where solids[c] = [[bottom, top]...] from the top down (bottom may be -Infinity, top may be Infinity).
 */
export function buildColumns(tris) {
  const hits = Array.from({ length: GW * GH }, () => null);
  for (const { v, n, decor } of tris) {
    if (decor || Math.abs(n[1]) < 0.02) continue;
    const [a, b, c] = v;
    const thin = thinTri(v, n);
    const ix0 = Math.max(0, Math.floor((Math.min(a[0], b[0], c[0]) - X0) / CELL_U)), ix1 = Math.min(GW - 1, Math.floor((Math.max(a[0], b[0], c[0]) - X0) / CELL_U));
    const iz0 = Math.max(0, Math.floor((Math.min(a[2], b[2], c[2]) - Z0) / CELL_U)), iz1 = Math.min(GH - 1, Math.floor((Math.max(a[2], b[2], c[2]) - Z0) / CELL_U));
    const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(d) < 1e-9) continue;
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
      const px = cellCx(ix), pz = cellCz(iz);
      const A = ((b[2] - c[2]) * (px - c[0]) + (c[0] - b[0]) * (pz - c[2])) / d, B = ((c[2] - a[2]) * (px - c[0]) + (a[0] - c[0]) * (pz - c[2])) / d, C = 1 - A - B;
      if (A < -1e-7 || B < -1e-7 || C < -1e-7) continue;
      const k = iz * GW + ix;
      (hits[k] || (hits[k] = [])).push([A * a[1] + B * b[1] + C * c[1], n[1] > 0 ? 1 : -1, n[1], thin]);
    }
  }
  const solids = new Array(GW * GH);
  for (let k = 0; k < GW * GH; k++) solids[k] = hits[k] ? solidsOf(hits[k]) : [];
  return { hits, solids };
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
 * standing on a floor look like to the column scan above (the floor runs on under them).
 */
export class Walls {
  constructor(tris) {
    this.segs = []; // near-vertical triangles: footprint segment p->q plus the triangle in (s, y) coordinates
    for (const { v, n, decor } of tris) {
      if (decor || Math.abs(n[1]) > 0.25) continue;
      let best = 0, bi = 0, bj = 1;
      for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) { const l = Math.hypot(v[i][0] - v[j][0], v[i][2] - v[j][2]); if (l > best) { best = l; bi = i; bj = j; } }
      if (best < 1e-6) continue;
      const px = v[bi][0], pz = v[bi][2], ux = (v[bj][0] - px) / best, uz = (v[bj][2] - pz) / best;
      this.segs.push({ px, pz, ux, uz, len: best, pts: v.map((q) => [(q[0] - px) * ux + (q[2] - pz) * uz, q[1]]), minX: Math.min(v[0][0], v[1][0], v[2][0]), maxX: Math.max(v[0][0], v[1][0], v[2][0]), minZ: Math.min(v[0][2], v[1][2], v[2][2]), maxZ: Math.max(v[0][2], v[1][2], v[2][2]) });
    }
    this.cell = 72;
    this.gw = Math.ceil(4500 / this.cell) + 1; this.gh = Math.ceil(5330 / this.cell) + 1;
    this.grid = Array.from({ length: this.gw * this.gh }, () => []);
    this.segs.forEach((s, k) => {
      for (let iz = Math.max(0, Math.floor((s.minZ - 2 - Z0) / this.cell)); iz <= Math.min(this.gh - 1, Math.floor((s.maxZ + 2 - Z0) / this.cell)); iz++)
        for (let ix = Math.max(0, Math.floor((s.minX - 2 - X0) / this.cell)); ix <= Math.min(this.gw - 1, Math.floor((s.maxX + 2 - X0) / this.cell)); ix++) this.grid[iz * this.gw + ix].push(k);
    });
  }
  /** Vertical extents [lo, hi] of faces crossing the horizontal segment (x0,z0)-(x1,z1). */
  cross(x0, z0, x1, z1) {
    const out = [], seen = new Set();
    const ix0 = Math.max(0, Math.floor((Math.min(x0, x1) - X0) / this.cell)), ix1 = Math.min(this.gw - 1, Math.floor((Math.max(x0, x1) - X0) / this.cell));
    const iz0 = Math.max(0, Math.floor((Math.min(z0, z1) - Z0) / this.cell)), iz1 = Math.min(this.gh - 1, Math.floor((Math.max(z0, z1) - Z0) / this.cell));
    const dx = x1 - x0, dz = z1 - z0;
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) for (const k of this.grid[iz * this.gw + ix]) {
      if (seen.has(k)) continue; seen.add(k);
      const s = this.segs[k];
      // 2D intersection of the segment with the footprint line p + s*u
      const den = dx * s.uz - dz * s.ux;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((s.px - x0) * s.uz - (s.pz - z0) * s.ux) / den; // along the cell-to-cell segment
      const sp = (dz * (s.px - x0) - dx * (s.pz - z0)) / den; // along the face line
      if (t < 0 || t > 1 || sp < -0.5 || sp > s.len + 0.5) continue;
      const r = verticalSpan(s.pts, sp);
      if (r) out.push(r);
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
    const y = y1 + (y2 - y1) * (s - s1) / (s2 - s1);
    lo = Math.min(lo, y); hi = Math.max(hi, y);
  }
  return hi >= lo ? [lo, hi] : null;
}

/** Ray casts against the model's triangles (double sided), through a coarse grid. */
export class MeshRay {
  constructor(tris, cellU = 72) {
    this.tris = tris.filter((t) => !t.decor);
    this.cell = cellU;
    this.gw = Math.ceil(4500 / cellU) + 1; this.gh = Math.ceil(5330 / cellU) + 1;
    this.grid = Array.from({ length: this.gw * this.gh }, () => []);
    this.stamp = new Int32Array(this.tris.length); this.tick = 0;
    this.tris.forEach((t, k) => {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const p of t.v) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]); }
      for (let j = Math.max(0, Math.floor((z0 - Z0) / cellU)); j <= Math.min(this.gh - 1, Math.floor((z1 - Z0) / cellU)); j++)
        for (let i = Math.max(0, Math.floor((x0 - X0) / cellU)); i <= Math.min(this.gw - 1, Math.floor((x1 - X0) / cellU)); i++) this.grid[j * this.gw + i].push(k);
    });
  }
  /** Distance (in the units of `d`, a unit direction) to the nearest face within maxT, or Infinity. */
  first(ox, oy, oz, dx, dy, dz, maxT) {
    const mark = ++this.tick; let best = Infinity;
    const horiz = Math.hypot(dx, dz), steps = Math.ceil(maxT * horiz / (this.cell / 2)) + 1;
    let lastCell = -1;
    for (let s = 0; s <= steps; s++) {
      const t = Math.min(maxT, (s / steps) * maxT);
      const ci = Math.floor((ox + dx * t - X0) / this.cell), cj = Math.floor((oz + dz * t - Z0) / this.cell);
      if (ci < 0 || cj < 0 || ci >= this.gw || cj >= this.gh) continue;
      const cc = cj * this.gw + ci;
      if (cc === lastCell) continue;
      lastCell = cc;
      for (const k of this.grid[cc]) {
        if (this.stamp[k] === mark) continue;
        this.stamp[k] = mark;
        const v = this.tris[k].v;
        const e1x = v[1][0] - v[0][0], e1y = v[1][1] - v[0][1], e1z = v[1][2] - v[0][2], e2x = v[2][0] - v[0][0], e2y = v[2][1] - v[0][1], e2z = v[2][2] - v[0][2];
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-9) continue;
        const tx = ox - v[0][0], ty = oy - v[0][1], tz = oz - v[0][2], u = (tx * px + ty * py + tz * pz) / det;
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
