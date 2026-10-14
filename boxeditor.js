// The box editor (MMO's Models page): a box round every part of the soldier, click one to pick it, hold the arrows to move / turn / twist
// it, drag it, pull a corner to resize, click a white joint dot to turn a limb about that joint. Edits go into `anim` (bones / hold).
import * as THREE from 'three';
import { BONE_LABEL, BONE_FIELDS, HOLD_FIELDS, BONE_GROUPS, GUN_FIELDS, GRIP_FIELDS } from '/rigfx.js';
import { buildKnight } from '/knight.js';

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
  kn.updateMatrixWorld(true);
  const out = {}; const v = new THREE.Vector3();
  kn.traverse((m) => {
    if (!m.isSkinnedMesh) return;
    const si = m.geometry.getAttribute('skinIndex'), sw = m.geometry.getAttribute('skinWeight'), n = m.geometry.getAttribute('position').count;
    const inv = [];
    for (let i = 0; i < n; i++) {
      let k = 0; for (let j = 1; j < 4; j++) if (sw.getComponent(i, j) > sw.getComponent(i, k)) k = j;
      if (sw.getComponent(i, k) < 0.5) continue;
      const idx = si.getComponent(i, k), bone = m.skeleton.bones[idx];
      if (!bone || !BONES.includes(bone.name)) continue;
      const mi = (inv[idx] ||= new THREE.Matrix4().copy(bone.matrixWorld).invert());
      m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld).applyMatrix4(mi);
      (out[bone.name] ||= new THREE.Box3()).expandByPoint(v);
    }
  });
  return (restBoxes[key] = out);
}

const GUN_ITEMS = { pistol: 'Pistol in the hand', grip: 'Grip (this body)', flash: 'Muzzle flash point' };
export function makeBoxEditor({ stage, anim, root = anim, onEdit, el, key = 'urban', ready = () => false }) {
  const raycaster = new THREE.Raycaster();
  const st = { on: true, speed: 1, sel: null, mode: 'turn', limits: true, kn: null, holders: [], objs: [], gizmo: null, gpick: [], gkey: '', active: null };
  const panel = el('div', 'bxpanel'); const arrows = el('div', 'bxarrows'); const bar = el('div', 'dmapbar');
  // what a picked item's numbers are stored in: a body part (this body's `bones`), the pistol (shared by all bodies), the grip offset (this body) or the flash point (in the pistol's numbers)
  const spec = (sel) => (sel === 'pistol' ? { tbl: GUN_FIELDS, map: { tw: 'rz' }, st: (mk) => (mk ? (root.gun ||= {}) : root.gun || {}) }
    : sel === 'grip' ? { tbl: GRIP_FIELDS, map: { tw: 'rz' }, st: (mk) => (mk ? (anim.grip ||= {}) : anim.grip || {}) }
      : sel === 'flash' ? { tbl: GUN_FIELDS, map: { px: 'fx', py: 'fy', pz: 'fz' }, st: (mk) => (mk ? (root.gun ||= {}) : root.gun || {}) }
        : { tbl: BONE_FIELDS, map: {}, st: (mk) => (mk ? ((anim.bones ||= {})[sel] ||= {}) : anim.bones?.[sel] || {}) });
  const isGun = (sel) => !!GUN_ITEMS[sel];
  const get = (bone, key) => { const sp = spec(bone), k = sp.map[key] || key, f = sp.tbl[k]; if (!f) return key === 'size' ? 1 : 0; const v = sp.st(false)[k]; return v !== undefined ? v : f[4]; };
  const put = (bone, key, v, final) => {
    setTimeout(readout, 0);
    const sp = spec(bone), k = sp.map[key] || key, f = sp.tbl[k]; if (!f) return;
    const lim = st.limits && !isGun(bone) ? jointLimit(bone, key) : null; if (lim) v = Math.min(lim[1], Math.max(lim[0], v));
    v = Math.min(f[2], Math.max(f[1], v));
    sp.st(true)[k] = Math.round(v * 1000) / 1000; onEdit(final);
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
    const bones = kn.userData.bones; const selBone = st.sel && st.sel !== 'weapon' && !isGun(st.sel) ? st.sel : null; const selGun = isGun(st.sel) ? st.sel : null;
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
    for (const name of BONES) { // a dot on every joint: click one to pick that bone and turn the limb about that point
      if (!bones[name]) continue; const on = selBone === name;
      const dot = new THREE.Mesh(new THREE.SphereGeometry(on ? 0.05 : 0.034, 14, 10), new THREE.MeshBasicMaterial({ color: on ? 0xffd24a : 0xffffff, depthTest: false, transparent: true, opacity: on ? 1 : 0.85 }));
      dot.name = 'joint:' + name; dot.renderOrder = 1001; dot.userData = { role: 'joint', bone: name }; bones[name].add(dot); st.holders.push(dot); st.objs.push(dot);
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
    const host = st.on && bone && st.kn ? (st.kn.userData.bones[bone] || (bone === 'flash' ? st.kn.userData.pistol?.userData.flash : bone === 'pistol' ? st.kn.userData.pistol : bone === 'grip' ? st.kn.userData.rig.armR : null)) : null;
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
    if (!st.kn || !st.objs.length) return null; st.kn.updateMatrixWorld(true); ray(e);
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
  function holdPart(dir) {
    const sel = st.sel; if (!sel) return;
    if (st.mode === 'twist' && (dir === 'left' || dir === 'up')) dir = 'rollL'; else if (st.mode === 'twist' && (dir === 'right' || dir === 'down')) dir = 'rollR';
    if (sel === 'weapon') { // both arms on the gun: up / down raises, left / right brings the hands together, in / out bends the elbows
      runHold((k) => holdNudge(dir, 0.02 * k), () => onEdit(true));
      return;
    }
    const s = sgn(), unit = isGun(sel) ? 0.0025 : 0.006;
    const cur = (k) => get(sel, k);
    runHold((k) => {
      if (dir === 'bigger') return put(sel, 'size', cur('size') * (1 + 0.012 * k));
      if (dir === 'smaller') return put(sel, 'size', cur('size') / (1 + 0.012 * k));
      if (st.mode === 'slide') {
        const t = unit * k;
        if (dir === 'right') put(sel, 'px', cur('px') + t * s); else if (dir === 'left') put(sel, 'px', cur('px') - t * s);
        else if (dir === 'up') put(sel, 'py', cur('py') + t); else if (dir === 'down') put(sel, 'py', cur('py') - t);
        else if (dir === 'out') put(sel, 'pz', cur('pz') + t); else if (dir === 'in') put(sel, 'pz', cur('pz') - t);
        return;
      }
      const d = 1.1 * k;
      if (dir === 'rollR') put(sel, 'tw', cur('tw') + d); else if (dir === 'rollL') put(sel, 'tw', cur('tw') - d);
      else if (dir === 'right') put(sel, 'ry', cur('ry') + d * s); else if (dir === 'left') put(sel, 'ry', cur('ry') - d * s);
      else if (dir === 'up') put(sel, 'rx', cur('rx') - d); else if (dir === 'down') put(sel, 'rx', cur('rx') + d);
    }, () => onEdit(true));
  }
  const holdBtn = (label, tip, dir) => { const b = el('button', 'dsmall', label); b.title = tip; b.addEventListener('pointerdown', (e) => { e.preventDefault(); holdPart(dir); }); return b; };

  // ------------------------------------------------ the toolbar
  function paint() {
    bar.replaceChildren(); arrows.replaceChildren(); panel.replaceChildren(bar, arrows, rd); readout();
    const on = el('button', st.on ? 'on' : '', '▢ Boxes'); on.title = 'Shows a box round each part. Click a box to pick it, then move it with the arrows.'; on.onclick = () => { st.on = !st.on; if (!st.on) st.sel = null; attach(st.kn); paint(); }; bar.appendChild(on);
    const pick = el('select'); pick.title = 'The part to move: pick it here or click its box on the model.'; pick.appendChild(new Option('Pick a part…', ''));
    pick.appendChild(new Option('Gun hold (both arms)', 'weapon'));
    { const og = document.createElement('optgroup'); og.label = 'Pistol'; for (const [id, name] of Object.entries(GUN_ITEMS)) og.appendChild(new Option(name, id)); pick.appendChild(og); }
    for (const [g, list] of BONE_GROUPS) { const og = document.createElement('optgroup'); og.label = g; for (const b of list) og.appendChild(new Option(BONE_LABEL[b] || b, b)); pick.appendChild(og); }
    pick.value = st.sel || ''; pick.onchange = () => select(pick.value || null); bar.appendChild(pick);
    for (const [id, label, tip] of [['slide', 'Slide', 'The arrows move the part sideways, up and down, in and out.'], ['turn', 'Turn', 'The arrows turn the part left and right and tilt it up and down.'], ['twist', 'Twist', 'The arrows roll the part about its own length.']]) {
      const b = el('button', st.mode === id ? 'on' : '', label); b.title = tip; b.onclick = () => { st.mode = id; paint(); }; bar.appendChild(b);
    }
    const spd = el('select'); spd.title = 'How fast a held arrow goes'; for (const [v, l] of [[0.35, 'Slow'], [1, 'Normal'], [2.5, 'Fast']]) spd.appendChild(new Option(`Speed: ${l}`, String(v))); spd.value = String(st.speed); spd.onchange = () => { st.speed = Number(spd.value); }; bar.appendChild(spd);
    const lim = el('label', 'dchk'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = st.limits; cb.onchange = () => { st.limits = cb.checked; };
    lim.title = 'On: a part stops where a human joint does (the elbow bends one way, a knee does not fold forwards). Off: no stops.'; lim.append(cb, ' Human limits'); bar.appendChild(lim);
    const reset = el('button', 'dsmall', '↺ Reset part'); reset.onclick = () => { if (st.sel === 'weapon') { if (anim.hold) for (const k of Object.keys(anim.hold)) if (ready() ? !k.startsWith('r1') : k.startsWith('r1')) delete anim.hold[k]; } else if (st.sel === 'pistol') { if (root.gun) for (const k of Object.keys(root.gun)) if (k[0] !== 'f' && k[0] !== 'v') delete root.gun[k]; } else if (st.sel === 'flash') { if (root.gun) for (const k of ['fx', 'fy', 'fz']) delete root.gun[k]; } else if (st.sel === 'grip') delete anim.grip; else if (st.sel && anim.bones) delete anim.bones[st.sel]; onEdit(true); }; bar.appendChild(reset);
    if (!st.sel) { arrows.appendChild(el('small', 'dim', 'Click the box round a part on the model (or a white joint dot), or pick one above. Then hold an arrow to move it, or drag its box. Pull a corner to resize.')); return; }
    arrows.appendChild(el('b', 'bxlab', st.sel === 'weapon' ? (ready() ? 'Gun hold (two hands)' : 'Gun hold (one hand)') : GUN_ITEMS[st.sel] || BONE_LABEL[st.sel] || st.sel));
    if (st.sel === 'flash') st.mode = 'slide';
    const slide = st.mode === 'slide', twist = st.mode === 'twist', w = st.sel === 'weapon';
    const verb = w ? [ready() ? 'Hands together' : 'Arm in', ready() ? 'Hands apart' : 'Arm out', 'Raise', 'Lower'] : slide ? ['Slide right', 'Slide left', 'Up', 'Down'] : twist ? ['Roll', 'Roll back'] : ['Turn right', 'Turn left', 'Tilt up', 'Tilt down'];
    arrows.append(holdBtn('◀', verb[1] + ' (hold)', 'left'), holdBtn('▶', verb[0] + ' (hold)', 'right'));
    if (!twist || w) arrows.append(holdBtn('▲', verb[2] + ' (hold)', 'up'), holdBtn('▼', verb[3] + ' (hold)', 'down'));
    if (slide || w) arrows.append(holdBtn('⤒ In', w ? 'Bend the elbows more (hold)' : 'Push it in (hold)', 'in'), holdBtn('⤓ Out', w ? 'Straighten the elbows (hold)' : 'Pull it out (hold)', 'out'));
    if (!w && st.sel !== 'flash') arrows.append(holdBtn('＋', 'Bigger (hold)', 'bigger'), holdBtn('－', 'Smaller (hold)', 'smaller'));
  }
  function select(s) { st.sel = s; attach(st.kn); paint(); }

  // ------------------------------------------------ mouse on the model (capture phase: before the orbit controls)
  let part = null, accum = { x: 0, y: 0 }, travel = 0, dragging = false;
  const host = stage.canvas.parentElement || stage.canvas;
  const move = (e) => {
    if (!part) return; const dx = e.clientX - part.x, dy = e.clientY - part.y; part.x = e.clientX; part.y = e.clientY; travel += Math.abs(dx) + Math.abs(dy);
    accum = { x: accum.x + dx, y: accum.y + dy }; const s = sgn();
    if (part.mode === 'size') {
      const ratio = part.c ? Math.max(0.2, Math.min(5, Math.hypot(e.clientX - part.c.x, e.clientY - part.c.y) / part.d0)) : 1; put(part.bone, 'size', part.start.size * ratio);
    } else if (part.mode === 'weapon') { /* unused */ }
    else if (e.shiftKey) put(part.bone, 'rz', part.start.rz + accum.x * 0.6 * s);
    else if (st.mode === 'slide') { const k = (2 * Math.tan((18 * Math.PI) / 180) * stage.camera.position.length()) / Math.max(1, stage.canvas.clientHeight) * (isGun(part.bone) ? 0.25 : 0.6); put(part.bone, 'px', part.start.px + accum.x * k * s); put(part.bone, 'py', part.start.py - accum.y * k); }
    else { put(part.bone, 'ry', part.start.ry + accum.x * 0.6 * s); put(part.bone, 'rx', part.start.rx - accum.y * 0.6); }
  };
  const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); stage.controls.enabled = true; if (part) { const was = part; part = null; onEdit(true); void was; } else if (dragging) { /* orbit */ } if (travel < 4 && dragging === 'bg' && st.sel) select(null); dragging = false; };
  host.addEventListener('pointerdown', (e) => {
    if (!st.on || e.button !== 0 || e.target !== stage.canvas) return;
    const gz = pickGizmo(e); if (gz) { e.stopPropagation(); holdPart(gz); return; }
    const hit = pickBox(e); travel = 0; accum = { x: 0, y: 0 };
    if (!hit) { dragging = 'bg'; addEventListener('pointerup', up, { once: true }); return; }
    e.stopPropagation(); e.preventDefault(); stage.controls.enabled = false; stage.controls.autoRotate = false;
    const { bone, role } = hit.object.userData;
    if (st.sel !== bone) select(bone);
    const start = {}; for (const k of Object.keys(BONE_FIELDS)) start[k] = get(bone, k);
    if (isGun(bone) && st.mode === 'turn') st.mode = bone === 'flash' ? 'slide' : st.mode;
    const c = centreOf(bone);
    part = { bone, mode: role === 'corner' ? 'size' : 'move', start, x: e.clientX, y: e.clientY, c, d0: c ? Math.max(8, Math.hypot(e.clientX - c.x, e.clientY - c.y)) : 1 };
    dragging = 'part'; addEventListener('pointermove', move); addEventListener('pointerup', up);
  }, true);

  paint();
  return { panel, attach, update, select, refresh: paint, selected: () => st.sel, dispose() { stopHold(); clear(); } };
}
