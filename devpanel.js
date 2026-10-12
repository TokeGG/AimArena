// Staff panel (owner only), laid out like MMO Arena's: Dev | Admin tabs, a step row of pages, a searchable list on the left and the
// editor on the right. The pages are made for Aim Arena's assets: skills, icons and maps (and, on Admin, players, bans, announcements).
import { applyRules, registerCustomMap, hideCustomMap, TEAM_MAP_IDS, FFA_MAP_IDS, cleanWallPiece } from '/sim.js';
import { modelsPage, animPage, soundsPage, previewSound } from '/devmodels.js';
import { applyKnightAnim } from '/knight.js';
import { mapView3D } from '/mapview3d.js';
import { staffTab } from '/staffui.js';
import { DEV_POWERS, hasPower, withPower } from '/devpowers.js';
import { loadAssets, state as assetState } from '/assets.js';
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
const GROUPS = [
  ['Movement', ['dash', 'blink', 'grapple']],
  ['Defence', ['shield', 'heal', 'smoke', 'decoy']],
  ['Control', ['shockwave', 'pushback', 'bind', 'nova', 'slowtrap', 'gravity', 'polymorph']],
  ['Offence', ['firepool', 'barbed', 'overcharge', 'mark']],
];
const ICON_PICKS = ['⚡', '✨', '❤️', '🛡️', '💨', '🔥', '❄️', '🌀', '🎯', '💥', '🧲', '🪝', '🐑', '👁️', '🗡️', '🏹', '💣', '🧪', '☠️', '💀', '💎', '⭐', '🌑', '🌩️', '🧙', '👹', '🥷', '🪄', '🔮', '🧿'];
const KINDS = ['cover', 'low', 'shield', 'temple', 'ramp', 'walkway'];
/** The map editor's palette: what a new piece is (kind, height, and the size a plain click places; dragging draws any size). */
const PIECES = [
  ['Wall', 'cover', 3, 4, 0.5], ['Tall wall', 'cover', 5, 6, 0.6], ['Low wall', 'low', 1, 4, 0.5], ['Pillar', 'cover', 4.5, 1, 1], ['Thick pillar', 'cover', 4.5, 2, 2],
  ['Crate', 'low', 1.3, 1.5, 1.5], ['Big block', 'cover', 3, 4, 4], ['Barrier', 'low', 1.1, 3, 0.6], ['Shield', 'shield', 2.4, 2.5, 0.4], ['Temple block', 'temple', 3.5, 3, 3], ['Long corridor wall', 'cover', 3.5, 10, 0.5],
  ['Jump-up platform', 'low', 1.1, 6, 6],
  ['Ramp (2 m up)', 'ramp', 2, 6, 3, { ramp: 'px', y0: 0 }], ['Long ramp (3 m up)', 'ramp', 3, 9, 3, { ramp: 'px', y0: 0 }], ['Wide ramp (1.5 m up)', 'ramp', 1.5, 5, 6, { ramp: 'px', y0: 0 }],
  ['Walkway (raised, 2.6 m)', 'walkway', 3, 10, 3, { y0: 2.6 }], ['Long walkway', 'walkway', 3, 18, 3, { y0: 2.6 }], ['High walkway (4 m)', 'walkway', 4.4, 10, 3, { y0: 4 }],
];
let tool = 0;
const COLORS = { cover: '#8a7a5a', low: '#5a7a8a', shield: '#6a5aa0', temple: '#a07a3a', ramp: '#b0a070', walkway: '#6fa5a0' };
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

  const root = $el('div'); root.id = 'devp';
  const card = $el('div', 'dcard'); root.appendChild(card);
  // ---- top tabs: Dev | Admin
  const top = $el('div', 'dtop');
  const tDev = $el('button', 'dtoptab', 'Dev'), tAdm = $el('button', 'dtoptab', 'Admin');
  const closeBtn = $el('button', 'dclose', '✕'); closeBtn.onclick = () => root.remove();
  top.append(tDev, tAdm, $el('span', 'dgrow'), closeBtn); card.appendChild(top);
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
  const pending = () => { let n = assetDiff(); for (const id of Object.keys(draft)) for (const k of Object.keys(draft[id])) if (String(draft[id][k]) !== String(liveVals[id][k])) n++; return n; };

  const bar = $el('div', 'dbar');
  const keep = $el('button', 'dgold', 'Keep for everyone'), back = $el('button', '', 'Put all back'), changes = $el('button', '', 'Changes (0)');
  const note = $el('span', 'dnote');
  bar.append(keep, back, changes, note); editView.appendChild(bar);
  const stepRow = $el('div', 'dsteps'); editView.appendChild(stepRow);
  const searchRow = $el('div', 'dsearchrow');
  const search = $el('input'); search.type = 'text'; search.placeholder = 'Search skills…';
  const resetPage = $el('button', '', '↺ Reset this page');
  searchRow.append(search, resetPage); editView.appendChild(searchRow);
  const split = $el('div', 'dsplit'); const nav = $el('div', 'dnav'), detail = $el('div', 'ddetail'); split.append(nav, detail); editView.appendChild(split);

  const PAGES = [['What they do', may('tuning') ? [['skills', 'Skills']] : []], ['Look', [['icons', 'Icon edit'], ...(may('models') ? [['models', 'Models'], ['anims', 'Animations'], ['sounds', 'Sounds']] : [])]], ['Rules', may('tuning') ? [['options', 'Game options']] : []], ['World', may('maps') ? [['maps', 'Maps']] : []]].filter(([, l]) => l.length);
  let page = 'skills', selected = 'dash', mapSel = Object.keys(MAPS)[0];
  const collapsed = new Set();
  const say = (t) => { note.textContent = t; };
  const refreshCount = () => { changes.textContent = `Changes (${pending()})`; };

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
        const ic = $el('span', 'dnavic', (page === 'icons' ? draft[id].icon : draft[id].icon) || (ICON && ICON[id]) || '•');
        b.append(ic, $el('span', 'dnavname', draft[id].name), $el('small', '', SPELLS[id].aim ? 'aimed' : 'instant'));
        if (['cd', 'cost', 'name', 'desc', 'icon'].some((k) => String(draft[id][k]) !== String(liveVals[id][k]))) b.classList.add('chg');
        b.onclick = () => { selected = id; paint(); };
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
    const rs = $el('button', 'dsmall', '↺ Reset this'); rs.onclick = () => { Object.assign(d, b); refreshCount(); paint(); };
    head.appendChild(rs); detail.appendChild(head);
    const chips = $el('div', 'dchips');
    for (const t of [sp.aim ? 'Aimed: press, then shoot' : 'Instant', `${d.cd}s cooldown`, `Costs ${d.cost} point${d.cost > 1 ? 's' : ''}`, 'Max 5 points per loadout']) chips.appendChild($el('span', 'dchip', t));
    detail.appendChild(chips);
    detail.appendChild($el('div', 'dsummary', `${d.name} · ${d.desc}`));
    const sec = $el('div', 'dsec', 'Values'); detail.appendChild(sec);
    const nm = $el('input'); nm.type = 'text'; nm.maxLength = 24; nm.value = d.name; nm.oninput = () => { d.name = nm.value; refreshCount(); head.firstChild.textContent = nm.value; };
    const ds = $el('input'); ds.type = 'text'; ds.maxLength = 220; ds.value = d.desc; ds.style.width = '100%'; ds.oninput = () => { d.desc = ds.value; refreshCount(); };
    detail.append(
      field('Name', nm, '', d.name !== b.name ? `was ${b.name}` : ''),
      field('Description', ds, 'shown on the skill card', ''),
      field('Cooldown', numInput(id, 'cd', 1, 120, 0.5), 'seconds', `default ${b.cd}`),
      field('Point cost', numInput(id, 'cost', 1, 5, 1), 'of your 5 points', `default ${b.cost}`),
    );
  };

  const iconDetail = () => {
    detail.innerHTML = '';
    const id = selected, d = draft[id], b = baseOf(id);
    const head = $el('div', 'dhead'); head.appendChild($el('div', 'dtitle', `${d.name} icon`));
    const rs = $el('button', 'dsmall', '↺ Reset this'); rs.onclick = () => { d.icon = b.icon; refreshCount(); paint(); };
    head.appendChild(rs); detail.appendChild(head);
    detail.appendChild($el('div', 'dsummary', 'Pick the picture shown for this skill on the skill bar and in the menu. Looks only: never changes a match.'));
    const big = $el('div', 'dbigicon', d.icon || (ICON && ICON[id]) || '?'); detail.appendChild(big);
    const grid = $el('div', 'dicons');
    for (const ch of ICON_PICKS) { const x = $el('button', 'dicon' + (d.icon === ch ? ' on' : ''), ch); x.onclick = () => { d.icon = ch; refreshCount(); paint(); }; grid.appendChild(x); }
    detail.appendChild(grid);
    const custom = $el('input'); custom.type = 'text'; custom.maxLength = 4; custom.placeholder = 'or type your own emoji'; custom.value = ICON_PICKS.includes(d.icon) ? '' : d.icon;
    custom.oninput = () => { d.icon = custom.value.trim(); refreshCount(); big.textContent = d.icon || '?'; };
    detail.appendChild(field('Your own', custom, '', ''));
  };

  // ---- maps
  let rows = [], focus = -1, cv = null, spSt = null; // spSt: the spawn points being edited { id, team: [{x,z,yaw}], ffa: [{x,z}] }
  const toRows = (walls) => walls.map((w) => ({ kind: w.kind, cx: +((w.minX + w.maxX) / 2).toFixed(2), cz: +((w.minZ + w.maxZ) / 2).toFixed(2), w: +(w.maxX - w.minX).toFixed(2), d: +(w.maxZ - w.minZ).toFixed(2), h: w.h, ...(w.ramp ? { ramp: w.ramp } : {}), ...(w.y0 ? { y0: w.y0 } : {}) }));
  const toWalls = () => rows.map((r) => ({ kind: r.kind, minX: r.cx - r.w / 2, maxX: r.cx + r.w / 2, minZ: r.cz - r.d / 2, maxZ: r.cz + r.d / 2, h: r.h, ...(r.ramp ? { ramp: r.ramp } : {}), ...(r.y0 ? { y0: r.y0 } : {}) }));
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
    for (const sp of m.spawns || []) { g.fillStyle = '#3b82ff'; g.beginPath(); g.arc(X(sp.x), Z(sp.z), 3.5, 0, 7); g.fill(); g.fillStyle = '#ff5436'; g.beginPath(); g.arc(X(-sp.x), Z(-sp.z), 3.5, 0, 7); g.fill(); }
    for (const sp of m.ffaSpawns || []) { g.fillStyle = '#5be08d'; g.beginPath(); g.arc(X(sp.x), Z(sp.z), 3, 0, 7); g.fill(); }
  };
  const mapNav = () => {
    nav.innerHTML = '';
    const q = search.value.trim().toLowerCase();
    const addMap = $el('button', 'dgold', '+ New map'); addMap.style.margin = '2px 0 6px'; addMap.onclick = () => newMapForm(); nav.appendChild(addMap);
    const listed = (id) => TEAM_MAP_IDS.includes(id) || FFA_MAP_IDS.includes(id);
    for (const [title, ffa, custom] of [['My maps', null, true], ['Team maps', false, false], ['Free-for-all maps', true, false]]) {
      const ids = Object.keys(MAPS).filter((id) => (custom ? MAPS[id].custom && listed(id) : !MAPS[id].custom && !!MAPS[id].ffa === ffa) && (!q || MAPS[id].name.toLowerCase().includes(q)));
      if (!ids.length) continue;
      nav.appendChild($el('div', 'dgroup', `▼ ${title}`));
      for (const id of ids) {
        const b = $el('button', 'dnavitem' + (id === mapSel ? ' on' : ''));
        b.append($el('span', 'dnavname', MAPS[id].name), $el('small', '', `${MAPS[id].walls.length} walls`));
        if (live && live.maps && live.maps[id]) b.classList.add('chg');
        b.onclick = () => { mapSel = id; rows = toRows(MAPS[id].walls); focus = -1; paint(); };
        nav.appendChild(b);
      }
    }
  };
  const newMapForm = () => {
    detail.innerHTML = '';
    const head = $el('div', 'dhead'); head.appendChild($el('div', 'dtitle', 'New map')); detail.appendChild(head);
    detail.appendChild($el('div', 'dsummary', 'A new map starts as a copy of a built-in one (its sky, floor and spawn points). Then draw your own walls. Everyone can pick it once it is saved.'));
    const name = $el('input'); name.type = 'text'; name.maxLength = 28; name.placeholder = 'Map name'; name.style.width = '260px';
    const from = document.createElement('select'); for (const id of Object.keys(MAPS)) if (!MAPS[id].custom && !MAPS[id].range) { const o = document.createElement('option'); o.value = id; o.textContent = `${MAPS[id].name} (${MAPS[id].ffa ? 'free-for-all' : 'teams'}, ${MAPS[id].size * 2} m)`; from.appendChild(o); }
    const blank = document.createElement('input'); blank.type = 'checkbox'; blank.checked = true;
    const go = $el('button', 'dgold', 'Create map');
    detail.append(field('Name', name, ''), field('Start from', from, ''), field('Walls', (() => { const l = $el('label', 'dtwin'); l.append(blank, ' start with no walls (untick to copy the original walls)'); return l; })(), ''), (() => { const r = $el('div', 'dacts'); r.appendChild(go); return r; })());
    go.onclick = async () => {
      say('Creating…');
      const walls = blank.checked ? [] : MAPS[from.value].walls.map((w) => ({ ...w }));
      const r = await api('/api/admin/custommap', { from: from.value, name: name.value || 'Custom map', walls });
      if (!r.ok) return say(r.error || 'Could not create the map.');
      registerCustomMap(r.map); mapSel = r.map.id; rows = toRows(MAPS[mapSel].walls); say('Created. Draw some walls and press Save map.'); paint();
    };
  };
  const mapDetail = () => {
    detail.innerHTML = '';
    const m = MAPS[mapSel]; if (!m) return;
    if (!rows.length && m.walls.length) rows = toRows(m.walls);
    const SZ = m.size, CV = 520, PAD = 14, SC = (CV - PAD * 2) / (2 * SZ);
    if (!spSt || spSt.id !== mapSel) spSt = { id: mapSel, team: JSON.parse(JSON.stringify(m.spawns || [])), ffa: JSON.parse(JSON.stringify(m.ffaSpawns || [])) };
    const spList = () => (m.ffa ? spSt.ffa : spSt.team);
    let snap = 0.5, hist = [JSON.stringify({ rows, sp: spSt })], hi = 0, sel = -1, drag = null, dirty = false, mode = 'pieces', ssel = -1;
    const head = $el('div', 'dhead'); head.appendChild($el('div', 'dtitle', m.name)); detail.appendChild(head);
    detail.appendChild($el('div', 'dsummary', `${m.tagline || ''} · ${SZ * 2} m wide · ${m.ffa ? 'free-for-all' : 'teams'}. Drag on empty ground to draw a piece, drag a piece to move it, drag its corner to resize.`));
    // header bar (like MMO's editor): undo / redo / snap / export / import
    const bar = $el('div', 'dmapbar');
    const undo = $el('button', '', '↶ Undo'), redo = $el('button', '', '↷ Redo');
    const snapSel = document.createElement('select'); for (const v of [0, 0.25, 0.5, 1, 2]) { const o = document.createElement('option'); o.value = v; o.textContent = v ? `Snap ${v} m` : 'No snap'; snapSel.appendChild(o); } snapSel.value = '0.5';
    const exp = $el('button', '', 'Export file'), imp = $el('button', '', 'Import file…');
    const fileIn = document.createElement('input'); fileIn.type = 'file'; fileIn.accept = '.json,application/json'; fileIn.style.display = 'none';
    const view3 = $el('button', '', '3D view'); view3.title = 'See the map in 3D while you edit (drag to turn, wheel to zoom)';
    const toolSel = document.createElement('select'); toolSel.title = 'What a click or a drag on empty ground adds';
    PIECES.forEach((p, i) => { const o = document.createElement('option'); o.value = i; o.textContent = `Add: ${p[0]}`; toolSel.appendChild(o); }); toolSel.value = tool; toolSel.onchange = () => { tool = Number(toolSel.value); };
    const modeSel = document.createElement('select'); modeSel.title = 'What the mouse edits on the map';
    for (const [v, l] of [['pieces', 'Edit: walls and pieces'], ['spawns', 'Edit: spawn points']]) { const o = document.createElement('option'); o.value = v; o.textContent = l; modeSel.appendChild(o); }
    modeSel.onchange = () => { mode = modeSel.value; sel = -1; ssel = -1; toolSel.style.display = mode === 'pieces' ? '' : 'none'; refresh(); };
    bar.append(undo, redo, modeSel, toolSel, snapSel, view3, exp, imp, fileIn); detail.appendChild(bar);
    const wrap = $el('div', 'dmapwrap');
    cv = document.createElement('canvas'); cv.width = CV; cv.height = CV; cv.className = 'dmapcv'; cv.style.width = CV + 'px'; cv.style.height = CV + 'px';
    const side = $el('div', 'dmapside'); wrap.append(cv, side); detail.appendChild(wrap);
    let view = null; // the 3D view takes the canvas's place while it is on
    view3.onclick = () => {
      if (view) { view.dispose(); view.canvas.remove(); view = null; cv.style.display = ''; view3.classList.remove('on'); view3.textContent = '3D view'; return; }
      view = mapView3D(m, () => rows, CV); ctx.stages.push(view); view.canvas.style.width = CV + 'px'; view.canvas.style.height = CV + 'px';
      cv.style.display = 'none'; wrap.insertBefore(view.canvas, side); view3.classList.add('on'); view3.textContent = '2D view';
    };
    const acts = $el('div', 'dacts'); detail.appendChild(acts);
    const sn = (v) => (snap ? Math.round(v / snap) * snap : v);
    const X = (x) => PAD + (x + SZ) * SC, Z = (z) => PAD + (z + SZ) * SC, wx = (px) => (px - PAD) / SC - SZ, wz = (py) => (py - PAD) / SC - SZ;
    const clampR = (r) => { r.w = Math.max(0.5, Math.min(2 * SZ, r.w)); r.d = Math.max(0.5, Math.min(2 * SZ, r.d)); r.cx = Math.max(-SZ - 2, Math.min(SZ + 2, r.cx)); r.cz = Math.max(-SZ - 2, Math.min(SZ + 2, r.cz)); };
    const commit = (why) => { hist = hist.slice(0, hi + 1); hist.push(JSON.stringify({ rows, sp: spSt })); if (hist.length > 80) hist.shift(); hi = hist.length - 1; dirty = true; if (why) say(why); refresh(); };
    const restore = () => { const h = JSON.parse(hist[hi]); rows = h.rows; spSt = h.sp; if (sel >= rows.length) sel = -1; if (ssel >= spList().length) ssel = -1; dirty = true; refresh(); };
    undo.onclick = () => { if (hi > 0) { hi--; restore(); } }; redo.onclick = () => { if (hi < hist.length - 1) { hi++; restore(); } };
    snapSel.onchange = () => { snap = Number(snapSel.value); };
    const problems = () => {
      const out = [];
      rows.forEach((r, i) => {
        if (Math.abs(r.cx) + r.w / 2 > SZ + 4 || Math.abs(r.cz) + r.d / 2 > SZ + 4) out.push(`Piece ${i + 1} sticks out of the arena.`);
        for (const sp of [...spSt.team, ...spSt.team.map((s) => ({ x: -s.x, z: -s.z })), ...spSt.ffa]) if (Math.abs(sp.x - r.cx) < r.w / 2 + 0.6 && Math.abs(sp.z - r.cz) < r.d / 2 + 0.6) { out.push(`Piece ${i + 1} covers a spawn point.`); break; }
      });
      rows.forEach((r, i) => { const c = cleanWallPiece({ minX: r.cx - r.w / 2, maxX: r.cx + r.w / 2, minZ: r.cz - r.d / 2, maxZ: r.cz + r.d / 2, h: r.h, y0: r.y0, ramp: r.ramp, kind: r.kind }, SZ + 4); if (c.error) out.push(`Piece ${i + 1}: ${c.error}`); });
      if (rows.length > 120) out.push('Too many pieces (120 at most).');
      if (!spList().length) out.push('The map has no spawn points.');
      return out;
    };
    const draw = () => {
      const g = cv.getContext('2d'); g.clearRect(0, 0, CV, CV);
      g.fillStyle = '#0e0d12'; g.fillRect(0, 0, CV, CV);
      g.strokeStyle = 'rgba(201,162,74,.10)'; g.lineWidth = 1;
      for (let v = -SZ; v <= SZ; v += 5) { g.beginPath(); g.moveTo(X(v), Z(-SZ)); g.lineTo(X(v), Z(SZ)); g.moveTo(X(-SZ), Z(v)); g.lineTo(X(SZ), Z(v)); g.stroke(); }
      g.strokeStyle = '#5a5140'; g.strokeRect(X(-SZ), Z(-SZ), 2 * SZ * SC, 2 * SZ * SC);
      rows.forEach((r, i) => {
        g.globalAlpha = i === sel ? 1 : 0.8; g.fillStyle = COLORS[r.kind] || '#8a7a5a';
        g.fillRect(X(r.cx - r.w / 2), Z(r.cz - r.d / 2), r.w * SC, r.d * SC);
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
        } else if (r.y0) { g.strokeStyle = 'rgba(255,255,255,.55)'; g.setLineDash([5, 4]); g.strokeRect(X(r.cx - r.w / 2) + 2, Z(r.cz - r.d / 2) + 2, r.w * SC - 4, r.d * SC - 4); g.setLineDash([]); }
        if (i === sel) { g.strokeStyle = '#ffd24a'; g.lineWidth = 2; g.strokeRect(X(r.cx - r.w / 2), Z(r.cz - r.d / 2), r.w * SC, r.d * SC); g.fillStyle = '#ffd24a'; g.fillRect(X(r.cx + r.w / 2) - 5, Z(r.cz + r.d / 2) - 5, 10, 10); g.lineWidth = 1; }
      });
      g.globalAlpha = 1;
      const arrow = (x, z, yaw, col, r, on) => { g.fillStyle = col; g.beginPath(); g.arc(X(x), Z(z), r, 0, 7); g.fill(); if (on) { g.strokeStyle = '#ffd24a'; g.lineWidth = 2; g.stroke(); g.lineWidth = 1; } if (yaw !== undefined) { g.strokeStyle = col; g.beginPath(); g.moveTo(X(x), Z(z)); g.lineTo(X(x) - Math.sin(yaw) * (r + 9), Z(z) - Math.cos(yaw) * (r + 9)); g.stroke(); } };
      const big = mode === 'spawns' ? 6.5 : 5;
      spSt.team.forEach((sp, i) => { if (m.ffa) return; arrow(sp.x, sp.z, sp.yaw || 0, '#3b82ff', big, mode === 'spawns' && i === ssel); arrow(-sp.x, -sp.z, (sp.yaw || 0) + Math.PI, '#ff5436', big - 1.5, false); });
      spSt.ffa.forEach((sp, i) => { if (m.ffa) arrow(sp.x, sp.z, undefined, '#5be08d', big, mode === 'spawns' && i === ssel); });
      if (drag && drag.kind === 'new') { g.strokeStyle = '#ffd24a'; g.setLineDash([4, 3]); g.strokeRect(X(drag.r.cx - drag.r.w / 2), Z(drag.r.cz - drag.r.d / 2), drag.r.w * SC, drag.r.d * SC); g.setLineDash([]); }
    };
    const hit = (px, py) => {
      const x = wx(px), z = wz(py);
      if (sel >= 0) { const r = rows[sel]; if (Math.abs(px - X(r.cx + r.w / 2)) < 9 && Math.abs(py - Z(r.cz + r.d / 2)) < 9) return { i: sel, handle: true }; }
      for (let i = rows.length - 1; i >= 0; i--) { const r = rows[i]; if (Math.abs(x - r.cx) <= r.w / 2 && Math.abs(z - r.cz) <= r.d / 2) return { i, handle: false }; }
      return null;
    };
    const pos = (e) => { const b = cv.getBoundingClientRect(); return [(e.clientX - b.left) * CV / b.width, (e.clientY - b.top) * CV / b.height]; };
    cv.onpointerdown = (e) => {
      const [px, py] = pos(e); cv.setPointerCapture(e.pointerId);
      if (mode === 'spawns') {
        if (!m.custom) { say('Spawn points can be edited on your own maps: press “Copy to my maps” first.'); return; }
        const list = spList(); let hi2 = -1; list.forEach((sp, i) => { if (Math.hypot(X(sp.x) - px, Z(sp.z) - py) < 11) hi2 = i; });
        if (hi2 < 0) { const cap = m.ffa ? 24 : 8; if (list.length >= cap) { say(`Up to ${cap} spawn points.`); return; } list.push(m.ffa ? { x: sn(wx(px)), z: sn(wz(py)) } : { x: sn(wx(px)), z: sn(wz(py)), yaw: 0 }); hi2 = list.length - 1; ssel = hi2; drag = { kind: 'spawn', added: true }; refresh(true); return; }
        ssel = hi2; drag = { kind: 'spawn', ox: wx(px) - list[hi2].x, oz: wz(py) - list[hi2].z }; refresh(true); return;
      }
      const h = hit(px, py);
      if (h) { sel = h.i; const r = rows[h.i]; drag = { kind: h.handle ? 'size' : 'move', ox: wx(px) - r.cx, oz: wz(py) - r.cz, moved: false }; }
      else { sel = -1; const x = sn(wx(px)), z = sn(wz(py)); drag = { kind: 'new', x0: x, z0: z, r: { kind: PIECES[tool][1], cx: x, cz: z, w: 0, d: 0, h: PIECES[tool][2], ...(PIECES[tool][5] || {}) } }; }
      refresh(true);
    };
    cv.onpointermove = (e) => {
      if (!drag) return; const [px, py] = pos(e), x = wx(px), z = wz(py);
      if (drag.kind === 'spawn') { const sp = spList()[ssel]; if (sp && !drag.added) { sp.x = Math.max(-SZ, Math.min(SZ, sn(x - drag.ox))); sp.z = Math.max(-SZ, Math.min(SZ, sn(z - drag.oz))); drag.moved = true; draw(); } return; }
      if (drag.kind === 'move') { const r = rows[sel]; r.cx = sn(x - drag.ox); r.cz = sn(z - drag.oz); clampR(r); drag.moved = true; }
      else if (drag.kind === 'size') { const r = rows[sel]; const x1 = r.cx - r.w / 2, z1 = r.cz - r.d / 2; const nx = Math.max(x1 + 0.5, sn(x)), nz = Math.max(z1 + 0.5, sn(z)); r.w = nx - x1; r.d = nz - z1; r.cx = x1 + r.w / 2; r.cz = z1 + r.d / 2; drag.moved = true; }
      else { const x1 = sn(x), z1 = sn(z); drag.r = { kind: PIECES[tool][1], cx: (drag.x0 + x1) / 2, cz: (drag.z0 + z1) / 2, w: Math.abs(x1 - drag.x0), d: Math.abs(z1 - drag.z0), h: PIECES[tool][2], ...(PIECES[tool][5] || {}) }; }
      draw();
    };
    cv.onpointerup = () => {
      if (!drag) return; const d = drag; drag = null;
      if (d.kind === 'spawn') { if (d.added) commit('Spawn point added.'); else if (d.moved) commit(); else refresh(true); return; }
      if (d.kind === 'new') {
        if (d.r.w < 0.5 && d.r.d < 0.5) { const [, k, h, w, dd, ex] = PIECES[tool]; d.r = { kind: k, cx: d.x0, cz: d.z0, w, d: dd, h, ...(ex || {}) }; clampR(d.r); } // a plain click drops the palette piece at its own size
        if (d.r.w >= 0.5 && d.r.d >= 0.5) { rows.push(d.r); sel = rows.length - 1; commit('Piece added.'); } else draw(); }
      else if (d.moved) commit(); else refresh(true);
    };
    const num = (label, key, mn, mx, st) => { const i = document.createElement('input'); i.type = 'number'; i.min = mn; i.max = mx; i.step = st; i.value = rows[sel][key]; i.onchange = () => { const n = Number(i.value); if (Number.isFinite(n)) { rows[sel][key] = n; clampR(rows[sel]); commit(); } }; const row = $el('label', 'dsideRow', label); row.appendChild(i); return row; };
    const spNum = (label, get, set, mn, mx, st) => { const i = document.createElement('input'); i.type = 'number'; i.min = mn; i.max = mx; i.step = st; i.value = get(); i.onchange = () => { const n = Number(i.value); if (Number.isFinite(n)) { set(Math.max(mn, Math.min(mx, n))); commit(); } }; const row = $el('label', 'dsideRow', label); row.appendChild(i); return row; };
    const paintSpawns = () => {
      const list = spList(); const sp = list[ssel];
      side.appendChild($el('div', 'dsec', sp ? `Spawn point ${ssel + 1}` : 'Spawn points'));
      side.appendChild($el('div', 'dim', m.ffa ? `Free-for-all: ${list.length} spawn points (green). Click empty ground to add one, drag one to move it.` : `Team map: ${list.length} blue spawn points; the red team gets the same points turned around the centre. Click empty ground to add one, drag one to move it.`));
      if (!m.custom) side.appendChild($el('div', 'dprob', 'Spawn points can be edited on your own maps: press “Copy to my maps” first.'));
      if (sp) {
        side.append(spNum('X', () => sp.x, (v) => { sp.x = v; }, -SZ, SZ, 0.5), spNum('Z', () => sp.z, (v) => { sp.z = v; }, -SZ, SZ, 0.5));
        if (!m.ffa) side.appendChild(spNum('Facing (°)', () => Math.round(((sp.yaw || 0) * 180) / Math.PI), (v) => { sp.yaw = (v * Math.PI) / 180; }, -360, 360, 15));
        const row = $el('div', 'dsidebtns'); const del = $el('button', '', 'Delete spawn');
        del.onclick = () => { if (list.length <= 1) return say('A map needs at least one spawn point.'); list.splice(ssel, 1); ssel = -1; commit('Deleted.'); };
        const face = $el('button', '', 'Face the centre'); face.hidden = m.ffa; face.onclick = () => { sp.yaw = Math.atan2(sp.x, sp.z); commit(); };
        row.append(face, del); side.appendChild(row);
      }
      const ps = problems(); side.appendChild($el('div', 'dsec', ps.length ? 'Problems' : 'No problems')); for (const p of ps) side.appendChild($el('div', 'dprob', '⚠ ' + p));
    };
    const paintSide = () => {
      side.innerHTML = '';
      if (mode === 'spawns') return paintSpawns();
      side.appendChild($el('div', 'dsec', sel >= 0 ? `Piece ${sel + 1}` : 'Nothing selected'));
      if (sel < 0) side.appendChild($el('div', 'dim', 'Click a piece, or drag on empty ground to draw a new one.'));
      else {
        const r = rows[sel]; const ks = document.createElement('select'); for (const k of KINDS) { const o = document.createElement('option'); o.value = k; o.textContent = k; ks.appendChild(o); } ks.value = r.kind; ks.onchange = () => {
          r.kind = ks.value;
          if (r.kind === 'ramp') { r.ramp = r.ramp || 'px'; r.y0 = 0; r.h = Math.min(r.h, 2); } else delete r.ramp;
          if (r.kind === 'walkway') { r.y0 = r.y0 || 2.6; r.h = Math.max(r.h, r.y0 + 0.4); } else if (r.kind !== 'ramp') delete r.y0;
          commit();
        };
        const kr = $el('label', 'dsideRow', 'Kind'); kr.appendChild(ks); side.appendChild(kr);
        side.append(num('X', 'cx', -80, 80, 0.5), num('Z', 'cz', -80, 80, 0.5), num('Wide', 'w', 0.5, 80, 0.5), num('Deep', 'd', 0.5, 80, 0.5), num(r.ramp ? 'High end' : r.y0 ? 'Top' : 'High', 'h', 0.4, 8, 0.25));
        if (r.ramp) {
          const ds = document.createElement('select'); for (const [v, l] of DIRS) { const o = document.createElement('option'); o.value = v; o.textContent = l; ds.appendChild(o); } ds.value = r.ramp; ds.onchange = () => { r.ramp = ds.value; commit(); };
          const dr = $el('label', 'dsideRow', 'Direction'); dr.appendChild(ds); side.append(dr, num('Low end', 'y0', 0, 7, 0.25), $el('div', 'dim', 'Players walk up it from the low end. It must be at least as long as it is high.'));
        } else if (r.y0) side.append(num('Underside', 'y0', 2.2, 7.5, 0.25), $el('div', 'dim', 'Players walk under it and can stand on top. The underside must be at least 2.2 m up.'));
        const row = $el('div', 'dsidebtns');
        const dup = $el('button', '', 'Duplicate'); dup.title = 'Copy the selected piece (D)'; dup.onclick = () => { rows.push({ ...r, cx: r.cx + 2, cz: r.cz + 2 }); sel = rows.length - 1; commit('Duplicated.'); };
        const tw = $el('button', '', 'Add mirrored twin'); tw.title = 'Same piece turned around the centre, how maps stay fair for both teams'; tw.onclick = () => { rows.push({ ...r, cx: -r.cx, cz: -r.cz }); commit('Twin added.'); };
        const del = $el('button', '', 'Delete piece'); del.title = 'Delete (Del)'; del.onclick = () => { rows.splice(sel, 1); sel = -1; commit('Deleted.'); };
        row.append(dup, tw, del); side.appendChild(row);
      }
      const ps = problems(); side.appendChild($el('div', 'dsec', ps.length ? 'Problems' : 'No problems'));
      for (const p of ps) side.appendChild($el('div', 'dprob', '⚠ ' + p));
      side.appendChild($el('div', 'dim', `${rows.length} pieces · ${[...new Set(rows.map((r) => r.kind))].join(', ') || 'none'}`));
    };
    const refresh = (soft) => { undo.disabled = hi <= 0; redo.disabled = hi >= hist.length - 1; draw(); paintSide(); if (!soft) { /* list counts */ } };
    const save = $el('button', 'dgold', 'Save map'), reset = $el('button', '', m.custom ? 'Delete map' : 'Reset map to original');
    let nameIn = null;
    if (m.custom) { nameIn = $el('input'); nameIn.type = 'text'; nameIn.maxLength = 28; nameIn.value = m.name; nameIn.style.width = '200px'; head.insertBefore(nameIn, head.firstChild.nextSibling); head.firstChild.style.display = 'none'; }
    const spPayload = () => (m.ffa ? { ffaSpawns: spSt.ffa } : { spawns: spSt.team });
    const copyBtn = $el('button', '', 'Copy to my maps'); copyBtn.title = 'Start a custom map from this one (the built-in map stays as it is)';
    copyBtn.onclick = async () => { say('Copying…'); const r = await api('/api/admin/custommap', { from: m.custom ? m.from : mapSel, name: `${m.name} copy`.slice(0, 28), walls: toWalls(), ...spPayload() }); if (!r.ok) return say(r.error || 'Could not copy.'); registerCustomMap(r.map); mapSel = r.map.id; rows = toRows(MAPS[mapSel].walls); spSt = null; say('Copied to My maps.'); paint(); };
    save.onclick = async () => {
      if (problems().some((p) => p.includes('Too many') || /^Piece \d+: /.test(p))) return say('Fix the problems first.');
      say('Saving…');
      if (m.custom) { const rc = await api('/api/admin/custommap', { id: mapSel, from: m.from, name: nameIn ? nameIn.value : m.name, walls: toWalls(), ...spPayload() }); if (!rc.ok) return say(rc.error || 'Could not save.'); registerCustomMap(rc.map); rows = toRows(MAPS[mapSel].walls); spSt = null; say('Saved. Everyone can play it.'); return paint(); }
      const r = await api('/api/admin/maps', { id: mapSel, walls: toWalls() });
      if (!r.ok) return say(r.error || 'Could not save.');
      MAPS[mapSel].walls.length = 0; MAPS[mapSel].walls.push(...r.walls); live.maps = { ...(live.maps || {}), [mapSel]: r.walls };
      rows = toRows(MAPS[mapSel].walls); say('Saved. The next match on this map uses these walls.'); paint();
    };
    reset.onclick = async () => {
      if (m.custom) { if (!confirm(`Delete “${m.name}” for everyone?`)) return; const rd = await api('/api/admin/custommap/delete', { id: mapSel }); if (!rd.ok) return say(rd.error || 'Could not delete.'); hideCustomMap(mapSel); mapSel = Object.keys(MAPS).find((id) => !MAPS[id].custom); rows = toRows(MAPS[mapSel].walls); say('Deleted.'); return paint(); }
      if (!confirm('Put this map back to the original walls?')) return;
      const r = await api('/api/admin/maps', { id: mapSel, walls: null });
      if (!r.ok) return say(r.error || 'Could not reset.');
      MAPS[mapSel].walls.length = 0; MAPS[mapSel].walls.push(...r.walls); if (live.maps) delete live.maps[mapSel];
      rows = toRows(MAPS[mapSel].walls); say('Back to the original.'); paint();
    };
    const tryBtn = $el('button', '', 'Save & try it'); tryBtn.title = 'Saves the map, then starts a practice match on it with bots (the same as MMO)';
    tryBtn.onclick = async () => {
      if (problems().some((p) => p.includes('Too many'))) return say('Fix the problems first.');
      if (!tryMap) return say('Trying maps is not available here.');
      await save.onclick();
      if (/^Saved/.test(note.textContent)) { document.getElementById('devp')?.remove(); tryMap(mapSel); }
    };
    bar.append(save, tryBtn, copyBtn, reset); 
    exp.onclick = () => { const blob = new Blob([JSON.stringify({ aimArenaMap: 1, id: mapSel, name: m.name, walls: toWalls() }, null, 1)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${mapSel}-map.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
    imp.onclick = () => fileIn.click();
    fileIn.onchange = async () => { try { const j = JSON.parse(await fileIn.files[0].text()); if (!j || !Array.isArray(j.walls)) throw 0; rows = toRows(j.walls.map((w) => ({ kind: w.kind || 'cover', minX: +w.minX, maxX: +w.maxX, minZ: +w.minZ, maxZ: +w.maxZ, h: +w.h || 3, ramp: w.ramp, y0: +w.y0 || 0 }))); sel = -1; commit('Imported. Press Save map to keep it.'); } catch { say('That file is not a map from this editor.'); } fileIn.value = ''; };
    const key = (e) => {
      if (!document.getElementById('devp') || !cv.isConnected) { removeEventListener('keydown', key); return; }
      if (/INPUT|SELECT|TEXTAREA/.test((e.target || {}).tagName || '')) return;
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); undo.click(); }
      else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') { e.preventDefault(); redo.click(); }
      else if (e.code === 'Delete' && sel >= 0) { rows.splice(sel, 1); sel = -1; commit('Deleted.'); }
      else if (e.code === 'KeyD' && sel >= 0) { const r = rows[sel]; rows.push({ ...r, cx: r.cx + 2, cz: r.cz + 2 }); sel = rows.length - 1; commit('Duplicated.'); }
    };
    addEventListener('keydown', key);
    refresh();
  };

  // Game options: the global rules (speeds, damage, ammo ...); applied live to the next round for everyone
  const optionsPage = async () => {
    nav.innerHTML = ''; detail.innerHTML = '';
    nav.appendChild($el('div', 'dim', 'Rules that apply to every match.'));
    const j = await (await fetch('/api/tuning', { cache: 'no-store' })).json().catch(() => null);
    if (!j || !j.ok || !j.rulesInfo) { detail.textContent = 'Could not load the options.'; return; }
    const cur = { ...j.rulesBase, ...(j.rules || {}) };
    let group = '';
    for (const i of j.rulesInfo) {
      if (i.group !== group) { group = i.group; detail.appendChild($el('div', 'dsec', group)); }
      const row = $el('label', 'dsideRow', i.label), inp = document.createElement('input');
      inp.type = 'number'; inp.min = i.min; inp.max = i.max; inp.step = i.step; inp.value = cur[i.key]; inp.title = `${i.hint} Original: ${j.rulesBase[i.key]}`;
      inp.oninput = () => { const v = Number(inp.value); if (Number.isFinite(v)) cur[i.key] = v; row.classList.toggle('chg', cur[i.key] !== j.rulesBase[i.key]); };
      row.classList.toggle('chg', cur[i.key] !== j.rulesBase[i.key]); row.append(inp, $el('small', 'dim', ' ' + i.hint));
      detail.appendChild(row);
    }
    const bar = $el('div', 'dsidebtns'), apply = $el('button', 'dgold', 'Apply to the game'), orig = $el('button', '', 'Back to original');
    apply.onclick = async () => { const r = await api('/api/admin/rules', { rules: cur }); if (!r.ok) return say(r.error || 'Could not save.'); applyRules(r.rules); say(`Applied (${Object.keys(r.rules).length} changed). New rounds use these numbers.`); };
    orig.onclick = async () => { if (!confirm('Put every game option back to the original?')) return; const r = await api('/api/admin/rules', { rules: {} }); if (!r.ok) return say(r.error || 'Could not reset.'); applyRules({}); say('Back to the original.'); optionsPage(); };
    bar.append(apply, orig); detail.appendChild(bar);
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
    say('Saving…'); const r = await api('/api/admin/tuning', { tune });
    if (!r.ok) return say(r.error || 'Could not save.');
    if (assetDiff()) {
      const ra = await api('/api/admin/assets/active', { active: draftA.active, anim: draftA.anim });
      if (!ra.ok) return say(ra.error || 'Could not save the models and sounds.');
      saved.active = clone(ra.active); saved.anim = clone(ra.anim); draftA.active = clone(ra.active); draftA.anim = clone(ra.anim);
      await loadAssets();
    }
    for (const id of Object.keys(draft)) { const t = r.tune[id] || {}, b = baseOf(id); SPELLS[id].cd = t.cd || b.cd; SPELLS[id].cost = t.cost || b.cost; SPELLS[id].name = t.name || b.name; SPELLS[id].desc = t.desc || b.desc; if (ICON) ICON[id] = t.icon || (baseIcons && baseIcons[id]) || ICON[id]; }
    for (const id of Object.keys(draft)) liveVals[id] = { ...draft[id] };
    say('Kept. New matches use these numbers.'); paint();
  };
  back.onclick = async () => {
    if (!confirm('Put every skill back to its original numbers, names and icons?')) return;
    const r = await api('/api/admin/tuning', { tune: {} });
    if (!r.ok) return say(r.error || 'Could not reset.');
    const ra = await api('/api/admin/assets/active', { active: { body: null, gun: null, sounds: {} }, anim: {} });
    if (ra.ok) { saved.active = clone(ra.active); saved.anim = clone(ra.anim); draftA.active = clone(ra.active); draftA.anim = clone(ra.anim); await loadAssets(); }
    for (const id of Object.keys(draft)) { const b = baseOf(id); Object.assign(draft[id], b); SPELLS[id].cd = b.cd; SPELLS[id].cost = b.cost; SPELLS[id].name = b.name; SPELLS[id].desc = b.desc; if (ICON && baseIcons) ICON[id] = baseIcons[id]; liveVals[id] = { ...draft[id] }; }
    say('Everything is back to the original.'); paint();
  };
  resetPage.onclick = () => { for (const id of Object.keys(draft)) { const b = baseOf(id); if (page === 'icons') draft[id].icon = b.icon; else Object.assign(draft[id], b); } paint(); };
  changes.onclick = () => { const list = []; for (const id of Object.keys(draft)) for (const k of Object.keys(draft[id])) if (String(draft[id][k]) !== String(liveVals[id][k])) list.push(`${SPELLS[id].name}: ${k} ${liveVals[id][k]} → ${draft[id][k]}`); say(list.length ? list.slice(0, 6).join(' · ') + (list.length > 6 ? ` · +${list.length - 6} more` : '') : 'No changes yet.'); };

  // ---- Match tools
  toolsView.append($el('div', 'dsummary', 'Quick ways to try your changes. Maps and skills apply to the next match you start.'));
  const trow = $el('div', 'dacts');
  for (const [label, target] of [['Open practice range', 'rangebtn'], ['Watch live matches', 'watchbtn']]) { const b = $el('button', 'dgold', label); b.onclick = () => { root.remove(); document.getElementById(target).click(); }; trow.appendChild(b); }
  toolsView.appendChild(trow);
  sEdit.onclick = () => { sEdit.classList.add('on'); sTools.classList.remove('on'); editView.style.display = ''; toolsView.style.display = 'none'; };
  sTools.onclick = () => { sTools.classList.add('on'); sEdit.classList.remove('on'); editView.style.display = 'none'; toolsView.style.display = ''; };

  // =================================================================== ADMIN
  const ahead = $el('div', 'dahead'); const asum = $el('span', 'dasum', 'Loading…'); const refresh = $el('button', 'dsmall', '↻');
  ahead.append(asum, $el('span', 'dgrow'), refresh); admView.appendChild(ahead);
  const atabs = $el('div', 'databs'); const abody = $el('div', 'dabody'); admView.append(atabs, abody);
  let permOpen = ''; const permDraft = {}; // which dev is open in Permissions, and unsaved power edits
  const ATABS = [['dashboard', 'Dashboard'], ['players', 'Players'], ...(may('players') || may('ratings') ? [['accounts', 'Accounts']] : []), ...(may('moderate') ? [['moderation', 'Moderation']] : []), ...(may('maintain') ? [['announce', 'Announce']] : []),
    ...(may('botmatch') || may('botadmin') || may('botnames') ? [['bots', 'Bots']] : []), ['requests', 'Requests'], ...(may('maintain') || may('hudall') || may('redeploy') ? [['server', 'Server']] : []), ...(powers === null ? [['permissions', 'Permissions']] : []), ['log', 'Log']];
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
    for (const [id, label] of ATABS) { const b = $el('button', 'dpage' + (id === atab ? ' on' : ''), label); b.onclick = () => { atab = id; paintAdmin(); }; atabs.appendChild(b); }
    abody.innerHTML = '';
    if (!data) { abody.appendChild($el('div', 'dim', 'Loading…')); return; }
    if (atab === 'dashboard') {
      const cards = $el('div', 'dcards');
      const up = data.uptime >= 3600 ? `${Math.floor(data.uptime / 3600)} h` : `${Math.max(1, Math.round(data.uptime / 60))} min`;
      for (const [n, l] of [[data.online.length, 'Online'], [data.rooms, 'Live matches'], [(data.bans || []).length, 'Active bans'], [data.edits.skills, 'Skills changed'], [data.edits.maps, 'Maps changed'], [up, 'Uptime']]) { const c = $el('div', 'dcard2'); c.append($el('b', '', String(n)), $el('small', '', l)); cards.appendChild(c); }
      abody.appendChild(cards);
      abody.appendChild($el('h4', '', `Online now (${data.online.length})`));
      abody.appendChild(tbl(['Name', 'Account', 'Room'], data.online.map((o) => [o.name, o.uid || 'guest', `${o.room} (${o.mode})`]), 'Nobody is online.'));
      abody.appendChild($el('h4', '', 'Recent actions'));
      abody.appendChild(tbl(['When', 'What'], data.log.slice().reverse().slice(0, 12).map((e) => [new Date(e.t).toLocaleString(), `${esc(e.who)}: ${esc(e.kind)} ${esc(e.detail)}`]), 'Nothing yet.'));
    } else if (['accounts', 'bots', 'requests', 'server'].includes(atab)) {
      staffTab(atab, abody, { api, say: (t) => { asum.textContent = t; }, may, MAPS, TEAM_MAP_IDS, FFA_MAP_IDS, watch, tbl, reload: loadAdmin });
    } else if (atab === 'players') {
      abody.appendChild(tbl(['Name', 'Account', 'IP hash', 'Room', ''], data.online.map((o) => { const w = $el('span'); if (o.uid) { const b = $el('button', 'dsmall', 'Ban account'); b.onclick = () => doBan('user', o.uid); w.appendChild(b); } const b2 = $el('button', 'dsmall', 'Ban IP'); b2.onclick = () => doBan('ip', o.ip); w.appendChild(b2); return [o.name, o.uid || 'guest', o.ip, `${o.room} (${o.mode})`, w]; }), 'Nobody is online right now.'));
    } else if (atab === 'moderation') {
      abody.appendChild($el('h4', '', 'Active bans'));
      abody.appendChild(tbl(['Type', 'Id', 'Until', 'Reason', ''], (data.bans || []).map((b) => { const u = $el('button', 'dsmall', 'Unban'); u.onclick = async () => { await api('/api/admin/unban', { type: b.type, id: b.id }); loadAdmin(); }; return [b.type, b.id, b.until ? new Date(b.until).toLocaleString() : 'permanent', b.reason, u]; }), 'No active bans.'));
      abody.appendChild($el('h4', '', 'Ban someone'));
      const f = $el('div', 'dacts'); const ty = document.createElement('select'); ty.innerHTML = '<option value="user">Account</option><option value="ip">IP hash</option>';
      const id = $el('input'); id.type = 'text'; id.placeholder = 'account name or IP hash'; const hr = $el('input'); hr.type = 'number'; hr.placeholder = 'hours (0 = permanent)'; hr.style.width = '150px'; const rs = $el('input'); rs.type = 'text'; rs.placeholder = 'reason'; rs.style.flex = '1';
      const go = $el('button', 'dgold', 'Ban'); go.onclick = async () => { const r = await api('/api/admin/ban', { type: ty.value, id: id.value, hours: Number(hr.value) || 0, reason: rs.value }); asum.textContent = r.ok ? 'Banned.' : (r.error || 'Failed.'); loadAdmin(); };
      f.append(ty, id, hr, rs, go); abody.appendChild(f);
    } else if (atab === 'announce') {
      abody.appendChild($el('div', 'dsummary', 'A banner for players, in Aim Arena, MMO Arena, or both.'));
      const f = $el('div', 'dacts'); const tx = $el('input'); tx.type = 'text'; tx.maxLength = 200; tx.placeholder = 'Announcement'; tx.style.flex = '1';
      const to = document.createElement('select'); to.innerHTML = '<option value="aim">Aim Arena</option><option value="mmo">MMO Arena</option><option value="both">Both games</option>';
      const go = $el('button', 'dgold', 'Send'); go.onclick = async () => { asum.textContent = 'Sending…'; const r = await api('/api/admin/announce', { text: tx.value, target: to.value }); asum.textContent = r.ok ? ('Announcement sent. ' + (r.note || '')) : (r.error || 'Failed.'); if (r.ok) tx.value = ''; };
      f.append(tx, to, go); abody.appendChild(f);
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
    } else {
      abody.appendChild(tbl(['When', 'Type', 'Who', 'Detail'], data.log.slice().reverse().map((e) => [new Date(e.t).toLocaleString(), esc(e.kind) + (e.flag ? ' / ' + esc(e.flag) : ''), esc(e.who), esc(e.detail)]), 'Nothing logged yet.'));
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
  root.addEventListener('mousedown', (e) => { if (e.target === root) root.remove(); });
  { const obs = new MutationObserver(() => { if (!root.isConnected) { applyKnightAnim(saved.anim); obs.disconnect(); } }); obs.observe(document.body, { childList: true }); } // unsaved animation tests do not stay on after the panel closes
  addEventListener('keydown', function esc2(e) { if (e.code === 'Escape' && document.getElementById('devp')) { root.remove(); } if (!document.getElementById('devp')) removeEventListener('keydown', esc2); });
  document.body.appendChild(root);
  paint(); showTop(tab === 'admin' ? 'admin' : 'dev');
}
