// MMO's real rigged warrior (models/warrior.pak, the same file MMO loads) driven by the same RigAnimator, so how it runs,
// jumps and holds a weapon comes from numbers a dev can edit (the Animations page) instead of a stand-in built from boxes.
// While the file loads, or if it cannot load, the procedural knight in warrior.js keeps being used.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { fetchModel } from './modelpack.js';
import { RigAnimator } from './rigpose.js';
import { phaseRate } from './rigloco.js';
import { setFx, setBodyNumbers, clearBodyNumbers, fxNum, cleanRig, migrateAnim, HOLD_FIELDS, GUN_FIELDS, GRIP_FIELDS, KIN_FIELDS, fingerNums, FINGER_BIAS } from './rigfx.js';
import { Kinetic, fkWrist, fkElbow, poleFromElbow, findFingers, poseFingers, defaultPole, matFrom, eulerDegToQ } from './rigkin.js';
import { bumpAssetVer, state as assetState } from './assets.js';
import { dressRigged } from './rigdress.js';
import { parseGlb, decode } from './kit.js';
import { ClipLayer, setClipSlots, clipsActive } from './clipplay.js';

/** The warrior is heavy and braced (MMO's KNIGHT_STYLE). */
export const KNIGHT_STYLE = { bounce: 0.8, sway: 0.7, lean: 0.75, arms: 0.8, landing: 1.35, tuck: 0.8, cast: 'brace', strike: 'slash' };
export const KNIGHT_POSE = { armRest: -0.1, elbow: 0.12, stride: 0.55, style: KNIGHT_STYLE };
/** Both hands on the rifle: arm pitch, inward turn and elbow bend (radians) in the rig's own convention. */
export const RIFLE_HOLD = { r: { x: -1.45, z: 0.12, e: -0.55 }, l: { x: -1.38, z: -0.5, e: -0.75 }, walk: 0.3, arc: 0.3, elbowArc: 0 };
/** The pistol is held out in the right hand alone, like shooting one-handed; the left arm swings free until a skill is ready and it comes up to hold the grip (`hold.l`). */
export const PISTOL_REST = { r: { x: -1.45, z: 0.5, e: -0.15 }, walk: 0.3, grace: 0 };
export const KNIGHT_HEIGHT = 1.85; // Aim's hitbox is 1.8 high

/** Bump when the .pak files change (the soldiers got finger bones in revision 2): the address changes, so a browser holding the old files fetches the new ones. */
const MODEL_REV = 2;
const assets = {}, failedKeys = {}, loadings = {};
/** The rigged player models (MMO's files): key → file and how that body moves (MMO's own tuning for each). The other looks keep the procedural body. */
const ASSASSIN_STYLE = { bounce: 1.1, sway: 1.25, lean: 1.5, crouch: 0.16, arms: 0.7, guard: 0.3, landing: 1.1, tuck: 1.3, cast: 'conceal', strike: 'stab' };
const SENTINEL_STYLE = { bounce: 0.45, sway: 1.3, lean: 0.5, arms: 0.55, float: 1, landing: 0.7, tuck: 0.65, cast: 'raise', strike: 'smite' };
const BODIES = {
  urban: { file: 'ct-urban' },
  tactical: { file: 'ct-tactical' },
  raider: { file: 't-raider', gripFit: { pz: 0.05, py: -0.01 } }, // its glove is modelled as a closed fist, so the pistol sits a little further into it
  shadow: { file: 't-shadow' },
};
/** The look ids that have a rigged body. */
export const RIGGED_LOOKS = Object.keys(BODIES);
export const knightReady = (key = 'urban') => !!assets[key];
export const knightFailed = (key = 'urban') => !!failedKeys[key];
/** The rigged body that stands for this look right now (the owner's rigged upload, else the look's own soldier once its file has loaded), or null while it loads / when the look has none. */
export function rigKeyFor(look) {
  const a = assetState.active.body;
  if (a) return assets['c:' + a.id] && !failedKeys['c:' + a.id] ? 'c:' + a.id : null;
  const m = look && look.model;
  return BODIES[m] && assets[m] ? m : null;
}

/** Fetch and parse the model once; bumps the asset version so characters and the showroom rebuild with it. */
export function loadKnight(key = 'urban') {
  if (!BODIES[key]) return Promise.resolve(false);
  if (assets[key] || failedKeys[key]) return Promise.resolve(!!assets[key]);
  if (!loadings[key]) {
    loadings[key] = fetchModel(`/models/${BODIES[key].file}.glb?v=${MODEL_REV}`)
      .then(async (buf) => {
        const gltf = await new Promise((ok, no) => new GLTFLoader().parse(buf, '', ok, no));
        // decode the skin ourselves (an image element only needs blob: images): the loader's own decoder fetches a blob: url and a strict page policy can refuse that, which leaves the model plain white
        try {
          const { json, bin } = parseGlb(buf);
          const base = new Map();
          const texFor = (index) => {
            const src = json.textures[index].source;
            if (!base.has(src)) { const im = json.images[src], bv = json.bufferViews[im.bufferView]; base.set(src, decode(bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength), im.mimeType)); }
            return base.get(src);
          };
          const mats = new Map();
          for (const jm of json.materials || []) { const idx = jm.pbrMetallicRoughness?.baseColorTexture?.index; if (idx !== undefined) mats.set(jm.name, idx); }
          const pending = [];
          gltf.scene.traverse((o) => {
            if (!o.isSkinnedMesh && !o.isMesh) return;
            for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
              const idx = mats.get(m.name);
              if (idx === undefined || (m.map && m.map.image && (m.map.image.width || m.map.image.naturalWidth))) continue;
              pending.push(texFor(idx).then((img) => { const t = new THREE.Texture(img); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; t.needsUpdate = true; m.map = t; m.color.set(0xffffff); m.needsUpdate = true; }));
            }
          });
          await Promise.all(pending);
        } catch { /* keep whatever the loader made */ }
        return gltf;
      })
      .then((gltf) => {
        let meta;
        gltf.scene.traverse((o) => { if (o.userData?.rig && !meta) meta = o.userData.rig; });
        if (!meta) throw new Error('no rig metadata');
        gltf.scene.traverse((o) => {
          if (!o.isSkinnedMesh) return;
          o.frustumCulled = false; o.castShadow = true;
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m.isMeshStandardMaterial) m.side = THREE.DoubleSide;
        });
        assets[key] = { scene: gltf.scene, meta };
        bumpAssetVer();
        return true;
      })
      .catch(() => { failedKeys[key] = true; return false; });
  }
  return loadings[key];
}

/** Forget a failed download so the next loadKnight asks again (a slow or briefly blocked network). */
export function retryKnight(key) { if (failedKeys[key]) { delete failedKeys[key]; delete loadings[key]; } }

/** A rigged body a dev uploaded (a .glb with the standard skeleton), loaded under the key `c:<id>`. Returns the key, or null when it is not a rigged body. */
export async function loadCustomRig(id) {
  const key = 'c:' + id;
  if (assets[key]) return key;
  if (failedKeys[key]) return null;
  if (!loadings[key]) loadings[key] = (async () => {
    try {
      const buf = await (await fetch(`/api/asset/${id}`)).arrayBuffer();
      const gltf = await new Promise((ok, no) => new GLTFLoader().parse(buf, '', ok, no));
      const names = new Set(); let skinned = false;
      gltf.scene.traverse((o) => { names.add(o.name); if (o.isSkinnedMesh) skinned = true; });
      if (!skinned || ['hips', 'spine', 'chest', 'neck', 'head', 'hand_r', 'hand_l', 'foot_r', 'foot_l'].some((n) => !names.has(n))) throw new Error('not rigged');
      gltf.scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(gltf.scene);
      gltf.scene.traverse((o) => { if (!o.isSkinnedMesh) return; o.frustumCulled = false; o.castShadow = true; for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m.isMeshStandardMaterial) m.side = THREE.DoubleSide; });
      assets[key] = { scene: gltf.scene, meta: { height: Math.max(0.5, box.max.y - box.min.y) } };
      return true;
    } catch { failedKeys[key] = true; return false; }
  })();
  return (await loadings[key]) ? key : null;
}
/** The body the owner chose (Models > Player body), when it is a rigged upload: it moves with the game's own motions in matches too. Null while it loads, when it is not
 *  rigged or fails to build: the caller then uses the static custom model or the built-in soldier. */
export function customRigBody(color) {
  const a = assetState.active.body; if (!a) return null;
  const key = 'c:' + a.id;
  if (failedKeys[key]) return null;
  if (!assets[key]) { loadCustomRig(a.id).then((k) => { if (k) bumpAssetVer(); }); return null; }
  try { return buildKnight(color, undefined, key); } catch { failedKeys[key] = true; return null; }
}

let knightCfgs = {}; // the dev's body-part edits per look ({ warrior: { bones, pose, style, hold }, phantom: … }, see rigfx.js cleanRig)
/** The dev's animation numbers ({ fx: { running: { lean: 1.2 } }, bones, pose, style }) reach the animator through rigfx and buildKnight. */
export function applyKnightAnim(anim) {
  anim = migrateAnim(anim);
  setFx(anim && anim.fx);
  setClipSlots(anim && anim.clips); // animation clips a dev uploaded, an optional override per state (clipplay.js)
  knightCfgs = { urban: cleanRig(anim) };
  for (const [id, c] of Object.entries((anim && anim.looks) || {})) knightCfgs[id] = cleanRig(c);
  clearBodyNumbers(); for (const id of ['urban', 'tactical', 'raider', 'shadow']) setBodyNumbers(id, knightCfgs[id] || {}); // each soldier has its own pistol, hand and flash numbers
}
const RAD = Math.PI / 180;
/** The animator's options and per-bone adjustments from a body-parts config (degrees in, radians out). */
export function rigOptions(cfg = {}, key = 'urban') {
  const pose = { ...(BODIES[key]?.pose || KNIGHT_POSE) }; const radian = ['armRest', 'elbow', 'armIn', 'legIn'];
  for (const [k, v] of Object.entries(cfg.pose || {})) pose[k] = radian.includes(k) ? v * RAD : v;
  pose.style = { ...(pose.style || KNIGHT_STYLE), ...(cfg.style || {}) };
  const conv = (bones) => (bones && Object.keys(bones).length ? Object.fromEntries(Object.entries(bones).map(([b, o]) => [b, { rx: (o.rx || 0) * RAD, ry: (o.ry || 0) * RAD, rz: (o.rz || 0) * RAD, size: o.size ?? 1, px: o.px || 0, py: o.py || 0, pz: o.pz || 0, tw: (o.tw || 0) * RAD }])) : null);
  return { pose, adjust: conv(cfg.bones), adjustReady: conv(cfg.ready && cfg.ready.bones) };
}

/** A rigged knight facing -Z, scaled to Aim's size; null until the file has loaded. */
export function buildKnight(teamColor, cfg, key = 'urban', look = null) {
  cfg = cfg || knightCfgs[key] || {};
  const asset = assets[key];
  if (!asset) return null;
  const src = cloneSkinned(asset.scene);
  const root = new THREE.Group();
  const bones = {}, attach = {}, meshes = [];
  src.traverse((o) => {
    if (o.isBone) bones[o.name] = o;
    else if (o.name.startsWith('attach_')) attach[o.name] = o;
    if (o.isSkinnedMesh) meshes.push(o);
  });
  const drop = BODIES[key]?.dropMeshes;
  for (const m of meshes) m.removeFromParent();
  if (drop) meshes.splice(0, meshes.length, ...meshes.filter((m) => !drop.test(m.name)));
  root.add(src.children.find((c) => c.isBone) ?? bones.root);
  root.updateMatrixWorld(true);
  // a hand group that sits at the grip at rest (axes aligned with the character) and then rides the hand bone
  const a = attach.attach_hand_r;
  const at = (a ? a.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3().setFromMatrixPosition(bones.hand_r.matrixWorld)).add(new THREE.Vector3(0, 0.62, -0.05));
  const hand = new THREE.Group();
  new THREE.Matrix4().copy(bones.hand_r.matrixWorld).invert().multiply(new THREE.Matrix4().makeTranslation(at.x, at.y, at.z)).decompose(hand.position, hand.quaternion, hand.scale);
  bones.hand_r.add(hand);
  // the pistol's placement in the palm: the dev's global numbers plus this body's own grip offset, on a group inside the hand group (the gun is added to it)
  const gv = (k) => (cfg.gun && cfg.gun[k] !== undefined ? cfg.gun[k] : GUN_FIELDS[k][4]), fit = (k) => (BODIES[key] && BODIES[key].gripFit && BODIES[key].gripFit[k]) || GRIP_FIELDS[k][4], pv = (k) => (cfg.grip && cfg.grip[k] !== undefined ? cfg.grip[k] : fit(k));
  const palm = new THREE.Group(); hand.add(palm);
  // the pistol's place in the palm for the one-handed hold and for the two-handed (skill ready) hold, each its own numbers; poseKnight blends them by how far the other hand is on the grip
  const gvR = (k) => (cfg.gunReady && cfg.gunReady[k] !== undefined ? cfg.gunReady[k] : GUN_FIELDS[k][4]), pvR = (k) => (cfg.ready && cfg.ready.grip && cfg.ready.grip[k] !== undefined ? cfg.ready.grip[k] : fit(k));
  const palmNums = (g, p) => [g('px') + p('px'), g('py') + p('py'), g('pz') + p('pz'), g('rx') + p('rx'), g('ry') + p('ry'), g('rz') + p('rz'), g('size') * p('size')];
  const palmRest = palmNums(gv, pv), palmReady = palmNums(gvR, pvR);
  const setPalm = (n) => { palm.position.set(n[0], n[1], n[2]); palm.rotation.set(n[3] * (Math.PI / 180), n[4] * (Math.PI / 180), n[5] * (Math.PI / 180)); palm.scale.setScalar(n[6]); };
  setPalm(palmRest);
  const tint = new THREE.Color(teamColor);
  for (const m of meshes) {
    root.add(m);
    const own = (Array.isArray(m.material) ? m.material : [m.material]).map((mat) => { const c = mat.clone(); c.color.lerp(tint, 0.18); return c; });
    m.material = Array.isArray(m.material) ? own : own[0];
  }
  const k = Math.min(1.2, Math.max(0.6, KNIGHT_HEIGHT / (asset.meta.height || 2.1)));
  const pivot = new THREE.Group();
  pivot.scale.setScalar(k);
  pivot.add(root);
  const group = new THREE.Group();
  group.add(pivot);
  const ro = rigOptions(cfg, key);
  // body-part numbers per state: the animator gets the union (sizes left to us), poseKnight blends the two states by the grip amount
  let adjAll = null, blend = null;
  if (ro.adjust || ro.adjustReady) {
    const names = [...new Set([...Object.keys(ro.adjust || {}), ...Object.keys(ro.adjustReady || {})])].filter((n) => bones[n]);
    adjAll = Object.fromEntries(names.map((n) => [n, { rx: 0, ry: 0, rz: 0, size: 1, px: 0, py: 0, pz: 0, tw: 0 }]));
    const ident = { rx: 0, ry: 0, rz: 0, size: 1, px: 0, py: 0, pz: 0, tw: 0 };
    blend = { names, rest: Object.fromEntries(names.map((n) => [n, (ro.adjust || {})[n] || ident])), ready: Object.fromEntries(names.map((n) => [n, (ro.adjustReady || {})[n] || ident])), base: Object.fromEntries(names.map((n) => [n, bones[n].scale.clone()])) };
  }
  const anim = new RigAnimator(bones, ro.pose, adjAll);
  if (blend) { blend.idx = Object.fromEntries(blend.names.map((n) => [n, anim.bones.indexOf(bones[n])])); blend.last = -1; }
  pivot.rotation.y = Math.PI; // the file faces +Z, Aim faces -Z. Turned only now: the animator measures the bones in the file's own frame, so "forward" for its swings is the way the body faces
  const hv = (key) => (cfg.hold && cfg.hold[key] !== undefined ? cfg.hold[key] : HOLD_FIELDS[key][4]);
  anim.grip = 0; // the pistol starts in the one-handed hold; the other hand comes up when a skill is ready
  anim.hold = { ...RIFLE_HOLD, rest: { ...PISTOL_REST, r: { x: hv('r1x'), z: hv('r1z'), e: hv('r1e') } }, r: { x: hv('rx'), z: hv('rz'), e: hv('re') }, l: { x: hv('lx'), z: hv('lz'), e: hv('le') } };
  const kin = buildKin(bones, cfg, key, hand, palm, anim.hold);
  group.userData = { kin, bodyKey: key, crouch0: ro.pose.style.crouch || 0, warrior: true, knight: true, rig: { armR: palm, hand }, blend, palm: { rest: palmRest, ready: palmReady, set: setPalm, last: -1 }, scale: k, meta: asset.meta, anim, bones, st: { phase: 0, t: -1, baseY: 0, y: 0, air: 0, vx: 0, vz: 0, spd: 0 } };
  if (look) dressRigged(group, look, teamColor, key);
  return group;
}


// ---- kinetic posing (rigkin.js): hand targets solved with IK, the back and shoulder helping, and the fingers
const _gm = new THREE.Matrix4(), _gb = new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)), _gt = new THREE.Matrix4().makeTranslation(0, -0.64, -0.07);
const _kv = new THREE.Vector3(), _kv2 = new THREE.Vector3(), _kq = new THREE.Quaternion(), _kq2 = new THREE.Quaternion(), _ke = new THREE.Euler(), _gp = new THREE.Vector3(), _gs = new THREE.Vector3(), _go = new THREE.Vector3(1, 1, 1);
/** What this body's saved numbers say about its arms and fingers: hand targets per state (from the IK numbers, or from the older hold numbers), the options and the finger bones. */
function buildKin(bones, cfg, key, hand, palm, hold) {
  const K = new Kinetic(bones, (out) => { hand.updateMatrix(); palm.updateMatrix(); out.copy(hand.matrix).multiply(palm.matrix).multiply(_gm.copy(_gt)).multiply(_gb); out.decompose(_gp, _kq, _gs); return out.compose(_gp, _kq, _go); });
  const fin = findFingers(bones);
  const ikR = cfg.ik && cfg.ik.r, ikRr = cfg.ready && cfg.ready.ik && cfg.ready.ik.r, ikL = cfg.ik && cfg.ik.l, ikLr = cfg.ready && cfg.ready.ik && cfg.ready.ik.l;
  const hv = (k) => (cfg.hold && cfg.hold[k] !== undefined ? cfg.hold[k] : HOLD_FIELDS[k][4]);
  const mk = (side, arm, o, fk, M) => { // { rel, Q, pole, M? }
    const sp = { rel: new THREE.Vector3(), Q: new THREE.Quaternion(), pole: new THREE.Vector3(), M: null, lock: false };
    if (o) { sp.rel.set(o.x, o.y, o.z); eulerDegToQ(o.rx || 0, o.ry || 0, o.rz || 0, sp.Q); if (o.ex !== undefined || o.ey !== undefined || o.ez !== undefined) sp.pole.set(o.ex || 0, o.ey || 0, o.ez || 0); else defaultPole(side, sp.pole); if (M && o.lk !== 0) { sp.lock = true; sp.M = matFrom(o); } }
    else { fkWrist(arm, fk[0], fk[1], fk[2], sp.rel, sp.Q); fkElbow(arm, fk[0], fk[1], sp.pole); poleFromElbow(sp.pole, sp.rel, side, sp.pole); }
    return sp;
  };
  const specs = {
    rest: { r: mk(-1, K.r, ikR, [hv('r1x'), hv('r1z'), hv('r1e')]), l: mk(1, K.l, ikL, [-0.1, 0.06, -0.12], false) },
    ready: { r: mk(-1, K.r, ikRr, [hv('rx'), hv('rz'), hv('re')]), l: mk(1, K.l, ikLr, [hv('lx'), hv('lz'), hv('le')], true) },
  };
  const o = cfg.kin || {};
  const opt = { torso: o.torso ?? KIN_FIELDS.torso[4], shrug: o.shrug ?? KIN_FIELDS.shrug[4], headKeep: o.head ?? KIN_FIELDS.head[4], limits: true };
  const fingers = { rest: { r: fingerNums(cfg, 'rest', 'r'), l: fingerNums(cfg, 'rest', 'l') }, ready: { r: fingerNums(cfg.ready, 'ready', 'r'), l: fingerNums(cfg.ready, 'ready', 'l') }, bias: FINGER_BIAS[key] || 0 };
  const foot = { rest: [cfg.ik && cfg.ik.fl, cfg.ik && cfg.ik.fr], ready: [cfg.ready && cfg.ready.ik && cfg.ready.ik.fl, cfg.ready && cfg.ready.ik && cfg.ready.ik.fr] };
  return { K, fin, specs, opt, rActive: !!(ikR || ikRr), lActive: !!(ikL || ikLr), fingers, foot, fn: { r: {}, l: {} }, lastK: -1, tmp: { r: { T: new THREE.Vector3(), Q: new THREE.Quaternion(), pole: new THREE.Vector3() }, l: { T: new THREE.Vector3(), Q: new THREE.Quaternion(), pole: new THREE.Vector3(), M: null } }, fkq: [0, 1, 2, 3].map(() => new THREE.Quaternion()) };
}
const lerpN = (a, b, k) => a + (b - a) * k;
/** Run after the animator and the aim tilt: place the arms by their hand targets, then pose the fingers. */
function applyKinetic(u) {
  const kn = u.kin, g = Math.round(Math.max(0, Math.min(1, u.anim.grip || 0)) * 200) / 200;
  if (kn.K.ok && (kn.rActive || kn.lActive)) {
    const { K, specs, opt, tmp } = kn, a = u.anim, kick = a.rc > 0.001 ? a.rc * fxNum('shoot', 'kick') * (1 - 0.35 * a.crK * fxNum('shoot', 'steady')) : 0;
    const sp = { r: null, l: null, lockLeft: false };
    const pick = (side, arm, h) => {
      const t = tmp[h], A = _kv.copy(arm.sh.position).add(arm.ua.position), r0 = specs.rest[h], r1 = specs.ready[h], k = h === 'r' ? g : g;
      t.T.copy(r0.rel).lerp(r1.rel, k); t.Q.copy(r0.Q).slerp(r1.Q, k); t.pole.copy(r0.pole).lerp(r1.pole, k);
      if (h === 'r' && kick) { _kq2.setFromAxisAngle(_kv2.set(1, 0, 0), -0.32 * kick); t.T.applyQuaternion(_kq2); t.Q.premultiply(_kq2); }
      t.T.add(A); t.pole.add(A); return t;
    };
    if (kn.rActive) sp.r = pick(-1, K.r, 'r');
    const wl = kn.lActive ? g : 0;
    if (wl > 0.001) { sp.l = pick(1, K.l, 'l'); const rd = specs.ready.l; if (rd.lock) { sp.lockLeft = true; sp.l.M = rd.M; } }
    if (wl > 0.001 && wl < 0.999) for (let i = 0; i < 4; i++) kn.fkq[i].copy([K.l.sh, K.l.ua, K.l.fa, K.l.ha][i].quaternion);
    K.frame(sp, opt);
    if (wl > 0.001 && wl < 0.999) { const L = [K.l.sh, K.l.ua, K.l.fa, K.l.ha]; for (let i = 0; i < 4; i++) L[i].quaternion.copy(kn.fkq[i]).slerp(L[i].quaternion, wl); }
  }
  if (kn.fin) {
    if (kn.lastK !== g) {
      kn.lastK = g; const f = kn.fingers;
      for (const h of ['r', 'l']) { const n = kn.fn[h]; for (const key of Object.keys(f.rest[h])) n[key] = lerpN(f.rest[h][key], f.ready[h][key], g); poseFingers(kn.fin[h], h === 'l' ? 1 : -1, n, f.bias); }
    }
  }
}
/** The foot offsets for the animator (left, right: metres), blended by how far the second hand is on the grip. */
export function footOffsets(u, out) { const f = u.kin && u.kin.foot; if (!f) return false; const g = u.anim.grip || 0; for (let i = 0; i < 2; i++) { const a = f.rest[i] || {}, b = f.ready[i] || a; out[i * 3] = lerpN(a.x || 0, b.x || 0, g); out[i * 3 + 1] = lerpN(a.y || 0, b.y || 0, g); out[i * 3 + 2] = lerpN(a.z || 0, b.z || 0, g); } return true; }

const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
/**
 * Pose the knight for this frame. `o`: { x, y, z, yaw, pitch, dead, crouch }. Speed, strafe and height above the ground come from how the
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
  if (o.speed !== undefined || o.side !== undefined) { // the editor's treadmill: run on the spot (speed < 0 backs up, side > 0 strafes to the character's left)
    const sp = o.speed || 0, sd = o.side || 0, fx0 = -Math.sin(yaw), fz0 = -Math.cos(yaw);
    s.vx = fx0 * sp - fz0 * sd; s.vz = fz0 * sp + fx0 * sd;
  }
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw); // Aim's forward on the floor
  const vf = s.vx * fx + s.vz * fz, vs = -(s.vx * fz - s.vz * fx); // vs: + = to the character's left
  const spd = Math.hypot(s.vx, s.vz);
  // height above the ground: the floor under the feet is where the vertical speed has been about zero
  // (given the real floor the game knows, a ramp climbed at a run is not a jump)
  if (o.floor !== undefined) s.baseY = o.floor;
  else if (Math.abs(s.vy || 0) < 0.4) s.baseY = damp(s.baseY, o.y ?? 0, 18, dt);
  s.air = Math.max(0, (o.y ?? 0) - s.baseY);
  s.mv = damp(s.mv || 0, spd > 0.6 && s.air < 0.08 ? Math.min(1, spd / (o.crouch ? 5.25 : 7)) : 0, 12, dt); // legs stop cycling in the air, like MMO
  const move = s.mv;
  s.sp = spd;
  s.phase += phaseRate(spd, s.cr || 0) * dt; // the foot cycle runs exactly as fast as the body goes (one step per step length), so a planted foot does not slide
  // crouching: the knees bend and the body sinks (RigStyle.crouch is the standing-crouch bend in radians), eased in and out
  s.cr = damp(s.cr || 0, o.crouch ? 1 : 0, 9 * fxNum('crouch', 'speed'), dt);
  u.anim.crK = s.cr;
  u.anim.style.crouch = (u.crouch0 || 0) + 0.95 * s.cr * fxNum('crouch', 'depth');
  applyState(u, u.anim.grip || 0);
  if (u.kin && u.kin.foot) footOffsets(u, u.anim.footOff);
  u.anim.gripForce = o.grip !== undefined ? o.grip : o.ready ? 1 : 0; // a skill is ready: the other hand comes up on the pistol (o.grip: an exact amount, for the first-person arms that blend with the viewmodel)
  const hurt = o.hurtAt !== undefined && o.hurtAt > -1e8 && time >= o.hurtAt ? time - o.hurtAt : -1; // seconds since the last hit on this body
  const recoil = o.recoilAt !== undefined && o.recoilAt > -1e8 ? Math.exp(-Math.max(0, time - o.recoilAt) * 14 * fxNum('shoot', 'settle')) * (time >= o.recoilAt ? 1 : 0) : 0; // 1 at the shot, then settles
  // the slope under the feet (rise over run along the way you go): only on the ground, only while moving; the editor can set one with o.slope
  const slopeT = o.slope !== undefined ? o.slope : s.air < 0.02 && spd > 1 ? Math.max(-0.8, Math.min(0.8, (s.vy || 0) / spd)) : 0;
  u.anim.update({ phase: s.phase, move, casting: false, time, dt, vf, vs, speed: spd, yaw, slope: slopeT, swing: -1, hand: 0, air: s.air, dead: !!o.dead, recoil, hurt, hurtFrom: o.hurtFrom ?? 1, hurtSide: o.hurtSide ?? 0 });
  if (clipsActive()) { // a clip in the slot this state calls for is laid over the procedural pose (per bone mask), before the aim tilt
    const cl = u.clipLayer || (u.clipLayer = new ClipLayer(u.anim, u.bodyKey, u.scale || 1));
    cl.update({ vf, vs, spd, crouch: s.cr > 0.5, air: s.air, ready: !!o.ready, yawRate: u.anim.face.yr, dead: !!o.dead, hurtAge: hurt, hurtFrom: o.hurtFrom ?? 1 }, dt);
    cl.apply();
  }
  // aim up and down: lean the chest and head (the rig holds the arms on the rifle)
  const pit = Math.max(-0.8, Math.min(0.8, o.pitch || 0));
  if (pit) tilt(u.anim, u.bones, 'chest', -pit * 0.55); 
  if (pit) tilt(u.anim, u.bones, 'head', -pit * 0.25);
  if (u.kin) applyKinetic(u);
}
/** Blend the one-handed and the two-handed numbers (body parts and pistol place) by how far the other hand is on the grip. */
function applyState(u, g) {
  const k = Math.round(Math.max(0, Math.min(1, g)) * 200) / 200;
  const pl = u.palm;
  if (pl && pl.last !== k) { pl.last = k; pl.set(pl.rest.map((v, i) => v + (pl.ready[i] - v) * k)); }
  const bl = u.blend; if (!bl || bl.last === k) return; bl.last = k;
  const an = u.anim, L = (a, b) => a + (b - a) * k;
  for (const n of bl.names) {
    const i = bl.idx[n], a = bl.rest[n], b = bl.ready[n];
    an.adj[i * 3] = L(a.rx, b.rx); an.adj[i * 3 + 1] = L(a.ry, b.ry); an.adj[i * 3 + 2] = L(a.rz, b.rz);
    an.off[i * 3] = L(a.px, b.px); an.off[i * 3 + 1] = L(a.py, b.py); an.off[i * 3 + 2] = L(a.pz, b.pz); an.twist[i] = L(a.tw, b.tw);
    u.bones[n].scale.copy(bl.base[n]).multiplyScalar(L(a.size, b.size));
  }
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
