// MMO's real rigged warrior (models/warrior.pak, the same file MMO loads) driven by the same RigAnimator, so how it runs,
// jumps and holds a weapon comes from numbers a dev can edit (the Animations page) instead of a stand-in built from boxes.
// While the file loads, or if it cannot load, the procedural knight in warrior.js keeps being used.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { fetchModel } from './modelpack.js';
import { RigAnimator } from './rigpose.js';
import { setFx } from './rigfx.js';
import { bumpAssetVer } from './assets.js';

/** The warrior is heavy and braced (MMO's KNIGHT_STYLE). */
export const KNIGHT_STYLE = { bounce: 0.8, sway: 0.7, lean: 0.75, arms: 0.8, landing: 1.35, tuck: 0.8, cast: 'brace', strike: 'slash' };
export const KNIGHT_POSE = { armRest: -0.1, elbow: 0.12, stride: 0.55, style: KNIGHT_STYLE };
/** Both hands on the rifle: arm pitch, inward turn and elbow bend (radians) in the rig's own convention. */
export const RIFLE_HOLD = { r: { x: -1.45, z: 0.12, e: -0.55 }, l: { x: -1.38, z: -0.5, e: -0.75 }, walk: 0.3, arc: 0.3, elbowArc: 0 };
export const KNIGHT_HEIGHT = 1.85; // Aim's hitbox is 1.8 high

let asset = null, failed = false, loading = null;

export const knightReady = () => !!asset;
export const knightFailed = () => failed;

/** Fetch and parse the model once; bumps the asset version so characters and the showroom rebuild with it. */
export function loadKnight() {
  if (asset || failed) return Promise.resolve(!!asset);
  if (!loading) {
    loading = fetchModel('/models/warrior.glb')
      .then((buf) => new Promise((ok, no) => new GLTFLoader().parse(buf, '', ok, no)))
      .then((gltf) => {
        let meta;
        gltf.scene.traverse((o) => { if (o.userData?.rig && !meta) meta = o.userData.rig; });
        if (!meta) throw new Error('no rig metadata');
        gltf.scene.traverse((o) => {
          if (!o.isSkinnedMesh) return;
          o.frustumCulled = false; o.castShadow = true;
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m.isMeshStandardMaterial) m.side = THREE.DoubleSide;
        });
        asset = { scene: gltf.scene, meta };
        bumpAssetVer();
        return true;
      })
      .catch(() => { failed = true; return false; });
  }
  return loading;
}

/** The dev's animation numbers ({ fx: { running: { lean: 1.2 } } }) reach the animator through rigfx. */
export function applyKnightAnim(anim) { setFx(anim && anim.fx); }

/** A rigged knight facing -Z, scaled to Aim's size; null until the file has loaded. */
export function buildKnight(teamColor) {
  if (!asset) return null;
  const src = cloneSkinned(asset.scene);
  const root = new THREE.Group();
  const bones = {}, attach = {}, meshes = [];
  src.traverse((o) => {
    if (o.isBone) bones[o.name] = o;
    else if (o.name.startsWith('attach_')) attach[o.name] = o;
    if (o.isSkinnedMesh) meshes.push(o);
  });
  for (const m of meshes) m.removeFromParent();
  root.add(src.children.find((c) => c.isBone) ?? bones.root);
  root.updateMatrixWorld(true);
  // a hand group that sits at the grip at rest (axes aligned with the character) and then rides the hand bone
  const a = attach.attach_hand_r;
  const at = (a ? a.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3().setFromMatrixPosition(bones.hand_r.matrixWorld)).add(new THREE.Vector3(0, 0.62, -0.05));
  const hand = new THREE.Group();
  new THREE.Matrix4().copy(bones.hand_r.matrixWorld).invert().multiply(new THREE.Matrix4().makeTranslation(at.x, at.y, at.z)).decompose(hand.position, hand.quaternion, hand.scale);
  bones.hand_r.add(hand);
  const tint = new THREE.Color(teamColor);
  for (const m of meshes) {
    root.add(m);
    const own = (Array.isArray(m.material) ? m.material : [m.material]).map((mat) => { const c = mat.clone(); c.color.lerp(tint, 0.18); return c; });
    m.material = Array.isArray(m.material) ? own : own[0];
  }
  const k = Math.min(1.2, Math.max(0.6, KNIGHT_HEIGHT / (asset.meta.height || 2.1)));
  const pivot = new THREE.Group();
  pivot.rotation.y = Math.PI; // the file faces +Z, Aim faces -Z
  pivot.scale.setScalar(k);
  pivot.add(root);
  const group = new THREE.Group();
  group.add(pivot);
  const anim = new RigAnimator(bones, KNIGHT_POSE, null);
  anim.hold = RIFLE_HOLD;
  group.userData = { warrior: true, knight: true, rig: { armR: hand }, scale: k, anim, bones, st: { phase: 0, t: -1, baseY: 0, y: 0, air: 0, vx: 0, vz: 0, spd: 0 } };
  return group;
}

const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
/**
 * Pose the knight for this frame. `o`: { x, y, z, yaw, pitch, dead }. Speed, strafe and height above the ground come from how the
 * position changed since the last call, so the same call works for other players, bots and the showroom.
 */
export function poseKnight(model, time, o = {}) {
  const u = model.userData, s = u.st;
  const dt = s.t < 0 ? 1 / 60 : Math.min(0.1, Math.max(0.001, time - s.t));
  s.t = time;
  if (s.px !== undefined) {
    s.vx = damp(s.vx, (o.x - s.px) / dt, 14, dt); s.vz = damp(s.vz, (o.z - s.pz) / dt, 14, dt);
    s.vy = damp(s.vy || 0, ((o.y ?? 0) - s.py) / dt, 14, dt);
  }
  s.px = o.x ?? 0; s.pz = o.z ?? 0; s.py = o.y ?? 0;
  const yaw = o.yaw ?? 0;
  if (o.speed !== undefined) { s.vx = -Math.sin(yaw) * o.speed; s.vz = -Math.cos(yaw) * o.speed; } // the editor's treadmill: run on the spot
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw); // Aim's forward on the floor
  const vf = s.vx * fx + s.vz * fz, vs = -(s.vx * fz - s.vz * fx); // vs: + = to the character's left
  const spd = Math.hypot(s.vx, s.vz);
  // height above the ground: the floor under the feet is where the vertical speed has been about zero
  if (Math.abs(s.vy || 0) < 0.4) s.baseY = damp(s.baseY, o.y ?? 0, 18, dt);
  s.air = Math.max(0, (o.y ?? 0) - s.baseY);
  const move = Math.min(1, spd / 7);
  s.phase += spd * dt * 3.4; // radians of walk cycle per metre
  u.anim.update({ phase: s.phase, move, casting: false, time, dt, vf, vs, swing: -1, hand: 0, air: s.air, dead: !!o.dead });
  // aim up and down: lean the chest and head (the rig holds the arms on the rifle)
  const pit = Math.max(-0.8, Math.min(0.8, o.pitch || 0));
  if (pit) tilt(u.anim, u.bones, 'chest', -pit * 0.55); 
  if (pit) tilt(u.anim, u.bones, 'head', -pit * 0.25);
}
const _r = new THREE.Quaternion(), _l = new THREE.Quaternion(), _x = new THREE.Vector3(1, 0, 0);
const BONE_INDEX = { hips: 0, spine: 1, chest: 2, neck: 3, head: 4 };
/** Rotate a bone about the character's X axis (the rig applies its own deltas in character space, so do the same here). */
function tilt(anim, bones, name, ang) {
  const i = BONE_INDEX[name], pq = anim.parentQ[i], pi = anim.parentQInv[i];
  _r.setFromAxisAngle(_x, ang);
  _l.copy(pi).multiply(_r).multiply(pq);
  bones[name].quaternion.premultiply(_l);
}
