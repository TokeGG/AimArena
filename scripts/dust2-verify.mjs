#!/usr/bin/env node
// Compares the Dust2 model with the collision pieces the game uses (mapdata-dust2.js) and prints how well they agree:
//   floor      - the walking height the game gives on every floor cell of the model, against the model's own floor
//   walk       - every pair of neighbouring floor cells that can be walked in the model: does a simulated player walk it? (and the pairs
//                the model blocks with a thin wall: does the game block them too?)
//   surface    - points on the model's surface that border open floor space: is there solid just behind them (nothing to see through) and
//                none in front of them (no invisible wall)?
//   sight      - random lines between two standing eye positions: blocked by the model if and only if blocked in the game
//   node scripts/dust2-verify.mjs <de_dust2.glb> [--quiet]        (run scripts/dust2-build.mjs first; exits 1 above the limits)
import * as G from './lib/dust2-geom.mjs';
import * as C from './lib/dust2-collision.mjs';
import { MAPS } from '../maps.js';
import { useMap, WALLS, floorAt, wallTop, stepPlayer, rayWalls, PLAYER_H } from '../sim.js';

const src = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (!src) { console.error('usage: node scripts/dust2-verify.mjs <de_dust2.glb>'); process.exit(1); }
const quiet = process.argv.includes('--quiet');
const log = (...a) => { if (!quiet) console.log(...a); };
const { SIZE, U, YS, OX, OZ } = G;

const model = G.loadModel(src);
const A = C.analyse(model), F = C.fields(model, A);
const R = C.buildPieces(F);
const base = F.base, N = C.N;
useMap('dust2');
const walls = MAPS.dust2.walls;
if (walls.length !== R.pieces.length) { console.error(`mapdata-dust2.js has ${walls.length} pieces but the model gives ${R.pieces.length}: run scripts/dust2-build.mjs first`); process.exit(1); }
let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const fails = [];
const check = (name, value, limit, unit = '%') => { const ok = value <= limit; log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${value.toFixed(2)}${unit} (limit ${limit}${unit})`); if (!ok) fails.push(name); };

// ---- pieces as a solid-point test
const GR = 2, gn = Math.ceil(2 * SIZE / GR);
const buckets = Array.from({ length: gn * gn }, () => []);
walls.forEach((w, k) => { for (let j = Math.max(0, Math.floor((w.minZ + SIZE) / GR)); j <= Math.min(gn - 1, Math.floor((w.maxZ + SIZE) / GR)); j++) for (let i = Math.max(0, Math.floor((w.minX + SIZE) / GR)); i <= Math.min(gn - 1, Math.floor((w.maxX + SIZE) / GR)); i++) buckets[j * gn + i].push(w); });
const solidAt = (x, y, z) => {
  if (y <= 0.001) return true;
  if (Math.abs(x) >= SIZE || Math.abs(z) >= SIZE) return true;
  for (const w of buckets[Math.floor((z + SIZE) / GR) * gn + Math.floor((x + SIZE) / GR)]) {
    if (x < w.minX || x > w.maxX || z < w.minZ || z > w.maxZ) continue;
    if (w.ramp) { if (y <= wallTop(w, x, z)) return true; } else if (y >= (w.y0 || 0) && y <= w.h) return true;
  }
  return false;
};
const modelToGame = (x, up, z) => [x / U + OX, (up - base) * YS, z / U + OZ];
const cellOf = (x, z) => Math.floor((z + SIZE) / C.CELL) * N + Math.floor((x + SIZE) / C.CELL);
const cellCentre = (c) => { const i = c % N, j = (c - i) / N; return [C.gx(i), C.gz(j)]; };
const clear = C.clearance(R);
const floorCells = []; for (let c = 0; c < N * N; c++) if (R.P[c]) floorCells.push(c);

// ---- floor heights
{
  const errs = [];
  for (const c of floorCells) {
    const [x, z] = cellCentre(c), t = R.hf[c];
    const got = floorAt(x, z, t + 0.3);
    errs.push([Math.abs(got - t), c, got - t]);
  }
  errs.sort((a, b) => b[0] - a[0]);
  const within = (e) => 100 * errs.filter((q) => q[0] <= e).length / errs.length;
  log(`floor: ${floorCells.length} floor cells; within 0.1 m ${within(0.1).toFixed(1)}%, 0.25 m ${within(0.25).toFixed(1)}%, 0.45 m ${within(0.45).toFixed(1)}%; worst ${errs[0][0].toFixed(2)} m`);
  for (const [e, c, d] of errs.slice(0, 5)) { const [x, z] = cellCentre(c); log(`   worst at (${x.toFixed(2)}, ${z.toFixed(2)}): game floor ${d > 0 ? '+' : ''}${d.toFixed(2)} m`); }
  check('floor error over 0.45 m', 100 - within(0.45), 0.5);
}

// ---- walking
{
  const dir = { px: [1, 0], nx: [-1, 0], pz: [0, 1], nz: [0, -1] };
  const ledge = (c) => { const i = c % N, j = (c - i) / N; for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { const cc = (j + dj) * N + i + di; if (R.P[cc] && Math.abs(R.hf[cc] - R.hf[c]) > 0.45) return true; } return false; };
  let pairs = 0, stuck = 0, leak = 0, thin = 0; const worst = [];
  for (const c of floorCells) {
    const i = c % N, j = (c - i) / N;
    for (const [d, [dx, dz]] of Object.entries(dir)) {
      if (d === 'nx' || d === 'nz') continue;
      const c2 = (j + dz) * N + i + dx;
      if (!R.P[c2] || Math.abs(R.hf[c2] - R.hf[c]) > 0.45 || clear[c] < 3 || clear[c2] < 3 || ledge(c) || ledge(c2)) continue; // (a body is 0.9 m wide: cells next to a wall or a ledge are not stood on)
      const [x, z] = cellCentre(c), [x2, z2] = cellCentre(c2);
      // is this pair a walk in the model (not cut by a thin wall)?
      const ia = Math.floor((x * U - OX * U - G.X0) / G.CELL_U), ja = Math.floor((z * U - OZ * U - G.Z0) / G.CELL_U);
      const ca = ja * G.GW + ia, cb = (ja + dz) * G.GW + ia + dx;
      const hit = A.blockedEdge(ca, cb, R.hf[c] / YS + base, R.hf[c2] / YS + base);
      const walkable = !hit;
      pairs++;
      for (const [fx, fz, tx, tz, fh] of [[x, z, x2, z2, R.hf[c]], [x2, z2, x, z, R.hf[c2]]]) {
        const p = { x: fx, y: floorAt(fx, fz, fh + 0.3), z: fz, vx: 0, vy: 0, vz: 0, dvx: 0, dvz: 0, dashT: 0 };
        const yaw = Math.atan2(-(tx - fx), -(tz - fz));
        for (let k = 0; k < 24; k++) stepPlayer(p, { mx: 0, mz: 1, yaw, jump: false }, 1 / 60);
        const moved = (p.x - fx) * (tx - fx) + (p.z - fz) * (tz - fz); // metres moved towards the neighbour's centre, times 0.25
        const reached = moved / 0.25 >= 0.2;
        if (walkable && !reached) { stuck++; if (worst.length < 12) worst.push(`stuck (${fx.toFixed(2)}, ${fz.toFixed(2)}) -> (${tx.toFixed(2)}, ${tz.toFixed(2)}) h ${fh.toFixed(2)}`); }
        if (!walkable) { thin++; if (reached) leak++; }
      }
    }
  }
  log(`walk: ${pairs} neighbouring floor pairs; ${stuck} walks (of ${pairs * 2}) the game blocks, ${leak} of ${thin} thin-wall walks it lets through`);
  for (const w of worst) log('   ' + w);
  check('walks the game blocks', 100 * stuck / (pairs * 2), 1.5);
  if (thin) check('thin-wall walks let through', 100 * leak / thin, 40);
}

// ---- surface probes
{
  const tris = model.tris.filter((t) => !t.decor && t.n[3] > 20);
  let total = 0; for (const t of tris) total += t.n[3];
  const samples = Number(process.env.SAMPLES) || 120000, step = total / samples;
  let acc = rnd() * step, bordering = 0, seeThrough = 0, invisible = 0, behindMiss = 0; const bad = new Map();
  const note = (kind, p, t) => { const key = kind + ':' + Math.round(p[0] / 4) * 4 + ',' + Math.round(p[2] / 4) * 4; bad.set(key, (bad.get(key) || 0) + 1); };
  for (const t of tris) {
    acc -= t.n[3];
    let guard = 0;
    while (acc < 0 && guard++ < 1000) {
      acc += step;
      let a = rnd(), b = rnd(); if (a + b > 1) { a = 1 - a; b = 1 - b; }
      const v = t.v, px = v[0][0] + (v[1][0] - v[0][0]) * a + (v[2][0] - v[0][0]) * b, py = v[0][1] + (v[1][1] - v[0][1]) * a + (v[2][1] - v[0][1]) * b, pz = v[0][2] + (v[1][2] - v[0][2]) * a + (v[2][2] - v[0][2]) * b;
      const [gx0, gy0, gz0] = modelToGame(px, py, pz);
      const f = [gx0 + t.n[0] * 0.4, gy0 + t.n[1] * 0.4, gz0 + t.n[2] * 0.4];
      // the point in front must be open space a player can be in: over a floor cell, between the floor and the ceiling
      const fc = cellOf(f[0], f[2]);
      if (!R.P[fc] || f[1] < R.hf[fc] + 0.1 || f[1] > R.hf[fc] + 1.8) continue;
      bordering++;
      let behind = false;
      for (let d = 0; d <= 0.5 && !behind; d += 0.05) behind = solidAt(gx0 - t.n[0] * d + t.n[0] * 0.05, gy0 - t.n[1] * d + t.n[1] * 0.05, gz0 - t.n[2] * d + t.n[2] * 0.05);
      if (!behind) { seeThrough++; note('thru', [gx0, gy0, gz0]); }
      if (solidAt(f[0], f[1], f[2])) { invisible++; note('wall', [gx0, gy0, gz0]); }
    }
  }
  log(`surface: ${bordering} sampled points of the model that border floor space; ${seeThrough} (${(100 * seeThrough / bordering).toFixed(2)}%) have nothing solid behind them, ${invisible} (${(100 * invisible / bordering).toFixed(2)}%) have solid 0.4 m in front`);
  const top = [...bad].sort((x, y) => y[1] - x[1]).slice(0, 8);
  for (const [k, n] of top) log(`   ${k} (x, z in metres): ${n} points`);
  check('surface see-through', 100 * seeThrough / bordering, 2.5);
  check('surface invisible wall', 100 * invisible / bordering, 2.5);
}

// ---- sight lines
{
  const mesh = A.mesh;
  const rays = Number(process.env.RAYS) || 6000;
  let used = 0, both = 0, thru = 0, wallhit = 0; const bad = [], hot = new Map();
  for (let n = 0; n < rays * 4 && used < rays; n++) {
    const c1 = floorCells[Math.floor(rnd() * floorCells.length)], c2 = floorCells[Math.floor(rnd() * floorCells.length)];
    const [x1, z1] = cellCentre(c1), [x2, z2] = cellCentre(c2), dist = Math.hypot(x2 - x1, z2 - z1);
    if (dist < 3 || dist > 70) continue;
    const y1 = R.hf[c1] + 1.65, y2 = R.hf[c2] + 1.65 - rnd() * 1.2;
    used++;
    const L = Math.hypot(x2 - x1, y2 - y1, z2 - z1), d = [(x2 - x1) / L, (y2 - y1) / L, (z2 - z1) / L];
    const simClear = rayWalls(x1, y1, z1, d[0], d[1], d[2], L) >= L;
    const o = [(x1 - OX) * U, y1 / YS + base, (z1 - OZ) * U];
    const meshClear = mesh.first(o[0], o[1], o[2], (x2 - x1) * U / L, (y2 - y1) / YS / L, (z2 - z1) * U / L, L) === Infinity;
    if (simClear === meshClear) { both++; continue; }
    if (!meshClear) { const key = `see-through at ${Math.round(x1 / 3) * 3},${Math.round(z1 / 3) * 3} (from)`; }
    if (meshClear) { const t = rayWalls(x1, y1, z1, d[0], d[1], d[2], L); const hx = x1 + d[0] * t, hy = y1 + d[1] * t, hz = z1 + d[2] * t; let kind = '?'; for (const w of walls) if (hx >= w.minX - 0.06 && hx <= w.maxX + 0.06 && hz >= w.minZ - 0.06 && hz <= w.maxZ + 0.06 && hy >= (w.ramp ? 0 : w.y0 || 0) - 0.06 && hy <= w.h + 0.06) { kind = w.roof ? 'roof' : w.ramp ? 'ramp' : w.y0 ? 'deck' : 'solid'; break; } const key = `${kind} at ${Math.round(hx / 3) * 3},${Math.round(hz / 3) * 3}`; hot.set(key, (hot.get(key) || 0) + 1); wallhit++; if (bad.length < 10) bad.push(`invisible wall: (${x1.toFixed(1)}, ${y1.toFixed(1)}, ${z1.toFixed(1)}) -> (${x2.toFixed(1)}, ${y2.toFixed(1)}, ${z2.toFixed(1)})`); } else { thru++; if (bad.length < 10) bad.push(`see-through: (${x1.toFixed(1)}, ${y1.toFixed(1)}, ${z1.toFixed(1)}) -> (${x2.toFixed(1)}, ${y2.toFixed(1)}, ${z2.toFixed(1)})`); }
  }
  log(`sight: ${used} random lines between standing eyes: ${(100 * both / used).toFixed(2)}% agree; ${thru} the game lets through but the model blocks, ${wallhit} the game blocks but the model lets through`);
  for (const b of bad) log('   ' + b);
  log('   where the game blocks what the model lets through:', [...hot].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, n]) => `${k} x${n}`).join('; '));
  check('sight lines see-through', 100 * thru / used, 4);
  check('sight lines invisible wall', 100 * wallhit / used, 4);
}
if (fails.length) { console.log('dust2-verify: FAIL (' + fails.join(', ') + ')'); process.exit(1); }
console.log('dust2-verify: ok');
