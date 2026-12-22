// Every number inside a skill (sim.js SPELL_FIELDS) and every global rule (RULES_INFO) is data the dev panel can change live.
// Proves: each field has a sane definition, each one changes behaviour, each one resets cleanly, client and server sims agree, bots keep playing.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import * as SIM from '../sim.js';
import { Room } from '../game.js';
import { SPELLS, SPELL_FIELDS, RULES_INFO, BASE_RULES, applySpellFields, applyNums, applyRules, num, EYE_H, rayWalls, stepPlayer, DT } from '../sim.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const reset = () => { applySpellFields({}); applyRules({}); };

// ------------------------------------------------------------ 1. definitions
{
  const seen = new Set();
  const GROUPS = ['Movement', 'Damage', 'Timing', 'Area', 'Effects'], UNITS = ['m', 's', '%', 'x', 'hp', '', 'm/s'];
  for (const f of SPELL_FIELDS) {
    const id = `${f.spell}.${f.key}`;
    assert.ok(!seen.has(id), `duplicate field ${id}`); seen.add(id);
    assert.ok(SPELLS[f.spell], `${id}: unknown skill`);
    assert.ok(f.label && f.hint, `${id}: needs a label and a hint`);
    assert.ok(GROUPS.includes(f.group), `${id}: bad group ${f.group}`);
    assert.ok(UNITS.includes(f.unit), `${id}: bad unit ${f.unit}`);
    for (const k of ['base', 'min', 'max', 'step']) assert.ok(Number.isFinite(f[k]), `${id}: ${k} must be a number`);
    assert.ok(f.min <= f.base && f.base <= f.max && f.step > 0, `${id}: base outside min..max`);
    assert.ok(f.min < f.max, `${id}: empty range`);
    assert.equal(num(f.spell, f.key), f.base);
  }
  for (const id of Object.keys(SPELLS)) assert.ok(SPELL_FIELDS.some((f) => f.spell === id), `${id} has no editable numbers`);
  assert.ok(SPELL_FIELDS.length >= 50);
  // applySpellFields: validates, returns only what changed, resets to base
  assert.deepEqual(applySpellFields({ dash: { dist: 12 } }), { dash: { dist: 12 } });
  assert.equal(num('dash', 'dist'), 12);
  assert.deepEqual(applySpellFields({ dash: { dist: 999, time: 'x' }, nope: { a: 1 }, shield: { reduce: NaN } }), {}, 'bad values are ignored');
  assert.equal(num('dash', 'dist'), 6, 'a second apply starts again from base');
  assert.deepEqual(applySpellFields({ dash: { dist: 6 } }), {}, 'the base value is not a change');
  assert.deepEqual(applySpellFields(null), {});
  assert.deepEqual(applyNums({ heal: { amount: 80 } }), { heal: { amount: 80 } }, 'applyNums is the same function');
  reset();
  assert.equal(num('heal', 'amount'), 50);
  // every global rule is listed once with a base that fits its range
  const keys = new Set();
  for (const r of RULES_INFO) {
    assert.ok(!keys.has(r.key), `duplicate rule ${r.key}`); keys.add(r.key);
    assert.ok(r.label && r.hint && r.group, `${r.key}: label, group and hint`);
    assert.ok(r.min <= BASE_RULES[r.key] && BASE_RULES[r.key] <= r.max && r.step > 0, `${r.key}: base outside min..max`);
    assert.ok(r.key in SIM, `${r.key} is not exported by sim.js`);
  }
  assert.ok(RULES_INFO.length >= 35);
}

// ------------------------------------------------------------ 2. every skill field changes behaviour and resets cleanly
let seq = 0;
function setup(loadout) {
  const room = new Room(2, 'hubplaza');
  const shooter = room.players.find((p) => p.team === 0);
  const enemy = room.players.find((p) => p.team === 1);
  for (const p of room.players) {
    p.isBot = false; // only move when we say so
    if (p !== shooter && p !== enemy) p.alive = false;
  }
  shooter.loadout = loadout;
  room.phase = 'live'; room.phaseT = 0; room.roundT = 999;
  shooter.x = -15; shooter.z = 28; shooter.y = 0;
  enemy.x = -15; enemy.z = 22; enemy.y = 0; // 6 m ahead in an open lane
  return { room, shooter, enemy };
}
const aimAt = (p, [tx, ty, tz]) => ({ yaw: Math.atan2(-(tx - p.x), -(tz - p.z)), pitch: Math.atan2(ty - (p.y + EYE_H), Math.hypot(tx - p.x, tz - p.z)) });
/** One tick of input; `flags` can press a skill key (q/e/r) or shoot. Aimed skills are armed with the key and fired by the next shot. */
function act(room, p, target, flags = {}, fire = true) {
  const a = aimAt(p, target);
  const base = { mx: 0, mz: 0, yaw: a.yaw, pitch: a.pitch, jump: false };
  room.queueInput(p, { seq: ++seq, ...base, shoot: false, q: false, e: false, r: false, ...flags });
  room.step();
  if (fire && p.armed >= 0) {
    p.fireCd = 0;
    room.queueInput(p, { seq: ++seq, ...base, shoot: true, q: false, e: false, r: false });
    room.step();
  }
}
const idle = (room, p, target, n) => { for (let i = 0; i < n; i++) act(room, p, target, {}, false); };
const evOf = (room, s) => room.events.filter((e) => e.k === 'spell' && e.s === s).pop();
const FAR = [-15, 1.6, 0];
const at = (e, y = 1.2) => [e.x, y, e.z];
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const evDist = (e) => Math.hypot(e.tx - e.fx, e.tz - e.fz);
const ray = (e) => Math.hypot(e.ex - e.ox, e.ez - e.oz);

// a spot with a wall 14..24 m ahead for the grapple scenarios
function grappleSpot() {
  const probe = setup(['grapple', 'dash', 'heal']);
  for (let k = 0; k < 360; k++) {
    const yaw = (k / 360) * Math.PI * 2;
    const d = rayWalls(-15, EYE_H, 28, -Math.sin(yaw), 0, -Math.cos(yaw), 40);
    if (d > 14 && d < 24 && Math.abs(-15 - Math.sin(yaw) * d) < 29 && Math.abs(28 - Math.cos(yaw) * d) < 29) return [-15 - Math.sin(yaw) * d, EYE_H, 28 - Math.cos(yaw) * d];
  }
  void probe;
  throw new Error('no wall to hook');
}
const HOOK = grappleSpot();

/** metric(spell.key) = a number measured in a fresh scenario; alt = a valid value to try (default: the minimum, or the maximum when base is the minimum). */
const M = {
  'dash.dist': { l: 'dash', run: ({ room, s }) => { const x = s.x, z = s.z; act(room, s, FAR, { q: true }); idle(room, s, FAR, 25); return Math.hypot(s.x - x, s.z - z); } },
  'dash.time': { l: 'dash', run: ({ room, s }) => { act(room, s, FAR, { q: true }); return s.dashT; } },
  'shield.reduce': { l: 'shield', run: ({ room, s, e }) => { act(room, s, FAR, { q: true }); room.damage(s, 40, e, false, ''); return s.maxHp - s.hp; } },
  'shield.time': { l: 'shield', run: ({ room, s }) => { act(room, s, FAR, { q: true }); return s.shieldT; } },
  'heal.amount': { l: 'heal', run: ({ room, s }) => { s.hp = 20; act(room, s, FAR, { q: true }); return s.hp; } },
  'shockwave.range': { l: 'shockwave', run: ({ room, s }) => { room.events.length = 0; act(room, s, FAR, { q: true }); return ray(evOf(room, 'shockwave')); } },
  'shockwave.radius': { l: 'shockwave', run: ({ room, s, e }) => { room.events.length = 0; act(room, s, [e.x - 0.7, 1.2, e.z], { q: true }); return evOf(room, 'shockwave').hit; }, setup: ({ e }) => { e.x += 0.7; } },
  'shockwave.push': { l: 'shockwave', run: ({ room, s, e }) => { act(room, s, at(e), { q: true }); return Math.hypot(e.dvx, e.dvz); } },
  'shockwave.time': { l: 'shockwave', run: ({ room, s, e }) => { act(room, s, at(e), { q: true }); return e.dashT; } },
  'pushback.radius': { l: 'pushback', run: ({ room, s }) => { room.events.length = 0; act(room, s, FAR, { q: true }); return evOf(room, 'pushback').n; } },
  'pushback.push': { l: 'pushback', run: ({ room, s, e }) => { act(room, s, FAR, { q: true }); return Math.hypot(e.dvx, e.dvz); } },
  'pushback.time': { l: 'pushback', run: ({ room, s, e }) => { act(room, s, FAR, { q: true }); return e.dashT; } },
  'bind.time': { l: 'bind', run: ({ room, s, e }) => { act(room, s, FAR, { q: true }); s.fireCd = 0; act(room, s, at(e), { shoot: true }, false); return e.rootT; } },
  'bind.window': { l: 'bind', run: ({ room, s }) => { room.cast(s, 0, { yaw: 0, pitch: 0 }); return s.bindBuffT; } },
  'firepool.range': { l: 'firepool', run: ({ room, s }) => { room.events.length = 0; act(room, s, FAR, { q: true }); const v = evOf(room, 'firepool'); return Math.hypot(v.tx - s.x, v.tz - s.z); } },
  'firepool.radius': { l: 'firepool', run: ({ room, s }) => { room.events.length = 0; act(room, s, FAR, { q: true }); return evOf(room, 'firepool').r; } },
  'firepool.time': { l: 'firepool', run: ({ room, s }) => { act(room, s, FAR, { q: true }); return room.zones[0].max; } },
  'firepool.dps': { l: 'firepool', run: ({ room, s, e }) => { act(room, s, [e.x, 0, e.z], { q: true }); idle(room, s, FAR, 40); return e.maxHp - e.hp; } },
  'firepool.linger': { l: 'firepool', run: ({ room, s, e }) => { act(room, s, [e.x, 0, e.z], { q: true }); idle(room, s, FAR, 2); return e.burnT; } },
  'nova.radius': { l: 'nova', setup: ({ e }) => { e.z = 25; }, run: ({ room, s, e }) => { act(room, s, FAR, { q: true }); return e.maxHp - e.hp; } },
  'nova.damage': { l: 'nova', setup: ({ e }) => { e.z = 25; }, run: ({ room, s, e }) => { act(room, s, FAR, { q: true }); return e.maxHp - e.hp; } },
  'nova.slow': { l: 'nova', setup: ({ e }) => { e.z = 25; }, run: ({ room, s, e }) => { act(room, s, FAR, { q: true }); return e.slowT; } },
  'barbed.window': { l: 'barbed', run: ({ room, s }) => { act(room, s, FAR, { q: true }); return s.bleedBuffT; } },
  'barbed.time': { l: 'barbed', run: ({ room, s, e }) => { act(room, s, FAR, { q: true }); s.fireCd = 0; act(room, s, at(e), { shoot: true }, false); return e.bleedT; } },
  'barbed.dps': { l: 'barbed', run: ({ room, s, e }) => { act(room, s, FAR, { q: true }); s.fireCd = 0; act(room, s, at(e), { shoot: true }, false); const hp = e.hp; idle(room, s, FAR, 40); return hp - e.hp; } },
  'barbed.moving': { l: 'barbed', run: ({ room, s, e }) => { act(room, s, FAR, { q: true }); s.fireCd = 0; act(room, s, at(e), { shoot: true }, false); e.vx = 5; const hp = e.hp; idle(room, s, FAR, 40); return hp - e.hp; } },
  'blink.dist': { l: 'blink', run: ({ room, s }) => { const x = s.x, z = s.z; act(room, s, FAR, { q: true }); return Math.hypot(s.x - x, s.z - z); } },
  'grapple.range': { l: 'grapple', run: ({ room, s }) => { act(room, s, HOOK, { q: true }); return s.dashT > 0 ? 1 : 0; } },
  'grapple.speed': { l: 'grapple', run: ({ room, s }) => { act(room, s, HOOK, { q: true }); return Math.hypot(s.dvx, s.dvz); } },
  'smoke.range': { l: 'smoke', run: ({ room, s }) => { act(room, s, FAR, { q: true }); const z = room.zones[0]; return Math.hypot(z.x - s.x, z.z - s.z); } },
  'smoke.radius': { l: 'smoke', run: ({ room, s }) => { act(room, s, FAR, { q: true }); return room.zones[0].r; } },
  'smoke.time': { l: 'smoke', run: ({ room, s }) => { act(room, s, FAR, { q: true }); return room.zones[0].max; } },
  'decoy.time': { l: 'decoy', run: ({ room, s }) => { act(room, s, FAR, { q: true }); return room.decoys[0].t; } },
  'decoy.speed': { l: 'decoy', run: ({ room, s }) => { act(room, s, FAR, { q: true }); const d = room.decoys[0], x = d.x, z = d.z; idle(room, s, FAR, 30); return Math.hypot(d.x - x, d.z - z); } },
  'decoy.range': { l: 'decoy', run: ({ room, s }) => { act(room, s, FAR, { q: true }); return dist(room.decoys[0], s); } },
  'slowtrap.range': { l: 'slowtrap', run: ({ room, s }) => { act(room, s, FAR, { q: true }); return dist(room.zones[0], s); } },
  'slowtrap.radius': { l: 'slowtrap', run: ({ room, s }) => { act(room, s, FAR, { q: true }); return room.zones[0].r; } },
  'slowtrap.time': { l: 'slowtrap', run: ({ room, s }) => { act(room, s, FAR, { q: true }); return room.zones[0].max; } },
  'slowtrap.arm': { l: 'slowtrap', run: ({ room, s }) => { act(room, s, FAR, { q: true }); return room.zones[0].arm; } },
  'slowtrap.slow': { l: 'slowtrap', run: ({ room, s, e }) => { act(room, s, [e.x, 0, e.z], { q: true }); idle(room, s, FAR, 80); return e.slowT; } },
  'slowtrap.max': { l: 'slowtrap', run: ({ room, s }) => { for (let i = 0; i < 3; i++) { s.cd[0] = 0; act(room, s, FAR, { q: true }); } return room.zones.filter((z) => z.kind === 'trap' && z.t > 0).length; } },
  'mark.range': { l: 'mark', setup: ({ e }) => { e.z = 19; }, run: ({ room, s, e }) => { act(room, s, at(e), { q: true }); return e.markT > 0 ? 1 : 0; } },
  'mark.radius': { l: 'mark', setup: ({ e }) => { e.x += 1; }, run: ({ room, s, e }) => { act(room, s, [e.x - 1, 1.2, e.z], { q: true }); return e.markT > 0 ? 1 : 0; } },
  'mark.time': { l: 'mark', run: ({ room, s, e }) => { act(room, s, at(e), { q: true }); return e.markT; } },
  'gravity.range': { l: 'gravity', run: ({ room, s }) => { act(room, s, FAR, { q: true }); return dist(room.zones[0], s); } },
  'gravity.radius': { l: 'gravity', run: ({ room, s }) => { act(room, s, FAR, { q: true }); return room.zones[0].r; } },
  'gravity.time': { l: 'gravity', run: ({ room, s }) => { act(room, s, FAR, { q: true }); return room.zones[0].max; } },
  'gravity.pull': { l: 'gravity', run: ({ room, s, e }) => { const x = e.x, z = e.z; act(room, s, [e.x + 2, 0, e.z], { q: true }); idle(room, s, FAR, 30); return Math.hypot(e.x - x, e.z - z); } },
  'polymorph.range': { l: 'polymorph', setup: ({ e }) => { e.z = 19; }, run: ({ room, s, e }) => { act(room, s, at(e), { q: true }); return e.polyT > 0 ? 1 : 0; } },
  'polymorph.radius': { l: 'polymorph', setup: ({ e }) => { e.x += 0.7; }, run: ({ room, s, e }) => { act(room, s, [e.x - 0.7, 1.2, e.z], { q: true }); return e.polyT > 0 ? 1 : 0; } },
  'polymorph.time': { l: 'polymorph', run: ({ room, s, e }) => { act(room, s, at(e), { q: true }); return e.polyT; } },
  'overcharge.mult': { l: 'overcharge', run: ({ room, s, e }) => { act(room, s, FAR, { q: true }); s.fireCd = 0; act(room, s, at(e), { shoot: true }, false); return e.maxHp - e.hp; } },
  'overcharge.window': { l: 'overcharge', run: ({ room, s }) => { room.cast(s, 0, { yaw: 0, pitch: 0 }); return s.overT; } },
};
function measure(id, nums) {
  applySpellFields(nums || {});
  const sc = M[id];
  const { room, shooter, enemy } = setup([sc.l, 'dash', 'heal']);
  const ctx = { room, s: shooter, e: enemy };
  if (sc.setup) sc.setup(ctx);
  const v = sc.run(ctx);
  applySpellFields({});
  return v;
}
for (const f of SPELL_FIELDS) {
  const id = `${f.spell}.${f.key}`;
  assert.ok(M[id], `no behaviour test for ${id}`);
  const alt = f.base > f.min ? f.min : f.max;
  const a = measure(id), b = measure(id, { [f.spell]: { [f.key]: alt } }), c = measure(id);
  assert.notEqual(a, b, `${id}: changing ${f.base} to ${alt} changed nothing (${a})`);
  assert.equal(a, c, `${id}: did not reset cleanly (${a} vs ${c})`);
  assert.ok(Number.isFinite(a) && Number.isFinite(b), `${id}: not a number`);
}
for (const id of Object.keys(M)) assert.ok(SPELL_FIELDS.some((f) => `${f.spell}.${f.key}` === id), `${id} is tested but not a field`);
// the biggest values keep the sim finite too
{
  const all = {};
  for (const f of SPELL_FIELDS) (all[f.spell] || (all[f.spell] = {}))[f.key] = f.max;
  assert.equal(Object.values(applySpellFields(all)).reduce((a, o) => a + Object.keys(o).length, 0), SPELL_FIELDS.filter((f) => f.max !== f.base).length);
  for (const f of SPELL_FIELDS) { const v = measure(`${f.spell}.${f.key}`, all); assert.ok(Number.isFinite(v), `${f.spell}.${f.key} at max`); }
}
console.log(`tunables: ${SPELL_FIELDS.length} skill fields change behaviour and reset`);

// ------------------------------------------------------------ 3. global rules: live bindings, reset, and real effects
{
  for (const r of RULES_INFO) {
    const alt = BASE_RULES[r.key] > r.min ? r.min : r.max;
    assert.deepEqual(applyRules({ [r.key]: alt }), { [r.key]: alt }, r.key);
    assert.equal(SIM[r.key], alt, `${r.key} should be live in sim.js`);
    assert.deepEqual(applyRules({ [r.key]: r.max * 10 }), {}, `${r.key}: out of range is ignored`);
    assert.equal(SIM[r.key], BASE_RULES[r.key], `${r.key} resets`);
  }
  applyRules({ ROUND_TIME: 45, WIN_ROUNDS: 2, ROUND_START_FREEZE: 1, MAX_HP: 90, FFA_KILLS: 7, FFA_TIME: 120 });
  const r = new Room(2, 'hubplaza');
  assert.equal(r.roundT, 45); assert.equal(r.winRounds, 2); assert.equal(r.phaseT, 3); // first round of a match waits 2 s longer
  assert.ok(r.players.every((p) => p.maxHp === 90 && p.hp === 90), 'max health rule');
  r.phase = 'countdown'; r.phaseT = 0.01; r.step(); // countdown -> live
  assert.equal(r.phase, 'live');
  const f = new Room('ffa', 'hubplaza');
  assert.equal(f.ffaKills, 7); assert.equal(f.roundT, 120);
  const cust = new Room(2, 'hubplaza', { custom: { rounds: 4, time: 100 } });
  assert.equal(cust.winRounds, 4); assert.equal(cust.roundTime, 100, 'custom matches keep their own');
  r.round = 1; r.scores = [1, 0]; r.endRound(0); assert.equal(r.phase, 'matchEnd', 'WIN_ROUNDS 2 ends the match after the second round win');
  applyRules({ ROUND_END_TIME: 9 });
  const r2 = new Room(2, 'hubplaza'); r2.phase = 'live'; r2.endRound(0); assert.equal(r2.phaseT, 9);
  applyRules({ FFA_KILLS: 7, RESPAWN_TIME: 11, SPAWN_PROTECT: 4 });
  const q = new Room('ffa', 'hubplaza'); q.phase = 'live'; q.kill(q.players[1], q.players[0], false); assert.equal(q.players[1].respawnT, 11);
  reset();
  // hit radius and headshot height change what a shot hits
  const mk = () => { const { room, shooter, enemy } = setup(['dash', 'heal', 'shield']); enemy.x += 0.8; return { room, shooter, enemy }; };
  const shotHp = () => { const { room, shooter, enemy } = mk(); act(room, shooter, [enemy.x - 0.8, 1.2, enemy.z], { shoot: true }, false); return enemy.hp; };
  const full = shotHp(); applyRules({ HIT_PAD: 0.6 }); const wide = shotHp(); reset();
  assert.equal(full, 150); assert.ok(wide < 150, 'a thicker body is hit by a target that was missed');
  applyRules({ BODY_DMG: 100, HEAD_DMG: 100 });
  const { room: br, shooter: bs, enemy: be } = setup(['dash', 'heal', 'shield']);
  act(br, bs, [be.x, 1.2, be.z], { shoot: true }, false); assert.equal(be.hp, 50);
  reset();
  // bot reaction: with a huge reaction delay nobody shoots in the first seconds, with none they do
  const shots = (rules) => {
    applyRules(rules); const rm = new Room(2, 'hubplaza'); rm.phase = 'live'; rm.phaseT = 0;
    let n = 0; for (let i = 0; i < 60 * 12; i++) { rm.step(); for (const e of rm.events) if (e.k === 'shot') n++; rm.events.length = 0; }
    reset(); return n;
  };
  assert.ok(shots({ BOT_REACT: 1, BOT_REACT_SLOW: 2 }) < shots({ BOT_REACT: 0, BOT_REACT_SLOW: 0 }), 'bot reaction time is live');
}
console.log('tunables: global rules are live');

// ------------------------------------------------------------ 4. client and server run the same numbers
{
  const server = SIM; // the module the server imports
  const client = await import('../sim.js?client'); // a second copy, like the browser's
  assert.notEqual(client, server);
  const nums = { dash: { dist: 11, time: 0.3 }, blink: { dist: 14 }, shield: { reduce: 70 } };
  const rules = { MOVE_SPEED: 9, JUMP_V: 10, PLAYER_R: 0.5, CROUCH_SPEED: 0.5 };
  server.useMap('hubplaza'); client.useMap('hubplaza'); // both on the same floor
  assert.deepEqual(server.applySpellFields(nums), client.applySpellFields(nums));
  assert.deepEqual(server.applyRules(rules), client.applyRules(rules));
  assert.deepEqual(JSON.stringify(server.SPELL_FIELDS), JSON.stringify(client.SPELL_FIELDS));
  for (const f of server.SPELL_FIELDS) assert.equal(server.num(f.spell, f.key), client.num(f.spell, f.key));
  const st = () => ({ x: -10, y: 0, z: 10, vx: 0, vy: 0, vz: 0, dvx: 0, dvz: 0, dashT: 0, speed: server.MOVE_SPEED });
  const a = st(), b = st();
  for (let i = 0; i < 240; i++) {
    const inp = { mx: i % 40 < 20 ? 1 : -1, mz: 1, yaw: i * 0.01, jump: i % 90 === 0, crouch: i % 100 > 80 };
    server.stepPlayer(a, inp, server.DT); client.stepPlayer(b, inp, client.DT);
  }
  assert.deepEqual(a, b, 'client prediction equals the server');
  // a dash lasting longer than a prediction frame still ends in the same place
  const d1 = st(), d2 = st();
  const sp = server.num('dash', 'dist') / server.num('dash', 'time');
  for (const [d, sim] of [[d1, server], [d2, client]]) { d.dvx = sp; d.dashT = sim.num('dash', 'time'); for (let i = 0; i < 40; i++) sim.stepPlayer(d, { mx: 0, mz: 0, yaw: 0 }, sim.DT); }
  assert.deepEqual(d1, d2);
  assert.ok(Math.abs(d1.x - -10 - 11) < 1.5 || d1.x > -10, 'dash covered its distance');
  reset(); client.applySpellFields({}); client.applyRules({});
  assert.equal(client.num('dash', 'dist'), 6);
}
console.log('tunables: client and server agree');

// ------------------------------------------------------------ 5. bots still play with everything at its extremes
{
  for (const mode of ['min', 'max']) {
    const nums = {};
    for (const f of SPELL_FIELDS) (nums[f.spell] || (nums[f.spell] = {}))[f.key] = mode === 'min' ? f.min : f.max;
    applySpellFields(nums);
    const casts = {};
    let shots = 0, hits = 0;
    for (const m of [2, 3]) {
      const rm = new Room(m, m === 2 ? 'hubplaza' : 'cellblock');
      for (const p of rm.players) p.loadout = Object.keys(SPELLS).filter((id) => SPELLS[id].cost <= 2).slice(0, 3);
      const ids = Object.keys(SPELLS);
      rm.players.forEach((p, i) => { p.loadout = [ids[(i * 3) % ids.length], ids[(i * 3 + 1) % ids.length], ids[(i * 3 + 2) % ids.length]]; });
      for (let i = 0; i < 60 * 70; i++) {
        rm.step();
        for (const e of rm.events) { if (e.k === 'spell') casts[e.s] = (casts[e.s] || 0) + 1; if (e.k === 'shot') shots++; if (e.k === 'hit') hits++; }
        rm.events.length = 0;
        for (const p of rm.players) for (const k of ['x', 'y', 'z', 'vx', 'vz', 'hp']) assert.ok(Number.isFinite(p[k]), `${mode}: NaN in ${k}`);
      }
    }
    assert.ok(shots > 20 && hits > 0, `${mode}: bots stopped shooting`);
    assert.ok(Object.keys(casts).length >= 8, `${mode}: bots only cast ${Object.keys(casts).join(',')}`);
    reset();
  }
}
console.log('tunables: bots play with every number at its extremes');

// ------------------------------------------------------------ 6. the server saves, serves and reloads the numbers
{
  const port = 3620 + Math.floor(Math.random() * 9);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aim-tun-'));
  const key = 'tunables-test-key-123';
  const boot = async () => {
    const srv = spawn('node', ['server.js'], { cwd: root, env: { ...process.env, PORT: String(port), DATA_DIR: dir, ADMIN_KEY: key }, stdio: ['ignore', 'pipe', 'inherit'] });
    await new Promise((res, rej) => {
      srv.stdout.on('data', (d) => { if (String(d).includes('running')) res(); });
      srv.on('exit', (c) => rej(new Error('server exited ' + c)));
      setTimeout(() => rej(new Error('server start timeout')), 8000);
    });
    return srv;
  };
  const get = async () => (await fetch(`http://localhost:${port}/api/tuning`)).json();
  const post = async (route, body) => (await fetch(`http://localhost:${port}${route}`, { method: 'POST', headers: { 'x-admin-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  let srv = await boot();
  try {
    let t = await get();
    assert.equal(t.spellFields.length, SPELL_FIELDS.length);
    assert.deepEqual(t.nums, {});
    assert.ok(t.rulesInfo.some((r) => r.key === 'ROUND_TIME'));
    const f0 = t.spellFields[0];
    assert.deepEqual(Object.keys(f0).sort(), ['base', 'group', 'hint', 'key', 'label', 'max', 'min', 'spell', 'step', 'unit']);
    const r = await post('/api/admin/tuning', { tune: {}, nums: { dash: { dist: 12 }, heal: { amount: 9999 }, nope: { x: 1 } } });
    assert.equal(r.ok, true);
    assert.deepEqual(r.nums, { dash: { dist: 12 } }, 'out of range / unknown entries are dropped');
    assert.deepEqual((await get()).nums, { dash: { dist: 12 } });
    assert.equal((await post('/api/admin/rules', { rules: { ROUND_TIME: 75, MAX_HP: 120 } })).ok, true);
    await new Promise((res) => setTimeout(res, 800)); // (the store writes a moment after a change, and Windows stops the server without letting it finish)
    srv.kill(); await new Promise((res) => srv.on('exit', res));
    srv = await boot(); // numbers survive a restart
    t = await get();
    assert.deepEqual(t.nums, { dash: { dist: 12 } });
    assert.equal(t.rules.ROUND_TIME, 75); assert.equal(t.rules.MAX_HP, 120);
    assert.equal((await post('/api/admin/tuning', { tune: {}, nums: {} })).ok, true);
    assert.deepEqual((await get()).nums, {}, 'saving an empty list puts everything back');
  } finally { srv.kill(); }
}
console.log('tunables: server saves and reloads');
console.log('tunables: ok');
