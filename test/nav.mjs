// Bot navigation on every map: the layered grid (ground, ramps, decks) matches what the movement code really allows, so a walker that
// follows the route gets from any spawn to any other, including up onto raised floors, and never stays stuck.
import assert from 'node:assert/strict';
import { MAPS, MAP_IDS } from '../maps.js';
import { useMap, setGateTime, stepPlayer, spawnHeight, floorAt, WALLS, HAZARDS, DT, PLAYER_H, STEP_UP, STEP_DECK, wallTop } from '../sim.js';
import { useNav, navFieldFrom, navNodeAt, navWaypoint, navPos, G } from '../nav.js';

const spawnsOf = (m) => (m.ffa ? m.ffaSpawns : m.spawns.flatMap((s) => [{ x: s.x, z: s.z }, { x: -s.x, z: -s.z }]));
const mk = (x, z) => ({ x, y: spawnHeight(x, z), z, vx: 0, vy: 0, vz: 0, dvx: 0, dvz: 0, dashT: 0, speed: 7 });
const inside = (p) => WALLS.find((w) => {
  const top = w.ramp ? wallTop(w, p.x, p.z) - (STEP_UP - 0.05) : w.y0 ? w.h - (STEP_DECK - 0.05) : w.h;
  return p.y < top - 0.05 && !(w.y0 && !w.ramp && p.y + PLAYER_H <= w.y0 + 0.05) && p.x > w.minX + 0.05 && p.x < w.maxX - 0.05 && p.z > w.minZ + 0.05 && p.z < w.maxZ - 0.05;
});

/** Walk from a to b the way a bot does (head for the next waypoint of the route); returns seconds taken, or -1 when it never got there. */
function walk(a, b, limit) {
  const goal = navNodeAt(b.x, spawnHeight(b.x, b.z), b.z);
  const field = navFieldFrom(goal);
  const p = mk(a.x, a.z);
  let moved = 0, lx = p.x, lz = p.z, still = 0;
  for (let i = 0; i < limit * 60; i++) {
    if (Math.hypot(p.x - b.x, p.z - b.z) < 1.2) return i / 60;
    const wp = navWaypoint(field, p.x, p.y, p.z, 10, HAZARDS);
    if (!wp) return -1;
    const yaw = Math.atan2(-(wp.x - p.x), -(wp.z - p.z));
    stepPlayer(p, { mx: 0, mz: 1, yaw, jump: false }, DT);
    assert.ok(!inside(p), `walked into a wall at ${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}`);
    moved += Math.hypot(p.x - lx, p.z - lz); lx = p.x; lz = p.z;
    if (i % 60 === 59) { still = moved < 1.5 ? still + 1 : 0; moved = 0; if (still >= 3) return -1; } // three seconds without getting anywhere: stuck
  }
  return -1;
}

for (const id of MAP_IDS.filter((i) => !MAPS[i].range && !MAPS[i].custom)) {
  const m = MAPS[id];
  useMap(id);
  setGateTime(99); // (a map with gates: they are open, so the spawns connect)
  const t0 = Date.now(); useNav(id, true); const built = Date.now() - t0;
  assert.ok(built < 3000, `${id}: the grid took ${built} ms to build`);
  const sp = spawnsOf(m);
  // every spawn walks to a few others
  let walked = 0;
  const pairs = m.ffa ? sp.map((s, i) => [s, sp[(i * 7 + 3) % sp.length]]) : [[sp[0], sp[3]], [sp[1], sp[4]], [sp[2], sp[5]], [sp[0], sp[1]], [sp[3], sp[0]]];
  for (const [a, b] of pairs) {
    if (a === b) continue;
    const dist = Math.hypot(a.x - b.x, a.z - b.z);
    const t = walk(a, b, Math.max(30, dist * 1.5 / 5));
    assert.ok(t >= 0, `${id}: nobody can walk from ${a.x},${a.z} to ${b.x},${b.z}`);
    walked++;
  }
  console.log(`nav ${id}: grid ${G.N}x${G.N} built in ${built} ms, ${walked} routes walked`);
}

// raised floors: from a base to the top of the Hub Plaza hub, the route goes up a ramp and the walker ends on the deck
{
  useMap('hubplaza'); useNav('hubplaza');
  const start = MAPS.hubplaza.spawns[0], top = { x: 3.5, z: -3.5 };
  const node = navNodeAt(top.x, spawnHeight(top.x, top.z), top.z);
  assert.ok(node >= G.NN, 'a point on the hub is on the upper layer');
  const t = walk(start, top, 40);
  assert.ok(t >= 0, 'a bot walks up onto the hub');
  const p = mk(start.x, start.z), field = navFieldFrom(node);
  let climbed = false;
  for (let i = 0; i < 40 * 60 && Math.hypot(p.x - top.x, p.z - top.z) > 1.2; i++) {
    const wp = navWaypoint(field, p.x, p.y, p.z, 10, HAZARDS);
    stepPlayer(p, { mx: 0, mz: 1, yaw: Math.atan2(-(wp.x - p.x), -(wp.z - p.z)), jump: false }, DT);
    if (p.y > 2) climbed = true;
  }
  assert.ok(climbed && Math.abs(p.y - 2.5) < 0.1, `on top of the hub (y=${p.y})`);
}
console.log('nav: ok');
