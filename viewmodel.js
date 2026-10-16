// The first-person viewmodel: the gloved hands and sleeves, built in the pistol's own frame (origin: middle of the grip, muzzle -Z, slide up +Y), and the dev's per-hand numbers
// (rigfx.js HAND_FIELDS) that move, turn, scale and curl each hand separately from the gun. main.js draws it in the game; the model editor's First person view draws the same
// thing (makeFpScene) so what is edited is what is played.
import * as THREE from 'three';
import { handNum, fpArmIk } from './rigfx.js';
import { buildRifle, updateViewGun } from './weapon.js';
import { buildFpArms } from './fphands.js';
import { rigKeyFor } from './knight.js';

/** Where the gun group sits in front of the camera and how it is turned (main.js keeps the live copy, the HUD editor moves it on top of these). */
export const VM = { X0: 0.15, Y0: -0.23, Z0: -0.52, RX0: 0.05, RY0: 0.16, RZ0: -0.04, FOV: 70 };
/** The support hand's offset when it is not on the grip (it slides in from there). */
export const LEFT_AWAY = [-0.16, -0.22, 0.1];

/**
 * A hand with its forearm. side 1 = right (the shooting hand: grips from behind), -1 = left (cups the grip from below and the left). `mats` collects the glove and sleeve materials
 * (the HUD editor recolours them). The returned group's userData: side, fingers[] (pivot groups at the knuckles), thumb (pivot), anchor (the middle of the palm, the point it turns about).
 */
export function buildViewHand(side, sleeve, mats = []) {
  const out = new THREE.Group(), g = new THREE.Group(); out.add(g);
  const glove = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.8, metalness: 0.05 });
  const cloth = new THREE.MeshStandardMaterial({ color: sleeve, roughness: 0.95 });
  mats.push({ m: glove, glove: true }, { m: cloth, glove: false });
  // rounded parts, not boxes: a capsule between two points (finger, thumb), an ellipsoid (palm, knuckles), a tapered tube (forearm)
  const cap = (r, len, x, y, z, rx, ry, rz, parent = g) => { const me = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 8), glove); me.position.set(x, y, z); me.rotation.set(rx, ry, rz); parent.add(me); return me; };
  const ell = (sx, sy, sz, x, y, z, rx = 0, ry = 0, rz = 0, m = glove) => { const me = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), m); me.scale.set(sx, sy, sz); me.position.set(x, y, z); me.rotation.set(rx, ry, rz); g.add(me); return me; };
  const tube = (r0, r1, len, x, y, z, rx, ry, rz) => { const me = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, len, 14), cloth); me.geometry.translate(0, len / 2, 0); me.position.set(x, y, z); me.rotation.set(rx, ry, rz); g.add(me); return me; };
  // a finger turns about the vertical axis at its knuckle (curl): the pivot sits at the knuckle, the capsule hangs off it
  const finger = (r, len, kx, y, z, rx, ry, rz, off) => { const pv = new THREE.Group(); pv.position.set(kx, y, z); g.add(pv); cap(r, len, off, 0, 0, rx, ry, rz, pv); pv.userData.rest = pv.rotation.y; return pv; };
  const fingers = []; let thumb = null, anchor;
  // The pistol's handle spans y -0.04..0.04, z -0.01 (front strap) .. 0.074 (back strap), x +-0.019, the slide and frame sit above it and run forward (-z).
  if (side > 0) {
    // the shooting hand: the palm covers the back strap, the three lower fingers go round the right side and wrap the front strap, the trigger finger lies along the frame,
    // the thumb rests on the left side along the slide
    ell(0.026, 0.047, 0.024, 0.014, -0.0, 0.096, 0.0, 0, 0);                      // palm against the back strap (and the right side)
    ell(0.024, 0.02, 0.026, 0.012, 0.047, 0.088, 0.25, 0, 0);                     // the web between thumb and finger, high on the back strap
    ell(0.026, 0.024, 0.03, 0.014, -0.046, 0.1, 0.3, 0, 0);                       // heel of the hand under the back strap
    for (let i = 0; i < 3; i++) {                                                // each finger: a segment along the right side, then across the front strap (the part that curls)
      const y = 0.012 - i * 0.021;
      cap(0.0098, 0.07, 0.03, y, 0.03, Math.PI / 2, 0, 0);                       // along the right side, back to front
      fingers.push(finger(0.0098, 0.046, 0.03, y, -0.019, 0, 0, Math.PI / 2, -0.027)); // across the front strap to the left side
    }
    fingers.push(finger(0.0085, 0.056, -0.03, 0.058, -0.03, Math.PI / 2, 0, 0, 0)); // trigger finger straight forward along the left of the frame
    thumb = (() => { const pv = new THREE.Group(); pv.position.set(-0.03, 0.03, 0.06); g.add(pv); cap(0.0105, 0.05, 0, 0, -0.03, Math.PI / 2, 0, 0, pv); return pv; })(); // thumb along the slide side
    ell(0.036, 0.034, 0.04, 0.016, -0.058, 0.15, 0.55, 0, 0, cloth);              // glove cuff
    tube(0.034, 0.047, 0.46, 0.016, -0.062, 0.15, Math.PI / 2 + 0.62, 0, -0.2);   // forearm back toward the camera, down and out of the corner
    anchor = new THREE.Vector3(0.014, 0.0, 0.096);
  } else {
    // the support hand comes up from below and the left: the palm cups the underside of the handle, the fingers lie across the shooting hand's fingers, the thumb goes forward along the slide side
    ell(0.03, 0.026, 0.042, -0.034, -0.062, 0.03, 0, 0.15, 0.5);                  // palm under the grip, on the left
    for (let i = 0; i < 3; i++) fingers.push(finger(0.0092, 0.04, 0.0, -0.002 - i * 0.02, -0.04, 0, 0, Math.PI / 2, -0.02)); // fingers over the shooting hand's fingers
    thumb = (() => { const pv = new THREE.Group(); pv.position.set(-0.034, 0.012, 0.03); g.add(pv); cap(0.0105, 0.05, 0, 0, -0.03, Math.PI / 2, 0, 0.0, pv); return pv; })(); // thumb pointing forward along the slide side
    ell(0.034, 0.03, 0.036, -0.07, -0.1, 0.1, 0.3, 0, 0.5, cloth);                // glove cuff
    tube(0.032, 0.044, 0.44, -0.07, -0.1, 0.1, Math.PI / 2 + 0.72, 0, 0.58);      // forearm toward the bottom left corner
    anchor = new THREE.Vector3(-0.034, -0.062, 0.03);
  }
  out.userData = { side, fingers, thumb, anchor, inner: g };
  return out;
}

/**
 * Both hands for a look: the real arms of the rigged body the player wears (fphands.js) once its model has loaded, else the procedural hands. Returns { right, left, mats, rig }; `rig`
 * (when real) needs rig.update(k, time) every frame before applyViewHand.
 */
export function makeHands(look, sleeve, teamColor) {
  try { const rig = buildFpArms(rigKeyFor(look), look, teamColor); if (rig) return { right: rig.right, left: rig.left, mats: rig.mats, rig, real: true }; } catch (e) { console.warn('first-person arms', e); }
  const mats = []; return { right: buildViewHand(1, sleeve, mats), left: buildViewHand(-1, sleeve, mats), mats, rig: null, real: false };
}

/**
 * Put a hand where the dev's numbers say (rigfx.js HAND_FIELDS), blended by `k` (0 = one-handed, 1 = skill ready). `base` is where the hand rests before the numbers (the support
 * hand's slide-in offset). The hand turns about the middle of its palm, so a turn leaves the palm where it is.
 */
export function applyViewHand(hand, k = 0, base = [0, 0, 0]) {
  const u = hand.userData, s = u.side > 0 ? 'r' : 'l', n = (key) => handNum(s, key, k);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(n('rx') * Math.PI / 180, n('ry') * Math.PI / 180, n('rz') * Math.PI / 180)), size = n('size');
  if (u.kn && fpArmIk()) { hand.quaternion.identity(); hand.scale.setScalar(size); hand.position.set(base[0], base[1], base[2]); return; } // the real arms with 'Arm follows (IK)' on: the numbers move the hand through IK (fphands.js), so only the size and the slide-in offset are applied here
  if (u.kn) { hand.quaternion.copy(q); hand.scale.setScalar(size); hand.position.set(base[0] + n('x'), base[1] + n('y'), base[2] + n('z')); return; } // the real arms, default: hand and forearm move, turn and scale as one rigid piece about the palm
  hand.quaternion.copy(q); hand.scale.setScalar(size);
  // keep the palm anchor where it would be without the turn and the scale, then add the move
  const a = u.anchor.clone();
  hand.position.set(base[0] + n('x'), base[1] + n('y'), base[2] + n('z')).add(a).sub(a.clone().multiplyScalar(size).applyQuaternion(q));
  const curl = n('curl'), th = n('thumb');
  for (const f of u.fingers) f.rotation.y = f.userData.rest - curl * 0.9 * (u.side > 0 ? 1 : -1);
  if (u.thumb) u.thumb.rotation.y = -th * 0.9 * (u.side > 0 ? 1 : -1);
}

/** The support (left) hand shows only once the grip amount `k` is up (a skill is armed or being used); at 0 the pistol is held one-handed with the right hand alone. */
export const supportVisible = (k) => k > 0.02;

/** The whole viewmodel for the model editor's First person view: a camera at the player's eye, the pistol and both hands exactly as main.js places them. `k` (grip amount) is set with setReady(). */
export function makeFpScene(canvas, getLook = null) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.setClearColor(0x15121d);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(VM.FOV, 1, 0.02, 10);
  scene.add(new THREE.HemisphereLight(0xdfe6ff, 0x4a4050, 1.6)); const sun = new THREE.DirectionalLight(0xffffff, 1.2); sun.position.set(1, 2, 2); scene.add(sun);
  const gun = new THREE.Group(); gun.position.set(VM.X0, VM.Y0, VM.Z0); gun.rotation.set(VM.RX0, VM.RY0, VM.RZ0); scene.add(gun);
  const mats = [], rifle = buildRifle(0, '#35e0ff', { flash: true, view: true }); gun.add(rifle);
  const hands = new THREE.Group(); gun.add(hands);
  const vm = { renderer, scene, camera, gun, rifle, right: null, left: null, hands, k: 0, flash: true, dead: false, rig: null, handKey: '' };
  // the hands follow the body being edited: the real arms once its file has loaded, the procedural ones until then
  vm.syncHands = () => {
    const look = getLook ? getLook() : null, key = (look && rigKeyFor(look)) || '', want = key ? `${key}|${look.mat || 0}|${look.c1 || ''}` : '';
    if (vm.right && want === vm.handKey) return; vm.handKey = want;
    hands.clear(); const H = makeHands(look || {}, 0x4d4b3f);
    if (!H.real) for (const x of H.mats) x.m.color.set(x.glove ? 0x17181a : 0x4d4b3f);
    vm.right = H.right; vm.left = H.left; vm.rig = H.rig; hands.add(H.right, H.left);
  };
  vm.syncHands();
  vm.setReady = (k) => { vm.k = k; };
  vm.update = () => {
    vm.syncHands(); const right = vm.right, left = vm.left; if (vm.rig) vm.rig.update(vm.k, performance.now() / 1000);
    updateViewGun(rifle, vm.k); if (rifle.userData.flash) rifle.userData.flash.visible = vm.flash;
    applyViewHand(right, vm.k); const away = 1 - vm.k; applyViewHand(left, vm.k, LEFT_AWAY.map((v) => v * away)); left.visible = supportVisible(vm.k);
  };
  /** 'game' = the camera at the player's eye as in a match, 'close' = a camera right up to the gun and hands (to see how the fingers sit). */
  vm.setCloseUp = (on) => { vm.close = !!on; camera.fov = on ? 38 : VM.FOV; camera.position.set(on ? 0.13 : 0, on ? -0.1 : 0, on ? -0.14 : 0); camera.lookAt(on ? 0.09 : 0, on ? -0.2 : 0, -0.5); camera.updateProjectionMatrix(); };
  /** A camera for looking at how the hands hold the pistol: 'game', 'close' (behind the gun), or from the 'right', 'left', 'above' or 'below' of it. */
  vm.setView = (name) => {
    const V = { game: [0, 0, 0, 0, 0, -1, VM.FOV], close: [0.13, -0.1, -0.14, 0.09, -0.2, -0.5, 38], right: [0.8, -0.3, -0.5, 0.15, -0.3, -0.5, 30], left: [-0.5, -0.3, -0.5, 0.15, -0.3, -0.5, 30], above: [0.15, 0.25, -0.5, 0.15, -0.26, -0.46, 40], below: [0.15, -0.8, -0.5, 0.15, -0.26, -0.46, 40] }[name] || [0, 0, 0, 0, 0, -1, VM.FOV];
    vm.view = name; camera.fov = V[6]; camera.position.set(V[0], V[1], V[2]); camera.up.set(0, name === 'above' ? 0 : 1, name === 'above' ? -1 : 0); camera.lookAt(V[3], V[4], V[5]); camera.updateProjectionMatrix();
  };
  vm.resize = (w, h) => { if (!w || !h) return; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); };
  vm.render = () => { vm.update(); gun.updateMatrixWorld(true); renderer.render(scene, camera); };
  vm.dispose = () => { vm.dead = true; try { renderer.dispose(); } catch { /* gone */ } };
  return vm;
}
