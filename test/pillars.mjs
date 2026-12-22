// Round pillars (`disc` pieces): bodies and shots follow the circle, not the square around it.
import assert from 'node:assert/strict';
import { MAPS } from '../maps.js';
import { useMap, rayWalls, rayWorld, resolveWalls, unstick, stepPlayer, floorAt, PLAYER_R } from '../sim.js';
useMap('colosseum');
const P = MAPS.colosseum.walls.filter((w) => w.disc).map((w) => ({ x: (w.minX + w.maxX) / 2, z: (w.minZ + w.maxZ) / 2, r: (w.maxX - w.minX) / 2, h: w.h }));
assert.equal(P.length, 13);
const body = (x, z, y = 0) => ({ x, y, z, vx: 0, vy: 0, vz: 0, dvx: 0, dvz: 0, dashT: 0 });
for (const c of P) for (let i = 0; i < 48; i++) {
  const a = i / 48 * Math.PI * 2 + 0.01, sx = Math.cos(a), sz = Math.sin(a), y = Math.min(0.9, c.h / 2);
  // a shot from 3 m outside at the middle stops exactly on the curve
  const t = rayWalls(c.x + sx * (c.r + 3), y, c.z + sz * (c.r + 3), -sx, 0, -sz, 50); assert.ok(Math.abs(t - 3) < 1e-6, `shot stops at the surface (${t})`);
  // a shot that passes 2 cm beside the curve goes by, 2 cm inside it does not
  for (const [off, hit] of [[c.r + 0.02, false], [c.r - 0.02, true]]) { const u = rayWalls(c.x + sx * off - sz * 3, y, c.z + sz * off + sx * 3, sz, 0, -sx, 6); assert.equal(u < Infinity, hit, `glancing shot ${off}`); }
  // a body pushed into it ends up touching the curve
  const p = body(c.x + sx * (c.r + 0.1), c.z + sz * (c.r + 0.1)); resolveWalls(p); assert.ok(Math.abs(Math.hypot(p.x - c.x, p.z - c.z) - c.r - PLAYER_R) < 1e-6, 'touches the curve');
  const q = body(c.x + sx * 0.3, c.z + sz * 0.3); resolveWalls(q); unstick(q); assert.ok(Math.hypot(q.x - c.x, q.z - c.z) >= c.r + PLAYER_R - 0.021, 'never left inside');
}
// walking into a pillar slides round it instead of stopping dead
{ const c = P[1], p = body(c.x + 0.4, c.z - 5); for (let i = 0; i < 150; i++) stepPlayer(p, { mx: 0, mz: 1, yaw: Math.PI, jump: false }, 1 / 60); assert.ok(p.z > c.z + c.r, `slid past (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`); }
// the top of a stump holds a player over the circle only
{ const c = P.find((q) => q.h < 1.2), k = c.r * 0.9; assert.equal(floorAt(c.x, c.z, 2), c.h); assert.equal(floorAt(c.x + k, c.z + k, 2), 0); }
// the arena wall: shots below its top stop on it, higher ones fly on into the stands
{ const d = rayWorld(0, 1, 10, 0, 0, 1, 100); assert.ok(Math.abs(d - 16) < 1e-6); assert.ok(rayWorld(0, 1.6, 10, 0, 0.5, 0.866, 100) > 16); }
console.log('pillars: ok');
