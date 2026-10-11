// Dev panel (owner only): rebalance skills without an update. Saved on the server, applied to everyone's next match.
export async function loadTuning(SPELLS) {
  try {
    const j = await (await fetch('/api/tuning', { cache: 'no-store' })).json();
    if (!j || !j.ok) return null;
    for (const [id, o] of Object.entries(j.tune || {})) if (SPELLS[id]) { if (o.cd) SPELLS[id].cd = o.cd; if (o.cost) SPELLS[id].cost = o.cost; }
    return j;
  } catch { return null; }
}

export async function openDevPanel({ SPELLS, token }) {
  if (document.getElementById('devp')) return;
  const j = await loadTuning(SPELLS);
  const base = (j && j.base) || {};
  const root = document.createElement('div');
  root.id = 'devp';
  const card = document.createElement('div');
  card.className = 'dcard';
  root.appendChild(card);
  const h = document.createElement('h2'); h.textContent = 'DEV PANEL'; card.appendChild(h);
  const tabs = document.createElement('div'); tabs.className = 'dtabs';
  const tSk = document.createElement('button'); tSk.textContent = 'Skills'; tSk.className = 'on'; tabs.appendChild(tSk);
  card.appendChild(tabs);
  const body = document.createElement('div'); body.className = 'dbody'; card.appendChild(body);
  const foot = document.createElement('div'); foot.className = 'dfoot'; card.appendChild(foot);
  const msg = document.createElement('span'); msg.className = 'msg'; foot.appendChild(msg);
  const mk = (t, fn) => { const b = document.createElement('button'); b.textContent = t; b.onclick = fn; foot.appendChild(b); return b; };

  const table = document.createElement('table');
  table.innerHTML = '<tr><th>Skill</th><th>Cooldown (s)</th><th>Cost (1-5)</th><th></th></tr>';
  const inputs = {};
  for (const [id, sp] of Object.entries(SPELLS)) {
    const b = base[id] || { cd: sp.cd, cost: sp.cost };
    const tr = document.createElement('tr');
    const name = document.createElement('td'); name.textContent = sp.name; tr.appendChild(name);
    const mkIn = (val, def, min, max, step) => {
      const td = document.createElement('td'); const i = document.createElement('input');
      i.type = 'number'; i.min = min; i.max = max; i.step = step; i.value = val;
      const mark = () => i.classList.toggle('chg', Number(i.value) !== def);
      i.oninput = mark; mark(); td.appendChild(i); tr.appendChild(td); return i;
    };
    const cd = mkIn(sp.cd, b.cd, 1, 120, 0.5), cost = mkIn(sp.cost, b.cost, 1, 5, 1);
    inputs[id] = { cd, cost, b };
    const d = document.createElement('td'); d.className = 'dim'; d.textContent = `default ${b.cd}s / ${b.cost}`; tr.appendChild(d);
    table.appendChild(tr);
  }
  body.appendChild(table);
  const collect = () => {
    const tune = {};
    for (const [id, o] of Object.entries(inputs)) tune[id] = { cd: Number(o.cd.value), cost: Number(o.cost.value) };
    return tune;
  };
  const send = async (tune) => {
    msg.textContent = 'Saving...';
    try {
      const r = await (await fetch('/api/admin/tuning', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token() }, body: JSON.stringify({ tune }) })).json();
      if (!r.ok) { msg.textContent = r.error || 'Could not save.'; return null; }
      for (const [id, o] of Object.entries(inputs)) {
        const t = r.tune[id] || {};
        SPELLS[id].cd = t.cd || o.b.cd; SPELLS[id].cost = t.cost || o.b.cost;
      }
      msg.textContent = 'Saved. New matches use these numbers.';
      return r;
    } catch { msg.textContent = 'Could not reach the server.'; return null; }
  };
  mk('Save', () => send(collect()));
  mk('Reset to defaults', async () => {
    const r = await send({});
    if (r) for (const o of Object.values(inputs)) { o.cd.value = o.b.cd; o.cost.value = o.b.cost; o.cd.classList.remove('chg'); o.cost.classList.remove('chg'); }
  });
  mk('Close', () => root.remove());
  root.addEventListener('keydown', (e) => { if (e.code === 'Escape') root.remove(); });
  document.body.appendChild(root);
}
