// The rig animator's states on a small made-up skeleton: strafe, backing up, landing, getting hit, a burst of shots, falling down, and the numbers that edit them.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { RigAnimator, RIG_BONES } from '../rigpose.js';
import { FX_INFO, fxNum, setFx } from '../rigfx.js';
import { phaseRate, stepLength, stanceShare, footAt, solveLeg, Facing } from '../rigloco.js';

const bones = {}; const mk = (n, parent, x, y, z) => { const b = new THREE.Bone(); b.name = n; b.position.set(x, y, z); (parent || root).add(b); bones[n] = b; return b; };
const root = new THREE.Object3D();
const hips = mk('hips', null, 0, 1, 0), spine = mk('spine', hips, 0, 0.15, 0), chest = mk('chest', spine, 0, 0.2, 0), neck = mk('neck', chest, 0, 0.25, 0); mk('head', neck, 0, 0.1, 0);
for (const [s, x] of [['l', 0.2], ['r', -0.2]]) {
  const sh = mk('shoulder_' + s, chest, x * 0.4, 0.2, 0), ua = mk('upperarm_' + s, sh, x * 0.5, 0, 0), fa = mk('forearm_' + s, ua, 0, -0.3, 0); mk('hand_' + s, fa, 0, -0.25, 0);
  const th = mk('thigh_' + s, hips, x * 0.5, -0.05, 0), sn = mk('shin_' + s, th, 0, -0.45, 0); mk('foot_' + s, sn, 0, -0.45, 0);
}
root.updateMatrixWorld(true);
const restPose = Object.values(bones).map((b) => [b, b.position.clone(), b.quaternion.clone(), b.scale.clone()]);
const hold = { r: { x: -1.45, z: 0.5, e: -0.15 }, l: { x: -1.4, z: -0.8, e: -0.1 }, walk: 0.3, arc: 0.3, elbowArc: 0, rest: { r: { x: -1.45, z: -0.04, e: -0.25 }, walk: 0.3, grace: 0 } };
const base = { phase: 0, move: 0, casting: false, time: 0, dt: 1 / 60, vf: 0, vs: 0, swing: -1, hand: 0, air: 0, dead: false, recoil: 0 };
const run = (frames, f) => {
  for (const [b, p0, q0, s0] of restPose) { b.position.copy(p0); b.quaternion.copy(q0); b.scale.copy(s0); } root.updateMatrixWorld(true); // every run starts from the rest pose (the animator reads its rest from the bones)
  const a = new RigAnimator(bones, { armRest: -0.1, elbow: 0.12, stride: 0.55, style: {} }); a.hold = hold; a.gripForce = 0;
  const mx = new Float32Array(a.cur.length);
  for (let k = 0; k < frames; k++) { const p = { ...base, time: k / 60 }; f(p, k, a); a.update(p); for (let i = 0; i < a.cur.length; i++) { assert.ok(Number.isFinite(a.cur[i]), 'finite'); mx[i] = Math.max(mx[i], Math.abs(a.cur[i])); } }
  return { a, mx, at: (b, ax) => a.cur[RIG_BONES.indexOf(b) * 3 + ax], max: (b, ax) => mx[RIG_BONES.indexOf(b) * 3 + ax] };
};
const move = (vf, vs) => (p, k) => { const v = Math.hypot(vf, vs); p.vf = vf; p.vs = vs; p.speed = v; p.move = Math.min(1, v / 7); p.phase = (k / 60) * phaseRate(v, 0); };

setFx({});
// legs follow the way you go and the waist twists back: hips turn to the strafe (limited), the head stays on the aim; with the number at 0 the legs stay square to the aim
const sl = run(180, move(0, 5)), sr = run(180, move(0, -5)), fwd = run(180, move(7, 0)), dg = run(180, move(5, 5));
const ry = (r, b) => r.at(b, 1), twistSum = (r) => ['hips', 'spine', 'chest', 'neck', 'head'].reduce((t, b) => t + ry(r, b), 0);
assert.ok(Math.abs(ry(sl, "hips")) > 0.7 && Math.abs(ry(sl, "hips")) < 1.2, 'a sidestep turns the legs about 55 degrees');
assert.ok(ry(sl, 'hips') * ry(sr, 'hips') < 0, 'the legs turn with the way you go');
assert.ok(Math.abs(ry(dg, "hips")) > 0.55 && Math.abs(ry(dg, "hips")) < 1.0 && Math.abs(ry(fwd, 'hips')) < 0.25, 'a diagonal turns them about half as far, straight ahead not at all');
for (const r of [sl, sr, dg]) assert.ok(Math.abs(twistSum(r)) < 0.2, 'the head and chest stay on the aim: the twists cancel');
assert.ok(Math.abs(ry(sl, 'hips') + ry(sl, 'spine') + ry(sl, 'chest')) < Math.abs(ry(sl, 'hips')) * 0.3, 'the chest keeps nearer to the aim than the hips');
setFx({ locomotion: { legFollow: 0 } }); assert.ok(Math.abs(ry(run(180, move(0, 5)), 'hips')) < 0.25, 'legFollow 0 keeps the legs square'); setFx({});
// backing up with the legs facing forward (the cycle runs backwards, the legs do not turn round)
const bb = run(180, move(-5, 0)); assert.ok(Math.abs(ry(bb, 'hips')) < 0.25, 'backing up keeps the legs facing forward');
// backing up: shorter steps than forward, knees bent
const bw = run(180, move(-3.5, 0)); assert.ok(bw.max('thigh_l', 0) < fwd.max('thigh_l', 0), 'backing up steps shorter');
// a hit from the front throws the chest back, from behind pitches it forward; 0 flinch does nothing
const hf = run(30, (p, k) => { p.hurt = k / 60; p.hurtFrom = 1; p.hurtSide = 0.3; }), hb = run(30, (p, k) => { p.hurt = k / 60; p.hurtFrom = -1; });
assert.ok(hf.mx[RIG_BONES.indexOf('chest') * 3] > 0.1 && hb.mx[RIG_BONES.indexOf('chest') * 3] > 0.1, 'flinch');
const hfv = (() => { let v = 0; const r = run(20, (p, k) => { p.hurt = k / 60; p.hurtFrom = 1; }); v = r.at('chest', 0); return v; })(), hbv = (() => { const r = run(20, (p, k) => { p.hurt = k / 60; p.hurtFrom = -1; }); return r.at('chest', 0); })();
assert.ok(hfv < hbv, 'front hit = back, behind hit = forward');
setFx({ hurt: { flinch: 0 } }); assert.ok(run(30, (p, k) => { p.hurt = k / 60; }).max('chest', 0) < 0.06, 'flinch 0'); setFx({});
const none = run(60, (p) => { p.hurt = -1; }); assert.ok(none.max('chest', 0) < 0.08, 'no hit, no flinch');
// a burst of shots joins up (the kick does not drop to zero between shots), and a crouch steadies it
const burst = run(120, (p, k) => { p.recoil = Math.exp(-((k % 11) / 60) * 14); }); assert.ok(burst.max('upperarm_r', 0) > 1.5 && burst.max('chest', 0) > 0.02, 'recoil kicks the arm and rocks the chest');
// the fall: the knees give early on
const dead = run(60, (p) => { p.dead = true; }); assert.ok(dead.max('shin_l', 0) > 0.4, 'knees buckle'); setFx({ dead: { buckle: 0 } }); assert.ok(run(60, (p) => { p.dead = true; }).max('shin_l', 0) < 0.2, 'buckle 0'); setFx({});
// landing: knees give and the body sinks
const land = run(90, (p, k) => { p.air = k < 30 ? 0.6 * Math.sin((k / 30) * Math.PI) : 0; }); assert.ok(land.max('shin_l', 0) > 0.8, 'landing squat');
// every number is a real, bounded field and the new groups are there
for (const g of ['strafe', 'backpedal', 'land', 'hurt']) assert.ok(FX_INFO[g], g);
for (const [g, i] of Object.entries(FX_INFO)) for (const [k, f] of Object.entries(i.fields)) { setFx({ [g]: { [k]: 99 } }); assert.equal(fxNum(g, k), f.max, `${g}.${k} clamps`); setFx({ [g]: { [k]: -5 } }); assert.equal(fxNum(g, k), f.min); }
setFx({});
console.log('rigpose: ok');
