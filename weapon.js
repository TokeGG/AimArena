// What a god holds: trident, spear, bident or bow (models/god-arms.pak, made in art/god_arms.py), and the power that burns on it. Zeus holds nothing: his power is in the hand itself.
// In the hand's own frame the fist is the origin, the target is down -Z and up is +Y; a weapon file stands along +Y. HOLD leans it forward from there.
// While the file loads a plain rod stands in; when it arrives the asset version bump rebuilds everything that holds one.
import { dress } from './godskin.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { fetchModel } from './modelpack.js';
import { bumpAssetVer } from './assets.js';
import { gunNum } from './rigfx.js';
import { GODS, weaponPower, arrowMesh } from './godshots.js';

const _q = new THREE.Quaternion(), _e = new THREE.Euler();
const ARMS_FILE = '/models/god-arms.glb?v=4', RAD = Math.PI / 180;
/** tip: where the shot leaves (the weapon's own frame). from: where its power starts. turn: a turn of the file itself.
 *  hand: [lean forward, lean to the side, spin, size] in another player's hand; view: the same for your own eyes, then [x, y, z] of the fist. */
const HOLD = { // the staffs stand upright in the fist and are cast from the point. The size goes together with the grips measured in art/god_hands.py (HAND radius): change both or neither
  zeus: { tip: [-0.03, 0.012, -0.1], from: 0, hand: [0, 0, 0, 1], view: [0, -76, -46, 1, 0.03, 0.02, -0.03] }, // nothing in his hands but lightning
  poseidon: { tip: [0, 0.72, 0], from: 0.3, hand: [0, 0, 0, 1.15], view: [33, 15, 20, 1.05, 0.06, -0.09, -0.09] },
  athena: { tip: [0, 0.66, 0], from: 0.3, hand: [0, 0, 0, 1.15], view: [33, 15, 30, 1.05, 0.06, -0.08, -0.09] },
  hades: { tip: [0, 0.69, 0], from: 0.36, hand: [0, 0, 0, 1.15], view: [33, 15, 20, 1.05, 0.06, -0.09, -0.09] },
  artemis: { tip: [0, 0.045, -0.2], from: 0, turn: 180, pull: 0.25, hand: [0, 0, 0, 1.0], view: [4, 9, 0, 1.0, 0.04, -0.03, -0.2], viewPull: 0.17 },
};
/** Your own cast: how far the staff in your hand is dipped towards the target right now (degrees), on top of its lean. The game sets it each frame. */
export const viewCast = { dip: 0 };
const leanQ = (n, out, more = 0) => out.setFromEuler(_e.set(-(n[0] + more) * RAD, 0, -n[1] * RAD, 'ZXY'));
/** How your own hand has to turn so its fist stays round the shaft the way it is in another player's hand; `roll` swings the arm round the shaft (degrees). */
export function viewHandTurn(god, roll, out = new THREE.Quaternion()) { const H = HOLD[godOf(god)]; return leanQ(H.view, out, viewCast.dip).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), roll * RAD)).multiply(leanQ(H.hand, new THREE.Quaternion()).invert()); }
/** Where your own fist is, next to where the weapon hand normally sits (metres). */
export const viewHandAt = (god, out) => out.fromArray(HOLD[godOf(god)].view, 4);
export const godOf = (g) => (GODS.includes(g) ? g : 'zeus');

let arms = null, loading = null;
export const gunReady = () => !!arms;
/** Fetch and parse the weapons once; bumps the asset version so weapons already built rebuild with them. */
export function loadGun() {
  loading ||= fetchModel(ARMS_FILE).then(async (buf) => {
    const gltf = await new Promise((ok, no) => new GLTFLoader().parse(buf, '', ok, no)), got = {};
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return; o.geometry.userData.shared = true; const m = o.material; m.userData.shared = true; m.envMapIntensity = 1.9;
      for (const k in m) if (m[k]?.isTexture) { m[k].userData.shared = true; m[k].anisotropy = 4; }
      const id = GODS.find((g) => (o.name + ' ' + (o.parent?.name || '')).includes(g)); if (id) got[id] = { geo: o.geometry, mat: m };
    });
    arms = got; bumpAssetVer(); return true;
  }).catch((e) => { console.warn('god weapons', e); return false; });
  return loading;
}

/** Build a god's weapon. opts.view: held in front of your own eyes; opts.shadow: it casts shadows. userData.flash is the point the shot leaves from. */
export function buildArm(god, color = '#9fdcff', opts = {}) {
  god = godOf(god); const H = HOLD[god], root = new THREE.Group(), inner = new THREE.Group(), part = arms && arms[god]; root.add(inner);
  if (part) { // a material of its own for every weapon: it wears its owner's skin, and yours is lit differently from the others
    const base = H.pull ? bendy(part.mat) : part.mat.clone(), me = new THREE.Mesh(part.geo, base); if (H.pull) root.userData.limbs = base.userData.bend; dress(base, opts.look || { model: god }, true); me.rotation.y = (H.turn || 0) * RAD; me.castShadow = !!opts.shadow; inner.add(me);
  }
  else if (god === 'zeus') loadGun();
  else { const me = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.5, 10), new THREE.MeshStandardMaterial({ color: 0x3a2f28, roughness: 0.6 })); inner.add(me); loadGun(); }
  const power = weaponPower(god, color, H.from, H.tip[1]); inner.add(power);
  if (H.pull) { const m = new THREE.MeshStandardMaterial({ color: 0xe9edf5, roughness: 0.45, emissive: 0x8fa0c8, emissiveIntensity: 0.5 }), g = new THREE.CylinderGeometry(0.0013, 0.0013, 1, 6); root.userData.string = [1, -1].map((s) => { const me = new THREE.Mesh(g, m); me.userData.s = s; inner.add(me); return me; }); const ar = root.userData.arrow = arrowMesh(); ar.castShadow = !!opts.shadow; inner.add(ar); }
  const flash = new THREE.Object3D(); flash.position.set(...H.tip); inner.add(flash);
  Object.assign(root.userData, { god, power, flash, viewInner: inner, view: !!opts.view });
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloMap(), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: !opts.view })); halo.visible = false; halo.renderOrder = 30; halo.position.set(...(H.halo || H.tip)); inner.add(halo);
  Object.assign(root.userData, { halo, color, armed: 0, tint: null }); lean(root, 0); setBow(root, 1); return root;
}
/** Limbs that bend: towards the archer and a little shorter, more so near the tips. uBend 0 at rest, 1 fully drawn. */
function bendy(mat) {
  const m = mat.clone(), bend = { value: 0 }; m.userData = { bend }; m.onBeforeCompile = (s) => { s.uniforms.uBend = bend; s.vertexShader = 'uniform float uBend;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n float bd = smoothstep(.06, .56, abs(position.y)); bd *= bd * uBend; transformed.z -= bd * .075; transformed.y *= 1. - bd * .07;'); }; m.customProgramCacheKey = () => 'bow'; return m;
}
/** One shot of the bow, by how far it is on the way to the next one (0: the arrow leaves, 1: ready to loose again).
 *  hand: how far back the drawing hand is (1: at full draw); string: the same for the string; hook: fingers closed on it; arrow: a new arrow is there. */
function bowAt(u) {
  const ez = (a, b) => { const t = Math.min(1, Math.max(0, (u - a) / (b - a))); return t * t * (3 - 2 * t); };
  const hand = u < 0.44 ? 1 + 0.12 * ez(0, 0.09) - 1.12 * ez(0.12, 0.4) : ez(0.5, 0.92); // follows through, comes forward to the string, draws
  return { hand, string: u >= 0.5 ? hand : u < 0.045 ? 1 - u / 0.045 : 0.1 * Math.sin((u - 0.045) * 100) * Math.exp(-(u - 0.045) * 15), hook: Math.max(1 - ez(0, 0.05), ez(0.4, 0.49)), arrow: ez(0.38, 0.48) };
}
/** Put string, limbs, arrow and (through userData.pull and hook, knight.js) the drawing hand where they are at `u`. */
const STRING = new THREE.Vector3(0, 0.505, 0.123), _s0 = new THREE.Vector3(), _s1 = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
function setBow(root, u) {
  const d = root.userData; if (!d.string) return; const b = bowAt(u), P = d.view && HOLD[d.god].viewPull || HOLD[d.god].pull, z = P * b.string, bend = Math.max(0, z / HOLD[d.god].pull);
  d.pull = P * b.hand; d.hook = b.hook; d.nocked = b.arrow; if (d.limbs) d.limbs.value = bend; d.power.position.z = z;
  d.arrow.visible = b.arrow > 0.02; d.arrow.position.set(0, HOLD[d.god].tip[1], STRING.z + z); d.arrow.scale.setScalar(0.4 + 0.6 * b.arrow);
  for (const me of d.string) { _s0.set(0, STRING.y * (1 - 0.055 * bend) * me.userData.s, STRING.z + 0.058 * bend); _s1.set(0, HOLD[d.god].tip[1], STRING.z + z); me.position.lerpVectors(_s0, _s1, 0.5); _s1.sub(_s0); { const w = d.view ? 0.5 : 1; me.scale.set(w, _s1.length(), w); } me.quaternion.setFromUnitVectors(_up, _s1.normalize()); }
}
/** Put the weapon in the fist: HOLD, then the numbers of the dev panel (k: 0 one hand, 1 a skill is ready). */
function lean(root, k) {
  const { viewInner: inner, god, view } = root.userData; if (!inner) return; const n = view ? HOLD[god].view : HOLD[god].hand;
  leanQ(n, inner.quaternion, view ? viewCast.dip : 0).multiply(_q.setFromEuler(_e.set(0, n[2] * RAD, 0))); inner.scale.setScalar(n[3]); inner.position.set(n[4] || 0, n[5] || 0, n[6] || 0);
  if (!view) return;
  inner.quaternion.premultiply(_q.setFromEuler(_e.set(gunNum('vrx', k) * RAD, gunNum('vry', k) * RAD, gunNum('vrz', k) * RAD, 'XYZ'))); inner.scale.multiplyScalar(gunNum('vsize', k)); inner.position.x += gunNum('vpx', k); inner.position.y += gunNum('vpy', k); inner.position.z += gunNum('vpz', k);
}
export function updateViewGun(root, k) { if (root) lean(root, k); }
let haloTex = null;
function haloMap() {
  if (haloTex) return haloTex; const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, a] of [[0, 1], [0.12, 0.55], [0.4, 0.14], [1, 0]]) r.addColorStop(at, `rgba(255,255,255,${a})`); g.fillStyle = r; g.fillRect(0, 0, 128, 128); haloTex = new THREE.CanvasTexture(c); haloTex.userData.shared = true; return haloTex;
}
const _c0 = new THREE.Color(), _c1 = new THREE.Color();
/** How the weapon looks `ready` of the way (0..1) from the last shot to the next: the power on it builds up again, a bow is drawn. Less than 0: nothing left to shoot. `tint` is the colour of the power that is ready to go (null: none): the whole aura turns to it, grows and beats,
 *  for you and for everyone who sees you. */
export function setPower(root, ready, tint = null, now = performance.now()) {
  const u = root && root.userData, p = u && u.power; if (!p) return;
  const dt = Math.min(0.1, (now - (u.at || now)) / 1000); u.at = now; u.armed += ((tint ? 1 : 0) - u.armed) * Math.min(1, dt * 16); if (u.armed < 0.004) u.armed = 0; if (tint) u.tint = tint;
  const k = u.armed, beat = k ? 0.5 + 0.5 * Math.sin(now / 95) : 0, v = ready < 0 ? 0 : 0.06 + 0.94 * ready * ready, key = ready.toFixed(4) + (k ? '|' + now : ''); if (key === u.key) return; u.key = key;
  setBow(root, ready < 0 ? 0.3 : ready); const e = Math.max(v, k) * (u.nocked ?? 1); p.visible = e > 0.02; if (k) _c1.set(u.tint).convertLinearToSRGB(); _c0.set(u.color).convertLinearToSRGB().lerp(_c1, k);
  for (const r of p.children) { const m = r.material.uniforms; m.uGain.value = r.userData.gain * e * (1 + k * (0.5 + 0.35 * beat)); m.uCol.value.copy(_c0); m.uWidth.value = (r.userData.width ??= m.uWidth.value) * (1 + k * (0.45 + 0.2 * beat)); }
  u.halo.visible = k > 0.02; if (k) { u.halo.material.color.set(u.tint); u.halo.material.opacity = k * (0.55 + 0.3 * beat); u.halo.scale.setScalar((u.view ? 0.2 : 0.55) * (0.85 + 0.25 * beat)); }
  if (u.arrow) { u.arrow.material.emissive.set(0x5f79c4).lerp(_c1.set(u.tint || u.color), k); u.arrow.material.emissiveIntensity = 0.08 + 0.6 * k; }
}
