// Staff panel (owner only), laid out like MMO Arena's: Dev | Admin tabs, a step row of pages, a searchable list on the left and the
// editor on the right. The pages are made for Aim Arena's assets: skills, icons and maps (and, on Admin, players, bans, announcements).
let baseIcons = null;

export async function loadTuning(SPELLS, MAPS, ICON) {
  try {
    if (ICON && !baseIcons) baseIcons = { ...ICON };
    const j = await (await fetch('/api/tuning', { cache: 'no-store' })).json();
    if (!j || !j.ok) return null;
    if (MAPS) for (const [id, walls] of Object.entries(j.maps || {})) if (MAPS[id]) { MAPS[id].walls.length = 0; MAPS[id].walls.push(...walls); }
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
const KINDS = ['cover', 'low', 'shield', 'temple'];
const COLORS = { cover: '#8a7a5a', low: '#5a7a8a', shield: '#6a5aa0', temple: '#a07a3a' };

export async function openDevPanel({ SPELLS, MAPS, ICON, token, tab = 'dev' }) {
  if (document.getElementById('devp')) return;
  const live = await loadTuning(SPELLS, MAPS, ICON);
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
  const pending = () => { let n = 0; for (const id of Object.keys(draft)) for (const k of Object.keys(draft[id])) if (String(draft[id][k]) !== String(liveVals[id][k])) n++; return n; };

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

  const PAGES = [['What they do', [['skills', 'Skills']]], ['Look', [['icons', 'Icon edit']]], ['World', [['maps', 'Maps']]]];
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
  let rows = [], focus = -1, cv = null;
  const toRows = (walls) => walls.map((w) => ({ kind: w.kind, cx: +((w.minX + w.maxX) / 2).toFixed(2), cz: +((w.minZ + w.maxZ) / 2).toFixed(2), w: +(w.maxX - w.minX).toFixed(2), d: +(w.maxZ - w.minZ).toFixed(2), h: w.h }));
  const toWalls = () => rows.map((r) => ({ kind: r.kind, minX: r.cx - r.w / 2, maxX: r.cx + r.w / 2, minZ: r.cz - r.d / 2, maxZ: r.cz + r.d / 2, h: r.h }));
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
    for (const [title, ffa] of [['Team maps', false], ['Free-for-all maps', true]]) {
      const ids = Object.keys(MAPS).filter((id) => !!MAPS[id].ffa === ffa && (!q || MAPS[id].name.toLowerCase().includes(q)));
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
  const mapDetail = () => {
    detail.innerHTML = '';
    const m = MAPS[mapSel]; if (!m) return;
    if (!rows.length && m.walls.length) rows = toRows(m.walls);
    const head = $el('div', 'dhead'); head.appendChild($el('div', 'dtitle', m.name)); detail.appendChild(head);
    detail.appendChild($el('div', 'dsummary', `${m.tagline || ''} · size ${m.size * 2} m · ${m.ffa ? 'free-for-all' : 'teams'}. Blue and red dots are the team spawns. Maps are symmetric: a twin is the same wall on the opposite side.`));
    const wrap = $el('div', 'dmapwrap');
    cv = document.createElement('canvas'); cv.width = 320; cv.height = 320; cv.className = 'dmapcv';
    const tbl = $el('div', 'dwalls'); wrap.append(cv, tbl); detail.appendChild(wrap);
    const paintRows = () => {
      tbl.innerHTML = '';
      const t = document.createElement('table'); t.innerHTML = '<tr><th>#</th><th>Kind</th><th>X</th><th>Z</th><th>Wide</th><th>Deep</th><th>High</th><th></th></tr>';
      rows.forEach((r, i) => {
        const tr = document.createElement('tr'); tr.appendChild($el('td', '', String(i + 1)));
        const ks = document.createElement('select'); for (const k of KINDS) { const o = document.createElement('option'); o.value = k; o.textContent = k; ks.appendChild(o); }
        ks.value = r.kind; ks.onchange = () => { r.kind = ks.value; drawMap(); }; const ck = document.createElement('td'); ck.appendChild(ks); tr.appendChild(ck);
        for (const [key, mn, mx, st] of [['cx', -80, 80, 0.5], ['cz', -80, 80, 0.5], ['w', 0.5, 80, 0.5], ['d', 0.5, 80, 0.5], ['h', 0.4, 8, 0.25]]) {
          const td = document.createElement('td'); const inp = document.createElement('input'); inp.type = 'number'; inp.min = mn; inp.max = mx; inp.step = st; inp.value = r[key];
          inp.oninput = () => { const n = Number(inp.value); if (Number.isFinite(n)) { r[key] = n; drawMap(); } }; inp.onfocus = () => { focus = i; drawMap(); };
          td.appendChild(inp); tr.appendChild(td);
        }
        const del = document.createElement('td'); const x = $el('button', '', '✕'); x.onclick = () => { rows.splice(i, 1); focus = -1; paintRows(); drawMap(); }; del.appendChild(x); tr.appendChild(del);
        t.appendChild(tr);
      });
      tbl.appendChild(t);
    };
    const acts = $el('div', 'dacts');
    const twin = $el('label', 'dtwin'); const tw = document.createElement('input'); tw.type = 'checkbox'; tw.checked = true; twin.append(tw, ' twin');
    const add = $el('button', '', '+ Wall'), save = $el('button', 'dgold', 'Save map'), reset = $el('button', '', 'Reset map');
    add.onclick = () => { rows.push({ kind: 'cover', cx: 0, cz: 0, w: 3, d: 3, h: 3 }); if (tw.checked) rows.push({ kind: 'cover', cx: 0, cz: 0, w: 3, d: 3, h: 3, twin: true }); focus = rows.length - 1; paintRows(); drawMap(); say('New wall at the centre: change its X and Z. A twin is placed opposite (X and Z negated) when you save.'); };
    save.onclick = async () => {
      for (let i = 0; i < rows.length; i++) if (rows[i].twin) { const p = rows[i - 1]; if (p) rows[i] = { ...p, cx: -p.cx, cz: -p.cz }; }
      say('Saving…'); const r = await api('/api/admin/maps', { id: mapSel, walls: toWalls() });
      if (!r.ok) return say(r.error || 'Could not save.');
      MAPS[mapSel].walls.length = 0; MAPS[mapSel].walls.push(...r.walls); live.maps = { ...(live.maps || {}), [mapSel]: r.walls };
      rows = toRows(MAPS[mapSel].walls); say('Saved. The next match on this map uses these walls.'); paint();
    };
    reset.onclick = async () => {
      if (!confirm('Put this map back to the original walls?')) return;
      const r = await api('/api/admin/maps', { id: mapSel, walls: null });
      if (!r.ok) return say(r.error || 'Could not reset.');
      MAPS[mapSel].walls.length = 0; MAPS[mapSel].walls.push(...r.walls); if (live.maps) delete live.maps[mapSel];
      rows = toRows(MAPS[mapSel].walls); say('Back to the original.'); paint();
    };
    acts.append(twin, add, save, reset); detail.appendChild(acts);
    paintRows(); drawMap();
  };

  const paint = () => {
    paintSteps(); refreshCount();
    resetPage.style.display = page === 'maps' ? 'none' : '';
    if (page === 'maps') { mapNav(); mapDetail(); } else { skillNav(); if (page === 'icons') iconDetail(); else skillDetail(); }
  };
  search.oninput = () => { if (page === 'maps') mapNav(); else skillNav(); };

  keep.onclick = async () => {
    const tune = {};
    for (const [id, d] of Object.entries(draft)) tune[id] = { cd: d.cd, cost: d.cost, name: d.name, desc: d.desc, icon: d.icon };
    say('Saving…'); const r = await api('/api/admin/tuning', { tune });
    if (!r.ok) return say(r.error || 'Could not save.');
    for (const id of Object.keys(draft)) { const t = r.tune[id] || {}, b = baseOf(id); SPELLS[id].cd = t.cd || b.cd; SPELLS[id].cost = t.cost || b.cost; SPELLS[id].name = t.name || b.name; SPELLS[id].desc = t.desc || b.desc; if (ICON) ICON[id] = t.icon || (baseIcons && baseIcons[id]) || ICON[id]; }
    for (const id of Object.keys(draft)) liveVals[id] = { ...draft[id] };
    say('Kept. New matches use these numbers.'); paint();
  };
  back.onclick = async () => {
    if (!confirm('Put every skill back to its original numbers, names and icons?')) return;
    const r = await api('/api/admin/tuning', { tune: {} });
    if (!r.ok) return say(r.error || 'Could not reset.');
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
  const ATABS = [['dashboard', 'Dashboard'], ['players', 'Players'], ['moderation', 'Moderation'], ['announce', 'Announce'], ['permissions', 'Permissions'], ['log', 'Log']];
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
  addEventListener('keydown', function esc2(e) { if (e.code === 'Escape' && document.getElementById('devp')) { root.remove(); } if (!document.getElementById('devp')) removeEventListener('keydown', esc2); });
  document.body.appendChild(root);
  paint(); showTop(tab === 'admin' ? 'admin' : 'dev');
}
