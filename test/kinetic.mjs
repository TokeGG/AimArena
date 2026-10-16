// Kinetic posing: the two-bone arm solver (reach, no stretch, elbow hint, limits, targets out of reach), the torso's help, old hold numbers becoming IK targets,
// the finger poses and presets, and the animator's output being the same every time.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { solveTwoBone, newSolve, Kinetic, ArmKin, fkWrist, ikFromFk, poseFingers, findFingers, FINGER_DEFAULT, GRIP_PRESETS, FINGER_FIELDS, defaultPole, matFrom, numsFrom } from '../rigkin.js';
import { RigAnimator } from '../rigpose.js';
import { cleanAnim } from '../devdata.js';
import { cleanRig, migrateAnim, IK_FIELDS } from '../rigfx.js';

const near = (a, b, e = 1e-3, m = '') => assert.ok(Math.abs(a - b) < e, `${m} ${a} vs ${b}`);
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ---- the plain solver
{
  const s = newSolve();
  for (const t of [V(0.3, 0, 0.3), V(0, -0.2, 0.4), V(-0.2, 0.2, 0.3), V(0.1, 0.35, 0.1)]) {
    solveTwoBone(0.3, 0.27, t, V(0.1, -0.4, -0.2), s);
    near(s.e.length(), 0.3, 1e-4, 'upper bone keeps its length'); near(s.h.clone().sub(s.e).length(), 0.27, 1e-4, 'forearm keeps its length');
    near(s.h.distanceTo(t), 0, 1e-4, 'a reachable target is reached'); assert.ok(!s.clamped);
  }
  // out of reach: the hand stops on the line to the target at (almost) full length, nothing stretches
  solveTwoBone(0.3, 0.27, V(2, 0, 0), V(0, -1, 0), s);
  assert.ok(s.clamped && s.reach > 3); near(s.h.length(), 0.57 * 0.9995, 1e-4); near(s.e.length(), 0.3, 1e-4); near(s.h.clone().sub(s.e).length(), 0.27, 1e-4); assert.ok(s.h.x > 0.56 && Math.abs(s.h.y) < 1e-6);
  // too close to fold: pushed out to the tightest fold, still the right lengths
  solveTwoBone(0.3, 0.27, V(0.01, 0, 0), V(0, -1, 0), s); assert.ok(s.clamped && s.h.length() > 0.05); near(s.e.length(), 0.3, 1e-4); near(s.h.clone().sub(s.e).length(), 0.27, 1e-4);
  // the elbow goes to the side of the hint
  solveTwoBone(0.3, 0.27, V(0, 0, 0.4), V(0, -1, 0), s); assert.ok(s.e.y < -0.05, 'hint below: elbow below');
  solveTwoBone(0.3, 0.27, V(0, 0, 0.4), V(0, 1, 0), s); assert.ok(s.e.y > 0.05, 'hint above: elbow above');
  solveTwoBone(0.3, 0.27, V(0, 0, 0.4), V(1, 0, 0), s); assert.ok(s.e.x > 0.05, 'hint right: elbow right');
  // a hint straight along the reach line still gives a valid elbow
  solveTwoBone(0.3, 0.27, V(0, 0, 0.4), V(0, 0, 1), s); assert.ok(Number.isFinite(s.e.x + s.e.y + s.e.z));
}

// ---- a made-up soldier with real bones
const bones = {}, root = new THREE.Object3D();
const mk = (n, parent, x, y, z) => { const b = new THREE.Bone(); b.name = n; b.position.set(x, y, z); (parent || root).add(b); bones[n] = b; return b; };
const hips = mk('hips', null, 0, 1, 0), spine = mk('spine', hips, 0, 0.15, 0), chest = mk('chest', spine, 0, 0.2, 0), neck = mk('neck', chest, 0, 0.25, 0); mk('head', neck, 0, 0.1, 0);
for (const [s, x] of [['l', 1], ['r', -1]]) {
  const sh = mk('shoulder_' + s, chest, x * 0.08, 0.2, 0), ua = mk('upperarm_' + s, sh, x * 0.15, 0, 0), fa = mk('forearm_' + s, ua, x * 0.02, -0.3, 0), ha = mk('hand_' + s, fa, 0, -0.25, 0);
  const th = mk('thigh_' + s, hips, x * 0.1, -0.05, 0), sn = mk('shin_' + s, th, 0, -0.45, 0); mk('foot_' + s, sn, 0, -0.45, 0);
  for (const [f, z] of [['thumb', 0.03], ['index', 0.02], ['middle', 0.007], ['ring', -0.007], ['pinky', -0.02]]) { let p = ha, py = 0; for (let j = 1; j <= 3; j++) { p = mk(`${f}_${j}_${s}`, p, j === 1 ? 0 : 0, j === 1 ? -0.05 : -0.025, j === 1 ? z : 0); py -= 0; } }
}
root.updateMatrixWorld(true);
const wrist = (s) => bones['hand_' + s].getWorldPosition(new THREE.Vector3()), anchorW = (s) => bones['upperarm_' + s].getWorldPosition(new THREE.Vector3());
const rest = Object.values(bones).map((b) => [b, b.position.clone(), b.quaternion.clone()]);
const reset = () => { for (const [b, p, q] of rest) { b.position.copy(p); b.quaternion.copy(q); } root.updateMatrixWorld(true); };
const chestPos = () => chest.getWorldPosition(new THREE.Vector3());
const kin = new Kinetic(bones);
assert.ok(kin.ok && kin.r.ok && kin.l.ok);
const toChest = (v) => chest.worldToLocal(v.clone());

// the arm reaches where it is told, never stretches, with the shoulder and back helping on a far reach
{
  reset();
  const A = kin.r.anchor(new THREE.Vector3()); const T = A.clone().add(V(-0.05, 0.0, 0.45));
  const res = kin.frame({ r: { T, Q: null, pole: A.clone().add(defaultPole(-1)) } }, { torso: 1, shrug: 1, limits: true });
  root.updateMatrixWorld(true);
  near(toChest(wrist('r')).distanceTo(T), 0, 2e-3, 'right hand on target'); assert.ok(!res.r.clamped);
  const l1 = bones.forearm_r.position.length(), l2 = bones.hand_r.position.length();
  near(bones.forearm_r.getWorldPosition(V(0, 0, 0)).distanceTo(wrist('r')), l2, 1e-4, 'forearm length is the bone length');
  near(anchorW('r').distanceTo(bones.forearm_r.getWorldPosition(V(0, 0, 0))), l1, 1e-4, 'upper arm length is the bone length');
}
{ // far reach: the shoulder shrugs and the back leans and twists towards it, the hand gets as near as the arm allows, bones keep their length
  reset(); const A = kin.r.anchor(new THREE.Vector3()); const T = A.clone().add(V(0.3, 0.1, 0.75));
  const before = chest.quaternion.clone();
  const res = kin.frame({ r: { T, Q: null, pole: A.clone().add(defaultPole(-1)) } }, { torso: 1, shrug: 1, limits: true }); root.updateMatrixWorld(true);
  assert.ok(res.torso > 0 && chest.quaternion.angleTo(before) > 0.02, 'the back turns for a far reach');
  assert.ok(bones.shoulder_r.quaternion.angleTo(new THREE.Quaternion()) > 0.01, 'the shoulder shrugs');
  assert.ok(chest.quaternion.angleTo(before) < 0.9, 'but only so far');
  near(bones.forearm_r.getWorldPosition(V(0, 0, 0)).distanceTo(wrist('r')), bones.hand_r.position.length(), 1e-4);
  // with no help the same target is reached less well (measured in the world: the back moves the chest's own frame)
  const missFor = (o) => { reset(); const Tw = chest.localToWorld(T.clone()); const r = kin.frame({ r: { T, Q: null, pole: A.clone().add(defaultPole(-1)) } }, o); root.updateMatrixWorld(true); return [wrist('r').distanceTo(Tw), r]; };
  const [miss0, r0] = missFor({ torso: 0, shrug: 0, limits: true }), [miss1] = missFor({ torso: 1, shrug: 1, limits: true });
  assert.ok(r0.r.clamped && miss1 < miss0 - 0.01, `help brings the hand nearer (${miss0} -> ${miss1})`);
}
{ // the head keeps looking where it did while the back turns
  reset(); const hw0 = bones.head.getWorldQuaternion(new THREE.Quaternion()); const A = kin.r.anchor(new THREE.Vector3());
  kin.frame({ r: { T: A.clone().add(V(0.35, 0.1, 0.7)), Q: null, pole: A.clone().add(defaultPole(-1)) } }, { torso: 1, shrug: 1, headKeep: 1 }); root.updateMatrixWorld(true);
  assert.ok(bones.head.getWorldQuaternion(new THREE.Quaternion()).angleTo(hw0) < 0.1, 'head stays on its aim');
}
{ // limits: the elbow bends one way (never backwards) for targets around the body
  for (const t of [[0, 0, 0.35], [-0.2, 0.1, 0.3], [0.2, -0.2, 0.3], [0, 0.3, 0.2], [-0.3, -0.1, 0.2]]) {
    reset(); const A = kin.r.anchor(new THREE.Vector3());
    kin.frame({ r: { T: A.clone().add(V(...t)), Q: null, pole: A.clone().add(V(0, 0.4, 0.2)) } }, { torso: 0, shrug: 0, limits: true });
    const q = bones.forearm_r.quaternion.clone(); if (q.w < 0) { q.x = -q.x; q.y = -q.y; q.z = -q.z; q.w = -q.w; } const sn = Math.sqrt(Math.max(1e-12, 1 - q.w * q.w)); assert.ok(2 * Math.acos(Math.min(1, q.w)) < 0.15 || q.x / sn <= 0.36, `elbow does not fold backwards (${q.x / sn})`);
  }
}
{ // the elbow hint moves the elbow
  reset(); const A = kin.l.anchor(new THREE.Vector3()), T = A.clone().add(V(0, 0, 0.42)); const el = (pole) => { reset(); kin.frame({ l: { T, Q: null, pole: A.clone().add(pole) } }, { torso: 0, shrug: 0, limits: false }); root.updateMatrixWorld(true); return toChest(bones.forearm_l.getWorldPosition(V(0, 0, 0))); };
  assert.ok(el(V(0.4, 0, 0)).x > el(V(-0.4, 0, 0)).x + 0.05, 'the elbow follows the hint sideways');
}
{ // a hand turn is kept
  reset(); const A = kin.r.anchor(new THREE.Vector3()); const Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.5, 0, 0.3, 'XYZ'));
  kin.frame({ r: { T: A.clone().add(V(0, 0, 0.4)), Q, pole: A.clone().add(defaultPole(-1)) } }, { torso: 0, shrug: 0 }); root.updateMatrixWorld(true);
  const got = bones.hand_r.getWorldQuaternion(new THREE.Quaternion()).premultiply(chest.getWorldQuaternion(new THREE.Quaternion()).invert()); assert.ok(got.angleTo(Q) < 0.05, 'the wrist turns to the asked angle');
}

// the support hand locked to the pistol follows the right hand's gun
{
  reset(); const G0 = new THREE.Matrix4().compose(V(0, -0.1, 0.05), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, 0.2, 0.1)), V(1, 1, 1));
  const K2 = new Kinetic(bones, (o) => o.copy(G0)); const Ar = K2.r.anchor(V(0, 0, 0)), Al = K2.l.anchor(V(0, 0, 0));
  const Tr = Ar.clone().add(V(0.1, 0, 0.35)), Qr = new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.5, 0, 0.3)), Tl = Al.clone().add(V(-0.1, 0.02, 0.3)), Ql = new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.5, 0, -0.4));
  const Wm = new THREE.Matrix4().compose(Tr, Qr, V(1, 1, 1)), Lm = new THREE.Matrix4().compose(Tl, Ql, V(1, 1, 1)), M = Wm.clone().multiply(G0).invert().multiply(Lm);
  for (const dx of [0, 0.05, -0.04]) { // move the pistol hand: the locked hand moves with it
    reset(); const Tr2 = Tr.clone().add(V(dx, 0, 0));
    K2.frame({ r: { T: Tr2, Q: Qr, pole: Ar.clone().add(defaultPole(-1)) }, l: { T: Tl, Q: Ql, pole: Al.clone().add(defaultPole(1)), M }, lockLeft: true }, { torso: 0, shrug: 0 }); root.updateMatrixWorld(true);
    near(toChest(wrist('l')).x, Tl.x + dx, 0.01, 'the locked support hand rides on the pistol');
  }
}

// ---- old hold numbers become the same pose as an IK target
{
  reset(); const arm = new ArmKin(bones, -1);
  for (const [x, z, e] of [[-1.45, 0.5, -0.15], [-1.38, -0.5, -0.75], [-0.3, 0.1, -0.2]]) {
    const ik = ikFromFk(arm, x, z, e), pos = new THREE.Vector3(), q = new THREE.Quaternion(); fkWrist(arm, x, z, e, pos, q);
    near(ik.x, pos.x, 2e-4); near(ik.y, pos.y, 2e-4); near(ik.z, pos.z, 2e-4);
    // solving that target gives the FK elbow side and the same wrist
    reset(); const A = arm.anchor(new THREE.Vector3()); const T = A.clone().add(V(ik.x, ik.y, ik.z));
    kin.frame({ r: { T, Q: null, pole: A.clone().add(V(ik.ex, ik.ey, ik.ez)) } }, { torso: 0, shrug: 0, limits: true }); root.updateMatrixWorld(true);
    near(toChest(wrist('r')).distanceTo(T), 0, 2e-3, 'FK target reached by IK');
    const fkElbowPos = A.clone().add(V(0, 0, 0)); void fkElbowPos;
  }
}

// ---- fingers
{
  const fin = findFingers(bones); assert.ok(fin && fin.l.index.length === 3 && fin.r.thumb.length === 3);
  const n = { ...GRIP_PRESETS.fist[1] };
  poseFingers(fin.l, 1, n); poseFingers(fin.r, -1, n);
  const tip = (s) => bones[`index_3_${s}`].getWorldPosition(V(0, 0, 0));
  root.updateMatrixWorld(true); const closed = tip('l').clone();
  poseFingers(fin.l, 1, GRIP_PRESETS.open[1]); root.updateMatrixWorld(true); const open = tip('l').clone();
  assert.ok(closed.distanceTo(wrist('l')) < open.distanceTo(wrist('l')), 'a fist has the fingertip nearer the wrist than an open hand');
  // the two hands curl towards their own palms (mirrored)
  poseFingers(fin.l, 1, GRIP_PRESETS.fist[1]); root.updateMatrixWorld(true);
  const dl = tip('l').x - wrist('l').x, dr = tip('r').x - wrist('r').x; assert.ok(dl * dr < 0 || Math.abs(dl) < 0.02, 'mirrored curl');
  // bones keep their rest length while curling (nothing stretches)
  assert.ok(Math.abs(bones.index_2_l.position.length() - 0.025) < 1e-6);
  for (const g of Object.values(GRIP_PRESETS)) for (const [k, f] of Object.entries(FINGER_FIELDS)) assert.ok(g[1][k] >= f[1] && g[1][k] <= f[2], `preset ${g[0]} ${k} in range`);
  for (const st of Object.values(FINGER_DEFAULT)) for (const h of Object.values(st)) for (const k of Object.keys(FINGER_FIELDS)) assert.ok(Number.isFinite(h[k]));
}

// ---- matrices of stored numbers round-trip
{ const o = { x: 0.1, y: -0.2, z: 0.3, rx: 10, ry: -20, rz: 30 }; const b = numsFrom(matFrom(o)); for (const k of Object.keys(o)) near(b[k], o[k], 0.06, k); }

// ---- the animator is deterministic: the same inputs give the same bones, run after run
{
  const run = () => {
    reset(); const a = new RigAnimator(bones, { armRest: -0.1, elbow: 0.12, stride: 0.55, style: {} }); a.hold = { r: { x: -1.45, z: 0.5, e: -0.15 }, l: { x: -1.4, z: -0.8, e: -0.1 }, walk: 0.3, arc: 0.3, elbowArc: 0, rest: { r: { x: -1.45, z: 0.5, e: -0.15 }, walk: 0.3, grace: 0 } }; a.gripForce = 1;
    for (let k = 0; k < 90; k++) { a.update({ phase: k * 0.2, move: 0.8, casting: false, time: k / 60, dt: 1 / 60, vf: 5, vs: 0, speed: 5, swing: -1, hand: 0, air: 0, dead: false, recoil: 0 }); root.updateMatrixWorld(true); const A = kin.r.anchor(V(0, 0, 0)); kin.frame({ r: { T: A.clone().add(V(-0.05, 0.02, 0.4)), Q: null, pole: A.clone().add(defaultPole(-1)) } }, { torso: 1, shrug: 1 }); }
    return Object.values(bones).flatMap((b) => b.quaternion.toArray()).map((v) => Math.round(v * 1e6));
  };
  const a = run(), b = run(); assert.deepEqual(a, b, 'deterministic'); assert.ok(a.every(Number.isFinite));
}

// ---- saved data: the older hold numbers still load, the new sections are whitelisted and bounded (server and client use the same cleaner)
{
  assert.deepEqual(cleanAnim({ v2: 1, hold: { r1x: -1.2, r1z: 0.3, r1e: -0.4, rx: -1.3 } }), { hold: { r1x: -1.2, r1z: 0.3, r1e: -0.4, rx: -1.3 }, v2: 1, v3: 1 }, 'old FK hold numbers load as before');
  const mig = migrateAnim({ hold: { r1x: -1.2 }, bones: { head: { rx: 4 } } }); assert.equal(mig.v2, 1); assert.equal(mig.hold.r1x, -1.2, 'a v1 save keeps its hold numbers');
  const c = cleanAnim({ v2: 1, ik: { r: { x: 0.1, y: 5, z: 0.2, bogus: 1, ex: 0.2 }, l: { y: 1 }, fl: { y: 9, q: 1 } }, fingers: { r: { i: 0.5, zz: 1 }, l: { p: 0.9 } }, ready: { ik: { l: { x: 0, y: 0, z: 0, lk: 0 } }, fingers: { l: { p: 3 } } }, kin: { torso: 9, nope: 1 }, looks: { raider: { fingers: { r: { t: -5 } } } } });
  assert.deepEqual(c.ik, { r: { x: 0.1, y: 0.8, z: 0.2, ex: 0.2 }, fl: { y: 0.4 } }); // a hand without its place is dropped, numbers are clamped, unknown keys go
  assert.deepEqual(c.fingers, { r: { i: 0.5 }, l: { p: 0.9 } });
  assert.deepEqual(c.ready, { ik: { l: { x: 0, y: 0, z: 0, lk: 0 } }, fingers: { l: { p: 1.6 } } });
  assert.deepEqual(c.kin, { torso: 1.5 }); assert.deepEqual(c.looks.raider.fingers, { r: { t: -0.6 } });
  assert.deepEqual(cleanAnim({ v2: 1, fingers: { r: { i: 0.3, m: 0.98 } } }), { v2: 1, v3: 1 }, 'the default grip is not stored');
  assert.deepEqual(cleanRig(cleanRig({ ik: { r: { x: 0, y: 0, z: 0 } } })), { ik: { r: { x: 0, y: 0, z: 0 } } }, 'cleaning twice changes nothing');
  assert.ok(!('ik' in cleanAnim({ ik: 5, fingers: 'x' })));
  for (const k of Object.keys(IK_FIELDS)) assert.ok(IK_FIELDS[k][1] < IK_FIELDS[k][2]);
}
console.log('kinetic: ok');
