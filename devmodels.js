// Dev panel pages for Aim Arena's assets, laid out like MMO Arena's Models / Animations / Sounds pages:
// a 3D preview you can orbit, upload and placement controls for the body and the gun, animation numbers on the walking knight,
// and a sound per event. Each page draws into the panel's detail area and edits the shared `draft`.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildWarrior, poseWarrior, DEFAULT_ANIM } from '/warrior.js';
import { buildRifle } from '/weapon.js';
import { makeBoxEditor } from '/boxeditor.js';
import { BONE_GROUPS, BONE_LABEL, BONE_FIELDS, POSE_FIELDS, STYLE_FIELDS } from '/rigfx.js';
import { buildKnight, loadKnight, poseKnight, applyKnightAnim, knightReady } from '/knight.js';
import { FX_INFO } from '/rigfx.js';
import { previewModel, preloadModel, previewSound, state as live } from '/assets.js';

const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
export const SOUND_LABELS = { shot: ['Gun shot', 'every time you fire'], hit: ['Hit', 'you hit a body'], headshot: ['Headshot', 'you hit a head'], kill: ['Kill', 'you take someone down'], death: ['Overkill hit', 'the heavy hit sound'], dash: ['Dash', 'a dash goes off'], heal: ['Heal', 'a heal goes off'], shield: ['Shield', 'a shield goes up'] };
export const ANIM_LABELS = { stride: ['Leg swing', 'how far the legs swing'], armSwing: ['Arm swing', 'arm swing when the gun is down'], bob: ['Body bob', 'up and down while running'], gunRaise: ['Gun arm raise', 'how high the gun arm is held'], offHand: ['Off-hand raise', 'the other hand on the handguard'], lean: ['Forward lean', 'lean into a run'], crouch: ['Crouch height', 'how low a crouch goes (1 = standing)'], speed: ['Step speed', 'how fast the legs move'] };
export const ANIM_RANGE = { stride: [0, 1.4, 0.05], armSwing: [0, 1, 0.05], bob: [0, 0.12, 0.005], gunRaise: [0.4, 1.6, 0.02], offHand: [0.4, 1.6, 0.02], lean: [-0.2, 0.4, 0.01], crouch: [0.5, 1, 0.01], speed: [0.4, 2.5, 0.05] };

/** Idle / Walk / Run / Crouch / Jump buttons, a speed slider and the "skill ready (two hands)" toggle.
 *  `pv` is the shared preview state { speed, crouch, ready, jumpAt }; the stage's tick reads it every frame. */
export function previewBar(pv, onReady) {
  const wrap = el('div'); const modes = el('div', 'dmapbar'); const btns = [];
  const speedIn = el('input'); speedIn.type = 'range'; speedIn.min = 0; speedIn.max = 9; speedIn.step = 0.1; speedIn.style.cssText = 'width:110px;vertical-align:middle';
  const speedTxt = el('small', 'dim', '');
  const sync = () => { speedIn.value = pv.speed; speedTxt.textContent = ` speed ${Number(pv.speed).toFixed(1)}`; };
  const cur = () => (pv.crouch ? (pv.speed > 0 ? 'Crouch walk' : 'Crouch') : pv.speed === 0 ? 'Idle' : pv.speed < 4 ? 'Walk' : 'Run');
  const mark = () => { for (const [b, n] of btns) b.classList.toggle('on', n === cur()); };
  for (const [label, v, c] of [['Idle', 0, false], ['Walk', 3, false], ['Run', 7, false], ['Crouch', 0, true], ['Crouch walk', 2.6, true]]) { const b = el('button', '', label); b.onclick = () => { pv.speed = v; pv.crouch = c; sync(); mark(); }; modes.appendChild(b); btns.push([b, label]); }
  const jb = el('button', '', 'Jump'); jb.title = 'Plays one jump and landing'; jb.onclick = () => { pv.jumpAt = performance.now() / 1000; }; modes.appendChild(jb);
  speedIn.oninput = () => { pv.speed = Number(speedIn.value); sync(); mark(); };
  const rd = el('label', 'dchk'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!pv.ready; cb.onchange = () => { pv.ready = cb.checked; onReady && onReady(); };
  rd.title = 'A skill is ready: the gun is held in both hands. Off: held in the right hand only.'; rd.append(cb, ' Skill ready (two hands)');
  const row2 = el('div', 'dmapbar'); row2.append(speedIn, speedTxt, rd);
  sync(); mark(); wrap.append(modes, row2); return wrap;
}
export const previewState = () => ({ speed: 0, crouch: false, ready: false, jumpAt: -9 });
/** Applies the preview state to the knight each frame. */
export function posePreview(kn, t, pv) {
  const jt = t - pv.jumpAt; const y = jt >= 0 && jt < 0.75 ? 1.1 * Math.sin(Math.PI * jt / 0.75) : 0;
  poseKnight(kn, t, { x: 0, y, z: 0, yaw: 0, speed: pv.speed, pitch: 0, crouch: pv.crouch, ready: pv.ready });
}

/** Puts the rifle in the knight's hand the way the game does. */
function giveRifle(kn) {
  const rifle = buildRifle(0, '#35e0ff', {}); rifle.scale.setScalar(0.82 / kn.userData.scale);
  rifle.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0))); rifle.position.set(0, -0.62, 0.05);
  kn.userData.rig.armR.add(rifle);
}

/** A small 3D stage with orbit controls (drag to turn, wheel to zoom). */
export class Stage {
  constructor(size = 360) {
    this.canvas = el('canvas', 'dstage'); this.canvas.style.cssText = `position:static;inset:auto;width:${size}px;height:${size}px;max-width:100%;border-radius:8px;border:1px solid #3d3352;background:#0f0d16;touch-action:none;cursor:grab`;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); this.renderer.setSize(size, size, false); this.renderer.setClearColor(0x0f0d16);
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xdfe6ff, 0x4a4050, 1.8));
    const sun = new THREE.DirectionalLight(0xffffff, 2); sun.position.set(2, 4, 3); this.scene.add(sun);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(1.6, 40), new THREE.MeshBasicMaterial({ color: 0x2a2238 })); floor.rotation.x = -Math.PI / 2; floor.position.y = -0.002; this.scene.add(floor);
    this.scene.add(new THREE.GridHelper(3.2, 16, 0x4b3f66, 0x2a2238));
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.05, 50); this.camera.position.set(2.4, 1.6, 3.4);
    this.controls = new OrbitControls(this.camera, this.canvas); this.controls.target.set(0, 0.9, 0); this.controls.enableDamping = true; this.controls.autoRotate = true; this.controls.autoRotateSpeed = 1.2; this.controls.enableZoom = false; // the wheel zooms toward the mouse (below)
    this.home = null; this.addRuler(); this.wireZoom();
    this.controls.addEventListener('start', () => { this.controls.autoRotate = false; });
    this.obj = null; this.tick = null; this.dead = false;
    const loop = (now) => { if (this.dead || !this.canvas.isConnected) { this.dispose(); return; } this.controls.update(); if (this.tick) this.tick(now / 1000); this.renderer.render(this.scene, this.camera); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }
  show(obj, target = [0, 0.9, 0], dist = [2.4, 1.6, 3.4], keepCamera = false) {
    if (this.obj) this.scene.remove(this.obj); this.obj = obj; if (obj) this.scene.add(obj);
    if (!keepCamera || !this.home) { this.home = { target, dist }; }
    if (!keepCamera) { this.controls.target.set(...target); this.camera.position.set(...dist); }
  }
  /** Back to the starting view (double-click). */
  resetCamera() { if (!this.home) return; this.controls.target.set(...this.home.target); this.camera.position.set(...this.home.dist); this.controls.update(); }
  /** Wheel zoom that moves toward the point under the mouse, double-click resets the view. */
  wireZoom() {
    const cv = this.canvas;
    cv.addEventListener('wheel', (e) => {
      e.preventDefault(); this.controls.autoRotate = false;
      // one notch = one gentle step, however many pixels the mouse or trackpad reports (fast gestures used to fire dozens of big steps)
      const raw = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 300 : e.deltaY;
      const step = Math.max(-45, Math.min(45, raw)); // up to ~7% of the distance per event
      const now = performance.now(); if (now - (this.lastWheel || 0) < 16) return; this.lastWheel = now; // at most one step per frame
      const r = cv.getBoundingClientRect(), cam = this.camera, tg = this.controls.target;
      const dist = cam.position.distanceTo(tg), f = Math.exp(step * 0.0016);
      const nd = Math.min(7, Math.max(0.9, dist * f)), k = nd / dist; // never closer than 0.9 m (head and shoulders) or further than 7 m
      const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), cam);
      const hit = ray.ray.origin.clone().addScaledVector(ray.ray.direction, dist); // the point under the mouse, at the target's depth
      const p = tg.clone().lerp(hit, 0.6); // follow the mouse, but gently, so the model never drifts out of view
      const c2 = p.clone().addScaledVector(cam.position.clone().sub(p), k), t2 = p.clone().addScaledVector(tg.clone().sub(p), k);
      t2.set(Math.max(-0.8, Math.min(0.8, t2.x)), Math.max(0.2, Math.min(1.7, t2.y)), Math.max(-0.8, Math.min(0.8, t2.z)));
      cam.position.copy(c2.add(t2.clone().sub(tg).multiplyScalar(0))); tg.copy(t2);
      cam.position.sub(tg).setLength(nd).add(tg); // exactly the new distance from the (clamped) target
      this.controls.update();
    }, { passive: false });
    cv.addEventListener('dblclick', () => this.resetCamera());
  }
  /** A height ruler beside the model: a tick every 10 cm, a label every 50 cm. */
  addRuler() {
    const g = new THREE.Group(), pts = [], x = -0.85, z = 0;
    pts.push(x, 0, z, x, 2, z);
    for (let i = 0; i <= 20; i++) { const y = i * 0.1, w = i % 5 === 0 ? 0.12 : 0.06; pts.push(x, y, z, x + w, y, z); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    g.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x8f86a8 })));
    for (let i = 0; i <= 4; i++) {
      const c = document.createElement('canvas'); c.width = 96; c.height = 40; const x2 = c.getContext('2d'); x2.font = 'bold 26px system-ui, sans-serif'; x2.fillStyle = '#b9b0d0'; x2.textBaseline = 'middle'; x2.fillText(`${(i * 0.5).toFixed(1)} m`, 2, 20);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true })); sp.scale.set(0.3, 0.125, 1); sp.position.set(x - 0.2, i * 0.5, z); g.add(sp);
    }
    this.scene.add(g);
  }
  dispose() { this.dead = true; cancelAnimationFrame(this.raf); try { this.controls.dispose(); this.renderer.dispose(); } catch { /* gone */ } }
}

const num = (label, draftObj, key, [lo, hi, st], onchange, hint) => {
  const row = el('div', 'dfield'); row.appendChild(el('span', 'dflabel', label));
  const right = el('span', 'dfright'); const line = el('span', 'dslider');
  const r = el('input'); r.type = 'range'; r.min = lo; r.max = hi; r.step = st; r.value = draftObj[key];
  const n = el('input'); n.type = 'number'; n.min = lo; n.max = hi; n.step = st; n.value = draftObj[key];
  const set = (v) => { const x = Math.min(hi, Math.max(lo, Number(v))); if (!Number.isFinite(x)) return; draftObj[key] = x; r.value = x; n.value = x; onchange(); };
  r.oninput = () => set(r.value); n.onchange = () => set(n.value);
  line.append(r, n); right.appendChild(line); if (hint) right.appendChild(el('small', 'dhint', hint)); row.appendChild(right); return row;
};

/** Read a file chosen by the dev as base64 and send it to the server. */
async function upload(api, kind, file, say) {
  if (!file) return null;
  const data = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1] || ''); fr.onerror = no; fr.readAsDataURL(file); });
  say(`Uploading ${file.name}…`);
  const r = await api('/api/admin/asset', { kind, name: file.name.replace(/\.[^.]+$/, ''), data });
  if (!r.ok) { say(r.error || 'Upload failed.'); return null; }
  say(`Uploaded “${r.item.name}”.`); return r;
}


/** Drop files on an element to upload them: .glb files become models, audio files become sounds. `onFile(file, kind)` does the upload. */
function dropZone(elm, onFile, note) {
  elm._dropFile = onFile; // the page repaints into the same element: only the newest handler runs, listeners are added once
  const had = elm._dropWired; elm._dropWired = true;
  const tip = el('div', 'dropnote', note); tip.style.cssText = 'display:none;position:absolute;inset:6px;border:3px dashed #b58cff;border-radius:12px;background:rgba(40,28,70,.85);align-items:center;justify-content:center;font-size:20px;color:#eadcff;z-index:5;pointer-events:none';
  elm.style.position = elm.style.position || 'relative'; elm.appendChild(tip);
  let depth = 0;
  if (had) { elm._tip && elm._tip.remove(); elm._tip = tip; return; }
  elm._tip = tip;
  const on = (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); return true; } return false; };
  elm.addEventListener('dragenter', (e) => { if (on(e)) { depth++; elm._tip.style.display = 'flex'; } });
  elm.addEventListener('dragover', (e) => { on(e); });
  elm.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) elm._tip.style.display = 'none'; });
  elm.addEventListener('drop', (e) => {
    if (!on(e)) return; depth = 0; elm._tip.style.display = 'none';
    for (const f of e.dataTransfer.files) elm._dropFile(f, /\.glb$/i.test(f.name) || f.type === 'model/gltf-binary' ? 'model' : /\.(wav|mp3|ogg)$/i.test(f.name) || f.type.startsWith('audio/') ? 'sound' : null);
  });
  // pasting a copied file works too
  elm.addEventListener('paste', (e) => { for (const f of e.clipboardData ? e.clipboardData.files : []) elm._dropFile(f, /\.glb$/i.test(f.name) ? 'model' : f.type.startsWith('audio/') ? 'sound' : null); });
}

// =============================================================== models page
export function modelsPage({ nav, detail, ctx }) {
  const { draft, items, api, say, paint, refreshCount } = ctx;
  nav.innerHTML = '';
  const BODY_LOOKS = [['urban', 'Urban Enforcer'], ['tactical', 'Tactical Enforcer'], ['raider', 'Raider'], ['shadow', 'Shadow Attacker']];
  const slots = [['body', 'Player body', 'the soldier everyone sees'], ['gun', 'Gun', 'held in the hand and in first person']];
  nav.appendChild(el('div', 'dgroup', '▼ Slots'));
  for (const [id, name, sub] of slots) {
    const b = el('button', 'dnavitem' + (ctx.modelSlot === id ? ' on' : ''));
    const using = draft.active[id];
    b.append(el('span', 'dnavic', id === 'body' ? '🧍' : '🔫'), el('span', 'dnavname', name), el('small', '', using ? 'custom' : 'built-in'));
    if (JSON.stringify(using) !== JSON.stringify(ctx.saved.active[id])) b.classList.add('chg');
    b.title = sub; b.onclick = () => { ctx.modelSlot = id; paint(); }; nav.appendChild(b);
  }
  if (ctx.modelSlot !== 'gun') {
    nav.appendChild(el('div', 'dgroup', '▼ Built-in bodies'));
    for (const [id, name] of BODY_LOOKS) {
      const b = el('button', 'dnavitem' + ((ctx.bodyLook || 'urban') === id ? ' on' : '')); b.append(el('span', 'dnavic', '🧍'), el('span', 'dnavname', name));
      const mine = id === 'urban' ? { bones: draft.anim.bones, pose: draft.anim.pose, style: draft.anim.style, hold: draft.anim.hold } : (draft.anim.looks || {})[id];
      if (mine && Object.values(mine).some(Boolean)) b.appendChild(el('small', '', 'edited'));
      b.onclick = () => { ctx.bodyLook = id; ctx.modelSlot = 'body'; paint(); }; nav.appendChild(b);
    }
  }
  nav.appendChild(el('div', 'dgroup', '▼ Uploaded models'));
  const files = items().filter((a) => a.kind === 'model');
  if (!files.length) nav.appendChild(el('div', 'dim', 'Nothing uploaded yet.'));
  for (const f of files) {
    const b = el('div', 'dfile'); b.append(el('span', 'dnavname', f.name), el('small', '', `${Math.round(f.bytes / 1024)} KB`));
    const del = el('button', 'dsmall', '✕'); del.title = 'Delete this file'; del.onclick = async () => { if (!confirm(`Delete “${f.name}”?`)) return; const r = await api('/api/admin/asset/delete', { id: f.id }); if (!r.ok) return say(r.error || 'Could not delete.'); ctx.setItems(r.items); for (const k of ['body', 'gun']) if (draft.active[k] && draft.active[k].id === f.id) draft.active[k] = null; ctx.saved.active = r.active; paint(); };
    b.appendChild(del); nav.appendChild(b);
  }

  const slot = ctx.modelSlot; const a = draft.active[slot];
  const look = ctx.bodyLook || 'urban';
  const rigAnim = look === 'urban' ? draft.anim : ((draft.anim.looks ||= {})[look] ||= {}); // this body's own edits
  detail.innerHTML = '';
  const head = el('div', 'dhead'); head.appendChild(el('div', 'dtitle', slot === 'body' ? 'Player body' : 'Gun'));
  const rs = el('button', 'dsmall', '↺ Back to built-in'); rs.onclick = () => { draft.active[slot] = null; paint(); }; head.appendChild(rs); detail.appendChild(head);
  const chips = el('div', 'dchips');
  for (const t of [a ? `Custom: ${(items().find((x) => x.id === a.id) || {}).name || '?'}` : slot === 'body' ? `Built-in: the ${(BODY_LOOKS.find((x) => x[0] === look) || [])[1]}` : 'Built-in: the AK', slot === 'body' ? 'Fits 1.8 m tall' : 'Barrel points forward']) chips.appendChild(el('span', 'dchip', t));
  detail.appendChild(chips);

  const split = el('div', 'dmapwrap');
  const left = el('div'); const stage = new Stage(380); left.appendChild(stage.canvas); left.appendChild(el('div', 'dim', 'Drag to turn · wheel zooms to the mouse · double-click resets'));
  const right = el('div', 'dmapside');
  split.append(left, right); detail.appendChild(split);
  ctx.stages.push(stage);
  const pv = ctx.pv ||= previewState(); let boxes0 = null;
  if (slot === 'body' && !a) left.appendChild(previewBar(pv, () => boxes0 && boxes0.refresh()));

  let shown = false, knightNow = null, boxes = null;
  const showCurrent = async () => {
    const keep = shown; shown = true;
    if (slot === 'body' && !a) applyKnightAnim(draft.anim);
    const g = new THREE.Group();
    if (a) { const src = await preloadModel(a.id); const m = src ? previewModel(a, slot) : null; if (m) g.add(m); else say('That file could not be read as a model.'); }
    else if (slot === 'body') {
      const kn = buildKnight(0x25437d, undefined, look);
      if (kn) { giveRifle(kn); stage.tick = (t) => { posePreview(kn, t, pv); if (boxes) boxes.update(); }; const turn = new THREE.Group(); turn.rotation.y = Math.PI; turn.add(kn); g.add(turn); knightNow = kn; } // the soldier faces -Z in the game: turn it to face the preview camera
      else { loadKnight(look).then((ok) => { if (ok && !stage.dead) showCurrent(); }); const w = buildWarrior(0x25437d, { outlines: true }); poseWarrior(w, 0, 0, { ...DEFAULT_ANIM }, { holdingGun: false }); g.add(w); }
    }
    else { const r = buildRifle(0, '#35e0ff', {}); r.scale.setScalar(1); r.position.y = 0.9; g.add(r); }
    stage.show(g, slot === 'body' ? [0, 0.9, 0] : [0, 0.9, 0], slot === 'body' ? [2.4, 1.6, 3.4] : [1.4, 1.3, 1.8], keep);
    if (boxes && knightNow) boxes.attach(knightNow);
  };
  showCurrent();
  dropZone(detail, async (f, kind) => {
    if (kind !== 'model') return say(kind === 'sound' ? 'That is a sound: drop it on the Sounds page.' : 'Drop a .glb model file.');
    const r = await upload(api, 'model', f, say); if (!r) return;
    ctx.setItems(r.items); draft.active[slot] = { id: r.item.id, scale: 1, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 }; paint();
  }, 'Drop a .glb to use it as the ' + (slot === 'body' ? 'player body' : 'gun'));

  const pick = el('select'); const o0 = el('option', '', slot === 'body' ? 'Built-in Warrior' : 'Built-in AK'); o0.value = ''; pick.appendChild(o0);
  for (const f of files) { const o = el('option', '', f.name); o.value = f.id; pick.appendChild(o); }
  pick.value = a ? a.id : '';
  pick.onchange = () => { draft.active[slot] = pick.value ? { id: pick.value, scale: 1, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 } : null; paint(); };
  const row = el('div', 'dfield'); row.appendChild(el('span', 'dflabel', 'Use')); const r1 = el('span', 'dfright'); r1.appendChild(pick); row.appendChild(r1); right.appendChild(row);
  const up = el('label', 'dupload'); up.textContent = '⬆ Upload a .glb…'; const inp = el('input'); inp.type = 'file'; inp.accept = '.glb,model/gltf-binary'; inp.style.display = 'none'; up.appendChild(inp);
  inp.onchange = async () => { const r = await upload(api, 'model', inp.files[0], say); inp.value = ''; if (!r) return; ctx.setItems(r.items); draft.active[slot] = { id: r.item.id, scale: 1, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 }; paint(); };
  right.appendChild(up);
  right.appendChild(el('div', 'dim', `Binary glTF only, up to ${ctx.limits.modelBytes / 1024} KB. Models without a rig stand still; the body loses the knight's walk.`));
  if (slot === 'body' && !a) {
    let later = 0, sliders = null;
    boxes = makeBoxEditor({ stage, anim: rigAnim, key: look, el, ready: () => pv.ready, onEdit: (final) => { refreshCount(); clearTimeout(later); later = setTimeout(() => { showCurrent(); if (final && sliders) sliders(); }, final ? 0 : 50); } });
    boxes0 = boxes; left.appendChild(boxes.panel);
    const det = el('details'); det.appendChild(el('summary', '', 'Exact numbers'));
    sliders = bodyParts(det, rigAnim, ctx, () => { refreshCount(); showCurrent(); }); right.appendChild(det);
    if (knightNow) boxes.attach(knightNow);
  }
  if (a) {
    const change = () => { refreshCount(); showCurrent(); };
    right.appendChild(el('div', 'dsec', 'Placement'));
    right.appendChild(num('Size', a, 'scale', [0.1, 5, 0.02], change, '1 = fitted'));
    for (const k of ['x', 'y', 'z']) right.appendChild(num(k.toUpperCase() + ' offset', a, k, [-2, 2, 0.01], change));
    right.appendChild(num('Turn (yaw)', a, 'yaw', [-180, 180, 1], change, 'degrees'));
    right.appendChild(num('Tilt (pitch)', a, 'pitch', [-180, 180, 1], change, 'degrees'));
    right.appendChild(num('Roll', a, 'roll', [-180, 180, 1], change, 'degrees'));
    right.appendChild(el('div', 'dim', 'Press “Keep for everyone” at the top to make it live.'));
  }
}

/** The rigged skeleton's editor (MMO's Models page options): every body part's turn, tilt, twist, size and position, plus pose and style. */
function bodyParts(right, anim, ctx, changed) {
  let timer = 0; const later = () => { clearTimeout(timer); timer = setTimeout(changed, 60); };
  right.appendChild(el('div', 'dsec', 'Body parts (the skeleton)'));
  right.appendChild(el('div', 'dim', 'Pick a part and change how it sits on top of the animation. Everything here applies to the walk, run, crouch and jump too.'));
  const sel = el('select'); for (const [g, list] of BONE_GROUPS) { const og = el('optgroup'); og.label = g; for (const b of list) { const o = el('option', '', BONE_LABEL[b] || b); o.value = b; og.appendChild(o); } sel.appendChild(og); }
  sel.value = ctx.boneSel || 'chest'; const row = el('div', 'dfield'); row.appendChild(el('span', 'dflabel', 'Part')); const r1 = el('span', 'dfright'); r1.appendChild(sel); row.appendChild(r1); right.appendChild(row);
  const box = el('div'); right.appendChild(box);
  const section = (store, fields, rig) => {
    for (const [key, f] of Object.entries(fields)) {
      const holder = {}; Object.defineProperty(holder, key, { get: () => (store()[key] !== undefined ? store()[key] : f[4]), set: (v) => { store()[key] = v; }, enumerable: true });
      box.appendChild(num(f[0], holder, key, [f[1], f[2], f[3]], later, f[5]));
    }
  };
  const bone = () => { anim.bones = anim.bones || {}; return (anim.bones[sel.value] = anim.bones[sel.value] || {}); };
  const paintBone = () => {
    box.innerHTML = ''; ctx.boneSel = sel.value;
    const b = el('button', 'dsmall', '↺ Reset this part'); b.onclick = () => { if (anim.bones) delete anim.bones[sel.value]; paintBone(); later(); }; box.appendChild(b);
    section(bone, BONE_FIELDS);
    box.appendChild(el('div', 'dsec', 'Pose'));
    section(() => (anim.pose = anim.pose || {}), POSE_FIELDS);
    box.appendChild(el('div', 'dsec', 'Style'));
    section(() => (anim.style = anim.style || {}), STYLE_FIELDS);
    const all = el('button', 'dsmall', '↺ Reset every body part'); all.onclick = () => { delete anim.bones; delete anim.pose; delete anim.style; paintBone(); later(); }; box.appendChild(all);
  };
  sel.onchange = paintBone; paintBone();
  return paintBone;
}

// =============================================================== animations page
/** The rigged warrior's run, jump and idle numbers (1 = as the model moves by default); the preview below plays them live. */
const FX_GROUPS = ['idle', 'walking', 'running', 'crouch', 'jump'];
const FX_ICON = { idle: '🧍', walking: '🚶', running: '🏃', crouch: '🦆', jump: '⤴' };
export function animPage({ nav, detail, ctx }) {
  const { draft, refreshCount } = ctx;
  draft.anim.fx = draft.anim.fx || {};
  nav.innerHTML = ''; nav.appendChild(el('div', 'dgroup', '▼ Rigged warrior'));
  for (const g of FX_GROUPS) {
    const b = el('button', 'dnavitem' + ((ctx.fxSel || 'running') === g ? ' on' : ''));
    b.append(el('span', 'dnavic', FX_ICON[g]), el('span', 'dnavname', FX_INFO[g].title));
    if (JSON.stringify(draft.anim.fx[g] || {}) !== JSON.stringify((ctx.saved.anim.fx || {})[g] || {})) b.classList.add('chg');
    b.onclick = () => { ctx.fxSel = g; ctx.paint(); }; nav.appendChild(b);
  }
  nav.appendChild(el('div', 'dgroup', '▼ Stand-in knight (while the model loads)'));
  for (const [id, [name]] of Object.entries(ANIM_LABELS)) {
    const b = el('button', 'dnavitem' + (ctx.fxSel === id ? ' on' : '')); b.append(el('span', 'dnavname', name));
    if (draft.anim[id] !== undefined && draft.anim[id] !== ctx.saved.anim[id]) b.classList.add('chg');
    b.onclick = () => { ctx.fxSel = id; ctx.paint(); }; nav.appendChild(b);
  }
  const sel = ctx.fxSel || 'running';
  // picking a page also picks the preview that shows it
  if (ctx.fxShown !== sel) { ctx.fxShown = sel; }
  detail.innerHTML = '';
  const head = el('div', 'dhead'); head.appendChild(el('div', 'dtitle', FX_GROUPS.includes(sel) ? FX_INFO[sel].title : 'Stand-in knight'));
  const rs = el('button', 'dsmall', '↺ Defaults'); rs.onclick = () => { draft.anim = {}; ctx.paint(); }; head.appendChild(rs); detail.appendChild(head);
  detail.appendChild(el('div', 'dsummary', 'The warrior everyone sees is MMO’s rigged model. Pick Idle, Walk, Run, Crouch or Jump below and move a slider: the preview updates as you drag. “Keep for everyone” makes it live.'));
  const split = el('div', 'dmapwrap'); const left = el('div'); const stage = new Stage(380); left.appendChild(stage.canvas);
  const pv = ctx.pvAnim ||= { ...previewState(), speed: 7 };
  left.appendChild(previewBar(pv)); left.appendChild(el('div', 'dim', 'Drag to turn · wheel zooms to the mouse · double-click resets'));
  const right = el('div', 'dmapside'); split.append(left, right); detail.appendChild(split); ctx.stages.push(stage);

  const live = () => { applyKnightAnim(draft.anim); };
  live();
  const mount = () => {
    const kn = buildKnight(0x25437d); const g = new THREE.Group();
    if (kn) {
      const rifle = buildRifle(0, '#35e0ff', {}); const k = kn.userData.scale;
      rifle.scale.setScalar(0.82 / k);
      rifle.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0))); rifle.position.set(0, -0.62, 0.05);
      kn.userData.rig.armR.add(rifle);
      const turn = new THREE.Group(); turn.rotation.y = Math.PI; turn.add(kn); g.add(turn); // face the preview camera
      stage.tick = (t) => posePreview(kn, t, pv);
    } else {
      const w = buildWarrior(0x25437d, { outlines: true }); g.add(w);
      const rifle = buildRifle(0, '#35e0ff', {}); rifle.scale.setScalar(0.82);
      rifle.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0))); rifle.position.set(0, -0.52, 0.03);
      w.userData.rig.armR.add(rifle);
      stage.tick = (t) => poseWarrior(w, t, pv.speed, { ...DEFAULT_ANIM, ...draft.anim }, {});
    }
    stage.show(g, [0, 0.9, 0], [2.4, 1.4, 3.2]);
  };
  mount();
  if (!knightReady()) loadKnight().then((ok) => { if (ok && !stage.dead) mount(); });
  if (!knightReady()) right.appendChild(el('div', 'dim', 'The rigged model is still loading (or could not load): the stand-in knight is shown.'));

  if (FX_GROUPS.includes(sel)) {
    const info = FX_INFO[sel]; const store = (draft.anim.fx[sel] = draft.anim.fx[sel] || {});
    for (const [key, f] of Object.entries(info.fields)) {
      const holder = {}; Object.defineProperty(holder, key, { get: () => (store[key] !== undefined ? store[key] : 1), set: (v) => { store[key] = v; }, enumerable: true });
      right.appendChild(num(f.label, holder, key, [f.min, f.max, 0.05], () => { live(); refreshCount(); }, `${f.hint} · default 1`));
    }
  } else {
    const cur = (k) => (draft.anim[k] !== undefined ? draft.anim[k] : DEFAULT_ANIM[k]);
    const holder = {}; for (const k of Object.keys(ANIM_LABELS)) Object.defineProperty(holder, k, { get: () => cur(k), set: (v) => { draft.anim[k] = v; }, enumerable: true });
    const [label, hint] = ANIM_LABELS[sel];
    right.appendChild(num(label, holder, sel, ANIM_RANGE[sel], refreshCount, `${hint} · default ${DEFAULT_ANIM[sel]}`));
    right.appendChild(el('div', 'dim', 'These only move the simple stand-in knight that shows while the real model loads.'));
  }
}

// =============================================================== sounds page
export function soundsPage({ nav, detail, ctx }) {
  const { draft, items, api, say, paint, refreshCount } = ctx;
  nav.innerHTML = ''; nav.appendChild(el('div', 'dgroup', '▼ Events'));
  for (const [id, [name, sub]] of Object.entries(SOUND_LABELS)) {
    const b = el('button', 'dnavitem' + (ctx.soundSel === id ? ' on' : ''));
    b.append(el('span', 'dnavic', '🔊'), el('span', 'dnavname', name), el('small', '', draft.active.sounds[id] ? 'custom' : 'built-in'));
    if (JSON.stringify(draft.active.sounds[id]) !== JSON.stringify(ctx.saved.active.sounds[id])) b.classList.add('chg');
    b.title = sub; b.onclick = () => { ctx.soundSel = id; paint(); }; nav.appendChild(b);
  }
  nav.appendChild(el('div', 'dgroup', '▼ Uploaded sounds'));
  const files = items().filter((a) => a.kind === 'sound');
  if (!files.length) nav.appendChild(el('div', 'dim', 'Nothing uploaded yet.'));
  for (const f of files) {
    const b = el('div', 'dfile'); b.append(el('span', 'dnavname', f.name), el('small', '', `${Math.round(f.bytes / 1024)} KB`));
    const play = el('button', 'dsmall', '▶'); play.onclick = () => ctx.play(f.id, 1);
    const del = el('button', 'dsmall', '✕'); del.onclick = async () => { if (!confirm(`Delete “${f.name}”?`)) return; const r = await api('/api/admin/asset/delete', { id: f.id }); if (!r.ok) return say(r.error || 'Could not delete.'); ctx.setItems(r.items); for (const k of Object.keys(draft.active.sounds)) if (draft.active.sounds[k].id === f.id) delete draft.active.sounds[k]; ctx.saved.active = r.active; paint(); };
    b.append(play, del); nav.appendChild(b);
  }
  const ev = ctx.soundSel; const s = draft.active.sounds[ev]; const [name, sub] = SOUND_LABELS[ev];
  detail.innerHTML = '';
  const head = el('div', 'dhead'); head.appendChild(el('div', 'dtitle', name));
  const rs = el('button', 'dsmall', '↺ Back to built-in'); rs.onclick = () => { delete draft.active.sounds[ev]; paint(); }; head.appendChild(rs); detail.appendChild(head);
  const chips = el('div', 'dchips'); for (const t of [s ? `Custom: ${(items().find((x) => x.id === s.id) || {}).name || '?'}` : 'Built-in synthesized sound', `Plays when ${sub}`]) chips.appendChild(el('span', 'dchip', t)); detail.appendChild(chips);
  const pick = el('select'); const o0 = el('option', '', 'Built-in sound'); o0.value = ''; pick.appendChild(o0);
  for (const f of files) { const o = el('option', '', f.name); o.value = f.id; pick.appendChild(o); } pick.value = s ? s.id : '';
  pick.onchange = () => { if (pick.value) draft.active.sounds[ev] = { id: pick.value, vol: 1 }; else delete draft.active.sounds[ev]; paint(); };
  const row = el('div', 'dfield'); row.appendChild(el('span', 'dflabel', 'Use')); const r1 = el('span', 'dfright'); r1.appendChild(pick); row.appendChild(r1); detail.appendChild(row);
  if (s) {
    detail.appendChild(num('Volume', s, 'vol', [0, 2, 0.05], refreshCount, '1 = as uploaded'));
    const t = el('button', '', '▶ Test'); t.onclick = () => ctx.play(s.id, s.vol); const rr = el('div', 'dfield'); rr.appendChild(el('span', 'dflabel', '')); const r2 = el('span', 'dfright'); r2.appendChild(t); rr.appendChild(r2); detail.appendChild(rr);
  }
  const up = el('label', 'dupload'); up.textContent = '⬆ Upload a sound…'; const inp = el('input'); inp.type = 'file'; inp.accept = '.wav,.mp3,.ogg,audio/*'; inp.style.display = 'none'; up.appendChild(inp);
  inp.onchange = async () => { const r = await upload(api, 'sound', inp.files[0], say); inp.value = ''; if (!r) return; ctx.setItems(r.items); draft.active.sounds[ev] = { id: r.item.id, vol: 1 }; paint(); };
  detail.appendChild(up);
  dropZone(detail, async (f, kind) => {
    if (kind !== 'sound') return say(kind === 'model' ? 'That is a model: drop it on the Models page.' : 'Drop a .wav, .mp3 or .ogg file.');
    const r = await upload(api, 'sound', f, say); if (!r) return;
    ctx.setItems(r.items); draft.active.sounds[ev] = { id: r.item.id, vol: 1 }; paint();
  }, 'Drop a sound to use it for ' + name);
  detail.appendChild(el('div', 'dim', `.wav, .mp3 or .ogg, up to ${ctx.limits.soundBytes / 1024} KB. Short sounds work best. Press “Keep for everyone” at the top to make it live.`));
}
export { previewSound, live };
