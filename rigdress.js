// Cosmetics on the rigged bodies (Warrior, Phantom, Warden, Vanguard): the look's helm, shoulders and back item are the same parts the
// procedural soldiers wear, fitted to each body from its own measurements and carried by its bones. An option other than the first
// replaces the body's own helm / pauldrons / back piece; the armour finish and main colour tint the body's own skin.
import * as THREE from 'three';
import { buildCosmeticParts } from './character.js';

const FIT = 1.85 / 1.8; // the rigged bodies stand 1.85 m, the procedural ones 1.8 m
const MAT_PARAMS = [[0.6, 0.35], [0.85, 0.4], [0.3, 0.45], [0.5, 0.45], [0.05, 0.8], [0.2, 0.7], [0.95, 0.28], [0.35, 0.5]]; // [metalness, roughness] per finish
const fits = {}; // look key → measurements of the body at rest

/** Where the body is, measured once from its rest pose (group space, facing -Z): head size, chest back plane, shoulder width. */
function measure(kn, key) {
  if (fits[key]) return fits[key];
  kn.updateMatrixWorld(true);
  const bones = kn.userData.bones;
  const v = new THREE.Vector3();
  const f = { headHalf: 0.125, backZ: 0.125, shoulderHalf: 0.235 };
  let backZ = -Infinity, headHalf = 0;
  kn.traverse((m) => {
    if (!m.isSkinnedMesh || /axe/i.test(m.name)) return;
    const si = m.geometry.getAttribute('skinIndex'), sw = m.geometry.getAttribute('skinWeight'), n = m.geometry.getAttribute('position').count;
    for (let i = 0; i < n; i++) {
      let k = 0; for (let j = 1; j < 4; j++) if (sw.getComponent(i, j) > sw.getComponent(i, k)) k = j;
      const bone = m.skeleton.bones[si.getComponent(i, k)];
      if (!bone) continue;
      const nm = bone.name;
      if (nm !== 'chest' && nm !== 'spine' && nm !== 'head') continue;
      m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld);
      if (nm === 'head') headHalf = Math.max(headHalf, Math.abs(v.x));
      else backZ = Math.max(backZ, v.z);
    }
  });
  if (headHalf > 0) f.headHalf = headHalf;
  if (Number.isFinite(backZ)) f.backZ = backZ;
  const wl = bones.upperarm_l.getWorldPosition(new THREE.Vector3()), wr = bones.upperarm_r.getWorldPosition(new THREE.Vector3());
  f.shoulderHalf = Math.abs(wl.x - wr.x) / 2;
  return (fits[key] = f);
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
/** Matrix: character space → group space for a part anchored at `charAt` and put at `at`, scaled by (sx, sy, sz). */
function place(charAt, at, sx, sy, sz) {
  return new THREE.Matrix4().makeTranslation(at.x, at.y, at.z).multiply(new THREE.Matrix4().makeScale(sx, sy, sz)).multiply(new THREE.Matrix4().makeTranslation(-charAt.x, -charAt.y, -charAt.z));
}
function carry(kn, bone, part, m) {
  if (!part || !part.children.length) return;
  const holder = new THREE.Group();
  holder.name = part.name;
  new THREE.Matrix4().copy(bone.matrixWorld).invert().multiply(m).decompose(holder.position, holder.quaternion, holder.scale);
  holder.add(part);
  bone.add(holder);
}

/** Dress a rigged body (as made by buildKnight) in `look`. Safe to call once per built body. */
export function dressRigged(kn, look, teamColor, key) {
  if (!kn || !look) return;
  const u = kn.userData, bones = u.bones;
  kn.updateMatrixWorld(true);
  const f = measure(kn, key);
  const parts = buildCosmeticParts(look, teamColor);
  const skins = [];
  kn.traverse((o) => { if (o.isSkinnedMesh) skins.push(o); });
  const slotOf = (m) => m.name.replace(/^part_/, '').split('__')[0];
  const hide = (slot) => { for (const m of skins) if (slotOf(m) === slot) m.visible = false; };

  // the armour finish and main colour reach the body's own skin (the texture still shows through)
  const mp = MAT_PARAMS[look.mat] || MAT_PARAMS[0];
  const c1 = new THREE.Color(look.c1 || '#2b2f3a');
  for (const m of skins) {
    if (/axe/i.test(m.name)) continue;
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      if (!mat.isMeshStandardMaterial) continue;
      mat.metalness = mat.metalness * 0.5 + mp[0] * 0.5;
      mat.roughness = mat.roughness * 0.5 + mp[1] * 0.5;
      mat.color.lerp(c1, 0.28);
      if (look.mat === 5 || look.mat === 7) { mat.emissive = new THREE.Color(look.glow || '#35e0ff'); mat.emissiveIntensity = 0.12; }
    }
  }

  // helm: replaces the body's own helm
  if (look.helm > 0 && bones.head) {
    hide('head');
    const hc = u.meta && u.meta.headCenter ? u.meta.headCenter : [0, 2, 0];
    const at = new THREE.Vector3(-hc[0] * u.scale, hc[1] * u.scale, -hc[2] * u.scale); // the file faces +Z: the pivot turns it half way
    const s = clamp((f.headHalf / 0.125) * 1.02, 1.0, 1.3) * FIT;
    carry(kn, bones.head, parts.helm, place(new THREE.Vector3(0, 1.585, 0), at, s, s, s));
  }
  // shoulders: replace the body's own pauldrons, spread to its own shoulder width
  if (look.shoulder > 0 && bones.chest) {
    hide('shoulders');
    const wl = bones.upperarm_l.getWorldPosition(new THREE.Vector3()), wr = bones.upperarm_r.getWorldPosition(new THREE.Vector3());
    const at = wl.clone().add(wr).multiplyScalar(0.5);
    const sx = clamp(f.shoulderHalf / 0.235, 0.9, 1.4);
    carry(kn, bones.chest, parts.shoulders, place(new THREE.Vector3(0, 1.405, 0), at, sx * FIT, FIT, FIT));
  }
  // back item: replaces the body's own back piece, set behind the body's own chest
  if (look.back > 0 && bones.chest) {
    hide('back');
    const hips = bones.hips.getWorldPosition(new THREE.Vector3());
    const dz = Math.max(0, f.backZ - 0.125 * FIT);
    carry(kn, bones.chest, parts.back, place(new THREE.Vector3(0, 0, 0), new THREE.Vector3(hips.x, 0, hips.z + dz), FIT, FIT, FIT));
  }
  u.dressed = true;
}
