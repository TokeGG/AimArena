// The first-person arms: the player's own rigged body (urban, tactical, raider, shadow, or the owner's rigged upload) in its uniform, cut down to its arms and hands, driven by the
// same RigAnimator holds the third-person body uses (one-handed, and both hands when a skill is ready) and carried to the pistol's frame so the real hand bones grip the Glock
// exactly where other players see them grip it. One body per hand, so the dev's per-hand numbers (rigfx HAND_FIELDS) still move each hand on its own.
import * as THREE from 'three';
import { buildKnight, poseKnight } from './knight.js';
import { handNum, fpArmIk } from './rigfx.js';

const BASIS = new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)); // how the pistol sits in the palm (main.js makeEntity)
const GUN_AT = new THREE.Vector3(0, -0.64, -0.07);
/** Where each body's hands sit on the pistol, as an offset from the third-person hold (gun frame: x right, y up, z back; metres and degrees): right hand one-handed (r), right hand with
 *  the other on the grip (r2), left hand on the grip (l). The bodies' hands differ in size and in where the wrist sits, so each is fitted so the grip is in the palm. */
export const FIT = {
  urban: { r: [0, 0.01, 0, 0, 0, 0], r2: [0, 0.01, 0, 0, 0, 0], l: [0, 0, 0, 0, 0, 0] },
  tactical: { r: [0, 0.01, 0, 0, 0, 0], r2: [0, 0.01, 0, 0, 0, 0], l: [0, 0, 0, 0, 0, 0] },
  raider: { r: [0, -0.085, 0.015, 0, 0, 0], r2: [0, -0.085, 0.015, 0, 0, 0], l: [0, 0, 0, 0, 0, 0] },
  shadow: { r: [0, 0, 0, 0, 0, 0], r2: [0, 0, 0, 0, 0, 0], l: [0, 0, 0, 0, 0, 0] },
};
const NO_FIT = { r: [0, 0, 0, 0, 0, 0], r2: [0, 0, 0, 0, 0, 0], l: [0, 0, 0, 0, 0, 0] };
/** The support hand: where its wrist bone goes in the pistol's frame (x, y, z) and how the arm is turned about the wrist (degrees), per body (`l` in FIT is an extra nudge on top). */
export const LEFT_AT = { urban: [-0.05, 0.05, 0.06, 0, 0, 0], tactical: [-0.05, 0.05, 0.06, 0, 0, 0], raider: [-0.05, -0.04, 0.07, 0, 0, 0], shadow: [-0.05, 0.05, 0.06, 0, 0, 0] };
const FINGER_BONE = /^(thumb|index|middle|ring|pinky)_\d_[lr]$/;
const _o = new THREE.Matrix4(), _e = new THREE.Euler(), _oq = new THREE.Quaternion(), _ov = new THREE.Vector3(), RAD = Math.PI / 180;
const _a = new THREE.Matrix4(), _b = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1);

/** Keep only this side's arm and hand of a built body: every skinned mesh is rebuilt from the triangles whose bones are the upper arm, forearm or hand (hands and sleeves as separate
 *  meshes, so the HUD editor can recolour them), sharing the body's skeleton; heads and everything else go. Returns the materials [{ m, glove, base }]. */
function armsOnly(kn, side) {
  const mats = [], hands = new Set(['hand_' + side]), arm = new Set(['upperarm_' + side, 'forearm_' + side, 'hand_' + side]);
  const meshes = []; kn.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
  for (const m of meshes) {
    const parent = m.parent; parent.remove(m);
    if (/^part_head|axe/i.test(m.name)) continue;
    const g = m.geometry, si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight'), n = g.getAttribute('position').count, bones = m.skeleton.bones;
    const dom = new Array(n);
    for (let i = 0; i < n; i++) { let k = 0; for (let j = 1; j < 4; j++) if (sw.getComponent(i, j) > sw.getComponent(i, k)) k = j; const nm = bones[si.getComponent(i, k)]?.name || ''; dom[i] = FINGER_BONE.test(nm) ? 'hand_' + nm.slice(-1) : nm; } // a finger bone counts as its hand: the fingers stay with the hand
    const idx = g.index ? g.index.array : Array.from({ length: n }, (_, i) => i);
    const hand = [], sleeve = [];
    for (let t = 0; t + 2 < idx.length; t += 3) {
      const a = idx[t], b = idx[t + 1], c = idx[t + 2];
      const nh = +hands.has(dom[a]) + +hands.has(dom[b]) + +hands.has(dom[c]), na = +arm.has(dom[a]) + +arm.has(dom[b]) + +arm.has(dom[c]);
      if (na < 2) continue;
      (nh >= 2 ? hand : sleeve).push(a, b, c);
    }
    const srcMat = Array.isArray(m.material) ? m.material[0] : m.material;
    for (const [list, glove] of [[hand, true], [sleeve, false]]) {
      if (!list.length) continue;
      const geo = new THREE.BufferGeometry();
      for (const [name, att] of Object.entries(g.attributes)) geo.setAttribute(name, att);
      geo.setIndex(list);
      let mat = srcMat;
      if (glove) { mat = srcMat.clone(); mat.onBeforeCompile = srcMat.onBeforeCompile; mat.customProgramCacheKey = srcMat.customProgramCacheKey; } // the uniform finish rides along
      const sm = new THREE.SkinnedMesh(geo, mat);
      sm.name = m.name + (glove ? '_hand' : '_arm'); sm.position.copy(m.position); sm.quaternion.copy(m.quaternion); sm.scale.copy(m.scale);
      sm.frustumCulled = false; sm.castShadow = false; sm.bind(m.skeleton, m.bindMatrix);
      parent.add(sm);
      if (mat.color) mats.push({ m: mat, glove, base: mat.color.clone() });
    }
  }
  return mats;
}

const _iK = new THREE.Matrix4(), _iW = new THREE.Matrix4(), _iC = new THREE.Matrix4(), _iO = new THREE.Matrix4(), _iT = new THREE.Matrix4(), _iP = new THREE.Vector3(), _iQ = new THREE.Quaternion(), _iS = new THREE.Vector3(), _iE = new THREE.Vector3(), _iA = new THREE.Vector3(), _iX = new THREE.Euler();
/** The dev's hand numbers for this hand (Models > First person: sideways, up, forward, tilt, turn, roll, in the pistol's frame) move the hand the way a person moves it: the arm is solved with IK
 *  from a shoulder that stays where it was (it may shrug and the back may lean to help), instead of the whole arm sliding along. Nothing to do while the numbers are all zero. */
function reachOffset(kn, side, k) {
  if (!fpArmIk()) return; // default: the hand and forearm are carried as one rigid piece by applyViewHand (viewmodel.js)
  const n = (key) => handNum(side, key, k);
  const px = n('x'), py = n('y'), pz = n('z'), rx = n('rx'), ry = n('ry'), rz = n('rz');
  if (!(Math.abs(px) + Math.abs(py) + Math.abs(pz) + Math.abs(rx) + Math.abs(ry) + Math.abs(rz) > 1e-6)) return;
  const u = kn.userData, kin = u.kin; if (!kin || !kin.K.ok) return;
  const arm = side === 'l' ? kin.K.l : kin.K.r, b = u.bones, inv = _iK.copy(kn.matrixWorld).invert();
  _iW.copy(inv).multiply(b['hand_' + side].matrixWorld); _iC.copy(inv).multiply(b.chest.matrixWorld);
  _iO.compose(_iP.set(px, py, pz), _iQ.setFromEuler(_iX.set(rx * RAD, ry * RAD, rz * RAD)), _iS.set(1, 1, 1));
  _iT.copy(kn.matrix).invert().multiply(_iO).multiply(kn.matrix).multiply(_iW); // the wrist, moved the way the old rigid slide moved it
  _iC.invert(); _iT.premultiply(_iC); _iT.decompose(_iP, _iQ, _iS);
  _iE.setFromMatrixPosition(_iW.copy(inv).multiply(b['forearm_' + side].matrixWorld)).applyMatrix4(_iC);
  arm.anchor(_iA); const pole = _iE.sub(_iA).multiplyScalar(1.6).add(_iA); // the elbow stays on the side it is on
  kin.K.frame({ [side]: { T: _iP, Q: _iQ, pole } }, kin.opt);
}

/**
 * The first-person arms of `look` ({ model, mat, c1, … }) from the rigged body `key`; null when that body is not loaded. Returns { right, left, mats, update(k, time) } where `right`
 * and `left` are the hand objects viewmodel.js applyViewHand moves (userData as buildViewHand makes it) and k is the grip amount (0 one-handed, 1 skill ready).
 */
export function buildFpArms(key, look, teamColor = 0x3a7bd5) {
  if (!key) return null;
  const parts = { ...look, helm: 0, shoulder: 0, back: 0 }; // no helmet, shoulder gear or back item in your own view
  const mk = (side) => {
    const kn = buildKnight(teamColor, undefined, key, parts); if (!kn) return null;
    const mats = armsOnly(kn, side === 1 ? 'r' : 'l');
    kn.matrixAutoUpdate = false;
    const hand = new THREE.Group(); hand.add(kn);
    hand.userData = { side, fingers: [], thumb: null, anchor: new THREE.Vector3(), inner: kn, kn, mats };
    return hand;
  };
  const right = mk(1), left = mk(-1); if (!right || !left) return null;
  const fit = FIT[key] || NO_FIT;
  const rig = { right, left, mats: [...right.userData.mats, ...left.userData.mats] };
  /** Pose both bodies for grip amount k and carry each to the pistol's frame (the grip point of the palm, as the third-person body holds it, at the origin). */
  rig.update = (k, time) => {
    for (const h of [right, left]) {
      const kn = h.userData.kn, u = kn.userData;
      // the support arm is always posed in the two-handed hold (also while it is out of sight, so it never has to swing into it from a stale pose: that was the arm flipping forward when a skill was readied);
      // the shooting arm's hold follows the viewmodel's grip amount smoothly instead of switching at one half
      const sup = h === left; poseKnight(kn, time, { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, ready: sup || k > 0.5, grip: sup ? 1 : k });
      kn.updateMatrixWorld(true);
      _a.copy(kn.matrixWorld).invert().multiply(u.rig.armR.matrixWorld).multiply(_b.makeTranslation(GUN_AT.x, GUN_AT.y, GUN_AT.z)).multiply(_b.copy(BASIS)); // palm → pistol, in the body's space
      _a.decompose(_p, _q, _s); _a.compose(_p, _q, _one); // the pistol keeps its own size; only the arms follow the hold
      const f = h === left ? fit.l : fit.r.map((v, i) => v + (fit.r2[i] - v) * k); // the fitted offset (in the pistol's frame) before the pistol's own place
      _ov.set(f[0], f[1], f[2]); _oq.setFromEuler(_e.set(f[3] * RAD, f[4] * RAD, f[5] * RAD)); _o.compose(_ov, _oq, _one);
      kn.matrix.copy(_a).invert();
      if (h === left) { // the support arm is carried (and turned about the wrist) so its wrist lands where the grip's left side wants it
        const at = LEFT_AT[key] || LEFT_AT.urban;
        _p.setFromMatrixPosition(u.bones.hand_l.matrixWorld).applyMatrix4(_b.copy(kn.matrixWorld).invert()).applyMatrix4(kn.matrix); // the wrist in the pistol's frame
        _oq.setFromEuler(_e.set(at[3] * RAD, at[4] * RAD, at[5] * RAD));
        _b.makeTranslation(at[0], at[1], at[2]).multiply(_a.compose(_ov.set(0, 0, 0), _oq, _one)).multiply(_a.makeTranslation(-_p.x, -_p.y, -_p.z));
        kn.matrix.premultiply(_b);
      }
      kn.matrix.premultiply(_o); kn.matrixWorldNeedsUpdate = true;
      reachOffset(kn, h === left ? 'l' : 'r', k);
    }
  };
  return rig;
}
