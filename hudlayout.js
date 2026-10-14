// HUD editor (the same behaviour as MMO Arena's): every part of the in-game HUD can be dragged, resized by its corners, snapped to a grid /
// to other parts / to the screen edges (with guide lines), nudged with the arrow keys, restyled (opacity, size, text size, colour, background,
// border), hidden, put in front of or behind another part, reset and undone. The HUD shows sample data while editing.
// Saved in this browser, and on the account for signed-in players. Staff with the "HUD default for everyone" power can publish the layout.
const KEY = 'aimarena.hudlayout.v1';
const GRID_KEY = 'aimarena.hudgrid.v1';
/** [id, label, flags]: box = the width can be stretched; fixed = cannot be moved (the crosshair must stay where the shots go). */
export const HUD_ITEMS = [
  ['topbar', 'Score and timer'], ['roster', 'Players', { box: 1 }], ['killfeed', 'Kill feed', { box: 1 }], ['status', 'Status effects', { box: 1 }],
  ['bl', 'Health'], ['ammo', 'Ammo'], ['spells', 'Skill bar'], ['ping', 'Ping and fps'], ['rangestats', 'Practice stats', { box: 1 }],
  ['banner', 'Round banner'], ['sb', 'Scoreboard', { box: 1 }], ['toast', 'Messages'], ['crosshair', 'Crosshair', { fixed: 1 }],
  ['viewmodel', 'Gun and hands'],
];
const FLAGS = Object.fromEntries(HUD_ITEMS.map(([id, , f]) => [id, f || {}]));
const LABEL = Object.fromEntries(HUD_ITEMS.map(([id, l]) => [id, l]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const HEX = /^#[0-9a-f]{6}$/i;
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? clamp(n, lo, hi) : d; };

/** One part's settings, cleaned: only what differs from the built-in look is kept. */
function norm(o) {
  o = o && typeof o === 'object' ? o : {};
  const r = {};
  const dx = Math.round(num(o.dx, -3000, 3000, 0)), dy = Math.round(num(o.dy, -3000, 3000, 0));
  if (dx || dy) { r.dx = dx; r.dy = dy; }
  const s = num(o.s, 0.4, 3, 1); if (s !== 1) r.s = Math.round(s * 100) / 100;
  if (o.hide) r.hide = true;
  const op = num(o.op, 0.1, 1, 1); if (op !== 1) r.op = Math.round(op * 100) / 100;
  const fs = num(o.fs, 0.5, 2.5, 1); if (fs !== 1) r.fs = Math.round(fs * 100) / 100;
  const w = Number(o.w) > 0 ? Math.round(num(o.w, 60, 1200, 0)) : 0; if (w) r.w = w;
  const z = Math.round(num(o.z, -20, 20, 0)); if (z) r.z = z;
  if (HEX.test(o.col || '')) r.col = o.col.toLowerCase();
  if (HEX.test(o.bg || '')) { r.bg = o.bg.toLowerCase(); r.bga = Math.round(num(o.bga, 0, 1, 0.8) * 100) / 100; }
  if (HEX.test(o.bd || '')) { r.bd = o.bd.toLowerCase(); r.bdw = Math.round(num(o.bdw, 0, 8, 1)); }
  return r;
}
const cleanMap = (m) => { const out = {}; if (m && typeof m === 'object') for (const [id] of HUD_ITEMS) if (id in m) out[id] = norm(m[id]); return out; };

let layout = {};   // what this player changed (an entry, even an empty one, overrides the default for that part)
let def = {};      // the default staff published for everyone
let hadOwn = false;
try { const raw = localStorage.getItem(KEY); layout = cleanMap(JSON.parse(raw || '{}')); hadOwn = Object.keys(layout).length > 0; } catch { layout = {}; }
let grid = { show: false, snap: true, size: 16, elems: true };
try { grid = { ...grid, ...(JSON.parse(localStorage.getItem(GRID_KEY) || '{}') || {}) }; } catch { /* defaults */ }
const saveGrid = () => { try { localStorage.setItem(GRID_KEY, JSON.stringify(grid)); } catch { /* ignore */ } };

const eff = (id) => (id in layout ? layout[id] : def[id] || {});
const isOwn = (id) => id in layout;
const get = (id) => ({ dx: 0, dy: 0, s: 1, op: 1, fs: 1, w: 0, z: 0, hide: false, bga: 0.8, bdw: 1, ...eff(id) });

// ------------------------------------------------------------------ server: default for everyone, and the player's own copy
let bound = { token: () => '', account: () => null, onStyle: () => {}, openPlates: null };
/** main.js hands over what the editor needs from the game: the sign-in, how to apply a synced look, and the nameplate screen. */
export function hudBind(b) { bound = { ...bound, ...b }; }
let pushTimer = 0;
function push() {
  if (!bound.token()) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    let style = null; try { style = JSON.parse(localStorage.getItem('aimarena.hudstyle') || 'null'); } catch { style = null; }
    fetch('/api/hudmine', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + bound.token() }, body: JSON.stringify({ layout: layout, style }) }).catch(() => {});
  }, 900);
}
/** Public so the "Numbers and bars" screen can ask for its look to be synced too. */
export const hudSyncSoon = push;
/** After sign-in: take the account's saved HUD (or send this browser's up the first time). */
let pulledFor = '';
export async function hudPull() {
  const tk = bound.token();
  if (!tk || tk === pulledFor) return;
  pulledFor = tk;
  try {
    const j = await (await fetch('/api/hudmine', { headers: { Authorization: 'Bearer ' + tk }, cache: 'no-store' })).json();
    if (!j || !j.ok) return;
    if (j.has) {
      layout = cleanMap(j.layout || {}); hadOwn = Object.keys(layout).length > 0;
      try { localStorage.setItem(KEY, JSON.stringify(layout)); } catch { /* ignore */ }
      if (j.style && typeof j.style === 'object') { try { localStorage.setItem('aimarena.hudstyle', JSON.stringify(j.style)); } catch { /* ignore */ } bound.onStyle(j.style); }
      applyHudLayout();
    } else if (hadOwn || localStorage.getItem('aimarena.hudstyle')) push();
  } catch { /* offline: keep what this browser has */ }
}
/** The layout staff published for everyone: parts the player never touched follow it. */
export function setHudDefault(d) { def = cleanMap(d); if (editing) refreshAll(); }
const canPublish = () => { const a = bound.account(); return !!a && (a.owner || (Array.isArray(a.powers) && a.powers.includes('hudall'))); };

const persist = () => { hadOwn = Object.keys(layout).length > 0; try { localStorage.setItem(KEY, JSON.stringify(layout)); } catch { /* ignore */ } push(); };

// ------------------------------------------------------------------ styles of the editor
const css = document.createElement('style');
css.textContent = `
.hl-hide { display:none !important; }
.hl-force { display:block !important; }
.hl-col, .hl-col :not(i) { color:var(--hl-col) !important; }
#banner.hl-item { left:50%; right:auto; transform:translateX(-50%); width:max-content; max-width:92vw; }
body.hl-edit #hud { z-index:60; }
body.hl-edit #hs { z-index:140; }
body.hl-edit .hl-item { pointer-events:auto !important; outline:2px dashed rgba(226,184,74,.7); cursor:move; min-width:60px; min-height:26px; touch-action:none; user-select:none; }
body.hl-edit .hl-item.hl-fixed { cursor:default; }
body.hl-edit .hl-item.hl-sel { outline:2px solid #ffd24a; box-shadow:0 0 14px rgba(255,210,74,.5); }
body.hl-edit .hl-item::before { content:attr(data-label); position:absolute; top:-18px; left:0; font:700 10px system-ui,sans-serif; letter-spacing:.08em; text-transform:uppercase; color:#ffd24a; text-shadow:0 1px 3px #000; white-space:nowrap; pointer-events:none; }
body.hl-edit .hl-item.hl-own::before { content:attr(data-label) ' \\25CF'; }
body.hl-edit #rangestats { display:flex !important; }
body.hl-edit .hl-hide { display:block !important; opacity:.3 !important; }
body.hl-edit #hdr { display:none !important; }
#viewmodel { position:fixed; left:calc(50% + 7vh); top:calc(50% + 16.5vh); width:250px; height:220px; display:none; align-items:center; justify-content:center; color:#ffd24a; font:700 12px system-ui,sans-serif; background:rgba(255,210,74,.07); }
body.hl-edit #viewmodel { display:flex; }
#hl-bar, #hl-pop { position:fixed; z-index:90; padding:10px 12px; border:2px solid #6b5a35; border-radius:12px; background:linear-gradient(180deg,rgba(34,30,26,.96),rgba(16,14,12,.96)); box-shadow:0 10px 40px rgba(0,0,0,.7); color:#e9dcc0; font:13px system-ui,sans-serif; display:flex; flex-direction:column; gap:8px; }
#hl-bar { right:12px; top:12px; width:262px; max-height:calc(100vh - 24px); overflow:auto; }
#hl-pop { width:264px; max-height:calc(100vh - 16px); overflow:auto; } #hl-pop.hl-off, #hl-bar.hl-off { display:none; }
#hl-bar b, #hl-pop b { color:#e9c872; font-size:14px; } #hl-bar small, #hl-pop small { color:#a99d82; }
#hl-bar .hl-row, #hl-pop .hl-row { display:flex; gap:6px; flex-wrap:wrap; align-items:center; } .hl-head { display:flex; justify-content:space-between; align-items:center; gap:8px; }
#hl-bar .hl-saved { color:#7ddc8c; font-size:12px; opacity:0; transition:opacity .3s; } #hl-bar .hl-saved.on { opacity:1; }
#hl-bar .hl-list { display:flex; flex-wrap:wrap; gap:4px; } #hl-bar summary { cursor:pointer; color:#cfc6b2; margin-bottom:6px; }
#hl-bar details > .hl-row, #hl-bar details > label { margin-bottom:6px; } #hl-bar details label { display:flex; gap:6px; align-items:center; }
#hl-bar button, #hl-pop button { padding:5px 9px; border-radius:8px; border:1px solid #6b5a35; background:#1d1b20; color:#e9dcc0; cursor:pointer; font:inherit; }
#hl-bar button:hover:not(:disabled), #hl-pop button:hover:not(:disabled) { border-color:#e2b84a; } #hl-bar button:disabled, #hl-pop button:disabled { opacity:.4; cursor:default; }
#hl-bar button.on { color:#2b1d03; background:linear-gradient(180deg,#f6d374,#d3a232); border-color:#fff0b8; }
#hl-bar .hl-go { font-weight:800; color:#2b1d03; background:linear-gradient(180deg,#f6d374,#d3a232); border-color:#fff0b8; }
#hl-bar .hl-owner { border-top:1px solid #4a3f28; padding-top:8px; display:flex; flex-direction:column; gap:6px; }
#hl-bar select, #hl-pop select, #hl-pop input[type=number] { background:#1d1b20; color:#e9dcc0; border:1px solid #6b5a35; border-radius:6px; padding:3px 4px; font:inherit; }
#hl-pop label { display:flex; align-items:center; gap:6px; justify-content:space-between; } #hl-pop input[type=range] { flex:1; min-width:0; } #hl-pop input[type=color] { width:36px; height:24px; padding:0; border:1px solid #6b5a35; background:none; }
#hl-pop .hl-v { width:38px; text-align:right; color:#a99d82; font-size:11px; }
#hl-grid { position:fixed; inset:0; z-index:55; pointer-events:none; background-image:linear-gradient(rgba(255,255,255,.07) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.07) 1px,transparent 1px); background-size:var(--g,16px) var(--g,16px); }
#hl-guides div { position:fixed; z-index:85; pointer-events:none; background:#ff4fd8; box-shadow:0 0 6px #ff4fd8; }
.hl-hd { position:fixed; z-index:88; width:12px; height:12px; margin:-6px 0 0 -6px; background:#ffd24a; border:2px solid #2b1d03; border-radius:3px; touch-action:none; }
.hl-hd[data-c=tl], .hl-hd[data-c=br] { cursor:nwse-resize; } .hl-hd[data-c=tr], .hl-hd[data-c=bl] { cursor:nesw-resize; }
`;
document.head.appendChild(css);

// ------------------------------------------------------------------ applying a layout to the page
const hexRgba = (h, a) => { const n = parseInt(h.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
/** The first-person gun and hands live in the 3D scene, so the editor shows a stand-in box: its move and size become the gun's offset and scale (see hudViewmodel). */
function ensureVm() {
  let el = document.getElementById('viewmodel');
  const hud = document.getElementById('hud');
  if (!el && hud) { el = document.createElement('div'); el.id = 'viewmodel'; el.innerHTML = '<span>&#128299; gun and hands</span>'; hud.appendChild(el); }
  return el;
}
/** { dx, dy, s, hide } in screen pixels / factor: main.js turns it into the viewmodel's placement every frame. */
export function hudViewmodel() { const o = get('viewmodel'); return { dx: o.dx, dy: o.dy, s: o.s, hide: !!o.hide }; }
function applyOne(id) {
  const el = id === 'viewmodel' ? ensureVm() : document.getElementById(id);
  if (!el) return;
  const o = get(id), e = eff(id);
  el.classList.add('hl-item');
  el.classList.toggle('hl-fixed', !!FLAGS[id].fixed);
  el.classList.toggle('hl-own', isOwn(id));
  el.style.translate = !FLAGS[id].fixed && (o.dx || o.dy) ? `${o.dx}px ${o.dy}px` : '';
  el.style.scale = o.s !== 1 ? String(o.s) : '';
  el.style.opacity = o.op !== 1 ? String(o.op) : '';
  el.style.zoom = o.fs !== 1 ? String(o.fs) : '';
  el.style.zIndex = o.z ? String(o.z) : '';
  el.style.width = FLAGS[id].box && o.w ? `${o.w}px` : '';
  el.classList.toggle('hl-col', !!e.col);
  if (e.col) el.style.setProperty('--hl-col', e.col); else el.style.removeProperty('--hl-col');
  el.style.background = e.bg ? hexRgba(e.bg, o.bga) : '';
  el.style.border = e.bd ? `${o.bdw}px solid ${e.bd}` : '';
  el.classList.toggle('hl-hide', !!o.hide);
}
/** Apply the saved layout to the HUD parts (call once at start, and after changes). */
export function applyHudLayout() { for (const [id] of HUD_ITEMS) applyOne(id); }

// ------------------------------------------------------------------ sample data while editing
const SAMPLE = {
  roster: `<div class="r"><span class="nm" style="color:#6fa3ff">You (you)</span><span class="bar"><i style="width:100%;background:#4ade80"></i></span></div><div class="r"><span class="nm" style="color:#6fa3ff">Teammate</span><span class="bar"><i style="width:60%;background:#4ade80"></i></span></div><hr><div class="r"><span class="nm" style="color:#ff7a62">Rival One</span><span class="bar"><i style="width:80%;background:#ff5436"></i></span></div><div class="r dead"><span class="nm" style="color:#ff7a62">Rival Two</span><span class="bar"><i style="width:0%;background:#ff5436"></i></span></div>`,
  killfeed: `<div><span style="color:#6fa3ff">You</span> &#127919; <span style="color:#ff7a62">Rival One</span></div><div><span style="color:#ff7a62">Rival Two</span> &#10140; <span style="color:#6fa3ff">Teammate</span></div>`,
  status: `<span style="color:#ffd24a">SHIELDED</span><span style="color:#6fc3ff">SLOWED</span>`,
  rangestats: `<b>PRACTICE RANGE</b><span>Shots 42</span><span>Hits 31</span><span>Accuracy 74%</span><span>Headshots 9</span><span>Kills 5</span>`,
  banner: `ROUND WON<small>NEXT ROUND SOON</small>`,
  sb: `<div style="color:#e9dcc0;font:14px system-ui">SCOREBOARD<br>You &middot; 12 kills &middot; 3 deaths<br>Teammate &middot; 8 kills &middot; 5 deaths<br>Rival One &middot; 7 kills &middot; 9 deaths</div>`,
  ping: '60 fps · 24 ms',
};
function demoOn() {
  const undo = [];
  const fill = (id, html) => { const el = document.getElementById(id); if (!el || el.innerHTML.trim()) return; el.innerHTML = html; undo.push(() => { el.innerHTML = ''; }); };
  for (const id of Object.keys(SAMPLE)) fill(id, SAMPLE[id]);
  const tz = document.getElementById('toast');
  if (tz) { const t = tz.textContent, was = tz.classList.contains('hidden'); tz.textContent = 'Sample message: a toast or a chat line'; tz.classList.remove('hidden'); undo.push(() => { tz.textContent = t; tz.classList.toggle('hidden', was); }); }
  const sp = document.getElementById('spells');
  if (sp && !sp.children.length) {
    sp.innerHTML = ['Q', 'E', 'F', 'C'].map((k, i) => `<div class="spell${i === 0 ? ' ready' : ''}"><div class="rdy">READY</div><div class="key">${k}</div><div class="ic">${['⚡', '\u{1F6E1}', '\u{1F300}', '\u{1F4A5}'][i]}</div><div class="nm">Skill ${i + 1}</div><div class="cdo"${i ? ' style="height:50%"' : ''}></div><div class="cdt">${i ? i + 2 : ''}</div></div>`).join('');
    undo.push(() => { sp.innerHTML = ''; });
  }
  const dn = document.getElementById('dmgnums');
  if (dn && !dn.children.length) {
    dn.innerHTML = '<div class="dmgnum" style="left:44%;top:40%">34</div><div class="dmgnum head" style="left:56%;top:34%">120</div><div class="dmgnum" style="left:50%;top:46%">34</div>';
    undo.push(() => { dn.innerHTML = ''; });
  }
  for (const id of ['sb', 'banner']) { const el = document.getElementById(id); if (el) { el.classList.add('hl-force'); undo.push(() => el.classList.remove('hl-force')); } }
  const sb = document.getElementById('sb'); if (sb) { const was = sb.classList.contains('hidden'); sb.classList.remove('hidden'); undo.push(() => sb.classList.toggle('hidden', was)); }
  const tb = document.getElementById('toast'); if (tb) { tb.classList.add('hl-force'); undo.push(() => tb.classList.remove('hl-force')); }
  return () => { for (const f of undo.reverse()) f(); };
}

// ------------------------------------------------------------------ the editor
let editing = false, refreshAll = () => {};
/** Open the editor: the menu steps aside, the HUD shows sample data with its parts draggable. `done` is called when closed. */
export function editHudLayout(done) {
  if (editing) return;
  editing = true;
  const menu = document.getElementById('menu'), hud = document.getElementById('hud');
  const hudWasHidden = hud.classList.contains('hidden');
  menu.style.display = 'none';
  hud.classList.remove('hidden');
  document.body.classList.add('hl-edit');
  const endDemo = demoOn();
  for (const [id, label] of HUD_ITEMS) { const el = document.getElementById(id); if (el) el.dataset.label = label; }
  applyHudLayout();
  let sel = null;
  let undoS = [], redoS = [], lastSnap = JSON.stringify(layout);
  const bar = document.createElement('div'); bar.id = 'hl-bar';
  const pop = document.createElement('div'); pop.id = 'hl-pop';
  const gridEl = document.createElement('div'); gridEl.id = 'hl-grid';
  const guides = document.createElement('div'); guides.id = 'hl-guides';
  const handles = ['tl', 'tr', 'bl', 'br'].map((c) => { const h = document.createElement('div'); h.className = 'hl-hd'; h.dataset.c = c; h.style.display = 'none'; return h; });
  document.body.append(gridEl, guides, ...handles, bar, pop);
  const mk = (tag, parent, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; };
  const btn = (parent, text, fn, cls, title) => { const b = mk('button', parent, text, cls); b.onclick = fn; if (title) b.title = title; return b; };
  let savedTimer = 0, savedEl = null;
  const flash = (t = 'Saved') => { if (!savedEl) return; savedEl.textContent = '✓ ' + t; savedEl.classList.add('on'); clearTimeout(savedTimer); savedTimer = setTimeout(() => savedEl && savedEl.classList.remove('on'), 2200); };
  const itemEl = (id) => document.getElementById(id);
  const visible = (id) => { const el = itemEl(id); return !!el && !get(id).hide && el.getBoundingClientRect().width > 0; };

  // ---- history and saving
  const commit = () => {
    const now = JSON.stringify(layout);
    if (now === lastSnap) return;
    undoS.push(lastSnap); if (undoS.length > 80) undoS.shift();
    redoS = []; lastSnap = now; persist(); paintBar(); flash();
  };
  const restore = (snap) => { layout = cleanMap(JSON.parse(snap)); lastSnap = snap; persist(); applyHudLayout(); refreshAll(); flash('Saved'); };
  const undo = () => { if (!undoS.length) return; redoS.push(lastSnap); restore(undoS.pop()); };
  const redo = () => { if (!redoS.length) return; undoS.push(lastSnap); restore(redoS.pop()); };
  /** Change one part (merged with what it already has), apply at once. The caller commits when the gesture ends. */
  const set = (id, patch) => { layout[id] = norm({ ...get(id), ...eff(id), ...patch }); if (!Object.keys(layout[id]).length && !(id in def)) delete layout[id]; applyOne(id); placeHandles(); };

  // ---- the corner panel
  const paintBar = () => {
    bar.innerHTML = '';
    const head = mk('div', bar, '', 'hl-head'); mk('b', head, 'Edit HUD'); savedEl = mk('span', head, '', 'hl-saved');
    const r1 = mk('div', bar, '', 'hl-row');
    btn(r1, 'Reset all', () => {
      const had = Object.keys(layout).length;
      layout = {}; if (Object.keys(def).length) for (const [id] of HUD_ITEMS) layout[id] = {}; // back to the built-in places, not the default
      if (!had && !Object.keys(def).length) return; applyHudLayout(); commit(); refreshAll();
    }, '', Object.keys(def).length ? 'Every part back to the built-in look and place' : 'Every part back to the built-in look and place');
    btn(r1, 'Undo', undo, '', 'Ctrl+Z').disabled = !undoS.length;
    btn(r1, 'Redo', redo, '', 'Ctrl+Shift+Z').disabled = !redoS.length;
    btn(r1, 'Done (Esc)', close, 'hl-go', 'Leave the editor (changes are saved as you make them)');
    mk('small', bar, 'Drag a part to move it, drag a corner to resize (Shift on a corner: stretch the width of lists), scroll to scale, arrow keys nudge (Shift: a grid step), Alt while dragging: no snapping, double-click: natural size.');
    const list = mk('div', bar, '', 'hl-list');
    for (const [id, label] of HUD_ITEMS) btn(list, label + (isOwn(id) ? ' ●' : '') + (get(id).hide ? ' (hidden)' : ''), () => select(id === sel ? null : id), id === sel ? 'on' : '', isOwn(id) ? 'Changed from the default' : '');
    if (Object.keys(def).length) {
      const r = mk('div', bar, '', 'hl-row');
      btn(r, 'Use the default', () => { if (!Object.keys(layout).length) return flash('Already the default'); layout = {}; applyHudLayout(); commit(); refreshAll(); }, '', 'Drop all your changes: follow the HUD the staff made for everyone');
      mk('small', r, 'Parts marked ● are your own; the rest follow the default.');
    }
    const more = mk('details', bar); mk('summary', more, 'Grid, snapping, nameplates');
    const chk = (text, key) => { const l = mk('label', more); const c = mk('input', l); c.type = 'checkbox'; c.checked = !!grid[key]; c.onchange = () => { grid[key] = c.checked; saveGrid(); paintGrid(); }; l.append(' ' + text); };
    chk('Show grid', 'show'); chk('Snap to grid and centre', 'snap'); chk('Snap to other parts and screen edges', 'elems');
    const gl = mk('label', more, 'Grid size '); const gs = mk('select', gl); for (const n of [8, 16, 24, 32, 48]) gs.append(new Option(n + ' px', String(n))); gs.value = String(grid.size);
    gs.onchange = () => { grid.size = Number(gs.value); saveGrid(); paintGrid(); };
    const pr = mk('div', more, '', 'hl-row');
    btn(pr, 'Edit nameplates…', () => { if (bound.openPlates) bound.openPlates(); }, '', 'Width, height, colours, text and numbers of the nameplates and health bars over heads');
    if (canPublish()) {
      const ow = mk('div', bar, '', 'hl-owner'); mk('b', ow, 'Default HUD for everyone');
      const rr = mk('div', ow, '', 'hl-row');
      btn(rr, 'Publish my HUD as the default', async () => {
        const out = {}; for (const [id] of HUD_ITEMS) { const e = eff(id); if (Object.keys(e).length) out[id] = e; }
        const x = await adminHud(Object.keys(out).length ? out : null);
        if (x.ok) { def = cleanMap(x.layout || {}); flash('Published'); } else flash(x.error || 'Could not publish'); refreshAll();
      }, 'hl-go', 'Players who never moved a part follow this layout');
      btn(rr, 'Remove the default', async () => { const x = await adminHud(null); if (x.ok) { def = {}; flash('Default removed'); } else flash(x.error || 'Failed'); refreshAll(); });
      mk('small', ow, Object.keys(def).length ? `A default is set: ${Object.keys(def).length} part(s).` : 'No default is set.');
    }
  };
  const adminHud = async (l) => { try { return await (await fetch('/api/admin/hudlayout', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + bound.token() }, body: JSON.stringify({ layout: l }) })).json(); } catch { return { ok: false, error: 'Offline' }; } };

  // ---- the popup of the selected part
  const paintPop = () => {
    pop.innerHTML = '';
    pop.classList.toggle('hl-off', !sel);
    if (!sel) return;
    const o = get(sel), e = eff(sel), fl = FLAGS[sel];
    const head = mk('div', pop, '', 'hl-head'); mk('b', head, LABEL[sel]); btn(head, '✕', () => select(null), '', 'Close this popup');
    mk('small', pop, isOwn(sel) ? 'Your own settings' : Object.keys(def).length && sel in def ? 'Following the default' : 'Built-in look');
    const slider = (label, min, max, step, val, key, fmt, off) => {
      const l = mk('label', pop, label); const r = mk('input', l); r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = val;
      const v = mk('span', l, fmt(val), 'hl-v');
      r.oninput = () => { v.textContent = fmt(Number(r.value)); set(sel, { [key]: off !== undefined && Number(r.value) === off ? 0 : Number(r.value) }); };
      r.onchange = () => { commit(); paintPop(); };
    };
    slider('Opacity', 0.1, 1, 0.05, o.op, 'op', (v) => Math.round(v * 100) + '%');
    slider('Size', 0.4, 3, 0.05, o.s, 's', (v) => v.toFixed(2) + 'x');
    if (!fl.fixed) slider('Text size', 0.5, 2.5, 0.05, o.fs, 'fs', (v) => v.toFixed(2) + 'x');
    if (fl.box) slider('Width', 60, 900, 10, o.w || Math.round((itemEl(sel)?.getBoundingClientRect().width || 200) / o.s), 'w', (v) => v + 'px');
    const colour = (label, val, fallback, onIn, onClear) => {
      const l = mk('label', pop, label); const w = mk('span', l, '', 'hl-row'); const c = mk('input', w); c.type = 'color'; c.value = val || fallback;
      c.oninput = () => onIn(c.value); c.onchange = () => { commit(); paintPop(); };
      const x = btn(w, 'None', () => { onClear(); commit(); paintPop(); }); x.disabled = !val; return w;
    };
    if (!fl.fixed) {
      colour('Text colour', e.col, '#e9dcc0', (v) => set(sel, { col: v }), () => set(sel, { col: '' }));
      colour('Background', e.bg, '#14100a', (v) => set(sel, { bg: v }), () => set(sel, { bg: '' }));
      if (e.bg) slider('Background opacity', 0, 1, 0.05, o.bga, 'bga', (v) => Math.round(v * 100) + '%');
      colour('Border', e.bd, '#e2b84a', (v) => set(sel, { bd: v, bdw: get(sel).bdw || 1 }), () => set(sel, { bd: '' }));
      if (e.bd) slider('Border width', 0, 8, 1, o.bdw, 'bdw', (v) => v + 'px');
    }
    const r1 = mk('div', pop, '', 'hl-row');
    btn(r1, o.hide ? 'Show this' : 'Hide this', () => { set(sel, { hide: !get(sel).hide }); commit(); paintPop(); paintBar(); });
    btn(r1, 'Bring forward', () => { set(sel, { z: get(sel).z + 1 }); commit(); paintPop(); }, '', 'Draw this part above the others');
    btn(r1, 'Send back', () => { set(sel, { z: get(sel).z - 1 }); commit(); paintPop(); }, '', 'Draw this part below the others');
    const r2 = mk('div', pop, '', 'hl-row');
    const rb = btn(r2, Object.keys(def).length ? 'Reset to default' : 'Reset this', () => {
      if (Object.keys(def).length && sel in def) delete layout[sel]; else if (Object.keys(def).length) layout[sel] = {}; else delete layout[sel];
      applyOne(sel); commit(); paintPop(); paintBar(); placeHandles();
    }, '', 'Put this part back');
    if (Object.keys(def).length && sel in def) btn(r2, 'Reset to built-in', () => { layout[sel] = {}; applyOne(sel); commit(); paintPop(); paintBar(); placeHandles(); });
    rb.disabled = !isOwn(sel);
    placePop();
  };
  /** The popup sits beside the picked part (below it, or above when there is no room), kept inside the screen and out of the corner panel. */
  const placePop = () => {
    if (!sel) return;
    const el = itemEl(sel); if (!el) return;
    const r = el.getBoundingClientRect(), w = pop.offsetWidth || 264, h = pop.offsetHeight || 200;
    let x = r.left + r.width / 2 - w / 2, y = r.bottom + 12;
    if (y + h > innerHeight - 8) y = r.top - h - 12;
    if (y < 8) y = clamp(r.top + 8, 8, Math.max(8, innerHeight - h - 8));
    const bx = bar.getBoundingClientRect().left;
    if (x + w > bx - 8 && y < bar.getBoundingClientRect().bottom) x = bx - w - 8;
    pop.style.left = clamp(x, 8, Math.max(8, innerWidth - w - 8)) + 'px'; pop.style.top = clamp(y, 8, Math.max(8, innerHeight - h - 8)) + 'px';
  };
  function select(id) {
    sel = id;
    for (const [i] of HUD_ITEMS) itemEl(i)?.classList.toggle('hl-sel', i === sel);
    paintPop(); paintBar(); placeHandles();
  }
  refreshAll = () => { applyHudLayout(); if (bar.isConnected) { paintBar(); paintPop(); placeHandles(); } };
  const paintGrid = () => { gridEl.style.setProperty('--g', grid.size + 'px'); gridEl.style.display = grid.show ? '' : 'none'; };

  // ---- resize handles of the selected part
  let lastRect = '';
  function placeHandles() {
    const el = sel && itemEl(sel);
    const ok = el && !FLAGS[sel].fixed || (el && sel === 'crosshair');
    for (const h of handles) h.style.display = ok && !get(sel).hide ? '' : 'none';
    if (!ok) return;
    const r = el.getBoundingClientRect();
    const pos = { tl: [r.left, r.top], tr: [r.right, r.top], bl: [r.left, r.bottom], br: [r.right, r.bottom] };
    for (const h of handles) { const [x, y] = pos[h.dataset.c]; h.style.left = x + 'px'; h.style.top = y + 'px'; }
    lastRect = [r.left, r.top, r.width, r.height].map(Math.round).join();
  }
  let raf = 0;
  const loop = () => { raf = requestAnimationFrame(loop); const el = sel && itemEl(sel); if (el) { const r = el.getBoundingClientRect(); const k = [r.left, r.top, r.width, r.height].map(Math.round).join(); if (k !== lastRect) { placeHandles(); placePop(); } } };
  raf = requestAnimationFrame(loop);

  // ---- snapping with guide lines
  const showGuide = (axis, pos) => {
    const g = document.createElement('div');
    if (axis === 'x') Object.assign(g.style, { left: pos + 'px', top: '0', width: '1px', height: '100vh' });
    else Object.assign(g.style, { top: pos + 'px', left: '0', height: '1px', width: '100vw' });
    guides.appendChild(g);
  };
  const clearGuides = () => { guides.innerHTML = ''; };
  function snapMove(id) {
    clearGuides();
    const el = itemEl(id); if (!el) return;
    const r = el.getBoundingClientRect(), W = innerWidth, H = innerHeight, T = 8;
    const xt = [], yt = [];
    if (grid.elems) {
      xt.push(0, W / 2, W); yt.push(0, H / 2, H);
      for (const [oid] of HUD_ITEMS) { if (oid === id || !visible(oid)) continue; const q = itemEl(oid).getBoundingClientRect(); xt.push(q.left, q.left + q.width / 2, q.right); yt.push(q.top, q.top + q.height / 2, q.bottom); }
    }
    const best = (mine, targets, gridOn) => {
      let b = null;
      for (const m of mine) for (const t of targets) { const d = t - m; if (Math.abs(d) <= T && (!b || Math.abs(d) < Math.abs(b.d))) b = { d, line: t }; }
      if (gridOn) for (const m of [mine[0], mine[2]]) { const d = Math.round(m / grid.size) * grid.size - m; if (Math.abs(d) <= T && (!b || Math.abs(d) < Math.abs(b.d))) b = { d, line: null }; }
      return b;
    };
    const bx = best([r.left, r.left + r.width / 2, r.right], xt, grid.snap), by = best([r.top, r.top + r.height / 2, r.bottom], yt, grid.snap);
    const o = get(id);
    if (bx || by) set(id, { dx: o.dx + (bx ? bx.d : 0), dy: o.dy + (by ? by.d : 0) });
    if (bx && bx.line !== null) showGuide('x', bx.line);
    if (by && by.line !== null) showGuide('y', by.line);
  }
  /** Keep a part fully on screen by nudging it back (never left unreachable). */
  function fit(id) {
    const el = itemEl(id); if (!el || FLAGS[id].fixed) return;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height || get(id).hide) return;
    const M = 6; let nx = 0, ny = 0;
    if (r.left < M) nx = M - r.left; else if (r.right > innerWidth - M) nx = innerWidth - M - r.right;
    if (r.top < M) ny = M - r.top; else if (r.bottom > innerHeight - M) ny = innerHeight - M - r.bottom;
    if (nx || ny) { const o = get(id); set(id, { dx: o.dx + nx, dy: o.dy + ny }); }
  }

  // ---- pointer: drag, resize
  let drag = null, size = null;
  const down = (e) => {
    if (e.target.closest && e.target.closest('#hl-bar, #hl-pop')) return;
    if (e.target.closest && e.target.closest('#hs')) return;
    const h = e.target.closest ? e.target.closest('.hl-hd') : null;
    if (h && sel) {
      const el = itemEl(sel), r = el.getBoundingClientRect(), o = get(sel), c = h.dataset.c;
      const px = c.includes('l') ? r.right : r.left, py = c.includes('t') ? r.bottom : r.top; // the opposite corner stays put
      size = { id: sel, px, py, cx0: c.includes('l') ? r.left : r.right, cy0: c.includes('t') ? r.top : r.bottom, s0: o.s, dx0: o.dx, dy0: o.dy, ccx: r.left + r.width / 2, ccy: r.top + r.height / 2, w0: o.w || r.width / o.s, sx: e.clientX };
      e.preventDefault(); return;
    }
    const el = e.target.closest ? e.target.closest('.hl-item') : null;
    if (!el) { if (sel) select(null); return; }
    if (sel !== el.id) select(el.id);
    if (FLAGS[el.id].fixed) { e.preventDefault(); return; }
    const o = get(el.id);
    drag = { id: el.id, x: e.clientX, y: e.clientY, dx: o.dx, dy: o.dy };
    e.preventDefault();
  };
  const move = (e) => {
    if (size) {
      const z = size;
      if (e.shiftKey && FLAGS[z.id].box) { set(z.id, { w: Math.round(z.w0 + (e.clientX - z.sx) / z.s0) }); placePop(); return; }
      const vx = z.cx0 - z.px, vy = z.cy0 - z.py, len2 = vx * vx + vy * vy || 1;
      const f = clamp(((e.clientX - z.px) * vx + (e.clientY - z.py) * vy) / len2, 0.4 / z.s0, 3 / z.s0);
      if (FLAGS[z.id].fixed) { set(z.id, { s: Math.round(z.s0 * f * 100) / 100 }); placePop(); return; }
      set(z.id, { s: Math.round(z.s0 * f * 100) / 100, dx: Math.round(z.dx0 + (1 - f) * (z.px - z.ccx)), dy: Math.round(z.dy0 + (1 - f) * (z.py - z.ccy)) });
      placePop(); return;
    }
    if (!drag) return;
    set(drag.id, { dx: Math.round(drag.dx + e.clientX - drag.x), dy: Math.round(drag.dy + e.clientY - drag.y) });
    if (!e.altKey) snapMove(drag.id); else clearGuides();
    placePop();
  };
  const up = () => {
    if (size) { fit(size.id); size = null; commit(); paintPop(); }
    if (drag) { const id = drag.id; drag = null; clearGuides(); fit(id); commit(); paintPop(); }
  };
  const dbl = (e) => {
    const el = e.target.closest ? e.target.closest('.hl-item') : null;
    if (!el || e.target.closest('#hl-bar, #hl-pop')) return;
    set(el.id, { s: 1, w: 0 }); fit(el.id); commit(); paintPop();
  };
  const wheel = (e) => {
    const el = e.target.closest ? e.target.closest('.hl-item') : null;
    if (!el || e.target.closest('#hl-bar, #hl-pop')) return;
    e.preventDefault();
    if (sel !== el.id) select(el.id);
    set(el.id, { s: clamp(get(el.id).s - Math.sign(e.deltaY) * 0.05, 0.4, 3) });
    clearTimeout(wheel.t); wheel.t = setTimeout(() => { commit(); paintPop(); }, 250);
  };
  const key = (e) => {
    if (document.getElementById('hs') && !document.getElementById('hs').classList.contains('hidden')) return; // the nameplate screen is open: it handles its own keys
    if (e.code === 'Escape') { if (!e.repeat) { e.preventDefault(); e.stopPropagation(); close(); } return; }
    const t = e.target && e.target.tagName;
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') { e.preventDefault(); redo(); return; }
    if (!sel || FLAGS[sel].fixed || t === 'SELECT' || (t === 'INPUT' && e.target.type !== 'range' && e.target.type !== 'color' && e.target.type !== 'checkbox')) return;
    const step = e.shiftKey ? grid.size : 1;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.code];
    if (!d) return;
    e.preventDefault(); e.stopPropagation();
    const o = get(sel); set(sel, { dx: o.dx + d[0], dy: o.dy + d[1] }); clearTimeout(key.t); key.t = setTimeout(() => { commit(); paintPop(); }, 300); placePop();
  };
  const hsWatch = new MutationObserver(() => { const open = !document.getElementById('hs').classList.contains('hidden'); bar.style.display = pop.style.display = open ? 'none' : ''; for (const h of handles) h.style.visibility = open ? 'hidden' : ''; if (!open) { applyHudLayout(); placeHandles(); } });
  if (document.getElementById('hs')) hsWatch.observe(document.getElementById('hs'), { attributes: true, attributeFilter: ['class'] });
  const onResize = () => { for (const [id] of HUD_ITEMS) fit(id); placeHandles(); placePop(); };
  addEventListener('pointerdown', down, true); addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('dblclick', dbl);
  addEventListener('wheel', wheel, { passive: false }); addEventListener('keydown', key, true); addEventListener('resize', onResize);

  function close() {
    removeEventListener('pointerdown', down, true); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('dblclick', dbl);
    removeEventListener('wheel', wheel); removeEventListener('keydown', key, true); removeEventListener('resize', onResize);
    cancelAnimationFrame(raf); hsWatch.disconnect(); commit();
    document.body.classList.remove('hl-edit');
    for (const [id] of HUD_ITEMS) itemEl(id)?.classList.remove('hl-sel');
    bar.remove(); pop.remove(); gridEl.remove(); guides.remove(); for (const h of handles) h.remove();
    endDemo();
    if (hudWasHidden) hud.classList.add('hidden');
    menu.style.display = '';
    editing = false; refreshAll = () => {};
    applyHudLayout();
    if (typeof done === 'function') done();
  }
  paintGrid();
  for (const [id] of HUD_ITEMS) fit(id);
  paintBar(); paintPop();
}
