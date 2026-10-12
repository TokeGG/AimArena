// Dev panel pages for Aim Arena's assets, laid out like MMO Arena's Models / Animations / Sounds pages:
// a 3D preview you can orbit, upload and placement controls for the body and the gun, animation numbers on the walking knight,
// and a sound per event. Each page draws into the panel's detail area and edits the shared `draft`.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildWarrior, poseWarrior, DEFAULT_ANIM } from '/warrior.js';
import { buildRifle } from '/weapon.js';
import { previewModel, preloadModel, previewSound, state as live } from '/assets.js';

const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
export const SOUND_LABELS = { shot: ['Gun shot', 'every time you fire'], hit: ['Hit', 'you hit a body'], headshot: ['Headshot', 'you hit a head'], kill: ['Kill', 'you take someone down'], death: ['Overkill hit', 'the heavy hit sound'], dash: ['Dash', 'a dash goes off'], heal: ['Heal', 'a heal goes off'], shield: ['Shield', 'a shield goes up'] };
export const ANIM_LABELS = { stride: ['Leg swing', 'how far the legs swing'], armSwing: ['Arm swing', 'arm swing when the gun is down'], bob: ['Body bob', 'up and down while running'], gunRaise: ['Gun arm raise', 'how high the gun arm is held'], offHand: ['Off-hand raise', 'the other hand on the handguard'], lean: ['Forward lean', 'lean into a run'], crouch: ['Crouch height', 'how low a crouch goes (1 = standing)'], speed: ['Step speed', 'how fast the legs move'] };
export const ANIM_RANGE = { stride: [0, 1.4, 0.05], armSwing: [0, 1, 0.05], bob: [0, 0.12, 0.005], gunRaise: [0.4, 1.6, 0.02], offHand: [0.4, 1.6, 0.02], lean: [-0.2, 0.4, 0.01], crouch: [0.5, 1, 0.01], speed: [0.4, 2.5, 0.05] };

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
    this.controls = new OrbitControls(this.camera, this.canvas); this.controls.target.set(0, 0.9, 0); this.controls.enableDamping = true; this.controls.autoRotate = true; this.controls.autoRotateSpeed = 1.2;
    this.controls.addEventListener('start', () => { this.controls.autoRotate = false; });
    this.obj = null; this.tick = null; this.dead = false;
    const loop = (now) => { if (this.dead || !this.canvas.isConnected) { this.dispose(); return; } this.controls.update(); if (this.tick) this.tick(now / 1000); this.renderer.render(this.scene, this.camera); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }
  show(obj, target = [0, 0.9, 0], dist = [2.4, 1.6, 3.4]) {
    if (this.obj) this.scene.remove(this.obj); this.obj = obj; if (obj) this.scene.add(obj);
    this.controls.target.set(...target); this.camera.position.set(...dist);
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

// =============================================================== models page
export function modelsPage({ nav, detail, ctx }) {
  const { draft, items, api, say, paint, refreshCount } = ctx;
  nav.innerHTML = '';
  const slots = [['body', 'Player body', 'the soldier everyone sees'], ['gun', 'Gun', 'held in the hand and in first person']];
  nav.appendChild(el('div', 'dgroup', '▼ Slots'));
  for (const [id, name, sub] of slots) {
    const b = el('button', 'dnavitem' + (ctx.modelSlot === id ? ' on' : ''));
    const using = draft.active[id];
    b.append(el('span', 'dnavic', id === 'body' ? '🧍' : '🔫'), el('span', 'dnavname', name), el('small', '', using ? 'custom' : 'built-in'));
    if (JSON.stringify(using) !== JSON.stringify(ctx.saved.active[id])) b.classList.add('chg');
    b.title = sub; b.onclick = () => { ctx.modelSlot = id; paint(); }; nav.appendChild(b);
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
  detail.innerHTML = '';
  const head = el('div', 'dhead'); head.appendChild(el('div', 'dtitle', slot === 'body' ? 'Player body' : 'Gun'));
  const rs = el('button', 'dsmall', '↺ Back to built-in'); rs.onclick = () => { draft.active[slot] = null; paint(); }; head.appendChild(rs); detail.appendChild(head);
  const chips = el('div', 'dchips');
  for (const t of [a ? `Custom: ${(items().find((x) => x.id === a.id) || {}).name || '?'}` : slot === 'body' ? 'Built-in: the Warrior' : 'Built-in: the AK', slot === 'body' ? 'Fits 1.8 m tall' : 'Barrel points forward']) chips.appendChild(el('span', 'dchip', t));
  detail.appendChild(chips);

  const split = el('div', 'dmapwrap');
  const left = el('div'); const stage = new Stage(380); left.appendChild(stage.canvas); left.appendChild(el('div', 'dim', 'Drag to turn · wheel to zoom'));
  const right = el('div', 'dmapside');
  split.append(left, right); detail.appendChild(split);
  ctx.stages.push(stage);

  const showCurrent = async () => {
    const g = new THREE.Group();
    if (a) { const src = await preloadModel(a.id); const m = src ? previewModel(a, slot) : null; if (m) g.add(m); else say('That file could not be read as a model.'); }
    else if (slot === 'body') { const w = buildWarrior(0x25437d, { outlines: true }); poseWarrior(w, 0, 0, { ...DEFAULT_ANIM }, { holdingGun: false }); g.add(w); }
    else { const r = buildRifle(0, '#35e0ff', {}); r.scale.setScalar(1); r.position.y = 0.9; g.add(r); }
    stage.show(g, slot === 'body' ? [0, 0.9, 0] : [0, 0.9, 0], slot === 'body' ? [2.4, 1.6, 3.4] : [1.4, 1.3, 1.8]);
  };
  showCurrent();

  const pick = el('select'); const o0 = el('option', '', slot === 'body' ? 'Built-in Warrior' : 'Built-in AK'); o0.value = ''; pick.appendChild(o0);
  for (const f of files) { const o = el('option', '', f.name); o.value = f.id; pick.appendChild(o); }
  pick.value = a ? a.id : '';
  pick.onchange = () => { draft.active[slot] = pick.value ? { id: pick.value, scale: 1, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 } : null; paint(); };
  const row = el('div', 'dfield'); row.appendChild(el('span', 'dflabel', 'Use')); const r1 = el('span', 'dfright'); r1.appendChild(pick); row.appendChild(r1); right.appendChild(row);
  const up = el('label', 'dupload'); up.textContent = '⬆ Upload a .glb…'; const inp = el('input'); inp.type = 'file'; inp.accept = '.glb,model/gltf-binary'; inp.style.display = 'none'; up.appendChild(inp);
  inp.onchange = async () => { const r = await upload(api, 'model', inp.files[0], say); inp.value = ''; if (!r) return; ctx.setItems(r.items); draft.active[slot] = { id: r.item.id, scale: 1, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 }; paint(); };
  right.appendChild(up);
  right.appendChild(el('div', 'dim', `Binary glTF only, up to ${ctx.limits.modelBytes / 1024} KB. Models without a rig stand still; the body loses the knight's walk.`));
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

// =============================================================== animations page
export function animPage({ nav, detail, ctx }) {
  const { draft, refreshCount } = ctx;
  nav.innerHTML = ''; nav.appendChild(el('div', 'dgroup', '▼ Warrior'));
  for (const [id, [name]] of Object.entries(ANIM_LABELS)) { const b = el('button', 'dnavitem' + (ctx.animSel === id ? ' on' : ''), name); b.firstChild.replaceWith(el('span', 'dnavname', name)); if (draft.anim[id] !== undefined && draft.anim[id] !== ctx.saved.anim[id]) b.classList.add('chg'); b.onclick = () => { ctx.animSel = id; ctx.paint(); }; nav.appendChild(b); }
  detail.innerHTML = '';
  const head = el('div', 'dhead'); head.appendChild(el('div', 'dtitle', 'Warrior animation'));
  const rs = el('button', 'dsmall', '↺ Defaults'); rs.onclick = () => { draft.anim = {}; ctx.paint(); }; head.appendChild(rs); detail.appendChild(head);
  detail.appendChild(el('div', 'dsummary', 'The knight’s walk, run and gun hold, played live below. Changes show at once; “Keep for everyone” makes them live. Only the built-in Warrior uses these.'));
  const split = el('div', 'dmapwrap'); const left = el('div'); const stage = new Stage(380); left.appendChild(stage.canvas);
  const modes = el('div', 'dmapbar'); let speed = 5;
  for (const [label, v] of [['Idle', 0], ['Walk', 3], ['Run', 7]]) { const b = el('button', label === 'Run' ? 'on' : '', label); b.onclick = () => { speed = v; for (const x of modes.children) x.classList.remove('on'); b.classList.add('on'); }; modes.appendChild(b); }
  speed = 7; left.appendChild(modes);
  const right = el('div', 'dmapside'); split.append(left, right); detail.appendChild(split); ctx.stages.push(stage);
  const w = buildWarrior(0x25437d, { outlines: true }); const g = new THREE.Group(); g.add(w);
  const rifle = buildRifle(0, '#35e0ff', {}); rifle.scale.setScalar(0.82);
  rifle.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0))); rifle.position.set(0, -0.52, 0.03);
  w.userData.rig.armR.add(rifle);
  stage.show(g, [0, 0.9, 0], [2.4, 1.4, 3.2]);
  stage.tick = (t) => poseWarrior(w, t, speed, { ...DEFAULT_ANIM, ...draft.anim }, {});
  const cur = (k) => (draft.anim[k] !== undefined ? draft.anim[k] : DEFAULT_ANIM[k]);
  const holder = {}; for (const k of Object.keys(ANIM_LABELS)) Object.defineProperty(holder, k, { get: () => cur(k), set: (v) => { draft.anim[k] = v; }, enumerable: true });
  for (const [k, [label, hint]] of Object.entries(ANIM_LABELS)) right.appendChild(num(label, holder, k, ANIM_RANGE[k], refreshCount, `${hint} · default ${DEFAULT_ANIM[k]}`));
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
  detail.appendChild(el('div', 'dim', `.wav, .mp3 or .ogg, up to ${ctx.limits.soundBytes / 1024} KB. Short sounds work best. Press “Keep for everyone” at the top to make it live.`));
}
export { previewSound, live };
