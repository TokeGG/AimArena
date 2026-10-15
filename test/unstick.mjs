// A player must never end a step inside a wall: arena-edge cover, walkway undersides, spawns and teleports.
import assert from 'node:assert/strict';
import { useMap, stepPlayer, resolveWalls, unstick, WALLS, ARENA, PLAYER_H, PLAYER_R, wallTop, STEP_UP, STEP_DECK, MAP_IDS, DT, spawnPoint, ffaSpawn, ffaSpawnCount, spawnHeight, MAPS, applyRules } from '../sim.js';

// the same definition of "inside" the headless bot matches use
function inside(p) {
  for (const w of WALLS) {
    const top = w.ramp ? wallTop(w, p.x, p.z) - (STEP_UP - 0.05) : w.y0 ? w.h - (STEP_DECK - 0.05) : w.h;
    if (p.y < top - 0.05 && !(w.y0 && !w.ramp && p.y + PLAYER_H <= w.y0 + 0.05) && p.x > w.minX + 0.05 && p.x < w.maxX - 0.05 && p.z > w.minZ + 0.05 && p.z < w.maxZ - 0.05) return w;
  }
  return null;
}
const mk = (o = {}) => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, dvx: 0, dvz: 0, dashT: 0, speed: 7, ...o });

// ---- 1. cover that sits less than a body width from the arena edge
for (const id of ['cellblock', 'hubplaza', 'highline']) {
  useMap(id);
  let edge = 0;
  for (const w of WALLS) {
    if (w.y0 || w.ramp || Math.max(Math.abs(w.minX), Math.abs(w.maxX), Math.abs(w.minZ), Math.abs(w.maxZ)) < ARENA - 0.9) continue;
    edge++;
    for (let x = w.minX - 1; x <= w.maxX + 1; x += 0.1) for (let z = w.minZ - 1; z <= w.maxZ + 1; z += 0.1) {
      const p = mk({ x: Math.max(-ARENA, Math.min(ARENA, x)), z: Math.max(-ARENA, Math.min(ARENA, z)) });
      if (inside(p)) continue;
      resolveWalls(p);
      assert.ok(!inside(p), `${id}: cover at the edge: ${JSON.stringify(p)}`);
    }
  }
  assert.ok(id !== 'cellblock' || edge > 0, 'cellblock has cover at the arena edge to test');
}

// ---- 2. a head that goes up into the underside of a walkway (jump + dash at its edge)
useMap('hubplaza');
{
  const p = mk({ x: 3.2343439676319812, y: 0.43351037102596224, z: -3.353285562652912, vy: 4.468791118978214, dvx: -24.52257279502381, dvz: 8.639642557001896, dashT: 0.1166666666666667 });
  for (let i = 0; i < 30; i++) { stepPlayer(p, { mx: 0, mz: 0, yaw: 0, jump: false }, DT); assert.ok(!inside(p), `walkway underside at step ${i}: ${JSON.stringify(p)}`); }
}

// ---- 3. unstick moves a body out of anything solid, inside the arena
for (const id of MAP_IDS) {
  useMap(id);
  let n = 0;
  let k = 0;
  for (const w of WALLS) {
    if (w.ramp || w.h < 0.5 || (WALLS.length > 1500 && k++ % 12)) continue; // (the big Dust 2 map: every twelfth piece)
    const p = mk({ x: (w.minX + w.maxX) / 2, z: (w.minZ + w.maxZ) / 2 });
    unstick(p); n++;
    assert.ok(!inside(p), `${id}: unstick left a player in the middle of a wall`);
    assert.ok(Math.abs(p.x) <= ARENA && Math.abs(p.z) <= ARENA, `${id}: unstick left the arena`);
  }
  assert.ok(n > 0);
}

// ---- 4. every spawn is free, even with the widest body the Body radius rule allows
applyRules({ PLAYER_R: 0.7 });
for (const id of MAP_IDS) {
  useMap(id);
  const m = MAPS[id];
  const pts = [];
  if (m.ffa) for (let i = 0; i < ffaSpawnCount(); i++) pts.push(ffaSpawn(i));
  else for (let s = 0; s < (m.spawns || []).length; s++) for (const t of [0, 1]) pts.push(spawnPoint(t, s));
  for (const pt of pts) {
    const p = mk({ x: pt.x, z: pt.z, y: spawnHeight(pt.x, pt.z) });
    unstick(p);
    assert.ok(!inside(p), `${id}: spawn ${JSON.stringify(pt)} is inside a wall`);
  }
}
applyRules({});
assert.equal(PLAYER_R, 0.45);

// ---- 5. random movement with dashes and jumps around every wall edge never ends inside a wall
{
  let a = 99;
  const rnd = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (const id of ['cellblock', 'hubplaza', 'highline', 'dust2']) {
    useMap(id);
    for (let trial = 0; trial < 4000; trial++) {
      const w = WALLS[Math.floor(rnd() * WALLS.length)];
      const p = mk({ x: w.minX + rnd() * (w.maxX - w.minX), z: rnd() < 0.5 ? w.minZ - 0.6 + rnd() * 0.7 : w.maxZ - 0.1 + rnd() * 0.7 });
      if (rnd() < 0.5) { const t = p.x; p.x = p.z; p.z = t; }
      p.x = Math.max(-ARENA, Math.min(ARENA, p.x)); p.z = Math.max(-ARENA, Math.min(ARENA, p.z));
      if (inside(p)) continue;
      for (let i = 0; i < 60; i++) {
        if (rnd() < 0.04) { const ang = rnd() * 6.28; p.dvx = Math.cos(ang) * 28; p.dvz = Math.sin(ang) * 28; p.dashT = 0.2; if (rnd() < 0.5) p.vy = 3 + rnd() * 6; }
        stepPlayer(p, { mx: Math.round(rnd() * 2 - 1), mz: Math.round(rnd() * 2 - 1), yaw: rnd() * 6.28, jump: rnd() < 0.05, crouch: rnd() < 0.1 }, DT);
        assert.ok(!inside(p), `${id}: ended inside ${JSON.stringify(inside(p))} at ${p.x},${p.y},${p.z}`);
      }
    }
  }
}
console.log('unstick: ok');
