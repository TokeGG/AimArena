// Free-for-all spawns: nobody appears on top of somebody else. Simultaneous respawns, round starts, joins and a map with too few spots, on every map.
import assert from 'node:assert/strict';
import { Room, FFA_PLAYERS } from '../game.js';
import { MAPS, FFA_MAP_IDS } from '../maps.js';
import { useMap, WALLS, wallTop, PLAYER_H, STEP_UP, STEP_DECK, ffaSpawnCount } from '../sim.js';
import { pickFfaSpawn, closeSpawns, spreadSpawns, spawnWarnings, SPAWN_CLEAR, SPAWN_HOLD, SPAWN_PER_PLAYER } from '../ffaspawn.js';

const MIN_PAIR = SPAWN_CLEAR; // metres between two players placed in the same moment
const inWall = (p) => WALLS.some((w) => {
  if (w.ramp ? p.y >= wallTop(w, p.x, p.z) - STEP_UP : w.y0 ? p.y + PLAYER_H <= w.y0 + 0.05 || p.y >= w.h - STEP_DECK : p.y >= 0.05) return false;
  return p.x > w.minX + 0.05 && p.x < w.maxX - 0.05 && p.z > w.minZ + 0.05 && p.z < w.maxZ - 0.05 && w.h > 1.2;
});
const minPair = (list) => { let m = Infinity; for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) m = Math.min(m, Math.hypot(list[i].x - list[j].x, list[i].z - list[j].z)); return m; };

// ---- the pure rules
{
  const spots = [{ x: 0, z: 0 }, { x: 5, z: 0 }, { x: 40, z: 0 }, { x: 80, z: 0 }];
  const r = pickFfaSpawn(spots, [{ x: 1, z: 0 }], [], 0, null, () => 0);
  assert.ok(!r.fallback && r.spot.x >= 40, 'an occupied area is out');
  const held = [{ x: 80, z: 0, t: 0 }, { x: 40, z: 0, t: 0 }];
  assert.ok(pickFfaSpawn(spots, [{ x: 1, z: 0 }], held, 1, null, () => 0).fallback, 'spots used a second ago are reserved');
  assert.ok(!pickFfaSpawn(spots, [{ x: 1, z: 0 }], held, SPAWN_HOLD + 0.1, null, () => 0).fallback, 'a reservation ends');
  const tight = pickFfaSpawn([{ x: 0, z: 0 }, { x: 6, z: 0 }], [{ x: 0, z: 1 }], [], 0, null, () => 0);
  assert.ok(tight.fallback && tight.spot.x === 6, 'no good spot: the least bad one, flagged');
  // a spot in the open view of an enemy loses against one out of sight
  const sees = (s) => s.x === 60;
  assert.equal(pickFfaSpawn([{ x: 60, z: 0 }, { x: 40, z: 40 }], [{ x: 0, z: 0 }], [], 0, sees, () => 0).spot.x, 40);
  assert.equal(spreadSpawns([{ x: 0, z: 0 }, { x: 3, z: 0 }, { x: 30, z: 0 }, { x: 31, z: 1 }]).length, 2);
  assert.ok(closeSpawns([{ x: 0, z: 0 }, { x: 3, z: 0 }]).length === 1);
  assert.ok(spawnWarnings([{ x: 0, z: 0 }, { x: 3, z: 0 }]).length === 2);
  assert.equal(spawnWarnings(Array.from({ length: 16 }, (_, i) => ({ x: i * 20, z: 0 }))).length, 0);
}

// ---- every free-for-all map
let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const real = Math.random; Math.random = rnd; // (the respawn pick is random: make the run repeatable)
for (const id of FFA_MAP_IDS) {
  const map = MAPS[id]; useMap(id);
  assert.ok(ffaSpawnCount() >= FFA_PLAYERS * SPAWN_PER_PLAYER, `${id}: needs ${FFA_PLAYERS * SPAWN_PER_PLAYER} spawn points`);
  assert.equal(closeSpawns(map.ffaSpawns).length, 0, `${id}: spawn points closer than 12 m`);
  let worstStart = Infinity, worstRespawn = Infinity, falls = 0, respawns = 0;
  for (let round = 0; round < 12; round++) {
    const r = new Room('ffa', id); r.phase = 'live'; r.phaseT = 0;
    if (round % 3 === 1) r.addHuman({}, 'H1', ['dash', 'heal', 'shield'], 'striker', {}); // humans and bots together
    if (round % 3 === 2) { r.addHuman({}, 'H1', ['dash', 'heal', 'shield'], 'striker', {}); r.addHuman({}, 'H2', ['dash', 'heal', 'shield'], 'striker', {}); }
    r.resetRound(); // round start
    worstStart = Math.min(worstStart, minPair(r.players));
    for (const p of r.players) assert.ok(!inWall(p), `${id}: round start inside a wall`);
    // fight a bit, then kill several players in the same tick so their respawns come together
    for (let i = 0; i < 60 * (1 + rnd() * 2); i++) r.step();
    for (let wave = 0; wave < 4; wave++) {
      const dying = r.players.filter((p) => p.alive && rnd() < 0.5 + wave * 0.08);
      for (const v of dying) r.damage(v, 9999, r.players.find((o) => o !== v && o.alive) || v, false);
      for (const v of dying) v.respawnT = 0; // all of them come back in the very next tick
      r.step();
      const back = dying.filter((v) => v.alive && v.spawnTick === r.tick);
      respawns += back.length;
      for (const v of back) { assert.ok(!inWall(v), `${id}: respawn inside a wall`); if (v.spawnFallback) falls++; }
      // against everybody else alive at that moment
      const alive = r.players.filter((p) => p.alive);
      if (back.length) {
        const m = minPair(alive.filter((p) => back.includes(p) || true));
        // only the ones just placed must be apart from all the others (a fight in progress may have put others close together)
        for (const v of back) for (const o of alive) if (o !== v && !(back.includes(o) && o.id < v.id)) {
          const d = Math.hypot(o.x - v.x, o.z - v.z);
          if (d < MIN_PAIR - 0.01 && !v.spawnFallback) assert.fail(`${id}: respawn ${d.toFixed(1)} m from another player (min ${MIN_PAIR})`);
          if (!v.spawnFallback) worstRespawn = Math.min(worstRespawn, d);
        }
      }
      for (let i = 0; i < 60; i++) r.step();
    }
  }
  console.log(`${id}: spawns ${ffaSpawnCount()}, round start min distance ${worstStart.toFixed(1)} m, respawn min distance ${worstRespawn.toFixed(1)} m (${respawns} respawns, ${falls} least-bad)`);
  assert.ok(worstStart >= MIN_PAIR - 0.01, `${id}: two players start ${worstStart.toFixed(1)} m apart`);
}
Math.random = real;

// ---- a map with too few spawn points: the least bad spot, a longer protection
{
  const spots = [{ x: 0, z: 0 }, { x: 14, z: 0 }];
  const r = new Room('ffa', 'frozenlake');
  const saved = MAPS.frozenlake.ffaSpawns; MAPS.frozenlake.ffaSpawns = spots; useMap('frozenlake');
  r.phase = 'live'; r.phaseT = 0; r.resetRound();
  const v = r.players[0]; r.damage(v, 9999, r.players[1], false); v.respawnT = 0; r.step();
  assert.ok(v.alive && v.spawnFallback && v.invulnT > 3, 'no free spot: protected for longer');
  MAPS.frozenlake.ffaSpawns = saved; useMap('frozenlake');
}
console.log('ffaspawn: ok');
