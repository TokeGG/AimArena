// Kinetic posing for the rigged soldiers: two-bone arm IK with natural help from the body (the shoulder shrugs, the back leans and twists when the reach is far,
// the head keeps looking where it did), human elbow and wrist limits, no stretching of bones, plus the finger poses (curl, spread, thumb) and the grip presets.
// Everything here is deterministic and allocation-light: knight.js runs it every frame after the animator, the editors read and write the same numbers.
//
// Frames: a hand target is stored in metres relative to the shoulder joint, in the CHEST's frame (x = the character's left, y up, z forward), so it follows the body's own
// lean and turn. The hold numbers of older saves (arm pitch / in-out / elbow, rigfx.js HOLD_FIELDS) map to the same kind of target with fkWrist() / ikFromFk().
import * as THREE from 'three';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const RAD = Math.PI / 180;
export const ELBOW_MIN_INTERIOR = 0.42; // radians: the elbow folds to about 24 degrees at most

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _q4 = new THREE.Quaternion(), _e = new THREE.Euler();
const _f = new THREE.Vector3(), _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4();
const ID = new THREE.Quaternion();

/**
 * Two-bone IK in a plain frame. `t` is where the hand should be relative to the shoulder, `pole` a point (relative to the shoulder) the elbow should lean towards.
 * out: { e (elbow), h (the hand actually reached), interior (angle at the elbow), clamped, reach (asked distance / full length) }. Bone lengths never change:
 * a target out of reach is brought back onto the arm's reach, one too close to fold is pushed out to the tightest fold.
 */
export function solveTwoBone(l1, l2, t, pole, out, minInterior = ELBOW_MIN_INTERIOR) {
  const D0 = t.length();
  const dmin = Math.sqrt(Math.max(0, l1 * l1 + l2 * l2 - 2 * l1 * l2 * Math.cos(minInterior))), dmax = (l1 + l2) * 0.9995;
  const D = Math.min(dmax, Math.max(dmin, D0, 1e-6));
  const dir = D0 > 1e-6 ? _a.copy(t).multiplyScalar(1 / D0) : _a.set(0, 0, 1);
  out.h.copy(dir).multiplyScalar(D);
  const a = (l1 * l1 - l2 * l2 + D * D) / (2 * D), hh = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const pp = _b.copy(pole); pp.addScaledVector(dir, -pp.dot(dir));
  if (pp.lengthSq() < 1e-8) { pp.set(0, -1, 0); pp.addScaledVector(dir, -pp.dot(dir)); if (pp.lengthSq() < 1e-8) pp.set(1, 0, 0).addScaledVector(dir, -dir.x); }
  pp.normalize();
  out.e.copy(dir).multiplyScalar(a).addScaledVector(pp, hh);
  out.interior = Math.acos(clamp((l1 * l1 + l2 * l2 - D * D) / (2 * l1 * l2), -1, 1));
  out.clamped = Math.abs(D - D0) > 1e-5; out.reach = D0 / (l1 + l2);
  return out;
}
export const newSolve = () => ({ e: new THREE.Vector3(), h: new THREE.Vector3(), interior: 0, clamped: false, reach: 0 });

/** The smallest turn that takes direction a to direction b (both unit), written into q. */
function swing(a, b, q) { return q.setFromUnitVectors(a, b); }

/** A turn limited to `max` radians (keeps its axis). */
function limitAngle(q, max) { if (q.w < 0) { q.x = -q.x; q.y = -q.y; q.z = -q.z; q.w = -q.w; } const ang = 2 * Math.acos(clamp(q.w, -1, 1)); if (ang > max) { const s = Math.sqrt(Math.max(1e-12, 1 - q.w * q.w)); _a.set(q.x / s, q.y / s, q.z / s); q.setFromAxisAngle(_a, max); } return q; }

/** Default elbow hint for a side (+1 left, -1 right): down, a little out and back. Relative to the shoulder joint, metres. */
export const defaultPole = (side, out = new THREE.Vector3()) => out.set(0.07 * side, -0.28, -0.13);

/** The bones of one arm and the numbers the solver needs. */
export class ArmKin {
  constructor(bones, side) {
    this.side = side; const s = side > 0 ? 'l' : 'r';
    this.sh = bones['shoulder_' + s]; this.ua = bones['upperarm_' + s]; this.fa = bones['forearm_' + s]; this.ha = bones['hand_' + s];
    this.sol = newSolve(); this.A0 = new THREE.Vector3(); this.Av = new THREE.Vector3(); this.rf = new THREE.Quaternion(); this.ru = new THREE.Quaternion(); this.wrist = new THREE.Vector3(); this.wq = new THREE.Quaternion();
    this.restSh = this.sh.position.clone();
    // rest shoulder bone orientation must be the identity for the solver's frames to be the chest's own (true for the four soldiers)
    this.ok = [this.sh, this.ua, this.fa, this.ha].every((b) => b.quaternion.angleTo(ID) < 1e-3);
  }
  /** The upper arm's joint when the shoulder bone is not turned (chest frame). */
  anchor(out = this.A0) { return out.copy(this.sh.position).add(this.ua.position); }
  lengths() { return [this.fa.position.length(), this.ha.position.length()]; }
  /** Place the arm for a hand at `T` (chest frame, metres; the wrist joint), the hand turned to `Q` (chest frame, or null to follow the forearm) and the elbow towards `pole` (chest frame point).
   *  opts: { shrug (0..1.5), limits (bool) }. Writes the shoulder, upper arm, forearm and hand bone rotations. Returns the solve (reach, clamped). */
  solve(T, Q, pole, opts) {
    const sh = this.sh, ua = this.ua, fa = this.fa, ha = this.ha, sol = this.sol;
    const l1 = fa.position.length(), l2 = ha.position.length(), L = l1 + l2;
    // shoulder: a shrug carries the shoulder joint towards a far target
    sh.quaternion.identity();
    this.anchor(_c); const need = _d.copy(T).sub(_c), D = need.length();
    const shrug = opts.shrug ?? 1;
    if (shrug > 0 && D > L) {
      const push = Math.min(D - L, 0.055 * shrug); const Pu = _a.copy(ua.position), Pn = _b.copy(Pu).addScaledVector(need, push / D);
      if (Pu.lengthSq() > 1e-8 && Pn.lengthSq() > 1e-8) { swing(Pu.normalize(), Pn.normalize(), _q1); limitAngle(_q1, 0.5); sh.quaternion.copy(_q1); }
    }
    // a raised target also lifts the shoulder a touch
    const A = this.Av.copy(sh.position).add(_a.copy(ua.position).applyQuaternion(sh.quaternion));
    const rel = _d.copy(T).sub(A);
    const pl = _b.copy(pole).sub(A);
    solveTwoBone(l1, l2, rel, pl, sol, opts.limits === false ? 0.05 : ELBOW_MIN_INTERIOR);
    // upper arm: the smallest turn that takes the forearm's own direction onto the elbow's
    const d1 = _a.copy(fa.position).normalize(), e = _d.copy(sol.e).normalize();
    const qsh = _q3.copy(sh.quaternion);
    _b.copy(d1).applyQuaternion(qsh); swing(_b, e, _q1); // swing in chest frame
    const Ru = this.ru.copy(_q1).multiply(qsh); // world (chest-frame) orientation of the upper arm
    const f = _a.copy(sol.h).sub(sol.e).normalize();
    // elbows bend one way: the upper arm rolls about its length until the elbow's hinge (the forearm's own X axis) lies across the bend, so the forearm only ever folds forwards
    if (opts.limits !== false) {
      _c.copy(e).cross(f); const nl = _c.length();
      if (nl > 1e-4) {
        _c.multiplyScalar(-1 / nl); // the hinge axis we want the upper arm's X to match
        _b.set(1, 0, 0).applyQuaternion(Ru); _b.addScaledVector(e, -_b.dot(e));
        if (_b.lengthSq() > 1e-8) { _b.normalize(); const phi = Math.atan2(_f.copy(_b).cross(_c).dot(e), _b.dot(_c)); _q1.setFromAxisAngle(e, phi); Ru.premultiply(_q1); }
      }
    }
    ua.quaternion.copy(qsh).invert().multiply(Ru);
    // forearm: from the elbow to the hand
    const d2 = _b.copy(ha.position).normalize().applyQuaternion(Ru);
    swing(d2, f, _q2);
    const Rf = this.rf.copy(_q2).multiply(Ru);
    fa.quaternion.copy(Ru).invert().multiply(Rf);
    // hand
    if (Q) {
      _q1.copy(Rf).invert().multiply(Q);
      if (opts.limits !== false) limitAngle(_q1, 1.25);
      ha.quaternion.copy(_q1);
    } else ha.quaternion.identity();
    this.wrist.copy(A).add(sol.h); this.wq.copy(Rf).multiply(ha.quaternion);
    return sol;
  }
}

const _qa = new THREE.Quaternion();
/** FK wrist of an arm from the older hold numbers (arm pitch x, in / out z, elbow e: the rig's own Euler turns). Fills `pos` (chest frame, relative to the shoulder joint) and `quat`. */
export function fkWrist(arm, x, z, e, pos, quat) {
  _e.set(x, 0, z, 'XYZ'); _q1.setFromEuler(_e); // upper arm
  _e.set(e, 0, 0, 'XYZ'); _q2.setFromEuler(_e); // elbow, in the upper arm's frame
  pos.copy(arm.fa.position).applyQuaternion(_q1);
  _qa.copy(_q1).multiply(_q2); // forearm in chest frame
  pos.add(_b.copy(arm.ha.position).applyQuaternion(_qa));
  quat.copy(_qa);
  return pos;
}
/** An elbow hint (relative to the shoulder joint) from the FK elbow: the side of the line to the hand the elbow lies on, pushed out; when the arm is nearly straight the side is not
 *  clear, so the hint goes down and a little out like a relaxed elbow. */
export function poleFromElbow(elbow, hand, side, out = new THREE.Vector3()) {
  const dir = _c.copy(hand).normalize(); const perp = _d.copy(elbow).addScaledVector(dir, -elbow.dot(dir));
  if (perp.length() < 0.04) { defaultPole(side, perp); perp.addScaledVector(dir, -perp.dot(dir)); }
  return out.copy(perp).normalize().multiplyScalar(0.28);
}
/** The elbow of the same FK pose, relative to the shoulder joint. */
export function fkElbow(arm, x, z, out) { _e.set(x, 0, z, 'XYZ'); _q1.setFromEuler(_e); return out.copy(arm.fa.position).applyQuaternion(_q1); }

/** The editor numbers (rigfx.js IK_FIELDS) for a hold's FK numbers: the hand, its turn and the elbow hint, so an older save becomes an equivalent IK target. */
export function ikFromFk(arm, x, z, e, side = arm.side) {
  const pos = new THREE.Vector3(), q = new THREE.Quaternion(), el = new THREE.Vector3(); fkWrist(arm, x, z, e, pos, q); fkElbow(arm, x, z, el);
  const eu = new THREE.Euler().setFromQuaternion(q, 'XYZ'), r = (v) => Math.round(v * 1e4) / 1e4, d = (v) => Math.round(v / RAD * 10) / 10;
  poleFromElbow(el, pos, side, el);
  return { x: r(pos.x), y: r(pos.y), z: r(pos.z), rx: d(eu.x), ry: d(eu.y), rz: d(eu.z), ex: r(el.x), ey: r(el.y), ez: r(el.z) };
}
/** Euler degrees (rx, ry, rz, XYZ) to a quaternion. */
export function eulerDegToQ(rx, ry, rz, out) { return out.setFromEuler(_e.set(rx * RAD, ry * RAD, rz * RAD, 'XYZ')); }

/** A 4x4 from the stored numbers { x, y, z, rx, ry, rz } (metres, degrees). */
export function matFrom(o, out = new THREE.Matrix4()) { return out.compose(_a.set(o.x || 0, o.y || 0, o.z || 0), eulerDegToQ(o.rx || 0, o.ry || 0, o.rz || 0, _q1), _b.set(1, 1, 1)); }
/** Stored numbers from a matrix. */
export function numsFrom(m) { m.decompose(_a, _q1, _b); const eu = new THREE.Euler().setFromQuaternion(_q1, 'XYZ'); const r = (v) => Math.round(v * 1e4) / 1e4, d = (v) => Math.round(v / RAD * 10) / 10; return { x: r(_a.x), y: r(_a.y), z: r(_a.z), rx: d(eu.x), ry: d(eu.y), rz: d(eu.z) }; }

// ------------------------------------------------------------------ the torso's help: lean and twist the back, keep the head looking
const wrapPi = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
/** How the back turns (a turn in the chest's frame) so far targets come closer. `targets`: [{ arm, T }] in the chest frame. Writes into `out` (a quaternion); returns the strength 0..1. */
export function torsoAssist(targets, weight, out) {
  out.identity(); if (weight <= 0) return 0;
  let yaw = 0, pitch = 0, tot = 0;
  for (const { arm, T } of targets) {
    const L = arm.fa.position.length() + arm.ha.position.length(); arm.anchor(_c);
    const need = _d.copy(T).sub(_c), D = need.length(), ex = D - L; if (ex <= 0) continue; // only a target the arm cannot reach calls for the back
    const g = clamp(ex / (0.25 * L), 0, 1);
    yaw += wrapPi(Math.atan2(T.x, T.z) - Math.atan2(_c.x, _c.z)) * g; pitch += wrapPi(Math.atan2(T.z, T.y) - Math.atan2(_c.z, _c.y)) * g; tot += g;
  }
  if (!tot) return 0;
  const k = 0.5 * weight / tot; yaw = clamp(yaw * k, -0.5, 0.5); pitch = clamp(pitch * k, -0.3, 0.4);
  out.setFromEuler(_e.set(pitch, yaw, 0, 'YXZ'));
  return Math.min(1, tot);
}

/**
 * The whole kinetic layer of one soldier. `bones`: the skeleton by name; `gunFrame()` returns (into a matrix) the pistol's frame in the right hand bone's space.
 * frame(): per frame, with the targets already chosen: { r: {T, Q, pole} | null, l: {…} | null, lockLeft (left target is in the pistol's frame), torso, shrug, headKeep, limits }.
 */
export class Kinetic {
  constructor(bones, gunFrame = null) {
    this.bones = bones; this.gunFrame = gunFrame;
    this.r = new ArmKin(bones, -1); this.l = new ArmKin(bones, 1);
    this.ok = this.r.ok && this.l.ok && !!bones.chest && !!bones.spine && !!bones.head;
    this.dq = new THREE.Quaternion(); this.dqS = new THREE.Quaternion(); this.dqC = new THREE.Quaternion(); this.inv = new THREE.Quaternion();
    this.tr = new THREE.Vector3(); this.tl = new THREE.Vector3(); this.qr = new THREE.Quaternion(); this.ql = new THREE.Quaternion();
    this.pr = new THREE.Vector3(); this.pl = new THREE.Vector3();
    this.gm = new THREE.Matrix4(); this.wm = new THREE.Matrix4(); this.lm = new THREE.Matrix4();
    this.res = { r: null, l: null, torso: 0 };
  }
  /** Apply the targets. spec: { r, l } each { T, Q, pole } in the chest frame (before the back helps), or null to leave that arm to the animator. */
  frame(spec, o = {}) {
    if (!this.ok) return this.res;
    const { chest, spine, head, neck } = this.bones; const res = this.res; res.r = res.l = null; res.torso = 0;
    const list = []; if (spec.r) list.push({ arm: this.r, T: spec.r.T }); if (spec.l && !spec.lockLeft) list.push({ arm: this.l, T: spec.l.T });
    const k = o.torso ?? 1;
    const strength = torsoAssist(list, k, this.dq); res.torso = strength;
    const inv = this.inv.copy(this.dq).invert();
    if (strength > 0) {
      _q1.identity().slerp(this.dq, 0.4); _q2.identity().slerp(this.dq, 0.6); // the lower back takes 40 percent, the chest 60
      spine.quaternion.multiply(_q1); chest.quaternion.multiply(_q2);
      const hk = o.headKeep ?? 0.85; if (hk > 0) { _q3.identity().slerp(inv, hk); head.quaternion.premultiply(_q3); }
      void neck;
    }
    // the targets, in the chest's new frame
    if (spec.r) { this.tr.copy(spec.r.T).applyQuaternion(inv); this.qr.copy(spec.r.Q || ID); if (spec.r.Q) this.qr.premultiply(inv); this.pr.copy(spec.r.pole).applyQuaternion(inv); res.r = this.r.solve(this.tr, spec.r.Q ? this.qr : null, this.pr, o); }
    if (spec.l) {
      let T = spec.l.T, Q = spec.l.Q, pole = spec.l.pole;
      if (spec.lockLeft && spec.r && this.gunFrame && res.r) { // the support hand sits on the pistol: its target is carried by the right hand
        this.gunFrame(this.gm); this.wm.compose(this.r.wrist, this.r.wq, _a.set(1, 1, 1)).multiply(this.gm); // pistol in the chest frame
        this.lm.copy(this.wm).multiply(spec.l.M); this.lm.decompose(this.tl, this.ql, _b);
        T = this.tl; Q = this.ql; pole = spec.l.pole;
        this.pl.copy(pole).applyQuaternion(inv); pole = this.pl; // the hint stays on the body
        res.l = this.l.solve(T, Q, pole, o);
      } else { this.tl.copy(T).applyQuaternion(inv); this.ql.copy(Q || ID); if (Q) this.ql.premultiply(inv); this.pl.copy(pole).applyQuaternion(inv); res.l = this.l.solve(this.tl, Q ? this.ql : null, this.pl, o); }
    }
    return res;
  }
}

// ------------------------------------------------------------------ fingers
export const FINGER_NAMES = ['thumb', 'index', 'middle', 'ring', 'pinky'];
/** key (editor number) -> finger. */
export const FINGER_KEYS = { i: 'index', m: 'middle', r: 'ring', p: 'pinky' };
const CURL_SHARE = [0.62, 0.78, 0.55], THUMB_SHARE = [0.45, 0.55, 0.45];
const SPREAD = { index: 1, middle: 0.35, ring: -0.35, pinky: -1 };
/** The finger bones of a skeleton by hand: { l: { index: [b1, b2, b3], … }, r: {…} }, or null when this body has none. */
export function findFingers(bones) {
  if (!bones.index_1_l || !bones.index_1_r) return null;
  const out = {}; for (const s of ['l', 'r']) { out[s] = {}; for (const f of FINGER_NAMES) { const l = [1, 2, 3].map((j) => bones[`${f}_${j}_${s}`]); if (l.every(Boolean)) out[s][f] = l; } }
  return out;
}
/**
 * Pose a hand's fingers. n: { i, m, r, p (curl of each finger), t (thumb curl), o (thumb across the palm), s (spread) }; side +1 left, -1 right; bias added to every curl (a body whose glove
 * is already half closed). Curls turn about the finger bone's own Z towards the palm, spread about X, the thumb's cross about Y.
 */
export function poseFingers(fin, side, n, bias = 0) {
  if (!fin) return;
  const sg = side > 0 ? -1 : 1;
  for (const [key, name] of Object.entries(FINGER_KEYS)) {
    const bs = fin[name]; if (!bs) continue; const c = (n[key] ?? 0) + bias;
    for (let j = 0; j < 3; j++) { _e.set(j === 0 ? (n.s || 0) * 0.14 * SPREAD[name] : 0, 0, sg * c * CURL_SHARE[j], 'XYZ'); bs[j].quaternion.setFromEuler(_e); }
  }
  const th = fin.thumb;
  if (th) {
    const c = (n.t ?? 0) + bias * 0.6, o = n.o || 0;
    for (let j = 0; j < 3; j++) { _e.set(j === 0 ? o * 0.35 : 0, j === 0 ? -sg * o * 0.7 : 0, sg * c * THUMB_SHARE[j], 'XYZ'); th[j].quaternion.setFromEuler(_e); }
  }
}

/** The fingers of an archer's drawing hand: index, middle and ring hook the string at their last joints, the little finger is tucked in, the thumb folds into the palm. k: 1 hooked, 0 let go. */
const HOOKED = { index: [0.42, 1.12, 0.78], middle: [0.36, 1.2, 0.82], ring: [0.46, 1.22, 0.84], pinky: [0.95, 1.3, 0.8] }, LET_GO = { index: [0.02, 0.24, 0.12], middle: [0.08, 0.3, 0.16], ring: [0.16, 0.38, 0.2], pinky: [0.3, 0.5, 0.26] };
const THUMB_IN = [[-0.348, -0.208, 0.536], [0.522, -0.596, -0.427], [0.418, -0.477, -0.342]]; // folded into the palm under the first two fingers (left hand)
export function hookFingers(fin, side, k) {
  const sg = side > 0 ? -1 : 1;
  for (const f in HOOKED) { const bs = fin[f]; if (bs) for (let j = 0; j < 3; j++) { _e.set(0, 0, sg * (LET_GO[f][j] + (HOOKED[f][j] - LET_GO[f][j]) * k), 'XYZ'); bs[j].quaternion.setFromEuler(_e); } }
  const th = fin.thumb; if (th) for (let j = 0; j < 3; j++) { const [x, y, z] = THUMB_IN[j], q = 0.4 + 0.6 * k; _e.set(x * q, y * q, z * q, 'XYZ'); th[j].quaternion.setFromEuler(_e); }
}
/** Where a string lies in that hand, in the hand bone's space: the crook of the last joint, between the first and the second finger (the arrow goes there), and which way the string runs (up is towards the first finger). */
export function hookPoint(fin, at, up) {
  hookFingers(fin, 1, 1); const C = {}, m = new THREE.Matrix4(), l = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1);
  for (const f of ['index', 'middle', 'ring']) {
    const p = []; m.identity(); for (const b of fin[f]) { m.multiply(l.compose(b.position, b.quaternion, one)); p.push(new THREE.Vector3().setFromMatrixPosition(m)); }
    const tip = fin[f][2].position.clone().applyMatrix4(m), inner = p[1].clone().sub(p[2]).normalize().add(tip.sub(p[2]).normalize()).normalize(); C[f] = p[2].clone().addScaledVector(inner, 0.0105);
  }
  at.copy(C.index).add(C.middle).multiplyScalar(0.5); up.copy(C.index).sub(C.ring).normalize();
}

export { FINGER_FIELDS, GRIP_PRESETS, FINGER_DEFAULT, FINGER_BIAS } from './rigfx.js';
