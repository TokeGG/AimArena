// The first-person arms: the player's own rigged body (urban, tactical, raider, shadow, or the owner's rigged upload) in its uniform, cut down to its arms and hands, driven by the
// same RigAnimator holds the third-person body uses (one-handed, and both hands when a skill is ready) and carried to the pistol's frame so the real hand bones grip the Glock
// exactly where other players see them grip it. One body per hand, so the dev's per-hand numbers (rigfx HAND_FIELDS) still move each hand on its own.
import * as THREE from 'three';
import { buildKnight, poseKnight } from './knight.js';

const BASIS = new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)); // how the pistol sits in the palm (main.js makeEntity)
const GUN_AT = new THREE.Vector3(0, -0.64, -0.07);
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
    for (let i = 0; i < n; i++) { let k = 0; for (let j = 1; j < 4; j++) if (sw.getComponent(i, j) > sw.getComponent(i, k)) k = j; dom[i] = bones[si.getComponent(i, k)]?.name || ''; }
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
  const rig = { right, left, mats: [...right.userData.mats, ...left.userData.mats] };
  /** Pose both bodies for grip amount k and carry each to the pistol's frame (the grip point of the palm, as the third-person body holds it, at the origin). */
  rig.update = (k, time) => {
    for (const h of [right, left]) {
      const kn = h.userData.kn, u = kn.userData;
      u.anim.grip = k; // the support hand's blend follows the viewmodel's own ease
      poseKnight(kn, time, { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, ready: k > 0.5 });
      kn.updateMatrixWorld(true);
      _a.copy(kn.matrixWorld).invert().multiply(u.rig.armR.matrixWorld).multiply(_b.makeTranslation(GUN_AT.x, GUN_AT.y, GUN_AT.z)).multiply(_b.copy(BASIS)); // palm → pistol, in the body's space
      _a.decompose(_p, _q, _s); _a.compose(_p, _q, _one); // the pistol keeps its own size; only the arms follow the hold
      kn.matrix.copy(_a).invert(); kn.matrixWorldNeedsUpdate = true;
    }
  };
  return rig;
}
