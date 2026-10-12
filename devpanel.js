// Dev panel (owner only): rebalance skills without an update. Saved on the server, applied to everyone's next match.
export async function loadTuning(SPELLS, MAPS) {
  try {
    const j = await (await fetch('/api/tuning', { cache: 'no-store' })).json();
    if (!j || !j.ok) return null;
    if (MAPS) for (const [id, walls] of Object.entries(j.maps || {})) if (MAPS[id]) { MAPS[id].walls.length = 0; MAPS[id].walls.push(...walls); }
    for (const [id, o] of Object.entries(j.tune || {})) if (SPELLS[id]) { if (o.cd) SPELLS[id].cd = o.cd; if (o.cost) SPELLS[id].cost = o.cost; if (o.name) SPELLS[id].name = o.name; if (o.desc) SPELLS[id].desc = o.desc; }
    return j;
  } catch { return null; }
}

export async function openDevPanel({ SPELLS, MAPS, token }) {
  if (document.getElementById('devp')) return;
  const j = await loadTuning(SPELLS, MAPS);
  const base = (j && j.base) || {};
  const root = document.createElement('div');
  root.id = 'devp';
  const card = document.createElement('div');
  card.className = 'dcard';
  root.appendChild(card);
  const h = document.createElement('h2'); h.textContent = 'DEV PANEL'; card.appendChild(h);
  const tabs = document.createElement('div'); tabs.className = 'dtabs';
  const step = (t) => { const s = document.createElement('span'); s.className = 'dstep'; s.textContent = t; tabs.appendChild(s); };
  step('What they do:');
  const tSk = document.createElement('button'); tSk.textContent = 'Skills'; tSk.className = 'on'; tabs.appendChild(tSk);
  step('\u203a World:');
  const tMp = document.createElement('button'); tMp.textContent = 'Maps'; tabs.appendChild(tMp);
  card.appendChild(tabs);
  const body = document.createElement('div'); body.className = 'dbody'; card.appendChild(body);
  const foot = document.createElement('div'); foot.className = 'dfoot'; card.appendChild(foot);
  const msg = document.createElement('span'); msg.className = 'msg'; foot.appendChild(msg);
  const mk = (t, fn) => { const b = document.createElement('button'); b.textContent = t; b.onclick = fn; foot.appendChild(b); return b; };

  const pick = document.createElement('div'); pick.className = 'dpick';
  const psel = document.createElement('select');
  const allOpt = document.createElement('option'); allOpt.value = ''; allOpt.textContent = 'All skills'; psel.appendChild(allOpt);
  for (const [id, sp] of Object.entries(SPELLS)) { const o = document.createElement('option'); o.value = id; o.textContent = sp.name; psel.appendChild(o); }
  const plab = document.createElement('span'); plab.className = 'dim'; plab.textContent = 'Show';
  pick.append(plab, psel); body.appendChild(pick);
  const table = document.createElement('table');
  table.innerHTML = '<tr><th>Skill</th><th>Cooldown (s)</th><th>Cost (1-5)</th><th>Name</th><th></th></tr>';
  const inputs = {};
  for (const [id, sp] of Object.entries(SPELLS)) {
    const b = base[id] || { cd: sp.cd, cost: sp.cost };
    const tr = document.createElement('tr');
    tr.dataset.id = id;
    const name = document.createElement('td'); name.textContent = sp.name; tr.appendChild(name);
    const mkIn = (val, def, min, max, step) => {
      const td = document.createElement('td'); const i = document.createElement('input');
      i.type = 'number'; i.min = min; i.max = max; i.step = step; i.value = val;
      const mark = () => i.classList.toggle('chg', Number(i.value) !== def);
      i.oninput = mark; mark(); td.appendChild(i); tr.appendChild(td); return i;
    };
    const cd = mkIn(sp.cd, b.cd, 1, 120, 0.5), cost = mkIn(sp.cost, b.cost, 1, 5, 1);
    const nm = document.createElement('td'); const ni = document.createElement('input'); ni.type = 'text'; ni.maxLength = 24; ni.value = sp.name; ni.style.width = '120px'; nm.appendChild(ni); tr.appendChild(nm);
    const ds = document.createElement('tr'); ds.dataset.id = id; ds.className = 'ddesc'; const dc = document.createElement('td'); dc.colSpan = 5; const di = document.createElement('input'); di.type = 'text'; di.maxLength = 220; di.value = sp.desc; di.style.cssText = 'width:100%;font-size:12px'; dc.appendChild(di); ds.appendChild(dc);
    inputs[id] = { cd, cost, b, ni, di };
    const d = document.createElement('td'); d.className = 'dim'; d.textContent = `default ${b.cd}s / ${b.cost}`; tr.appendChild(d);
    table.appendChild(tr); table.appendChild(ds);
  }
  body.appendChild(table);
  psel.onchange = () => { for (const r of table.querySelectorAll('tr[data-id]')) r.style.display = !psel.value || r.dataset.id === psel.value ? '' : 'none'; };
  const collect = () => {
    const tune = {};
    for (const [id, o] of Object.entries(inputs)) tune[id] = { cd: Number(o.cd.value), cost: Number(o.cost.value), name: o.ni.value, desc: o.di.value };
    return tune;
  };
  const send = async (tune) => {
    msg.textContent = 'Saving...';
    try {
      const r = await (await fetch('/api/admin/tuning', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token() }, body: JSON.stringify({ tune }) })).json();
      if (!r.ok) { msg.textContent = r.error || 'Could not save.'; return null; }
      for (const [id, o] of Object.entries(inputs)) {
        const t = r.tune[id] || {};
        SPELLS[id].cd = t.cd || o.b.cd; SPELLS[id].cost = t.cost || o.b.cost; SPELLS[id].name = t.name || o.b.name || SPELLS[id].name; SPELLS[id].desc = t.desc || o.b.desc || SPELLS[id].desc;
      }
      msg.textContent = 'Saved. New matches use these numbers.';
      return r;
    } catch { msg.textContent = 'Could not reach the server.'; return null; }
  };
  mk('Save', () => send(collect()));
  mk('Reset to defaults', async () => {
    const r = await send({});
    if (r) for (const o of Object.values(inputs)) { if (o.b.name) { o.ni.value = o.b.name; o.di.value = o.b.desc; } o.cd.value = o.b.cd; o.cost.value = o.b.cost; o.cd.classList.remove('chg'); o.cost.classList.remove('chg'); }
  });
  mk('Close', () => root.remove()).dataset.keep = '1';
  const skillFoot = [...foot.children];
  const mapsBody = document.createElement('div'); mapsBody.className = 'dbody'; mapsBody.style.display = 'none'; card.insertBefore(mapsBody, foot);
  buildMaps(mapsBody, foot, msg, skillFoot, MAPS, token);
  const show = (which) => {
    const sk = which === 'skills';
    tSk.classList.toggle('on', sk); tMp.classList.toggle('on', !sk);
    body.style.display = sk ? '' : 'none'; mapsBody.style.display = sk ? 'none' : '';
    for (const c of skillFoot) c.style.display = (sk || c === msg || c.dataset.keep) ? '' : 'none';
    for (const c of foot.querySelectorAll('[data-maps]')) c.style.display = sk ? 'none' : '';
    msg.textContent = '';
  };
  tSk.onclick = () => show('skills'); tMp.onclick = () => show('maps'); show('skills');
  root.addEventListener('keydown', (e) => { if (e.code === 'Escape') root.remove(); });
  document.body.appendChild(root);
}

const KINDS = ['cover', 'low', 'shield', 'temple'];
const COLORS = { cover: '#8a7a5a', low: '#5a7a8a', shield: '#6a5aa0', temple: '#a07a3a' };

function buildMaps(box, foot, msg, skillFoot, MAPS, token) {
  const bar = document.createElement('div'); bar.className = 'row'; bar.style.cssText = 'display:flex;gap:8px;align-items:center;margin-bottom:8px';
  const sel = document.createElement('select');
  for (const [id, m] of Object.entries(MAPS)) { const o = document.createElement('option'); o.value = id; o.textContent = m.name + (m.ffa ? ' (free-for-all)' : ''); sel.appendChild(o); }
  const lab = document.createElement('span'); lab.className = 'dim'; lab.textContent = 'Map';
  bar.append(lab, sel); box.appendChild(bar);
  const wrap = document.createElement('div'); wrap.style.cssText = 'display:flex;gap:12px;align-items:flex-start;flex-wrap:wrap';
  const cv = document.createElement('canvas'); cv.width = 330; cv.height = 330; cv.style.cssText = 'position:static;inset:auto;width:330px;height:330px;border:1px solid #3a352c;border-radius:8px;background:#0d0e12;flex:none';
  const tbl = document.createElement('div'); tbl.style.cssText = 'flex:1;min-width:300px;max-height:46vh;overflow:auto';
  wrap.append(cv, tbl); box.appendChild(wrap);
  const hint = document.createElement('div'); hint.className = 'dim'; hint.style.marginTop = '6px';
  hint.textContent = 'Walls are drawn from above (the model faces up the screen). Maps are symmetric: tick "twin" to add the opposite wall too. Changes apply to the next match.';
  box.appendChild(hint);

  let rows = [], cur = '', focus = -1;
  const toRows = (walls) => walls.map((w) => ({ kind: w.kind, cx: +((w.minX + w.maxX) / 2).toFixed(2), cz: +((w.minZ + w.maxZ) / 2).toFixed(2), w: +(w.maxX - w.minX).toFixed(2), d: +(w.maxZ - w.minZ).toFixed(2), h: w.h }));
  const toWalls = () => rows.map((r) => ({ kind: r.kind, minX: r.cx - r.w / 2, maxX: r.cx + r.w / 2, minZ: r.cz - r.d / 2, maxZ: r.cz + r.d / 2, h: r.h }));
  const draw = () => {
    const m = MAPS[cur]; if (!m) return;
    const g = cv.getContext('2d'), S = cv.width, sc = (S - 20) / (2 * m.size);
    const X = (x) => 10 + (x + m.size) * sc, Z = (z) => 10 + (z + m.size) * sc;
    g.clearRect(0, 0, S, S);
    g.strokeStyle = '#3a352c'; g.strokeRect(X(-m.size), Z(-m.size), 2 * m.size * sc, 2 * m.size * sc);
    rows.forEach((r, i) => {
      g.fillStyle = COLORS[r.kind] || '#8a7a5a'; g.globalAlpha = i === focus ? 1 : 0.75;
      g.fillRect(X(r.cx - r.w / 2), Z(r.cz - r.d / 2), r.w * sc, r.d * sc);
      if (i === focus) { g.globalAlpha = 1; g.strokeStyle = '#ffd24a'; g.lineWidth = 2; g.strokeRect(X(r.cx - r.w / 2), Z(r.cz - r.d / 2), r.w * sc, r.d * sc); g.lineWidth = 1; }
    });
    g.globalAlpha = 1;
    for (const sp of m.spawns || []) { g.fillStyle = '#3b82ff'; g.beginPath(); g.arc(X(sp.x), Z(sp.z), 3.5, 0, 7); g.fill(); g.fillStyle = '#ff5436'; g.beginPath(); g.arc(X(-sp.x), Z(-sp.z), 3.5, 0, 7); g.fill(); }
    for (const sp of m.ffaSpawns || []) { g.fillStyle = '#5be08d'; g.beginPath(); g.arc(X(sp.x), Z(sp.z), 3, 0, 7); g.fill(); }
  };
  const num = (v, key, min, max, step, r) => { const i = document.createElement('input'); i.type = 'number'; i.min = min; i.max = max; i.step = step; i.value = v; i.style.width = '62px'; i.oninput = () => { const n = Number(i.value); if (Number.isFinite(n)) { r[key] = n; draw(); } }; i.onfocus = () => { focus = rows.indexOf(r); draw(); }; return i; };
  const paint = () => {
    tbl.innerHTML = '';
    const t = document.createElement('table');
    t.innerHTML = '<tr><th>#</th><th>Kind</th><th>X</th><th>Z</th><th>Wide</th><th>Deep</th><th>High</th><th></th></tr>';
    rows.forEach((r, i) => {
      const tr = document.createElement('tr'); const c0 = document.createElement('td'); c0.textContent = i + 1; tr.appendChild(c0);
      const ck = document.createElement('td'); const ks = document.createElement('select'); for (const k of KINDS) { const o = document.createElement('option'); o.value = k; o.textContent = k; ks.appendChild(o); } ks.value = r.kind; ks.onchange = () => { r.kind = ks.value; draw(); }; ck.appendChild(ks); tr.appendChild(ck);
      for (const [key, mn, mx, st] of [['cx', -80, 80, 0.5], ['cz', -80, 80, 0.5], ['w', 0.5, 80, 0.5], ['d', 0.5, 80, 0.5], ['h', 0.4, 8, 0.25]]) { const td = document.createElement('td'); td.appendChild(num(r[key], key, mn, mx, st, r)); tr.appendChild(td); }
      const del = document.createElement('td'); const b = document.createElement('button'); b.textContent = '\u2715'; b.onclick = () => { rows.splice(i, 1); focus = -1; paint(); draw(); }; del.appendChild(b); tr.appendChild(del);
      t.appendChild(tr);
    });
    tbl.appendChild(t);
  };
  const load = () => { cur = sel.value; rows = toRows(MAPS[cur].walls); focus = -1; paint(); draw(); };
  sel.onchange = load;
  const mk = (t, fn) => { const b = document.createElement('button'); b.textContent = t; b.dataset.maps = '1'; b.onclick = fn; foot.appendChild(b); return b; };
  const twin = document.createElement('label'); twin.dataset.maps = '1'; twin.style.cssText = 'display:flex;gap:4px;align-items:center;font-size:12px';
  const tw = document.createElement('input'); tw.type = 'checkbox'; tw.checked = true; twin.append(tw, 'twin'); foot.appendChild(twin);
  mk('Add wall', () => { rows.push({ kind: 'cover', cx: 0, cz: 0, w: 3, d: 3, h: 3 }); if (tw.checked) rows.push({ kind: 'cover', cx: 0, cz: 0, w: 3, d: 3, h: 3, twin: true }); focus = rows.length - 1; paint(); draw(); msg.textContent = 'New wall(s) at the centre: change their X and Z. A twin is placed opposite (X and Z negated) when you save.'; });
  mk('Save map', async () => {
    // twins: a row marked twin mirrors the row before it
    for (let i = 0; i < rows.length; i++) if (rows[i].twin) { const p = rows[i - 1]; if (p) rows[i] = { ...p, cx: -p.cx, cz: -p.cz }; }
    msg.textContent = 'Saving...';
    try {
      const r = await (await fetch('/api/admin/maps', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token() }, body: JSON.stringify({ id: cur, walls: toWalls() }) })).json();
      if (!r.ok) { msg.textContent = r.error || 'Could not save.'; return; }
      MAPS[cur].walls.length = 0; MAPS[cur].walls.push(...r.walls);
      rows = toRows(MAPS[cur].walls); paint(); draw();
      msg.textContent = 'Saved. The next match on this map uses these walls.';
    } catch { msg.textContent = 'Could not reach the server.'; }
  });
  mk('Reset map', async () => {
    if (!confirm('Put this map back to the original walls?')) return;
    try {
      const r = await (await fetch('/api/admin/maps', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token() }, body: JSON.stringify({ id: cur, walls: null }) })).json();
      if (!r.ok) { msg.textContent = r.error || 'Could not reset.'; return; }
      MAPS[cur].walls.length = 0; MAPS[cur].walls.push(...r.walls);
      rows = toRows(MAPS[cur].walls); paint(); draw(); msg.textContent = 'Back to the original.';
    } catch { msg.textContent = 'Could not reach the server.'; }
  });
  load();
}
