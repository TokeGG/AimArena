// Every window can be moved by its title and resized by its bottom-right corner, like MMO Arena's windows. Double-click the corner
// (or the title) to put it back. Position and size are remembered in this browser.
const css = document.createElement('style');
css.textContent = `
.win-grip{position:absolute;right:2px;bottom:2px;width:18px;height:18px;cursor:nwse-resize;z-index:20;touch-action:none;border-radius:0 0 10px 0;
  background:linear-gradient(135deg,transparent 52%,rgba(226,184,74,.75) 53% 60%,transparent 61% 72%,rgba(226,184,74,.75) 73% 80%,transparent 81%)}
.win-grip:hover{filter:brightness(1.4)}
.win-handle{cursor:move;user-select:none;touch-action:none}
body.win-dragging{user-select:none;cursor:grabbing}
body.win-dragging iframe,body.win-dragging canvas{pointer-events:none}
`;
document.head.appendChild(css);

const KEY = (k) => `aimarena.win.${k}`;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function makeWindow(card, { key, handle, minW = 280, minH = 160, handleBand = 0 }) {
  if (card.dataset.win) return; card.dataset.win = '1';
  if (getComputedStyle(card).position === 'static') card.style.position = 'relative';
  const grip = document.createElement('div'); grip.className = 'win-grip'; grip.title = 'Drag to resize · double-click for the default size';
  card.appendChild(grip);
  const h = handle || card; h.classList.add('win-handle'); h.title = h.title || 'Drag to move · double-click for the default place';
  const st = { dx: 0, dy: 0, w: 0, h: 0 };
  const apply = () => {
    card.style.translate = st.dx || st.dy ? `${st.dx}px ${st.dy}px` : '';
    if (st.w) { card.style.width = `${st.w}px`; card.style.maxWidth = 'none'; } else { card.style.width = ''; card.style.maxWidth = ''; }
    if (st.h) { card.style.height = `${st.h}px`; card.style.maxHeight = 'none'; } else { card.style.height = ''; card.style.maxHeight = ''; }
  };
  const save = () => { try { if (!(st.dx || st.dy || st.w || st.h)) localStorage.removeItem(KEY(key)); else localStorage.setItem(KEY(key), JSON.stringify(st)); } catch { /* not remembered */ } };
  try { const s = JSON.parse(localStorage.getItem(KEY(key)) || 'null'); if (s && typeof s === 'object') { st.dx = +s.dx || 0; st.dy = +s.dy || 0; st.w = +s.w || 0; st.h = +s.h || 0; } } catch { /* default */ }
  // keep the window reachable: its title must stay on screen
  const keepOn = () => {
    const r = card.getBoundingClientRect(); if (!r.width) return;
    if (r.top < 0) st.dy -= r.top; if (r.bottom > innerHeight + r.height - 40) st.dy -= r.bottom - (innerHeight + r.height - 40);
    if (r.right < 60) st.dx += 60 - r.right; if (r.left > innerWidth - 60) st.dx -= r.left - (innerWidth - 60);
  };
  apply();
  const reset = () => { st.dx = st.dy = st.w = st.h = 0; apply(); save(); };
  let drag = null;
  const begin = (e, kind) => { e.preventDefault(); e.stopPropagation(); const r = card.getBoundingClientRect(); drag = { kind, x: e.clientX, y: e.clientY, dx: st.dx, dy: st.dy, w: r.width, h: r.height }; e.target.setPointerCapture(e.pointerId); document.body.classList.add('win-dragging'); };
  h.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button,input,select,textarea,a,label,canvas,video')) return;
    if (handleBand && e.clientY - card.getBoundingClientRect().top > handleBand) return; // a card without a title: only its top strip moves it
    begin(e, 'move');
  });
  grip.addEventListener('pointerdown', (e) => begin(e, 'size'));
  const move = (e) => {
    if (!drag) return;
    if (drag.kind === 'move') { st.dx = Math.round(drag.dx + e.clientX - drag.x); st.dy = Math.round(drag.dy + e.clientY - drag.y); keepOn(); }
    else { st.w = Math.round(clamp(drag.w + (e.clientX - drag.x) * 2, minW, innerWidth - 8)); st.h = Math.round(clamp(drag.h + (e.clientY - drag.y) * 2, minH, innerHeight - 8)); } // centred windows grow both ways, so the corner follows the mouse at twice the pace
    apply();
  };
  const end = () => { if (!drag) return; drag = null; document.body.classList.remove('win-dragging'); save(); };
  for (const x of [h, grip]) { x.addEventListener('pointermove', move); x.addEventListener('pointerup', end); x.addEventListener('pointercancel', end); }
  grip.addEventListener('dblclick', (e) => { e.stopPropagation(); st.w = st.h = 0; apply(); save(); });
  h.addEventListener('dblclick', (e) => { if (!e.target.closest('button,input,select,textarea,a,label')) reset(); });
}

/** Give every window the page has (and the ones made later, like the dev panel) a title to drag and a corner to pull. */
export function autoWindows() {
  const scan = () => {
    for (const card of document.querySelectorAll('.modal > .card')) makeWindow(card, { key: card.parentElement.id || 'modal', handle: card.querySelector('h2') || card, handleBand: card.querySelector('h2') ? 0 : 40 });
    for (const c of document.querySelectorAll('#devp .dcard')) makeWindow(c, { key: 'devp', handle: c.querySelector('.dtop'), minW: 520, minH: 360 });
    for (const c of document.querySelectorAll('.cine-win')) makeWindow(c, { key: 'clips', handle: c.querySelector('.cine-bar'), minW: 360, minH: 240 });
  };
  scan();
  new MutationObserver(scan).observe(document.body, { childList: true });
}
