// HUD customization (like MMO Arena's HUD editor): drag each part of the in-game HUD, resize it, hide it. Saved in this browser.
const KEY = 'aimarena.hudlayout.v1';
export const HUD_ITEMS = [
  ['topbar', 'Score and timer'], ['roster', 'Players'], ['killfeed', 'Kill feed'], ['status', 'Status effects'],
  ['bl', 'Health'], ['ammo', 'Ammo'], ['spells', 'Skills'], ['ping', 'Ping'], ['rangestats', 'Range stats'],
];
let layout = {};
let hadOwn = false; // the player made a layout of their own
try { const raw = localStorage.getItem(KEY); hadOwn = !!raw && raw !== '{}'; layout = JSON.parse(raw || '{}') || {}; } catch { layout = {}; }
/** The layout staff published for everyone: used until the player makes their own. */
export function setHudDefault(d) { if (!hadOwn && d && typeof d === 'object') layout = d; }
const save = () => { hadOwn = true; try { localStorage.setItem(KEY, JSON.stringify(layout)); } catch { /* ignore */ } };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const get = (id) => { const o = layout[id] || {}; return { dx: Number(o.dx) || 0, dy: Number(o.dy) || 0, s: clamp(Number(o.s) || 1, 0.5, 2), hide: !!o.hide }; };

const css = document.createElement('style');
css.textContent = `
.hl-hide { display:none !important; }
body.hl-edit #hud { z-index:60; }
body.hl-edit .hl-item { pointer-events:auto !important; outline:2px dashed rgba(226,184,74,.7); cursor:move; min-width:90px; min-height:34px; touch-action:none; }
body.hl-edit .hl-item.hl-sel { outline:2px solid #ffd24a; box-shadow:0 0 14px rgba(255,210,74,.5); }
body.hl-edit .hl-item::before { content:attr(data-label); position:absolute; top:-18px; left:0; font:700 10px system-ui,sans-serif; letter-spacing:.08em; text-transform:uppercase; color:#ffd24a; text-shadow:0 1px 3px #000; white-space:nowrap; }
body.hl-edit #rangestats { display:flex !important; }
body.hl-edit .hl-hide { display:block !important; opacity:.3; }
#hl-bar { position:fixed; z-index:90; left:50%; bottom:16px; transform:translateX(-50%); max-width:96vw; display:flex; flex-wrap:wrap; gap:8px; align-items:center; justify-content:center; padding:10px 14px; border:2px solid #6b5a35; border-radius:12px; background:linear-gradient(180deg,rgba(34,30,26,.96),rgba(16,14,12,.96)); box-shadow:0 10px 40px rgba(0,0,0,.7); color:#e9dcc0; font:13px system-ui,sans-serif; }
#hl-bar button { padding:6px 10px; border-radius:8px; border:1px solid #6b5a35; background:#1d1b20; color:#e9dcc0; cursor:pointer; font:inherit; }
#hl-bar button:hover { border-color:#e2b84a; }
#hl-bar button.on { color:#2b1d03; background:linear-gradient(180deg,#f6d374,#d3a232); border-color:#fff0b8; }
#hl-bar .hl-go { font-weight:800; color:#2b1d03; background:linear-gradient(180deg,#f6d374,#d3a232); border-color:#fff0b8; }
#hl-bar label { display:flex; align-items:center; gap:6px; }
`;
document.head.appendChild(css);

/** Apply the saved layout to the HUD parts (call once at start, and after changes). */
export function applyHudLayout() {
  for (const [id] of HUD_ITEMS) {
    const el = document.getElementById(id);
    if (!el) continue;
    const o = get(id);
    el.classList.add('hl-item');
    el.style.translate = o.dx || o.dy ? `${o.dx}px ${o.dy}px` : '';
    el.style.scale = o.s !== 1 ? String(o.s) : '';
    el.classList.toggle('hl-hide', o.hide);
  }
}

let editing = false;
/** Open the editor: the menu steps aside, the HUD shows with its parts draggable. `done` is called when closed. */
export function editHudLayout(done) {
  if (editing) return;
  editing = true;
  const menu = document.getElementById('menu'), hud = document.getElementById('hud');
  const hudWasHidden = hud.classList.contains('hidden');
  menu.style.display = 'none';
  hud.classList.remove('hidden');
  document.body.classList.add('hl-edit');
  for (const [id, label] of HUD_ITEMS) { const el = document.getElementById(id); if (el) el.dataset.label = label; }
  applyHudLayout();
  let sel = 'bl';
  const bar = document.createElement('div');
  bar.id = 'hl-bar';
  document.body.appendChild(bar);
  const paintBar = () => {
    bar.innerHTML = '';
    const mk = (text, cls, fn) => { const b = document.createElement('button'); b.textContent = text; if (cls) b.className = cls; b.onclick = fn; bar.appendChild(b); return b; };
    for (const [id, label] of HUD_ITEMS) mk(label, id === sel ? 'on' : '', () => { sel = id; mark(); paintBar(); });
    const o = get(sel);
    const sw = document.createElement('label');
    sw.append('Size ');
    const r = document.createElement('input'); r.type = 'range'; r.min = '0.5'; r.max = '2'; r.step = '0.05'; r.value = String(o.s);
    r.oninput = () => { layout[sel] = { ...get(sel), s: Number(r.value) }; save(); applyHudLayout(); };
    sw.appendChild(r); bar.appendChild(sw);
    mk(o.hide ? 'Show this' : 'Hide this', '', () => { layout[sel] = { ...get(sel), hide: !get(sel).hide }; save(); applyHudLayout(); paintBar(); });
    mk('Reset all', '', () => { layout = {}; save(); applyHudLayout(); paintBar(); });
    mk('Done', 'hl-go', close);
  };
  const mark = () => { for (const [id] of HUD_ITEMS) document.getElementById(id)?.classList.toggle('hl-sel', id === sel); };
  // dragging
  let drag = null;
  const down = (e) => {
    const el = e.target.closest ? e.target.closest('.hl-item') : null;
    if (!el || !document.body.classList.contains('hl-edit')) return;
    sel = el.id; mark(); paintBar();
    const o = get(sel);
    drag = { id: sel, x: e.clientX, y: e.clientY, dx: o.dx, dy: o.dy };
    e.preventDefault();
  };
  const move = (e) => {
    if (!drag) return;
    layout[drag.id] = { ...get(drag.id), dx: Math.round(drag.dx + e.clientX - drag.x), dy: Math.round(drag.dy + e.clientY - drag.y) };
    applyHudLayout();
  };
  const up = () => { if (drag) { drag = null; save(); } };
  const key = (e) => { if (e.code === 'Escape') close(); };
  addEventListener('pointerdown', down, true); addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('keydown', key);
  function close() {
    removeEventListener('pointerdown', down, true); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('keydown', key);
    document.body.classList.remove('hl-edit');
    bar.remove();
    if (hudWasHidden) hud.classList.add('hidden');
    menu.style.display = '';
    editing = false;
    applyHudLayout();
    if (done) done();
  }
  mark(); paintBar();
}
