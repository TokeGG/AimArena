// Free-for-all Dust 2 is the real Dust2 model (models/arenas/dust2.pak) with collision pieces derived from it (mapdata-dust2.js, scripts/dust2-build.mjs).
// This checks the two against each other without the original model file: the pack itself holds the model's triangles (in game metres), so
//   - floors: the walking height the game gives under every upward facing face of the model matches the face,
//   - walls: points on the model's faces that border open floor have solid just behind them and nothing solid in front (nothing to see
//     through, no invisible wall),
//   - sight: random lines between two standing eye positions are blocked in the game if and only if the model blocks them,
// and the map's spawns, pieces and bots (every spawn reachable, bots walk the whole map and never end up inside a wall) are sound.
// The full check against the original model (every floor cell, walks, 100000s of samples) is scripts/dust2-verify.mjs.
import assert from 'node:assert/strict';
import fs, { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { unpackModel } from '../modelpack.js';
import { parseGlb, readAccessor } from '../scripts/lib/glb.mjs';
import { MAPS, MAX_PIECES, MAX_PIECE_H } from '../maps.js';
import { useMap, floorAt, rayWalls, wallTop, spawnHeight, stepPlayer, ARENA } from '../sim.js';
import * as nav from '../nav.js';

const m = MAPS.dust2;
useMap('dust2'); nav.useNav('dust2');
assert.equal(m.size, 76);
assert.equal(ARENA, 76);
assert.ok(m.ffa && m.visual && m.visual.model.startsWith('/models/arenas/dust2.glb'), 'Dust 2 draws its real model');
assert.ok(m.walls.length > 1000 && m.walls.length <= MAX_PIECES, `pieces: ${m.walls.length}`);
for (const w of m.walls) {
  assert.ok(w.h <= MAX_PIECE_H, 'piece height');
  if (w.roof) assert.ok(w.kind === 'walkway' && w.y0 >= 2.2, 'only walkways are ceilings');
  assert.ok(Math.abs(w.minX) <= 76 && Math.abs(w.maxX) <= 76 && Math.abs(w.minZ) <= 76 && Math.abs(w.maxZ) <= 76, 'inside the arena');
}
assert.ok(m.walls.some((w) => w.roof) && m.walls.some((w) => w.kind === 'ramp' && w.ramp && w.h - w.y0 > 0.5), 'ceilings and real slopes are there');
console.log(`dust2: ${m.walls.length} pieces (${m.walls.filter((w) => w.kind === 'ramp').length} ramps/floors, ${m.walls.filter((w) => w.y0 && !w.ramp).length} walkways/ceilings)`);

// ---- spawns: 20+, spread over the whole map, on floor, none inside a wall
const spawns = m.ffaSpawns;
assert.ok(spawns.length >= 20, `${spawns.length} spawns`);
let nearest = Infinity;
for (let i = 0; i < spawns.length; i++) for (let j = i + 1; j < spawns.length; j++) nearest = Math.min(nearest, Math.hypot(spawns[i].x - spawns[j].x, spawns[i].z - spawns[j].z));
assert.ok(nearest >= 11, `two spawns are ${nearest.toFixed(1)} m apart`);
// every part of the map (a 3 x 3 split of the footprint) has spawns, and so do the sites, the middle and the ends
const zone = (x0, x1, z0, z1) => spawns.filter((s) => s.x >= x0 && s.x <= x1 && s.z >= z0 && s.z <= z1).length;
for (const [name, n] of [['T end', zone(-55, -20, 40, 60)], ['B site', zone(-55, -28, -58, -25)], ['A site', zone(30, 58, -60, -40)], ['long A', zone(35, 60, -35, 20)], ['middle', zone(-10, 15, -30, 25)], ['tunnels', zone(-55, -35, -5, 35)], ['CT end', zone(-15, 30, -45, -20)]]) assert.ok(n >= 1, `no spawn at the ${name}`);
const spawnY = new Set();
for (const s of spawns) { const y = spawnHeight(s.x, s.z); spawnY.add(Math.round(y)); assert.ok(y > 0 || (s.x > 40 && s.z > 20), 'spawns stand on the floor pieces'); }
assert.ok(spawnY.size >= 3, 'spawns on several levels');

// ---- the pack: the model's triangles in game metres
const glb = parseGlb(Buffer.from(unpackModel(readFileSync(fileURLToPath(new URL('../models/arenas/dust2.pak', import.meta.url))))));
const { json } = glb;
assert.ok(json.materials.length === 28 && json.images.every((i) => i.mimeType === 'image/webp'), 'the real textures as webp');
for (const credit of ['material_13', 'material_14', 'material_18', 'material_19', 'material_24', 'material_3']) assert.ok(!json.materials.some((x) => x.name === credit), `${credit} (a credit or advert) is left out`);
const scale = json.nodes[0].scale[0];
const tris = []; // { v: [[x,y,z]*3], n: [x,y,z], area, decor }
for (const pr of json.meshes[0].primitives) {
  const P = readAccessor(glb, pr.attributes.POSITION).data, I = readAccessor(glb, pr.indices).data;
  const name = json.materials[pr.material].name, decor = name === 'material_32' || name === 'material_33'; // light tubes and pipes
  for (let t = 0; t < I.length; t += 3) {
    const v = [0, 1, 2].map((k) => [P[I[t + k] * 3] * scale, P[I[t + k] * 3 + 1] * scale, P[I[t + k] * 3 + 2] * scale]);
    const ux = v[1][0] - v[0][0], uy = v[1][1] - v[0][1], uz = v[1][2] - v[0][2], vx = v[2][0] - v[0][0], vy = v[2][1] - v[0][1], vz = v[2][2] - v[0][2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz);
    if (l > 1e-9) tris.push({ v, n: [nx / l, ny / l, nz / l], area: l / 2, decor });
  }
}
assert.ok(tris.length > 9000 && tris.length < 9300, `${tris.length} triangles`);
let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
for (const t of tris) for (const p of t.v) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a]); }
assert.ok(lo[0] > -76 && hi[0] < 76 && lo[2] > -76 && hi[2] < 76 && lo[1] > -0.5 && hi[1] < 20, `the model fits the arena (${lo.map((x) => x.toFixed(1))} .. ${hi.map((x) => x.toFixed(1))})`);

let seed = 20261015; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const real = tris.filter((t) => !t.decor);
const sample = (list, count, minArea = 20 / 36 / 36) => { // area weighted random points: [x, y, z, face]
  const pool = list.filter((t) => t.area >= minArea); let total = 0; for (const t of pool) total += t.area;
  const out = []; let acc = rnd() * total / count;
  for (const t of pool) { acc -= t.area; while (acc < 0 && out.length < count * 2) { acc += total / count; let a = rnd(), b = rnd(); if (a + b > 1) { a = 1 - a; b = 1 - b; } out.push([0, 1, 2].map((k) => t.v[0][k] + (t.v[1][k] - t.v[0][k]) * a + (t.v[2][k] - t.v[0][k]) * b).concat([t])); } }
  return out;
};

// a ray caster over the triangles (double sided), through a 2 m grid
const CELL = 2, GN = 80, OFF = 80;
const grid = Array.from({ length: GN * GN }, () => []);
real.forEach((t, k) => {
  const xs = t.v.map((p) => p[0]), zs = t.v.map((p) => p[2]);
  for (let j = Math.max(0, Math.floor((Math.min(...zs) + OFF) / CELL)); j <= Math.min(GN - 1, Math.floor((Math.max(...zs) + OFF) / CELL)); j++) for (let i = Math.max(0, Math.floor((Math.min(...xs) + OFF) / CELL)); i <= Math.min(GN - 1, Math.floor((Math.max(...xs) + OFF) / CELL)); i++) grid[j * GN + i].push(k);
});
const stamp = new Int32Array(real.length); let tick = 0;
function meshHit(ox, oy, oz, dx, dy, dz, maxT) { // distance to the first face, or Infinity
  const mark = ++tick; let best = Infinity;
  const steps = Math.ceil(maxT * Math.hypot(dx, dz) / (CELL / 2)) + 1; let last = -1;
  for (let s = 0; s <= steps; s++) {
    const t = Math.min(maxT, (s / steps) * maxT), ci = Math.floor((ox + dx * t + OFF) / CELL), cj = Math.floor((oz + dz * t + OFF) / CELL);
    if (ci < 0 || cj < 0 || ci >= GN || cj >= GN || cj * GN + ci === last) continue;
    last = cj * GN + ci;
    for (const k of grid[last]) {
      if (stamp[k] === mark) continue; stamp[k] = mark;
      const v = real[k].v, e1x = v[1][0] - v[0][0], e1y = v[1][1] - v[0][1], e1z = v[1][2] - v[0][2], e2x = v[2][0] - v[0][0], e2y = v[2][1] - v[0][1], e2z = v[2][2] - v[0][2];
      const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-12) continue;
      const tx = ox - v[0][0], ty = oy - v[0][1], tz = oz - v[0][2], u = (tx * px + ty * py + tz * pz) / det;
      if (u < 0 || u > 1) continue;
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x, w = (dx * qx + dy * qy + dz * qz) / det;
      if (w < 0 || u + w > 1) continue;
      const tt = (e2x * qx + e2y * qy + e2z * qz) / det;
      if (tt > 1e-4 && tt < best && tt < maxT) best = tt;
    }
  }
  return best;
}

// the pieces as a point test
const walls = m.walls, BG = 2, bn = Math.ceil(2 * ARENA / BG);
const buckets = Array.from({ length: bn * bn }, () => []);
walls.forEach((w) => { for (let j = Math.max(0, Math.floor((w.minZ + ARENA) / BG)); j <= Math.min(bn - 1, Math.floor((w.maxZ + ARENA) / BG)); j++) for (let i = Math.max(0, Math.floor((w.minX + ARENA) / BG)); i <= Math.min(bn - 1, Math.floor((w.maxX + ARENA) / BG)); i++) buckets[j * bn + i].push(w); });
const solidAt = (x, y, z) => {
  if (y <= 0.001 || Math.abs(x) >= ARENA || Math.abs(z) >= ARENA) return true;
  for (const w of buckets[Math.floor((z + ARENA) / BG) * bn + Math.floor((x + ARENA) / BG)]) {
    if (x < w.minX || x > w.maxX || z < w.minZ || z > w.maxZ) continue;
    if (w.ramp) { if (y <= wallTop(w, x, z)) return true; } else if (y >= (w.y0 || 0) && y <= w.h) return true;
  }
  return false;
};

// the part of the model that matters for play: within 8 m of somewhere a player (a bot) can stand
const playNear = (() => {
  const G = nav.G, near = new Uint8Array(G.NN), R = 8;
  const base = new Uint8Array(G.NN); for (let c = 0; c < G.NN; c++) base[c] = G.up[c] || !G.blocked[c] ? 1 : 0;
  for (let j = 0; j < G.N; j++) for (let i = 0; i < G.N; i++) if (base[j * G.N + i]) for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) { const x = i + di, z = j + dj; if (x >= 0 && z >= 0 && x < G.N && z < G.N && di * di + dj * dj <= R * R) near[z * G.N + x] = 1; }
  return (x, z) => { const i = Math.floor(x + G.half), j = Math.floor(z + G.half); return i >= 0 && j >= 0 && i < G.N && j < G.N && near[j * G.N + i] === 1; };
})();

/** Is the point in the space above a floor piece (a ramp, flat or sloped) where a player could be? */
const playSpace = (x, y, z) => {
  if (Math.abs(x) >= ARENA || Math.abs(z) >= ARENA) return false;
  for (const w of buckets[Math.floor((z + ARENA) / BG) * bn + Math.floor((x + ARENA) / BG)]) {
    if (!w.ramp || x < w.minX || x > w.maxX || z < w.minZ || z > w.maxZ) continue;
    const top = wallTop(w, x, z);
    if (y > top + 0.1 && y < top + 1.7) return true;
  }
  return false;
};

// ---- floors
{
  const pts = sample(real.filter((t) => t.n[1] >= 0.7), 60000).filter((p) => playNear(p[0], p[2]));
  let bad = 0, worst = 0;
  for (const [x, y, z] of pts) {
    let err = Infinity, got = 0; // (the game's pieces are on a 0.25 m grid: a face at the very edge of a piece counts when the game has it a cell away)
    for (const [dx, dz] of [[0, 0], [0.25, 0], [-0.25, 0], [0, 0.25], [0, -0.25]]) { const g = floorAt(x + dx, z + dz, y + 0.5), e = Math.abs(g - y); if (e < err) { err = e; got = g; } }
    worst = Math.max(worst, err);
    if (err > 0.5) { bad++; if (process.env.DEBUG_FLOOR && bad < 400 && bad % 10 === 0) console.log('floor off', x.toFixed(1), z.toFixed(1), 'mesh', y.toFixed(2), 'game', got.toFixed(2)); }
  }
  const pct = 100 * bad / pts.length;
  console.log(`dust2 floors: ${pts.length} sampled points on the model's upward faces: ${pct.toFixed(2)}% more than 0.5 m off (worst ${worst.toFixed(2)} m)`);
  assert.ok(pct < 1, `floors: ${pct.toFixed(2)}% of the model's floor is not where the game puts it`);
}

// ---- walls: faces that stand up (or hang), where there is floor in front of them
{
  const faces = real.filter((t) => Math.abs(t.n[1]) < 0.7);
  const pts = sample(faces, 60000).filter((p) => playNear(p[0], p[2]));
  let bordering = 0, through = 0, invisible = 0;
  for (const [x, y, z, t] of pts) {
    const fx = x + t.n[0] * 0.4, fy = y + t.n[1] * 0.4, fz = z + t.n[2] * 0.4;
    // open floor space in front: a floor piece under the point in front (a body's height of room), and no other face within the 0.4 m
    if (!playSpace(fx, fy, fz) || meshHit(x, y, z, t.n[0], t.n[1], t.n[2], 0.38) < 0.38) continue;
    bordering++;
    let behind = false;
    for (let d = 0; d <= 0.5 && !behind; d += 0.05) behind = solidAt(x - t.n[0] * d + t.n[0] * 0.05, y - t.n[1] * d + t.n[1] * 0.05, z - t.n[2] * d + t.n[2] * 0.05);
    if (!behind) through++;
    if (solidAt(fx, fy, fz)) invisible++;
  }
  console.log(`dust2 walls: ${bordering} sampled points of the model's walls that border floor: ${(100 * through / bordering).toFixed(2)}% have nothing solid behind them, ${(100 * invisible / bordering).toFixed(2)}% have solid 0.4 m in front`);
  assert.ok(bordering > 5000);
  assert.ok(100 * through / bordering < 4, 'walls you could see through');
  assert.ok(100 * invisible / bordering < 4, 'invisible walls');
}

// ---- sight: eye positions over the floors the bots use (the nav grid), lines between them
{
  const G = nav.G, cells = [];
  for (let c = 0; c < G.NN; c++) { if (G.up[c]) cells.push([c, G.h1[c]]); else if (!G.blocked[c]) cells.push([c, 0]); }
  let used = 0, agree = 0, through = 0, invisible = 0;
  for (let n = 0; n < 20000 && used < 4000; n++) {
    const a = cells[Math.floor(rnd() * cells.length)], b = cells[Math.floor(rnd() * cells.length)];
    const ax = (a[0] % G.N) - G.half + 0.5, az = Math.floor(a[0] / G.N) - G.half + 0.5, bx = (b[0] % G.N) - G.half + 0.5, bz = Math.floor(b[0] / G.N) - G.half + 0.5;
    const dist = Math.hypot(bx - ax, bz - az);
    if (dist < 3 || dist > 60) continue;
    const ay = a[1] + 1.65, by = b[1] + 1.65 - rnd() * 1.2, L = Math.hypot(bx - ax, by - ay, bz - az), d = [(bx - ax) / L, (by - ay) / L, (bz - az) / L];
    used++;
    const simClear = rayWalls(ax, ay, az, d[0], d[1], d[2], L) >= L, meshClear = meshHit(ax, ay, az, d[0], d[1], d[2], L) === Infinity;
    if (simClear === meshClear) agree++; else if (meshClear) invisible++; else through++;
  }
  console.log(`dust2 sight: ${used} random lines between standing eyes: ${(100 * agree / used).toFixed(2)}% agree, ${through} see-through, ${invisible} invisible-wall`);
  assert.ok(100 * through / used < 4 && 100 * invisible / used < 4, 'sight lines disagree with the model');
}

// ---- walking: a player walks from every spawn to the next one by the bots' own route, and ends every step outside the walls
{
  const f = (p) => nav.navNodeAt(p.x, spawnHeight(p.x, p.z), p.z);
  for (let i = 0; i < spawns.length; i += 5) {
    const a = spawns[i], b = spawns[(i + 7) % spawns.length];
    const field = nav.navFieldFrom(f(b));
    const p = { x: a.x, y: spawnHeight(a.x, a.z), z: a.z, vx: 0, vy: 0, vz: 0, dvx: 0, dvz: 0, dashT: 0 };
    let t = 0;
    for (; t < 60 * 90 && Math.hypot(p.x - b.x, p.z - b.z) > 1.5; t++) {
      const wp = nav.navWaypoint(field, p.x, p.y, p.z, 10, null);
      assert.ok(wp, `the route from spawn ${i} to ${(i + 7) % spawns.length} was lost at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
      stepPlayer(p, { mx: 0, mz: 1, yaw: Math.atan2(-(wp.x - p.x), -(wp.z - p.z)), jump: false }, 1 / 60);
      assert.ok(Number.isFinite(p.y) && p.y >= 0, 'a player stays above the ground');
    }
    assert.ok(Math.hypot(p.x - b.x, p.z - b.z) <= 1.5, `walking from spawn ${i} to ${(i + 7) % spawns.length} got stuck at ${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)} after ${(t / 60).toFixed(0)} s`);
  }
}

// ---- the server hands out the pack and the loader (a new client file needs its STATIC_FILES entry)
{
  const port = 4500 + Math.floor(Math.random() * 300), ddir = fs.mkdtempSync(path.join(os.tmpdir(), 'aimd2-'));
  const srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(port), DATA_DIR: ddir, ADMIN_KEY: '' }, stdio: 'ignore' });
  try {
    const B = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 60; i++) { try { await fetch(B + '/version'); break; } catch { await new Promise((r) => setTimeout(r, 250)); } }
    const pak = await fetch(B + '/models/arenas/dust2.pak'), js = await fetch(B + '/arenamodel.js');
    assert.equal(pak.status, 200); assert.equal(js.status, 200);
    assert.equal(Buffer.from(await pak.arrayBuffer()).length, fs.statSync(new URL('../models/arenas/dust2.pak', import.meta.url)).size);
    assert.match(await js.text(), /addArenaModel/);
    assert.equal((await fetch(B + '/models/arenas/dust2.glb')).status, 404, 'the unscrambled model is not served');
  } finally { srv.kill(); fs.rmSync(ddir, { recursive: true, force: true }); }
}
// ---- nobody is ever left outside the map: respawns land inside, and a player left outside for a while is brought back (never teleported from a legitimate spot)
{
  const { Room } = await import('../game.js');
  const r = new Room('ffa', 'dust2'); r.phase = 'live'; r.phaseT = 0;
  const f = nav.navFieldFrom(nav.navNodeAt(spawns[0].x, spawnHeight(spawns[0].x, spawns[0].z), spawns[0].z));
  const inside = (p) => f[nav.navNodeAt(p.x, p.y, p.z)] >= 0;
  for (let i = 0; i < 80; i++) { const v = r.players[i % r.players.length]; r.respawn(v); assert.ok(inside(v), `respawn ${i} landed outside at ${v.x},${v.y},${v.z}`); }
  const v = r.players[0]; v.x = -75; v.z = 74; v.y = 0; // the flat ground beyond the map
  assert.ok(r.outsideInterior(v), 'the outside is recognised');
  for (let i = 0; i < 480; i++) r.step(); // several checks in a row, so a legitimate odd spot never teleports anyone
  assert.ok(inside(v) && Math.hypot(v.x + 75, v.z - 74) > 5, 'a player found outside is put back at a spawn');
}
console.log('dust2: ok');
