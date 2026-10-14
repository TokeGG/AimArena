// Cosmetics on the rigged bodies (Warrior, Phantom, Warden, Vanguard): the look's helm, shoulders and back item are the same parts the
// procedural soldiers wear, fitted to each body from its own measurements and carried by its bones. An option other than the first
// replaces the body's own helm / pauldrons / back piece; the armour finish and main colour tint the body's own skin.
import * as THREE from 'three';
import { buildCosmeticParts, finishTexture, shoulderOnArm } from './character.js';

const FIT = 1.85 / 1.8; // the rigged bodies stand 1.85 m, the procedural ones 1.8 m
const fits = {}; // look key → measurements of the body at rest

/** Where the body is, measured once from its rest pose (group space, facing -Z): head size, chest back plane, shoulder width. */
function measure(kn, key) {
  if (fits[key]) return fits[key];
  kn.updateMatrixWorld(true);
  const bones = kn.userData.bones;
  const v = new THREE.Vector3();
  const f = { head: { cx: 0, cy: 1.7, cz: 0, W: 0.25, H: 0.29, D: 0.27 }, backZ: 0.125, shoulderHalf: 0.235 };
  const bz = [];
  const hx = [], hy = [], hz = [];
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
      if (nm === 'head') { hx.push(Math.abs(v.x)); hy.push(v.y); hz.push(v.z); }
      else bz.push(v.z);
    }
  });
  if (hx.length > 20) { // the head's own extent (helmet or balaclava included); percentiles ignore an antenna or a strap sticking out
    const q = (arr, t) => { arr.sort((a, b) => a - b); return arr[Math.min(arr.length - 1, Math.floor(arr.length * t))]; };
    const y0 = q(hy, 0.02), y1 = q(hy, 0.99), z0 = q(hz, 0.02), z1 = q(hz, 0.98);
    f.head = { cx: 0, cy: (y0 + y1) / 2, cz: (z0 + z1) / 2, W: 2 * q(hx, 0.9), H: y1 - y0, D: z1 - z0 };
  }
  if (bz.length > 20) { bz.sort((a, b) => a - b); f.backZ = bz[Math.floor(bz.length * 0.85)]; } // the back plane of the torso; the top few percent are straps, antennas and pouches sticking out
  const wl = bones.upperarm_l.getWorldPosition(new THREE.Vector3()), wr = bones.upperarm_r.getWorldPosition(new THREE.Vector3());
  f.shoulderHalf = Math.abs(wl.x - wr.x) / 2;
  return (fits[key] = f);
}


// how each uniform finish treats the body's own material: pattern overlay amount (camo), plain darkening, or gold highlights
const FINISH = {
  0: { tint: 0.2 }, 1: { pat: 0.92 }, 2: { pat: 0.92 }, 3: { pat: 0.9 }, 4: { dark: 0.38 }, 5: { pat: 0.92, rough: 0.95 }, 6: { gold: 0.92, metal: 0.6 }, 7: { pat: 0.92 },
};
/** Tint / overlay one of the body's materials with the look's uniform finish. The pattern is multiplied by the body's own lightness, so folds, webbing and seams stay readable; skin tones are left alone. */
function finish(mat, look) {
  if (!mat.isMeshStandardMaterial) return;
  const F = FINISH[look.mat] || FINISH[0];
  if (F.tint) mat.color.lerp(new THREE.Color(look.c1 || '#2b2f3a'), F.tint);
  if (F.dark) mat.color.multiplyScalar(F.dark);
  if (F.rough) mat.roughness = Math.max(mat.roughness, F.rough);
  if (F.metal) mat.metalness = Math.max(mat.metalness, F.metal);
  const tex = F.pat ? finishTexture(look.mat) : null;
  if ((!tex && !F.gold) || !mat.map) return;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uPat = { value: tex || null };
    sh.uniforms.uAmt = { value: F.pat || 0 };
    sh.uniforms.uGold = { value: F.gold || 0 };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uPat;\nuniform float uAmt;\nuniform float uGold;')
      .replace('#include <map_fragment>', `#include <map_fragment>
      {
        vec3 b0 = diffuseColor.rgb;
        float lum = dot(b0, vec3(0.299, 0.587, 0.114));
        float skin = smoothstep(0.03, 0.12, b0.r - b0.b) * step(b0.g, b0.r) * step(0.2, lum);
        if (uAmt > 0.0) { vec3 pc = texture2D(uPat, vMapUv * 3.0).rgb; b0 = mix(b0, pc * (0.72 + 1.5 * lum), uAmt * (1.0 - skin)); }
        if (uGold > 0.0) { float st = 0.88 + 0.22 * sin((vMapUv.x * 3.0 + vMapUv.y * 3.0) * 40.0); b0 = mix(b0, vec3(1.0, 0.68, 0.1) * (0.8 + 2.2 * lum) * st, uGold * (1.0 - skin)); }
        diffuseColor.rgb = b0;
      }`);
  };
  mat.customProgramCacheKey = () => 'uniformfinish';
  mat.needsUpdate = true;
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

  // the uniform finish reaches the body's own clothes (the texture's folds and webbing still show through)
  for (const m of skins) {
    if (slotOf(m) !== 'body') continue; // the head part carries the face
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) finish(mat, look);
  }

  // headwear: worn over the body's own head (the face and its own helmet stay underneath, so the hat is a little roomier than the skull); sized and centred on the head as measured
  if (look.helm > 0 && bones.head) {
    const h = f.head;
    const sx = clamp((h.W / 0.25) * 1.12, 0.72, 1.3), sy = clamp(h.H / 0.29, 0.85, 1.2), sz = clamp(h.D / 0.27, 0.85, 1.2);
    carry(kn, bones.head, parts.helm, place(new THREE.Vector3(0, 1.585, 0), new THREE.Vector3(h.cx, h.cy, h.cz), sx, sy, sz));
  }
  // shoulders: replace the body's own pauldrons, spread to its own shoulder width
  if (look.shoulder > 0 && bones.chest) {
    hide('shoulders');
    const wl = bones.upperarm_l.getWorldPosition(new THREE.Vector3()), wr = bones.upperarm_r.getWorldPosition(new THREE.Vector3());
    const at = wl.clone().add(wr).multiplyScalar(0.5);
    at.y -= 0.05; // the soldiers' shoulders sit lower and closer in than the stand-in's: bring the gear down onto the deltoids
    const sx = clamp(f.shoulderHalf / 0.235, 0.9, 1.4) * 0.86;
    const m = place(new THREE.Vector3(0, 1.405, 0), at, sx * FIT, FIT, FIT);
    if (shoulderOnArm(look.shoulder)) { // plates, tabs and patches ride on the upper arms; each half goes to the arm on its side
      const neg = wl.x < wr.x ? bones.upperarm_l : bones.upperarm_r, pos = neg === bones.upperarm_l ? bones.upperarm_r : bones.upperarm_l;
      carry(kn, neg, parts.armNeg, m); carry(kn, pos, parts.armPos, m);
    } else carry(kn, bones.chest, parts.shoulders, m);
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
