// Dev panel pages for Aim Arena's assets, laid out like MMO Arena's Models / Animations / Sounds pages:
//  - Models: the four soldiers (urban, tactical, raider, shadow) and the pistol in one two-pane view (modelwin.js): box editor with joint dots, arrows and limits
//    (boxeditor.js), clips to play, copy / paste / mirror / apply to all bodies, undo, change list, "use in this session", and upload of your own model.
//  - Animations: the motion numbers (walk, run, crouch, jump, shoot recoil, skill ready, death) and each body's pose and style, edit next to as-shipped.
//  - Sounds: every sound the game makes, with volume, pitch, on / off, a file to replace it, a waveform with its loudness and a Play button.
// Each page draws into the panel's detail area and edits the shared `draft`.
import * as THREE from 'three';
import { buildWarrior, poseWarrior, DEFAULT_ANIM } from '/warrior.js';
import { buildRifle } from '/weapon.js';
import { makeBoxEditor } from '/boxeditor.js';
import { BONE_GROUPS, BONE_LABEL, BONE_FIELDS, POSE_FIELDS, STYLE_FIELDS, HOLD_FIELDS, GUN_FIELDS, GRIP_FIELDS, HAND_FIELDS, FX_INFO, getGun, getGunReady, setGun, migrateAnim, setActiveBody } from '/rigfx.js';
import { buildKnight, loadKnight, poseKnight, applyKnightAnim, knightReady, loadCustomRig } from '/knight.js';
import { previewModel, preloadModel, previewSound, soundSamples, bumpAssetVer, state as live } from '/assets.js';
import { makeFpEditor } from '/fpedit.js';
import { Stage, ModelView, CLIPS, newPv, givePistol, el, makeWindow } from '/modelwin.js';
import { BODY_IDS, BODY_NAMES, SECTIONS, SECTION_NAMES, bodyStore, makeHistory, changeList, copyBody, pasteBody, mirrorPart, mirrorAll, applyToAll, resetBody, resetAll, resetPistol, bodyEdited, inspectModel, clone, pruneEmpty, liveStore, copyState, STATES, replaceIn } from '/modeledit.js';
import { clipsPage } from '/clipui.js';
import { vfxPage } from '/vfxedit.js';
import { SOUND_CATALOG, SOUND_GROUPS, playSteps, stepsLength } from '/soundcat.js';

export { Stage };
export const SOUND_LABELS = Object.fromEntries(Object.entries(SOUND_CATALOG).map(([id, c]) => [id, [c.name, c.when]]));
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

const toB64 = (buf) => { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const readBuf = (file) => new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = no; fr.readAsArrayBuffer(file); });

/** Send an uploaded model: a .glb or a game .pak is checked first (standard skeleton or plain model) and sent as a .glb. Returns { r, report } or null. */
async function uploadModel(api, file, say, ctx) {
  if (!file) return null;
  const buf = await readBuf(file);
  const report = inspectModel(buf);
  if (!report.ok) { say(report.error); return null; }
  say(`Uploading ${file.name}…`);
  const r = await api('/api/admin/asset', { kind: 'model', name: file.name.replace(/\.[^.]+$/, ''), data: toB64(report.glb) });
  if (!r.ok) { say(r.error || 'Upload failed.'); return null; }
  (ctx.reports ||= {})[r.item.id] = report;
  say(`Uploaded “${r.item.name}”${report.rigged ? ': it has the standard skeleton, so it can be posed like the built-in soldiers.' : report.skinned ? `: it has a skeleton but is missing ${report.missing.length} of the ${report.of} standard bones, so it will stand still.` : ': a plain model without a skeleton, it will stand still.'}`);
  return { r, report };
}
/** The card that says what an uploaded model is. */
function reportCard(rep) {
  const box = el('div', 'dsummary'); box.style.cssText = 'border:1px solid #3d3352;border-radius:8px;padding:8px 10px;margin:8px 0;line-height:1.5';
  if (!rep) { box.textContent = 'Reading the file…'; return box; }
  const line = (ok, text) => { const d = el('div'); d.append(el('b', '', ok ? '✓ ' : '• '), text); d.style.color = ok ? '#9be8a8' : '#e0b341'; box.appendChild(d); };
  line(rep.rigged, rep.rigged ? `Rigged: all ${rep.of} standard bones found. It moves with the idle, walk, run, crouch, jump, shoot, ready and death motions.` : rep.skinned ? `Has a skeleton, but ${rep.missing.length} of the ${rep.of} standard bones are missing (${rep.missing.slice(0, 6).join(', ')}${rep.missing.length > 6 ? '…' : ''}). Rename the bones to the standard names to animate it.` : 'No skeleton: it stands still. To animate it, rig it with the standard bones (hips, spine, chest, neck, head, shoulder / upperarm / forearm / hand and thigh / shin / foot, left and right).');
  const info = el('div', 'dim'); info.textContent = `${rep.tris.toLocaleString()} triangles · ${rep.materials} material${rep.materials === 1 ? '' : 's'} · ${rep.textures} texture${rep.textures === 1 ? '' : 's'}${rep.size ? ` · ${rep.size[0]} × ${rep.size[1]} × ${rep.size[2]} m` : ''}${rep.animations ? ` · ${rep.animations} clip${rep.animations === 1 ? '' : 's'} of its own (not used: the game plays its own motions)` : ''}`;
  box.appendChild(info); return box;
}

const SCOPES = [['all', 'Everything of this body', SECTIONS], ['bones', 'Body parts only', ['bones']], ['hold', 'Gun hold only', ['hold']], ['grip', 'Grip offset only', ['grip']], ['feel', 'Pose and style', ['pose', 'style']], ['hands', 'Hand targets (IK) and fingers', ['ik', 'fingers', 'kin']], ['fingers', 'Fingers only', ['fingers']], ['fp', 'First-person pistol and hands', ['gun', 'gunReady', 'handR', 'handL', 'handRReady', 'handLReady']]];
const BODY_COLOR = 0x25437d;

// =============================================================== models page
export function modelsPage({ nav, detail, ctx }) {
  window.__ctx = ctx;
  const { draft, items, api, say, paint, refreshCount } = ctx;
  nav.innerHTML = '';
  if (!draft.anim.v3) { replaceIn(draft.anim, migrateAnim(draft.anim)); } if (!ctx.saved.anim.v3) replaceIn(ctx.saved.anim, migrateAnim(ctx.saved.anim)); // the skill-ready numbers are their own from here on
  if (!ctx.hist || ctx.hist.anim !== draft.anim) { ctx.hist = makeHistory(draft.anim); ctx.hist.anim = draft.anim; }
  const hist = ctx.hist;
  const slots = [['body', 'Player body', 'the soldier everyone sees'], ['gun', 'Pistol', 'held in the hand and in first person']];
  nav.appendChild(el('div', 'dgroup', '▼ Slots'));
  for (const [id, name, sub] of slots) {
    const b = el('button', 'dnavitem' + (ctx.modelSlot === id ? ' on' : ''));
    const using = draft.active[id];
    b.append(el('span', 'dnavic', id === 'body' ? '🧍' : '🔫'), el('span', 'dnavname', name), el('small', '', using ? 'custom' : 'built-in'));
    if (JSON.stringify(using) !== JSON.stringify(ctx.saved.active[id])) b.classList.add('chg');
    b.title = sub; b.onclick = () => { ctx.modelSlot = id; paint(); }; nav.appendChild(b);
  }
  nav.appendChild(el('div', 'dgroup', ctx.modelSlot === 'gun' ? '▼ Held by' : '▼ Built-in bodies'));
  for (const id of BODY_IDS) {
    const b = el('button', 'dnavitem' + ((ctx.bodyLook || 'urban') === id ? ' on' : '')); b.append(el('span', 'dnavic', '🧍'), el('span', 'dnavname', BODY_NAMES[id]));
    if (bodyEdited(draft.anim, id)) b.appendChild(el('small', '', 'edited'));
    if (JSON.stringify(bodyStore(clone(draft.anim), id)) !== JSON.stringify(bodyStore(clone(ctx.saved.anim), id))) b.classList.add('chg');
    b.onclick = () => { ctx.bodyLook = id; paint(); }; nav.appendChild(b);
  }
  nav.appendChild(el('div', 'dgroup', '▼ Uploaded models'));
  const files = items().filter((a) => a.kind === 'model');
  if (!files.length) nav.appendChild(el('div', 'dim', 'Nothing uploaded yet. Drop a .glb (or a game .pak) on the page.'));
  for (const f of files) {
    const b = el('div', 'dfile'); const rep = (ctx.reports || {})[f.id];
    b.append(el('span', 'dnavname', f.name), el('small', '', `${rep ? (rep.rigged ? 'rigged · ' : 'static · ') : ''}${Math.round(f.bytes / 1024)} KB`));
    const del = el('button', 'dsmall', '✕'); del.title = 'Delete this file'; del.onclick = async () => { if (!confirm(`Delete “${f.name}”?`)) return; const r = await api('/api/admin/asset/delete', { id: f.id }); if (!r.ok) return say(r.error || 'Could not delete.'); ctx.setItems(r.items); for (const k of ['body', 'gun']) if (draft.active[k] && draft.active[k].id === f.id) draft.active[k] = null; ctx.saved.active = r.active; paint(); };
    b.appendChild(del); nav.appendChild(b);
  }

  const slot = ctx.modelSlot; const a = draft.active[slot];
  const look = ctx.bodyLook || 'urban';
  detail.innerHTML = '';
  const head = el('div', 'dhead'); head.appendChild(el('div', 'dtitle', slot === 'body' ? (a ? 'Player body' : `Player body: ${BODY_NAMES[look]}`) : `Pistol (held by the ${BODY_NAMES[look]})`));
  if (a) { const rs = el('button', 'dsmall', '↺ Back to built-in'); rs.onclick = () => { draft.active[slot] = null; paint(); }; head.appendChild(rs); }
  detail.appendChild(head);
  const chips = el('div', 'dchips');
  for (const t of [a ? `Custom: ${(items().find((x) => x.id === a.id) || {}).name || '?'}` : slot === 'body' ? `Built-in: the ${BODY_NAMES[look]}` : 'Built-in: the Glock', slot === 'body' ? 'Fits 1.8 m tall' : 'Barrel points forward', 'Looks only: never changes a match']) chips.appendChild(el('span', 'dchip', t));
  detail.appendChild(chips);

  // dropping a file anywhere on the page uploads it
  const useUpload = async (file) => { const up = await uploadModel(api, file, say, ctx); if (!up) return; ctx.setItems(up.r.items); draft.active[slot] = { id: up.r.item.id, scale: 1, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 }; paint(); };
  dropZone(detail, async (f, kind) => {
    if (kind !== 'model' && !/\.pak$/i.test(f.name)) return say(kind === 'sound' ? 'That is a sound: drop it on the Sounds page.' : 'Drop a .glb model (or a .pak made for the game).');
    await useUpload(f);
  }, 'Drop a .glb or .pak to use it as the ' + (slot === 'body' ? 'player body' : 'pistol'));

  const pickRow = el('div', 'dmapbar');
  const pick = el('select'); const o0 = el('option', '', slot === 'body' ? `Built-in ${BODY_NAMES[look]}` : 'Built-in Glock'); o0.value = ''; pick.appendChild(o0);
  for (const f of files) { const o = el('option', '', f.name); o.value = f.id; pick.appendChild(o); }
  pick.value = a ? a.id : '';
  pick.onchange = () => { draft.active[slot] = pick.value ? { id: pick.value, scale: 1, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 } : null; paint(); };
  const up = el('label', 'dupload'); up.textContent = '⬆ Upload a .glb / .pak…'; up.style.margin = '0'; const inp = el('input'); inp.type = 'file'; inp.accept = '.glb,.pak,model/gltf-binary'; inp.style.display = 'none'; up.appendChild(inp);
  inp.onchange = async () => { const f = inp.files[0]; inp.value = ''; await useUpload(f); };
  pickRow.append(el('b', 'mw2-lab', 'Use'), pick, up); detail.appendChild(pickRow);
  detail.appendChild(el('div', 'dim', `Binary glTF only, up to ${ctx.limits.modelBytes / 1024} KB. A body with the standard skeleton (hips, spine, chest, neck, head, shoulder, upper arm, forearm, hand, thigh, shin, foot on both sides) is posed with the game's own motions; anything else stands still.`));

  if (a) customView(detail, ctx, slot, a, look);
  if (!a || slot === 'gun') editorView(detail, ctx, slot, look);
  pruneEmpty(draft.anim); refreshCount();
}

/** An uploaded model in use: its report, a preview (animated when it has the standard skeleton) and the placement numbers. */
function customView(detail, ctx, slot, a, look) {
  const { draft, items, say, refreshCount } = ctx;
  const holder = el('div'); detail.appendChild(holder);
  const rep = (ctx.reports || {})[a.id];
  holder.appendChild(reportCard(rep));
  if (!rep) fetch(`/api/asset/${a.id}`).then((r) => r.arrayBuffer()).then((buf) => { (ctx.reports ||= {})[a.id] = inspectModel(buf); if (holder.isConnected) holder.firstChild.replaceWith(reportCard(ctx.reports[a.id])); }).catch(() => {});
  const split = el('div', 'dmapwrap'); const left = el('div'); const stage = new Stage(420, 420); left.appendChild(stage.canvas); left.appendChild(el('div', 'dim', 'Drag to turn · wheel zooms to the mouse · double-click resets'));
  const right = el('div', 'dmapside'); split.append(left, right); detail.appendChild(split); ctx.stages.push(stage);
  let mv = null;
  const show = async () => {
    const g = new THREE.Group(); const src = await preloadModel(a.id);
    const m = src ? previewModel(a, slot) : null; if (m) g.add(m); else say('That file could not be read as a model.');
    stage.show(g, [0, 0.9, 0], slot === 'body' ? [2.4, 1.6, 3.4] : [1.4, 1.3, 1.8], true);
  };
  show();
  const change = () => { refreshCount(); show(); };
  if (slot === 'body' && rep && rep.rigged) right.appendChild(el('div', 'dim', 'This body has the standard skeleton, so the game fits it to the soldier’s height and moves it with the built-in motions: no placement is needed.'));
  else {
    right.appendChild(el('div', 'dsec', 'Placement'));
    right.appendChild(num('Size', a, 'scale', [0.1, 5, 0.02], change, '1 = fitted'));
    for (const k of ['x', 'y', 'z']) right.appendChild(num(k.toUpperCase() + ' offset', a, k, [-2, 2, 0.01], change));
    right.appendChild(num('Turn (yaw)', a, 'yaw', [-180, 180, 1], change, 'degrees'));
    right.appendChild(num('Tilt (pitch)', a, 'pitch', [-180, 180, 1], change, 'degrees'));
    right.appendChild(num('Roll', a, 'roll', [-180, 180, 1], change, 'degrees'));
  }
  right.appendChild(el('div', 'dim', 'Press “Keep for everyone” at the top to make it live. In a match this model shows as it is placed here; the built-in soldiers keep their motions.'));
  if (slot === 'body' && rep && rep.rigged) { // a rigged upload can also be watched playing the game's motions
    const box = el('div'); detail.appendChild(box); box.appendChild(el('div', 'dsec', 'Playing the game’s motions'));
    loadCustomRig(a.id).then((key) => {
      if (!key || !box.isConnected) return box.appendChild(el('div', 'dim', 'Could not pose this model.'));
      const pv = ctx.pv ||= newPv('idle');
      mv = new ModelView({ pv, tags: ['Your model', 'Built-in soldier'], noCompare: true, rightSide: 'shipped', build: (side) => { try { const kn = buildKnight(BODY_COLOR, side === 'shipped' ? { shipped: true } : undefined, side === 'shipped' ? look : key); if (!kn) return null; givePistol(kn); return { kn, shipped: false }; } catch { return null; } } });
      box.appendChild(mv.root); ctx.stages.push(mv); mv.refresh(false);
      box.appendChild(el('div', 'dim', 'Edits to the body parts of an uploaded model are not saved: pick a built-in soldier to pose its parts.'));
    });
  }
}

/** The editor: the two-pane view with the box editor, the tool rows, the change list and the exact numbers. */
function editorView(detail, ctx, slot, look) {
  const { draft, say, refreshCount } = ctx; const hist = ctx.hist;
  const rigAnim = liveStore(() => bodyStore(draft.anim, look));
  const pv = ctx.pv ||= newPv('idle');
  const stateNow = () => (ctx.editState === 'ready' ? 'ready' : 'rest'); pv.ready = stateNow() === 'ready';
  let boxes = null, timer = 0, sliders = null, preselect = slot === 'gun';
  const build = (side) => {
    setActiveBody(look); const shipped = side === 'shipped'; const keep = getGun(), keepR = getGunReady(); if (shipped) setGun({}, {});
    const keepG = live.active.gun; live.active.gun = draft.active.gun; // the pistol on show is the one being edited, saved or not
    try { const kn = buildKnight(BODY_COLOR, shipped ? { shipped: true } : undefined, look); if (!kn) return null; givePistol(kn); return { kn, shipped }; } finally { live.active.gun = keepG; if (shipped) setGun(keep, keepR); }
  };
  if (draft.active.gun) preloadModel(draft.active.gun.id).then(() => { if (ctx.mv && ctx.mv.root.isConnected) ctx.mv.refresh(); });
  const mv = new ModelView({ build, pv, tags: ['Edit', 'In the game'], shippedLabel: 'shipped', onPv: () => { ctx.editState = pv.ready ? 'ready' : 'rest'; paintState(); boxes && boxes.refresh(); sliders && sliders(); } });
  ctx.stages.push(mv); ctx.mv = mv; window.__mv = mv; window.__draft = draft;
  // the model view is its own window (move it, resize it, close it), like MMO's; the numbers, changes and the rest stay on the page
  const note = el('div', 'dsummary'); note.style.cssText = 'border:1px solid #5a4a8a;border-radius:8px;padding:8px 10px;margin:8px 0';
  const reopen = el('button', 'dgold', 'Show the model view'); reopen.onclick = () => { ctx.winClosed = false; ctx.paint(); };
  const closedNote = () => { note.textContent = 'The model view is closed. '; note.appendChild(reopen); };
  const win = ctx.winClosed ? makeWindow({ title: 'Model view', key: 'models' }) : makeWindow({ title: 'Model view', key: 'models', onClose: () => { ctx.winClosed = true; mv.dispose(); closedNote(); } });
  if (ctx.winClosed) { win.root.remove(); win.open = false; mv.dispose(); closedNote(); } else note.textContent = 'The model view is open in its own window: drag its bar to move it, pull its corner to resize it, ✕ closes it.';
  ctx.stages.push({ dispose() { win.open = false; win.root.remove(); } }); window.__win = win; detail.appendChild(note);
  const rebuild = () => { if (!mv.root.isConnected) return; applyKnightAnim(draft.anim); if (!knightReady(look)) { loadKnight(look).then((ok) => { if (ok && mv.root.isConnected) rebuild(); }); mv.leftPane.querySelector('.mw2-tag').textContent = 'Loading the model…'; return; } mv.refresh(); };

  // ---- which state is being edited: one-handed hold or skill-ready two-handed hold, each with its own numbers
  const stateBar = el('div', 'mw2'); stateBar.style.marginBottom = '0'; const sb = el('div', 'mw2-tools'); stateBar.appendChild(sb);
  const stateName = (id) => STATES.find((x) => x[0] === id)[1];
  function paintState() {
    sb.innerHTML = ''; sb.append(el('b', 'mw2-lab', 'Editing:'));
    for (const [id, label] of STATES) { const b = el('button', 'dsmall' + (stateNow() === id ? ' on' : ''), label); b.title = 'Edit the body parts, grip and pistol numbers of this hold. The other hold keeps its own.'; b.onclick = () => setState(id); sb.appendChild(b); }
    const other = stateNow() === 'rest' ? 'ready' : 'rest';
    const cp = el('button', 'dsmall', `⎘ Copy from ${stateName(other).toLowerCase()}`); cp.title = 'Copies the other hold’s body-part, grip and pistol numbers onto this one (this body; the pistol for all bodies)'; cp.onclick = () => { if (!confirm(`Replace the ${stateName(stateNow()).toLowerCase()} numbers with a copy of the ${stateName(other).toLowerCase()} ones?`)) return; copyState(draft.anim, look, other, stateNow()); afterBulk(`Copy ${stateName(other)} to ${stateName(stateNow())}`); };
    sb.append(cp, el('small', 'dim', 'Each hold keeps its own body-part, grip and pistol numbers. In the game the pistol moves smoothly from one to the other as the hand comes up.'));
  }
  function setState(id) { ctx.editState = id; pv.ready = id === 'ready'; fp && fp.refresh(); mv.readyBox.checked = pv.ready; pv.stamp = (pv.stamp || 0) + 1; paintState(); boxes && boxes.refresh(); sliders && sliders(); rebuild(); }
  paintState();
  // ---- View: third person (the soldier) or first person (the viewmodel the player sees: pistol and both hands)
  const viewBar = el('div', 'mw2'); viewBar.style.marginBottom = '0'; const vb = el('div', 'mw2-tools'); viewBar.appendChild(vb);
  let fp = null; const fpHost = el('div'); fpHost.style.display = 'none';
  const viewNow = () => (ctx.editView === 'first' ? 'first' : 'third');
  function paintView() {
    vb.innerHTML = ''; vb.append(el('b', 'mw2-lab', 'View:'));
    for (const [id, label, tip] of [['third', 'Third person', 'The soldier as other players see it'], ['first', 'First person', 'The pistol and hands as you see them when you play: click the pistol or a hand to edit it']]) { const b = el('button', 'dsmall' + (viewNow() === id ? ' on' : ''), label); b.title = tip; b.onclick = () => setView(id); vb.appendChild(b); }
    vb.appendChild(el('small', 'dim', viewNow() === 'first' ? 'Click the pistol, the muzzle flash or a hand in the picture to pick it.' : 'Click a box or joint dot on the soldier to pick it.'));
  }
  function ensureFp() { if (fp) return fp; fp = makeFpEditor({ el, root: rigAnim, bodyRoot: rigAnim, state: stateNow, look: () => ({ model: look }), onEdit: (final) => { applyKnightAnim(draft.anim); refreshCount(); clearTimeout(timer); timer = setTimeout(() => { if (final) { hist.commit('Edit first person'); paintChanges(); syncUndo(); sliders && sliders(); } }, final ? 0 : 50); } }); fpHost.appendChild(fp.root); ctx.stages.push({ dispose() { fp && fp.dispose(); } }); window.__fp = fp; return fp; }
  function setView(v) { ctx.editView = v; if (v === 'first') ensureFp(); mv.root.style.display = v === 'first' ? 'none' : ''; fpHost.style.display = v === 'first' ? '' : 'none'; paintView(); }
  win.body.append(viewBar);
  win.body.appendChild(stateBar);
  // ---- tool rows
  const rows = el('div', 'mw2'); rows.style.marginBottom = '0'; const bar1 = el('div', 'mw2-tools'), bar2 = el('div', 'mw2-tools'); rows.append(bar1, bar2);
  const undo = el('button', 'dsmall', '↶ Undo'), redo = el('button', 'dsmall', '↷ Redo');
  const syncUndo = () => { undo.disabled = !hist.canUndo(); redo.disabled = !hist.canRedo(); undo.title = hist.canUndo() ? `Undo: ${hist.label()}` : 'Nothing to undo'; redo.title = hist.canRedo() ? 'Redo' : 'Nothing to redo'; };
  const afterBulk = (label) => { hist.commit(label); refreshCount(); rebuild(); sliders && sliders(); paintChanges(); syncUndo(); boxes && boxes.refresh(); };
  undo.onclick = () => { if (hist.undo()) { refreshCount(); rebuild(); sliders && sliders(); paintChanges(); syncUndo(); boxes && boxes.refresh(); } };
  redo.onclick = () => { if (hist.redo()) { refreshCount(); rebuild(); sliders && sliders(); paintChanges(); syncUndo(); boxes && boxes.refresh(); } };
  const scope = el('select', 'wide'); scope.title = 'What copy, paste and apply to all take'; for (const [id, label] of SCOPES) scope.appendChild(new Option(label, id));
  const secs = () => SCOPES.find((x) => x[0] === scope.value)[2];
  const copy = el('button', 'dsmall', '⎘ Copy'), paste = el('button', 'dsmall', '⎗ Paste'), all = el('button', 'dsmall', '⇉ Apply to all bodies');
  copy.title = 'Copy these numbers of the body on show'; copy.onclick = () => { ctx.clip = { from: look, secs: secs(), data: copyBody(draft.anim, look, secs()) }; paste.disabled = false; say(`Copied ${SCOPES.find((x) => x[0] === scope.value)[1].toLowerCase()} of the ${BODY_NAMES[look]}.`); };
  paste.title = 'Paste what was copied onto the body on show'; paste.disabled = !ctx.clip; paste.onclick = () => { pasteBody(draft.anim, look, ctx.clip.data, ctx.clip.secs); afterBulk(`Paste onto ${BODY_NAMES[look]}`); say(`Pasted onto the ${BODY_NAMES[look]}.`); };
  all.title = 'Give every other body these numbers'; all.onclick = () => { if (!confirm(`Copy the ${BODY_NAMES[look]}’s ${SCOPES.find((x) => x[0] === scope.value)[1].toLowerCase()} onto the other three bodies?`)) return; applyToAll(draft.anim, look, secs()); afterBulk('Apply to all bodies'); say('Done: the other bodies now have these numbers.'); };
  const mirL = el('button', 'dsmall', '⇋ Left → right'), mirR = el('button', 'dsmall', '⇋ Right → left');
  mirL.title = 'Copy every left limb’s numbers onto the right limb, mirrored'; mirL.onclick = () => { mirrorAll(draft.anim, look, 'l'); afterBulk('Mirror left to right'); };
  mirR.title = 'Copy every right limb’s numbers onto the left limb, mirrored'; mirR.onclick = () => { mirrorAll(draft.anim, look, 'r'); afterBulk('Mirror right to left'); };
  const mirOne = el('button', 'dsmall', '⇋ This part'); mirOne.title = 'Copy the picked part’s numbers onto its twin on the other side, mirrored'; mirOne.onclick = () => { const sel = boxes && boxes.selected(); if (!sel || !mirrorPart(draft.anim, look, sel)) return say('Pick a part with a twin (an arm or a leg part) that has numbers first.'); afterBulk('Mirror a part'); };
  const rsBody = el('button', 'dsmall', '↺ Reset this body'), rsAll = el('button', 'dsmall', '↺ Reset everything');
  rsBody.title = 'Put this body’s numbers back to the original'; rsBody.onclick = () => { if (!confirm(`Reset every number of the ${BODY_NAMES[look]}?`)) return; resetBody(draft.anim, look); afterBulk(`Reset ${BODY_NAMES[look]}`); };
  rsAll.title = 'Put all four bodies and the pistol back to the original'; rsAll.onclick = () => { if (!confirm('Reset all four bodies and the pistol to the original numbers?')) return; resetAll(draft.anim); afterBulk('Reset everything'); };
  const rsGun = el('button', 'dgold', '↺ Reset pistol placement'); rsGun.title = 'Put the pistol back in the palm: clears its size, position and turn and this body’s grip offset'; rsGun.onclick = () => { resetPistol(draft.anim, look); afterBulk('Reset pistol placement'); say('The pistol is back at its original place in the hand.'); };
  const session = el('button', 'dsmall', '▶ Use in this session'); session.title = 'Try these numbers in the game on this computer without saving them for everyone. They go back when the page is reloaded.';
  session.onclick = () => { applyKnightAnim(draft.anim); bumpAssetVer(); say('These numbers are used in this browser until you reload. Press “Keep for everyone” to save them for all players.'); };
  bar1.append(undo, redo, el('span', 'dim', '|'), scope, copy, paste, all); bar2.append(rsGun, mirL, mirR, mirOne, el('span', 'dim', '|'), rsBody, rsAll, el('span', 'dim', '|'), session);
  win.body.append(rows, mv.root, fpHost);
  mv.extraDispose = () => { boxes && boxes.dispose(); };

  // ---- the box editor, on the left pane
  boxes = makeBoxEditor({ stage: mv.left, anim: rigAnim, root: rigAnim, el, key: look, ready: () => stateNow() === 'ready', state: stateNow, onEdit: (final) => { refreshCount(); clearTimeout(timer); timer = setTimeout(() => { rebuild(); if (final) { hist.commit('Edit ' + (boxes.selected() || 'a part')); paintChanges(); syncUndo(); sliders && sliders(); } }, final ? 0 : 50); } });
  mv.boxHost.appendChild(boxes.panel);
  mv.onBuilt = (kn, compare) => { boxes.attach(compare ? null : kn); if (preselect && !compare) { preselect = false; boxes.select('pistol'); } };
  mv.afterStep = () => boxes.update();
  window.__boxes = boxes; window.__rebuild = rebuild;
  rebuild();
  { const req = window.__mmView; if (req) { if (req.view) ctx.editView = req.view; window.__mmView = null; } setView(viewNow()); if (req && req.item && fp) fp.select(req.item); } // the HUD editor's 'Edit in model editor' opens this on the First person view

  // ---- the change list
  const chg = el('details'); const sum = el('summary', '', 'Changes'); chg.appendChild(sum); const list = el('div'); chg.appendChild(list); detail.appendChild(chg);
  function paintChanges() {
    const rowsC = changeList(ctx.saved.anim, draft.anim); sum.textContent = `Changes since the last save (${rowsC.length})`; list.innerHTML = '';
    if (!rowsC.length) list.appendChild(el('div', 'dim', 'Nothing differs from what is saved.'));
    else {
      const top = el('div', 'dmapbar'); const revAll = el('button', 'dsmall', '↺ Undo all of these'); revAll.onclick = () => { for (const c of changeList(ctx.saved.anim, draft.anim)) c.revert(); afterBulk('Revert all changes'); }; top.appendChild(revAll); list.appendChild(top);
      for (const c of rowsC.slice(0, 80)) {
        const r = el('div', 'dsideRow'); r.style.cssText = 'display:flex;gap:8px;align-items:center;padding:2px 0';
        const t = el('span', '', `${c.who} · ${c.what}`); t.style.flex = '1'; const v = el('small', 'dim', `${c.from} → ${c.to}`);
        const b = el('button', 'dsmall', '↺'); b.title = 'Put this one back'; b.onclick = () => { c.revert(); afterBulk('Revert one change'); };
        r.append(t, v, b); list.appendChild(r);
      }
      if (rowsC.length > 80) list.appendChild(el('div', 'dim', `…and ${rowsC.length - 80} more.`));
    }
  }
  hist.listeners.length = 0; hist.listeners.push(syncUndo);
  paintChanges(); syncUndo();

  // ---- exact numbers
  const det = el('details'); det.appendChild(el('summary', '', 'Exact numbers'));
  sliders = bodyParts(det, rigAnim, rigAnim, ctx, stateNow, () => { refreshCount(); rebuild(); fpDraw(); boxes.refresh(); clearTimeout(ctx.numT); ctx.numT = setTimeout(() => { hist.commit('Edit a number'); paintChanges(); syncUndo(); }, 500); }, () => boxes.selected());
  detail.appendChild(det);
  // ---- the pistol as you see it in your own hands (the HUD editor keeps its place on the screen)
  const fpDet = el('details'); fpDet.appendChild(el('summary', '', 'First-person pistol (your own hands)'));
  const fpStage = new Stage(320, 200); fpDet.appendChild(fpStage.canvas); ctx.stages.push(fpStage);
  fpDet.appendChild(el('div', 'dim', 'The pistol and muzzle flash as you see them when you play. Change the numbers under Exact numbers (First-person pistol rows, Muzzle flash rows); where it sits on the screen is set in the HUD editor.'));
  detail.appendChild(fpDet);
  function fpDraw() {
    const r = buildRifle(0, '#35e0ff', { flash: true, view: true }); if (r.userData.flash) r.userData.flash.visible = true; r.scale.setScalar(3);
    fpStage.show(r, [0, 0, 0], [1.7, 0.5, 1.7]); fpStage.controls.autoRotate = false;
  }
  fpDraw();
}

/** The exact numbers of the body on show: the picked part, then pose, style, gun hold, the pistol (shared) and this body's grip offset. */
function bodyParts(right, anim, root, ctx, stateOf, changed, selected) {
  let timer = 0; const later = () => { clearTimeout(timer); timer = setTimeout(changed, 60); };
  right.appendChild(el('div', 'dsec', 'Body parts (the skeleton)'));
  right.appendChild(el('div', 'dim', 'Pick a part and change how it sits on top of the animation. Everything here applies to the walk, run, crouch and jump too.'));
  const sel = el('select'); for (const [g, list] of BONE_GROUPS) { const og = el('optgroup'); og.label = g; for (const b of list) { const o = el('option', '', BONE_LABEL[b] || b); o.value = b; og.appendChild(o); } sel.appendChild(og); }
  sel.value = ctx.boneSel || 'chest'; const row = el('div', 'dfield'); row.appendChild(el('span', 'dflabel', 'Part')); const r1 = el('span', 'dfright'); r1.appendChild(sel); row.appendChild(r1); right.appendChild(row);
  const box = el('div'); right.appendChild(box);
  const section = (store, fields) => {
    for (const [key, f] of Object.entries(fields)) {
      const holder = {}; Object.defineProperty(holder, key, { get: () => (store()[key] !== undefined ? store()[key] : f[4]), set: (v) => { store()[key] = v; }, enumerable: true });
      box.appendChild(num(f[0], holder, key, [f[1], f[2], f[3]], later, f[5]));
    }
  };
  const bucket = () => (stateOf() === 'ready' ? (anim.ready ||= {}) : anim), gunB = () => (root[stateOf() === 'ready' ? 'gunReady' : 'gun'] ||= {});
  const bone = () => { const b = bucket(); b.bones = b.bones || {}; return (b.bones[sel.value] = b.bones[sel.value] || {}); };
  const paintBone = () => {
    box.innerHTML = ''; ctx.boneSel = sel.value;
    const b = el('button', 'dsmall', '↺ Reset this part'); b.onclick = () => { if (bucket().bones) delete bucket().bones[sel.value]; paintBone(); later(); }; box.appendChild(b);
    box.insertBefore(el('div', 'dsec', `Editing: ${STATES.find((x) => x[0] === stateOf())[1]}`), b);
    section(bone, BONE_FIELDS);
    box.appendChild(el('div', 'dsec', 'Pose')); section(() => (anim.pose = anim.pose || {}), POSE_FIELDS);
    box.appendChild(el('div', 'dsec', 'Style')); section(() => (anim.style = anim.style || {}), STYLE_FIELDS);
    box.appendChild(el('div', 'dsec', 'Gun hold (one hand: the r1 rows; two hands: the rest)')); section(() => (anim.hold = anim.hold || {}), HOLD_FIELDS);
    box.appendChild(el('div', 'dsec', 'Pistol (this body, for this hold)')); section(gunB, GUN_FIELDS);
    for (const [side, name] of [['R', 'right'], ['L', 'left']]) { box.appendChild(el('div', 'dsec', `First-person ${name} hand (for this hold)`)); section(() => (root['hand' + side + (stateOf() === 'ready' ? 'Ready' : '')] ||= {}), HAND_FIELDS); }
    box.appendChild(el('div', 'dsec', 'Grip offset (this body only, for this hold)')); section(() => (bucket().grip ||= {}), GRIP_FIELDS);
    const all = el('button', 'dsmall', '↺ Reset every body part of this body'); all.onclick = () => { delete bucket().bones; delete bucket().grip; if (stateOf() === 'rest') { delete anim.pose; delete anim.style; delete anim.hold; } paintBone(); later(); }; box.appendChild(all);
  };
  sel.onchange = paintBone; paintBone();
  return () => { const s = selected && selected(); if (s && Array.from(sel.options).some((o) => o.value === s)) sel.value = s; paintBone(); };
}

// =============================================================== animations page
/** The rigged soldier's motion numbers (1 = as the model moves by default); the two-pane view plays them live next to the shipped ones. */
const FX_GROUPS = ['idle', 'walking', 'running', 'locomotion', 'gait', 'strafe', 'backpedal', 'turnstep', 'slope', 'crouch', 'jump', 'land', 'weapon', 'shoot', 'ready', 'hurt', 'dead'];
const FX_ICON = { idle: '🧍', walking: '🚶', running: '🏃', crouch: '🦆', jump: '⤴', shoot: '💥', ready: '🤲', dead: '💀', strafe: '↔', backpedal: '↩', land: '⤵', hurt: '🩸', locomotion: '🧭', gait: '👣', turnstep: '🔄', slope: '⛰', weapon: '🔫' };
const FX_CLIP = { idle: 'idle', walking: 'walk', running: 'run', crouch: 'crouchwalk', jump: 'jump', shoot: 'burst', ready: 'ready', dead: 'death', strafe: 'strafe', backpedal: 'backpedal', land: 'land', hurt: 'hurt', locomotion: 'rundl', gait: 'run', turnstep: 'turn', slope: 'rampup', weapon: 'run' };
export function animPage({ nav, detail, ctx }) {
  window.__ctx = ctx;
  const { draft, refreshCount } = ctx;
  if (!ctx.histA || ctx.histA.anim !== draft.anim) { ctx.histA = makeHistory(draft.anim); ctx.histA.anim = draft.anim; }
  const hist = ctx.histA;
  const sel = ctx.fxSel && (FX_GROUPS.includes(ctx.fxSel) || ctx.fxSel.startsWith('feel:') || ctx.fxSel === 'clips' || ctx.fxSel === 'vfx' || ANIM_LABELS[ctx.fxSel]) ? ctx.fxSel : 'running';
  const body = ctx.animBody || 'urban';
  nav.innerHTML = ''; nav.appendChild(el('div', 'dgroup', '▼ Motions (all bodies)'));
  for (const g of FX_GROUPS) {
    const b = el('button', 'dnavitem' + (sel === g ? ' on' : ''));
    b.append(el('span', 'dnavic', FX_ICON[g]), el('span', 'dnavname', FX_INFO[g].title));
    if (JSON.stringify((draft.anim.fx || {})[g] || {}) !== JSON.stringify((ctx.saved.anim.fx || {})[g] || {})) b.classList.add('chg');
    b.onclick = () => { ctx.fxSel = g; ctx.pvAnim = ctx.pvAnim || newPv(); ctx.pvAnim.clip = FX_CLIP[g]; ctx.pvAnim.clock = 0; ctx.pvAnim.speed = null; ctx.paint(); }; nav.appendChild(b);
  }
  nav.appendChild(el('div', 'dgroup', '▼ How each body moves'));
  for (const id of BODY_IDS) {
    const b = el('button', 'dnavitem' + (sel === 'feel:' + id ? ' on' : '')); b.append(el('span', 'dnavic', '🧍'), el('span', 'dnavname', BODY_NAMES[id]), el('small', '', 'lean · bounce · sway'));
    const mine = bodyStore(clone(draft.anim), id), theirs = bodyStore(clone(ctx.saved.anim), id);
    if (JSON.stringify([mine.pose, mine.style]) !== JSON.stringify([theirs.pose, theirs.style])) b.classList.add('chg');
    b.onclick = () => { ctx.fxSel = 'feel:' + id; ctx.animBody = id; ctx.paint(); }; nav.appendChild(b);
  }
  { const b = el('button', 'dnavitem' + (sel === 'vfx' ? ' on' : '')); b.append(el('span', 'dnavic', '✨'), el('span', 'dnavname', 'Skill effects'), el('small', '', 'glow · size · colour')); if (JSON.stringify(draft.anim.vfx || {}) !== JSON.stringify(ctx.saved.anim.vfx || {})) b.classList.add('chg'); b.onclick = () => { ctx.fxSel = 'vfx'; ctx.paint(); }; nav.appendChild(b); }
  { const b = el('button', 'dnavitem' + (sel === 'clips' ? ' on' : '')); b.append(el('span', 'dnavic', '🎞'), el('span', 'dnavname', 'Animation clips'), el('small', '', 'Mixamo / glb upload')); if (JSON.stringify(draft.anim.clips || {}) !== JSON.stringify(ctx.saved.anim.clips || {})) b.classList.add('chg'); b.onclick = () => { ctx.fxSel = 'clips'; ctx.paint(); }; nav.appendChild(b); }
  nav.appendChild(el('div', 'dgroup', '▼ Stand-in knight (while the model loads)'));
  for (const [id, [name]] of Object.entries(ANIM_LABELS)) {
    const b = el('button', 'dnavitem' + (sel === id ? ' on' : '')); b.append(el('span', 'dnavname', name));
    if (draft.anim[id] !== undefined && draft.anim[id] !== ctx.saved.anim[id]) b.classList.add('chg');
    b.onclick = () => { ctx.fxSel = id; ctx.paint(); }; nav.appendChild(b);
  }
  if (sel === 'clips') { detail.innerHTML = ''; clipsPage({ detail, ctx }); return; }
  if (sel === 'vfx') { detail.innerHTML = ''; vfxPage({ detail, ctx }); return; }
  const isFx = FX_GROUPS.includes(sel), isFeel = sel.startsWith('feel:'), key = isFeel ? sel.slice(5) : body;
  detail.innerHTML = '';
  const head = el('div', 'dhead'); head.appendChild(el('div', 'dtitle', isFx ? FX_INFO[sel].title : isFeel ? `How the ${BODY_NAMES[key]} moves` : 'Stand-in knight'));
  const rs = el('button', 'dsmall', '↺ Defaults'); rs.title = isFx ? 'Put this motion’s numbers back to 1' : isFeel ? 'Put this body’s pose and style back to the original' : 'Put the stand-in knight’s numbers back'; rs.onclick = () => { if (isFx) { if (draft.anim.fx) delete draft.anim.fx[sel]; } else if (isFeel) { const s = bodyStore(draft.anim, key); delete s.pose; delete s.style; } else delete draft.anim[sel]; hist.commit('Reset'); refreshCount(); ctx.paint(); }; head.appendChild(rs); detail.appendChild(head);
  detail.appendChild(el('div', 'dsummary', isFx ? `${FX_INFO[sel].title}: move a slider and the left picture changes as you drag; the right picture is the motion as shipped. Pause and drag the frame slider to look at one moment.` : isFeel ? 'The body’s own character: how much it bobs, sways, leans, tucks its knees and swings its arms. These sit on top of the motion numbers.' : 'These only move the simple stand-in knight that shows while the real model loads.'));
  const pv = ctx.pvAnim ||= newPv('run');
  if (!ctx.pvAnimInit) { ctx.pvAnimInit = true; pv.clip = 'run'; }
  if (isFx && pv.clip !== FX_CLIP[sel] && ctx.fxShown !== sel) { pv.clip = FX_CLIP[sel]; pv.clock = 0; }
  ctx.fxShown = sel;

  const bar = el('div', 'mw2'); bar.style.marginBottom = '0'; const tools = el('div', 'mw2-tools'); bar.appendChild(tools);
  const undo = el('button', 'dsmall', '↶ Undo'), redo = el('button', 'dsmall', '↷ Redo');
  const syncUndo = () => { undo.disabled = !hist.canUndo(); redo.disabled = !hist.canRedo(); undo.title = hist.canUndo() ? `Undo: ${hist.label()}` : 'Nothing to undo'; };
  undo.onclick = () => { if (hist.undo()) { refreshCount(); ctx.paint(); } }; redo.onclick = () => { if (hist.redo()) { refreshCount(); ctx.paint(); } };
  const bodySel = el('select'); bodySel.title = 'The body shown in the pictures'; for (const id of BODY_IDS) bodySel.appendChild(new Option(BODY_NAMES[id], id)); bodySel.value = key; bodySel.onchange = () => { ctx.animBody = bodySel.value; if (isFeel) ctx.fxSel = 'feel:' + bodySel.value; ctx.paint(); };
  const rsGun = el('button', 'dgold', '↺ Reset pistol placement'); rsGun.title = 'Put the pistol back in the palm: clears its size, position and turn and this body’s grip offset'; rsGun.onclick = () => { resetPistol(draft.anim, key); afterBulk('Reset pistol placement'); say('The pistol is back at its original place in the hand.'); };
  const session = el('button', 'dsmall', '▶ Use in this session'); session.onclick = () => { applyKnightAnim(draft.anim); bumpAssetVer(); ctx.say('These numbers are used in this browser until you reload. Press “Keep for everyone” to save them for all players.'); };
  tools.append(undo, redo, bodySel, session); syncUndo(); hist.listeners.length = 0; hist.listeners.push(syncUndo);
  detail.appendChild(bar);

  let mv = null;
  const live = () => applyKnightAnim(draft.anim);
  if (!sel.startsWith('feel:') && !isFx) { /* the stand-in knight page has no rigged preview of its own, the body still plays */ }
  live();
  const build = (side) => {
    setActiveBody(key); const shipped = side === 'shipped'; const keep = getGun(), keepR = getGunReady(); if (shipped) setGun({}, {});
    try { const kn = buildKnight(BODY_COLOR, shipped ? { shipped: true } : undefined, key); if (!kn) return null; givePistol(kn); return { kn, shipped }; } finally { if (shipped) setGun(keep, keepR); }
  };
  mv = new ModelView({ build, pv, tags: ['Your numbers', 'As shipped'], rightSide: 'shipped', noCompare: true });
  ctx.stages.push(mv); window.__mv = mv; detail.appendChild(mv.root);
  const mount = () => { live(); if (!knightReady(key)) { loadKnight(key).then((ok) => { if (ok && mv.root.isConnected) mount(); }); return; } mv.refresh(false); };
  mount();

  const right = el('div', 'dmapside'); right.style.marginTop = '8px'; detail.appendChild(right);
  let commitT = 0; const commit = () => { clearTimeout(commitT); commitT = setTimeout(() => { hist.commit('Edit ' + (isFx ? FX_INFO[sel].title : 'a number')); syncUndo(); }, 500); };
  if (isFx) {
    const info = FX_INFO[sel];
    for (const [k, f] of Object.entries(info.fields)) {
      const holder = {}; Object.defineProperty(holder, k, { get: () => ((draft.anim.fx || {})[sel]?.[k] !== undefined ? draft.anim.fx[sel][k] : 1), set: (v) => { ((draft.anim.fx ||= {})[sel] ||= {})[k] = v; }, enumerable: true });
      right.appendChild(num(f.label, holder, k, [f.min, f.max, 0.05], () => { live(); refreshCount(); pvTouch(); commit(); }, `${f.hint} · default 1`));
    }
  } else if (isFeel) {
    const st = () => bodyStore(draft.anim, key);
    const addFields = (sec, fields, title) => {
      right.appendChild(el('div', 'dsec', title));
      for (const [k, f] of Object.entries(fields)) {
        const holder = {}; Object.defineProperty(holder, k, { get: () => (st()[sec]?.[k] !== undefined ? st()[sec][k] : f[4]), set: (v) => { (st()[sec] ||= {})[k] = v; }, enumerable: true });
        right.appendChild(num(f[0], holder, k, [f[1], f[2], f[3]], () => { live(); refreshCount(); mount(); commit(); }, `${f[5]} · default ${f[4]}`));
      }
    };
    addFields('style', STYLE_FIELDS, 'Style: lean, bounce, sway, tuck, arm swing, landing');
    addFields('pose', POSE_FIELDS, 'Pose: how the arms and legs rest, how far a step reaches');
  } else {
    const cur = (k) => (draft.anim[k] !== undefined ? draft.anim[k] : DEFAULT_ANIM[k]);
    const holder = {}; for (const k of Object.keys(ANIM_LABELS)) Object.defineProperty(holder, k, { get: () => cur(k), set: (v) => { draft.anim[k] = v; }, enumerable: true });
    const [label, hint] = ANIM_LABELS[sel];
    right.appendChild(num(label, holder, sel, ANIM_RANGE[sel], () => { refreshCount(); commit(); }, `${hint} · default ${DEFAULT_ANIM[sel]}`));
    right.appendChild(el('div', 'dim', 'These only move the simple stand-in knight that shows while the real model loads.'));
  }
  function pvTouch() { pv.stamp = (pv.stamp || 0) + 1; }
  pruneEmpty(draft.anim); refreshCount();
}

// =============================================================== sounds page
let sActx = null;
const audioCtx = async () => { sActx = sActx || new (window.AudioContext || window.webkitAudioContext)(); if (sActx.state === 'suspended') await sActx.resume(); return sActx; };
const playFile = async (id, vol, pitch) => { try { await previewSound(id, vol, await audioCtx(), undefined, pitch); } catch { /* no audio */ } };
/** The sound as the game would play it now: its samples (for the picture) and a way to play it. */
async function renderSound(id, s, items) {
  const rate = 22050; let data = null, len = 0.3;
  if (s && s.id) { const smp = await soundSamples(s.id, await audioCtx()); if (smp) { const pitch = s.pitch ?? 1; data = Float32Array.from(smp.data, (v) => v * (s.vol ?? 1)); len = data.length / smp.rate / pitch; return { data, rate: smp.rate * pitch, len }; } }
  const cat = SOUND_CATALOG[id]; len = stepsLength(cat.steps) / (s?.pitch ?? 1);
  try {
    const off = new OfflineAudioContext(1, Math.ceil(rate * len), rate); playSteps(cat.steps, off, off.destination, { vol: s?.vol ?? 1, pitch: s?.pitch ?? 1, at: 0 });
    const buf = await off.startRendering(); return { data: buf.getChannelData(0), rate, len };
  } catch { return { data: new Float32Array(1), rate, len }; }
}
const dB = (v) => (v > 1e-6 ? 20 * Math.log10(v) : -120);
function drawWave(cv, r) {
  const g = cv.getContext('2d'), w = cv.width, h = cv.height; g.clearRect(0, 0, w, h); g.fillStyle = '#0f0d16'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#2a2238'; g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
  const d = r.data, n = d.length; g.fillStyle = '#b58cff'; let peak = 0, sum = 0;
  for (let x = 0; x < w; x++) { let lo = 1, hi = -1; const a = Math.floor((x / w) * n), b = Math.max(a + 1, Math.floor(((x + 1) / w) * n)); for (let i = a; i < b && i < n; i++) { const v = d[i]; if (v < lo) lo = v; if (v > hi) hi = v; } if (lo > hi) { lo = hi = 0; } const y1 = h / 2 - Math.min(1, hi * 2.2) * (h / 2 - 2), y2 = h / 2 - Math.max(-1, lo * 2.2) * (h / 2 - 2); g.fillRect(x, y1, 1, Math.max(1, y2 - y1)); }
  for (let i = 0; i < n; i++) { const v = Math.abs(d[i]); if (v > peak) peak = v; sum += d[i] * d[i]; }
  return { peak: dB(peak), rms: dB(Math.sqrt(sum / Math.max(1, n))) };
}

export function soundsPage({ nav, detail, ctx }) {
  window.__ctx = ctx;
  const { draft, items, api, say, paint, refreshCount } = ctx;
  const sounds = draft.active.sounds;
  const state = (id) => { const s = sounds[id]; return !s ? 'built-in' : s.off ? 'off' : s.id ? 'custom' : 'tweaked'; };
  const changed = (id) => JSON.stringify(sounds[id]) !== JSON.stringify(ctx.saved.active.sounds[id]);
  if (!SOUND_CATALOG[ctx.soundSel]) ctx.soundSel = 'shot';
  nav.innerHTML = '';
  const filter = el('input'); filter.type = 'text'; filter.placeholder = 'Filter sounds…'; filter.value = ctx.soundFilter || ''; filter.style.cssText = 'width:100%;margin-bottom:6px'; nav.appendChild(filter);
  const listBox = el('div'); nav.appendChild(listBox);
  const paintList = () => {
    listBox.innerHTML = ''; const q = filter.value.trim().toLowerCase(); ctx.soundFilter = filter.value;
    for (const grp of SOUND_GROUPS) {
      const ids = Object.keys(SOUND_CATALOG).filter((id) => SOUND_CATALOG[id].group === grp && (!q || SOUND_CATALOG[id].name.toLowerCase().includes(q) || id.includes(q) || SOUND_CATALOG[id].when.toLowerCase().includes(q)));
      if (!ids.length) continue; listBox.appendChild(el('div', 'dgroup', `▼ ${grp}`));
      for (const id of ids) {
        const b = el('button', 'dnavitem' + (ctx.soundSel === id ? ' on' : '')); const st = state(id);
        b.append(el('span', 'dnavic', st === 'off' ? '🔇' : '🔊'), el('span', 'dnavname', SOUND_CATALOG[id].name), el('small', '', st));
        if (changed(id)) b.classList.add('chg'); b.title = `Plays when ${SOUND_CATALOG[id].when}`; b.onclick = () => { ctx.soundSel = id; paint(); }; listBox.appendChild(b);
      }
    }
    if (!listBox.children.length) listBox.appendChild(el('div', 'dim', 'Nothing matches.'));
  };
  filter.oninput = paintList; paintList();
  listBox.appendChild(el('div', 'dgroup', '▼ Uploaded sounds'));
  const files = items().filter((a) => a.kind === 'sound');
  if (!files.length) listBox.appendChild(el('div', 'dim', 'Nothing uploaded yet. Drop a sound on the page.'));
  for (const f of files) {
    const b = el('div', 'dfile'); b.append(el('span', 'dnavname', f.name), el('small', '', `${Math.round(f.bytes / 1024)} KB`));
    const play = el('button', 'dsmall', '▶'); play.onclick = () => playFile(f.id, 1, 1);
    const del = el('button', 'dsmall', '✕'); del.onclick = async () => { if (!confirm(`Delete “${f.name}”?`)) return; const r = await api('/api/admin/asset/delete', { id: f.id }); if (!r.ok) return say(r.error || 'Could not delete.'); ctx.setItems(r.items); for (const k of Object.keys(sounds)) if (sounds[k].id === f.id) { delete sounds[k].id; if (sounds[k].vol === 1 && !sounds[k].pitch && !sounds[k].off) delete sounds[k]; } ctx.saved.active = r.active; paint(); };
    b.append(play, del); listBox.appendChild(b);
  }

  const ev = ctx.soundSel; const cat = SOUND_CATALOG[ev]; const s = sounds[ev];
  const ensure = () => (sounds[ev] ||= { vol: 1, pitch: 1 });
  const prune = () => { const e = sounds[ev]; if (e && !e.id && !e.off && (e.vol ?? 1) === 1 && (e.pitch ?? 1) === 1) delete sounds[ev]; };
  detail.innerHTML = '';
  const head = el('div', 'dhead'); head.appendChild(el('div', 'dtitle', cat.name));
  const rs = el('button', 'dsmall', '↺ Back to built-in'); rs.onclick = () => { delete sounds[ev]; paint(); }; head.appendChild(rs); detail.appendChild(head);
  const chips = el('div', 'dchips');
  for (const t of [cat.group, `Plays when ${cat.when}`, s ? (s.off ? 'Switched off' : s.id ? `Custom: ${(items().find((x) => x.id === s.id) || {}).name || '?'}` : 'Built-in sound, tweaked') : 'Built-in synthesized sound']) chips.appendChild(el('span', 'dchip', t));
  detail.appendChild(chips);

  // play, enable and the picture of the sound
  const top = el('div', 'dmapbar');
  const play = el('button', 'dgold', '▶ Play'); play.title = 'Hear it as it is set now';
  play.onclick = async () => { try { const a = await audioCtx(); const e = sounds[ev]; if (e && e.id) await playFile(e.id, e.vol ?? 1, e.pitch ?? 1); else playSteps(cat.steps, a, a.destination, { vol: e?.vol ?? 1, pitch: e?.pitch ?? 1 }); } catch { /* no audio */ } };
  const onCb = el('label', 'dchk'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = !(s && s.off); cb.onchange = () => { if (cb.checked) { if (sounds[ev]) delete sounds[ev].off; prune(); } else ensure().off = true; refreshCount(); paint(); };
  onCb.title = 'Off: the game plays nothing for this event'; onCb.append(cb, ' Sound on');
  top.append(play, onCb); detail.appendChild(top);
  const wave = el('canvas', 'dmapcv'); wave.width = 560; wave.height = 90; wave.style.cssText = 'cursor:default;height:90px;width:100%;max-width:560px;border:1px solid #3d3352;border-radius:8px;display:block'; detail.appendChild(wave);
  const meter = el('div', 'dim'); meter.style.margin = '4px 0 8px'; detail.appendChild(meter);
  const redraw = async () => {
    if (!wave.isConnected) return; const r = await renderSound(ev, sounds[ev], items()); if (!wave.isConnected) return;
    const m = drawWave(wave, r); meter.textContent = sounds[ev]?.off ? 'Switched off: nothing plays.' : `${r.len.toFixed(2)} s · peak ${m.peak.toFixed(1)} dB · average loudness ${m.rms.toFixed(1)} dB (0 dB is the loudest a speaker can play)`;
    ctx.loud = ctx.loud || {}; ctx.loud[ev] = m.rms;
  };
  redraw();

  const pick = el('select'); const o0 = el('option', '', 'Built-in sound'); o0.value = ''; pick.appendChild(o0);
  for (const f of files) { const o = el('option', '', f.name); o.value = f.id; pick.appendChild(o); } pick.value = s && s.id ? s.id : '';
  pick.onchange = () => { if (pick.value) ensure().id = pick.value; else { if (sounds[ev]) delete sounds[ev].id; prune(); } paint(); };
  const row = el('div', 'dfield'); row.appendChild(el('span', 'dflabel', 'Source')); const r1 = el('span', 'dfright'); r1.appendChild(pick);
  const up = el('label', 'dupload'); up.textContent = '⬆ Upload a sound…'; up.style.margin = '0 0 0 8px'; const inp = el('input'); inp.type = 'file'; inp.accept = '.wav,.mp3,.ogg,audio/*'; inp.style.display = 'none'; up.appendChild(inp); r1.appendChild(up); row.appendChild(r1); detail.appendChild(row);
  const take = async (f) => { const r = await uploadSound(api, f, say); if (!r) return; ctx.setItems(r.items); ensure().id = r.item.id; paint(); };
  inp.onchange = async () => { const f = inp.files[0]; inp.value = ''; await take(f); };
  const vh = { get vol() { return sounds[ev]?.vol ?? 1; }, set vol(v) { ensure().vol = v; prune(); }, get pitch() { return sounds[ev]?.pitch ?? 1; }, set pitch(v) { ensure().pitch = v; prune(); } };
  detail.appendChild(num('Volume', vh, 'vol', [0, 2, 0.05], () => { refreshCount(); redraw(); }, '1 = as it is'));
  detail.appendChild(num('Pitch', vh, 'pitch', [0.25, 4, 0.01], () => { refreshCount(); redraw(); }, '1 = as it is, 2 = an octave up, 0.5 = an octave down'));
  const cmp = el('div', 'dim'); cmp.style.margin = '6px 0';
  const lo = Object.entries(ctx.loud || {}); if (lo.length > 3) { const mine = ctx.loud[ev]; const quieter = lo.filter(([, v]) => v < mine - 0.01).length; cmp.textContent = `Louder than ${quieter} of the ${lo.length} sounds you have looked at this visit.`; }
  detail.appendChild(cmp);
  dropZone(detail, async (f, kind) => {
    if (kind !== 'sound') return say(kind === 'model' ? 'That is a model: drop it on the Models page.' : 'Drop a .wav, .mp3 or .ogg file.');
    await take(f);
  }, 'Drop a sound to use it for ' + cat.name);
  detail.appendChild(el('div', 'dim', `.wav, .mp3 or .ogg, up to ${ctx.limits.soundBytes / 1024} KB. Short sounds work best. Press “Keep for everyone” at the top to make it live. A sound with a changed volume or pitch is played by the game from its recipe, so every player hears it.`));
}
async function uploadSound(api, file, say) {
  if (!file) return null;
  const buf = await readBuf(file); say(`Uploading ${file.name}…`);
  const r = await api('/api/admin/asset', { kind: 'sound', name: file.name.replace(/\.[^.]+$/, ''), data: toB64(buf) });
  if (!r.ok) { say(r.error || 'Upload failed.'); return null; }
  say(`Uploaded “${r.item.name}”.`); return r;
}
export { previewSound, live };
