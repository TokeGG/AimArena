// The First person view of the model editor: the real viewmodel (viewmodel.js: camera at the player's eye, the pistol and both hands as the game draws them) with the pistol, the
// muzzle flash, the right hand and the left hand pickable by clicking them or from the list, and the same view-relative arrows and drag as the third-person editor
// (right / left / up / down are the screen's directions, in / out are away from you / towards you). The numbers go into the draft like every other editor number, per state
// (one-handed hold, skill ready), so what is edited here is exactly what the game draws.
import * as THREE from 'three';
import { GUN_FIELDS, HAND_FIELDS, setActiveBody, fpArmIk } from './rigfx.js';
import { makeFpScene } from './viewmodel.js';
import { holdButton } from './modelwin.js';
import { makeFingerEdit, fingerPanel } from './kinedit.js';

const ITEMS = { whole: 'Whole viewmodel (pistol and hands)', pistol: 'Pistol (in your hands)', flash: 'Muzzle flash point', handR: 'Right hand and arm', handL: 'Left hand and arm' };
const RAD = Math.PI / 180;

export function makeFpEditor({ el, root, state, onEdit, look = null, bodyRoot = null }) {
  const wrap = el('div', 'mw2'); const st = { sel: null, mode: 'slide', speed: 1, close: false, axis: '' };
  const bar = el('div', 'mw2-tools'), panes = el('div', 'mw2-panes'), move = el('div', 'mw2-move'); wrap.append(bar, panes, move);
  const mkPane = (tag) => { const pane = el('div', 'mw2-pane'), cv = el('canvas'); cv.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;display:block;touch-action:none;border:0;border-radius:0;cursor:pointer'; pane.append(cv, el('div', 'mw2-tag', tag)); const col = el('div', 'mw2-col'); col.appendChild(pane); panes.appendChild(col); return { pane, cv }; };
  const L = mkPane('First person: edit'), R = mkPane('As the game draws it');
  const vmL = makeFpScene(L.cv, look), vmR = makeFpScene(R.cv, look);
  const box = new THREE.Box3Helper(new THREE.Box3(), 0xffd24a); box.visible = false; vmL.scene.add(box);
  const hold = (n) => root[n] || {};
  // the finger numbers belong to the body being edited and to the hold (one-handed, skill ready), like in the third person view
  const bodyStore = () => bodyRoot || root, fbucket = (mk) => (state() === 'ready' ? (mk ? (bodyStore().ready ||= {}) : bodyStore().ready || {}) : bodyStore());
  let rebuildT = 0;
  const fing = makeFingerEdit({ bucket: fbucket, getKn: () => (vmL.right && vmL.right.userData.kn) || null, ready: () => state() === 'ready', onEdit: (f) => { onEdit(f); clearTimeout(rebuildT); rebuildT = setTimeout(() => { vmL.handKey = ''; vmR.handKey = ''; }, f ? 0 : 150); } }); // the arms are built from the saved numbers: build them again after a finger edit
  const fstate = { hand: 'r' }; const fhost = el('div'); fhost.style.cssText = 'padding:6px 8px;border-top:1px solid #2c2638'; wrap.appendChild(fhost);
  const paintFingers = () => { fhost.replaceChildren(fingerPanel(el, fing, fstate, onEdit, paintFingers)); };
  const slotName = (item) => (item === 'handR' ? 'handR' : 'handL') + (state() === 'ready' ? 'Ready' : '');
  const store = (item, mk) => { const n = item === 'pistol' || item === 'flash' ? (state() === 'ready' ? 'gunReady' : 'gun') : slotName(item); return mk ? (root[n] ||= {}) : hold(n); };
  const table = (item) => (item === 'pistol' || item === 'flash' ? GUN_FIELDS : HAND_FIELDS);
  const get = (item, k) => { const f = table(item)[k]; const v = store(item, false)[k]; return v !== undefined ? v : f[4]; };
  const put = (item, k, v, final) => { const f = table(item)[k]; if (!f) return; store(item, true)[k] = Math.round(Math.min(f[2], Math.max(f[1], v)) * 10000) / 10000; onEdit(final); readout(); };
  const objOf = (vm, item) => (item === 'whole' ? vm.gun : item === 'pistol' ? vm.rifle : item === 'flash' ? vm.rifle.userData.flash : item === 'handR' ? vm.right : vm.left);

  // ---- camera basis (the camera is the player's eye: it does not move)
  const camAxes = () => { vmL.camera.updateMatrixWorld(true); const m = vmL.camera.matrixWorld; return { r: new THREE.Vector3().setFromMatrixColumn(m, 0).normalize(), u: new THREE.Vector3().setFromMatrixColumn(m, 1).normalize(), z: new THREE.Vector3().setFromMatrixColumn(m, 2).normalize() }; };
  const axisFor = (dir) => { const c = camAxes(); return { right: c.r, left: c.r.clone().negate(), up: c.u, down: c.u.clone().negate(), out: c.z, in: c.z.clone().negate() }[dir] || null; };
  const toLocal = (obj, v) => { obj.updateWorldMatrix(true, false); const inv = new THREE.Matrix4().copy(obj.matrixWorld).invert(); return v.clone().applyMatrix4(inv).sub(new THREE.Vector3().applyMatrix4(inv)); };
  const prep = () => { vmL.update(); vmL.gun.updateMatrixWorld(true); };

  function moveWorld(item, dw, final) {
    if (item === 'whole') { moveWorld('pistol', dw, final); moveWorld('handR', dw, final); if (state() === 'ready') moveWorld('handL', dw, final); return; } // the pistol and both hands move together, keeping how they sit on each other
    prep(); const vm = vmL;
    if (item === 'pistol') { const l = toLocal(vm.rifle, dw); put(item, 'vpx', get(item, 'vpx') + l.x, final); put(item, 'vpy', get(item, 'vpy') + l.y, final); put(item, 'vpz', get(item, 'vpz') + l.z, final); }
    else if (item === 'flash') { const l = toLocal(vm.rifle, dw); put(item, 'fx', get(item, 'fx') + l.x, final); put(item, 'fy', get(item, 'fy') + l.y, final); put(item, 'fz', get(item, 'fz') - l.z, final); }
    else { const h = objOf(vm, item), l = toLocal(h.parent, dw); put(item, 'x', get(item, 'x') + l.x, final); put(item, 'y', get(item, 'y') + l.y, final); put(item, 'z', get(item, 'z') + l.z, final); }
  }
  function rotateWorld(item, axisW, ang, final) {
    prep(); const vm = vmL, e = new THREE.Euler(), D = 1 / RAD;
    const rw = new THREE.Quaternion().setFromAxisAngle(axisW, ang);
    if (item === 'pistol') {
      const inner = vm.rifle.userData.viewInner, base = vm.rifle.userData.viewBase.q, pq = vm.rifle.getWorldQuaternion(new THREE.Quaternion());
      const qNew = pq.clone().invert().multiply(rw).multiply(pq).multiply(inner.quaternion).multiply(base.clone().invert()); // inner = E * base
      e.setFromQuaternion(qNew, 'XYZ'); put(item, 'vrx', e.x * D, final); put(item, 'vry', e.y * D, final); put(item, 'vrz', e.z * D, final);
    } else if (item === 'handR' || item === 'handL') {
      const h = objOf(vm, item), pq = h.parent.getWorldQuaternion(new THREE.Quaternion());
      const qNew = pq.clone().invert().multiply(rw).multiply(pq).multiply(h.quaternion);
      e.setFromQuaternion(qNew, 'XYZ'); put(item, 'rx', e.x * D, final); put(item, 'ry', e.y * D, final); put(item, 'rz', e.z * D, final);
    }
  }
  const muzzle = () => { prep(); return new THREE.Vector3(0, 0, -1).transformDirection(vmL.rifle.matrixWorld); };
  /** The turn an arrow stands for: the far end of the part (the muzzle) moves the way the arrow points on screen, whichever way it faces. */
  const turnAxis = (dir) => {
    const c = camAxes(), want = { right: c.r, left: c.r.clone().negate(), up: c.u, down: c.u.clone().negate() }[dir];
    if (want) { const a = muzzle().cross(want); if (a.length() > 0.2) return [a.normalize(), 1]; return { right: [c.u, 1], left: [c.u, -1], up: [c.r, -1], down: [c.r, 1] }[dir]; }
    return { rollR: [c.z, -1], rollL: [c.z, 1] }[dir] || null;
  };
  /** One step of an arrow on the picked item (k = speed factor). */
  function stepItem(item, dir, k, mode = st.mode, final) {
    if (!item) return;
    if (dir === 'bigger' || dir === 'smaller') { const key = item === 'pistol' ? 'vsize' : item === 'handR' || item === 'handL' ? 'size' : null; if (key) put(item, key, get(item, key) * (dir === 'bigger' ? 1 + 0.012 * k : 1 / (1 + 0.012 * k)), final); return; }
    if (mode === 'scale') { if (dir === 'up' || dir === 'right') return stepItem(item, 'bigger', k, 'slide', final); if (dir === 'down' || dir === 'left') return stepItem(item, 'smaller', k, 'slide', final); return; }
    if (mode === 'slide') { const a = axisFor(dir); if (a) moveWorld(item, a.multiplyScalar((item === 'flash' ? 0.0008 : 0.0016) * k * st.speed), final); return; }
    if (item === 'flash' || item === 'whole') return;
    const t = turnAxis(dir); if (t) rotateWorld(item, t[0], t[1] * 1.1 * k * st.speed * RAD, final);
  }
  const holdBtn = (label, tip, dir) => holdButton(label, tip, (k) => stepItem(st.sel, dir, k), () => onEdit(true));

  // ---- the toolbar
  const rd = el('small', 'dim bxread');
  function readout() {
    const it = st.sel; if (!it) { rd.textContent = ''; return; }
    if (it === 'whole') { rd.textContent = 'Moving the pistol and both hands together (their numbers all change by the same amount).'; return; }
    const keys = it === 'pistol' ? ['vsize', 'vpx', 'vpy', 'vpz', 'vrx', 'vry', 'vrz'] : it === 'flash' ? ['fx', 'fy', 'fz'] : Object.keys(HAND_FIELDS);
    rd.textContent = `${state() === 'ready' ? 'Skill ready' : 'One-handed'}: ` + keys.map((k) => `${k} ${get(it, k).toFixed(3)}`).join('  ');
  }
  function paint() {
    bar.replaceChildren(); move.replaceChildren();
    const pick = el('select'); pick.title = 'The part to move: pick it here or click it in the picture.'; pick.appendChild(new Option('Pick a part…', ''));
    for (const [id, name] of Object.entries(ITEMS)) pick.appendChild(new Option(name, id));
    pick.value = st.sel || ''; pick.onchange = () => select(pick.value || null); bar.appendChild(pick);
    for (const [id, label, tip] of [['slide', 'Move', 'Dragging or the arrows move the part (hand and forearm together) sideways, up and down, in and out as you see it. Nothing turns.'], ['turn', 'Rotate', 'Dragging or the arrows turn the part left and right and tilt it up and down (as you see it).'], ['twist', 'Roll', 'The arrows roll the part about your line of sight.'], ['scale', 'Scale', 'Dragging up or down, or the arrows, make the part bigger or smaller.']]) { const b = el('button', 'dsmall' + (st.mode === id ? ' on' : ''), label); b.title = tip; b.onclick = () => { st.mode = id; paint(); }; bar.appendChild(b); }
    const ax = el('select'); ax.title = 'Lock a drag to one direction: x is sideways, y is up and down, z is in and out (Roll uses z)'; for (const [v, l] of [['', 'Axis: free'], ['x', 'Axis: x'], ['y', 'Axis: y'], ['z', 'Axis: z']]) ax.appendChild(new Option(l, v)); ax.value = st.axis; ax.onchange = () => { st.axis = ax.value; }; bar.appendChild(ax);
    const ik = el('button', 'dsmall' + (fpArmIk() ? ' on' : ''), 'Arm follows (IK)'); ik.title = 'Off (default): a hand moves with its forearm as one piece and the arm never twists. On: the arm bends to follow the hand (the older behaviour).'; ik.onclick = () => { const kin = (bodyStore().kin ||= {}); if (kin.fpIk) delete kin.fpIk; else kin.fpIk = 1; if (!Object.keys(kin).length) delete bodyStore().kin; onEdit(true); paint(); }; bar.appendChild(ik);
    const spd = el('select'); spd.title = 'How fast a held arrow goes'; for (const [v, l] of [[0.35, 'Slow'], [1, 'Normal'], [2.5, 'Fast']]) spd.appendChild(new Option(`Speed: ${l}`, String(v))); spd.value = String(st.speed); spd.onchange = () => { st.speed = Number(spd.value); }; bar.appendChild(spd);
    const cu = el('button', 'dsmall' + (st.close ? ' on' : ''), '🔍 Close-up'); cu.title = 'A camera right up to the pistol and hands (the game view is the default)'; cu.onclick = () => { st.close = !st.close; vmL.setCloseUp(st.close); vmR.setCloseUp(st.close); paint(); }; bar.appendChild(cu);
    const camSel = el('select'); camSel.title = 'Where to look from: your own eyes, or round the pistol and hands (to see how the fingers sit)'; for (const [v, l] of [['', 'View…'], ['game', 'As you play'], ['close', 'Close-up'], ['right', 'From the right'], ['left', 'From the left'], ['above', 'From above'], ['below', 'From below']]) camSel.appendChild(new Option(l, v)); camSel.value = st.view || ''; camSel.onchange = () => { st.view = camSel.value; if (camSel.value) { vmL.setView(camSel.value); vmR.setView(camSel.value); } }; bar.appendChild(camSel);
    const reset = el('button', 'dsmall', '↺ Reset part'); reset.title = 'Puts back this part’s numbers for the hold being edited'; reset.onclick = () => { if (!st.sel) return; const s = store(st.sel, false); const keys = st.sel === 'pistol' ? Object.keys(s).filter((k) => k[0] === 'v') : st.sel === 'flash' ? ['fx', 'fy', 'fz'] : Object.keys(s); for (const k of keys) delete s[k]; onEdit(true); readout(); }; bar.appendChild(reset);
    if (!st.sel) { move.appendChild(el('small', 'dim', 'Click the pistol, a hand or the muzzle flash in the picture (or pick one above). Then hold an arrow to move it, or drag it (a hand moves with its forearm as one piece; the Rotate and Scale buttons turn and resize it). Hold Alt and drag to move the pistol and hands together. Esc or a click on empty space lets go.')); return; }
    move.appendChild(el('b', 'mw2-lab', ITEMS[st.sel]));
    const row = el('div', 'mw2-row'); move.appendChild(row);
    const slide = st.mode === 'slide', twist = st.mode === 'twist';
    row.append(holdBtn('◀', 'Left (hold)', twist ? 'rollL' : 'left'), holdBtn('▶', 'Right (hold)', twist ? 'rollR' : 'right'));
    if (!twist) row.append(holdBtn('▲', 'Up (hold)', 'up'), holdBtn('▼', 'Down (hold)', 'down'));
    if (slide) row.append(holdBtn('⤒ In', 'Away from you, into the screen (hold)', 'in'), holdBtn('⤓ Out', 'Towards you (hold)', 'out'));
    if (st.sel !== 'flash' && st.sel !== 'whole') row.append(holdBtn('＋', 'Bigger (hold)', 'bigger'), holdBtn('－', 'Smaller (hold)', 'smaller'));
    move.appendChild(rd); readout();
  }
  function select(it) { st.sel = it; paint(); }

  // ---- clicking and dragging in the picture
  const ray = new THREE.Raycaster();
  function pickAt(e) {
    const r = L.cv.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), vmL.camera);
    vmL.update(); vmL.gun.updateMatrixWorld(true);
    const hits = ray.intersectObjects([vmL.rifle, vmL.right, vmL.left], true).filter((h) => h.object.visible !== false && h.object.isMesh);
    for (const h of hits) { let o = h.object; while (o) { if (o === vmL.rifle.userData.flash) return 'flash'; if (o === vmL.right) return 'handR'; if (o === vmL.left && vmL.left.visible) return 'handL'; if (o === vmL.rifle) return 'pistol'; o = o.parent; } }
    return null;
  }
  let press = null;
  L.cv.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return; const hit = pickAt(e);
    if (e.altKey && hit && hit !== 'flash' && st.sel !== 'whole') select('whole'); // hold Alt and drag any part to move the pistol and both hands as one
    press = { x: e.clientX, y: e.clientY, last: { x: e.clientX, y: e.clientY }, hit, drag: !!hit && (hit === st.sel || st.sel === 'whole') };
    L.cv.setPointerCapture(e.pointerId); e.preventDefault();
  });
  L.cv.addEventListener('pointermove', (e) => {
    if (!press || !press.drag) return; const dx = e.clientX - press.last.x, dy = e.clientY - press.last.y; press.last = { x: e.clientX, y: e.clientY };
    if (!dx && !dy) return; const c = camAxes(), r = L.cv.getBoundingClientRect();
    const ax = st.axis;
    if (st.mode === 'slide') { const o = objOf(vmL, st.sel).getWorldPosition(new THREE.Vector3()), dist = o.distanceTo(vmL.camera.position), k = (2 * Math.tan(vmL.camera.fov * RAD / 2) * dist) / Math.max(1, r.height); const mx = ax === '' || ax === 'x' ? dx : 0, my = ax === '' || ax === 'y' ? dy : 0, v = c.r.clone().multiplyScalar(mx * k).addScaledVector(c.u, -my * k); if (ax === 'z') v.addScaledVector(c.z, dy * k); moveWorld(st.sel, v); }
    else if (st.mode === 'scale') { if (st.sel !== 'flash' && st.sel !== 'whole') stepItem(st.sel, dy < 0 ? 'bigger' : 'smaller', Math.abs(dy) * 0.5, 'slide'); }
    else if (st.sel !== 'flash' && st.sel !== 'whole') { if (ax === 'z' || st.mode === 'twist') rotateWorld(st.sel, c.z, -dx * 0.012); else { if (ax !== 'x') rotateWorld(st.sel, c.u, dx * 0.012); if (ax !== 'y') rotateWorld(st.sel, c.r, dy * 0.012); } }
  });
  const end = (e) => {
    if (!press) return; const p = press; press = null;
    if (p.drag && (Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y)) > 3) { onEdit(true); return; }
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < 4) { if (p.hit) { if (p.hit !== st.sel) select(p.hit); } else if (st.sel) select(null); } // a drag never changes the pick; a click does
  };
  L.cv.addEventListener('pointerup', end); L.cv.addEventListener('pointercancel', () => { press = null; });
  const onKey = (e) => { if (e.key === 'Escape' && st.sel && wrap.isConnected) { e.stopImmediatePropagation(); e.preventDefault(); select(null); } };
  addEventListener('keydown', onKey, true);

  // ---- drawing
  const ro = new ResizeObserver(() => { for (const [vm, p] of [[vmL, L.pane], [vmR, R.pane]]) { const r = p.getBoundingClientRect(); vm.resize(Math.round(r.width), Math.round(r.height)); } }); ro.observe(panes);
  let raf = 0, dead = false;
  const loop = () => {
    if (dead) return; raf = requestAnimationFrame(loop); if (!wrap.isConnected || wrap.offsetParent === null) return;
    const k = state() === 'ready' ? 1 : 0; vmL.setReady(k); vmR.setReady(k); vmL.flash = vmR.flash = true;
    setActiveBody(look && look() && look().model); vmL.render(); vmR.render();
    const o = st.sel ? objOf(vmL, st.sel) : null; box.visible = !!o && o.visible !== false; if (box.visible) box.box.setFromObject(o);
  };
  raf = requestAnimationFrame(loop);
  paint(); paintFingers();
  return {
    root: wrap, select, refresh() { paint(); paintFingers(); }, selected: () => st.sel, muzzle, setView(v) { st.view = v; vmL.setView(v); vmR.setView(v); }, setCloseUp(on) { st.close = on; vmL.setCloseUp(on); vmR.setCloseUp(on); paint(); }, stepItem, moveWorld, rotateWorld, camAxes, axisFor, vmL, vmR, objOf, get,
    dispose() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); removeEventListener('keydown', onKey, true); vmL.dispose(); vmR.dispose(); },
  };
}
