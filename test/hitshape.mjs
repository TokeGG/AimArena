// What you see is what you hit: points taken from the skin of every god, standing, running every way, crouching and looking up and down (test/data/hitpoints.json, in millimetres), are shot at from all
// sides. Then the moment and the place a shot is judged from.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { rayPlayer, stepPlayer, eyeAt, placed, headOf, MODELS, EYE_H, CROUCH_EYE, DT, useMap } from '../sim.js';
import { Room } from '../game.js';
import { SKINS } from '../skins.js';

const pts = JSON.parse(fs.readFileSync(new URL('./data/hitpoints.json', import.meta.url), 'utf8'));
const HOW = { idle: {}, fwd: { vz: -7 }, back: { vz: 7 }, left: { vx: 7 }, right: { vx: -7 }, crouch: { ck: 1 }, cfwd: { ck: 1, vz: -5.25 }, up: { pitch: 0.7 }, down: { pitch: -0.7 } }; // (left and right as the body sees them)
const own = (body) => body.replace(/2$/, ''); // zeus2: the body of the legendary skin, hit in the shape of its god
assert.deepEqual(Object.keys(pts).sort(), [...Object.keys(MODELS), ...SKINS.filter((s) => s.body).map((s) => s.body)].sort(), 'every god and every legendary body is measured');
const shoot = (p, from, at) => { const d = at.map((v, i) => v - from[i]), l = Math.hypot(...d); return rayPlayer(...from, d[0] / l, d[1] / l, d[2] / l, p); };
for (const god in pts) for (const m in HOW) {
  const p = { model: own(god), x: 3, y: 0, z: -2, yaw: 0, pitch: 0, vx: 0, vz: 0, ck: 0, ...HOW[m] }, n = { head: [0, 0, 0], body: [0, 0, 0] };
  for (const part of ['head', 'body']) { const a = pts[god][m][part]; for (let i = 0; i < a.length; i += 3) for (let k = 0; k < 6; k++) { const az = k * 1.0472 + 0.2, at = [3 + a[i] / 1000, a[i + 1] / 1000, -2 + a[i + 2] / 1000], r = shoot(p, [3 + Math.sin(az) * 9, 1.6, -2 - Math.cos(az) * 9], at); n[part][0]++; if (r) n[part][1]++; if (r && r.head) n[part][2]++; } }
  assert.ok(n.head[1] / n.head[0] > 0.95, `${god} ${m}: ${(100 * n.head[1] / n.head[0]).toFixed(1)}% of the head can be hit`);
  assert.ok(n.head[2] / n.head[0] > 0.82, `${god} ${m}: ${(100 * n.head[2] / n.head[0]).toFixed(1)}% of the head is a headshot`); // the rest is behind a shoulder or an arm from that side
  assert.ok(n.body[1] / n.body[0] > 0.96, `${god} ${m}: ${(100 * n.body[1] / n.body[0]).toFixed(1)}% of the body can be hit`);
}
// ... and not much more than you see
for (const god in pts) for (const m of ['idle', 'fwd', 'crouch']) {
  const p = { model: own(god), x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0, ck: 0, ...HOW[m] }, h = headOf(p), up = pts[god][m].head.filter((_, i) => i % 3 === 1), top = Math.max(...up) / 1000;
  for (const side of [-0.3, 0.3]) assert.equal(shoot(p, [side, h[1], 9], [side, h[1], 0]), null, `${god} ${m}: beside the head is a miss`);
  assert.equal(shoot(p, [0, top + 0.2, 9], [0, top + 0.2, 0]), null, `${god} ${m}: over the head is a miss`); assert.ok(shoot(p, [0, h[1], 9], h).head);
}
// the shape turns and moves with the player
{ const p = { model: 'zeus', x: 5, y: 1, z: 5, yaw: 1.2, ck: 1, pitch: 0, vx: 0, vz: 0 }, h = headOf(p); assert.ok(Math.hypot(h[0] - 5, h[2] - 5) > 0.12, 'a crouched head is well in front of the feet'); assert.ok(Math.abs((h[0] - 5) * Math.sin(1.2) + (h[2] - 5) * Math.cos(1.2) + Math.hypot(h[0] - 5, h[2] - 5)) < 0.04, 'towards where the player looks'); assert.ok(shoot(p, [9, 2.6, -3], h).head); }

// ---- the shot leaves from where your eye was when you clicked, not from where the next step puts you
useMap('colosseum');
{
  const p = { x: 0, y: 0, z: 20, vx: 0, vy: 0, vz: 0, dvx: 0, dvz: 0, dashT: 0 }, run = { mx: 1, mz: 0, yaw: 0, jump: false, crouch: false };
  for (let i = 0; i < 40; i++) stepPlayer(p, run, DT); const a = eyeAt(p, 0), b = eyeAt(p, 1), m = eyeAt(p, 0.5);
  assert.ok(Math.abs(b.x - p.x) < 1e-9 && b.x - a.x > 0.1, 'between the last two steps'); assert.ok(Math.abs(m.x - (a.x + b.x) / 2) < 1e-9); assert.ok(Math.abs(b.y - EYE_H) < 1e-6);
  // crouching: the eye goes down over a few steps, the same way for the server and for your picture
  stepPlayer(p, { ...run, crouch: true }, DT); const y1 = eyeAt(p, 1).y; assert.ok(y1 < EYE_H - 0.03 && y1 > CROUCH_EYE + 0.1, `one step into a crouch the eye is at ${y1.toFixed(2)}`); for (let i = 0; i < 40; i++) stepPlayer(p, { ...run, crouch: true }, DT); assert.ok(Math.abs(eyeAt(p, 1).y - CROUCH_EYE) < 0.01);
}
{ // put back on the spawn: the eye is there and nowhere between it and where they fell
  const p = { x: 0, y: 0, z: 20, vx: 0, vy: 0, vz: 0, dvx: 0, dvz: 0, dashT: 0 }; for (let i = 0; i < 9; i++) stepPlayer(p, { mx: 1, mz: 0, yaw: 0, jump: false, crouch: false }, DT);
  p.x = -3; p.y = 0; p.z = -18; placed(p); for (const f of [0, 0.3, 0.7, 1]) { const e = eyeAt(p, f); assert.deepEqual([e.x, e.z], [-3, -18]); assert.ok(Math.abs(e.y - EYE_H) < 1e-9); }
}
{
  const r = new Room(2, 'colosseum'), s = r.players.find((q) => q.team === 0); for (const q of r.players) { q.isBot = false; q.x = q.team ? 3 : -3; q.z = -18; } r.phase = 'live'; r.phaseT = 0; r.roundT = 999; s.alive = true; s.x = 0; s.z = 18; s.y = 0; let seq = 0; const inp = (o) => ({ seq: ++seq, mx: 1, mz: 0, yaw: 0, pitch: 0, jump: false, crouch: false, shoot: false, q: false, e: false, r: false, vt: r.tick, ...o });
  for (let i = 0; i < 40; i++) { r.queueInput(s, inp()); r.step(); }
  const want = eyeAt(s, 0.25).x; r.events.length = 0; s.fireCd = 0; r.queueInput(s, inp({ shoot: true, sf: 0.25 })); r.step(); const e = r.events.find((q) => q.k === 'shot'); assert.ok(e, 'the shot was fired'); assert.ok(Math.abs(e.ox - want) < 0.011, `the shot left from ${e.ox}, the eye was at ${want.toFixed(3)}`);
}
// a rewound target is judged as it stood then: turned, leaning and half crouched
{
  const r = new Room(2, 'colosseum'), p = r.players[0]; r.tick = 12; p.hist = [{ n: 10, x: 0, y: 0, z: 0, yaw: 3.1, pitch: 0, vx: 0, vz: 7, ck: 0 }, { n: 12, x: 1, y: 0, z: 0, yaw: -3.1, pitch: 0.4, vx: 0, vz: 0, ck: 1 }]; const h = r.rewound(p, 11);
  assert.equal(h.model, p.model); assert.ok(Math.abs(h.x - 0.5) < 1e-9 && Math.abs(h.ck - 0.5) < 1e-9 && Math.abs(h.vz - 3.5) < 1e-9 && Math.abs(h.pitch - 0.2) < 1e-9); assert.ok(Math.abs(Math.abs(h.yaw) - Math.PI) < 0.01, 'the short way round');
}
console.log('hitshape: ok');
