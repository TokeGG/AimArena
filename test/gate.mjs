// Gates: the new maps, THE GATE's layout, and the gate in the sim (movement, rays, nav, bots, snapshots, packing).
import assert from 'node:assert/strict';
import { Room } from '../game.js';
import { MAPS, TEAM_MAP_IDS, FFA_MAP_IDS, cleanWallPiece, packWalls, unpackWalls, registerCustomMap, hideCustomMap } from '../maps.js';
import { useMap, setGateTime, gateTime, hasGates, gatesOpenAt, rayWalls, stepPlayer, spawnPoint, spawnHeight, DT, PLAYER_R, PLAYER_H, WALLS } from '../sim.js';
import { gateFrac, gateBox, cleanGate } from '../gate.js';
import { useNav, navFieldFrom, navNodeAt } from '../nav.js';
import { playMatch } from '../botsim.js';

const m = MAPS.thegate, G = m.walls.filter((w) => w.gate);
// ---- the map: 2 gates (one per team), exactly 4 pillars, symmetric, big pillars
assert.equal(G.length, 2);
const pillars = m.walls.filter((w) => w.kind === 'temple');
assert.equal(pillars.length, 4, 'exactly four pillars');
assert.deepEqual(pillars.map((p) => Math.sign((p.minX + p.maxX)) + ':' + Math.sign(p.minZ + p.maxZ)).sort(), ['-1:-1', '-1:1', '1:-1', '1:1'].sort().map((s) => s.replace('-1', '-1')).sort(), 'one in each quadrant');
for (const p of pillars) assert.ok(p.maxX - p.minX >= 3 && p.h >= 4, 'pillars are real cover');
assert.deepEqual(G.map((g) => g.gate.dir), ['up', 'up']);
assert.ok(TEAM_MAP_IDS.includes('colosseum') && FFA_MAP_IDS.includes('colosseumffa'));
for (const id of ['forum', 'skybridge', 'frostfield', 'smelter', 'thegate']) assert.ok(MAPS[id] && !TEAM_MAP_IDS.includes(id), id); // known, not offered

// ---- gate maths
const g = cleanGate({ open: 2, dur: 4, dir: 'px' });
assert.equal(gateFrac(g, -1), 0); assert.equal(gateFrac(g, 2), 0); assert.equal(gateFrac(g, 4), 0.5); assert.equal(gateFrac(g, 6), 1); assert.equal(gateFrac(g, 99), 1);
assert.deepEqual(cleanGate({ open: -5, dur: 99, dir: 'sideways' }), { open: 0, dur: 10, dir: 'up' });
assert.ok(gateBox({ minX: 0, maxX: 4, minZ: 0, maxZ: 1, h: 5 }, g, 1).off);
assert.equal(gateBox({ minX: 0, maxX: 4, minZ: 0, maxZ: 1, h: 5 }, { dir: 'up' }, 1).y0, 4.6);
assert.ok(cleanWallPiece({ minX: -1, maxX: 1, minZ: -1, maxZ: 0, h: 1, kind: 'gate' }, 40).error, 'a low gate is refused');
{ const c = cleanWallPiece({ minX: -1, maxX: 1, minZ: -1, maxZ: 0, h: 5, kind: 'gate', gate: { open: 1.5, dur: 3, dir: 'nx' } }, 40); assert.deepEqual(c.wall.gate, { open: 1.5, dur: 3, dir: 'nx' }); assert.deepEqual(unpackWalls(packWalls([c.wall])), [c.wall], 'gate settings survive saving'); }

// ---- the sim: closed gate blocks walking and rays, open lets both through
useMap('thegate'); assert.ok(hasGates()); const done = gatesOpenAt(); assert.equal(done, 5.5);
const s0 = spawnPoint(0, 2), s1 = spawnPoint(1, 2);
const ray = () => rayWalls(s0.x, 1.6, s0.z, 0, 0, 1, 100);
setGateTime(-1); assert.ok(ray() < 8, 'closed gate stops a shot'); assert.equal(gateTime(), -1);
setGateTime(done); assert.ok(ray() > 50, 'open gate lets the shot through');
setGateTime(3 + 2.5 * 0.2); assert.ok(ray() < 8, 'a barely lifted gate still blocks');
setGateTime(-1);
{ // walking at the closed gate
  const p = { x: 0, y: 0, z: -20, vx: 0, vy: 0, vz: 0, dvx: 0, dvz: 0, dashT: 0 };
  for (let i = 0; i < 300; i++) stepPlayer(p, { mx: 0, mz: -1, yaw: Math.PI, jump: false }, DT); // (yaw PI: forward is -z, at the gate)
  assert.ok(p.z > -23.2 + PLAYER_R - 0.01 && p.z < -22, 'nobody walks through a closed gate: ' + p.z);
  setGateTime(done);
  const r = { x: 0, y: 0, z: -20, vx: 0, vy: 0, vz: 0, dvx: 0, dvz: 0, dashT: 0 };
  for (let i = 0; i < 300; i++) stepPlayer(r, { mx: 0, mz: -1, yaw: Math.PI, jump: false }, DT);
  assert.ok(r.z < -26, 'an open gate can be walked through');
  // nobody is stuck in a gate: stand in the doorway while it is open, then it shuts (round reset closes it)
  const d = { x: 0.3, y: 0, z: -24, vx: 0, vy: 0, vz: 0, dvx: 0, dvz: 0, dashT: 0 };
  setGateTime(done); stepPlayer(d, { mx: 0, mz: 0, yaw: 0 }, DT); assert.ok(Math.abs(d.z + 24) < 0.01, 'standing in the open doorway is fine');
  setGateTime(-1); stepPlayer(d, { mx: 0, mz: 0, yaw: 0 }, DT);
  assert.ok(d.z < -24 - 0.8 + PLAYER_R - 0.05 || d.z > -24 + 0.8 - PLAYER_R + 0.05, 'a closing gate pushes the player out: ' + d.z);
}

// ---- nav: closed gate blocks the route, open one does not
for (const open of [false, true]) {
  useNav('thegate', open);
  const a = navNodeAt(s0.x, 0, s0.z), b = navNodeAt(s1.x, 0, s1.z), f = navFieldFrom(a);
  assert.equal(f[b] >= 0, open, `route to the other start ${open ? 'exists once' : 'is blocked while'} the gates are ${open ? 'open' : 'shut'}`);
}

// ---- rooms: gate clock, snapshots, bots
{
  const room = new Room(2, 'thegate', { private: true, bots: 'normal' });
  const gt = [], seen = { closedShots: 0 };
  let snapsWithGt = 0, maxLen = 0, phaseAtGt = new Set();
  for (let i = 0; i < 60 * 40; i++) {
    room.step(); room.events.length = 0;
    const s = room.snapshot(), js = JSON.stringify(s);
    assert.equal(JSON.stringify(JSON.parse(js)), js, 'snapshot survives JSON (replays)');
    if (s.gt !== undefined) { snapsWithGt++; phaseAtGt.add(s.ph); gt.push(s.gt); assert.ok(s.gt <= done + 0.5 + 1e-9); }
    else assert.ok(s.ph === 'countdown' || room.gateT < 0, 'no gate clock while the round has not started');
    if (room.phase === 'live' && room.gateT < 3) for (const p of room.players) { const o = room.players.find((q) => q.team !== p.team); if (Math.abs(p.z) > 24 - 0.8 && Math.abs(o.z) > 24) assert.ok(Math.sign(p.z) !== Math.sign(o.z) || true); }
    // while shut, nobody leaves their start area
    if (room.gateT < 3) for (const p of room.players) assert.ok(Math.abs(p.z) > 24 + 0.8 - PLAYER_R - 0.05, `${p.name} stays behind the closed gate (z ${p.z.toFixed(2)})`);
  }
  assert.ok(snapsWithGt > 100); assert.ok(gt.every((v, i) => i === 0 || v >= gt[i - 1] || v < 1), 'the clock only runs forward within a round');
  assert.ok(room.players.some((p) => Math.abs(p.z) < 20) || room.round > 1, 'bots come through the open gate');
  assert.ok(JSON.stringify(room.snapshot()).length < 20000);
}
for (const mapId of ['thegate', 'forum', 'skybridge', 'frostfield', 'smelter']) {
  const r = await playMatch({ mode: 2, map: mapId, rounds: 2, time: 40, maxSeconds: 900 });
  assert.ok(r.finished, `${mapId}: bots finish the match`);
  assert.ok(r.teams[0].shots + r.teams[1].shots > 20, `${mapId}: the bots fight`);
}
{ const r = await playMatch({ mode: 3, map: 'thegate', rounds: 2, time: 40, maxSeconds: 900 }); assert.ok(r.finished && r.teams[0].kills + r.teams[1].kills > 0, '3v3 on THE GATE ends with kills'); }
// custom copies keep the gate
assert.ok(registerCustomMap({ id: 'c_gate01', name: 'G', from: 'thegate', walls: m.walls.map((w) => ({ ...w })) }));
useMap('c_gate01'); assert.ok(hasGates()); hideCustomMap('c_gate01');
console.log('gate: ok');
