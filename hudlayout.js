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
#hl-bar, #hl-pop { position:fixed; z-index:90; padding:10px 12px; border:2px solid #6b5a35; border-radius:12px; background:linear-gradient(180deg,rgba(34,30,26,.96),rgba(16,14,12,.96)); box-shadow:0 10px 40px rgba(0,0,0,.7); color:#e9dcc0; font:13px system-ui,sans-serif; display:flex; flex-direction:column; gap:8px; }
#hl-bar { right:12px; top:12px; width:210px; max-height:calc(100vh - 24px); overflow:auto; }
#hl-pop { width:240px; } #hl-pop.hl-off { display:none; }
#hl-bar b, #hl-pop b { color:#e9c872; font-size:14px; } #hl-bar small { color:#a99d82; }
#hl-bar .hl-row, #hl-pop .hl-row { display:flex; gap:6px; flex-wrap:wrap; } .hl-head { display:flex; justify-content:space-between; align-items:center; }
#hl-bar .hl-list { display:flex; flex-direction:column; gap:4px; margin-top:6px; } #hl-bar summary { cursor:pointer; color:#cfc6b2; }
#hl-bar button, #hl-pop button { padding:6px 10px; border-radius:8px; border:1px solid #6b5a35; background:#1d1b20; color:#e9dcc0; cursor:pointer; font:inherit; }
#hl-bar button:hover, #hl-pop button:hover { border-color:#e2b84a; }
#hl-bar button.on { color:#2b1d03; background:linear-gradient(180deg,#f6d374,#d3a232); border-color:#fff0b8; }
#hl-bar .hl-go { font-weight:800; color:#2b1d03; background:linear-gradient(180deg,#f6d374,#d3a232); border-color:#fff0b8; }
#hl-pop label { display:flex; align-items:center; gap:6px; justify-content:space-between; } #hl-pop input[type=range] { flex:1; }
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
  let sel = null; // nothing is selected until an element is clicked: its popup then opens beside it
  const bar = document.createElement('div'); // the small panel in the corner: Reset all, Done, and a list of every part
  bar.id = 'hl-bar';
  const pop = document.createElement('div'); // the popup of the selected part
  pop.id = 'hl-pop';
  document.body.append(bar, pop);
  const mkBtn = (parent, text, cls, fn) => { const b = document.createElement('button'); b.textContent = text; if (cls) b.className = cls; b.onclick = fn; parent.appendChild(b); return b; };
  const paintBar = () => {
    bar.innerHTML = '';
    const t = document.createElement('b'); t.textContent = 'HUD editor'; bar.appendChild(t);
    const hint = document.createElement('small'); hint.textContent = 'Drag a part to move it. Click one for its options.'; bar.appendChild(hint);
    const row = document.createElement('div'); row.className = 'hl-row'; bar.appendChild(row);
    mkBtn(row, 'Reset all', '', () => { layout = {}; save(); applyHudLayout(); paintBar(); paintPop(); });
    mkBtn(row, 'Done', 'hl-go', close);
    const more = document.createElement('details'); const sm = document.createElement('summary'); sm.textContent = 'All parts'; more.appendChild(sm);
    const list = document.createElement('div'); list.className = 'hl-list'; more.appendChild(list);
    for (const [id, label] of HUD_ITEMS) mkBtn(list, label + (get(id).hide ? ' (hidden)' : ''), id === sel ? 'on' : '', () => { sel = id; mark(); paintPop(); paintBar(); });
    bar.appendChild(more);
  };
  const paintPop = () => {
    pop.innerHTML = '';
    pop.classList.toggle('hl-off', !sel);
    if (!sel) return;
    const o = get(sel), label = (HUD_ITEMS.find(([id]) => id === sel) || [sel, sel])[1];
    const head = document.createElement('div'); head.className = 'hl-head';
    const t = document.createElement('b'); t.textContent = label; const x = document.createElement('button'); x.textContent = '✕'; x.title = 'Close this popup'; x.onclick = () => { sel = null; mark(); paintPop(); paintBar(); };
    head.append(t, x); pop.appendChild(head);
    const sw = document.createElement('label'); sw.append('Size ');
    const r = document.createElement('input'); r.type = 'range'; r.min = '0.5'; r.max = '2'; r.step = '0.05'; r.value = String(o.s);
    r.oninput = () => { layout[sel] = { ...get(sel), s: Number(r.value) }; save(); applyHudLayout(); place(); };
    sw.appendChild(r); pop.appendChild(sw);
    const row = document.createElement('div'); row.className = 'hl-row'; pop.appendChild(row);
    mkBtn(row, o.hide ? 'Show this' : 'Hide this', '', () => { layout[sel] = { ...get(sel), hide: !get(sel).hide }; save(); applyHudLayout(); paintPop(); paintBar(); });
    mkBtn(row, 'Reset this', '', () => { delete layout[sel]; save(); applyHudLayout(); paintPop(); });
    place();
  };
  /** The popup sits beside the picked part (below it, or above when there is no room), kept inside the screen. */
  const place = () => {
    if (!sel) return;
    const el = document.getElementById(sel); if (!el) return;
    const r = el.getBoundingClientRect(), w = pop.offsetWidth || 240, h = pop.offsetHeight || 120;
    let x = r.left + r.width / 2 - w / 2, y = r.bottom + 12;
    if (y + h > innerHeight - 8) y = r.top - h - 12;
    pop.style.left = Math.max(8, Math.min(innerWidth - w - 8, x)) + 'px'; pop.style.top = Math.max(8, Math.min(innerHeight - h - 8, y)) + 'px';
  };
  const mark = () => { for (const [id] of HUD_ITEMS) document.getElementById(id)?.classList.toggle('hl-sel', id === sel); };
  // dragging
  let drag = null;
  const down = (e) => {
    if (e.target.closest && e.target.closest('#hl-bar, #hl-pop')) return;
    const el = e.target.closest ? e.target.closest('.hl-item') : null;
    if (!document.body.classList.contains('hl-edit')) return;
    if (!el) { if (sel) { sel = null; mark(); paintPop(); paintBar(); } return; } // a click on empty ground closes the popup
    if (sel !== el.id) { sel = el.id; mark(); paintPop(); paintBar(); }
    const o = get(sel);
    drag = { id: sel, x: e.clientX, y: e.clientY, dx: o.dx, dy: o.dy };
    e.preventDefault();
  };
  const move = (e) => {
    if (!drag) return;
    layout[drag.id] = { ...get(drag.id), dx: Math.round(drag.dx + e.clientX - drag.x), dy: Math.round(drag.dy + e.clientY - drag.y) };
    applyHudLayout(); place();
  };
  const up = () => { if (drag) { drag = null; save(); } };
  const key = (e) => { if (e.code === 'Escape') close(); };
  addEventListener('pointerdown', down, true); addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('keydown', key);
  function close() {
    removeEventListener('pointerdown', down, true); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('keydown', key);
    document.body.classList.remove('hl-edit');
    bar.remove(); pop.remove();
    if (hudWasHidden) hud.classList.add('hidden');
    menu.style.display = '';
    editing = false;
    applyHudLayout();
    if (done) done();
  }
  mark(); paintBar(); paintPop();
}
