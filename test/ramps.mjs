import assert from 'node:assert/strict';
import { WALLS, stepPlayer, rayWalls, wallTop, PLAYER_H } from '../sim.js';

WALLS.length = 0;
WALLS.push({ kind: 'ramp', ramp: 'px', minX: 0, maxX: 8, minZ: -2, maxZ: 2, y0: 0, h: 2 });
WALLS.push({ kind: 'walkway', minX: 10, maxX: 16, minZ: -2, maxZ: 2, y0: 2.4, h: 2.8 });
const mk = (x, y, z) => ({ x, y, z, vx: 0, vy: 0, vz: 0, dvx: 0, dvz: 0, dashT: 0 });
const walk = (p, mx, mz, yaw, secs, each) => { for (let i = 0; i < secs * 60; i++) { stepPlayer(p, { mx, mz, yaw, jump: false }, 1 / 60); if (each) each(p); } };
const fwdX = -Math.PI / 2; // yaw whose forward is +x (forward = (-sin yaw, -cos yaw))

assert.equal(wallTop(WALLS[0], 4, 0), 1);
assert.equal(wallTop(WALLS[0], 8, 0), 2);

// up the ramp: the feet follow the slope the whole way, never sinking into it or floating off it
{
  const p = mk(-3, 0, 0); let worst = 0;
  walk(p, 0, 1, fwdX, 1.25, (q) => { worst = Math.max(worst, Math.abs(q.y - wallTop(WALLS[0], q.x, q.z)) * (q.x > 0 && q.x < 8 ? 1 : 0)); });
  assert.ok(p.x > 5, `walked up (x=${p.x})`);
  assert.ok(worst < 0.05, `stays on the slope (off by ${worst})`);
  let peak = 0; walk(p, 0, 1, fwdX, 0.4, (q) => { peak = Math.max(peak, q.y); });
  assert.ok(peak > 1.9, `reaches the top of the ramp (peak y=${peak})`);
  // walking back down a ramp follows the slope to the ground
  const d = mk(7, 1.75, 0); walk(d, 0, -1, fwdX, 2.5);
  assert.ok(d.y < 0.05 && d.x < 0.2, `back at the bottom (x=${d.x}, y=${d.y})`);
}
// the tall end and the sides are walls from the ground
{
  const p = mk(12, 0, 0); walk(p, 0, 1, Math.PI / 2, 2); // forward = -x
  assert.ok(p.x > 8.4 && p.y === 0, `blocked at the high end (x=${p.x})`);
  const q = mk(6, 0, -5); walk(q, 0, 1, Math.PI, 2); // forward = +z
  assert.ok(q.z < -2.4 && q.y === 0, `blocked at the side (z=${q.z})`);
}
// under a walkway: walk through, bump the head, and stand on top
{
  const p = mk(8, 0, 0); walk(p, 0, 1, fwdX, 2);
  assert.ok(p.x > 16.5 && p.y === 0, `walked right under it (x=${p.x})`);
  const j = mk(13, 0, 0); let top = 0;
  for (let i = 0; i < 90; i++) { stepPlayer(j, { mx: 0, mz: 0, yaw: 0, jump: i === 0 }, 1 / 60); top = Math.max(top, j.y); }
  assert.ok(top <= 2.4 - PLAYER_H + 0.01, `head stops at the underside (peak ${top})`);
  const s = mk(13, 2.8, 0); walk(s, 0, 0, 0, 1);
  assert.equal(s.y, 2.8, 'stands on the walkway');
  const f = mk(13, 3.5, 0); walk(f, 0, 0, 0, 1);
  assert.equal(f.y, 2.8, 'lands on the walkway from above');
}
// rays: the slope stops a ray where it passes under the surface; a walkway only above the gap
assert.ok(Math.abs(rayWalls(-5, 1, 0, 1, 0, 0, 50) - 9) < 1e-6, 'ray hits the slope at its height');
assert.equal(rayWalls(-5, 2.3, 0, 1, 0, 0, 7), Infinity, 'ray over the ramp top');
assert.equal(rayWalls(8.5, 1, 0, 1, 0, 0, 20), Infinity, 'ray under the walkway');
assert.ok(Math.abs(rayWalls(5, 2.6, 0, 1, 0, 0, 20) - 5) < 1e-6, 'ray at walkway height');
assert.ok(rayWalls(9, 3, 0, 1, -0.3, 0, 20) < 20, 'a ray from above hits the walkway');
console.log('ramps: ok');

// pieces from the editor
import { cleanWallPiece, MAPS, TEAM_MAP_IDS } from '../sim.js';
import { cleanCustomMap } from '../devdata.js';
{
  const ok = (w) => cleanWallPiece({ minX: 0, maxX: 6, minZ: 0, maxZ: 2, h: 2, ...w }, 30);
  assert.deepEqual(ok({ ramp: 'px' }).wall, { minX: 0, maxX: 6, minZ: 0, maxZ: 2, h: 2, kind: 'ramp', ramp: 'px', y0: 0 });
  assert.match(ok({ ramp: 'pz', h: 2.5 }).error, /too steep/);
  assert.ok(!ok({ ramp: 'pz', h: 2 }).error, '2 up over 2 m is the steepest allowed');
  assert.match(ok({ ramp: 'px', y0: 2.1 }).error, /cannot end lower/);
  assert.equal(ok({ ramp: 'px', y0: 2 }).wall.y0, 2, 'a flat ramp (a raised floor you can step onto) is fine');
  assert.equal(ok({ y0: 2.4, h: 2.8 }).wall.kind, 'walkway');
  assert.match(ok({ y0: 1.5, h: 2.8 }).error, /walkway/);
  assert.match(ok({ y0: 2.4, h: 2.5 }).error, /walkway/);
  assert.equal(ok({ kind: 'low', h: 1 }).wall.y0, undefined);
  const c = cleanCustomMap({ from: TEAM_MAP_IDS[0], walls: [{ minX: 0, maxX: 6, minZ: 0, maxZ: 6, h: 3, ramp: 'nx' }] }, MAPS);
  assert.equal(c.walls[0].ramp, 'nx');
}

// a room full of bots plays on a map with a ramp and a walkway without trouble, and nobody ends up inside the geometry
{
  const { registerCustomMap, useMap } = await import('../sim.js');
  const { Room, useNav } = await import('../game.js');
  const walls = [
    { kind: 'ramp', ramp: 'px', minX: -4, maxX: 4, minZ: -2, maxZ: 2, y0: 0, h: 2, },
    { kind: 'walkway', minX: 4, maxX: 14, minZ: -2, maxZ: 2, y0: 2.6, h: 3 },
    { kind: 'cover', minX: -14, maxX: -10, minZ: -1, maxZ: 1, h: 3 },
  ];
  assert.ok(registerCustomMap({ id: 'c_ramp01', from: TEAM_MAP_IDS[0], name: 'Ramp test', walls }));
  const room = new Room(2, 'c_ramp01', {});
  room.phase = 'live'; room.phaseT = 0; room.roundT = 999;
  for (let t = 0; t < 60 * 20; t++) room.step();
  for (const p of room.players) assert.ok(Number.isFinite(p.x + p.y + p.z) && p.y >= 0 && p.y < 10, `${p.name} ok (${p.x}, ${p.y}, ${p.z})`);
}
console.log('ramps: rooms ok');
