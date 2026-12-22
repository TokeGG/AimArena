// Bot navigation. A grid of 1 m cells with two layers: the ground, and the tops of ramps and walkways (so bots can climb a ramp, run along
// a walkway and come down again). Routes come from a distance field (Dijkstra with real step costs, a soft cost next to walls and walkway
// edges), and the way bots follow it is straightened: they head for the farthest point of the route they can walk to in a straight line.
import { MAPS, DEFAULT_MAP } from './maps.js';
import { wallTop, rayWalls, STEP_UP } from './sim.js';

export const NAV_CLEAR = 0.6; // a cell is blocked when a player standing at its centre would touch a wall
const CROSS_H = 0.9; // a ramp's lowest cells (up to this high) join the ground layer
const NEAR_WALL = 0.4, NEAR_EDGE = 0.5; // extra cost of cells hugging a wall / a walkway edge
const UNTIL_SLACK = 20; // metres of route beyond the walker that `navFieldFrom(goal, max, until)` still works out
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const cache = new Map();
/** The grid of the current map: { id, sig, N, half, blocked, near, up, h1, edge }. */
export let G = null;

const sigOf = (m) => {
  let s = m.walls.length;
  for (const w of m.walls) s += w.minX * 3 + w.maxX * 5 + w.minZ * 7 + w.maxZ * 11 + w.h * 13 + (w.y0 || 0) * 17 + (w.ramp ? w.ramp.charCodeAt(0) + w.ramp.charCodeAt(1) : 0) + (w.disc ? 29 : 0);
  return s.toFixed(3);
};

function build(id, m, open) {
  const half = m.size, N = half * 2, NN = N * N;
  const blocked = new Uint8Array(NN), near = new Uint8Array(NN), up = new Uint8Array(NN), edge = new Uint8Array(NN), h1 = new Float32Array(NN);
  const tall = new Float32Array(NN); // top of the tallest ground piece that blocks a cell (a crate on a deck blocks the deck too)
  const hazards = m.hazards || [];
  const cellsIn = (x0, x1, z0, z1, fn) => { // every cell whose centre lies strictly inside the box
    const ix0 = Math.max(0, Math.floor(x0 + half)), ix1 = Math.min(N - 1, Math.floor(x1 + half)), iz0 = Math.max(0, Math.floor(z0 + half)), iz1 = Math.min(N - 1, Math.floor(z1 + half));
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
      const cx = -half + ix + 0.5, cz = -half + iz + 0.5;
      if (cx > x0 && cx < x1 && cz > z0 && cz < z1) fn(iz * N + ix, cx, cz);
    }
  };
  for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
    const cx = -half + ix + 0.5, cz = -half + iz + 0.5;
    if (Math.abs(cx) > half - NAV_CLEAR || Math.abs(cz) > half - NAV_CLEAR || (m.round && Math.hypot(cx, cz) > m.round - NAV_CLEAR)) blocked[iz * N + ix] = 1;
  }
  const upper = []; // ramps and walkways: the surfaces a player can walk on above the ground
  for (const w of m.walls) {
    if (w.gate && open) continue; // an open gate is no obstacle (a closed one is a wall: bots route round it, or wait)
    if (w.y0 && !w.ramp) { if (!w.roof) upper.push(w); continue; } // walkways: the ground under them is free (ceilings are not walked on)
    // a ramp is open at its low end (that is where the climb starts) and a wall on its other sides
    const lo = w.ramp ? 0 : NAV_CLEAR;
    const eMinX = w.ramp === 'px' ? lo : NAV_CLEAR, eMaxX = w.ramp === 'nx' ? lo : NAV_CLEAR, eMinZ = w.ramp === 'pz' ? lo : NAV_CLEAR, eMaxZ = w.ramp === 'nz' ? lo : NAV_CLEAR;
    cellsIn(w.minX - eMinX, w.maxX + eMaxX, w.minZ - eMinZ, w.maxZ + eMaxZ, (c, cx, cz) => { if (w.disc && Math.hypot(cx - (w.minX + w.maxX) / 2, cz - (w.minZ + w.maxZ) / 2) > (w.maxX - w.minX) / 2 + NAV_CLEAR) return; blocked[c] = 1; if (!w.ramp && w.h > tall[c]) tall[c] = w.h; });
    if (w.ramp) upper.push(w);
  }
  for (const h of hazards) cellsIn(h.x - h.r - NAV_CLEAR, h.x + h.r + NAV_CLEAR, h.z - h.r - NAV_CLEAR, h.z + h.r + NAV_CLEAR, (c, cx, cz) => { if (Math.hypot(cx - h.x, cz - h.z) < h.r + NAV_CLEAR) blocked[c] = 1; });
  // the upper layer: a cell is on it where a player standing there (a body's width of surface around the centre) is held up by a ramp or walkway
  const bucket = new Map();
  for (const w of upper) {
    const ix0 = Math.max(0, Math.floor(w.minX + half - 0.5)), ix1 = Math.min(N - 1, Math.floor(w.maxX + half + 0.5)), iz0 = Math.max(0, Math.floor(w.minZ + half - 0.5)), iz1 = Math.min(N - 1, Math.floor(w.maxZ + half + 0.5));
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) { const c = iz * N + ix; let l = bucket.get(c); if (!l) bucket.set(c, l = []); l.push(w); }
  }
  const surf = (list, x, z) => {
    let best = -1;
    for (const w of list) if (x >= w.minX && x <= w.maxX && z >= w.minZ && z <= w.maxZ) { const t = wallTop(w, x, z); if (t > best) best = t; }
    return best;
  };
  const R = 0.45;
  for (const [c, list] of bucket) {
    const ix = c % N, iz = (c - ix) / N, cx = -half + ix + 0.5, cz = -half + iz + 0.5;
    const h = surf(list, cx, cz);
    if (h < 0 || tall[c] > h + 0.05) continue;
    let ok = true;
    for (const [dx, dz] of [[R, 0], [-R, 0], [0, R], [0, -R]]) { const s = surf(list, cx + dx, cz + dz); if ((s < 0 && h > CROSS_H) || (s >= 0 && Math.abs(s - h) > 0.6)) { ok = false; break; } } // (the foot of a ramp has the ground beside it)
    if (ok) { up[c] = 1; h1[c] = h; }
  }
  // a step from one upper cell to the next is walkable when the surface between them never rises or drops by more than a player steps
  // (0.45 m) at once, however the heights of the two cell centres differ: a staircase may climb 0.9 m between two 1 m cells
  const heightAt = (x, z) => {
    const ix = Math.floor(x + half), iz = Math.floor(z + half);
    if (ix < 0 || iz < 0 || ix >= N || iz >= N) return -1;
    const l = bucket.get(iz * N + ix);
    return l ? surf(l, x, z) : -1;
  };
  const go = new Uint8Array(NN * 8);
  for (let c = 0; c < NN; c++) {
    if (!up[c]) continue;
    const ix = c % N, iz = (c - ix) / N, cx = -half + ix + 0.5, cz = -half + iz + 0.5;
    for (let d = 0; d < 8; d++) {
      const x = ix + DIRS[d][0], z = iz + DIRS[d][1];
      if (x < 0 || z < 0 || x >= N || z >= N || !up[z * N + x]) continue;
      if (Math.abs(h1[z * N + x] - h1[c]) > 1.0) continue;
      const tx = cx + DIRS[d][0], tz = cz + DIRS[d][1], n = 6;
      let prev = h1[c], good = true;
      for (let k = 1; k <= n && good; k++) {
        const hh = heightAt(cx + (tx - cx) * k / n, cz + (tz - cz) * k / n);
        if (hh < 0 || Math.abs(hh - prev) > STEP_UP + 0.02) good = false;
        prev = hh;
      }
      if (good) go[c * 8 + d] = 1;
    }
  }
  for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
    const c = iz * N + ix;
    for (const [dx, dz] of DIRS) {
      const x = ix + dx, z = iz + dz;
      if (x < 0 || z < 0 || x >= N || z >= N) continue;
      if (!blocked[c] && blocked[z * N + x]) near[c] = 1;
      if (up[c] && dx * dz === 0 && !up[z * N + x]) edge[c] = 1;
    }
  }
  return { id, open: !!open, sig: sigOf(m), N, half, NN, blocked, near, up, h1, edge, go };
}

/** Switch to the given map's grid (cached; rebuilt when its walls were edited). `open`: the map's gates are open (bots may walk through them). */
export function useNav(mapId, open = false) {
  const m = MAPS[mapId];
  if (!m) return;
  open = !!open && m.walls.some((w) => w.gate);
  const key = open ? mapId + '|open' : mapId, sig = sigOf(m);
  if (G && G.id === mapId && G.open === open && G.sig === sig) return;
  let g = cache.get(key);
  if (!g || g.sig !== sig) { g = build(mapId, m, open); cache.set(key, g); }
  G = g;
}
useNav(DEFAULT_MAP);

export const navCellOf = (x, z) => {
  const ix = Math.max(0, Math.min(G.N - 1, Math.floor(x + G.half))), iz = Math.max(0, Math.min(G.N - 1, Math.floor(z + G.half)));
  return iz * G.N + ix;
};
const cellPos = (c) => { const ix = c % G.N, iz = (c - ix) / G.N; return [-G.half + ix + 0.5, -G.half + iz + 0.5]; };
/** The world position of a node (and the height of its surface). */
export function navPos(node) {
  const layer = node >= G.NN ? 1 : 0, c = node - layer * G.NN, [x, z] = cellPos(c);
  return { x, z, y: layer ? G.h1[c] : 0, layer };
}

/** The node under a position: the upper layer when the feet are up on a ramp or walkway, else the ground (nearest free cell). */
export function navNodeAt(x, y, z) {
  const cell = navCellOf(x, z);
  if (y > 0.5 || (G.up[cell] && Math.abs(G.h1[cell] - y) < 0.25)) { // up on a ramp or deck (the low foot of a ramp counts too)
    const ix0 = cell % G.N, iz0 = (cell - ix0) / G.N;
    let best = -1, bd = 1e9;
    for (let r = 0; r <= 1; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      const ix = ix0 + dx, iz = iz0 + dz;
      if (ix < 0 || iz < 0 || ix >= G.N || iz >= G.N) continue;
      const c = iz * G.N + ix;
      if (G.up[c] && Math.abs(G.h1[c] - y) < 1.1) { const d = Math.hypot(dx, dz) + Math.abs(G.h1[c] - y) * 0.3; if (d < bd) { bd = d; best = c; } }
    }
    if (best >= 0) return G.NN + best;
  }
  if (!G.blocked[cell]) return cell;
  const cx = cell % G.N, cz = Math.floor(cell / G.N);
  for (let r = 1; r <= 4; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
    const x2 = cx + dx, z2 = cz + dz;
    if (x2 < 0 || z2 < 0 || x2 >= G.N || z2 >= G.N) continue;
    if (!G.blocked[z2 * G.N + x2]) return z2 * G.N + x2;
  }
  return cell;
}

/** Calls fn(neighbourNode, stepCost) for every node one step from `node`. */
function neighbours(node, fn) {
  const { N, NN, blocked, near, up, h1, edge, go } = G;
  const layer = node >= NN ? 1 : 0, c = node - layer * NN, ix = c % N, iz = (c - ix) / N;
  for (let d = 0; d < 8; d++) {
    const dx = DIRS[d][0], dz = DIRS[d][1], x = ix + dx, z = iz + dz;
    if (x < 0 || z < 0 || x >= N || z >= N) continue;
    const cc = z * N + x, diag = dx !== 0 && dz !== 0, base = diag ? 1.4142 : 1;
    if (layer === 0) {
      if (!blocked[cc]) {
        if (diag && (blocked[iz * N + x] || blocked[z * N + ix])) continue; // no corner cutting
        fn(cc, base + (near[cc] ? NEAR_WALL : 0));
      }
      if (!diag && up[cc] && h1[cc] <= CROSS_H && !blocked[c]) fn(NN + cc, base + 0.2); // onto the foot of a ramp
    } else {
      if (up[cc] && go[c * 8 + d]) {
        if (diag && (!up[iz * N + x] || !up[z * N + ix])) continue;
        fn(NN + cc, base + (edge[cc] ? NEAR_EDGE : 0));
      }
      if (!diag && !blocked[cc] && h1[c] <= CROSS_H) fn(cc, base + 0.2); // off the foot of a ramp
    }
  }
}

// a small binary heap of [cost, node]
const heapC = new Float64Array(1 << 19), heapN = new Int32Array(1 << 19);
let heapLen = 0;
function push(cost, node) {
  let i = heapLen++;
  while (i > 0) { const p = (i - 1) >> 1; if (heapC[p] <= cost) break; heapC[i] = heapC[p]; heapN[i] = heapN[p]; i = p; }
  heapC[i] = cost; heapN[i] = node;
}
let popCost = 0;
function pop() {
  const node = heapN[0]; popCost = heapC[0];
  const cost = heapC[--heapLen], n = heapN[heapLen];
  let i = 0;
  for (;;) {
    let l = 2 * i + 1; if (l >= heapLen) break;
    if (l + 1 < heapLen && heapC[l + 1] < heapC[l]) l++;
    if (heapC[l] >= cost) break;
    heapC[i] = heapC[l]; heapN[i] = heapN[l]; i = l;
  }
  heapC[i] = cost; heapN[i] = n;
  return node;
}

/**
 * Cost to reach every node from `goal` (a node), -1 where there is no way. Pass a maxCost to stop the search early; or `until`, the node
 * of someone who is walking to the goal: the search stops a little beyond it (everything nearer the goal than he is, and the ground he
 * will cover before the field is made again, has its cost; farther parts of the map do not).
 */
export function navFieldFrom(goal, maxCost = Infinity, until = -1) {
  const dist = new Float64Array(G.NN * 2).fill(-1);
  const best = new Float64Array(G.NN * 2).fill(Infinity);
  heapLen = 0; best[goal] = 0; push(0, goal);
  while (heapLen) {
    const n = pop(), cost = popCost;
    if (cost > best[n] || dist[n] >= 0) continue;
    dist[n] = cost;
    if (n === until && maxCost === Infinity) maxCost = cost + UNTIL_SLACK;
    if (cost >= maxCost) continue;
    neighbours(n, (m, w) => { const nc = cost + w; if (nc < best[m] && heapLen < heapN.length - 8) { best[m] = nc; push(nc, m); } });
  }
  return dist;
}
/** The old entry point: a field from a ground cell index (index < N * N is the ground layer). */
export const navField = (goalCell) => navFieldFrom(navNodeAt(...cellPos(goalCell), 0));
export function navReachable(ax, az, bx, bz) {
  const f = navFieldFrom(navNodeAt(bx, 0, bz));
  return f[navNodeAt(ax, 0, az)] >= 0;
}

const nextBest = (field, node) => {
  let best = node, bd = field[node];
  neighbours(node, (m) => { if (field[m] >= 0 && field[m] < bd) { bd = field[m]; best = m; } });
  return best;
};
/** Is the straight line from (x, y, z) to (tx, tz) free of walls (at knee and head height, with the body's width) and of ground hazards? */
export function straightClear(x, y, z, tx, tz, hazards) {
  const dx = tx - x, dz = tz - z, len = Math.hypot(dx, dz);
  if (len < 0.01) return true;
  const ux = dx / len, uz = dz / len;
  for (const [h, off] of [[0.4, 0], [1.3, 0], [0.4, 0.4], [0.4, -0.4]]) {
    if (rayWalls(x - uz * off, y + h, z + ux * off, ux, 0, uz, len) < len - 0.05) return false;
  }
  if (hazards) for (const hz of hazards) {
    const t = Math.max(0, Math.min(len, (hz.x - x) * ux + (hz.z - z) * uz));
    if (Math.hypot(x + ux * t - hz.x, z + uz * t - hz.z) < hz.r + 0.5) return false;
  }
  return true;
}
/**
 * Where to head next: follow the route down the distance field for up to `look` cells, then take the farthest of those cells that can be
 * walked to in a straight line (so routes are straight where the ground is open and only bend round corners).
 */
export function navWaypoint(field, x, y, z, look = 10, hazards = null) {
  const here = navNodeAt(x, y, z);
  if (field[here] < 0) return null;
  const path = [];
  let cur = here;
  for (let i = 0; i < look && field[cur] > 0; i++) { const n = nextBest(field, cur); if (n === cur) break; path.push(n); cur = n; }
  if (!path.length) { const p = navPos(here); return { x: p.x, z: p.z, node: here, last: true }; }
  const layer = here >= G.NN ? 1 : 0;
  let pick = path[0];
  for (let i = path.length - 1; i > 0; i--) {
    const n = path[i], p = navPos(n);
    if (p.layer !== layer) continue;
    if (layer === 1 && Math.abs(p.y - y) > 0.5) continue; // along a flat walkway only: slopes are followed cell by cell
    if (straightClear(x, y, z, p.x, p.z, hazards)) { pick = n; break; }
  }
  const p = navPos(pick);
  return { x: p.x, z: p.z, node: pick, last: field[pick] === 0 };
}
/** Every node within `maxCost` of `from`, as [node, cost] pairs (for choosing cover, high ground and flanking spots). */
export function navNear(from, maxCost) {
  const f = navFieldFrom(from, maxCost), out = [];
  for (let n = 0; n < f.length; n++) if (f[n] >= 0 && f[n] <= maxCost) out.push([n, f[n]]);
  return out;
}
