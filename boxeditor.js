// The box editor (MMO's Models page): a box round every part of the soldier, click one to pick it, hold the arrows to move / turn / twist
// it, drag it, pull a corner to resize, click a white joint dot to turn a limb about that joint. Edits go into `anim` (bones / hold).
import * as THREE from 'three';
import { BONE_LABEL, BONE_FIELDS, HOLD_FIELDS, BONE_GROUPS, GUN_FIELDS, GRIP_FIELDS } from '/rigfx.js';
import { buildKnight } from '/knight.js';
import { makeKinEdit, makeFingerEdit, fingerPanel, KIN_ITEMS, KIN_LABEL, IK_HANDS, POLE_ITEMS, FOOT_ITEMS, BODY_ITEMS } from '/kinedit.js';
import { FINGER_FIELDS, FINGER_DEFAULT, IK_FIELDS, KIN_FIELDS } from '/rigfx.js';
import { GRIP_PRESETS, FINGER_KEYS } from '/rigkin.js';

const JOINT_LIMITS = [
  [/^forearm_/, { rx: [-150, 5], ry: [-10, 10], rz: [-10, 10], tw: [-85, 85] }],
  [/^hand_/, { rx: [-80, 80], ry: [-20, 20], rz: [-35, 35], tw: [-90, 90] }],
  [/^upperarm_/, { rx: [-90, 65], tw: [-90, 90] }],
  [/^shoulder_/, { rx: [-25, 25], ry: [-25, 25], rz: [-25, 25], tw: [-20, 20] }],
  [/^shin_/, { rx: [-5, 90], ry: [-8, 8], rz: [-8, 8], tw: [-30, 30] }],
  [/^thigh_/, { rx: [-90, 30], ry: [-45, 45], rz: [-50, 40], tw: [-45, 45] }],
  [/^foot_/, { rx: [-45, 55], ry: [-25, 25], rz: [-25, 25], tw: [-20, 20] }],
  [/^(spine|chest)$/, { rx: [-35, 35], ry: [-40, 40], rz: [-30, 30], tw: [-30, 30] }],
  [/^neck$/, { rx: [-40, 40], ry: [-70, 70], rz: [-30, 30], tw: [-30, 30] }],
  [/^head$/, { rx: [-40, 50], ry: [-80, 80], rz: [-35, 35], tw: [-30, 30] }],
];
const jointLimit = (bone, key) => (JOINT_LIMITS.find(([re]) => re.test(bone)) || [])[1]?.[key] || null;
const BONES = BONE_GROUPS.flatMap(([, l]) => l);

const restBoxes = {}; // look → { bone name → Box3 in the bone's own space }, measured once on an unedited body
function measure(key) {
  if (restBoxes[key]) return restBoxes[key];
  const kn = buildKnight(0x25437d, {}, key); if (!kn) return null;
  kn.updateWorldMatrix(true, true);
  const out = {}; const v = new THREE.Vector3();
  kn.traverse((m) => {
    if (!m.isSkinnedMesh) return;
    const si = m.geometry.getAttribute('skinIndex'), sw = m.geometry.getAttribute('skinWeight'), n = m.geometry.getAttribute('position').count;
    const inv = [];
    for (let i = 0; i < n; i++) {
      let k = 0; for (let j = 1; j < 4; j++) if (sw.getComponent(i, j) > sw.getComponent(i, k)) k = j;
      if (sw.getComponent(i, k) < 0.5) continue;
      const idx = si.getComponent(i, k), bone = m.skeleton.bones[idx];
      const own = bone && /^(thumb|index|middle|ring|pinky)_\d_([lr])$/.exec(bone.name), bname = own ? 'hand_' + own[2] : bone && bone.name;
      if (!bone || !BONES.includes(bname)) continue;
      const mi = (inv[idx] ||= new THREE.Matrix4().copy(bone.matrixWorld).invert());
      m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld).applyMatrix4(mi);
      (out[bname] ||= new THREE.Box3()).expandByPoint(v);
    }
  });
  return (restBoxes[key] = out);
}

const GUN_ITEMS = { pistol: 'Pistol in the hand', grip: 'Grip (this body)', flash: 'Muzzle flash point' };
export function makeBoxEditor({ stage, anim, root = anim, onEdit, el, key = 'urban', ready = () => false, state = () => 'rest' }) {
  const raycaster = new THREE.Raycaster();
  const st = { on: true, ik: true, axes: 'screen', speed: 1, sel: null, mode: 'turn', limits: true, kn: null, holders: [], objs: [], gizmo: null, gpick: [], gkey: '', active: null };
  const panel = el('div', 'bxpanel'); const arrows = el('div', 'bxarrows'); const bar = el('div', 'dmapbar');
  // what a picked item's numbers are stored in: a body part (this body's `bones`), the pistol (shared by all bodies), the grip offset (this body) or the flash point (in the pistol's numbers)
  // each state (the one-handed hold, the skill-ready two-handed hold) keeps its own body-part, grip and pistol numbers: an edit goes to the state being edited and to no other
  const bucket = (mk) => (state() === 'ready' ? (mk ? (anim.ready ||= {}) : anim.ready || {}) : anim);
  const gunB = (mk) => { const n = state() === 'ready' ? 'gunReady' : 'gun'; return mk ? (root[n] ||= {}) : root[n] || {}; };
  const spec = (sel) => (sel === 'pistol' ? { tbl: GUN_FIELDS, map: { tw: 'rz' }, st: gunB }
    : sel === 'grip' ? { tbl: GRIP_FIELDS, map: { tw: 'rz' }, st: (mk) => (mk ? (bucket(true).grip ||= {}) : bucket(false).grip || {}) }
      : sel === 'flash' ? { tbl: GUN_FIELDS, map: { px: 'fx', py: 'fy', pz: 'fz' }, st: gunB }
        : { tbl: BONE_FIELDS, map: {}, st: (mk) => (mk ? ((bucket(true).bones ||= {})[sel] ||= {}) : bucket(false).bones?.[sel] || {}) });
  const isGun = (sel) => !!GUN_ITEMS[sel];
  const kin = makeKinEdit({ anim, bucket, getKn: () => st.kn, ready, onEdit: (f) => onEdit(f) });
  const fing = makeFingerEdit({ bucket, getKn: () => st.kn, ready, onEdit: (f) => { setTimeout(readout, 0); onEdit(f); } });
  /** In IK mode the hands, feet, head, chest, the elbow hints and the pistol-and-hand handle are IK handles: moving them solves the limbs. */
  const isKin = (sel) => !!sel && (sel === 'gunmove' || sel in POLE_ITEMS || (st.ik && (sel in IK_HANDS || sel in FOOT_ITEMS || sel in BODY_ITEMS)));
  const isFingerItem = (sel) => typeof sel === 'string' && /^(thumb|index|middle|ring|pinky)_[rl]$/.test(sel);
  const get = (bone, key) => { const sp = spec(bone), k = sp.map[key] || key, f = sp.tbl[k]; if (!f) return key === 'size' ? 1 : 0; const v = sp.st(false)[k]; return v !== undefined ? v : f[4]; };
  const put = (bone, key, v, final) => {
    setTimeout(readout, 0);
    const sp = spec(bone), k = sp.map[key] || key, f = sp.tbl[k]; if (!f) return;
    const lim = st.limits && !isGun(bone) ? jointLimit(bone, key) : null; if (lim) v = Math.min(lim[1], Math.max(lim[0], v));
    v = Math.min(f[2], Math.max(f[1], v));
    sp.st(true)[k] = Math.round(v * 10000) / 10000; onEdit(final);
  };
  const hget = (k) => anim.hold?.[k] ?? HOLD_FIELDS[k][4];
  const hput = (k, v, final) => { setTimeout(readout, 0); const f = HOLD_FIELDS[k]; (anim.hold ||= {})[k] = Math.round(Math.min(f[2], Math.max(f[1], v)) * 100) / 100; onEdit(final); };
  /** Moves the gun hold: both hands (rx rz re lx lz le) while a skill is ready, the right hand alone (r1x r1z r1e) otherwise. */
  const holdNudge = (dir, d) => {
    if (ready()) {
      if (dir === 'up') { hput('rx', hget('rx') + d); hput('lx', hget('lx') + d); } else if (dir === 'down') { hput('rx', hget('rx') - d); hput('lx', hget('lx') - d); }
      else if (dir === 'right') { hput('rz', hget('rz') + d); hput('lz', hget('lz') - d); } else if (dir === 'left') { hput('rz', hget('rz') - d); hput('lz', hget('lz') + d); }
      else if (dir === 'in') { hput('re', hget('re') + d); hput('le', hget('le') + d); } else if (dir === 'out') { hput('re', hget('re') - d); hput('le', hget('le') - d); }
    } else if (dir === 'up') hput('r1x', hget('r1x') + d); else if (dir === 'down') hput('r1x', hget('r1x') - d);
    else if (dir === 'right') hput('r1z', hget('r1z') + d); else if (dir === 'left') hput('r1z', hget('r1z') - d);
    else if (dir === 'in') hput('r1e', hget('r1e') + d); else if (dir === 'out') hput('r1e', hget('r1e') - d);
  };
  const deg = (v) => Math.round(v * 10) / 10;
  const rd = el('small', 'dim bxread');
  /** A line with the picked part's numbers and their human limits. */
  const readout = () => {
    const sel = st.sel; if (!sel) { rd.textContent = ''; return; }
    if (isKin(sel) && ((sel in FOOT_ITEMS) || (sel in BODY_ITEMS))) { rd.textContent = KIN_LABEL[sel] + ': drag it, or use the arrows; the legs and back follow.'; return; }
    if (isFingerItem(sel)) { const h = sel.slice(-1), n = fing.nums(h); rd.textContent = `${h === 'r' ? 'Right' : 'Left'} hand fingers: ` + Object.keys(FINGER_FIELDS).map((k) => `${k} ${n[k].toFixed(2)}`).join('  '); return; }
    if (isKin(sel) && !(sel in FOOT_ITEMS) && !(sel in BODY_ITEMS)) { const h = sel === 'gunmove' ? 'r' : sel.slice(-1), o = kin.get(h); rd.textContent = o ? `${KIN_LABEL[sel]}: ` + Object.keys(IK_FIELDS).filter((k) => o[k] !== undefined).map((k) => `${k} ${k[0] === 'r' ? o[k].toFixed(0) + '°' : o[k].toFixed(3)}`).join('  ') + (o.lk === 0 ? '  (free of the pistol)' : '') : `${KIN_LABEL[sel]}: still driven by the older arm numbers (move it to turn it into a target)`; return; }
    if (isGun(sel)) { const sp = spec(sel); rd.textContent = Object.entries(sp.tbl).filter(([k]) => (sel === 'flash' ? k[0] === 'f' : sel === 'pistol' ? k[0] !== 'f' && k[0] !== 'v' : true)).map(([k, f]) => `${k} ${(sp.st(false)[k] ?? f[4]).toFixed(3)}`).join('  '); return; }
    if (sel === 'weapon') { const ks = ready() ? ['rx', 'rz', 're', 'lx', 'lz', 'le'] : ['r1x', 'r1z', 'r1e']; rd.textContent = (ready() ? 'Two hands: ' : 'One hand: ') + ks.map((k) => `${k} ${hget(k).toFixed(2)}`).join('  '); return; }
    const parts = [];
    for (const [k, n] of [['rx', 'bend'], ['ry', 'turn'], ['rz', 'tilt'], ['tw', 'twist']]) { const l = st.limits ? jointLimit(sel, k) : null; parts.push(`${n} ${deg(get(sel, k))}°${l ? ` [${l[0]}..${l[1]}]` : ''}`); }
    rd.textContent = parts.join('  ·  ');
  };
  const sgn = () => (Math.cos(stage.controls.getAzimuthalAngle()) >= 0 ? 1 : -1);

  // ------------------------------------------------ the boxes on the model
  function clear() { for (const h of st.holders) h.removeFromParent(); st.holders = []; st.objs = []; if (st.gizmo) { st.gizmo.removeFromParent(); st.gizmo = null; } st.gkey = ''; }
  function attach(kn) {
    clear(); st.kn = kn; if (!kn || !st.on) return;
    const boxes = measure(key); if (!boxes) return;
    const bones = kn.userData.bones; const selBone = st.sel && st.sel !== 'weapon' && !isGun(st.sel) && !isKin(st.sel) && !isFingerItem(st.sel) ? st.sel : null; const selGun = isGun(st.sel) ? st.sel : null;
    for (const name of BONES) {
      const host = bones[name], box = boxes[name]; if (!host || !box || box.isEmpty() || (selBone && selBone !== name) || selGun) continue;
      const on = selBone === name; const size = box.getSize(new THREE.Vector3()).max(new THREE.Vector3(0.04, 0.04, 0.04));
      const g = new THREE.Group(); g.name = 'pbox:' + name; g.position.copy(box.getCenter(new THREE.Vector3())); g.scale.copy(size);
      const color = on ? 0xffd24a : 0x8fd0ff;
      const face = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: selBone ? 0 : 0.04, color, depthWrite: false, depthTest: false }));
      face.userData = { role: 'face', bone: name }; face.renderOrder = 998;
      const lines = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: on ? 0.6 : 0.7 }));
      lines.renderOrder = 999; g.add(face, lines); st.objs.push(face);
      if (on) for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) {
        const h = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffd24a, depthTest: false }));
        h.position.set(x, y, z); h.scale.set(0.07 / size.x, 0.07 / size.y, 0.07 / size.z); h.renderOrder = 1000; h.userData = { role: 'corner', bone: name }; g.add(h); st.objs.push(h);
      }
      host.add(g); st.holders.push(g);
    }
    const pistol = kn.userData.pistol, palm = kn.userData.rig?.armR;
    if (pistol && !selBone) { // the pistol itself: a box round it, a dot at the grip and one at the muzzle flash point
      const on = selGun === 'pistol'; const color = on ? 0xffd24a : 0xffb347;
      const g = new THREE.Group(); g.name = 'pbox:pistol'; g.position.set(0, 0.015, -0.055); g.scale.set(0.07, 0.17, 0.3);
      const face = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: selGun ? 0 : 0.05, color, depthWrite: false, depthTest: false })); face.userData = { role: 'face', bone: 'pistol' }; face.renderOrder = 998;
      const lines = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.8 })); lines.renderOrder = 999;
      g.add(face, lines); st.objs.push(face);
      if (on) for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) { const h = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffd24a, depthTest: false })); h.position.set(x, y, z); h.scale.set(0.05 / 0.07, 0.05 / 0.17, 0.05 / 0.3); h.renderOrder = 1000; h.userData = { role: 'corner', bone: 'pistol' }; g.add(h); st.objs.push(h); }
      pistol.add(g); st.holders.push(g);
      const dot = (name, at, c) => { const on2 = selGun === name; const d = new THREE.Mesh(new THREE.SphereGeometry(on2 ? 0.03 : 0.02, 12, 8), new THREE.MeshBasicMaterial({ color: on2 ? 0xffd24a : c, depthTest: false, transparent: true, opacity: 0.95 })); d.name = 'joint:' + name; d.renderOrder = 1001; d.userData = { role: 'joint', bone: name }; d.position.copy(at); return d; };
      const fl = pistol.userData.flash; if (fl) { const d = dot('flash', fl.position, 0xff8a1a); pistol.add(d); st.holders.push(d); st.objs.push(d); }
      if (palm) { const d = dot('grip', new THREE.Vector3(), 0x6aa8ff); d.scale.setScalar(1 / Math.max(0.2, kn.userData.scale)); palm.add(d); st.holders.push(d); st.objs.push(d); }
    }
    const dotAt = (name, host, r, color, op = 0.9) => { const on2 = selBone === name || st.sel === name; const d = new THREE.Mesh(new THREE.SphereGeometry(on2 ? r * 1.4 : r, 14, 10), new THREE.MeshBasicMaterial({ color: on2 ? 0xffd24a : color, depthTest: false, transparent: true, opacity: op })); d.name = 'joint:' + name; d.renderOrder = 1001; d.userData = { role: 'joint', bone: name }; host.add(d); st.holders.push(d); st.objs.push(d); return d; };
    for (const name of BONES) { // a dot on every joint: click one to pick that bone and turn the limb about that point (in IK mode the hands, feet, head and chest are IK handles instead)
      if (!bones[name]) continue; const on = selBone === name;
      if (st.ik && (name in IK_HANDS || name in FOOT_ITEMS || name in BODY_ITEMS)) { dotAt(name, bones[name], 0.03, 0x4dff88, 0.95); continue; }
      const dot = new THREE.Mesh(new THREE.SphereGeometry(on ? 0.05 : 0.034, 14, 10), new THREE.MeshBasicMaterial({ color: on ? 0xffd24a : 0xffffff, depthTest: false, transparent: true, opacity: on ? 1 : 0.85 }));
      dot.name = 'joint:' + name; dot.renderOrder = 1001; dot.userData = { role: 'joint', bone: name }; bones[name].add(dot); st.holders.push(dot); st.objs.push(dot);
    }
    if (!selGun) { // the elbow hints and the pistol-and-hand handle, and the fingertips
      const kk = kn.userData.kin; // the elbow hint sits where the elbow is asked to point (relative to the shoulder joint, in the chest's frame)
      if (kk && kk.K.ok) for (const h of ['r', 'l']) { const arm = h === 'r' ? kk.K.r : kk.K.l, sp = kk.specs[ready() ? 'ready' : 'rest'][h], d = dotAt('pole_' + h, bones.chest, 0.022, 0x4dd9ff); d.position.copy(arm.anchor(new THREE.Vector3())).add(sp.pole); }
      if (pistol && !selBone) { const d = dotAt('gunmove', pistol, 0.028 / Math.max(0.2, kn.userData.scale), 0xff5cf0); d.position.set(0, 0.07, -0.02); }
      for (const h of ['r', 'l']) for (const f of ['thumb', 'index', 'middle', 'ring', 'pinky']) { const b = bones[`${f}_3_${h}`]; if (!b) continue; const d = dotAt(`${f}_${h}`, b, 0.009, 0xffb3ff, 0.9); d.position.set(0, -0.02, 0); }
    }
  }
  const sprite = (text, color) => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
    g.font = 'bold 30px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.85)'; g.strokeText(text, 128, 32);
    g.fillStyle = '#' + color.toString(16).padStart(6, '0'); g.fillText(text, 128, 32);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true })); sp.scale.set(1.0, 0.25, 1); return sp;
  };
  function makeGizmo(kind) {
    const g = new THREE.Group(); st.gpick = [];
    const mk = (c) => new THREE.MeshBasicMaterial({ color: c, depthTest: false, transparent: true });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.014, 8, 48), mk(0xdfe6ff)); ring.renderOrder = 1002; g.add(ring);
    const hit = (at, name, r = 0.17) => { const h = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), new THREE.MeshBasicMaterial({ visible: false })); h.position.copy(at); h.userData = { dir: name }; g.add(h); st.gpick.push(h); };
    const arrow = (dir, color) => {
      const m = mk(color), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      hit(dir.clone().multiplyScalar(0.56), dir.x > 0 ? 'right' : dir.x < 0 ? 'left' : dir.y > 0 ? 'up' : 'down');
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.26, 8), m); shaft.quaternion.copy(q); shaft.position.copy(dir).multiplyScalar(0.43);
      const head = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.14, 12), m); head.quaternion.copy(q); head.position.copy(dir).multiplyScalar(0.63);
      for (const o of [shaft, head]) { o.renderOrder = 1003; g.add(o); }
    };
    arrow(new THREE.Vector3(1, 0, 0), 0xff6b6b); arrow(new THREE.Vector3(-1, 0, 0), 0xff6b6b);
    if (kind !== 'twist') { arrow(new THREE.Vector3(0, 1, 0), 0x6bff8a); arrow(new THREE.Vector3(0, -1, 0), 0x6bff8a); }
    const hw = sprite(kind === 'slide' ? 'slide' : kind === 'twist' ? 'twist' : 'turn', 0xff6b6b); hw.position.set(1.2, 0, 0); hw.renderOrder = 1004; g.add(hw);
    if (kind !== 'twist') { const vw = sprite(kind === 'slide' ? 'slide' : 'tilt', 0x6bff8a); vw.position.set(0, 0.95, 0); vw.renderOrder = 1004; g.add(vw); }
    if (kind === 'slide') for (const [x, name, text] of [[-0.17, 'in', 'in'], [0.17, 'out', 'out']]) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.16, 12), mk(0x6aa8ff)); cone.position.set(x, 0.1, 0); cone.rotation.z = x < 0 ? Math.PI / 2 : -Math.PI / 2; cone.renderOrder = 1003; g.add(cone);
      const t = sprite(text, 0x6aa8ff); t.position.set(x * 1.9, -0.18, 0); t.renderOrder = 1004; g.add(t); hit(new THREE.Vector3(x, 0.1, 0), name, 0.14);
    }
    return g;
  }
  /** Called every frame: the arrows follow the picked joint and face the screen. */
  function update() {
    const bone = st.sel && st.sel !== 'weapon' ? st.sel : null;
    const pk = bone && st.kn && (bone in POLE_ITEMS || bone === 'gunmove' || isFingerItem(bone)) ? st.objs.find((o) => o.userData.role === 'joint' && o.userData.bone === bone) || null : null;
    const host = st.on && bone && st.kn ? (pk || st.kn.userData.bones[bone] || (bone === 'flash' ? st.kn.userData.pistol?.userData.flash : bone === 'pistol' ? st.kn.userData.pistol : bone === 'grip' ? st.kn.userData.rig.armR : null)) : null;
    const key = host ? st.mode + '|' + bone : '';
    if (st.gizmo && st.gkey !== key) { st.gizmo.removeFromParent(); st.gizmo = null; st.gpick = []; }
    if (!host) return;
    if (!st.gizmo) { st.gizmo = makeGizmo(st.mode); st.gkey = key; stage.scene.add(st.gizmo); }
    const at = host.getWorldPosition(new THREE.Vector3());
    st.gizmo.position.copy(at); st.gizmo.quaternion.copy(stage.camera.quaternion);
    st.gizmo.scale.setScalar(Math.max(0.2, stage.camera.position.distanceTo(at) * 0.2));
  }
  const ray = (e) => { const r = stage.canvas.getBoundingClientRect(); raycaster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), stage.camera); };
  function pickGizmo(e) { if (!st.gizmo) return null; ray(e); st.gizmo.updateMatrixWorld(true); const h = raycaster.intersectObjects(st.gpick, false)[0]; return h ? h.object.userData.dir : null; }
  function pickBox(e) {
    if (!st.kn || !st.objs.length) return null; st.kn.updateWorldMatrix(true, true); ray(e);
    const hits = raycaster.intersectObjects(st.objs, false);
    return hits.find((h) => h.object.userData.role === 'corner') || hits.find((h) => h.object.userData.role === 'joint') || hits[0] || null;
  }
  const centreOf = (bone) => {
    const h = st.holders.find((x) => x.name === 'pbox:' + bone); if (!h) return null; h.updateMatrixWorld(true);
    const p = h.getWorldPosition(new THREE.Vector3()).project(stage.camera); const r = stage.canvas.getBoundingClientRect();
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
  };

  // ------------------------------------------------ hold an arrow
  let timer = 0, heldT = 0, finalFn = null;
  const stopHold = () => { if (!timer) return; clearInterval(timer); timer = 0; st.active = null; const f = finalFn; finalFn = null; stage.controls.enabled = true; f && f(); };
  function runHold(step, fin) {
    stopHold(); heldT = 0; finalFn = fin || null; stage.controls.enabled = false;
    const tick = () => { heldT += 0.04; step(Math.min(4, 1 + heldT * 2) * st.speed); };
    tick(); timer = setInterval(tick, 40);
    addEventListener('pointerup', stopHold, { once: true }); addEventListener('pointercancel', stopHold, { once: true });
  }
  // ------------------------------------------------ moves seen from where the viewer is: right / left / up / down are the screen's directions, out is towards you, in away from you
  // (the camera basis), whatever way the part is turned. The stored numbers live in the item's own local frame, so each move is converted into it first.
  const camAxes = () => { stage.camera.updateMatrixWorld(true); const m = stage.camera.matrixWorld; return { r: new THREE.Vector3().setFromMatrixColumn(m, 0).normalize(), u: new THREE.Vector3().setFromMatrixColumn(m, 1).normalize(), z: new THREE.Vector3().setFromMatrixColumn(m, 2).normalize() }; };
  /** The world direction a slide arrow stands for, from the camera. */
  const axisFor = (dir) => { const c = st.axes === 'body' && st.kn ? bodyAxes() : camAxes(); return { right: c.r, left: c.r.clone().negate(), up: c.u, down: c.u.clone().negate(), out: c.z, in: c.z.clone().negate() }[dir] || null; };
  /** The soldier's own axes in the preview's world (right / up / forward-towards-you stand in for the screen's): used by the Body axes option. */
  const bodyAxes = () => { const kn = st.kn; kn.updateWorldMatrix(true, true); const q = kn.userData.bones.chest.getWorldQuaternion(new THREE.Quaternion()); return { r: new THREE.Vector3(1, 0, 0).applyQuaternion(q).normalize().negate(), u: new THREE.Vector3(0, 1, 0).applyQuaternion(q).normalize(), z: new THREE.Vector3(0, 0, -1).applyQuaternion(q).normalize().negate() }; };
  function kinMove(sel, dw) {
    if (sel === 'gunmove') kin.moveGun(dw); else if (sel in IK_HANDS) kin.moveHand(IK_HANDS[sel], dw); else if (sel in POLE_ITEMS) kin.movePole(POLE_ITEMS[sel], dw); else if (sel in FOOT_ITEMS) kin.footMove(FOOT_ITEMS[sel], dw); else if (sel in BODY_ITEMS) kin.bendBody(sel, dw);
    setTimeout(readout, 0); onEdit(false);
  }
  function kinTurn(sel, axisW, ang) { if (sel === 'gunmove') kin.turnGun(axisW, ang); else if (sel in IK_HANDS) kin.turnHand(IK_HANDS[sel], axisW, ang); setTimeout(readout, 0); onEdit(false); }
  const toLocal = (obj, v) => { obj.updateWorldMatrix(true, false); const inv = new THREE.Matrix4().copy(obj.matrixWorld).invert(); return v.clone().applyMatrix4(inv).sub(new THREE.Vector3().applyMatrix4(inv)); };
  /** The change to the item's stored {px,py,pz} that moves it by `dw` (metres, world) on screen. */
  function storedDelta(sel, dw) {
    const kn = st.kn; if (!kn) return null; kn.updateWorldMatrix(true, true);
    if (sel === 'pistol' || sel === 'grip') return toLocal(kn.userData.rig.armR.parent, dw);
    if (sel === 'flash') { const fl = kn.userData.pistol && kn.userData.pistol.userData.flash; if (!fl) return null; const l = toLocal(fl.parent, dw); return new THREE.Vector3(l.x, l.y, -l.z); }
    const b = kn.userData.bones[sel]; if (!b || !b.parent) return null;
    const i = kn.userData.anim.bones.indexOf(b); if (i < 0) return null;
    return toLocal(b.parent, dw).applyQuaternion(kn.userData.anim.parentQ[i]); // the animator's offsets are in the character's rest frame, measured on the parent
  }
  function moveWorld(sel, dw, final) {
    if (isKin(sel)) return kinMove(sel, dw);
    const d = storedDelta(sel, dw); if (!d) return;
    for (const [k, v] of [['px', d.x], ['py', d.y], ['pz', d.z]]) if (Math.abs(v) > 1e-9) put(sel, k, get(sel, k) + v, final);
  }
  /** Turn the pistol (or its grip) by `ang` radians about a world axis through its grip (the middle of the handle), so it pivots in the hand and the barrel follows the arrow. */
  function rotateGun(sel, axisW, ang, final) {
    const kn = st.kn; if (!kn) return; kn.updateWorldMatrix(true, true);
    const palm = kn.userData.rig.armR, pistol = kn.userData.pistol, par = palm.parent, pq = par.getWorldQuaternion(new THREE.Quaternion());
    const grip = pistol.getWorldPosition(new THREE.Vector3()); // stays where it is
    const qNew = pq.clone().invert().multiply(new THREE.Quaternion().setFromAxisAngle(axisW, ang)).multiply(pq).multiply(palm.quaternion);
    const inv = new THREE.Matrix4().copy(par.matrixWorld).invert();
    const pos = grip.clone().applyMatrix4(inv).sub(pistol.position.clone().multiplyScalar(palm.scale.x).applyQuaternion(qNew)); // the palm's new place that keeps the grip put
    const e = new THREE.Euler().setFromQuaternion(qNew, 'XYZ'), D = 180 / Math.PI;
    const other = sel === 'pistol' ? (bucket(false).grip || {}) : gunB(false), otherPos = sel === 'pistol' ? (bucket(false).grip || {}) : gunB(false);
    for (const [k, v] of [['rx', e.x], ['ry', e.y], ['rz', e.z]]) put(sel, k, v * D - (other[k] || 0), final);
    for (const [k, v, c] of [['px', pos.x, palm.position.x], ['py', pos.y, palm.position.y], ['pz', pos.z, palm.position.z]]) put(sel, k, get(sel, k) + (v - c), final);
    void otherPos;
  }
  const barrelWorld = () => { const p = st.kn && st.kn.userData.pistol; if (p) st.kn.updateWorldMatrix(true, true); return p ? new THREE.Vector3(0, 0, -1).transformDirection(p.matrixWorld) : new THREE.Vector3(0, 0, 1); };
  /** The axis and angle a turn arrow stands for: right / left about the screen's vertical, up / down about its horizontal, roll about the part's own length (clockwise as you see it). */
  function turnAxis(dir, along) {
    const c = camAxes();
    // right / left / up / down: turn so that the far end of the part (the barrel's muzzle, the limb's tip, `along`) moves the way the arrow points ON SCREEN, whichever way it faces
    const want = { right: c.r, left: c.r.clone().negate(), up: c.u, down: c.u.clone().negate() }[dir];
    if (want && along) { const a = along.clone().normalize().cross(want); if (a.length() > 0.2) return [a.normalize(), 1]; }
    if (dir === 'right') return [c.u, 1]; if (dir === 'left') return [c.u, -1];
    if (dir === 'up') return [c.r, -1]; if (dir === 'down') return [c.r, 1];
    if (dir === 'rollR' || dir === 'rollL') { const a = along && along.dot(c.z) < 0 ? along.clone().negate() : (along || c.z); return [a, dir === 'rollR' ? -1 : 1]; }
    return null;
  }
  /** Turn a body part by `ang` radians about a world axis. The animator adds the dev's angles to its own per axis (as Euler angles), so the change is worked out on the part's whole current pose:
   *  the pose turned by the world rotation, taken back to angles, and the difference added to the dev's numbers. That makes the part really turn about the screen axis even in a bent arm. */
  function turnBone(sel, axisW, ang) {
    const kn = st.kn, b = kn && kn.userData.bones[sel], i = b ? kn.userData.anim.bones.indexOf(b) : -1; if (i < 0) return;
    const cur = kn.userData.anim.cur, e0 = new THREE.Euler(cur[i * 3], cur[i * 3 + 1], cur[i * 3 + 2], 'XYZ');
    const qn = new THREE.Quaternion().setFromAxisAngle(axisW, ang).multiply(new THREE.Quaternion().setFromEuler(e0));
    const e1 = new THREE.Euler().setFromQuaternion(qn, 'XYZ'), wrap = (v) => { while (v > Math.PI) v -= 2 * Math.PI; while (v < -Math.PI) v += 2 * Math.PI; return v; };
    const d1 = [wrap(e1.x - e0.x), wrap(e1.y - e0.y), wrap(e1.z - e0.z)], d2 = [wrap(e1.x + Math.PI - e0.x), wrap(Math.PI - e1.y - e0.y), wrap(e1.z + Math.PI - e0.z)]; // the other way to write the same turn
    const d = d1.reduce((s, v) => s + Math.abs(v), 0) <= d2.reduce((s, v) => s + Math.abs(v), 0) ? d1 : d2, D = 180 / Math.PI;
    put(sel, 'rx', get(sel, 'rx') + d[0] * D); put(sel, 'ry', get(sel, 'ry') + d[1] * D); put(sel, 'rz', get(sel, 'rz') + d[2] * D);
  }
  const ALONG = { shoulder_l: ['shoulder_l', 'upperarm_l'], upperarm_l: ['upperarm_l', 'forearm_l'], forearm_l: ['forearm_l', 'hand_l'], hand_l: ['forearm_l', 'hand_l'], shoulder_r: ['shoulder_r', 'upperarm_r'], upperarm_r: ['upperarm_r', 'forearm_r'], forearm_r: ['forearm_r', 'hand_r'], hand_r: ['forearm_r', 'hand_r'], thigh_l: ['thigh_l', 'shin_l'], shin_l: ['shin_l', 'foot_l'], foot_l: ['shin_l', 'foot_l'], thigh_r: ['thigh_r', 'shin_r'], shin_r: ['shin_r', 'foot_r'], foot_r: ['shin_r', 'foot_r'], hips: ['hips', 'spine'], spine: ['spine', 'chest'], chest: ['chest', 'neck'], neck: ['neck', 'head'], head: ['neck', 'head'] };
  /** The way a part points right now (from its joint towards the next one), in the preview's world: the far end that the turn arrows steer. */
  function tipDir(sel) {
    const kn = st.kn, pr = ALONG[sel]; if (!kn || !pr) return null; kn.updateWorldMatrix(true, true);
    const a = kn.userData.bones[pr[0]], c = kn.userData.bones[pr[1]]; if (!a || !c) return null;
    const v = c.getWorldPosition(new THREE.Vector3()).sub(a.getWorldPosition(new THREE.Vector3())); return v.lengthSq() > 1e-10 ? v.normalize() : null;
  }
  /** One step of an arrow on the picked item: `k` is the speed factor (1 = a gentle step). Used by the held arrows and by the checks. */
  function step(sel, dir, k, mode = st.mode) {
    const unit = isGun(sel) || isKin(sel) ? 0.0025 : 0.006, cur = (key) => get(sel, key);
    if (isKin(sel) && (dir === 'bigger' || dir === 'smaller')) return;
    if (isKin(sel) && mode !== 'slide') { if (sel === 'gunmove' || sel in IK_HANDS) { const t = turnAxis(dir, sel === 'gunmove' ? barrelWorld() : tipDir(sel)); if (t) kinTurn(sel, t[0], t[1] * (1.1 * k) * Math.PI / 180); } return; }
    if (dir === 'bigger') return put(sel, 'size', cur('size') * (1 + 0.012 * k));
    if (dir === 'smaller') return put(sel, 'size', cur('size') / (1 + 0.012 * k));
    if (mode === 'slide') { const ax = axisFor(dir); if (ax) moveWorld(sel, ax.multiplyScalar(unit * k)); return; }
    const rad = (1.1 * k) * Math.PI / 180;
    if (sel === 'pistol' || sel === 'grip') { const t = turnAxis(dir, barrelWorld()); if (t) rotateGun(sel, t[0], t[1] * rad); return; }
    if (sel === 'flash') return;
    let along = null; { const b = st.kn && st.kn.userData.bones[sel], i = b ? st.kn.userData.anim.bones.indexOf(b) : -1; if (i >= 0 && st.kn.userData.anim.axis[i]) along = st.kn.userData.anim.axis[i].clone(); }
    const t = turnAxis(dir, dir === 'rollR' || dir === 'rollL' ? along : tipDir(sel) || along); if (!t) return;
    if (dir === 'rollR' || dir === 'rollL') { put(sel, 'tw', cur('tw') + (along && t[0].dot(along) < 0 ? -1 : 1) * t[1] * rad * 180 / Math.PI); return; }
    turnBone(sel, t[0], t[1] * rad);
  }
  function holdPart(dir) {
    const sel = st.sel; if (!sel) return;
    if (st.mode === 'twist' && (dir === 'left' || dir === 'up')) dir = 'rollL'; else if (st.mode === 'twist' && (dir === 'right' || dir === 'down')) dir = 'rollR';
    if (sel === 'weapon') { // both arms on the gun: up / down raises, left / right brings the hands together, in / out bends the elbows
      runHold((k) => holdNudge(dir, 0.02 * k), () => onEdit(true));
      return;
    }
    runHold((k) => step(sel, dir, k), () => onEdit(true));
  }
  const holdBtn = (label, tip, dir) => { const b = el('button', 'dsmall', label); b.title = tip; b.addEventListener('pointerdown', (e) => { e.preventDefault(); holdPart(dir); }); return b; };

  // ------------------------------------------------ IK options and the fingers panel
  const fbox = el('div', 'bxfing'); fbox.style.cssText = 'display:flex;flex-direction:column;gap:4px;padding:6px 8px;border-top:1px solid #2c2638';
  const fstate = { hand: 'r' };
  function kinExtras() {
    fbox.replaceChildren(); panel.appendChild(fbox);
    const row = (...c) => { const d = el('div', 'mw2-row'); d.append(...c); fbox.appendChild(d); return d; };
    const sl = (label, tip, min, max, step, get, set) => { const w = el('label', 'dchk'); w.title = tip; const r = el('input'); r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = get(); r.style.width = '110px'; const n = el('small', 'dim', Number(get()).toFixed(2)); r.oninput = () => { set(Number(r.value)); n.textContent = Number(r.value).toFixed(2); }; r.onchange = () => onEdit(true); w.append(label + ' ', r, n); return w; };
    if (st.ik) {
      const kopt = (k) => (anim.kin && anim.kin[k] !== undefined ? anim.kin[k] : KIN_FIELDS[k][4]);
      row(el('b', 'bxlab', 'Kinetic'), ...['torso', 'shrug', 'head'].map((k) => sl(KIN_FIELDS[k][0], KIN_FIELDS[k][5], KIN_FIELDS[k][1], KIN_FIELDS[k][2], KIN_FIELDS[k][3], () => kopt(k), (v) => { (anim.kin ||= {})[k] = v; onEdit(false); })));
      const sel = st.sel, h = sel === 'gunmove' ? 'r' : sel && (sel in IK_HANDS || sel in POLE_ITEMS) ? sel.slice(-1) : null;
      if (h === 'l' && ready()) { const lk = el('label', 'dchk'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = !kin.get('l') || kin.get('l').lk !== 0; lk.title = 'On: the left hand stays on the pistol grip when the pistol moves. Off: it hangs on the body.'; cb.onchange = () => { kin.setLock(cb.checked); onEdit(true); paint(); }; lk.append(cb, ' Left hand follows the pistol'); row(lk); }
      if (h) { const rs = el('button', 'dsmall', '↺ Back to the older arm numbers'); rs.title = 'Drops this hand’s IK target: the arm is driven by the gun hold numbers again'; rs.onclick = () => { kin.reset(h); onEdit(true); paint(); }; row(rs); }
    }
    fbox.appendChild(fingerPanel(el, fing, fstate, onEdit, kinExtras));
  }
  // ------------------------------------------------ the toolbar
  function paint() {
    bar.replaceChildren(); arrows.replaceChildren(); panel.replaceChildren(bar, arrows, rd); readout();
    const on = el('button', st.on ? 'on' : '', '▢ Boxes'); on.title = 'Shows a box round each part. Click a box to pick it, then move it with the arrows.'; on.onclick = () => { st.on = !st.on; if (!st.on) st.sel = null; attach(st.kn); paint(); }; bar.appendChild(on);
    const ikb = el('button', st.ik ? 'on' : '', st.ik ? '⛓ IK' : '🦴 FK'); ikb.title = st.ik ? 'IK: drag a hand, foot, the head or the pistol and the arms, legs and back follow like a person. Click for FK (turn single bones).' : 'FK: turn single bones. Click for IK (drag hands, feet, head and the pistol and the limbs follow).'; ikb.onclick = () => { st.ik = !st.ik; if (isKin(st.sel) || (!st.ik && (st.sel in IK_HANDS || st.sel in FOOT_ITEMS || st.sel in BODY_ITEMS))) st.sel = null; attach(st.kn); paint(); }; bar.appendChild(ikb);
    const pick = el('select'); pick.title = 'The part to move: pick it here or click its box on the model.'; pick.appendChild(new Option('Pick a part…', ''));
    { const og = document.createElement('optgroup'); og.label = 'IK handles (limbs follow)'; for (const id of ['gunmove', 'hand_r', 'hand_l', 'pole_r', 'pole_l', 'foot_r', 'foot_l', 'head', 'chest']) og.appendChild(new Option(KIN_LABEL[id], id)); pick.appendChild(og); }
    pick.appendChild(new Option('Gun hold (both arms)', 'weapon'));
    { const og = document.createElement('optgroup'); og.label = 'Pistol'; for (const [id, name] of Object.entries(GUN_ITEMS)) og.appendChild(new Option(name, id)); pick.appendChild(og); }
    for (const [g, list] of BONE_GROUPS) { const og = document.createElement('optgroup'); og.label = g; for (const b of list) og.appendChild(new Option(BONE_LABEL[b] || b, b)); pick.appendChild(og); }
    pick.value = st.sel || ''; pick.onchange = () => select(pick.value || null); bar.appendChild(pick);
    for (const [id, label, tip] of [['slide', 'Slide', 'The arrows move the part sideways, up and down, in and out.'], ['turn', 'Turn', 'The arrows turn the part left and right and tilt it up and down.'], ['twist', 'Twist', 'The arrows roll the part about its own length.']]) {
      const b = el('button', st.mode === id ? 'on' : '', label); b.title = tip; b.onclick = () => { st.mode = id; paint(); }; bar.appendChild(b);
    }
    const ax = el('button', st.axes === 'body' ? 'on' : '', st.axes === 'body' ? 'Body axes' : 'Screen axes'); ax.title = 'What the arrows and Slide mean: the screen (right / up / towards you as you see them) or the soldier\'s own sides (his left, up, forward).'; ax.onclick = () => { st.axes = st.axes === 'body' ? 'screen' : 'body'; paint(); }; bar.appendChild(ax);
    const spd = el('select'); spd.title = 'How fast a held arrow goes'; for (const [v, l] of [[0.35, 'Slow'], [1, 'Normal'], [2.5, 'Fast']]) spd.appendChild(new Option(`Speed: ${l}`, String(v))); spd.value = String(st.speed); spd.onchange = () => { st.speed = Number(spd.value); }; bar.appendChild(spd);
    const lim = el('label', 'dchk'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = st.limits; cb.onchange = () => { st.limits = cb.checked; };
    lim.title = 'On: a part stops where a human joint does (the elbow bends one way, a knee does not fold forwards). Off: no stops.'; lim.append(cb, ' Human limits'); bar.appendChild(lim);
    const reset = el('button', 'dsmall', '↺ Reset part'); reset.title = 'Puts back this part’s numbers of the state being edited'; reset.onclick = () => { if (isFingerItem(st.sel)) fing.reset(st.sel.slice(-1)); else if (isKin(st.sel) && !(st.sel in BODY_ITEMS)) { const it = st.sel; if (it === 'gunmove' || it === 'hand_r' || it === 'pole_r') kin.reset('r'); else if (it === 'hand_l' || it === 'pole_l') kin.reset('l'); else if (it === 'foot_r') kin.reset('fr'); else if (it === 'foot_l') kin.reset('fl'); } else if (st.sel in BODY_ITEMS && st.ik) { for (const n of ['spine', 'chest', 'neck', 'head']) if (bucket(false).bones) delete bucket(false).bones[n]; } else if (st.sel === 'weapon') { if (anim.hold) for (const k of Object.keys(anim.hold)) if (ready() ? !k.startsWith('r1') : k.startsWith('r1')) delete anim.hold[k]; } else if (st.sel === 'pistol') { const g = gunB(false); for (const k of Object.keys(g)) if (k[0] !== 'f' && k[0] !== 'v') delete g[k]; } else if (st.sel === 'flash') { const g = gunB(false); for (const k of ['fx', 'fy', 'fz']) delete g[k]; } else if (st.sel === 'grip') { delete bucket(false).grip; } else if (st.sel && bucket(false).bones) delete bucket(false).bones[st.sel]; onEdit(true); }; bar.appendChild(reset);
    kinExtras();
    if (!st.sel) { arrows.appendChild(el('small', 'dim', 'Click the box round a part on the model (or a dot), or pick one above. In IK, drag a green hand, foot, head or chest dot, the blue elbow dot or the pink pistol dot and the limbs follow; drag a pale pink fingertip to curl that finger. Hold an arrow to nudge. Pull a corner to resize.')); return; }
    if (isFingerItem(st.sel)) { arrows.appendChild(el('b', 'bxlab', `${st.sel.slice(-1) === 'r' ? 'Right' : 'Left'} ${st.sel.slice(0, -2)}`)); arrows.appendChild(el('small', 'dim', 'Drag the fingertip towards the palm to curl it; the numbers are below.')); return; }
    arrows.appendChild(el('b', 'bxlab', st.sel === 'weapon' ? (ready() ? 'Gun hold (two hands)' : 'Gun hold (one hand)') : (isKin(st.sel) ? KIN_LABEL[st.sel] : null) || GUN_ITEMS[st.sel] || BONE_LABEL[st.sel] || (isFingerItem(st.sel) ? `${st.sel.slice(-1) === 'r' ? 'Right' : 'Left'} ${st.sel.slice(0, -2)} (drag the tip)` : st.sel)));
    if (st.sel === 'flash') st.mode = 'slide';
    const slide = st.mode === 'slide', twist = st.mode === 'twist', w = st.sel === 'weapon';
    const verb = w ? [ready() ? 'Hands together' : 'Arm in', ready() ? 'Hands apart' : 'Arm out', 'Raise', 'Lower'] : slide ? ['Slide right', 'Slide left', 'Up', 'Down'] : twist ? ['Roll', 'Roll back'] : ['Turn right', 'Turn left', 'Tilt up', 'Tilt down'];
    arrows.append(holdBtn('◀', verb[1] + ' (hold)', 'left'), holdBtn('▶', verb[0] + ' (hold)', 'right'));
    if (!twist || w) arrows.append(holdBtn('▲', verb[2] + ' (hold)', 'up'), holdBtn('▼', verb[3] + ' (hold)', 'down'));
    if (slide || w) arrows.append(holdBtn('⤒ In', w ? 'Bend the elbows more (hold)' : 'Move it away from you, into the screen (hold)', 'in'), holdBtn('⤓ Out', w ? 'Straighten the elbows (hold)' : 'Move it towards you, out of the screen (hold)', 'out'));
    if (!w && st.sel !== 'flash') arrows.append(holdBtn('＋', 'Bigger (hold)', 'bigger'), holdBtn('－', 'Smaller (hold)', 'smaller'));
  }
  function select(s) { if (isKin(s) && s !== st.sel) st.mode = 'slide'; st.sel = s; attach(st.kn); paint(); }

  // ------------------------------------------------ mouse on the model (capture phase: before the orbit controls)
  let part = null, accum = { x: 0, y: 0 }, travel = 0, dragging = false;
  const host = stage.canvas.parentElement || stage.canvas;
  const move = (e) => {
    if (!part) return; const dx = e.clientX - part.x, dy = e.clientY - part.y; part.x = e.clientX; part.y = e.clientY; travel += Math.abs(dx) + Math.abs(dy);
    accum = { x: accum.x + dx, y: accum.y + dy }; const s = 1;
    if (isFingerItem(part.bone)) { // a fingertip follows the pointer: the finger curls (the thumb also swings across the palm)
      const r = stage.canvas.getBoundingClientRect(), proj = (w) => { const p = w.clone().project(stage.camera); return [r.left + ((p.x + 1) / 2) * r.width, r.top + ((1 - p.y) / 2) * r.height]; };
      fing.dragTip(part.bone.slice(-1), part.bone.slice(0, -2), [e.clientX, e.clientY], proj, false); return;
    }
    if (part.mode === 'size') {
      const ratio = part.c ? Math.max(0.2, Math.min(5, Math.hypot(e.clientX - part.c.x, e.clientY - part.c.y) / part.d0)) : 1; put(part.bone, 'size', part.start.size * ratio);
    } else if (part.mode === 'weapon') { /* unused */ }
    else if (e.shiftKey) put(part.bone, 'rz', part.start.rz + accum.x * 0.6 * s);
    else if (st.mode === 'slide') { // the drag moves the part in the plane of the screen, whatever way the camera looks
      const k = (2 * Math.tan((20 * Math.PI) / 180) * stage.camera.position.distanceTo(stage.controls.target)) / Math.max(1, stage.canvas.clientHeight);
      const right = new THREE.Vector3().setFromMatrixColumn(stage.camera.matrixWorld, 0), upv = new THREE.Vector3().setFromMatrixColumn(stage.camera.matrixWorld, 1);
      moveWorld(part.bone, right.multiplyScalar(dx * k).addScaledVector(upv, -dy * k));
    }
    else if (isKin(part.bone)) { if (part.bone === 'gunmove' || part.bone in IK_HANDS) { const c = camAxes(); kinTurn(part.bone, c.u, dx * 0.01); kinTurn(part.bone, c.r, dy * 0.01); } }
    else if (part.bone === 'pistol' || part.bone === 'grip') { rotateGun(part.bone, camAxes().u, dx * 0.01); rotateGun(part.bone, camAxes().r, dy * 0.01); }
    else { const c = camAxes(); turnBone(part.bone, c.u, dx * 0.01); turnBone(part.bone, c.r, dy * 0.01); }
  };
  let press = null; // where the pointer went down when it did not grab the picked part: it is the camera that moves unless it is a click (under 4 px)
  const up = (e) => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); stage.controls.enabled = true;
    if (part) { const fb = isFingerItem(part.bone) ? part.bone : null; part = null; onEdit(true); if (fb && st.sel !== fb) select(fb); }
    else if (press) { const moved = Math.hypot(e.clientX - press.x, e.clientY - press.y); if (moved < 4) { if (press.bone) { if (press.bone !== st.sel) select(press.bone); } else if (st.sel) select(null); } } // a drag orbits the camera and never changes what is picked
    press = null; dragging = false;
  };
  host.addEventListener('pointerdown', (e) => {
    if (!st.on || e.button !== 0 || e.target !== stage.canvas) return;
    const gz = pickGizmo(e); if (gz) { e.stopPropagation(); holdPart(gz); return; }
    const hit = pickBox(e); travel = 0; accum = { x: 0, y: 0 };
    const hb = hit ? hit.object.userData.bone : null;
    if (!hit || (hb !== st.sel && !isFingerItem(hb))) { dragging = 'bg'; press = { x: e.clientX, y: e.clientY, bone: hb }; addEventListener('pointerup', up, { once: true }); return; } // the camera's drag goes on; a click picks (or un-picks) when it is let go
    e.stopPropagation(); e.preventDefault(); stage.controls.enabled = false; stage.controls.autoRotate = false;
    const { bone, role } = hit.object.userData;
    const start = {}; for (const k of Object.keys(BONE_FIELDS)) start[k] = get(bone, k);
    if (isGun(bone) && st.mode === 'turn') st.mode = bone === 'flash' ? 'slide' : st.mode;
    const c = centreOf(bone);
    part = { bone, mode: role === 'corner' ? 'size' : 'move', start, x: e.clientX, y: e.clientY, c, d0: c ? Math.max(8, Math.hypot(e.clientX - c.x, e.clientY - c.y)) : 1 };
    dragging = 'part'; addEventListener('pointermove', move); addEventListener('pointerup', up);
  }, true);

  // Esc puts the picked part down (like a deliberate click on empty space); nothing else but a real click on another part changes the pick
  const onKey = (e) => { if (e.key === 'Escape' && st.sel && panel.isConnected) { e.stopImmediatePropagation(); e.preventDefault(); select(null); } };
  addEventListener('keydown', onKey, true);
  paint();
  /** Where a handle is on the page (pixels), for the checks and the tour. */
  function screenOf(sel) {
    const kn = st.kn; if (!kn) return null; kn.updateWorldMatrix(true, true);
    const dot = st.objs.find((o) => o.userData.role === 'joint' && o.userData.bone === sel); if (!dot) return null;
    const p = dot.getWorldPosition(new THREE.Vector3()).project(stage.camera), r = stage.canvas.getBoundingClientRect(); return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
  }
  return { panel, attach, update, screenOf, kin, fing, isKin, select, refresh: paint, setLimits(on) { st.limits = !!on; }, moveWorld, rotateGun, step, axisFor, camAxes, barrelWorld, selected: () => st.sel, dispose() { stopHold(); clear(); removeEventListener('keydown', onKey, true); } };
}
