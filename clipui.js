// The "Animation clips" page of the animation editor: drop .fbx / .glb files (Mixamo), they are converted here in the browser to small clip files and uploaded, then put in a slot
// (idle, walk, run, strafe, jump, hit, death ...) with a mask, blend time, weight, speed and mirror. Each slot previews on all four bodies. Clips are an optional override: an empty slot
// keeps the procedural motion.
import * as THREE from 'three';
import { SLOTS, MASKS, SLOT_DEFAULTS, SLOT_RANGES, BODY_KEYS, detectSlot, slotInfo, cleanClipSlots } from './clipdata.js';
import { convertFile } from './clipimport.js';
import { putClip, clipStatus, loadClip, ClipLayer, setClipSlots } from './clipplay.js';
import { buildKnight, knightReady, loadKnight, poseKnight, applyKnightAnim } from './knight.js';
import { Stage, givePistol, el } from '/modelwin.js';
import { BODY_NAMES } from './modeledit.js';

const OPP = { strafe_l: 'strafe_r', strafe_r: 'strafe_l', diag_fl: 'diag_fr', diag_fr: 'diag_fl', diag_bl: 'diag_br', diag_br: 'diag_bl', turn_l: 'turn_r', turn_r: 'turn_l', hit_front: null, hit_back: null };

export function clipsPage({ detail, ctx }) {
  const draft = ctx.draft.anim;
  detail.innerHTML = '';
  const head = el('div', 'dhead'); head.appendChild(el('div', 'dtitle', 'Animation clips'));
  detail.append(head, el('div', 'dsummary', 'Drop Mixamo animations (.fbx, "Without Skin") or .glb files here. They are converted in your browser, uploaded as small clips and put in the slot their file name suggests. A slot with no clip keeps the built-in motion; the mask decides which body parts the clip drives, so legs can follow a clip while the gun hold stays.'));
  const status = el('div', 'dim'); status.style.margin = '6px 0';
  const say = (t) => { status.textContent = t; };
  const lib = (ctx.clipLib ||= { items: [] }); // shared, so a page redrawn by the panel mid-upload still has the list
  const live = () => { setClipSlots(draft.clips); applyKnightAnim(draft); ctx.refreshCount(); };
  const commit = (label) => { ctx.histA && ctx.histA.commit(label); };
  const slotsObj = () => (draft.clips ||= {});
  const setSlot = (slot, patch) => {
    const cur = slotsObj()[slot] || { id: patch.id };
    const next = { ...cur, ...patch };
    for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
    slotsObj()[slot] = next; if (draft.clips && !Object.keys(draft.clips).length) delete draft.clips;
    const c = cleanClipSlots(draft.clips || {}, null); draft.clips = c; if (!Object.keys(c).length) delete draft.clips; // keep it in bounds as it is typed
    live();
  };
  const clearSlot = (slot) => { if (draft.clips) delete draft.clips[slot]; if (draft.clips && !Object.keys(draft.clips).length) delete draft.clips; live(); commit('Clear a clip slot'); };

  // ---- upload
  const drop = el('div', 'dropz'); drop.style.cssText = 'border:2px dashed #6a5a99;border-radius:10px;padding:16px;text-align:center;margin:6px 0;cursor:pointer';
  drop.textContent = 'Drop .fbx / .glb animation files here (or click to choose)';
  const inp = el('input'); inp.type = 'file'; inp.accept = '.fbx,.glb'; inp.multiple = true; inp.style.display = 'none';
  drop.onclick = () => inp.click(); inp.onchange = () => { upload([...inp.files]); inp.value = ''; };
  for (const ev of ['dragenter', 'dragover']) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.style.background = '#2a2240'; });
  drop.addEventListener('dragleave', () => { drop.style.background = ''; });
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.style.background = ''; upload([...e.dataTransfer.files]); });
  detail.addEventListener('dragover', (e) => e.preventDefault());
  detail.addEventListener('drop', (e) => { if (e.defaultPrevented && e.target.closest && e.target.closest('.dropz,.slotrow')) return; e.preventDefault(); upload([...e.dataTransfer.files]); });

  async function upload(files, forceSlot = '') {
    for (const f of files) {
      try {
        say(`Converting ${f.name} …`);
        const r = await convertFile(f);
        say(`Uploading ${f.name} (${Math.round(JSON.stringify(r.clip).length / 1024)} KB) …`);
        const res = await ctx.api('/api/admin/clip', { name: r.name, file: r.file, head: r.head, clip: r.clip });
        if (!res.ok) { say(`${f.name}: ${res.error || 'the server refused it'}`); continue; }
        lib.items = res.items; putClip(res.item.id, r.clip);
        const slot = forceSlot || detectSlot(f.name);
        if (slot) {
          setSlot(slot, { id: res.item.id });
          const opp = OPP[slot]; if (opp && !(draft.clips || {})[opp] && /strafe|diag|turn/.test(slot)) setSlot(opp, { id: res.item.id, mirror: true }); // the other side is the same clip mirrored until a real one is dropped
          commit('Add a clip'); say(`${f.name} is in the "${slotInfo(slot).label}" slot${opp && /strafe|diag|turn/.test(slot) ? ' (and mirrored for the other side)' : ''}. Press "Keep for everyone" to save the slots.`);
        } else say(`${f.name} is uploaded; pick a slot for it below (the name did not say which).`);
      } catch (e) { say(`${f.name}: ${e.message || e}`); }
    }
    ctx.paint();
  }

  // ---- preview of the picked slot on all four bodies
  const previewBox = el('div'); let stage = null, bodies = [], picked = ctx.clipSlotPicked || '', ready = false;
  const buildPreview = async () => {
    previewBox.innerHTML = ''; if (stage) { stage.dispose(); stage = null; }
    stage = new Stage(760, 300); ctx.stages.push(stage); previewBox.appendChild(stage.canvas); stage.controls.autoRotate = false;
    const grp = new THREE.Group(); bodies = [];
    for (let i = 0; i < BODY_KEYS.length; i++) {
      const key = BODY_KEYS[i];
      if (!knightReady(key)) await loadKnight(key);
      const kn = buildKnight(0x25437d, undefined, key); if (!kn) continue; givePistol(kn);
      const turn = new THREE.Group(); turn.rotation.y = Math.PI; turn.add(kn);
      const slot = new THREE.Group(); slot.position.x = (i - 1.5) * 1.1; slot.add(turn); grp.add(slot);
      kn.userData.clipLayer = new ClipLayer(kn.userData.anim, key, kn.userData.scale || 1);
      bodies.push({ kn, key });
    }
    stage.show(grp, [0, 0.9, 0], [0, 1.3, 5.2]); ctx.clipBodies = bodies;
    stage.tick = (now) => {
      for (const b of bodies) {
        const L = b.kn.userData.clipLayer; L.force = picked ? { slot: picked, t0: L.force && L.force.slot === picked ? L.force.t0 : L.clock } : null;
        const info = picked && slotInfo(picked); if (info && info.kind !== 'loop' && L.tracks[0] && L.tracks[0].t > L.tracks[0].u.clip.dur + 0.7) { L.force.t0 = L.clock; L.tracks.length = 0; } // a one-shot plays again after a pause
        poseKnight(b.kn, now, { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, ready: picked === 'ready_idle', dead: false });
      }
    };
    ready = true;
  };
  const sel = (opts, value, onchange) => { const s = el('select'); for (const [v, l] of opts) s.appendChild(new Option(l, v)); s.value = value; s.onchange = () => onchange(s.value); return s; };
  const numIn = (value, [lo, hi], step, onchange) => { const i = el('input'); i.type = 'number'; i.min = lo; i.max = hi; i.step = step; i.value = value; i.style.width = '58px'; i.onchange = () => onchange(Math.min(hi, Math.max(lo, Number(i.value) || 0))); return i; };

  const table = el('div');
  function paint() {
    table.innerHTML = '';
    const libBox = el('div'); libBox.appendChild(el('div', 'dsec', `Uploaded clips (${lib.items.length})`));
    if (!lib.items.length) libBox.appendChild(el('div', 'dim', 'None yet.'));
    for (const it of lib.items) {
      const row = el('div', 'dmapbar'); row.append(el('b', '', it.name), el('small', 'dim', ` ${it.dur}s · ${it.frames} frames · ${it.loop ? 'loops' : 'one-shot'}${it.rootSpeed ? ` · travels ${it.rootSpeed.toFixed(2)} legs/s` : ''} · ${Math.round(it.bytes / 1024)} KB`));
      const del = el('button', 'dsmall', '🗑'); del.title = 'Delete this clip (slots using it go back to the built-in motion)'; del.onclick = async () => { if (!confirm(`Delete "${it.name}"?`)) return; const r = await ctx.api('/api/admin/clip/delete', { id: it.id }); if (!r.ok) return say(r.error); lib.items = r.items; for (const [s, c] of Object.entries(draft.clips || {})) if (c.id === it.id) delete draft.clips[s]; if (draft.clips && !Object.keys(draft.clips).length) delete draft.clips; live(); paint(); }; row.appendChild(del);
      libBox.appendChild(row);
    }
    table.appendChild(libBox);
    let group = '';
    for (const sl of SLOTS) {
      if (sl.group !== group) { group = sl.group; table.appendChild(el('div', 'dsec', group)); }
      const c = (draft.clips || {})[sl.id], cfg = { ...SLOT_DEFAULTS, ...(c || {}) };
      const row = el('div', 'slotrow'); row.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:4px 2px;border-bottom:1px solid #2a2238' + (picked === sl.id ? ';background:#241c38' : '');
      row.title = sl.hint; const nm = el('b', '', sl.label); nm.style.minWidth = '150px'; row.appendChild(nm);
      row.addEventListener('dragover', (e) => { e.preventDefault(); row.style.background = '#2a2240'; }); row.addEventListener('dragleave', () => { row.style.background = ''; });
      row.addEventListener('drop', (e) => { e.preventDefault(); row.style.background = ''; upload([...e.dataTransfer.files], sl.id); });
      row.appendChild(sel([['', '— built-in motion —'], ...lib.items.map((i) => [i.id, i.name])], c ? c.id : '', (v) => { if (!v) clearSlot(sl.id); else { setSlot(sl.id, { id: v }); commit('Pick a clip'); } paint(); }));
      if (c) {
        row.appendChild(sel(Object.entries(MASKS).map(([k, [l]]) => [k, l]), cfg.mask, (v) => { setSlot(sl.id, { mask: v }); commit('Clip mask'); }));
        row.append(el('small', 'dim', 'blend'), numIn(cfg.blend, SLOT_RANGES.blend, 0.05, (v) => { setSlot(sl.id, { blend: v }); commit('Clip blend'); }));
        row.append(el('small', 'dim', 'weight'), numIn(cfg.weight, SLOT_RANGES.weight, 0.05, (v) => { setSlot(sl.id, { weight: v }); commit('Clip weight'); }));
        row.append(el('small', 'dim', 'speed'), numIn(cfg.speed, SLOT_RANGES.speed, 0.05, (v) => { setSlot(sl.id, { speed: v }); commit('Clip speed'); }));
        const chk = (label, tip, key, on) => { const l = el('label', 'dchk'); const i = el('input'); i.type = 'checkbox'; i.checked = on; i.onchange = () => { setSlot(sl.id, { [key]: i.checked ? (key === 'match' ? undefined : true) : (key === 'match' ? false : undefined) }); commit(label); }; l.title = tip; l.append(i, ' ' + label); return l; };
        row.appendChild(chk('mirror', 'Play the clip mirrored left to right (a strafe left from a strafe right)', 'mirror', cfg.mirror));
        if (sl.kind === 'loop') row.appendChild(chk('match speed', 'Speed the clip up or down so the feet match the real movement speed (clips that travel)', 'match', cfg.match));
        else row.appendChild(chk('root motion', 'Keep the hips travelling the way the clip does (off: the body stays on the spot)', 'rootMotion', cfg.rootMotion));
        row.appendChild(sel([['all', 'all bodies'], ...BODY_KEYS.map((k) => [k, 'only ' + BODY_NAMES[k]])], Array.isArray(cfg.bodies) ? cfg.bodies[0] : 'all', (v) => { setSlot(sl.id, { bodies: v === 'all' ? undefined : [v] }); commit('Clip bodies'); }));
        const pv = el('button', 'dsmall' + (picked === sl.id ? ' on' : ''), '▶ Preview'); pv.onclick = () => { picked = picked === sl.id ? '' : sl.id; ctx.clipSlotPicked = picked; paint(); }; row.appendChild(pv);
        const x = el('button', 'dsmall', '✕'); x.title = 'Back to the built-in motion'; x.onclick = () => { clearSlot(sl.id); paint(); }; row.appendChild(x);
      } else row.appendChild(el('small', 'dim', 'built-in motion (drop a file here)'));
      table.appendChild(row);
    }
  }
  detail.append(drop, inp, status, previewBox, table);
  ctx.api('/api/admin/clips').then((r) => { if (r.ok) { lib.items = r.items; for (const c of Object.values(draft.clips || {})) if (clipStatus(c.id) === 'none') loadClip(c.id); } paint(); buildPreview().catch((e) => say('The preview could not start: ' + (e && e.message || e))); });
  paint();
}
