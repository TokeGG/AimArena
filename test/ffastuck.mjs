// The big free-for-all maps have no stuck spots: from floor spots all over each map a player who runs, bunny-hops and crouches like a human
// always gets away, never ends a step inside a wall, and is never thrown across the map by the unstick rules.
import assert from 'node:assert/strict';
import { useMap, stepPlayer, unstick, WALLS, DT, PLAYER_H, wallTop, STEP_UP, STEP_DECK, spawnHeight } from '../sim.js';
import { MAPS } from '../maps.js';
import { useNav, G } from '../nav.js';

const IDS = ['bazaar', 'cobblerow', 'harbor'];
const inside = (p) => WALLS.some((w) => {
  const top = w.ramp ? wallTop(w, p.x, p.z) - (STEP_UP - 0.05) : w.y0 ? w.h - (STEP_DECK - 0.05) : w.h;
  return p.y < top - 0.05 && !(w.y0 && !w.ramp && p.y + PLAYER_H <= w.y0 + 0.05) && p.x > w.minX + 0.05 && p.x < w.maxX - 0.05 && p.z > w.minZ + 0.05 && p.z < w.maxZ - 0.05;
});
for (const id of IDS) {
  useMap(id); useNav(id, true);
  let tested = 0, stuck = 0, moved = 0;
  const lim = MAPS[id].size;
  for (let iz = 2; iz < G.N - 2; iz += 3) for (let ix = 2; ix < G.N - 2; ix += 3) {
    const c = iz * G.N + ix; if (G.blocked[c] || G.up[c]) continue;
    const x = -G.half + ix + 0.5, z = -G.half + iz + 0.5;
    tested++;
    let best = 0;
    for (let d = 0; d < 8; d++) {
      const p = { x, y: spawnHeight(x, z), z, vx: 0, vy: 0, vz: 0, dvx: 0, dvz: 0, dashT: 0, speed: 7 };
      const yaw = (d / 8) * Math.PI * 2, bhop = d % 2 === 0;
      for (let i = 0; i < 90; i++) { // 1.5 s: hold forward, hop every 0.4 s on even directions, crouch on every fourth
        stepPlayer(p, { mx: d % 3 === 0 ? 0.5 : 0, mz: 1, yaw, jump: bhop && i % 24 === 0, crouch: d % 4 === 1 }, DT);
        assert.ok(!inside(p), `${id}: inside a wall at ${x},${z} direction ${d}: ${JSON.stringify(p)}`);
        assert.ok(Math.abs(p.x) <= lim + 0.01 && Math.abs(p.z) <= lim + 0.01, `${id}: left the arena`);
      }
      const q = { ...p }; unstick(q); assert.ok(Math.hypot(q.x - p.x, q.z - p.z) < 1e-6, `${id}: unstick moved a free player`);
      best = Math.max(best, Math.hypot(p.x - x, p.z - z));
    }
    if (best < 1.5) { stuck++; console.log(`${id}: little room to move at ${x},${z} (${best.toFixed(1)} m)`); } else moved++;
  }
  console.log(`${id}: ${tested} floor spots tried, ${stuck} stuck`);
  assert.equal(stuck, 0, `${id} has stuck spots`);
}
console.log('ffastuck: ok');
