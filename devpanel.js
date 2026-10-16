// Staff panel (owner only), laid out like MMO Arena's: Dev | Admin tabs, a step row of pages, a searchable list on the left and the
// editor on the right. The pages are made for Aim Arena's assets: skills, icons and maps (and, on Admin, players, bans, announcements).
import { STEP_UP, wallTop, applyRules, registerCustomMap, hideCustomMap, TEAM_MAP_IDS, FFA_MAP_IDS, cleanWallPiece } from '/sim.js';
import { CUSTOM_STYLES, CUSTOM_COLORS, TEXTURE_SLOTS, cleanLook, MAP_OFF, applyMapOff, MAX_PIECES } from '/maps.js';
import { modelsPage, animPage, soundsPage, previewSound } from '/devmodels.js';
import { applyKnightAnim } from '/knight.js';
import { mapView3D } from '/mapview3d.js';
import { useNav, navNodeAt, G as navG } from '/nav.js';
import { staffTab, matchTools } from '/staffui.js';
import { runTour, TOURS, TOUR_CSS, tourSeen } from '/devtour.js';
import { DEV_POWERS, hasPower, withPower } from '/devpowers.js';
import { loadAssets, state as assetState } from '/assets.js';
import { spawnWarnings } from '/ffaspawn.js';
import { iconPackSection } from '/iconpackui.js';
let baseIcons = null;

export async function loadTuning(SPELLS, MAPS, ICON) {
  try {
    if (ICON && !baseIcons) baseIcons = { ...ICON };
    const j = await (await fetch('/api/tuning', { cache: 'no-store' })).json();
    if (!j || !j.ok) return null;
    for (const def of Object.values(j.custom || {})) registerCustomMap(def);
    if (MAPS) for (const [id, walls] of Object.entries(j.maps || {})) if (MAPS[id]) { MAPS[id].walls.length = 0; MAPS[id].walls.push(...walls); }
    if (j.rules) applyRules(j.rules);
    for (const [id, o] of Object.entries(j.tune || {})) {
      if (!SPELLS[id]) continue;
      if (o.cd) SPELLS[id].cd = o.cd;
      if (o.cost) SPELLS[id].cost = o.cost;
      if (o.name) SPELLS[id].name = o.name;
      if (o.desc) SPELLS[id].desc = o.desc;
      if (o.icon && ICON) ICON[id] = o.icon;
    }
    return j;
  } catch { return null; }
}

const $el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const IMG_MAX = 200 * 1024;
/** A skill's picture: the art in /icons, an uploaded picture (/uploads/...), or an emoji. `id` is the skill id (its own art shows when the icon is the built-in one). */
const artNode = (icon, id, size = 24) => {
  const own = !icon || (baseIcons && icon === baseIcons[id]);
  if (own || (typeof icon === 'string' && icon.startsWith('/uploads/'))) {
    const im = document.createElement('img'); im.src = own ? `/icons/${id}.webp` : icon; im.alt = ''; im.draggable = false; im.style.cssText = `width:${size}px;height:${size}px;object-fit:cover;border-radius:${Math.round(size / 6)}px;vertical-align:middle`;
    im.onerror = () => { if (own && icon) { const t = document.createElement('span'); t.textContent = icon; im.replaceWith(t); } };
    return im;
  }
  return $el('span', '', icon);
};
/** Client-side check before an upload (the server checks again). Returns an error text or ''. */
const checkImageFile = (f, max = IMG_MAX) => !f ? 'No file.' : !/\.(png|webp|jpe?g)$/i.test(f.name) && !/^image\/(png|webp|jpeg)$/.test(f.type) ? 'Use a .png, .webp or .jpg picture.' : f.size > max ? `Pictures can be ${Math.round(max / 1024)} KB at most (this one is ${Math.round(f.size / 1024)} KB).` : f.size < 24 ? 'That file is too small.' : '';
const toBase64 = (f) => new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1] || ''); fr.onerror = no; fr.readAsDataURL(f); });
/** Make `elm` accept dropped (or pasted) pictures; `onFile(file)` gets each valid one, `onBad(text)` the rejected ones. Shows a dashed outline while dragging. */
function imageDrop(elm, onFile, onBad) {
  elm.classList.add('dzone');
  const has = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  for (const ev of ['dragenter', 'dragover']) elm.addEventListener(ev, (e) => { if (!has(e)) return; e.preventDefault(); e.stopPropagation(); elm.classList.add('dropping'); });
  elm.addEventListener('dragleave', (e) => { if (e.target === elm || !elm.contains(e.relatedTarget)) elm.classList.remove('dropping'); });
  elm.addEventListener('drop', (e) => {
    if (!has(e)) return; e.preventDefault(); e.stopPropagation(); elm.classList.remove('dropping');
    for (const f of [...e.dataTransfer.files].slice(0, 5)) { const bad = checkImageFile(f); if (bad) onBad && onBad(`${f.name}: ${bad}`); else onFile(f); }
  });
}
/** A drop box with a "choose a file" button: shows what it takes, previews the picture before it is sent. */
function dropBox(label, onFile, onBad) {
  const box = $el('div', 'dbox'); box.append($el('div', 'dboxt', label), $el('small', '', `.png .webp .jpg, up to ${IMG_MAX / 1024} KB. Drop it here or`));
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.png,.webp,.jpg,.jpeg,image/png,image/webp,image/jpeg'; inp.style.display = 'none';
  const pick = $el('button', 'dsmall', 'Choose a file…'); pick.onclick = () => inp.click();
  inp.onchange = () => { const f = inp.files[0]; inp.value = ''; if (!f) return; const bad = checkImageFile(f); if (bad) onBad && onBad(bad); else onFile(f); };
  const prev = $el('div', 'dprev'); box.append(pick, inp, prev);
  imageDrop(box, onFile, onBad);
  box.preview = (f) => { prev.innerHTML = ''; const im = document.createElement('img'); im.src = URL.createObjectURL(f); im.onload = () => URL.revokeObjectURL(im.src); prev.append(im, $el('small', '', `${f.name} · ${Math.round(f.size / 1024)} KB · uploading…`)); };
  return box;
}
const DZ_CSS = `#devp .dzone.dropping{outline:3px dashed #b58cff;outline-offset:2px;background:rgba(120,80,190,.18)}
#devp .dbox{border:2px dashed #4a3d68;border-radius:10px;padding:10px 12px;display:flex;flex-wrap:wrap;gap:8px 10px;align-items:center;margin:8px 0;color:#cdbf9a;flex:1;min-width:240px}
#devp .dboxt{font:700 12px var(--serif);letter-spacing:2px;text-transform:uppercase;color:var(--gold);width:100%}
#devp .dprev{display:flex;gap:8px;align-items:center;width:100%} #devp .dprev img{width:48px;height:48px;object-fit:cover;border-radius:8px}
#devp .dartrow{display:flex;gap:14px;align-items:center;margin-bottom:10px;flex-wrap:wrap} #devp .dartbig{width:84px;height:84px;display:flex;align-items:center;justify-content:center;font-size:54px;border:1px solid #3d3352;border-radius:12px;background:#0d0c11}
#devp .dgal{display:flex;flex-wrap:wrap;gap:8px} #devp .dgi{position:relative;width:86px;border:1px solid #3d3352;border-radius:8px;padding:4px;text-align:center;background:#0d0c11} #devp .dgi.on{border-color:var(--gold)}
#devp .dgi img{width:72px;height:72px;object-fit:cover;border-radius:6px;cursor:pointer} #devp .dgi small{display:block;font-size:10px;color:#8b8372;overflow:hidden;text-overflow:ellipsis;white-space:nowrap} #devp .dgi button{position:absolute;top:2px;right:2px;padding:0 5px}
#devp .dnavic img{display:block}`;
const GROUPS = [
  ['Movement', ['dash', 'blink', 'grapple']],
  ['Defence', ['shield', 'heal', 'smoke', 'decoy']],
  ['Control', ['shockwave', 'pushback', 'bind', 'nova', 'slowtrap', 'gravity', 'polymorph']],
  ['Offence', ['firepool', 'barbed', 'overcharge', 'mark']],
];
const ICON_PICKS = ['⚡', '✨', '❤️', '🛡️', '💨', '🔥', '❄️', '🌀', '🎯', '💥', '🧲', '🪝', '🐑', '👁️', '🗡️', '🏹', '💣', '🧪', '☠️', '💀', '💎', '⭐', '🌑', '🌩️', '🧙', '👹', '🥷', '🪄', '🔮', '🧿'];
const KINDS = ['cover', 'low', 'shield', 'temple', 'ramp', 'walkway', 'gate'];
/** The map editor's palette: what a new piece is (kind, height, and the size a plain click places; dragging draws any size). */
const PIECES = [
  ['Wall', 'cover', 3, 4, 0.5], ['Tall wall', 'cover', 5, 6, 0.6], ['Low wall', 'low', 1, 4, 0.5], ['Pillar', 'cover', 4.5, 1, 1], ['Thick pillar', 'cover', 4.5, 2, 2],
  ['Crate', 'low', 1.3, 1.5, 1.5], ['Big block', 'cover', 3, 4, 4], ['Barrier', 'low', 1.1, 3, 0.6], ['Shield', 'shield', 2.4, 2.5, 0.4], ['Temple block', 'temple', 3.5, 3, 3], ['Long corridor wall', 'cover', 3.5, 10, 0.5],
  ['Jump-up platform', 'low', 1.1, 6, 6],
  ['Ramp (2 m up)', 'ramp', 2, 6, 3, { ramp: 'px', y0: 0 }], ['Long ramp (3 m up)', 'ramp', 3, 9, 3, { ramp: 'px', y0: 0 }], ['Wide ramp (1.5 m up)', 'ramp', 1.5, 5, 6, { ramp: 'px', y0: 0 }],
  ['Gate (opens after 3 s)', 'gate', 5, 12, 1.6, { gate: { open: 3, dur: 2.5, dir: 'up' } }],
  ['Walkway (raised, 2.6 m)', 'walkway', 3, 10, 3, { y0: 2.6 }], ['Long walkway', 'walkway', 3, 18, 3, { y0: 2.6 }], ['High walkway (4 m)', 'walkway', 4.4, 10, 3, { y0: 4 }],
];
let tool = 0;
const COLORS = { cover: '#8a7a5a', low: '#5a7a8a', shield: '#6a5aa0', temple: '#a07a3a', ramp: '#b0a070', walkway: '#6fa5a0', gate: '#d0603a', roof: '#3fb0c0' };
/** Ready-made groups for the map editor ("Insert template"): pieces relative to the group's centre, all in the editor's row format. */
const TEMPLATES = [
  ['Overlook: deck with ramp', 'A raised deck (walk under it, stand on it) with a ramp up its south side', [{ kind: 'walkway', cx: 0, cz: 0, w: 9, d: 7, h: 2.5, y0: 2.2 }, { kind: 'ramp', cx: 0, cz: 6.75, w: 3, d: 6.5, h: 2.95, y0: 0, ramp: 'nz' }]],
  ['Catwalk bridge', 'A long narrow walkway with a ramp at each end', [{ kind: 'walkway', cx: 0, cz: 0, w: 14, d: 3, h: 2.5, y0: 2.2 }, { kind: 'ramp', cx: -10.25, cz: 0, w: 6.5, d: 3, h: 2.95, y0: 0, ramp: 'px' }, { kind: 'ramp', cx: 10.25, cz: 0, w: 6.5, d: 3, h: 2.95, y0: 0, ramp: 'nx' }]],
  ['Gate screen', 'A tall shield wall with a short return at each end, like a spawn gate', [{ kind: 'shield', cx: 0, cz: 0, w: 14, d: 1.2, h: 3.5 }, { kind: 'shield', cx: -6.6, cz: 3.25, w: 1.2, d: 5.3, h: 3.5 }, { kind: 'shield', cx: 6.6, cz: 3.25, w: 1.2, d: 5.3, h: 3.5 }]],
  ['Pillar ring', 'Eight tall pillars in a ring with a low block in the middle', [...[[-5, -5], [0, -7], [5, -5], [7, 0], [5, 5], [0, 7], [-5, 5], [-7, 0]].map(([x, z]) => ({ kind: 'cover', cx: x, cz: z, w: 1.6, d: 1.6, h: 3 })), { kind: 'low', cx: 0, cz: 0, w: 3, d: 3, h: 1 }]],
  ['L corner', 'Two tall walls forming an L: cover from two sides', [{ kind: 'cover', cx: 0, cz: 0, w: 6, d: 1.2, h: 3 }, { kind: 'cover', cx: -2.4, cz: 3.1, w: 1.2, d: 5, h: 3 }]],
  ['Barricade row', 'Three low walls with gaps, for peeking and ducking', [-5, 0, 5].map((x) => ({ kind: 'low', cx: x, cz: 0, w: 3.5, d: 1.2, h: 1 }))],
  ['Plaza block', 'A temple block ringed with low walls', [{ kind: 'temple', cx: 0, cz: 0, w: 4, d: 4, h: 3.5 }, { kind: 'low', cx: 0, cz: -4.5, w: 6, d: 1.2, h: 1 }, { kind: 'low', cx: 0, cz: 4.5, w: 6, d: 1.2, h: 1 }]],
];
const STYLE_LABELS = { marble: 'Marble', forge: 'Forge', ice: 'Ice', brick: 'Mossy brick', crypt: 'Crypt', sandstone: 'Sandstone', dust: 'Dust: brick, crates, sand (Hub Plaza, Dust 2)', duststeel: 'Dust: steel and rust (Cellblock)', dustcobble: 'Dust: brick and cobble (Highline)', forum: 'Forum: carved stone and sand (Sunken Forum)', dustroof: 'Rooftop: vents and steel (Skybridge)', glacier: 'Glacier: ice and snow (Frostfield)', smelter: 'Smelter: basalt and black brick', dustplaza: 'Plaza: plaster and crates (THE GATE)', overgrown: 'Overgrown: moss and dirt', dustbazaar: 'Bazaar: plaster, brick and crates (Bazaar Square)', dustvillage: 'Village: sandbrick, mossy brick and planks (Cobble Row)', dustharbor: 'Harbor: steel, rust and hazard stripes (Harbor Yard)' };
const COLOR_LABELS = { haze: 'Sky haze', gold: 'Trim', accent: 'Glow', torch: 'Torch light', stone: 'Stone tint', sand: 'Low-wall tint', floor: 'Floor tint' };
const TINT_ONLY = ['stone', 'sand', 'floor']; // these multiply the textures: unset means no tint (white)
const hex6 = (n) => (typeof n === 'number' ? '#' + n.toString(16).padStart(6, '0') : /^#[0-9a-f]{6}$/i.test(n) ? n : '#888888');
const DIRS = [['px', 'rises toward +X (right)'], ['nx', 'rises toward −X (left)'], ['pz', 'rises toward +Z (down)'], ['nz', 'rises toward −Z (up)']];

export async function openDevPanel({ SPELLS, MAPS, ICON, token, tab = 'dev', tryMap = null, powers = null, watch = () => {} }) {
  const may = (id) => !powers || powers.includes(id); // what the owner left on for this dev (null = everything)
  if (document.getElementById('devp')) return;
  const live = await loadTuning(SPELLS, MAPS, ICON);
  await loadAssets();
  const base = (live && live.base) || {};
  const api = async (path, body) => {
    const r = await fetch(path, { method: body ? 'POST' : 'GET', cache: 'no-store', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token() }, body: body ? JSON.stringify(body) : undefined });
    return r.json().catch(() => ({ ok: false, error: 'The server did not answer properly.' }));
  };

  if (!document.getElementById('devdzcss')) { const st = document.createElement('style'); st.id = 'devdzcss'; st.textContent = DZ_CSS; document.head.appendChild(st); }
  const root = $el('div'); root.id = 'devp';
  const card = $el('div', 'dcard'); root.appendChild(card);
  // ---- top tabs: Dev | Admin
  const top = $el('div', 'dtop');
  const tDev = $el('button', 'dtoptab', 'Dev'), tAdm = $el('button', 'dtoptab', 'Admin');
  const tourBtn = $el('button', 'dsmall dtours', '? Tours');
  const closeBtn = $el('button', 'dclose', '✕'); closeBtn.onclick = () => root.remove();
  top.append(tDev, tAdm, $el('span', 'dgrow'), tourBtn, closeBtn); card.appendChild(top);
  const devView = $el('div', 'dview'), admView = $el('div', 'dview'); card.append(devView, admView);

  // =================================================================== DEV
  const sub = $el('div', 'dsubtabs');
  const sEdit = $el('button', 'dsub on', 'Edit values'), sTools = $el('button', 'dsub', 'Match tools');
  sub.append(sEdit, sTools); devView.appendChild(sub);
  const editView = $el('div', 'dedit'), toolsView = $el('div', 'dtools'); toolsView.style.display = 'none'; devView.append(editView, toolsView);

  // draft of skill values (what is typed) vs live (what is saved on the server)
  const draft = {};
  for (const [id, sp] of Object.entries(SPELLS)) draft[id] = { cd: sp.cd, cost: sp.cost, name: sp.name, desc: sp.desc, icon: (ICON && ICON[id]) || '' };
  const liveVals = JSON.parse(JSON.stringify(draft));
  // per-skill number fields (sim.js SPELL_FIELDS): draftN = what is typed, liveN = what the server has; no fields from the server = the section stays hidden
  const fields = Array.isArray(live && live.spellFields) ? live.spellFields.filter((f) => SPELLS[f.spell]) : [];
  const draftN = {}; let liveN = {};
  for (const f of fields) { const cur = (((live && live.nums) || {})[f.spell] || {})[f.key]; (draftN[f.spell] = draftN[f.spell] || {})[f.key] = cur ?? f.base; (liveN[f.spell] = liveN[f.spell] || {})[f.key] = cur ?? f.base; }
  // the description with its {key} placeholders filled from what is typed (same rules as sim.js resolveDesc: {key} or {key:u} with the unit)
  const unitOf = {}; for (const f of fields) unitOf[f.spell + '.' + f.key] = f.unit || '';
  const resolveLive = (id, text) => String(text ?? '').replace(/\{(\w+)(?::(\w+))?\}/g, (m, key, fm) => { const v = draftN[id] && draftN[id][key]; if (typeof v !== 'number') return m; return String(+v.toFixed(2)) + (fm === 'u' ? unitOf[id + '.' + key] || '' : ''); });
  const numsDiff = () => fields.filter((f) => draftN[f.spell][f.key] !== liveN[f.spell][f.key]);
  const numsBack = () => { for (const f of fields) draftN[f.spell][f.key] = f.base; };
  let sessionKept = false;
  const baseOf = (id) => ({ cd: (base[id] || {}).cd ?? SPELLS[id].cd, cost: (base[id] || {}).cost ?? SPELLS[id].cost, name: (base[id] || {}).name ?? SPELLS[id].name, desc: (base[id] || {}).desc ?? SPELLS[id].desc, icon: (baseIcons && baseIcons[id]) || '' });
  // models, sounds and animation numbers (what is saved vs what is being edited)
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const saved = { active: clone(assetState.active), anim: clone(assetState.anim) };
  const draftA = { active: clone(assetState.active), anim: clone(assetState.anim) };
  let itemsList = clone(assetState.items);
  const ctx = {
    draft: draftA, saved, stages: [], modelSlot: 'body', soundSel: 'shot', animSel: 'stride', limits: { modelBytes: 600 * 1024, soundBytes: 300 * 1024 },
    items: () => itemsList, setItems: (l) => { itemsList = l; assetState.items = l; }, api: null, say: null, paint: null, refreshCount: null,
    play: async (id, vol) => { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') await actx.resume(); await previewSound(id, vol, actx); } catch { /* no audio */ } },
  };
  let actx = null;
  const assetDiff = () => { let n = 0; if (JSON.stringify(draftA.active.body) !== JSON.stringify(saved.active.body)) n++; if (JSON.stringify(draftA.active.gun) !== JSON.stringify(saved.active.gun)) n++; for (const ev of new Set([...Object.keys(draftA.active.sounds), ...Object.keys(saved.active.sounds)])) if (JSON.stringify(draftA.active.sounds[ev]) !== JSON.stringify(saved.active.sounds[ev])) n++; for (const k of new Set([...Object.keys(draftA.anim), ...Object.keys(saved.anim)])) if (JSON.stringify(draftA.anim[k]) !== JSON.stringify(saved.anim[k])) n++; return n; };
  const optState = { cur: null, live: null, base: null, info: null }; // game options: typed / saved / original
  const optDiff = () => (optState.cur ? Object.keys(optState.cur).filter((k) => optState.cur[k] !== optState.live[k]) : []);
  const pending = () => { let n = assetDiff() + numsDiff().length + optDiff().length; for (const id of Object.keys(draft)) for (const k of Object.keys(draft[id])) if (String(draft[id][k]) !== String(liveVals[id][k])) n++; return n; };

  const bar = $el('div', 'dbar');
  const isOwner = powers === null, canLive = isOwner || may('savelive');
  const keep = $el('button', 'dgold', 'Save for everyone'), sess = $el('button', '', 'Keep for my session'), prop = $el('button', 'dgold', 'Propose to owner');
  const back = $el('button', '', 'Put all back'), changes = $el('button', '', 'Changes (0)');
  keep.title = 'Everyone gets these numbers from the next match on.'; sess.title = 'Only this browser tab plays on these numbers until you reload. Nobody else sees them.'; prop.title = 'Sends your changes (old and new numbers) to the owner\'s Proposals tab. Nothing goes live until the owner applies it.';
  const note = $el('span', 'dnote');
  if (!canLive) keep.style.display = 'none';
  if (isOwner) prop.style.display = 'none';
  bar.append(keep, sess, prop, back, changes, note); editView.appendChild(bar);
  const stepRow = $el('div', 'dsteps'); editView.appendChild(stepRow);
  const searchRow = $el('div', 'dsearchrow');
  const search = $el('input'); search.type = 'text'; search.placeholder = 'Search skills…';
  const resetPage = $el('button', '', '↺ Reset this page');
  searchRow.append(search, resetPage); editView.appendChild(searchRow);
  const split = $el('div', 'dsplit'); const nav = $el('div', 'dnav'), detail = $el('div', 'ddetail'); split.append(nav, detail); editView.appendChild(split);

  const PAGES = [['What they do', may('tuning') ? [['skills', 'Skills']] : []], ['Look', [['icons', 'Icon edit'], ...(may('models') ? [['models', 'Models'], ['anims', 'Animations'], ['sounds', 'Sounds']] : [])]], ['Rules', may('tuning') ? [['options', 'Game options']] : []], ['World', may('maps') ? [['maps', 'Maps']] : []]].filter(([, l]) => l.length);
  let page = 'skills', selected = 'dash', mapSel = Object.keys(MAPS)[0];
  const collapsed = new Set(), openGroups = new Set();
  const say = (t) => { note.textContent = t; };
  const refreshCount = () => { changes.textContent = `Changes (${pending()})`; };
  // upload a skill picture; returns the stored item ({ id, url ... }) or null
  const uploadImage = async (f) => {
    const bad = checkImageFile(f); if (bad) { say(bad); return null; }
    say(`Uploading ${f.name}…`);
    const r = await api('/api/admin/asset', { kind: 'image', name: f.name.replace(/\.[^.]+$/, ''), data: await toBase64(f) });
    if (!r.ok) { say(r.error || 'Upload failed.'); return null; }
    itemsList = r.items; assetState.items = r.items; say(`Uploaded ${r.item.name}.`); return r.item;
  };
  // A file dropped anywhere on the dev window that no page took: a .glb is kept as a model, a sound as a sound, a picture as a picture (same checks as the pages).
  { const files = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
    root.addEventListener('dragover', (e) => { if (files(e)) e.preventDefault(); });
    root.addEventListener('drop', async (e) => {
      if (!files(e) || e.defaultPrevented) return; e.preventDefault(); // a page that took the drop already called preventDefault
      for (const f of [...e.dataTransfer.files].slice(0, 5)) {
        const kind = /\.glb$/i.test(f.name) ? 'model' : /\.(wav|mp3|ogg)$/i.test(f.name) || f.type.startsWith('audio/') ? 'sound' : /\.(png|webp|jpe?g)$/i.test(f.name) ? 'image' : '';
        if (!kind) { say(`${f.name}: drop a .glb model, a .wav/.mp3/.ogg sound or a .png/.webp/.jpg picture.`); continue; }
        if (kind === 'image') { const bad = checkImageFile(f); if (bad) { say(`${f.name}: ${bad}`); continue; } }
        say(`Uploading ${f.name}…`);
        const r = await api('/api/admin/asset', { kind, name: f.name.replace(/\.[^.]+$/, ''), data: await toBase64(f) });
        if (!r.ok) { say(`${f.name}: ${r.error || 'Upload failed.'}`); continue; }
        assetState.items = r.items; itemsList = r.items; say(`Uploaded ${r.item.name} (${kind}). Pick it on the Models, Sounds or skill page.`);
      }
    });
  }
  const setArt = async (id, f, box) => {
    if (box && box.preview) box.preview(f);
    const it = await uploadImage(f); if (!it) return;
    draft[id].icon = it.url; refreshCount(); paint(); say(`${draft[id].name} now uses ${it.name}. Press "Keep for everyone" to publish.`);
  };

  const paintSteps = () => {
    stepRow.innerHTML = '';
    PAGES.forEach(([step, list], i) => {
      stepRow.appendChild($el('span', 'dstep', `${i ? '› ' : ''}${step.toUpperCase()}:`));
      for (const [id, label] of list) { const b = $el('button', 'dpage' + (id === page ? ' on' : ''), label); b.onclick = () => { page = id; search.value = ''; search.placeholder = `Search ${label.toLowerCase()}…`; paint(); }; stepRow.appendChild(b); }
    });
  };

  // ---- left list
  const skillNav = () => {
    nav.innerHTML = '';
    const q = search.value.trim().toLowerCase();
    const seen = new Set();
    const groups = GROUPS.map(([g, ids]) => [g, ids.filter((i) => SPELLS[i])]);
    const rest = Object.keys(SPELLS).filter((i) => !groups.some(([, ids]) => ids.includes(i)));
    if (rest.length) groups.push(['Other', rest]);
    for (const [g, ids] of groups) {
      const shown = ids.filter((id) => !q || SPELLS[id].name.toLowerCase().includes(q) || id.includes(q) || (draft[id].desc || '').toLowerCase().includes(q));
      if (!shown.length) continue;
      const h = $el('div', 'dgroup', `${collapsed.has(g) ? '▶' : '▼'} ${g}`); h.appendChild($el('small', '', ` ${shown.length}`));
      h.onclick = () => { if (collapsed.has(g)) collapsed.delete(g); else collapsed.add(g); skillNav(); };
      nav.appendChild(h);
      if (collapsed.has(g) && !q) continue;
      for (const id of shown) {
        seen.add(id);
        const b = $el('button', 'dnavitem' + (id === selected ? ' on' : ''));
        const ic = $el('span', 'dnavic'); ic.appendChild(artNode(draft[id].icon || (ICON && ICON[id]), id));
        b.append(ic, $el('span', 'dnavname', draft[id].name), $el('small', '', (SPELLS[id].aim || SPELLS[id].buff) ? 'aimed' : 'instant')); b.title = resolveLive(id, draft[id].desc); { const dd = $el('div', 'dnavdesc', resolveLive(id, draft[id].desc)); dd.style.cssText = 'flex-basis:100%;font-size:11px;opacity:.65;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:left;margin-left:32px'; b.style.flexWrap = 'wrap'; b.appendChild(dd); }
        if (['cd', 'cost', 'name', 'desc', 'icon'].some((k) => String(draft[id][k]) !== String(liveVals[id][k])) || numsDiff().some((f) => f.spell === id)) b.classList.add('chg');
        b.onclick = () => { selected = id; paint(); };
        imageDrop(b, (f) => { selected = id; setArt(id, f); }, say);
        b.title = 'Drop a picture here to replace this skill\'s art';
        nav.appendChild(b);
      }
    }
    if (!nav.children.length) nav.appendChild($el('div', 'dim', 'Nothing matches.'));
  };

  const field = (label, input, hint, wasText) => {
    const row = $el('div', 'dfield'); row.appendChild($el('span', 'dflabel', label));
    const right = $el('span', 'dfright'); right.appendChild(input); if (wasText) right.appendChild($el('small', 'dwas', wasText)); if (hint) right.appendChild($el('small', 'dhint', hint));
    row.appendChild(right); return row;
  };
  const numInput = (id, key, min, max, step) => {
    const i = $el('input'); i.type = 'number'; i.min = min; i.max = max; i.step = step; i.value = draft[id][key];
    i.oninput = () => { const n = Number(i.value); if (Number.isFinite(n)) { draft[id][key] = n; i.classList.toggle('chg', String(n) !== String(baseOf(id)[key])); refreshCount(); skillNavSoft(); } };
    i.classList.toggle('chg', String(draft[id][key]) !== String(baseOf(id)[key]));
    return i;
  };
  const skillNavSoft = () => { for (const b of nav.querySelectorAll('.dnavitem')) { /* keep focus in the field: only mark rows */ } };

  const skillDetail = () => {
    detail.innerHTML = '';
    const id = selected, sp = SPELLS[id], d = draft[id], b = baseOf(id);
    if (!sp) return;
    const head = $el('div', 'dhead'); head.appendChild($el('div', 'dtitle', d.name));
    const rs = $el('button', 'dsmall', '↺ Reset this'); rs.onclick = () => { Object.assign(d, b); for (const f of fields) if (f.spell === id) draftN[id][f.key] = f.base; refreshCount(); paint(); };
    head.appendChild(rs); detail.appendChild(head);
    const chips = $el('div', 'dchips');
    for (const t of [(sp.aim || sp.buff) ? 'Aimed: press, then shoot' : 'Instant', `${d.cd}s cooldown`, `Costs ${d.cost} point${d.cost > 1 ? 's' : ''}`, 'Max 5 points per loadout']) chips.appendChild($el('span', 'dchip', t));
    detail.appendChild(chips);
    const artRow = $el('div', 'dartrow'); const artBig = $el('div', 'dartbig'); artBig.appendChild(artNode(d.icon || (ICON && ICON[id]), id, 72));
    const artBox = dropBox('Skill art', (f) => setArt(id, f, artBox), say); artRow.append(artBig, artBox); detail.appendChild(artRow);
    const sumEl = $el('div', 'dsummary', `${d.name} · ${resolveLive(id, d.desc)}`); detail.appendChild(sumEl);
    const sec = $el('div', 'dsec', 'Values'); detail.appendChild(sec);
    const nm = $el('input'); nm.type = 'text'; nm.maxLength = 24; nm.value = d.name; nm.oninput = () => { d.name = nm.value; refreshCount(); head.firstChild.textContent = nm.value; };
    const ds = $el('input'); ds.type = 'text'; ds.maxLength = 220; ds.value = d.desc; ds.style.width = '100%'; const resolved = $el('div', 'dsummary dresolved'), chips2 = $el('div', 'dchips');
    const upd = () => { resolved.textContent = 'Shown to players: ' + resolveLive(id, ds.value); sumEl.textContent = `${d.name} · ${resolveLive(id, ds.value)}`; };
    ds.oninput = () => { d.desc = ds.value; refreshCount(); upd(); skillNav(); }; upd();
    for (const f of fields.filter((q) => q.spell === id)) { const c = $el('button', 'dchip', `{${f.key}}`); c.type = 'button'; c.title = `${f.label} (${f.unit || 'number'}): inserts the live value. Use {${f.key}:u} to add the unit.`; c.onclick = () => { const a = ds.selectionStart ?? ds.value.length, e = ds.selectionEnd ?? a; ds.value = ds.value.slice(0, a) + c.textContent + ds.value.slice(e); ds.focus(); ds.setSelectionRange(a + c.textContent.length, a + c.textContent.length); ds.oninput(); }; chips2.appendChild(c); }
    detail.append(
      field('Name', nm, '', d.name !== b.name ? `was ${b.name}` : ''),
      field('Description', ds, 'shown on the skill card. {key} placeholders are filled with the skill\'s numbers (below); {key:u} adds the unit', ''),
      resolved, ...(chips2.children.length ? [chips2] : []),
      field('Cooldown', numInput(id, 'cd', 1, 120, 0.5), 'seconds', `default ${b.cd}`),
      field('Point cost', numInput(id, 'cost', 1, 5, 1), 'of your 5 points', `default ${b.cost}`),
    );
    // every other number of this skill, grouped like MMO Arena's designer (fold-outs; a group with a changed number stays open)
    const mine = fields.filter((f) => f.spell === id);
    for (const g of ['Damage', 'Timing', 'Area', 'Movement', 'Effects']) {
      const list = mine.filter((f) => (f.group || 'Effects') === g); if (!list.length) continue;
      const open = list.some((f) => draftN[id][f.key] !== liveN[id][f.key]) || openGroups.has(g);
      const head2 = $el('div', 'dsec dfold', `${open ? '▼' : '▶'} ${g}`); const bodyG = $el('div', 'dfoldbody'); bodyG.style.display = open ? '' : 'none';
      head2.onclick = () => { const o = bodyG.style.display === 'none'; bodyG.style.display = o ? '' : 'none'; head2.textContent = `${o ? '▼' : '▶'} ${g}`; if (o) openGroups.add(g); else openGroups.delete(g); };
      for (const f of list) {
        const i = $el('input'); i.type = 'number'; i.min = f.min; i.max = f.max; i.step = f.step; i.value = draftN[id][f.key]; i.title = f.hint || '';
        const mark = () => i.classList.toggle('chg', draftN[id][f.key] !== f.base);
        i.oninput = () => { const n = Number(i.value); if (Number.isFinite(n)) { draftN[id][f.key] = Math.min(f.max, Math.max(f.min, n)); mark(); refreshCount(); } };
        mark();
        const undo = $el('button', 'dsmall', '↺'); undo.title = `Put back to ${f.base}${f.unit || ''}`; undo.onclick = () => { draftN[id][f.key] = f.base; refreshCount(); paint(); };
        const row = field(f.label, i, `${f.unit || ''} ${f.hint ? '· ' + f.hint : ''}`.trim(), `default ${f.base}${f.unit || ''}`); row.querySelector('.dfright').appendChild(undo);
        bodyG.appendChild(row);
      }
      detail.append(head2, bodyG);
    }
  };

  const iconDetail = () => {
    detail.innerHTML = '';
    const id = selected, d = draft[id], b = baseOf(id);
    const head = $el('div', 'dhead'); head.appendChild($el('div', 'dtitle', `${d.name} icon`));
    const rs = $el('button', 'dsmall', '↺ Reset this'); rs.onclick = () => { d.icon = b.icon; refreshCount(); paint(); };
    head.appendChild(rs); detail.appendChild(head);
    detail.appendChild($el('div', 'dsummary', 'Pick the picture shown for this skill on the skill bar and in the menu. Looks only: never changes a match.'));
    const big = $el('div', 'dbigicon'); big.appendChild(artNode(d.icon || (ICON && ICON[id]), id, 96)); detail.appendChild(big);
    const iBox = dropBox('Drop a picture for this skill', (f) => setArt(id, f, iBox), say); detail.appendChild(iBox);
    const mine = (itemsList || []).filter((i) => i.kind === 'image');
    detail.appendChild($el('div', 'dsec', `Uploaded pictures (${mine.length})`));
    const gal = $el('div', 'dgal');
    for (const it of mine) {
      const c = $el('div', 'dgi' + (d.icon === it.url ? ' on' : '')); const im = document.createElement('img'); im.src = it.url; im.alt = it.name; im.title = `Use ${it.name} for ${d.name}`;
      im.onclick = () => { d.icon = it.url; refreshCount(); paint(); };
      const x = $el('button', 'dsmall', '✕'); x.title = 'Delete this picture'; x.onclick = async () => { if (!confirm(`Delete ${it.name}? Skills using it go back to their own art.`)) return; const r = await api('/api/admin/asset/delete', { id: it.id }); if (!r.ok) return say(r.error || 'Failed.'); itemsList = r.items; assetState.items = r.items; for (const k of Object.keys(draft)) { if (draft[k].icon === it.url) draft[k].icon = baseOf(k).icon; if (liveVals[k].icon === it.url) liveVals[k].icon = baseOf(k).icon; if (ICON && ICON[k] === it.url) ICON[k] = baseOf(k).icon; } refreshCount(); paint(); };
      c.append(im, $el('small', '', `${it.name} · ${Math.round(it.bytes / 1024)} KB`), x); gal.appendChild(c);
    }
    if (!mine.length) gal.appendChild($el('div', 'dim', 'Nothing uploaded yet.'));
    detail.appendChild(gal);
    if (may('tuning') || may('models')) { // icon packs: zip import, 128 x 128 WebP, rename, delete, pick an icon for this skill
      const holder = $el('div'); detail.appendChild(holder);
      iconPackSection({ api, say, current: () => draft[id].icon, pick: (u) => { draft[id].icon = u; refreshCount(); paint(); say(`${d.name} now uses that icon. Press "Save for everyone" to publish.`); },
        changed: (l, gone) => { if (!gone) return; const pre = `/uploads/pack/${gone}/`; for (const k of Object.keys(draft)) { if (String(draft[k].icon).startsWith(pre)) draft[k].icon = baseOf(k).icon; if (String(liveVals[k].icon).startsWith(pre)) liveVals[k].icon = baseOf(k).icon; if (ICON && String(ICON[k]).startsWith(pre)) ICON[k] = baseOf(k).icon; } refreshCount(); paint(); } })
        .then((el) => { if (holder.isConnected) holder.appendChild(el); }).catch(() => {});
    }
    const grid = $el('div', 'dicons');
    for (const ch of ICON_PICKS) { const x = $el('button', 'dicon' + (d.icon === ch ? ' on' : ''), ch); x.onclick = () => { d.icon = ch; refreshCount(); paint(); }; grid.appendChild(x); }
    detail.appendChild(grid);
    const custom = $el('input'); custom.type = 'text'; custom.maxLength = 4; custom.placeholder = 'or type your own emoji'; custom.value = ICON_PICKS.includes(d.icon) || String(d.icon).startsWith('/') ? '' : d.icon;
    custom.oninput = () => { d.icon = custom.value.trim(); refreshCount(); big.replaceChildren(artNode(d.icon, id, 96)); };
    detail.appendChild(field('Your own', custom, '', ''));
  };

  // ---- maps
  let rows = [], focus = -1, cv = null, spSt = null, lookSt = null; // spSt: the spawn points being edited { id, team: [{x,z,yaw}], ffa: [{x,z}] }
  const toRows = (walls) => walls.map((w) => ({ kind: w.kind, cx: +((w.minX + w.maxX) / 2).toFixed(2), cz: +((w.minZ + w.maxZ) / 2).toFixed(2), w: +(w.maxX - w.minX).toFixed(2), d: +(w.maxZ - w.minZ).toFixed(2), h: w.h, ...(w.ramp ? { ramp: w.ramp } : {}), ...(w.y0 ? { y0: w.y0 } : {}), ...(w.roof ? { roof: true } : {}), ...(w.tint ? { tint: w.tint } : {}), ...(w.gate ? { gate: { ...w.gate } } : {}) }));
  const toWalls = () => rows.map((r) => ({ kind: r.kind, minX: r.cx - r.w / 2, maxX: r.cx + r.w / 2, minZ: r.cz - r.d / 2, maxZ: r.cz + r.d / 2, h: r.h, ...(r.ramp ? { ramp: r.ramp } : {}), ...(r.y0 ? { y0: r.y0 } : {}), ...(r.roof ? { roof: true } : {}), ...(r.tint ? { tint: r.tint } : {}), ...(r.gate ? { gate: { ...r.gate } } : {}) }));
  const drawMap = () => {
    const m = MAPS[mapSel]; if (!m || !cv) return;
    const g = cv.getContext('2d'), S = cv.width, sc = (S - 20) / (2 * m.size);
    const X = (x) => 10 + (x + m.size) * sc, Z = (z) => 10 + (z + m.size) * sc;
    g.clearRect(0, 0, S, S); g.strokeStyle = '#3a352c'; g.strokeRect(X(-m.size), Z(-m.size), 2 * m.size * sc, 2 * m.size * sc);
    rows.forEach((r, i) => {
      g.globalAlpha = i === focus ? 1 : 0.75; g.fillStyle = COLORS[r.kind] || '#8a7a5a';
      g.fillRect(X(r.cx - r.w / 2), Z(r.cz - r.d / 2), r.w * sc, r.d * sc);
      if (i === focus) { g.strokeStyle = '#ffd24a'; g.lineWidth = 2; g.strokeRect(X(r.cx - r.w / 2), Z(r.cz - r.d / 2), r.w * sc, r.d * sc); g.lineWidth = 1; }
    });
    g.globalAlpha = 1;
    for (const sp of m.spawns || []) { g.fillStyle = '#3b82ff'; g.beginPath(); g.arc(X(sp.x), Z(sp.z), 3.5, 0, 7); g.fill(); if (!m.spawns2) { g.fillStyle = '#ff5436'; g.beginPath(); g.arc(X(-sp.x), Z(-sp.z), 3.5, 0, 7); g.fill(); } }
    for (const sp of m.spawns2 || []) { g.fillStyle = '#ff5436'; g.beginPath(); g.arc(X(sp.x), Z(sp.z), 3.5, 0, 7); g.fill(); }
    for (const sp of m.ffaSpawns || []) { g.fillStyle = '#5be08d'; g.beginPath(); g.arc(X(sp.x), Z(sp.z), 3, 0, 7); g.fill(); }
  };
  /** A small top-down picture of a map for the pick list (the same colours as the editor's 2D view). */
  const mapThumb = (m, px) => {
    const c = document.createElement('canvas'); c.width = c.height = px * 2; c.style.cssText = `position:static;inset:auto;display:block;width:${px}px;height:${px}px;border-radius:5px;flex:none;background:#0e0d12;border:1px solid #3a352c`;
    const g = c.getContext('2d'), k = (px * 2 - 4) / (2 * m.size), X = (x) => 2 + (x + m.size) * k;
    for (const h of m.hazards || []) { g.fillStyle = '#d4551f'; g.beginPath(); g.arc(X(h.x), X(h.z), h.r * k, 0, 7); g.fill(); }
    for (const w of [...m.walls].sort((a, b) => (a.y0 || 0) - (b.y0 || 0))) { g.fillStyle = COLORS[w.kind] || '#8a7a5a'; g.fillRect(X(w.minX), X(w.minZ), Math.max(1.5, (w.maxX - w.minX) * k), Math.max(1.5, (w.maxZ - w.minZ) * k)); }
    const dot = (x, z, col) => { g.fillStyle = col; g.beginPath(); g.arc(X(x), X(z), 3, 0, 7); g.fill(); };
    for (const sp of m.spawns || []) { dot(sp.x, sp.z, '#3b82ff'); if (!m.spawns2) dot(-sp.x, -sp.z, '#ff5436'); }
    for (const sp of m.spawns2 || []) dot(sp.x, sp.z, '#ff5436');
    for (const sp of m.ffaSpawns || []) dot(sp.x, sp.z, '#5be08d');
    return c;
  };
  const mapNav = () => {
    nav.innerHTML = '';
    const q = search.value.trim().toLowerCase();
    const addMap = $el('button', 'dgold', '+ New map'); addMap.style.margin = '2px 0 6px'; addMap.onclick = () => newMapForm(); nav.appendChild(addMap);
    if (canImport()) { const imp3 = $el('button', 'dgold', 'Import map model (.glb)'); imp3.id = 'mapimportbtn'; imp3.style.margin = '0 0 6px'; imp3.onclick = () => openImport(null); nav.appendChild(imp3); }
    const listed = (id) => !MAPS[id].custom || TEAM_MAP_IDS.includes(id) || FFA_MAP_IDS.includes(id) || MAPS[id].hidden || MAP_OFF[id];
    for (const [title, ffa, custom] of [['My maps', null, true], ['Team maps', false, false], ['Free-for-all maps', true, false]]) {
      const ids = Object.keys(MAPS).filter((id) => (custom ? MAPS[id].custom && listed(id) : !MAPS[id].custom && !!MAPS[id].ffa === ffa) && (!q || MAPS[id].name.toLowerCase().includes(q)));
      if (!ids.length) continue;
      nav.appendChild($el('div', 'dgroup', `▼ ${title}`));
      for (const id of ids) {
        const b = $el('button', 'dnavitem' + (id === mapSel ? ' on' : ''));
        const nm = $el('span', 'dnavname', MAPS[id].name), sub = $el('small', '', `${MAPS[id].walls.length} walls${MAPS[id].hidden ? ' · draft' : ''}${MAP_OFF[id] ? ' · limited' : ''}`);
        const tx = $el('span'); tx.style.cssText = 'display:flex;flex-direction:column;align-items:flex-start;min-width:0;flex:1'; tx.append(nm, sub);
        b.style.cssText = 'display:flex;align-items:center;gap:8px;text-align:left'; b.append(mapThumb(MAPS[id], 40), tx);
        if (live && live.maps && live.maps[id]) b.classList.add('chg');
        b.onclick = () => { mapSel = id; rows = toRows(MAPS[id].walls); focus = -1; paint(); };
        nav.appendChild(b);
      }
    }
  };
  const canImport = () => isOwner || (may('mapimport') && may('maps'));
  const openImport = async (file) => { // the map importer: a .glb model becomes a playable custom map (mapimportui.js)
    const { importWizard } = await import('/mapimportui.js');
    importWizard({ detail, api, say, file, token, onSaved: (map) => { registerCustomMap(map); mapSel = map.id; rows = toRows(MAPS[mapSel].walls); spSt = null; lookSt = null; say('Imported. It is under My maps.'); paint(); } });
  };
  root.addEventListener('dragover', (e) => { if (page === 'maps' && canImport() && e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files')) e.preventDefault(); });
  root.addEventListener('drop', (e) => { const f = page === 'maps' && canImport() && e.dataTransfer && [...e.dataTransfer.files].find((x) => /\.glb$/i.test(x.name)); if (f) { e.preventDefault(); openImport(f); } });
  const newMapForm = () => {
    detail.innerHTML = '';
    const head = $el('div', 'dhead'); head.appendChild($el('div', 'dtitle', 'New map')); detail.appendChild(head);
    detail.appendChild($el('div', 'dsummary', 'A new map starts as a copy of a built-in one (its sky, floor and spawn points). Then draw your own walls. Everyone can pick it once it is saved.'));
    const name = $el('input'); name.type = 'text'; name.maxLength = 28; name.placeholder = 'Map name'; name.style.width = '260px'; const desc = $el('input'); desc.type = 'text'; desc.maxLength = 80; desc.placeholder = 'Description (shown in the map list)'; desc.style.width = '420px';
    const from = document.createElement('select'); for (const id of Object.keys(MAPS)) if (!MAPS[id].custom && !MAPS[id].range) { const o = document.createElement('option'); o.value = id; o.textContent = `${MAPS[id].name} (${MAPS[id].ffa ? 'free-for-all' : 'teams'}, ${MAPS[id].size * 2} m)`; from.appendChild(o); }
    const blank = document.createElement('input'); blank.type = 'checkbox'; blank.checked = true;
    const go = $el('button', 'dgold', 'Create map');
    detail.append(field('Name', name, ''), field('Description', desc, ''), field('Start from', from, ''), field('Walls', (() => { const l = $el('label', 'dtwin'); l.append(blank, ' start with no walls (untick to copy the original walls)'); return l; })(), ''), (() => { const r = $el('div', 'dacts'); r.appendChild(go); return r; })());
    go.onclick = async () => {
      say('Creating…');
      const walls = blank.checked ? [] : MAPS[from.value].walls.map((w) => ({ ...w }));
      const r = await api('/api/admin/custommap', { from: from.value, name: name.value || 'Custom map', description: desc.value, walls });
      if (!r.ok) return say(r.error || 'Could not create the map.');
      registerCustomMap(r.map); mapSel = r.map.id; rows = toRows(MAPS[mapSel].walls); say('Created. Draw some walls and press Save map.'); paint();
    };
  };
  const MAP_CSS = `#devp .dmapwrap.dropping{outline:3px dashed #b58cff;outline-offset:4px;border-radius:10px}
#devp .dmaphelp{font-size:12px;color:#a99cc4;margin:6px 0 2px;line-height:1.5} #devp .dmaphelp b{color:#e8d9a8;font-weight:600}
#devp .dview3{margin:10px 0;width:100%} #devp .dview3hint{align-self:center;font-size:12px}
#devp .dprob{cursor:pointer} #devp .dprob:hover{text-decoration:underline} #devp .dwarn{color:#9fb7ff;font-size:12px;cursor:pointer}
#devp .dsw{display:inline-block;width:14px;height:14px;border-radius:3px;border:1px solid #0006;vertical-align:middle;margin-right:3px}
#devp .dmapbar select{max-width:190px}
/* the look of MMO Arena's map editor: dark slate stage, violet bars, 340 px form column, compact controls */
#devp .dmapbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 10px;margin:8px 0;background:#14111d;border:1px solid #2c2638;border-radius:8px}
#devp .dmapbar button,#devp .dmapside button{padding:6px 10px;font-size:12px;border-radius:6px;background:#1d1b20;color:#e9dcc0;border:1px solid var(--gold-d)}
#devp .dmapbar button:hover,#devp .dmapside button:hover{border-color:var(--gold)} #devp .dmapbar button.on{background:#3a2a66;color:#fff;border-color:#7a4bb0}
#devp .dmapbar select,#devp .dmapside select,#devp .dmapside input[type=number]{background:#10131a;color:#e6e9ef;border:1px solid #333b4d;border-radius:6px;padding:5px 6px;font-size:13px}
#devp .dmapbar .dchk{font-size:13px;color:#cfc5e6} #devp .dmapbar .dim{color:#a99cc4;font-size:12px}
#devp .dmapwrap{display:grid;grid-template-columns:auto minmax(260px,340px);justify-content:start;gap:10px;align-items:start}
#devp .dmapcv{background:#10131a;border:1px solid #2c2638;border-radius:8px}
#devp .dmapside{background:#14111d;border:1px solid #2c2638;border-radius:8px;padding:10px;gap:8px;min-width:0}
#devp .dmapside .dsec{margin:6px 0 2px;font:700 12px system-ui;letter-spacing:1px;text-transform:uppercase;color:#e2c7ff}
#devp .dmapside .dsideRow{display:grid;grid-template-columns:90px 1fr;align-items:center;gap:8px}
#devp .dmapside .dsidebtns{display:flex;flex-wrap:wrap;gap:6px}
@media (max-width:1100px){#devp .dmapwrap{grid-template-columns:1fr}}`;
  const flipDir = (d) => ({ px: 'nx', nx: 'px', pz: 'nz', nz: 'pz' }[d]);
  const mirrorRow = (r) => ({ ...r, cx: -r.cx, cz: -r.cz, ...(r.ramp ? { ramp: flipDir(r.ramp) } : {}), ...(r.gate ? { gate: { ...r.gate, dir: flipDir(r.gate.dir) || r.gate.dir } } : {}) });
  const css = (n) => (typeof n === 'number' ? '#' + n.toString(16).padStart(6, '0') : n);
  const mapDetail = () => {
    detail.innerHTML = '';
    if (!document.getElementById('devmapcss')) { const st = document.createElement('style'); st.id = 'devmapcss'; st.textContent = MAP_CSS; document.head.appendChild(st); }
    const m = MAPS[mapSel]; if (!m) return;
    if (!rows.length && m.walls.length) rows = toRows(m.walls);
    if (lookSt && lookSt.id !== mapSel) lookSt = null;
    const curFrom = lookSt ? lookSt.from : (m.custom ? m.from : mapSel), baseMap = MAPS[curFrom] || m;
    const SZ = m.imp ? m.size : baseMap.size, CV = Math.max(380, Math.min(620, (detail.clientWidth || 900) - 280)), FFA = m.imp ? !!m.ffa : !!baseMap.ffa;
    if (!spSt || spSt.id !== mapSel) spSt = { id: mapSel, team: JSON.parse(JSON.stringify(m.spawns || [])), ffa: JSON.parse(JSON.stringify(m.ffaSpawns || [])) };
    const spList = () => (FFA ? spSt.ffa : spSt.team);
    let snap = 0.5, hist = [JSON.stringify({ rows, sp: spSt })], hi = 0, S = new Set(), drag = null, dirty = !!lookSt, mode = 'pieces', ssel = -1, mirror = !FFA;
    let zoom = 1, cx0 = 0, cz0 = 0, spaceDown = false, hover = null;
    let layer = 'all', gridOn = true; // layer: which pieces the 2D view shows and picks (all / ground / raised)
    const raisedPiece = (r) => !!(r.ramp || (r.y0 && !r.roof)); // floors, ramps and decks (a ceiling is a walkway nothing walks on)
    const vis = (r) => layer === 'all' || (layer === 'ceil' ? !!r.roof : !r.roof && (layer === 'raised') === raisedPiece(r));
    const sel = () => { let p = -1; for (const i of S) p = i; return p; }; // the piece the side panel shows: the last one picked
    const selOne = () => (S.size === 1 ? sel() : -1);
    const head = $el('div', 'dhead'); head.appendChild($el('div', 'dtitle', m.name)); detail.appendChild(head);
    if (m.credit) { const cr = $el('div', 'dsummary dcredit', `Model credit: ${m.credit}`); cr.id = 'mapcredit'; detail.appendChild(cr); }
    detail.appendChild($el('div', 'dsummary', `${m.tagline || ''} · ${SZ * 2} m wide · ${FFA ? 'free-for-all' : 'teams'}. Drag on empty ground to draw a piece, drag a piece to move it, drag its handles to resize.`));
    // header bar (like MMO's editor): undo / redo / snap / mirror / export / import
    const bar = $el('div', 'dmapbar');
    const undo = $el('button', '', '↶ Undo'), redo = $el('button', '', '↷ Redo');
    undo.title = 'Ctrl+Z'; redo.title = 'Ctrl+Y or Ctrl+Shift+Z';
    const snapSel = document.createElement('select'); for (const v of [0, 0.25, 0.5, 1, 2]) { const o = document.createElement('option'); o.value = v; o.textContent = v ? `Snap ${v} m` : 'No snap'; snapSel.appendChild(o); } snapSel.value = '0.5';
    const mirLab = $el('label', 'dchk'), mirBox = document.createElement('input'); mirBox.type = 'checkbox'; mirBox.checked = mirror; mirLab.append(mirBox, ' Mirror both sides'); mirLab.title = 'Edit one half: its turned-around twin follows (M)';
    mirBox.onchange = () => { mirror = mirBox.checked; };
    const exp = $el('button', '', 'Export file'), imp = $el('button', '', 'Import file…');
    const fileIn = document.createElement('input'); fileIn.type = 'file'; fileIn.accept = '.json,application/json'; fileIn.style.display = 'none';
    const view3 = $el('button', '', '3D view'); view3.title = 'Show the map in 3D under the editor, drawn by the real game renderer';
    const toolSel = document.createElement('select'); toolSel.title = 'What a click or a drag on empty ground adds';
    PIECES.forEach((p, i) => { const o = document.createElement('option'); o.value = i; o.textContent = `Add: ${p[0]}`; toolSel.appendChild(o); }); toolSel.value = tool; toolSel.onchange = () => { tool = Number(toolSel.value); };
    const modeSel = document.createElement('select'); modeSel.title = 'What the mouse edits on the map';
    for (const [v, l] of [['pieces', 'Edit: walls and pieces'], ['spawns', 'Edit: spawn points']]) { const o = document.createElement('option'); o.value = v; o.textContent = l; modeSel.appendChild(o); }
    modeSel.onchange = () => { mode = modeSel.value; S = new Set(); ssel = -1; toolSel.style.display = mode === 'pieces' ? '' : 'none'; refresh(); };
    const fitBtn = $el('button', '', 'Fit'); fitBtn.title = 'Show the whole arena (0)';
    bar.append(undo, redo, modeSel, toolSel, snapSel, mirLab, fitBtn, view3, exp, imp, fileIn); detail.appendChild(bar);
    // look: the base map gives sky, floor and spawns; the style picks the textures; a few colours (sky haze, trim, glow, torches) are free
    const lk = lookSt || { from: curFrom, style: m.style, colors: m.colors, hidden: m.hidden, textures: m.textures, env: m.env };
    const lookNow = () => ({ style: lk.style, colors: lk.colors, hidden: !!lk.hidden, textures: lk.textures, env: lk.env });
    const setLook = (patch) => { lookSt = { id: mapSel, from: curFrom, style: lk.style, colors: lk.colors ? { ...lk.colors } : undefined, hidden: !!lk.hidden, textures: lk.textures ? { ...lk.textures } : undefined, env: lk.env ? { ...lk.env } : undefined, ...patch }; dirty = true; paint(); };
    if (m.custom) {
      const lookBar = $el('div', 'dmapbar'), lookSel = document.createElement('select'), styleSel = document.createElement('select');
      for (const id of Object.keys(MAPS)) if (!MAPS[id].custom && !MAPS[id].range && !!MAPS[id].ffa === FFA) { const o = document.createElement('option'); o.value = id; o.textContent = `${MAPS[id].name} (${MAPS[id].size * 2} m)`; lookSel.appendChild(o); }
      lookSel.value = curFrom; lookSel.title = 'The built-in map whose sky, lights and size this map uses';
      const o0 = document.createElement('option'); o0.value = ''; o0.textContent = 'Style: as the base map'; styleSel.appendChild(o0);
      for (const st of CUSTOM_STYLES) { const o = document.createElement('option'); o.value = st; o.textContent = `Style: ${STYLE_LABELS[st] || st}`; styleSel.appendChild(o); }
      styleSel.value = lk.style || ''; styleSel.title = 'The textures of walls and floor (sandstone, marble, ice ...)';
      lookSel.onchange = () => { say(`Base: ${MAPS[lookSel.value].name}. Press Save map to keep it.`); setLook({ from: lookSel.value }); };
      styleSel.onchange = () => { say('Style changed. Press Save map to keep it.'); setLook({ style: styleSel.value || undefined }); };
      lookBar.append($el('span', 'dim', 'Arena:'), lookSel, styleSel);
      const th = baseMap.theme || {};
      for (const k of CUSTOM_COLORS) {
        const ci = document.createElement('input'); ci.type = 'color'; ci.value = hex6(lk.colors && lk.colors[k] ? lk.colors[k] : TINT_ONLY.includes(k) ? '#ffffff' : th[k]); ci.title = `${COLOR_LABELS[k] || k} colour`; ci.style.cssText = 'width:30px;height:24px;padding:0;border:1px solid #0006;border-radius:4px;background:none';
        ci.onchange = () => setLook({ colors: { ...(lk.colors || {}), [k]: ci.value } });
        const lab = $el('label', 'dchk'); lab.append(ci, ' ' + (COLOR_LABELS[k] || k)); lookBar.appendChild(lab);
      }
      if (lk.colors) { const rc = $el('button', '', 'Reset colours'); rc.onclick = () => setLook({ colors: undefined }); lookBar.appendChild(rc); }
      const pubLab = $el('label', 'dchk'), pub = document.createElement('input'); pub.type = 'checkbox'; pub.checked = !lk.hidden; pubLab.append(pub, ' Listed for players'); pubLab.title = 'Off = a draft: only you see it here, nobody can pick it (Save & try is off for drafts)';
      pub.onchange = () => setLook({ hidden: !pub.checked });
      lookBar.appendChild(pubLab);
      detail.appendChild(lookBar);
      // weather: fog distances, sun direction and sky colours (saved with the map)
      { const envBar = $el('div', 'dmapbar'); envBar.appendChild($el('span', 'dim', 'Weather:'));
        const th0 = baseMap.theme || {}, ev = lk.env || {}, setEnv = (p) => { const e = { ...(lk.env || {}), ...p }; if (e.fogNear && !e.fogFar) e.fogFar = th0.fog ? th0.fog[1] : 230; if (e.sunAz !== undefined && e.sunEl === undefined) e.sunEl = 30; if (e.sunEl !== undefined && e.sunAz === undefined) e.sunAz = 0; setLook({ env: e }); };
        const num = (label, key, def, lo, hi, tip) => { const i = document.createElement('input'); i.type = 'number'; i.min = lo; i.max = hi; i.value = ev[key] ?? def; i.style.width = '58px'; i.title = tip; i.onchange = () => setEnv({ [key]: Number(i.value) }); const l = $el('label', 'dchk'); l.append(label + ' ', i); envBar.appendChild(l); };
        const sd = th0.sunDir || [-0.5, 0.42, -0.76], len = Math.hypot(...sd);
        num('Fog from', 'fogNear', th0.fog ? th0.fog[0] : 70, 10, 300, 'Metres from the camera where fog starts');
        num('Fog to', 'fogFar', th0.fog ? th0.fog[1] : 230, 40, 900, 'Metres where fog is solid');
        num('Sun turn', 'sunAz', Math.round(((Math.atan2(sd[0], -sd[2]) * 180 / Math.PI) + 360) % 360), 0, 359, 'Direction of the sun in degrees (0 = north)');
        num('Sun height', 'sunEl', Math.round(Math.asin(sd[1] / len) * 180 / Math.PI), 5, 85, 'Sun height above the horizon in degrees');
        for (const [k, lab, i0] of [['skyTop', 'Sky top', 0], ['skyHorizon', 'Sky horizon', 3]]) { const ci = document.createElement('input'); ci.type = 'color'; ci.value = hex6(ev[k] || (th0.sky ? th0.sky[i0][1] : '#888888')); ci.style.cssText = 'width:30px;height:24px;padding:0'; ci.onchange = () => setEnv({ [k]: ci.value }); const l = $el('label', 'dchk'); l.append(ci, ' ' + lab); envBar.appendChild(l); }
        if (lk.env) { const rb = $el('button', '', 'Reset weather'); rb.onclick = () => setLook({ env: undefined }); envBar.appendChild(rb); }
        detail.appendChild(envBar); }
      // own textures: drop a tileable picture (64 to 1024 px, a power of two, up to 1 MB) on a slot to use it on this map instead of the style's
      const texBar = $el('div', 'dmapbar'); texBar.appendChild($el('span', 'dim', 'Textures:'));
      for (const slot of TEXTURE_SLOTS) {
        const box = $el('div', 'dbox'), cur = lk.textures && lk.textures[slot];
        box.append($el('div', 'dboxt', slot === 'wall' ? 'Walls' : slot === 'sand' ? 'Sand pieces' : 'Floor'), $el('small', '', cur ? 'Own picture in use. Drop another to replace it.' : 'Style texture. Drop a .png .webp .jpg here (1 MB, 64 to 1024 px, power of two).'));
        const up = async (f) => {
          const bad = checkImageFile(f, 1_000_000); if (bad) return say(bad);
          say(`Uploading ${f.name}…`);
          const r = await api('/api/admin/asset', { kind: 'texture', name: f.name.replace(/\.[^.]+$/, ''), data: await toBase64(f) });
          if (!r.ok) return say(r.error || 'Upload failed.');
          assetState.items = r.items; say(`${r.item.name} is now the ${slot} texture. Press Save map to keep it.`);
          setLook({ textures: { ...(lk.textures || {}), [slot]: r.item.url } });
        };
        const pick = $el('button', 'dsmall', 'Choose…'), inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.png,.webp,.jpg,.jpeg'; inp.style.display = 'none';
        pick.onclick = () => inp.click(); inp.onchange = () => { const f = inp.files[0]; inp.value = ''; if (f) up(f); };
        box.append(pick, inp);
        if (cur) { const clr = $el('button', 'dsmall', 'Use style'); clr.onclick = () => { const t = { ...lk.textures }; delete t[slot]; setLook({ textures: Object.keys(t).length ? t : undefined }); }; box.appendChild(clr); }
        imageDrop(box, up, say); texBar.appendChild(box);
      }
      detail.appendChild(texBar);
    }
    if (!m.range) { // availability: which modes and queues offer this map (saved for everyone, applied by the server)
      const avBar = $el('div', 'dmapbar'), cur = { ...(MAP_OFF[mapSel] || {}) }, boxes = {};
      avBar.appendChild($el('span', 'dim', 'On offer in:'));
      for (const [k, label, show] of [['m2', '2v2', !FFA], ['m3', '3v3', !FFA], ['ffa', 'Free-for-all', FFA], ['ranked', 'Ranked', !FFA], ['quick', 'Quick play', true]]) {
        if (!show) continue;
        const lab = $el('label', 'dchk'), cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = cur[k] !== false; boxes[k] = cb; lab.append(cb, ' ' + label); avBar.appendChild(lab);
      }
      const avSave = $el('button', '', 'Save availability'); avSave.title = 'Applies to everyone. A map switched off everywhere leaves the pick lists; otherwise the server picks another map when a queue does not offer the chosen one.';
      avSave.onclick = async () => {
        const next = { ...MAP_OFF }; delete next[mapSel]; const o = {}; for (const [k, cb] of Object.entries(boxes)) if (!cb.checked) o[k] = false; if (Object.keys(o).length) next[mapSel] = o;
        const r = await api('/api/admin/maps/avail', { off: next }); if (!r.ok) return say(r.error || 'Could not save.');
        applyMapOff(r.off); say(Object.keys(o).length ? 'Availability saved: some modes or queues are switched off for this map.' : 'Availability saved: on everywhere.'); mapNav();
      };
      avBar.appendChild(avSave); detail.appendChild(avBar);
    }
    const wrap = $el('div', 'dmapwrap');
    const cvL = document.createElement('canvas'); cv = cvL; cvL.width = CV; cvL.height = CV; cvL.className = 'dmapcv'; cvL.style.width = CV + 'px'; cvL.style.height = CV + 'px'; cvL.tabIndex = 0; cvL.style.outline = 'none';
    const side = $el('div', 'dmapside'); wrap.append(cvL, side); detail.appendChild(wrap);
    detail.appendChild($el('div', 'dmaphelp', ''));
    detail.lastChild.innerHTML = '<b>Wheel</b> zoom at the mouse · <b>right / middle drag</b> or <b>Space+drag</b> pan · <b>Shift+click</b> add to selection, <b>Shift+drag</b> box select · <b>Del</b> delete · <b>Arrows</b> nudge (Shift: 2 m) · <b>D</b> duplicate · <b>Ctrl+C / X / V</b> copy, cut, paste (between maps too) · <b>G</b> grid · <b>R</b> turn a ramp · <b>M</b> mirror · <b>Ctrl+A</b> all · <b>Ctrl+Z / Ctrl+Y</b> undo / redo · <b>Esc</b> deselect · <b>0</b> fit · drop a map .json here to open it';
    let view = null; // the 3D view sits under the editor while it is on
    const defOf = () => ({ from: curFrom, name: m.name, ffa: FFA, walls: toWalls(), spawns: spSt.team, ffaSpawns: spSt.ffa, style: lk.style, colors: lk.colors, env: lk.env, ...(m.imp ? { imp: true, size: m.size, model: m.visual ? m.visual.model : undefined, spawns2: m.spawns2, cap: m.visual && m.visual.cap } : {}) });
    const show3 = () => { if (view) view.setSelection([...S].map((i) => toWalls()[i]).filter(Boolean)); };
    view3.onclick = () => {
      if (view) { view.dispose(); view.el.remove(); view = null; view3.classList.remove('on'); view3.textContent = '3D view'; return; }
      view = mapView3D(defOf); ctx.stages.push(view); detail.insertBefore(view.el, acts); view3.classList.add('on'); view3.textContent = 'Hide 3D view'; show3();
    };
    const acts = $el('div', 'dacts'); detail.appendChild(acts);
    const sn = (v) => (snap ? Math.round(v / snap) * snap : v);
    const SC0 = (CV - 28) / (2 * SZ), sc = () => SC0 * zoom;
    const X = (x) => CV / 2 + (x - cx0) * sc(), Z = (z) => CV / 2 + (z - cz0) * sc(), wx = (px) => (px - CV / 2) / sc() + cx0, wz = (py) => (py - CV / 2) / sc() + cz0;
    const clampR = (r) => { r.w = Math.max(0.5, Math.min(2 * SZ, r.w)); r.d = Math.max(0.5, Math.min(2 * SZ, r.d)); r.cx = Math.max(-SZ - 2, Math.min(SZ + 2, r.cx)); r.cz = Math.max(-SZ - 2, Math.min(SZ + 2, r.cz)); };
    const fit = () => { zoom = 1; cx0 = 0; cz0 = 0; };
    fitBtn.onclick = () => { fit(); draw(); };
    // ---- the mirrored twin: the piece that is this one turned around the centre
    const close = (a, b) => Math.abs(a - b) < 0.06;
    const twinMap = (idxs) => {
      if (!mirror) return [];
      const used = new Set(idxs), out = [];
      for (const i of idxs) {
        const t = mirrorRow(rows[i]);
        if (close(t.cx, rows[i].cx) && close(t.cz, rows[i].cz)) continue; // on the centre: its own twin
        const j = rows.findIndex((r, k) => !used.has(k) && r.kind === t.kind && close(r.cx, t.cx) && close(r.cz, t.cz) && close(r.w, t.w) && close(r.d, t.d) && close(r.h, t.h) && close(r.y0 || 0, t.y0 || 0) && (r.ramp || '') === (t.ramp || ''));
        if (j >= 0) { used.add(j); out.push([i, j]); }
      }
      return out;
    };
    const syncTwins = (pairs) => { for (const [i, j] of pairs) if (rows[i] && rows[j]) rows[j] = mirrorRow(rows[i]); };
    const commit = (why) => { hist = hist.slice(0, hi + 1); hist.push(JSON.stringify({ rows, sp: spSt })); if (hist.length > 80) hist.shift(); hi = hist.length - 1; dirty = true; if (why) say(why); refresh(); };
    const restore = () => { const h = JSON.parse(hist[hi]); rows = h.rows; spSt = h.sp; S = new Set([...S].filter((i) => i < rows.length)); if (ssel >= spList().length) ssel = -1; dirty = true; refresh(); };
    undo.onclick = () => { if (hi > 0) { hi--; restore(); } }; redo.onclick = () => { if (hi < hist.length - 1) { hi++; restore(); } };
    snapSel.onchange = () => { snap = Number(snapSel.value); };
    const delSel = () => { if (!S.size) return; const tw = twinMap([...S]); const gone = new Set([...S, ...tw.map((p) => p[1])]); rows = rows.filter((_, i) => !gone.has(i)); S = new Set(); commit('Deleted.'); };
    const dupSel = () => {
      if (!S.size) return; const idx = [...S].sort((a, b) => a - b), tw = twinMap(idx), keep = [];
      for (const i of idx) { const c = { ...rows[i], cx: rows[i].cx + 2, cz: rows[i].cz + 2 }; rows.push(c); keep.push(rows.length - 1); if (tw.some((p) => p[0] === i)) rows.push(mirrorRow(c)); }
      S = new Set(keep); commit('Duplicated.');
    };
    const twinSel = () => { if (!S.size) return; const idx = [...S], have = new Set(twinMap(idx).map((p) => p[0])); let n = 0; for (const i of idx) if (!have.has(i)) { const t = mirrorRow(rows[i]); if (close(t.cx, rows[i].cx) && close(t.cz, rows[i].cz)) continue; rows.push(t); n++; } commit(n ? 'Twin added.' : 'Already has a twin.'); };
    const nudge = (dx, dz) => { if (!S.size) return; const idx = [...S], tw = twinMap(idx); for (const i of idx) { rows[i].cx += dx; rows[i].cz += dz; clampR(rows[i]); } syncTwins(tw); commit(); };
    const turnRamp = () => { const idx = [...S].filter((i) => rows[i].ramp); if (!idx.length) return; const tw = twinMap(idx), order = ['px', 'pz', 'nx', 'nz']; for (const i of idx) rows[i].ramp = order[(order.indexOf(rows[i].ramp) + 1) % 4]; syncTwins(tw); commit('Ramp turned.'); };
    // ---- copy / paste (also between maps: the clipboard is kept in the browser) and ready-made templates
    const CLIP_KEY = 'aimMapClip';
    const getClip = () => { try { const c = JSON.parse(localStorage.getItem(CLIP_KEY)); return Array.isArray(c) && c.length ? c : null; } catch { return null; } };
    const insertRows = (list, ox, oz, why) => { // put copies of `list` (rows) down shifted by (ox, oz); the mirror twin goes with them
      const keep = [];
      for (const r0 of list) {
        const r = { ...r0, cx: +(r0.cx + sn(ox)).toFixed(2), cz: +(r0.cz + sn(oz)).toFixed(2) }; clampR(r); rows.push(r); keep.push(rows.length - 1); // the group moves as a whole (offset snapped, not each piece) so ramps stay flush with their deck
        if (mirror) { const t = mirrorRow(r); if (!(close(t.cx, r.cx) && close(t.cz, r.cz))) rows.push(t); }
      }
      S = new Set(keep); mode = 'pieces'; modeSel.value = 'pieces'; commit(why);
    };
    const copySel = (cut) => { if (!S.size) return; const c = [...S].sort((a, b) => a - b).map((i) => ({ ...rows[i] })); try { localStorage.setItem(CLIP_KEY, JSON.stringify(c)); } catch { /* no storage: paste works only in this tab */ } clipMem = c; if (cut) delSel(); say(`${cut ? 'Cut' : 'Copied'} ${c.length} piece${c.length > 1 ? 's' : ''}. Ctrl+V pastes (also into another map).`); refresh(true); };
    let clipMem = null;
    const pasteClip = () => {
      const c = getClip() || clipMem; if (!c) return say('Nothing copied yet: select pieces and press Ctrl+C.');
      const x0 = Math.min(...c.map((r) => r.cx - r.w / 2)), x1 = Math.max(...c.map((r) => r.cx + r.w / 2)), z0 = Math.min(...c.map((r) => r.cz - r.d / 2)), z1 = Math.max(...c.map((r) => r.cz + r.d / 2));
      const at = hover || [cx0, cz0]; insertRows(c, at[0] - (x0 + x1) / 2, at[1] - (z0 + z1) / 2, `Pasted ${c.length} piece${c.length > 1 ? 's' : ''}.`);
    };
    const tmplSel = document.createElement('select'); tmplSel.title = 'Drop a ready-made group (overlook, bridge, gate, pillar ring ...) in the middle of the view';
    const t0 = document.createElement('option'); t0.value = ''; t0.textContent = 'Insert template…'; tmplSel.appendChild(t0);
    TEMPLATES.forEach((t, i) => { const o = document.createElement('option'); o.value = i; o.textContent = t[0]; o.title = t[1]; tmplSel.appendChild(o); });
    tmplSel.onchange = () => { const t = TEMPLATES[Number(tmplSel.value)]; tmplSel.value = ''; if (t) insertRows(t[2], cx0, cz0, `${t[0]} added (${t[1]}).`); };
    const copyB = $el('button', '', 'Copy'), pasteB = $el('button', '', 'Paste'); copyB.title = 'Ctrl+C'; pasteB.title = 'Ctrl+V'; copyB.onclick = () => copySel(false); pasteB.onclick = pasteClip;
    const laySel = document.createElement('select'); laySel.title = 'Which pieces the 2D view shows and lets you pick';
    for (const [v, l] of [['all', 'Layers: all'], ['ground', 'Layers: ground only'], ['raised', 'Layers: decks and ramps'], ['ceil', 'Layers: ceilings']]) { const o = document.createElement('option'); o.value = v; o.textContent = l; laySel.appendChild(o); }
    laySel.onchange = () => { layer = laySel.value; S = new Set([...S].filter((i) => vis(rows[i]))); refresh(true); };
    const gridLab = $el('label', 'dchk'), gridBox = document.createElement('input'); gridBox.type = 'checkbox'; gridBox.checked = true; gridLab.append(gridBox, ' Grid'); gridBox.onchange = () => { gridOn = gridBox.checked; draw(); };
    const bar2 = $el('div', 'dmapbar'); bar2.append(tmplSel, copyB, pasteB, laySel, gridLab); bar.after(bar2);
    // ---- problems: the same list as MMO's map editor, plus Aim's navigation and sightline audits
    const spawnPts = () => (FFA ? spSt.ffa.map((s, i) => ({ ...s, label: `Spawn ${i + 1}` })) : [...spSt.team.map((s, i) => ({ ...s, label: `Blue spawn ${i + 1}` })), ...spSt.team.map((s, i) => ({ x: -s.x, z: -s.z, label: `Red spawn ${i + 1}` }))]);
    const solidAt = (r) => !r.ramp && !(r.y0 && r.y0 >= 2.2) && r.h >= 0.5;
    let auditKey = '', auditOut = [];
    const audit = () => {
      const key = JSON.stringify([rows, spSt, curFrom]); if (key === auditKey) return auditOut; auditKey = key; auditOut = [];
      const pts = spawnPts(); if (!pts.length || rows.length > MAX_PIECES) return auditOut;
      const walls = toWalls().map((w) => cleanWallPiece(w, SZ + 4).wall).filter(Boolean);
      try {
        registerCustomMap({ id: 'c_prevw1', name: 'audit', from: curFrom, walls, spawns: spSt.team, ffaSpawns: spSt.ffa, ...(m.imp ? { imp: true, size: m.size, ffa: !!m.ffa, spawns2: m.spawns2 } : {}) }); hideCustomMap('c_prevw1');
        const was = navG && navG.id; useNav('c_prevw1');
        const Gn = navG, NN = Gn.NN, N = Gn.N, seen = new Uint8Array(NN * 2); // own flood fill over nav's grid (ground layer + ramp / walkway tops)
        const hAt = (p) => { let h = 0; for (const w of walls) if ((w.ramp || w.y0) && !w.roof && p.x >= w.minX && p.x <= w.maxX && p.z >= w.minZ && p.z <= w.maxZ) h = Math.max(h, wallTop(w, p.x, p.z)); return h; }; // spawns may stand on decks
        const st = navNodeAt(pts[0].x, hAt(pts[0]), pts[0].z), q = [st]; seen[st] = 1;
        for (let qi = 0; qi < q.length; qi++) {
          const n = q[qi], layer = n >= NN ? 1 : 0, c = n - layer * NN, ix = c % N, iz = (c - ix) / N;
          const go = (k) => { if (!seen[k]) { seen[k] = 1; q.push(k); } };
          for (const [d, [dx, dz]] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].entries()) {
            const x = ix + dx, z = iz + dz; if (x < 0 || z < 0 || x >= N || z >= N) continue;
            const cc = z * N + x, diag = dx !== 0 && dz !== 0;
            if (layer === 0) {
              if (!Gn.blocked[cc] && !(diag && (Gn.blocked[iz * N + x] || Gn.blocked[z * N + ix]))) go(cc);
              if (!diag && Gn.up[cc] && Gn.h1[cc] <= 0.9 && !Gn.blocked[c]) go(NN + cc);
            } else {
              if (Gn.up[cc] && Gn.go[c * 8 + d] && !(diag && (!Gn.up[iz * N + x] || !Gn.up[z * N + ix]))) go(NN + cc);
              if (!diag && !Gn.blocked[cc] && Gn.h1[c] <= 0.9) go(cc);
            }
          }
        }
        const f = seen;
        pts.forEach((p, i) => { if (i && !f[navNodeAt(p.x, hAt(p), p.z)]) auditOut.push({ text: `${p.label} cannot be reached from ${pts[0].label} (walled off).`, at: [p.x, p.z] }); });
        let gc = 0, gx = 0, gz = 0, uc = 0, ux = 0, uz = 0;
        for (let c = 0; c < Gn.NN; c++) {
          const ix = c % Gn.N, iz = (c - ix) / Gn.N;
          if (!Gn.blocked[c] && !f[c]) { gc++; gx += ix - Gn.half + 0.5; gz += iz - Gn.half + 0.5; }
          if (Gn.up[c] && !f[Gn.NN + c]) { uc++; ux += ix - Gn.half + 0.5; uz += iz - Gn.half + 0.5; }
        }
        if (gc >= 4) auditOut.push({ text: `${gc} m² of floor cannot be walked to from the spawns (closed-off area).`, at: [gx / gc, gz / gc] });
        if (uc >= 4) auditOut.push({ text: `A ramp or walkway (${uc} m²) is not reachable on foot: nothing leads up to it, or a ramp is steeper than about 1 m rise per 2 m (bots cannot climb that).`, at: [ux / uc, uz / uc] });
        if (was) useNav(was);
      } catch (e) { /* the audit is a help; never break the editor */ }
      if (!FFA && SZ * 2 > 40) { // sightlines through the middle (eye height) longer than MMO's ~40 m limit
        const blk = rows.filter((r) => !r.ramp && (r.y0 || 0) < 1.5 && r.h > 1.5);
        const run = (axis, off) => { // the clear stretch through the middle of the line along x at z = off (axis 0) or along z at x = off (axis 1)
          let lo = -SZ, hi2 = SZ;
          for (const r of blk) {
            const across = axis ? Math.abs(off - r.cx) < r.w / 2 : Math.abs(off - r.cz) < r.d / 2; if (!across) continue;
            const a = axis ? r.cz - r.d / 2 : r.cx - r.w / 2, b = axis ? r.cz + r.d / 2 : r.cx + r.w / 2;
            if (a < 0 && b > 0) return 0; if (b <= 0) lo = Math.max(lo, b); else hi2 = Math.min(hi2, a);
          }
          return hi2 - lo;
        };
        let worst = [0, 0, 0];
        for (let o = -8; o <= 8; o += 2) for (const ax of [0, 1]) { const len = run(ax, o); if (len > worst[0]) worst = [len, ax, o]; }
        if (worst[0] > 40) auditOut.push({ text: `Long sightline: ${Math.round(worst[0])} m clear ${worst[1] ? 'along the z axis at x' : 'along the x axis at z'} = ${worst[2]} through the middle (keep it under about 40 m: add cover).`, at: worst[1] ? [worst[2], 0] : [0, worst[2]], warn: true });
      }
      { // first-person exposure: can a player standing at a spawn see an enemy spawn (or, in free-for-all, several others) straight away?
        const eyeBlock = rows.filter((r) => !r.ramp && !(r.y0 && r.y0 >= 2.0) && r.h >= 1.7);
        const los = (a, b) => { // segment a-b against the boxes that stop a line at eye height (slab test)
          for (const r of eyeBlock) {
            let t0 = 0, t1 = 1; const dx = b.x - a.x, dz = b.z - a.z;
            for (const [o, d, lo, hi] of [[a.x, dx, r.cx - r.w / 2, r.cx + r.w / 2], [a.z, dz, r.cz - r.d / 2, r.cz + r.d / 2]]) {
              if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { t0 = 2; break; } continue; }
              let ta = (lo - o) / d, tb = (hi - o) / d; if (ta > tb) [ta, tb] = [tb, ta]; t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
            }
            if (t0 <= t1) return false;
          }
          return true;
        };
        const sp = spawnPts(), seen = [];
        if (!FFA) { const half = spSt.team.length; for (let i = 0; i < half; i++) for (let k = half; k < sp.length; k++) if (los(sp[i], sp[k])) seen.push(`${sp[i].label} sees ${sp[k].label.toLowerCase()}`); }
        else sp.forEach((p, i) => { const n = sp.filter((q, k) => k !== i && Math.hypot(q.x - p.x, q.z - p.z) < 45 && los(p, q)).length; if (n >= 3) auditOut.push({ text: `${p.label} sees ${n} other spawn points straight away (add a screen so nobody is shot on spawning).`, at: [p.x, p.z], warn: true }); });
        if (seen.length) auditOut.push({ text: `${seen.slice(0, 2).join('; ')}${seen.length > 2 ? ` (+${seen.length - 2} more)` : ''}: a clear line of fire the moment the round starts. Put a wall between the bases.`, at: [sp[0].x, sp[0].z], warn: true });
      }
      return auditOut;
    };
    const problems = () => {
      const out = [];
      rows.forEach((r, i) => {
        if (Math.abs(r.cx) + r.w / 2 > SZ + 4 || Math.abs(r.cz) + r.d / 2 > SZ + 4) out.push({ text: `Piece ${i + 1} sticks out of the arena.`, piece: i });
        if (!solidAt(r)) return;
        for (const sp of spawnPts()) if (Math.abs(sp.x - r.cx) < r.w / 2 + 0.6 && Math.abs(sp.z - r.cz) < r.d / 2 + 0.6) { out.push({ text: `Piece ${i + 1} ${Math.abs(sp.x - r.cx) < r.w / 2 && Math.abs(sp.z - r.cz) < r.d / 2 ? 'is on top of' : 'covers'} ${sp.label.toLowerCase()}.`, piece: i, at: [sp.x, sp.z] }); break; }
      });
      rows.forEach((r, i) => { const c = cleanWallPiece({ minX: r.cx - r.w / 2, maxX: r.cx + r.w / 2, minZ: r.cz - r.d / 2, maxZ: r.cz + r.d / 2, h: r.h, y0: r.y0, ramp: r.ramp, kind: r.kind, roof: r.roof, gate: r.gate }, SZ + 4); if (c.error) out.push({ text: `Piece ${i + 1}: ${c.error}`, piece: i }); });
      if (rows.length > MAX_PIECES) out.push({ text: `Too many pieces (${MAX_PIECES} at most).` });
      if (!spList().length) out.push({ text: 'The map has no spawn points.' });
      if (FFA) for (const t of spawnWarnings(spSt.ffa)) out.push({ text: t }); // spawns too close together / too few (saving drops the close ones)
      out.push(...audit());
      return out;
    };
    const blocking = (p) => p.text.includes('Too many') || /^Piece \d+: /.test(p.text);
    const draw = () => {
      const g = cvL.getContext('2d'); g.clearRect(0, 0, CV, CV);
      g.fillStyle = '#0e0d12'; g.fillRect(0, 0, CV, CV);
      const s = sc(), minor = s >= 9 ? 1 : 5;
      g.lineWidth = 1;
      for (let v = -SZ; gridOn && v <= SZ; v += minor) { g.strokeStyle = v % 5 === 0 ? 'rgba(201,162,74,.16)' : 'rgba(201,162,74,.07)'; g.beginPath(); g.moveTo(X(v), Z(-SZ)); g.lineTo(X(v), Z(SZ)); g.moveTo(X(-SZ), Z(v)); g.lineTo(X(SZ), Z(v)); g.stroke(); }
      g.strokeStyle = 'rgba(201,162,74,.3)'; g.beginPath(); g.moveTo(X(0), Z(-SZ)); g.lineTo(X(0), Z(SZ)); g.moveTo(X(-SZ), Z(0)); g.lineTo(X(SZ), Z(0)); g.stroke();
      g.strokeStyle = '#5a5140'; g.strokeRect(X(-SZ), Z(-SZ), 2 * SZ * s, 2 * SZ * s);
      g.fillStyle = '#7d7358'; g.font = '10px sans-serif'; for (let v = -Math.floor(SZ / 10) * 10; v < SZ; v += 10) { g.fillText(v + '', X(v) + 2, Z(-SZ) - 3); if (v) g.fillText(v + '', 1, Z(v) - 2); }
      rows.forEach((r, i) => {
        g.globalAlpha = (S.has(i) ? 1 : vis(r) ? 0.8 : 0.12) * (r.roof && !S.has(i) ? 0.4 : 1); g.fillStyle = r.tint || (r.roof ? COLORS.roof : COLORS[r.kind]) || '#8a7a5a'; // (ceilings are drawn see-through)
        g.fillRect(X(r.cx - r.w / 2), Z(r.cz - r.d / 2), r.w * s, r.d * s);
        if (r.ramp) { // light at the high end, dark at the low end, an arrow up the slope
          const px = r.ramp === 'px' || r.ramp === 'nx', up = r.ramp === 'px' || r.ramp === 'pz' ? 1 : -1;
          const x0 = X(r.cx - r.w / 2), x1 = X(r.cx + r.w / 2), z0 = Z(r.cz - r.d / 2), z1 = Z(r.cz + r.d / 2);
          const gr = px ? g.createLinearGradient(up > 0 ? x0 : x1, 0, up > 0 ? x1 : x0, 0) : g.createLinearGradient(0, up > 0 ? z0 : z1, 0, up > 0 ? z1 : z0);
          gr.addColorStop(0, 'rgba(20,16,10,.55)'); gr.addColorStop(1, 'rgba(255,240,190,.55)'); g.fillStyle = gr; g.fillRect(x0, z0, x1 - x0, z1 - z0);
          g.strokeStyle = '#fff6d0'; g.lineWidth = 2; g.beginPath();
          const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, L = (px ? x1 - x0 : z1 - z0) * 0.3 * up;
          if (px) { g.moveTo(mx - L, mz); g.lineTo(mx + L, mz); g.lineTo(mx + L - 6 * up, mz - 5); g.moveTo(mx + L, mz); g.lineTo(mx + L - 6 * up, mz + 5); }
          else { g.moveTo(mx, mz - L); g.lineTo(mx, mz + L); g.lineTo(mx - 5, mz + L - 6 * up); g.moveTo(mx, mz + L); g.lineTo(mx + 5, mz + L - 6 * up); }
          g.stroke(); g.lineWidth = 1;
        } else if (r.y0) { g.strokeStyle = 'rgba(255,255,255,.55)'; g.setLineDash([5, 4]); g.strokeRect(X(r.cx - r.w / 2) + 2, Z(r.cz - r.d / 2) + 2, r.w * s - 4, r.d * s - 4); g.setLineDash([]); }
        if (S.has(i)) { g.strokeStyle = '#ffd24a'; g.lineWidth = 2; g.strokeRect(X(r.cx - r.w / 2), Z(r.cz - r.d / 2), r.w * s, r.d * s); g.lineWidth = 1; }
      });
      g.globalAlpha = 1;
      const one = selOne();
      if (one >= 0) { g.fillStyle = '#ffd24a'; for (const [hx, hz] of HANDLES) { const r = rows[one]; g.fillRect(X(r.cx + hx * r.w / 2) - 4, Z(r.cz + hz * r.d / 2) - 4, 8, 8); } }
      const arrow = (x, z, yaw, col, r, on) => { g.fillStyle = col; g.beginPath(); g.arc(X(x), Z(z), r, 0, 7); g.fill(); if (on) { g.strokeStyle = '#ffd24a'; g.lineWidth = 2; g.stroke(); g.lineWidth = 1; } if (yaw !== undefined) { g.strokeStyle = col; g.beginPath(); g.moveTo(X(x), Z(z)); g.lineTo(X(x) - Math.sin(yaw) * (r + 9), Z(z) - Math.cos(yaw) * (r + 9)); g.stroke(); } };
      const big = mode === 'spawns' ? 6.5 : 5;
      if (!FFA) spSt.team.forEach((sp, i) => { arrow(sp.x, sp.z, sp.yaw || 0, '#3b82ff', big, mode === 'spawns' && i === ssel); arrow(-sp.x, -sp.z, (sp.yaw || 0) + Math.PI, '#ff5436', big - 1.5, false); });
      else spSt.ffa.forEach((sp, i) => arrow(sp.x, sp.z, undefined, '#5be08d', big, mode === 'spawns' && i === ssel));
      if (drag && drag.kind === 'new') { g.strokeStyle = '#ffd24a'; g.setLineDash([4, 3]); g.strokeRect(X(drag.r.cx - drag.r.w / 2), Z(drag.r.cz - drag.r.d / 2), drag.r.w * s, drag.r.d * s); g.setLineDash([]); }
      if (drag && drag.kind === 'marq') { g.strokeStyle = '#8fd0ff'; g.fillStyle = 'rgba(143,208,255,.12)'; g.setLineDash([4, 3]); const a = X(drag.x0), b = Z(drag.z0), c2 = X(drag.x1), d2 = Z(drag.z1); g.fillRect(a, b, c2 - a, d2 - b); g.strokeRect(a, b, c2 - a, d2 - b); g.setLineDash([]); }
      g.fillStyle = '#7d7358'; g.fillText(`${(zoom * 100).toFixed(0)}%` + (hover ? `   x ${hover[0].toFixed(1)}  z ${hover[1].toFixed(1)}` : ''), 8, CV - 8);
    };
    const HANDLES = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
    const hit = (px, py) => {
      const one = selOne();
      if (one >= 0) { const r = rows[one]; for (const [hx, hz] of HANDLES) if (Math.abs(px - X(r.cx + hx * r.w / 2)) < 8 && Math.abs(py - Z(r.cz + hz * r.d / 2)) < 8) return { i: one, handle: [hx, hz] }; }
      const x = wx(px), z = wz(py);
      for (let i = rows.length - 1; i >= 0; i--) { const r = rows[i]; if (vis(r) && Math.abs(x - r.cx) <= r.w / 2 && Math.abs(z - r.cz) <= r.d / 2) return { i, handle: null }; }
      return null;
    };
    const pos = (e) => { const b = cvL.getBoundingClientRect(); return [(e.clientX - b.left) * CV / b.width, (e.clientY - b.top) * CV / b.height]; };
    const newRow = (x0, z0, x1, z1) => ({ kind: PIECES[tool][1], cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, w: Math.abs(x1 - x0), d: Math.abs(z1 - z0), h: PIECES[tool][2], ...(PIECES[tool][5] || {}) });
    cvL.oncontextmenu = (e) => e.preventDefault();
    cvL.onwheel = (e) => { // zoom toward the mouse
      e.preventDefault(); const [px, py] = pos(e), bx = wx(px), bz = wz(py);
      zoom = Math.max(0.6, Math.min(14, zoom * Math.exp(-e.deltaY * 0.0015)));
      cx0 = bx - (px - CV / 2) / sc(); cz0 = bz - (py - CV / 2) / sc(); draw();
    };
    cvL.onpointerdown = (e) => {
      const [px, py] = pos(e); cvL.setPointerCapture(e.pointerId); cvL.focus();
      if (e.button === 1 || e.button === 2 || spaceDown) { drag = { kind: 'pan', px, py, cx0, cz0 }; cvL.style.cursor = 'grabbing'; return; }
      if (mode === 'spawns') {
        if (!m.custom) { say('Spawn points can be edited on your own maps: press “Copy to my maps” first.'); return; }
        const list = spList(); let hi2 = -1; list.forEach((sp, i) => { if (Math.hypot(X(sp.x) - px, Z(sp.z) - py) < 11) hi2 = i; });
        if (hi2 < 0) { const cap = FFA ? 40 : 8; if (list.length >= cap) { say(`Up to ${cap} spawn points.`); return; } list.push(FFA ? { x: sn(wx(px)), z: sn(wz(py)) } : { x: sn(wx(px)), z: sn(wz(py)), yaw: 0 }); hi2 = list.length - 1; ssel = hi2; drag = { kind: 'spawn', added: true }; refresh(true); return; }
        ssel = hi2; drag = { kind: 'spawn', ox: wx(px) - list[hi2].x, oz: wz(py) - list[hi2].z }; refresh(true); return;
      }
      const h = hit(px, py), x = wx(px), z = wz(py);
      if (h && e.shiftKey && !h.handle) { if (S.has(h.i)) S.delete(h.i); else S.add(h.i); drag = null; refresh(true); return; }
      if (h) {
        if (!S.has(h.i)) S = new Set([h.i]);
        const r = rows[h.i], idx = [...S];
        drag = { kind: h.handle ? 'size' : 'move', handle: h.handle, ox: x, oz: z, i: h.i, orig: idx.map((i) => ({ ...rows[i] })), idx, tw: twinMap(idx), moved: false, r0: { x0: r.cx - r.w / 2, x1: r.cx + r.w / 2, z0: r.cz - r.d / 2, z1: r.cz + r.d / 2 } };
      } else if (e.shiftKey) { drag = { kind: 'marq', x0: x, z0: z, x1: x, z1: z, add: new Set(S) }; }
      else { S = new Set(); const sx = sn(x), sz = sn(z); drag = { kind: 'new', x0: sx, z0: sz, r: newRow(sx, sz, sx, sz) }; }
      refresh(true);
    };
    cvL.onpointermove = (e) => {
      const [px, py] = pos(e), x = wx(px), z = wz(py); hover = [x, z];
      if (!drag) { const h = mode === 'pieces' ? hit(px, py) : null; cvL.style.cursor = spaceDown ? 'grab' : h ? (h.handle ? ((h.handle[0] && h.handle[1]) ? (h.handle[0] === h.handle[1] ? 'nwse-resize' : 'nesw-resize') : h.handle[0] ? 'ew-resize' : 'ns-resize') : 'move') : 'crosshair'; draw(); return; }
      if (drag.kind === 'pan') { cx0 = drag.cx0 - (px - drag.px) / sc(); cz0 = drag.cz0 - (py - drag.py) / sc(); draw(); return; }
      if (drag.kind === 'spawn') { const sp = spList()[ssel]; if (sp && !drag.added) { sp.x = Math.max(-SZ, Math.min(SZ, sn(x - drag.ox))); sp.z = Math.max(-SZ, Math.min(SZ, sn(z - drag.oz))); drag.moved = true; view && view.refresh(); draw(); } return; }
      if (drag.kind === 'marq') { drag.x1 = x; drag.z1 = z; const a = Math.min(drag.x0, x), b = Math.max(drag.x0, x), c = Math.min(drag.z0, z), d = Math.max(drag.z0, z); S = new Set(drag.add); rows.forEach((r, i) => { if (r.cx + r.w / 2 >= a && r.cx - r.w / 2 <= b && r.cz + r.d / 2 >= c && r.cz - r.d / 2 <= d) S.add(i); }); draw(); return; }
      if (drag.kind === 'move') {
        const o = drag.orig[drag.idx.indexOf(drag.i)], dx = sn(o.cx + x - drag.ox) - o.cx, dz = sn(o.cz + z - drag.oz) - o.cz;
        drag.idx.forEach((i, k) => { rows[i].cx = drag.orig[k].cx + dx; rows[i].cz = drag.orig[k].cz + dz; clampR(rows[i]); }); syncTwins(drag.tw); drag.moved = true;
      } else if (drag.kind === 'size') {
        const r = rows[drag.i], [hx, hz] = drag.handle; let { x0, x1, z0, z1 } = drag.r0;
        if (hx < 0) x0 = Math.min(sn(x), x1 - 0.5); else if (hx > 0) x1 = Math.max(sn(x), x0 + 0.5);
        if (hz < 0) z0 = Math.min(sn(z), z1 - 0.5); else if (hz > 0) z1 = Math.max(sn(z), z0 + 0.5);
        r.cx = (x0 + x1) / 2; r.cz = (z0 + z1) / 2; r.w = x1 - x0; r.d = z1 - z0; syncTwins(drag.tw); drag.moved = true;
      } else if (drag.kind === 'new') { drag.r = newRow(drag.x0, drag.z0, sn(x), sn(z)); }
      view && view.refresh(); draw();
    };
    cvL.onpointerup = () => {
      if (!drag) return; const d = drag; drag = null; cvL.style.cursor = 'crosshair';
      if (d.kind === 'pan') return;
      if (d.kind === 'marq') { refresh(true); return; }
      if (d.kind === 'spawn') { if (d.added) commit('Spawn point added.'); else if (d.moved) commit(); else refresh(true); return; }
      if (d.kind === 'new') {
        if (d.r.w < 0.5 && d.r.d < 0.5) { const [, k, h, w, dd, ex] = PIECES[tool]; d.r = { kind: k, cx: d.x0, cz: d.z0, w, d: dd, h, ...(ex || {}) }; clampR(d.r); } // a plain click drops the palette piece at its own size
        if (d.r.w >= 0.5 && d.r.d >= 0.5) { rows.push(d.r); S = new Set([rows.length - 1]); if (mirror) { const t = mirrorRow(d.r); if (!(close(t.cx, d.r.cx) && close(t.cz, d.r.cz))) rows.push(t); } commit('Piece added.'); } else draw(); }
      else if (d.moved) commit(); else refresh(true);
    };
    const num = (label, key, mn, mx, st) => { const i = document.createElement('input'); i.type = 'number'; i.min = mn; i.max = mx; i.step = st; i.value = rows[sel()][key]; i.onchange = () => { const n = Number(i.value); if (Number.isFinite(n)) { const tw = twinMap([sel()]); rows[sel()][key] = key === 'cx' || key === 'cz' ? n : n; clampR(rows[sel()]); syncTwins(tw); commit(); } }; const row = $el('label', 'dsideRow', label); row.appendChild(i); return row; };
    const spNum = (label, get, set, mn, mx, st) => { const i = document.createElement('input'); i.type = 'number'; i.min = mn; i.max = mx; i.step = st; i.value = get(); i.onchange = () => { const n = Number(i.value); if (Number.isFinite(n)) { set(Math.max(mn, Math.min(mx, n))); commit(); } }; const row = $el('label', 'dsideRow', label); row.appendChild(i); return row; };
    const probList = () => {
      const ps = problems(); side.appendChild($el('div', 'dsec', ps.length ? `Problems (${ps.length})` : 'No problems'));
      for (const p of ps) {
        const d = $el('div', p.warn ? 'dwarn' : 'dprob', (p.warn ? 'ⓘ ' : '⚠ ') + p.text); d.title = 'Click to look at it';
        d.onclick = () => { if (p.piece !== undefined) S = new Set([p.piece]); if (p.at) { zoom = Math.max(zoom, 2.5); cx0 = p.at[0]; cz0 = p.at[1]; } refresh(true); };
        side.appendChild(d);
      }
    };
    const paintSpawns = () => {
      const list = spList(); const sp = list[ssel];
      side.appendChild($el('div', 'dsec', sp ? `Spawn point ${ssel + 1}` : 'Spawn points'));
      side.appendChild($el('div', 'dim', FFA ? `Free-for-all: ${list.length} spawn points (green). Click empty ground to add one, drag one to move it.` : `Team map: ${list.length} blue spawn points; the red team gets the same points turned around the centre. Click empty ground to add one, drag one to move it.`));
      if (!m.custom) side.appendChild($el('div', 'dprob', 'Spawn points can be edited on your own maps: press “Copy to my maps” first.'));
      if (sp) {
        side.append(spNum('X', () => sp.x, (v) => { sp.x = v; }, -SZ, SZ, 0.5), spNum('Z', () => sp.z, (v) => { sp.z = v; }, -SZ, SZ, 0.5));
        if (!FFA) side.appendChild(spNum('Facing (°)', () => Math.round(((sp.yaw || 0) * 180) / Math.PI), (v) => { sp.yaw = (v * Math.PI) / 180; }, -360, 360, 15));
        const row = $el('div', 'dsidebtns'); const del = $el('button', '', 'Delete spawn');
        del.onclick = () => { if (list.length <= 1) return say('A map needs at least one spawn point.'); list.splice(ssel, 1); ssel = -1; commit('Deleted.'); };
        const face = $el('button', '', 'Face the centre'); face.hidden = FFA; face.onclick = () => { sp.yaw = Math.atan2(sp.x, sp.z); commit(); };
        row.append(face, del); side.appendChild(row);
      }
      probList();
    };
    const paintSide = () => {
      side.innerHTML = '';
      if (mode === 'spawns') return paintSpawns();
      const one = selOne();
      side.appendChild($el('div', 'dsec', one >= 0 ? `Piece ${one + 1}` : S.size ? `${S.size} pieces selected` : 'Nothing selected'));
      if (!S.size) side.appendChild($el('div', 'dim', 'Click a piece, or drag on empty ground to draw a new one. Shift+drag selects several.'));
      else {
        const row = $el('div', 'dsidebtns');
        const dup = $el('button', '', 'Duplicate'); dup.title = 'Copy the selected pieces (D)'; dup.onclick = dupSel;
        const tw = $el('button', '', 'Add mirrored twin'); tw.title = 'Same piece turned around the centre, how maps stay fair for both teams'; tw.onclick = twinSel;
        const del = $el('button', '', 'Delete'); del.title = 'Delete (Del)'; del.onclick = delSel;
        if (one >= 0) {
          const r = rows[one]; const ks = document.createElement('select'); for (const k of KINDS) { const o = document.createElement('option'); o.value = k; o.textContent = k; ks.appendChild(o); } ks.value = r.kind; ks.onchange = () => {
            const t2 = twinMap([one]);
            r.kind = ks.value;
            if (r.kind === 'ramp') { r.ramp = r.ramp || 'px'; r.y0 = 0; r.h = Math.min(r.h, 2); } else delete r.ramp;
            if (r.kind === 'gate') { r.gate = r.gate || { open: 3, dur: 2.5, dir: 'up' }; r.h = Math.max(r.h, 3); delete r.y0; delete r.roof; } else delete r.gate;
            if (r.kind === 'walkway') { r.y0 = r.y0 || 2.6; r.h = Math.max(r.h, r.y0 + 0.4); } else { delete r.roof; if (r.kind !== 'ramp') delete r.y0; }
            syncTwins(t2); commit();
          };
          const kr = $el('label', 'dsideRow', 'Kind'); kr.appendChild(ks); side.appendChild(kr);
          const tr = $el('label', 'dsideRow', 'Tint'), ti = document.createElement('input'); ti.type = 'color'; ti.value = hex6(r.tint || '#ffffff'); ti.title = 'Colour of this piece (multiplies its texture); Clear for the style default';
          ti.onchange = () => { const t2 = twinMap([one]); r.tint = ti.value === '#ffffff' ? undefined : ti.value; if (!r.tint) delete r.tint; syncTwins(t2); commit(); };
          const tc = $el('button', '', 'Clear'); tc.onclick = () => { const t2 = twinMap([one]); delete r.tint; syncTwins(t2); commit(); }; tr.append(ti, tc); side.appendChild(tr);
          side.append(num('X', 'cx', -80, 80, 0.5), num('Z', 'cz', -80, 80, 0.5), num('Wide', 'w', 0.5, 80, 0.5), num('Deep', 'd', 0.5, 80, 0.5), num(r.ramp ? 'High end' : r.y0 ? 'Top' : 'High', 'h', 0.4, 20, 0.25));
          if (r.gate) {
            const gnum = (label, key, mn, mx, st) => { const i = document.createElement('input'); i.type = 'number'; i.min = mn; i.max = mx; i.step = st; i.value = r.gate[key]; i.onchange = () => { const n = Number(i.value); if (Number.isFinite(n)) { const tw = twinMap([one]); r.gate[key] = Math.min(mx, Math.max(mn, n)); syncTwins(tw); commit(); } }; const row = $el('label', 'dsideRow', label); row.appendChild(i); return row; };
            const gs = document.createElement('select'); for (const [v, l] of [['up', 'Rises up'], ['down', 'Sinks down'], ['px', 'Slides right (+X)'], ['nx', 'Slides left (−X)'], ['pz', 'Slides down (+Z)'], ['nz', 'Slides up (−Z)']]) { const o = document.createElement('option'); o.value = v; o.textContent = l; gs.appendChild(o); } gs.value = r.gate.dir; gs.onchange = () => { const tw = twinMap([one]); r.gate.dir = gs.value; syncTwins(tw); commit(); };
            const gd = $el('label', 'dsideRow', 'Opens'); gd.appendChild(gs);
            const pb = $el('button', '', 'Preview opening'); pb.title = 'Play the gates in the 3D view'; pb.onclick = () => { if (view) view.playGates(); else say('Open the 3D view first (3D view button).'); };
            side.append(gnum('Opens after (s)', 'open', 0, 60, 0.5), gnum('Takes (s)', 'dur', 0.5, 10, 0.5), gd, pb, $el('div', 'dim', 'A solid wall until the round has been live for this long, then it opens for good (it closes again with the next round). Bots wait for it. A twin piece opens the same way.'));
          } else if (r.ramp) {
            const ds = document.createElement('select'); for (const [v, l] of DIRS) { const o = document.createElement('option'); o.value = v; o.textContent = l; ds.appendChild(o); } ds.value = r.ramp; ds.onchange = () => { const t2 = twinMap([one]); r.ramp = ds.value; syncTwins(t2); commit(); };
            const dr = $el('label', 'dsideRow', 'Direction'); dr.appendChild(ds); side.append(dr, num('Low end', 'y0', 0, 19, 0.25), $el('div', 'dim', 'Players walk up it from the low end (R turns it). It must be at least as long as it is high. Low end = high end makes a raised floor you step onto.'));
          } else if (r.y0) {
            const rf = $el('label', 'dsideRow', 'Ceiling'), cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!r.roof; cb.title = 'A ceiling or lintel: nothing is meant to stand on it, so bots do not use its top as a floor';
            cb.onchange = () => { const t2 = twinMap([one]); if (cb.checked) r.roof = true; else delete r.roof; syncTwins(t2); commit(); }; rf.appendChild(cb);
            side.append(num('Underside', 'y0', 2.2, 19.5, 0.25), rf, $el('div', 'dim', 'Players walk under it and can stand on top. The underside must be at least 2.2 m up.'));
          }
        } else side.appendChild($el('div', 'dim', 'Several pieces: drag to move them together, arrows nudge them.'));
        row.append(dup, tw, del); side.appendChild(row);
      }
      probList();
      side.appendChild($el('div', 'dim', `${rows.length} pieces · ${[...new Set(rows.map((r) => r.kind))].join(', ') || 'none'}${mirror ? ' · mirror on' : ''}`));
    };
    const refresh = (soft) => { undo.disabled = hi <= 0; redo.disabled = hi >= hist.length - 1; draw(); paintSide(); if (view) { view.refresh(); show3(); } };
    const save = $el('button', 'dgold', 'Save map'), reset = $el('button', '', m.custom ? 'Delete map' : 'Reset map to original');
    let nameIn = null;
    if (m.custom) { nameIn = $el('input'); nameIn.type = 'text'; nameIn.maxLength = 28; nameIn.value = m.name; nameIn.title = 'Rename the map'; nameIn.style.width = '200px'; nameIn.oninput = () => { dirty = true; }; head.insertBefore(nameIn, head.firstChild.nextSibling); head.firstChild.style.display = 'none'; }
    const spPayload = () => ({ ...(m.custom && m.tagline && m.tagline !== 'Custom map' ? { description: m.tagline } : {}), ...(FFA ? { ffaSpawns: spSt.ffa } : { spawns: spSt.team }), ...(m.custom || lk.style || lk.colors || lk.textures ? lookNow() : {}) });
    const copyBtn = $el('button', '', 'Copy to my maps'); copyBtn.title = 'Start a custom map from this one (the built-in map stays as it is)';
    copyBtn.onclick = async () => { say('Copying…'); const r = await api('/api/admin/custommap', { from: curFrom, name: `${m.name} copy`.slice(0, 28), walls: toWalls(), ...spPayload() }); if (!r.ok) return say(r.error || 'Could not copy.'); registerCustomMap(r.map); mapSel = r.map.id; rows = toRows(MAPS[mapSel].walls); spSt = null; lookSt = null; say('Copied to My maps.'); paint(); };
    save.onclick = async () => {
      if (problems().some(blocking)) return say('Fix the problems first.');
      say('Saving…');
      if (m.custom) { const rc = await api('/api/admin/custommap', { id: mapSel, from: curFrom, name: nameIn ? nameIn.value : m.name, walls: toWalls(), ...spPayload() }); if (!rc.ok) return say(rc.error || 'Could not save.'); registerCustomMap(rc.map); rows = toRows(MAPS[mapSel].walls); spSt = null; lookSt = null; say('Saved. Everyone can play it.'); return paint(); }
      const r = await api('/api/admin/maps', { id: mapSel, walls: toWalls() });
      if (!r.ok) return say(r.error || 'Could not save.');
      MAPS[mapSel].walls.length = 0; MAPS[mapSel].walls.push(...r.walls); live.maps = { ...(live.maps || {}), [mapSel]: r.walls };
      rows = toRows(MAPS[mapSel].walls); say('Saved. The next match on this map uses these walls.'); paint();
    };
    reset.onclick = async () => {
      if (m.custom) { if (!confirm(`Delete “${m.name}” for everyone?`)) return; const rd = await api('/api/admin/custommap/delete', { id: mapSel }); if (!rd.ok) return say(rd.error || 'Could not delete.'); hideCustomMap(mapSel); mapSel = Object.keys(MAPS).find((id) => !MAPS[id].custom); rows = toRows(MAPS[mapSel].walls); lookSt = null; say('Deleted.'); return paint(); }
      if (!confirm('Put this map back to the original walls?')) return;
      const r = await api('/api/admin/maps', { id: mapSel, walls: null });
      if (!r.ok) return say(r.error || 'Could not reset.');
      MAPS[mapSel].walls.length = 0; MAPS[mapSel].walls.push(...r.walls); if (live.maps) delete live.maps[mapSel];
      rows = toRows(MAPS[mapSel].walls); say('Back to the original.'); paint();
    };
    const tryBtn = $el('button', '', 'Save & try it'); tryBtn.title = 'Saves the map, then starts a practice match on it with bots (the same as MMO)';
    tryBtn.onclick = async () => {
      if (problems().some(blocking)) return say('Fix the problems first.');
      if (!tryMap) return say('Trying maps is not available here.');
      if (m.custom && lk.hidden) return say('A draft cannot be tried: tick “Listed for players” first (you can untick it again later).');
      await save.onclick();
      if (/^Saved/.test(note.textContent)) { document.getElementById('devp')?.remove(); tryMap(mapSel); }
    };
    bar.append(save, tryBtn, copyBtn, reset);
    exp.onclick = () => { const blob = new Blob([JSON.stringify({ aimArenaMap: 1, id: mapSel, name: nameIn ? nameIn.value : m.name, from: curFrom, walls: toWalls(), ...spPayload() }, null, 1)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${mapSel}-map.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
    // import: a file chosen or dropped on the editor. Walls always; spawn points and the arena style when the file has them.
    const importText = (text) => {
      try {
        const j = JSON.parse(text); const list = Array.isArray(j) ? j : j && j.walls; if (!Array.isArray(list)) throw 0;
        const ok = list.map((w) => cleanWallPiece({ minX: +w.minX, maxX: +w.maxX, minZ: +w.minZ, maxZ: +w.maxZ, h: +w.h || 3, ramp: w.ramp, y0: +w.y0 || 0, kind: w.kind, roof: w.roof, tint: w.tint, gate: w.gate }, SZ + 4)).filter((c) => c.wall).map((c) => c.wall);
        if (!ok.length && list.length) throw 0;
        rows = toRows(ok); S = new Set(); let extra = '';
        const pts = (a, yaw) => (Array.isArray(a) ? a.slice(0, yaw ? 8 : 24).filter((p) => Math.abs(+p.x) <= SZ && Math.abs(+p.z) <= SZ).map((p) => ({ x: +p.x, z: +p.z, ...(yaw ? { yaw: +p.yaw || 0 } : {}) })) : []);
        if (!FFA && pts(j.spawns, true).length) { spSt.team = pts(j.spawns, true); extra = ' and spawns'; }
        if (FFA && pts(j.ffaSpawns, false).length) { spSt.ffa = pts(j.ffaSpawns, false); extra = ' and spawns'; }
        const jl = m.custom ? cleanLook(j) : {}, fromOk = m.custom && typeof j.from === 'string' && MAPS[j.from] && !MAPS[j.from].custom && !MAPS[j.from].range && !!MAPS[j.from].ffa === FFA && MAPS[j.from].size === SZ;
        if (m.custom && (jl.style || jl.colors || (fromOk && j.from !== curFrom))) { lookSt = { id: mapSel, from: fromOk ? j.from : curFrom, style: jl.style || lk.style, colors: jl.colors || lk.colors, hidden: !!lk.hidden }; commit(`Imported walls${extra} and the arena style. Press Save map to keep it.`); paint(); return; }
        commit(`Imported ${ok.length} pieces${extra}. Press Save map to keep it.`);
      } catch { say('That file is not a map from this editor.'); }
    };
    imp.onclick = () => fileIn.click();
    fileIn.onchange = async () => { if (fileIn.files[0]) importText(await fileIn.files[0].text()); fileIn.value = ''; };
    for (const ev of ['dragenter', 'dragover']) wrap.addEventListener(ev, (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); wrap.classList.add('dropping'); } });
    wrap.addEventListener('dragleave', () => wrap.classList.remove('dropping'));
    wrap.addEventListener('drop', async (e) => { e.preventDefault(); wrap.classList.remove('dropping'); const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) { if (f.size > 400000) return say('That file is too big to be a map.'); importText(await f.text()); } });
    const key = (e) => {
      if (!document.getElementById('devp') || !cvL.isConnected) { removeEventListener('keydown', key, true); removeEventListener('keyup', keyUp); return; }
      if (/INPUT|SELECT|TEXTAREA/.test((e.target || {}).tagName || '')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (e.code === 'Space') { spaceDown = true; cvL.style.cursor = 'grab'; if (e.target === cvL || e.target === document.body) e.preventDefault(); return; }
      if (mod && e.code === 'KeyZ') { e.preventDefault(); (e.shiftKey ? redo : undo).click(); }
      else if (mod && e.code === 'KeyY') { e.preventDefault(); redo.click(); }
      else if (mod && e.code === 'KeyC') { e.preventDefault(); copySel(false); }
      else if (mod && e.code === 'KeyX') { e.preventDefault(); copySel(true); }
      else if (mod && e.code === 'KeyV') { e.preventDefault(); pasteClip(); }
      else if (mod && e.code === 'KeyA') { e.preventDefault(); if (mode === 'pieces') { S = new Set(rows.map((_, i) => i)); refresh(true); } }
      else if (mod) return;
      else if (e.code === 'Delete' || e.code === 'Backspace') { if (mode === 'spawns') { const l = spList(); if (ssel >= 0 && l.length > 1) { l.splice(ssel, 1); ssel = -1; commit('Deleted.'); } } else if (S.size) { e.preventDefault(); delSel(); } }
      else if (e.code === 'KeyD' && S.size) dupSel();
      else if (e.code === 'KeyG') { gridBox.checked = !gridBox.checked; gridOn = gridBox.checked; draw(); }
      else if (e.code === 'KeyR') turnRamp();
      else if (e.code === 'KeyM') { mirBox.checked = !mirBox.checked; mirror = mirBox.checked; say(mirror ? 'Mirror on: the twin follows.' : 'Mirror off.'); refresh(true); }
      else if (e.code === 'Escape') { // Esc undoes a drag, then clears the selection; only then (and with nothing unsaved) it closes the panel
        if (drag) { drag = null; restore(); e.stopImmediatePropagation(); } else if (S.size || ssel >= 0) { S = new Set(); ssel = -1; refresh(true); e.stopImmediatePropagation(); }
        else if (dirty) { say('There are unsaved changes: press Save map first (or close the window with ✕ to drop them).'); e.stopImmediatePropagation(); }
      }
      else if (e.code === 'Digit0' || e.code === 'Home') { fit(); draw(); }
      else if (e.code === 'Equal' || e.code === 'NumpadAdd' || e.code === 'Minus' || e.code === 'NumpadSubtract') { zoom = Math.max(0.6, Math.min(14, zoom * (/Equal|Add/.test(e.code) ? 1.25 : 0.8))); draw(); }
      else if (e.code.startsWith('Arrow') && S.size && mode === 'pieces') { e.preventDefault(); const st = e.shiftKey ? 2 : snap || 0.5; nudge(e.code === 'ArrowLeft' ? -st : e.code === 'ArrowRight' ? st : 0, e.code === 'ArrowUp' ? -st : e.code === 'ArrowDown' ? st : 0); }
    };
    const keyUp = (e) => { if (e.code === 'Space') { spaceDown = false; cvL.style.cursor = 'crosshair'; } };
    addEventListener('keydown', key, true); addEventListener('keyup', keyUp);
    refresh();
  };

  // Game options: the global rules (speeds, damage, ammo ...); applied live to the next round for everyone
  const optionsPage = async () => {
    nav.innerHTML = ''; detail.innerHTML = '';
    nav.appendChild($el('div', 'dim', 'Rules that apply to every match.'));
    let j = optState.info;
    if (!j) { j = await (await fetch('/api/tuning', { cache: 'no-store' })).json().catch(() => null); if (!j || !j.ok || !j.rulesInfo) { detail.textContent = 'Could not load the options.'; return; } optState.info = j; optState.base = j.rulesBase; optState.live = { ...j.rulesBase, ...(j.rules || {}) }; optState.cur = { ...optState.live }; }
    const cur = optState.cur;
    let group = '';
    for (const i of j.rulesInfo) {
      if (i.group !== group) { group = i.group; detail.appendChild($el('div', 'dsec', group)); }
      const row = $el('label', 'dsideRow', i.label), inp = document.createElement('input');
      inp.type = 'number'; inp.min = i.min; inp.max = i.max; inp.step = i.step; inp.value = cur[i.key]; inp.title = `${i.hint} Original: ${j.rulesBase[i.key]}`;
      inp.oninput = () => { const v = Number(inp.value); if (Number.isFinite(v)) cur[i.key] = v; refreshCount(); row.classList.toggle('chg', cur[i.key] !== j.rulesBase[i.key]); };
      row.classList.toggle('chg', cur[i.key] !== j.rulesBase[i.key]); row.append(inp, $el('small', 'dim', ' ' + i.hint));
      detail.appendChild(row);
    }
    { // client-only: draw what counts as a hit on every enemy (this device)
      detail.appendChild($el('div', 'dsec', 'Debug'));
      const hv = $el('label', 'dchk'), hb = document.createElement('input'); hb.type = 'checkbox';
      try { hb.checked = JSON.parse(localStorage.getItem('aimarena.hitvol')) === true; } catch { /* no storage */ }
      hb.onchange = () => { if (window.__setHitVol) window.__setHitVol(hb.checked); };
      hv.append(hb, ' Show hit volumes'); hv.title = 'Draws each enemy\'s body (blue) and head (red) the way shots count them, in the match, on this device only';
      detail.appendChild(hv);
    }
    const bar = $el('div', 'dsidebtns'), apply = $el('button', 'dgold', 'Apply to the game'), orig = $el('button', '', 'Back to original');
    apply.onclick = async () => { const r = await api('/api/admin/rules', { rules: cur }); if (!r.ok) return say(r.error || 'Could not save.'); applyRules(r.rules); optState.live = { ...cur }; refreshCount(); say(`Applied (${Object.keys(r.rules).length} changed). New rounds use these numbers.`); };
    orig.onclick = async () => { if (!confirm('Put every game option back to the original?')) return; const r = await api('/api/admin/rules', { rules: {} }); if (!r.ok) return say(r.error || 'Could not reset.'); applyRules({}); optState.cur = { ...optState.base }; optState.live = { ...optState.base }; refreshCount(); say('Back to the original.'); optionsPage(); };
    const mySess = $el('button', '', 'Keep for my session'), myProp = $el('button', 'dgold', 'Propose to owner');
    mySess.onclick = () => { applyRules(cur); sessionKept = true; say('Kept for this tab only.'); };
    myProp.onclick = async () => { const diff = {}; for (const k of Object.keys(cur)) if (cur[k] !== j.rulesBase[k]) diff[k] = cur[k]; if (!Object.keys(diff).length) return say('There is nothing to propose yet.'); const t = prompt('Name this proposal', 'Game options'); if (t === null) return; const r = await api('/api/admin/proposals', { op: 'add', title: t, rules: diff }); say(r.ok ? 'Sent to the owner: it is on the Proposals tab.' : (r.error || 'Could not send.')); };
    if (!canLive) apply.style.display = 'none'; if (!canLive) orig.style.display = 'none'; if (isOwner) myProp.style.display = 'none';
    bar.append(apply, mySess, myProp, orig); detail.appendChild(bar);
  };

  const paint = () => {
    paintSteps(); refreshCount();
    for (const s of ctx.stages.splice(0)) s.dispose();
    const assetPage = page === 'models' || page === 'anims' || page === 'sounds';
    resetPage.style.display = page === 'maps' || page === 'options' || assetPage ? 'none' : '';
    searchRow.style.display = assetPage || page === 'options' ? 'none' : '';
    if (page === 'options') optionsPage();
    else if (assetPage) { ctx.api = api; ctx.say = say; ctx.paint = paint; ctx.refreshCount = refreshCount; ({ models: modelsPage, anims: animPage, sounds: soundsPage })[page]({ nav, detail, ctx }); }
    else if (page === 'maps') { mapNav(); mapDetail(); } else { skillNav(); if (page === 'icons') iconDetail(); else skillDetail(); }
  };
  search.oninput = () => { if (page === 'maps') mapNav(); else skillNav(); };

  keep.onclick = async () => {
    const tune = {};
    for (const [id, d] of Object.entries(draft)) tune[id] = { cd: d.cd, cost: d.cost, name: d.name, desc: d.desc, icon: d.icon };
    say('Saving…'); const r = await api('/api/admin/tuning', { tune, nums: fields.length ? draftN : undefined });
    if (!r.ok) return say(r.error || 'Could not save.');
    if (optDiff().length) { const rr = await api('/api/admin/rules', { rules: optState.cur }); if (!rr.ok) return say(rr.error || 'Could not save the options.'); applyRules(rr.rules); optState.live = { ...optState.cur }; }
    if (assetDiff()) {
      const ra = await api('/api/admin/assets/active', { active: draftA.active, anim: draftA.anim });
      if (!ra.ok) return say(ra.error || 'Could not save the models and sounds.');
      saved.active = clone(ra.active); saved.anim = clone(ra.anim); draftA.active = clone(ra.active); draftA.anim = clone(ra.anim);
      await loadAssets();
    }
    for (const id of Object.keys(draft)) { const t = r.tune[id] || {}, b = baseOf(id); SPELLS[id].cd = t.cd || b.cd; SPELLS[id].cost = t.cost || b.cost; SPELLS[id].name = t.name || b.name; SPELLS[id].desc = t.desc || b.desc; if (ICON) ICON[id] = t.icon || (baseIcons && baseIcons[id]) || ICON[id]; }
    for (const id of Object.keys(draft)) liveVals[id] = { ...draft[id] };
    liveN = JSON.parse(JSON.stringify(draftN));
    say('Saved for everyone. New matches use these numbers.'); paint();
  };
  back.onclick = async () => {
    if (!confirm('Put every skill back to its original numbers, names and icons?')) return;
    const r = await api('/api/admin/tuning', { tune: {}, nums: {} });
    if (!r.ok) return say(r.error || 'Could not reset.');
    numsBack(); liveN = JSON.parse(JSON.stringify(draftN));
    if (canLive) { const rr = await api('/api/admin/rules', { rules: {} }); if (rr.ok) { applyRules({}); if (optState.base) { optState.cur = { ...optState.base }; optState.live = { ...optState.base }; } } }
    const ra = await api('/api/admin/assets/active', { active: { body: null, gun: null, sounds: {} }, anim: {} });
    if (ra.ok) { saved.active = clone(ra.active); saved.anim = clone(ra.anim); draftA.active = clone(ra.active); draftA.anim = clone(ra.anim); await loadAssets(); }
    for (const id of Object.keys(draft)) { const b = baseOf(id); Object.assign(draft[id], b); SPELLS[id].cd = b.cd; SPELLS[id].cost = b.cost; SPELLS[id].name = b.name; SPELLS[id].desc = b.desc; if (ICON && baseIcons) ICON[id] = baseIcons[id]; liveVals[id] = { ...draft[id] }; }
    say('Everything is back to the original.'); paint();
  };
  resetPage.onclick = () => { for (const id of Object.keys(draft)) { const b = baseOf(id); if (page === 'icons') draft[id].icon = b.icon; else Object.assign(draft[id], b); } if (page !== 'icons') numsBack(); paint(); };
  // ---- the changes list: every typed change, old to new, with its own undo
  const chgBox = $el('div', 'dchgbox'); chgBox.style.display = 'none'; card.appendChild(chgBox);
  const SK = { cd: 'cooldown', cost: 'point cost', name: 'name', desc: 'description', icon: 'icon' };
  const changeList = () => {
    const out = [];
    for (const id of Object.keys(draft)) for (const k of Object.keys(draft[id])) if (String(draft[id][k]) !== String(liveVals[id][k])) out.push({ what: `${SPELLS[id].name}: ${SK[k] || k}`, from: liveVals[id][k], to: draft[id][k], undo: () => { draft[id][k] = liveVals[id][k]; } });
    for (const f of numsDiff()) out.push({ what: `${SPELLS[f.spell].name}: ${f.label}`, from: `${liveN[f.spell][f.key]}${f.unit || ''}`, to: `${draftN[f.spell][f.key]}${f.unit || ''}`, undo: () => { draftN[f.spell][f.key] = liveN[f.spell][f.key]; } });
    const J = JSON.stringify, ra = draftA.active, sa = saved.active;
    if (J(ra.body) !== J(sa.body)) out.push({ what: 'Model: player body', from: 'saved', to: 'changed', undo: () => { ra.body = clone(sa.body); } });
    if (J(ra.gun) !== J(sa.gun)) out.push({ what: 'Model: gun', from: 'saved', to: 'changed', undo: () => { ra.gun = clone(sa.gun); } });
    for (const ev of new Set([...Object.keys(ra.sounds), ...Object.keys(sa.sounds)])) if (J(ra.sounds[ev]) !== J(sa.sounds[ev])) out.push({ what: `Sound: ${ev}`, from: 'saved', to: 'changed', undo: () => { if (sa.sounds[ev] === undefined) delete ra.sounds[ev]; else ra.sounds[ev] = clone(sa.sounds[ev]); } });
    for (const k of new Set([...Object.keys(draftA.anim), ...Object.keys(saved.anim)])) if (J(draftA.anim[k]) !== J(saved.anim[k])) out.push({ what: `Animation: ${k === 'fx' ? 'rig numbers' : k}`, from: saved.anim[k] === undefined ? 'default' : 'saved', to: draftA.anim[k] === undefined ? 'default' : 'edited', undo: () => { if (saved.anim[k] === undefined) delete draftA.anim[k]; else draftA.anim[k] = clone(saved.anim[k]); applyKnightAnim(draftA.anim); } });
    for (const k of optDiff()) { const lab = ((optState.info.rulesInfo.find((i) => i.key === k)) || {}).label || k; out.push({ what: `Option: ${lab}`, from: optState.live[k], to: optState.cur[k], undo: () => { optState.cur[k] = optState.live[k]; } }); }
    return out;
  };
  const showChanges = () => {
    chgBox.innerHTML = '';
    const head = $el('div', 'dacts'); head.style.alignItems = 'center'; head.appendChild($el('h4', '', 'Your changes')); head.firstChild.style.flex = '1';
    const x = $el('button', 'dsmall', 'Close'); x.style.height = 'auto'; x.onclick = () => { chgBox.style.display = 'none'; }; head.appendChild(x); chgBox.appendChild(head);
    const list = changeList();
    chgBox.appendChild($el('div', 'dsummary', sessionKept ? 'Some numbers are kept for your session (this tab only). Reloading clears them.' : 'Nothing is live until you save, or the owner applies your proposal.'));
    if (!list.length) chgBox.appendChild($el('div', 'dim', 'No changes yet.'));
    for (const c of list) {
      const row = $el('div', 'dchgrow'); const u = $el('button', 'dsmall', 'Undo');
      u.onclick = () => { c.undo(); refreshCount(); paint(); showChanges(); };
      row.append($el('span', 'dchgwhat', c.what), $el('span', 'dchgval', `${String(c.from).slice(0, 40)} → ${String(c.to).slice(0, 40)}`), u); chgBox.appendChild(row);
    }
    chgBox.style.display = '';
  };
  changes.onclick = () => { if (chgBox.style.display === 'none') showChanges(); else chgBox.style.display = 'none'; };
  // keep for my session: this tab plays on the numbers; the server and everyone else do not
  sess.onclick = () => {
    for (const [id, d] of Object.entries(draft)) { SPELLS[id].cd = d.cd; SPELLS[id].cost = d.cost; SPELLS[id].name = d.name; SPELLS[id].desc = d.desc; if (ICON && d.icon) ICON[id] = d.icon; }
    if (optState.cur) applyRules(optState.cur);
    sessionKept = true; say('Kept for this tab only. Reloading goes back to what everyone has.'); refreshCount();
  };
  // propose to the owner: only what differs from the live numbers
  const propose = async (extra) => {
    const tune = {}, nums = {};
    for (const id of Object.keys(draft)) { const o = {}; for (const k of Object.keys(draft[id])) if (String(draft[id][k]) !== String(liveVals[id][k])) o[k] = draft[id][k]; if (Object.keys(o).length) tune[id] = o; }
    for (const f of numsDiff()) (nums[f.spell] = nums[f.spell] || {})[f.key] = draftN[f.spell][f.key];
    const rules = {}; for (const k of optDiff()) rules[k] = optState.cur[k];
    const body = { op: 'add', tune, nums, rules, ...(extra || {}) };
    if (!Object.keys(tune).length && !Object.keys(nums).length && !Object.keys(rules).length) return say('There is nothing to propose yet.');
    const title = prompt('Name this proposal', 'My changes'); if (title === null) return;
    body.title = title; const r = await api('/api/admin/proposals', body);
    say(r.ok ? 'Sent to the owner: it is on the Proposals tab.' : (r.error || 'Could not send.'));
  };
  prop.onclick = () => propose();

  // ---- Match tools
  toolsView.append($el('div', 'dsummary', 'Quick ways to try your changes. Maps and skills apply to the next match you start.'));
  const trow = $el('div', 'dacts');
  for (const [label, target] of [['Open practice range', 'rangebtn'], ['Watch live matches', 'watchbtn']]) { const b = $el('button', 'dgold', label); b.onclick = () => { root.remove(); document.getElementById(target).click(); }; trow.appendChild(b); }
  toolsView.appendChild(trow);
  sEdit.onclick = () => { sEdit.classList.add('on'); sTools.classList.remove('on'); editView.style.display = ''; toolsView.style.display = 'none'; };
  const mtBox = $el('div', 'dmatchbox'); toolsView.appendChild(mtBox); let mtStop = null;
  const mtSay = (t) => { note.textContent = t; };
  sTools.onclick = () => {
    sTools.classList.add('on'); sEdit.classList.remove('on'); editView.style.display = 'none'; toolsView.style.display = '';
    if (mtStop) mtStop();
    if (may('matchctl') || may('watchall')) mtStop = matchTools(mtBox, { quick: may('botmatch') ? () => api('/api/admin/botmatch', { mode: 2, map: TEAM_MAP_IDS[0], bots: 'normal' }) : null, api, say: mtSay, tbl, watch: (rid) => { root.remove(); watch(rid); }, may });
    else mtBox.textContent = 'You may not control other people\'s matches (the owner can give you that power).';
  };
  sEdit.addEventListener('click', () => { if (mtStop) { mtStop(); mtStop = null; } });
  const origRemove = root.remove.bind(root); root.remove = () => { if (mtStop) mtStop(); origRemove(); };

  // =================================================================== ADMIN
  const ahead = $el('div', 'dahead'); const asum = $el('span', 'dasum', 'Loading…'); const refresh = $el('button', 'dsmall', '↻');
  ahead.append(asum, $el('span', 'dgrow'), refresh); admView.appendChild(ahead);
  const atabs = $el('div', 'databs'); const abody = $el('div', 'dabody'); admView.append(atabs, abody);
  let permOpen = ''; const permDraft = {}; // which dev is open in Permissions, and unsaved power edits
  const ATABS = [['dashboard', 'Dashboard'], ...(may('players') || may('ratings') ? [['accounts', 'Players']] : []), ['players', 'Online'], ...(may('time') ? [['time', 'Play time']] : []), ...(may('matchctl') || may('watchall') ? [['matches', 'Live matches']] : []), ...(may('replays') ? [['replays', 'Replays']] : []), ...(may('moderate') ? [['moderation', 'Moderation']] : []),
    ...(isOwner || may('tuning') ? [['proposals', 'Proposals']] : []), ...(may('botmatch') || may('botadmin') || may('botnames') ? [['bots', 'Bots']] : []), ['requests', 'Requests'], ...(may('maintain') || may('hudall') || may('redeploy') || may('commit') ? [['server', 'Server']] : []), ...(isOwner ? [['permissions', 'Permissions']] : []), ['log', 'Log']];
  let atab = 'dashboard', data = null;
  const esc = (v) => String(v ?? '');
  const tbl = (head, rowsData, empty) => {
    if (!rowsData.length) return $el('div', 'dim', empty);
    const t = document.createElement('table'); const tr = document.createElement('tr');
    for (const h of head) tr.appendChild($el('th', '', h)); t.appendChild(tr);
    for (const r of rowsData) { const row = document.createElement('tr'); for (const c of r) { const td = document.createElement('td'); if (c instanceof Node) td.appendChild(c); else td.textContent = esc(c); row.appendChild(td); } t.appendChild(row); }
    return t;
  };
  const doBan = async (type, id) => {
    const reason = prompt(`Reason for banning ${id}?`, ''); if (reason === null) return;
    const hours = Number(prompt('Hours (0 = permanent)', '0')); if (!Number.isFinite(hours)) return;
    const r = await api('/api/admin/ban', { type, id, hours, reason }); asum.textContent = r.ok ? 'Banned.' : (r.error || 'Failed.'); loadAdmin();
  };
  const paintAdmin = () => {
    atabs.innerHTML = '';
    for (const [id, label] of ATABS) { const b = $el('button', 'dpage' + (id === atab ? ' on' : ''), label); b.dataset.tab = id; b.onclick = () => { atab = id; paintAdmin(); }; atabs.appendChild(b); }
    abody.innerHTML = '';
    if (!data) { abody.appendChild($el('div', 'dim', 'Loading…')); return; }
    if (atab === 'dashboard') {
      const cards = $el('div', 'dcards');
      const up = data.uptime >= 3600 ? `${Math.floor(data.uptime / 3600)} h` : `${Math.max(1, Math.round(data.uptime / 60))} min`;
      for (const [n, l] of [[data.online.length, 'Online'], [data.rooms, 'Live matches'], [(data.bans || []).length, 'Active bans'], [data.edits.skills, 'Skills changed'], [data.edits.maps, 'Maps changed'], [up, 'Uptime'], ['v' + data.version, 'Version']]) { const c = $el('div', 'dcard2'); c.append($el('b', '', String(n)), $el('small', '', l)); cards.appendChild(c); }
      abody.appendChild(cards);
      abody.appendChild($el('h4', '', `Online now (${data.online.length})`));
      abody.appendChild(tbl(['Name', 'Account', 'Room'], data.online.map((o) => [o.name, o.uid || 'guest', `${o.room} (${o.mode})`]), 'Nobody is online.'));
      abody.appendChild($el('h4', '', 'Recent actions'));
      abody.appendChild(tbl(['When', 'What'], data.log.slice().reverse().slice(0, 12).map((e) => [new Date(e.t).toLocaleString(), `${esc(e.who)}: ${esc(e.kind)} ${esc(e.detail)}`]), 'Nothing yet.'));
    } else if (['accounts', 'bots', 'requests', 'server', 'matches', 'time', 'replays', 'proposals', 'log'].includes(atab)) {
      staffTab(atab, abody, { SPELLS, data, token, api, say: (t) => { asum.textContent = t; }, may, owner: powers === null, MAPS, TEAM_MAP_IDS, FFA_MAP_IDS, watch: (rid) => { root.remove(); watch(rid); }, tbl, reload: loadAdmin });
    } else if (atab === 'players') {
      abody.appendChild(tbl(['Name', 'Account', 'IP hash', 'Room', ''], data.online.map((o) => { const w = $el('span'); if (o.uid) { const b = $el('button', 'dsmall', 'Ban account'); b.onclick = () => doBan('user', o.uid); w.appendChild(b); } const b2 = $el('button', 'dsmall', 'Ban IP'); b2.onclick = () => doBan('ip', o.ip); w.appendChild(b2); return [o.name, o.uid || 'guest', o.ip, `${o.room} (${o.mode})`, w]; }), 'Nobody is online right now.'));
    } else if (atab === 'moderation') {
      abody.appendChild($el('h4', '', 'Active bans'));
      abody.appendChild(tbl(['Type', 'Id', 'Until', 'Reason', ''], (data.bans || []).map((b) => { const u = $el('button', 'dsmall', 'Unban'); u.onclick = async () => { await api('/api/admin/unban', { type: b.type, id: b.id }); loadAdmin(); }; return [b.type, b.id, b.until ? new Date(b.until).toLocaleString() : 'permanent', b.reason, u]; }), 'No active bans.'));
      abody.appendChild($el('h4', '', 'Reports and flags'));
      abody.appendChild(tbl(['When', 'What', 'Who', 'Detail', ''], data.log.filter((e) => e.kind === 'report' || e.kind === 'flag').slice().reverse().slice(0, 40).map((e) => { const b = $el('button', 'dsmall', 'Ban'); b.onclick = () => doBan(/^[0-9a-f]{8,}$/.test(String(e.who)) ? 'ip' : 'user', e.who); return [new Date(e.t).toLocaleString(), esc(e.kind) + (e.flag ? ' / ' + esc(e.flag) : ''), esc(e.who), esc(e.reason || e.detail), b]; }), 'No reports or flags.'));
      abody.appendChild($el('h4', '', 'Ban someone'));
      const f = $el('div', 'dacts'); const ty = document.createElement('select'); ty.innerHTML = '<option value="user">Account</option><option value="ip">IP hash</option>';
      const id = $el('input'); id.type = 'text'; id.placeholder = 'account name or IP hash'; const hr = $el('input'); hr.type = 'number'; hr.placeholder = 'hours (0 = permanent)'; hr.style.width = '150px'; const rs = $el('input'); rs.type = 'text'; rs.placeholder = 'reason'; rs.style.flex = '1';
      const go = $el('button', 'dgold', 'Ban'); go.onclick = async () => { const r = await api('/api/admin/ban', { type: ty.value, id: id.value, hours: Number(hr.value) || 0, reason: rs.value }); asum.textContent = r.ok ? 'Banned.' : (r.error || 'Failed.'); loadAdmin(); };
      f.append(ty, id, hr, rs, go); abody.appendChild(f);
    } else if (atab === 'permissions') {
      abody.appendChild($el('h4', '', 'Owner'));
      abody.appendChild($el('div', 'dsummary', (data.owners && data.owners.length) ? `Owner: ${data.owners.join(', ')}. The owner account is shared with MMO Arena.` : 'No owner set.'));
      abody.appendChild($el('h4', '', 'Devs'));
      abody.appendChild($el('div', 'dsummary', 'Click a dev to choose exactly what they may do. Powers marked “off unless you give it” stay off until ticked. Only the owner makes devs. Same idea as MMO Arena.'));
      const devs = data.devs || []; const grantsOf = data.devGrants || {};
      if (!devs.length) abody.appendChild($el('div', 'dim', 'No devs yet.'));
      for (const n of devs) {
        const card = $el('div', 'devperm'); card.style.cssText = 'border:1px solid #3d3352;border-radius:8px;padding:8px 10px;margin:6px 0;background:#15111f';
        const open = permOpen === n;
        const hd = $el('div', 'dacts'); const nm = $el('b', '', n); nm.style.cursor = 'pointer'; nm.onclick = () => { permOpen = open ? '' : n; paintAdmin(); };
        const tk = $el('button', 'dsmall', 'Take dev away'); tk.onclick = async () => { if (!confirm(`Take dev away from ${n}?`)) return; const r = await api('/api/admin/dev', { username: n, on: false }); asum.textContent = r.ok ? `${n} is no longer a dev.` : (r.error || 'Failed.'); if (r.ok) loadAdmin(); };
        hd.append(nm, $el('span', 'dim', open ? '' : `${DEV_POWERS.filter((d) => hasPower(grantsOf[n], d.id)).length} of ${DEV_POWERS.length} powers`), tk); card.appendChild(hd);
        if (open) {
          let g = permDraft[n] || (permDraft[n] = [...(grantsOf[n] || [])]);
          const grid = $el('div'); grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:4px 14px;margin:8px 0';
          for (const d of DEV_POWERS) {
            const l = $el('label', 'chk'); l.style.cssText = 'display:flex;gap:6px;align-items:center;font-size:13px'; l.title = d.hint;
            const i = $el('input'); i.type = 'checkbox'; i.checked = hasPower(g, d.id);
            i.onchange = () => { g = withPower(g, d.id, i.checked); permDraft[n] = g; };
            l.append(i, d.label + (d.on ? '' : ' (off unless you give it)')); grid.appendChild(l);
          }
          const sv = $el('button', 'dgold', 'Save powers'); sv.onclick = async () => { const r = await api('/api/admin/dev', { username: n, powers: g }); asum.textContent = r.ok ? `Saved ${n}'s powers.` : (r.error || 'Failed.'); if (r.ok) { delete permDraft[n]; loadAdmin(); } };
          const dis = $el('button', 'dsmall', 'Discard changes'); dis.onclick = () => { delete permDraft[n]; paintAdmin(); };
          const bar = $el('div', 'dacts'); bar.append(sv, dis); card.append(grid, bar);
        }
        abody.appendChild(card);
      }
      const df = $el('div', 'dacts'); const dn = $el('input'); dn.type = 'text'; dn.placeholder = 'account name'; const dgo = $el('button', 'dgold', 'Make dev');
      dgo.onclick = async () => { const r = await api('/api/admin/dev', { username: dn.value.trim(), on: true }); asum.textContent = r.ok ? `${dn.value.trim()} is now a dev.` : (r.error || 'Failed.'); if (r.ok) loadAdmin(); };
      df.append(dn, dgo); abody.appendChild(df);
      abody.appendChild($el('h4', '', 'Award a title'));
      const f = $el('div', 'dacts'); const nm = $el('input'); nm.type = 'text'; nm.placeholder = 'account name'; const tt = $el('input'); tt.type = 'text'; tt.maxLength = 20; tt.placeholder = 'title (e.g. Founder)'; const ic = $el('input'); ic.type = 'text'; ic.maxLength = 8; ic.placeholder = 'icon'; ic.style.width = '80px'; const co = $el('input'); co.type = 'color'; co.value = '#ffd54a';
      const go = $el('button', 'dgold', 'Award'); go.onclick = async () => { const r = await api('/api/admin/grant', { username: nm.value.trim(), text: tt.value, icon: ic.value, color: co.value }); asum.textContent = r.ok ? 'Awarded.' : (r.error || 'Failed.'); };
      f.append(nm, tt, ic, co, go); abody.appendChild(f);
    }
  };
  const loadAdmin = async () => {
    const r = await api('/api/admin/log');
    if (!r.ok) { asum.textContent = r.error || 'Could not load.'; return; }
    data = r; asum.textContent = `${r.online.length} online · ${r.rooms} matches · v${r.version}`; paintAdmin();
  };
  refresh.onclick = loadAdmin;

  const showTop = (which) => {
    tDev.classList.toggle('on', which === 'dev'); tAdm.classList.toggle('on', which === 'admin');
    devView.style.display = which === 'dev' ? '' : 'none'; admView.style.display = which === 'admin' ? '' : 'none';
    if (which === 'admin') loadAdmin();
  };
  tDev.onclick = () => showTop('dev'); tAdm.onclick = () => showTop('admin');
  if (!document.getElementById('devtourcss')) { const st = document.createElement('style'); st.id = 'devtourcss'; st.textContent = TOUR_CSS + `#devp .dchgbox{position:absolute;right:16px;top:160px;z-index:30;width:min(560px,calc(100% - 32px));max-height:70%;overflow:auto;background:#1b1628;border:1px solid #6b5aa0;border-radius:10px;padding:10px 14px;box-shadow:0 10px 30px rgba(0,0,0,.6)}#devp .dchgrow{display:flex;gap:10px;align-items:center;padding:4px 0;border-top:1px solid #2f2745;font-size:13px}#devp .dchgwhat{flex:1}#devp .dchgval{opacity:.75;font-size:12px}#devp .dfold{cursor:pointer;user-select:none}#devp .dacts{align-items:center}#devp .dabody .dsummary{margin:4px 0 10px}`; document.head.appendChild(st); }
  const tourHooks = { showView: (v) => showTop(v), tools: () => sTools.click(), hasTab: (id) => ATABS.some(([x]) => x === id), tab: (id) => { if (atab !== id && ATABS.some(([x]) => x === id)) { atab = id; paintAdmin(); } } };
  tourBtn.onclick = () => {
    const menu = $el('div', 'dtourmenu'); menu.style.cssText = 'position:absolute;right:50px;top:40px;z-index:60;background:#1b1628;border:1px solid #6b5aa0;border-radius:8px;padding:6px;display:flex;flex-direction:column;gap:4px';
    for (const [id, t] of Object.entries(TOURS)) { const b = $el('button', 'dsmall', `${t.name}: ${t.blurb}`); b.style.textAlign = 'left'; b.onclick = () => { menu.remove(); if (id !== 'tools') sEdit.click(); runTour(id, tourHooks, root); }; menu.appendChild(b); }
    card.appendChild(menu); setTimeout(() => addEventListener('click', () => menu.remove(), { once: true }), 0);
  };
  root.addEventListener('mousedown', (e) => { if (e.target === root) root.remove(); });
  { const obs = new MutationObserver(() => { if (!root.isConnected) { applyKnightAnim(saved.anim); obs.disconnect(); } }); obs.observe(document.body, { childList: true }); } // unsaved animation tests do not stay on after the panel closes
  addEventListener('keydown', function esc2(e) { if (e.code === 'Escape' && document.getElementById('devp')) { root.remove(); } if (!document.getElementById('devp')) removeEventListener('keydown', esc2); });
  document.body.appendChild(root);
  paint(); showTop(tab === 'admin' ? 'admin' : 'dev');
  if (!tourSeen('dev') && tab !== 'admin') setTimeout(() => { if (root.isConnected) runTour('dev', tourHooks, root); }, 400);
  else if (!tourSeen('admin') && tab === 'admin') setTimeout(() => { if (root.isConnected) runTour('admin', tourHooks, root); }, 900);
}
