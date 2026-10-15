// The kinetic editing maths shared by the model editor's third person and first person views: baking a hand target from the older hold numbers, moving and turning a
// hand (or the pistol that rides in it) and the elbow hint, foot targets, bending the back by pulling the head or chest, and curling a finger by dragging its tip.
// It reads and writes plain numbers (rigfx.js IK_FIELDS, FINGER_FIELDS); drawing and mouse handling stay in boxeditor.js / fpedit.js.
import * as THREE from 'three';
import { IK_FIELDS, FOOT_FIELDS, FINGER_FIELDS, FINGER_DEFAULT, fingerNums, KIN_FIELDS } from './rigfx.js';
import { poseFingers, FINGER_KEYS, matFrom, numsFrom, eulerDegToQ, defaultPole } from './rigkin.js';

const RAD = Math.PI / 180, D = 180 / Math.PI;
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const clampF = (f, v) => Math.min(f[2], Math.max(f[1], v));
export const IK_HANDS = { hand_r: 'r', hand_l: 'l' };
export const POLE_ITEMS = { pole_r: 'r', pole_l: 'l' };
export const FOOT_ITEMS = { foot_r: 'fr', foot_l: 'fl' };
export const BODY_ITEMS = { head: 'head', chest: 'chest' };
export const KIN_ITEMS = ['hand_r', 'hand_l', 'pole_r', 'pole_l', 'gunmove', 'foot_r', 'foot_l', 'head', 'chest'];
export const KIN_LABEL = { hand_r: 'Right hand (IK)', hand_l: 'Left hand (IK)', pole_r: 'Right elbow hint', pole_l: 'Left elbow hint', gunmove: 'Pistol and hand (IK)', foot_r: 'Right foot (IK)', foot_l: 'Left foot (IK)', head: 'Head (bends the back)', chest: 'Chest (bends the back)' };

/** @param {{ anim: object, bucket: (mk: boolean) => object, getKn: () => THREE.Group, ready: () => boolean, onEdit: (final?: boolean) => void }} o */
export function makeKinEdit(o) {
  const { anim, bucket, getKn, ready, onEdit } = o;
  const st = (mk) => (mk ? (bucket(true).ik ||= {}) : bucket(false).ik || {});
  const kin = () => { const kn = getKn(); return kn && kn.userData.kin; };
  const side = (h) => (h === 'l' ? 1 : -1);
  const get = (h) => st(false)[h] || null;
  const state = () => (ready() ? 'ready' : 'rest');

  /** World frame helpers: the chest's frame before the back's own help (that is the frame the saved numbers live in). */
  function chestFrame() {
    const kn = getKn(), k = kin(), b = kn.userData.bones.chest; kn.updateWorldMatrix(true, true);
    const q = b.getWorldQuaternion(new THREE.Quaternion()), s = kn.userData.scale || 1; if (k && k.K.dq) q.multiply(k.K.dq);
    return { q, s, inv: q.clone().invert() };
  }
  /** A world-space move (metres) as a move in the chest frame, in the saved numbers' own units. */
  function toChest(dw) { const f = chestFrame(); return dw.clone().applyQuaternion(f.inv).multiplyScalar(1 / f.s); }
  const axisToChest = (a) => a.clone().applyQuaternion(chestFrame().inv).normalize();
  const anchor = (h) => { const K = kin().K, arm = h === 'r' ? K.r : K.l; return arm.anchor(new THREE.Vector3()); };

  /** Make sure this hand (and in the skill-ready hold, both hands, with the support hand riding on the pistol) has numbers: they are the pose the older arm numbers give, so nothing moves. */
  function bake(h) {
    const k = kin(); if (!k) return false; const rd = ready(), store = st(true);
    const sp = k.specs[state()]; const mkNums = (spec) => { const q = spec.Q, e = new THREE.Euler().setFromQuaternion(q, 'XYZ'); return { x: r4(spec.rel.x), y: r4(spec.rel.y), z: r4(spec.rel.z), rx: Math.round(e.x * D * 10) / 10, ry: Math.round(e.y * D * 10) / 10, rz: Math.round(e.z * D * 10) / 10, ex: r4(spec.pole.x), ey: r4(spec.pole.y), ez: r4(spec.pole.z) }; };
    const needR = !store.r, needL = rd && !store.l && (h === 'l' || needR);
    if (needR && (h === 'r' || rd)) store.r = mkNums(sp.r);
    if (rd && (needL || (h === 'l' && !store.l))) {
      // the support hand sits on the pistol: its numbers are in the pistol's frame
      const K = k.K, Ar = anchor('r'), Al = anchor('l'), W = new THREE.Matrix4().compose(Ar.clone().add(sp.r.rel), sp.r.Q, new THREE.Vector3(1, 1, 1)), G = new THREE.Matrix4(); K.gunFrame(G);
      const Lm = new THREE.Matrix4().compose(Al.clone().add(sp.l.rel), sp.l.Q, new THREE.Vector3(1, 1, 1));
      const M = new THREE.Matrix4().copy(W).multiply(G).invert().multiply(Lm); const n = numsFrom(M);
      const pole = sp.l.pole; store.l = { ...n, ex: r4(pole.x), ey: r4(pole.y), ez: r4(pole.z) };
    } else if (!rd && h === 'l' && !store.l) store.l = mkNums(sp.l), store.l.lk = 0;
    return true;
  }
  const put = (h, key, v) => { const f = IK_FIELDS[key], o2 = st(true)[h]; if (!o2 || !f) return; o2[key] = key === 'rx' || key === 'ry' || key === 'rz' ? Math.round(clampF(f, v) * 10) / 10 : r4(clampF(f, v)); };
  const frozen = (h) => !!(get(h) && h === 'l' && get('l').lk !== 0 && ready());

  /** Move the hand's target by a world-space step. The support hand rides on the pistol (its numbers are in the pistol's frame): then only the right hand's numbers move and it follows. */
  function moveHand(h, dw) {
    if (!bake(h)) return; const d = toChest(dw), o2 = get(h); if (!o2) return;
    if (frozen(h)) { // the support hand on the pistol: move it in the pistol's own frame
      const k = kin(), G = new THREE.Matrix4(); k.K.gunFrame(G); const qg = new THREE.Quaternion().setFromRotationMatrix(G), qr = k.K.r.wq.clone().multiply(qg);
      const dl = d.clone().applyQuaternion(k.K.dq.clone().invert()).applyQuaternion(qr.invert()); // post-assist chest frame → pistol frame
      put('l', 'x', o2.x + dl.x); put('l', 'y', o2.y + dl.y); put('l', 'z', o2.z + dl.z); return;
    }
    put(h, 'x', o2.x + d.x); put(h, 'y', o2.y + d.y); put(h, 'z', o2.z + d.z);
  }
  /** Turn the hand about a world axis (the wrist stays where it is). */
  function turnHand(h, axisW, ang) {
    if (!bake(h)) return; const o2 = get(h); if (!o2) return;
    if (frozen(h)) { const k = kin(), G = new THREE.Matrix4(); k.K.gunFrame(G); const qg = new THREE.Quaternion().setFromRotationMatrix(G), qr = k.K.r.wq.clone().multiply(qg), a = axisToChest(axisW).applyQuaternion(k.K.dq.clone().invert()).applyQuaternion(qr.clone().invert());
      const q = eulerDegToQ(o2.rx || 0, o2.ry || 0, o2.rz || 0, new THREE.Quaternion()).premultiply(new THREE.Quaternion().setFromAxisAngle(a, ang)); const e = new THREE.Euler().setFromQuaternion(q, 'XYZ'); put('l', 'rx', e.x * D); put('l', 'ry', e.y * D); put('l', 'rz', e.z * D); return; }
    const q = eulerDegToQ(o2.rx || 0, o2.ry || 0, o2.rz || 0, new THREE.Quaternion()).premultiply(new THREE.Quaternion().setFromAxisAngle(axisToChest(axisW), ang)), e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
    put(h, 'rx', e.x * D); put(h, 'ry', e.y * D); put(h, 'rz', e.z * D);
  }
  /** Move the pistol with the hand that holds it (the support hand follows by itself while it is locked to the pistol). */
  function moveGun(dw) { moveHand('r', dw); }
  /** Turn the pistol about its grip: the wrist swings round the grip point so the pistol stays where it is. */
  function turnGun(axisW, ang) {
    if (!bake('r')) return; const k = kin(), o2 = get('r'); if (!o2) return;
    const a = axisToChest(axisW), R = new THREE.Quaternion().setFromAxisAngle(a, ang), G = new THREE.Matrix4(); k.K.gunFrame(G);
    const P = new THREE.Vector3().setFromMatrixPosition(G).applyQuaternion(k.K.r.wq).add(k.K.r.wrist); // the pistol's origin, chest frame (post assist)
    const Wp = k.K.r.wrist.clone(), W2 = P.clone().add(Wp.sub(P).applyQuaternion(R)), dW = W2.sub(k.K.r.wrist).applyQuaternion(k.K.dq);
    put('r', 'x', o2.x + dW.x); put('r', 'y', o2.y + dW.y); put('r', 'z', o2.z + dW.z);
    const q = eulerDegToQ(o2.rx || 0, o2.ry || 0, o2.rz || 0, new THREE.Quaternion()).premultiply(R), e = new THREE.Euler().setFromQuaternion(q, 'XYZ'); put('r', 'rx', e.x * D); put('r', 'ry', e.y * D); put('r', 'rz', e.z * D);
  }
  /** Where the elbow hint is, in the world, and a move of it. */
  function movePole(h, dw) {
    if (!bake(h)) return; const o2 = get(h), d = toChest(dw); if (!o2) return;
    const cur = { x: o2.ex ?? 0, y: o2.ey ?? 0, z: o2.ez ?? 0 };
    if (o2.ex === undefined && o2.ey === undefined && o2.ez === undefined) { const p = defaultPole(side(h), new THREE.Vector3()); cur.x = p.x; cur.y = p.y; cur.z = p.z; }
    put(h, 'ex', cur.x + d.x); put(h, 'ey', cur.y + d.y); put(h, 'ez', cur.z + d.z);
  }
  function footMove(f, dw) {
    const d = toChest(dw), s = st(true), o2 = (s[f] ||= {}); for (const [k, v] of [['x', d.x], ['y', d.y], ['z', d.z]]) { const fld = FOOT_FIELDS[k]; o2[k] = r4(clampF(fld, (o2[k] || 0) + v)); }
  }
  /** Pulling the head or the chest bends the back: the move is spread over the lower back and the chest (lean forward / back and sideways). */
  function bendBody(which, dw) {
    const d = toChest(dw), b = (bucket(true).bones ||= {}); const lever = which === 'head' ? 0.5 : 0.3;
    const add = (n, k, v) => { const o2 = (b[n] ||= {}); const f = { rx: [-90, 90], rz: [-90, 90], ry: [-90, 90] }[k]; o2[k] = Math.round(Math.min(f[1], Math.max(f[0], (o2[k] || 0) + v)) * 10) / 10; };
    const lean = Math.atan2(d.z, lever) * D, roll = Math.atan2(-d.x, lever) * D; // forward move leans forward (positive turn about X leans forward in this rig)
    add('spine', 'rx', lean * 0.4); add('chest', 'rx', lean * 0.6); add('spine', 'rz', roll * 0.4); add('chest', 'rz', roll * 0.6);
    if (which === 'head') { add('neck', 'rx', -lean * 0.15); add('head', 'rx', -lean * 0.25); add('neck', 'rz', -roll * 0.15); add('head', 'rz', -roll * 0.25); } // the head keeps looking
  }
  const reset = (item) => {
    const s = st(true); const ok = (n) => { delete s[n]; };
    if (item === 'r' || item === 'l' || item === 'fr' || item === 'fl') ok(item);
    if (item === 'r' && ready()) ok('l'); // the support hand was baked with it
    if (!Object.keys(s).length) delete bucket(true).ik;
  };
  const clearIk = () => { delete bucket(true).ik; };
  const isIk = (h) => !!get(h);
  /** The pistol-lock of the support hand (skill ready): on keeps it on the pistol, off lets it hang on the body. Converts the numbers so the hand does not move. */
  function setLock(on) {
    if (!bake('l')) return; const o2 = get('l'); if (!o2 || !ready()) return; const lk = o2.lk !== 0; if (lk === !!on) return;
    const k = kin(), K = k.K, G = new THREE.Matrix4(); K.gunFrame(G);
    const Ar = anchor('r'), r0 = get('r'), Wm = new THREE.Matrix4().compose(Ar.clone().add(new THREE.Vector3(r0.x, r0.y, r0.z)), eulerDegToQ(r0.rx || 0, r0.ry || 0, r0.rz || 0, new THREE.Quaternion()), new THREE.Vector3(1, 1, 1)).multiply(G);
    const Al = anchor('l'); let n;
    if (on) { const Lm = new THREE.Matrix4().compose(Al.clone().add(new THREE.Vector3(o2.x, o2.y, o2.z)), eulerDegToQ(o2.rx || 0, o2.ry || 0, o2.rz || 0, new THREE.Quaternion()), new THREE.Vector3(1, 1, 1)); n = numsFrom(Wm.clone().invert().multiply(Lm)); delete o2.lk; }
    else { const Lm = Wm.clone().multiply(matFrom(o2)); const q = new THREE.Quaternion(), p = new THREE.Vector3(); Lm.decompose(p, q, new THREE.Vector3()); p.sub(Al); const e = new THREE.Euler().setFromQuaternion(q, 'XYZ'); n = { x: p.x, y: p.y, z: p.z, rx: e.x * D, ry: e.y * D, rz: e.z * D }; o2.lk = 0; }
    for (const [key, v] of Object.entries(n)) put('l', key, v);
    if (!on) o2.lk = 0;
  }
  return { st, get, bake, moveHand, turnHand, moveGun, turnGun, movePole, footMove, bendBody, reset, clearIk, isIk, setLock, frozen, toChest, chestFrame };
}

// ------------------------------------------------------------------ fingers
/** Finger numbers of one hand ('r' / 'l') in a state, defaults filled in. */
export function makeFingerEdit({ bucket, getKn, ready, onEdit }) {
  const store = (mk) => (mk ? (bucket(true).fingers ||= {}) : bucket(false).fingers || {});
  const state = () => (ready() ? 'ready' : 'rest');
  const nums = (h) => fingerNums({ fingers: store(false) }, state(), h);
  const set = (h, key, v, final) => { const f = FINGER_FIELDS[key]; if (!f) return; const s = store(true); (s[h] ||= {})[key] = Math.round(Math.min(f[2], Math.max(f[1], v)) * 100) / 100; onEdit(final); };
  const setAll = (h, n, final) => { const s = store(true); s[h] = {}; for (const key of Object.keys(FINGER_FIELDS)) if (n[key] !== undefined) s[h][key] = Math.round(Math.min(FINGER_FIELDS[key][2], Math.max(FINGER_FIELDS[key][1], n[key])) * 100) / 100; onEdit(final); };
  const reset = (h, final = true) => { const s = store(true); delete s[h]; if (!Object.keys(s).length) delete bucket(true).fingers; onEdit(final); };
  /** The other hand gets the same numbers (the sign of the curls is already mirrored by the rig). */
  const mirror = (from, final = true) => { const n = nums(from), to = from === 'r' ? 'l' : 'r'; setAll(to, n, final); };
  /** Where a finger's tip is for a curl, as a world point: the finger chain turned by those numbers, from the hand bone's current pose. */
  function tipAt(h, name, n, out) {
    const kn = getKn(), u = kn.userData, fin = u.kin && u.kin.fin; if (!fin || !fin[h] || !fin[h][name]) return null;
    const bs = fin[h][name], b0 = bs[0], handBone = u.bones['hand_' + h]; kn.updateWorldMatrix(true, true);
    const save = bs.map((b) => b.quaternion.clone()), keep = fin[h];
    const pose = { ...(n || nums(h)) }; poseFingers({ ...keep, [name]: bs }, h === 'l' ? 1 : -1, pose, u.kin.fingers.bias);
    handBone.updateWorldMatrix(true, false); let m = handBone.matrixWorld.clone(); const t = new THREE.Matrix4();
    for (const b of bs) { b.updateMatrix(); m.multiply(b.matrix); }
    out.setFromMatrixPosition(m); void b0;
    // the tip is a little beyond the last joint, along the finger
    const dir = new THREE.Vector3(0, -1, 0).transformDirection(m); out.addScaledVector(dir, 0.03 * (u.scale || 1)); void t;
    bs.forEach((b, i) => b.quaternion.copy(save[i])); return out;
  }
  const keyOf = { index: 'i', middle: 'm', ring: 'r', pinky: 'p' };
  /** Curl a finger so its tip follows the pointer: the curl whose tip lands nearest the pointer on screen. `project(world) -> [x, y]` in pixels. */
  function dragTip(h, name, pointer, project, final) {
    const n = nums(h), tmp = new THREE.Vector3(); let best = null, bd = Infinity;
    const cand = name === 'thumb' ? [] : null;
    if (name === 'thumb') { for (let c = -0.6; c <= 1.5001; c += 0.1) for (let o = -1; o <= 1.0001; o += 0.25) { const m = { ...n, t: c, o }; if (!tipAt(h, name, m, tmp)) return; const p = project(tmp), d = Math.hypot(p[0] - pointer[0], p[1] - pointer[1]); if (d < bd) { bd = d; best = { t: c, o }; } } if (best) { set(h, 't', best.t); set(h, 'o', best.o, final); } return; }
    void cand; const key = keyOf[name]; if (!key) return;
    for (let c = -0.8; c <= 1.6001; c += 0.05) { const m = { ...n, [key]: c }; if (!tipAt(h, name, m, tmp)) return; const p = project(tmp), d = Math.hypot(p[0] - pointer[0], p[1] - pointer[1]); if (d < bd) { bd = d; best = c; } }
    if (best !== null) set(h, key, best, final);
  }
  return { store, nums, set, setAll, reset, mirror, tipAt, dragTip };
}
export { FINGER_FIELDS, FINGER_DEFAULT, KIN_FIELDS, FINGER_KEYS };

import { GRIP_PRESETS } from './rigkin.js';
/** The finger controls (used by the third and first person editors): which hand, a grip preset, mirror, reset, and a slider for each curl, the thumb, the spread. `state.hand` is 'r' or 'l'. */
export function fingerPanel(el, fing, state, onEdit, rebuild) {
  const box = el('div'); box.style.cssText = 'display:flex;flex-direction:column;gap:4px';
  const row = (...c) => { const d = el('div', 'mw2-row'); d.append(...c); box.appendChild(d); return d; };
  const sl = (f, get, set) => { const w = el('label', 'dchk'); w.title = f[4]; const r = el('input'); r.type = 'range'; r.min = f[1]; r.max = f[2]; r.step = f[3]; r.value = get(); r.style.width = '110px'; const n = el('small', 'dim', Number(get()).toFixed(2)); r.oninput = () => { set(Number(r.value)); n.textContent = Number(r.value).toFixed(2); }; r.onchange = () => onEdit(true); w.append(f[0] + ' ', r, n); return w; };
  const hand = el('select'); hand.title = 'Which hand'; for (const [v, l] of [['r', 'Right hand fingers'], ['l', 'Left hand fingers']]) hand.appendChild(new Option(l, v)); hand.value = state.hand; hand.onchange = () => { state.hand = hand.value; rebuild(); };
  const pre = el('select'); pre.title = 'A grip to start from (it replaces this hand’s finger numbers)'; pre.appendChild(new Option('Grip preset…', '')); for (const [id, [label]] of Object.entries(GRIP_PRESETS)) pre.appendChild(new Option(label, id));
  pre.onchange = () => { if (pre.value) { fing.setAll(state.hand, GRIP_PRESETS[pre.value][1], true); rebuild(); } };
  const mir = el('button', 'dsmall', '⇋ Mirror to the other hand'); mir.title = 'Gives the other hand these finger numbers'; mir.onclick = () => { fing.mirror(state.hand, true); rebuild(); };
  const frs = el('button', 'dsmall', '↺ Reset fingers'); frs.title = 'Puts this hand’s fingers back to the standard grip for this hold'; frs.onclick = () => { fing.reset(state.hand, true); rebuild(); };
  row(el('b', 'bxlab', 'Fingers'), hand, pre, mir, frs);
  const grid = row(); for (const [k, f] of Object.entries(FINGER_FIELDS)) grid.appendChild(sl(f, () => fing.nums(state.hand)[k], (v) => fing.set(state.hand, k, v, false)));
  return box;
}
