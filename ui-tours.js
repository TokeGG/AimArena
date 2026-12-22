// Guided tours and the Help & tours window (the same engine idea as MMO Arena's tour.ts). Loaded by main.js, which provides window.AimUI.
const U = window.AimUI;
const { store, esc, openSub, closeSub } = U;
const $ = (id) => document.getElementById(id);
const on = (id, ev, fn) => { const e = $(id); if (e) e.addEventListener(ev, fn); };
// ---- guided tours (MMO's tour.ts, smaller): spotlight + card, Next/Back/Skip, remembered per tour
const hdrBtn = (i) => `.hdr-btn[data-icon="${i}"]`;
const TOURS = [
  { id: 'menu', needs: 'menu', name: 'Main menu', blurb: 'Gods, powers, modes and the icons at the top.', steps: [
    { t: 'Welcome to Theomachy', x: 'The battle of the gods: a fast first-person aim duel in your browser. Two against two, three against three or everyone for themselves, against bots or other players. This quick tour shows the menu.' },
    { t: 'Gods', x: 'Choose the god you play, the colour of your shots and the effect everyone sees when you take someone down. They all fight exactly the same.', s: '#customizebtn' },
    { t: 'Powers', x: 'Pick the powers you carry. Each costs points from a fixed number.', s: '#skillbtn' },
    { t: 'Options', x: 'Graphics, sound mixer, sensitivity, keybinds, crosshair, screen layout and accessibility.', s: '#optbtn' },
    { t: 'Match', x: 'Choose a mode, an arena and how good the bots are. Free-for-all is every player for themselves.', s: '.modes' },
    { t: 'Ways to play', x: 'Quick play jumps straight in. Ranked queues you against other players and changes your rating once you sign in.', s: '#foot' },
    { t: 'Profile', x: 'Sign in or register to keep your rating, level and settings on any device.', s: hdrBtn('profile') },
    { t: 'Watch live', x: 'Spectate any match in progress.', s: hdrBtn('watch') },
    { t: 'Patch notes', x: 'What changed in each update. A number on the icon means news you have not read.', s: hdrBtn('patches') },
    { t: 'Need this again?', x: 'Help & tours replays this and the other tours any time.', s: '#helplink' },
  ] },
  { id: 'options', needs: 'menu', name: 'Options and accessibility', blurb: 'Where sound, controls and accessibility live.', steps: [
    { t: 'Options', x: 'Options opens from the menu.', s: '#optbtn' },
    { t: 'Sound mixer', x: 'Master volume and a separate slider for interface clicks.', s: '#optbtn', open: 'optview' },
    { t: 'Accessibility', x: 'A bigger UI, colour-blind modes, reduced motion and the tips line can be changed here.', s: '#uiscale', open: 'optview' },
    { t: 'Controls', x: 'Keybinds warns you when a key is already used and swaps the two actions.', s: '#controlsbtn', open: 'optview' },
  ] },
  { id: 'hud', needs: 'match', name: 'Your first match', blurb: 'Score, players, health, powers and how to aim.', steps: [
    { t: 'Your first match', x: 'This tour points at the parts of the screen. It closes when you go back to playing.' },
    { t: 'Score and timer', x: 'Team scores, the round timer and the round number.', s: '#topbar' },
    { t: 'Roster', x: 'Everyone in the match with their health. Fallen players are struck through.', s: '#roster' },
    { t: 'Health', x: 'Your health.', s: '#bl' },
    { t: 'Powers', x: 'Your powers with their keys and how long until each is ready again. Press the key, then shoot.', s: '#spells' },
    { t: 'Kill feed', x: 'Who just fell.', s: '#killfeed' },
    { t: 'Make it yours', x: 'Esc opens the pause menu: change keybinds, the crosshair, damage numbers and the screen layout.' },
  ] },
  { id: 'watch', needs: 'match', name: 'Watching a match', blurb: 'The spectate bar: follow players, free camera, clean picture, recording.', steps: [
    { t: 'You are watching', x: 'Spectating runs a moment behind, so it cannot help the players.', s: '#specbar' },
    { t: 'Follow a player', x: 'The arrows switch whose view you follow. Clicking does the same.', s: '#specprev' },
    { t: 'Cameras', x: 'Free cam flies anywhere; 3rd person orbits the player you follow.', s: '#specfree' },
    { t: 'Clean footage', x: 'Hide everything drawn over the picture, or record a clip.', s: '#spechud' },
    { t: 'Leave', x: 'Leave goes back to the menu.', s: '#specleave' },
  ] },
];
const seenT = () => store.get('toursSeen', {});
const markT = (id) => { const o = seenT(); o[id] = 1; store.set('toursSeen', o); };
let tourEl = null, tourKey = null;
const visible = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
function endTour(done) { if (!tourEl) return; markT(tourEl._id); tourEl.remove(); tourEl = null; document.removeEventListener('keydown', tourKey, true); document.body.classList.remove('tour-open'); if (!done) return; }
function startTour(id) {
  const def = TOURS.find((d) => d.id === id); if (!def) return 'Tours run in the menu.';
  endTour(); closeHelp();
  const root = document.createElement('div'); root.className = 'tour'; root._id = id;
  root.innerHTML = '<div class="tour-dim"></div><div class="tour-spot"></div><div class="tour-card" role="dialog" aria-live="polite"><div class="tour-head"><span class="tour-title"></span><span class="tour-count"></span></div><div class="tour-text"></div><div class="tour-btns"><button class="tour-skip" type="button">Skip</button><span class="tour-gap"></span><button class="tour-back" type="button">Back</button><button class="tour-next" type="button">Next</button></div></div>';
  document.body.append(root); document.body.classList.add('tour-open'); tourEl = root;
  let i = 0;
  const show = () => {
    const st = def.steps[i];
    if (st.open && $(st.open).classList.contains('hidden')) openSub(st.open);
    else if (!st.open && $('side').classList.contains('looking')) closeSub();
    const target = st.s ? document.querySelector(st.s) : null;
    const has = visible(target);
    root.classList.toggle('nospot', !has);
    root.querySelector('.tour-title').textContent = st.t; root.querySelector('.tour-text').textContent = st.x;
    root.querySelector('.tour-count').textContent = `${i + 1} / ${def.steps.length}`;
    root.querySelector('.tour-back').hidden = i === 0;
    root.querySelector('.tour-next').textContent = i === def.steps.length - 1 ? 'Done' : 'Next';
    const card = root.querySelector('.tour-card'), spot = root.querySelector('.tour-spot');
    if (has) {
      const r = target.getBoundingClientRect(), pad = 6;
      Object.assign(spot.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
      const cw = Math.min(340, innerWidth - 16), ch = card.offsetHeight || 160;
      let left = r.right + 14, top = r.top;
      if (left + cw > innerWidth - 8) left = r.left - cw - 14;
      if (left < 8) { left = Math.max(8, Math.min(innerWidth - cw - 8, r.left)); top = r.bottom + 14; if (top + ch > innerHeight - 8) top = Math.max(8, r.top - ch - 14); }
      card.style.left = left + 'px'; card.style.top = Math.max(8, Math.min(innerHeight - ch - 8, top)) + 'px';
    } else { card.style.left = Math.max(8, (innerWidth - Math.min(340, innerWidth - 16)) / 2) + 'px'; card.style.top = Math.max(8, innerHeight / 2 - 100) + 'px'; }
    root.classList.add('shown');
  };
  const next = () => { if (i >= def.steps.length - 1) { endTour(true); closeSub(); } else { i++; show(); } };
  const back = () => { if (i > 0) { i--; show(); } };
  root.querySelector('.tour-next').onclick = next; root.querySelector('.tour-back').onclick = back;
  root.querySelector('.tour-skip').onclick = () => { endTour(); closeSub(); };
  tourKey = (e) => { if (e.key === 'Escape') { endTour(); closeSub(); } else if (e.key === 'Enter' || e.key === 'ArrowRight') next(); else if (e.key === 'ArrowLeft') back(); else return; e.preventDefault(); e.stopPropagation(); };
  document.addEventListener('keydown', tourKey, true);
  show();
  return null;
}
addEventListener('resize', () => { if (tourEl) { const b = tourEl.querySelector('.tour-next'); if (b) { /* re-place on the next step change */ } } });
// ---- Help & tours window
let helpEl = null;
function closeHelp() { if (helpEl) { helpEl.remove(); helpEl = null; } }
function openHelp() {
  closeHelp();
  const root = document.createElement('div'); root.className = 'tour-help';
  root.addEventListener('mousedown', (e) => { if (e.target === root) closeHelp(); });
  const card = document.createElement('div'); card.className = 'tour-help-card';
  const seen = seenT();
  const staff = !!($('devbtn') && !$('devbtn').classList.contains('hidden')) || !!($('adminbtn') && !$('adminbtn').classList.contains('hidden'));
  card.innerHTML = `<h2>Help &amp; tours</h2><div class="hint">Short guided walkthroughs. They only run when you start one here.</div><div class="tour-list">${TOURS.map((d) => `<div class="tour-row"><div class="tour-info"><b>${esc(d.name)}</b><small class="${seen[d.id] ? 'tour-seen' : 'tour-new'}">${seen[d.id] ? 'seen' : 'new'}</small><div class="tour-blurb">${esc(d.blurb)}</div></div><button type="button" data-tour="${d.id}">Replay</button></div>`).join('')}${staff ? '<div class="tour-row"><div class="tour-info"><b>Dev tools and admin panel</b><div class="tour-blurb">Staff only. Opens the panel; its own "? Tours" menu replays each tour.</div></div><button type="button" id="tourdev">Open</button></div>' : ''}</div><div class="row"><button type="button" id="tourreset">Reset all tours</button><button type="button" id="helpclose">Close</button></div>`;
  root.append(card); document.body.append(root); helpEl = root;
  card.querySelectorAll('[data-tour]').forEach((b) => { b.onclick = () => startTour(b.dataset.tour); });
  if ($('tourdev')) $('tourdev').onclick = () => { closeHelp(); ($('devbtn') && !$('devbtn').classList.contains('hidden') ? $('devbtn') : $('adminbtn')).click(); };
  $('tourreset').onclick = () => { store.set('toursSeen', {}); openHelp(); };
  $('helpclose').onclick = closeHelp;
}
addEventListener('keydown', (e) => { if (e.key === 'Escape' && helpEl && !tourEl) { closeHelp(); e.stopPropagation(); } }, true);
on('helplink', 'click', openHelp);
// No tour ever starts by itself: a card over a running match cannot be clicked while the mouse is locked. They run from the Help window only.
on('helplink2', 'click', openHelp);
// a tour that is open when the mouse gets locked (a match starts, or play goes on after the pause menu) closes by itself
document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement) { endTour(); closeHelp(); } });

// ---- tooltips: hovering anything with a title (or a skill card) shows MMO's gold-framed tooltip instead of the browser's plain one
{
  const tt = document.createElement('div'); tt.id = 'tooltip'; tt.hidden = true; document.body.append(tt);
  let cur = null;
  const content = (e) => {
    if (e.dataset.tip) { const [a, b, c] = e.dataset.tip.split('|'); return { title: a, tag: b || '', text: c || '' }; }
    if (e.classList.contains('spellcard')) { const n = e.querySelector('b'), d = e.querySelector('small'); if (n && d) { const cost = n.querySelector('.cost'); return { title: n.firstChild ? n.firstChild.textContent.trim() : n.textContent, tag: cost ? cost.textContent : '', text: d.textContent }; } }
    const t = e.getAttribute('title') || e.dataset.tt; if (!t) return null;
    const i = t.search(/[.:!?]\s/);
    return i > 0 && i < 40 ? { title: t.slice(0, i), tag: '', text: t.slice(i + 2) } : { title: '', tag: '', text: t };
  };
  const show = (e, x, y) => {
    const c = content(e); if (!c) return;
    tt.innerHTML = (c.title ? `<div class="tt-head"><span class="tt-title"></span><span class="tt-tag"></span></div>` : '') + `<div class="tt-line"></div>`;
    if (c.title) { tt.querySelector('.tt-title').textContent = c.title; tt.querySelector('.tt-tag').textContent = c.tag; }
    tt.querySelector('.tt-line').textContent = c.text; tt.hidden = false;
    const r = tt.getBoundingClientRect(); tt.style.left = Math.max(8, Math.min(innerWidth - r.width - 8, x + 14)) + 'px'; tt.style.top = Math.max(8, Math.min(innerHeight - r.height - 8, y + 18)) + 'px';
  };
  document.addEventListener('mouseover', (ev) => {
    const e = ev.target.closest && ev.target.closest('[title], [data-tt], [data-tip], .spellcard');
    if (!e || e === cur) return; cur = e;
    if (e.hasAttribute('title')) { e.dataset.tt = e.getAttribute('title'); e.removeAttribute('title'); }
    show(e, ev.clientX, ev.clientY);
  });
  document.addEventListener('mousemove', (ev) => { if (cur && !tt.hidden) show(cur, ev.clientX, ev.clientY); });
  document.addEventListener('mouseout', (ev) => { if (cur && !cur.contains(ev.relatedTarget)) { cur = null; tt.hidden = true; } });
  document.addEventListener('pointerdown', () => { tt.hidden = true; cur = null; }, true);
}
