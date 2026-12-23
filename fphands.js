// The first-person arms: the player's own rigged body (urban, tactical, raider, shadow, or the owner's rigged upload) in its uniform, cut down to its arms and hands, driven by the
// same RigAnimator holds the third-person body uses (one-handed, and both hands when a skill is ready) and carried to the pistol's frame so the real hand bones grip the Glock
// exactly where other players see them grip it. One body per hand, so the dev's per-hand numbers (rigfx HAND_FIELDS) still move each hand on its own.
import * as THREE from 'three';
import { buildKnight, poseKnight, setRim, NOCK_AT, godOfBody } from './knight.js';
import { handNum, fpArmIk } from './rigfx.js';
import { viewHandTurn, viewHandAt, viewCast } from './weapon.js';

const BASIS = new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)); // how the pistol sits in the palm (main.js makeEntity)
const GUN_AT = new THREE.Vector3(0, -0.64, -0.07);
/** Your own weapon hand. The fist stays closed round the shaft exactly as other players see it (viewHandTurn); `roll` swings the arm round the shaft and `wrist` bends it
 *  at the wrist (degrees: towards the thumb, back of the hand), so the forearm comes up from the lower right corner; `give` is how much of a cast's dip the wrist takes up, the
 *  arm takes the rest. */
const OVER = { roll: 16, wrist: [-26, 8], give: 0.7 }, PLATED = { ...OVER, wrist: [-14, 2], give: 0.35 }; // a plate over the back of the hand parts from the bracer when the wrist bends
export const FIT = { zeus: { roll: -46, wrist: [0, 26] }, poseidon: OVER, athena: OVER, hades: PLATED, artemis: { roll: 0, wrist: [0, 0] } };
const NO_FIT = { roll: 0, wrist: [0, 0] };
/** The hand that draws the bow lies on the string exactly as other players see it (knight.js onString); only its forearm comes up from below, out of your sight. This is the way from the wrist to the elbow, in the bow's frame. */
const DRAW = new THREE.Vector3(-0.34, -0.5, 0.8).normalize();
const FINGER_BONE = /^(thumb|index|middle|ring|pinky)_\d_[lr]$/;
const _o = new THREE.Matrix4(), _e = new THREE.Euler(), _oq = new THREE.Quaternion(), _ov = new THREE.Vector3(), RAD = Math.PI / 180;
const _ov2 = new THREE.Vector3(), _hq = new THREE.Quaternion(), _hq2 = new THREE.Quaternion(), _oq3 = new THREE.Quaternion(), _iK = new THREE.Matrix4();
const _a = new THREE.Matrix4(), _b = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1);

/** A padded sleeve right in front of your eyes hides the hall: seen from inside it is drawn slimmer, from the cuff back (the cuff keeps its size so it still meets the glove). */
const SLEEVE = 0.66;
function slimSleeve(geo, mesh, side) {
  const at = (nm) => { const i = mesh.skeleton.bones.findIndex((b) => b.name === nm); return i < 0 ? null : new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().copy(mesh.skeleton.boneInverses[i]).invert()); };
  const wrist = at('hand_' + side), elbow = at('forearm_' + side), shoulder = at('upperarm_' + side); if (!wrist || !elbow || !shoulder) return;
  const pos = geo.getAttribute('position'), v = new THREE.Vector3(), c1 = new THREE.Vector3(), c2 = new THREE.Vector3(), back = new THREE.Matrix4().copy(mesh.bindMatrix).invert();
  const fore = new THREE.Line3(wrist, elbow), upper = new THREE.Line3(elbow, shoulder);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.bindMatrix);
    const t = fore.closestPointToPointParameter(v, false); fore.at(Math.min(t, 1), c1); upper.closestPointToPoint(v, true, c2);
    const c = t > 0.85 && c2.distanceTo(v) < c1.distanceTo(v) ? c2 : c1, f = 1 + (SLEEVE - 1) * THREE.MathUtils.smoothstep(t, 0.05, 0.4); // exactly as wide as the hand where the two meet
    v.sub(c).multiplyScalar(f).add(c).applyMatrix4(back); pos.setXYZ(i, v.x, v.y, v.z);
  }
}

/** Which vertices are shoulder armour, cape or sleeve cap rather than the arm itself: seen from your own eyes they are loose scraps at the edge of the picture. */
function offArm(mesh, side) {
  const at = (nm) => { const i = mesh.skeleton.bones.findIndex((b) => b.name === nm); return i < 0 ? null : new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().copy(mesh.skeleton.boneInverses[i]).invert()); };
  const wrist = at('hand_' + side), elbow = at('forearm_' + side), shoulder = at('upperarm_' + side); if (!wrist || !elbow || !shoulder) return () => false;
  const pos = mesh.geometry.getAttribute('position'), v = new THREE.Vector3(), c = new THREE.Vector3(), upper = new THREE.Line3(elbow, shoulder), fore = new THREE.Line3(elbow, wrist), wide = wrist.distanceTo(elbow) * 0.34;
  return (i) => {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.bindMatrix);
    const t = upper.closestPointToPointParameter(v, false); if (t > 0.6) return true;
    upper.at(Math.max(0, t), c); const d = c.distanceTo(v); fore.closestPointToPoint(v, true, c); return Math.min(d, c.distanceTo(v)) > wide;
  };
}

/** Keep only this side's arm and hand of a built body: every skinned mesh is rebuilt from the triangles whose bones are the upper arm, forearm or hand (hands and sleeves as separate
 *  meshes, so the HUD editor can recolour them), sharing the body's skeleton; heads and everything else go. Returns the materials [{ m, glove, base }]. */
function armsOnly(kn, side, own) {
  const mats = [], hands = new Set(['hand_' + side]), arm = new Set(['upperarm_' + side, 'forearm_' + side, 'hand_' + side]);
  const meshes = []; kn.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
  for (const m of meshes) {
    const parent = m.parent; parent.remove(m);
    if (/^part_head|axe/i.test(m.name)) continue;
    const g = m.geometry, si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight'), n = g.getAttribute('position').count, bones = m.skeleton.bones;
    const dom = new Array(n), off = own ? offArm(m, side) : null;
    for (let i = 0; i < n; i++) { let k = 0; for (let j = 1; j < 4; j++) if (sw.getComponent(i, j) > sw.getComponent(i, k)) k = j; const nm = bones[si.getComponent(i, k)]?.name || ''; dom[i] = FINGER_BONE.test(nm) ? 'hand_' + nm.slice(-1) : nm; if (off && dom[i] !== 'hand_' + side && off(i)) dom[i] = ''; } // a finger bone counts as its hand: the fingers stay with the hand
    const fingers = dom.some((nm, i) => FINGER_BONE.test(bones[si.getX(i)]?.name || '')), iF = bones.findIndex((b) => b.name === 'forearm_' + side), iH = bones.findIndex((b) => b.name === 'hand_' + side), cuff = own && !fingers; // a wrist guard stays on the forearm when the hand bends away from it
    const rag = cuff ? dom.map((d) => d === 'hand_' + side) : null; if (cuff) for (let i = 0; i < n; i++) if (rag[i]) dom[i] = 'forearm_' + side;
    const idx = g.index ? (g.userData.lod ? g.index.array.subarray(0, g.userData.lod[0][1]) : g.index.array) : Array.from({ length: n }, (_, i) => i);
    const hand = [], sleeve = [];
    for (let t = 0; t + 2 < idx.length; t += 3) {
      const a = idx[t], b = idx[t + 1], c = idx[t + 2];
      const nh = +hands.has(dom[a]) + +hands.has(dom[b]) + +hands.has(dom[c]), na = +arm.has(dom[a]) + +arm.has(dom[b]) + +arm.has(dom[c]);
      if (na < 2 || (rag && rag[a] && rag[b] && rag[c])) continue; // (and the frayed edge of the guard goes)
      (nh >= 2 ? hand : sleeve).push(a, b, c);
    }
    const srcMat = Array.isArray(m.material) ? m.material[0] : m.material;
    for (const [list, glove] of [[hand, true], [sleeve, false]]) {
      if (!list.length) continue;
      const geo = new THREE.BufferGeometry();
      // only the vertices this piece uses, in buffers of its own (two arms would otherwise each skin the whole body, and freeing one would take the body's buffers with it)
      const at = new Map(), pick = []; const own = list.map((v) => { let k = at.get(v); if (k === undefined) { k = pick.length; at.set(v, k); pick.push(v); } return k; });
      for (const [name, att] of Object.entries(g.attributes)) {
        const S = att.itemSize, out = new att.array.constructor(pick.length * S);
        for (let k = 0; k < pick.length; k++) for (let c = 0; c < S; c++) out[k * S + c] = att.array[(att.isInterleavedBufferAttribute ? pick[k] * att.data.stride + att.offset : pick[k] * S) + c];
        if (cuff && name === 'skinIndex') for (let k = 0; k < out.length; k++) if (out[k] === iH) out[k] = iF;
        geo.setAttribute(name, new THREE.BufferAttribute(out, S, att.normalized));
      }
      geo.setIndex(own);
      if (!glove) slimSleeve(geo, m, side);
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

const _iW = new THREE.Matrix4(), _iC = new THREE.Matrix4(), _iO = new THREE.Matrix4(), _iT = new THREE.Matrix4(), _iP = new THREE.Vector3(), _iQ = new THREE.Quaternion(), _iS = new THREE.Vector3(), _iE = new THREE.Vector3(), _iA = new THREE.Vector3(), _iX = new THREE.Euler();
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
  if (!key) return null; const god = godOfBody(key);
  const parts = { ...look, helm: 0, shoulder: 0, back: 0 }; // no helmet, shoulder gear or back item in your own view
  const mk = (side) => {
    const kn = buildKnight(teamColor, undefined, key, parts); if (!kn) return null; kn.userData.view = true; // (an archer's turn of the body is for the others to see: knight.js SIDEWAYS)
    setRim(kn, 0); const mats = armsOnly(kn, side === 1 ? 'r' : 'l', !!FIT[god]);
    kn.matrixAutoUpdate = false;
    const hand = new THREE.Group(); hand.add(kn);
    hand.userData = { side, fingers: [], thumb: null, anchor: new THREE.Vector3(), inner: kn, kn, mats };
    return hand;
  };
  const right = mk(1), left = mk(-1); if (!right || !left) return null;
  const fit = FIT[god] || NO_FIT;
  const rig = { right, left, mats: [...right.userData.mats, ...left.userData.mats] };
  /** Pose both bodies for grip amount k and carry each to the pistol's frame (the grip point of the palm, as the third-person body holds it, at the origin). */
  rig.update = (k, time, bow) => { // bow: the userData of a bow (weapon.js), or nothing
    for (const h of [right, left]) {
      const kn = h.userData.kn, u = kn.userData;
      // the support arm is always posed in the two-handed hold (also while it is out of sight, so it never has to swing into it from a stale pose: that was the arm flipping forward when a skill was readied);
      // the shooting arm's hold follows the viewmodel's grip amount smoothly instead of switching at one half
      const sup = h === left; if (sup && !bow) continue; // nothing for the other hand to do
      u.bow = bow ? { userData: bow } : null;
      poseKnight(kn, time, { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, ready: sup || k > 0.5, grip: sup ? 1 : k });
      if (!sup) u.bones.hand_r.quaternion.multiply(_oq.setFromEuler(_e.set((viewCast.dip * (fit.give || 0) - fit.wrist[0]) * RAD, 0, fit.wrist[1] * RAD)));
      kn.updateMatrixWorld(true);
      _a.copy(kn.matrixWorld).invert().multiply(u.rig.armR.matrixWorld).multiply(_b.makeTranslation(GUN_AT.x, GUN_AT.y, GUN_AT.z)).multiply(_b.copy(BASIS)); // palm → pistol, in the body's space
      _a.decompose(_p, _q, _s); _a.compose(_p, _q, _one); // the pistol keeps its own size; only the arms follow the hold
      viewHandAt(god, _ov); viewHandTurn(god, fit.roll, _oq);
      _o.compose(_ov, _oq, _one);
      kn.matrix.copy(_a).invert();
      if (sup) {
        _b.copy(kn.matrixWorld).invert().premultiply(kn.matrix); // world to the bow's frame
        _a.multiplyMatrices(_b, u.bones.hand_l.matrixWorld).decompose(_p, _hq, _s); _ov2.setFromMatrixPosition(u.bones.forearm_l.matrixWorld).applyMatrix4(_b).sub(_p).normalize();
        _q.setFromUnitVectors(_ov2, DRAW);
        u.bones.hand_l.quaternion.multiply(_hq2.copy(_hq).invert().multiply(_oq3.copy(_q).invert()).multiply(_hq)); // the hand stays as it is while the arm turns about the wrist
        _s.copy(u.kin.hook.at).applyMatrix4(_a).sub(NOCK_AT); _s.z -= bow.pull; _ov2.copy(_p).sub(_s); // and the string lies in its fingers to the millimetre
        kn.matrix.premultiply(_b.makeTranslation(_ov2.x, _ov2.y, _ov2.z).multiply(_iT.makeRotationFromQuaternion(_q)).multiply(_iK.makeTranslation(-_p.x, -_p.y, -_p.z)));
      }
      kn.matrix.premultiply(_o); kn.matrixWorldNeedsUpdate = true;
      reachOffset(kn, h === left ? 'l' : 'r', k);
    }
  };
  return rig;
}
