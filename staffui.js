// The dev panel's staff tabs that sit on top of Aim's own features: Bots (bot battles, skill levels, names), Requests (notes and the
// suggestion box), Server (maintenance, HUD default for everyone, redeploy) and the account search with rating tools.
// Each one only shows what the dev's powers allow (devpowers.js); the server checks every call again.
const $el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const input = (type, ph, w) => { const i = $el('input'); i.type = type; if (ph) i.placeholder = ph; if (w) i.style.width = w; return i; };
const sel = (opts) => { const s = document.createElement('select'); for (const [v, t] of opts) { const o = document.createElement('option'); o.value = v; o.textContent = t; s.appendChild(o); } return s; };

export function staffTab(tab, body, k) {
  const { api, say, may, MAPS, TEAM_MAP_IDS, FFA_MAP_IDS, watch, tbl, reload, owner } = k;
  if (tab === 'matches') return matchesTab(body, { api, say, may, tbl, watch, owner });
  if (tab === 'bots') return botsTab(body, { api, say, may, MAPS, TEAM_MAP_IDS, FFA_MAP_IDS, watch });
  if (tab === 'requests') return requestsTab(body, { api, say, tbl });
  if (tab === 'server') return serverTab(body, { api, say, may });
  if (tab === 'accounts') return accountsTab(body, { api, say, may, tbl, reload, owner });
}

async function botsTab(body, { api, say, may, MAPS, TEAM_MAP_IDS, FFA_MAP_IDS, watch }) {
  if (may('botmatch')) {
    body.appendChild($el('h4', '', 'Bot battle'));
    body.appendChild($el('div', 'dsummary', 'Bots against bots on any map, watched live. Use the spectator bar to follow, fly, record, or take over a bot.'));
    const row = $el('div', 'dacts');
    const mode = sel([['2', '2 v 2'], ['3', '3 v 3'], ['ffa', 'Free-for-all']]);
    const map = document.createElement('select');
    const fill = () => { map.innerHTML = ''; for (const id of mode.value === 'ffa' ? FFA_MAP_IDS : TEAM_MAP_IDS) { const o = document.createElement('option'); o.value = id; o.textContent = MAPS[id].name; map.appendChild(o); } };
    fill(); mode.onchange = fill;
    const lvl = sel([['easy', 'Easy bots'], ['normal', 'Normal bots'], ['hard', 'Hard bots'], ['insane', 'Insane bots']]); lvl.value = 'hard';
    const go = $el('button', 'dgold', 'Start and watch');
    go.onclick = async () => { say('Starting…'); const r = await api('/api/admin/botmatch', { mode: mode.value === 'ffa' ? 'ffa' : Number(mode.value), map: map.value, bots: lvl.value }); if (!r.ok) return say(r.error || 'Could not start.'); document.getElementById('devp')?.remove(); watch(r.room); };
    row.append(mode, map, lvl, go); body.appendChild(row);
  }
  if (may('botadmin')) {
    body.appendChild($el('h4', '', 'Bot skill levels'));
    body.appendChild($el('div', 'dsummary', 'How well each level aims: a bot gets a random skill between the two numbers (0 misses a lot, 1 never misses and reacts fastest). Ranked always uses Normal.'));
    const r = await api('/api/admin/botlevels', null, 'GET'); const levels = r.levels || {}; const draft = JSON.parse(JSON.stringify(levels));
    const grid = $el('div'); grid.style.cssText = 'display:grid;grid-template-columns:90px 110px 110px auto;gap:6px 10px;align-items:center;max-width:560px';
    for (const id of Object.keys(levels)) {
      const lo = input('number', '', '100px'), hi = input('number', '', '100px'); for (const x of [lo, hi]) { x.min = 0; x.max = 1; x.step = 0.01; }
      lo.value = draft[id][0]; hi.value = draft[id][1]; lo.onchange = () => { draft[id][0] = Number(lo.value); }; hi.onchange = () => { draft[id][1] = Number(hi.value); };
      grid.append($el('b', '', id[0].toUpperCase() + id.slice(1)), lo, hi, $el('span', 'dim', `was ${r.base[id][0]} to ${r.base[id][1]}`));
    }
    body.appendChild(grid);
    const bar = $el('div', 'dacts'); const sv = $el('button', 'dgold', 'Save levels'), rs = $el('button', 'dsmall', 'Back to the defaults');
    sv.onclick = async () => { const x = await api('/api/admin/botlevels', { levels: draft }); say(x.ok ? 'Saved. New bot matches use these.' : (x.error || 'Failed.')); };
    rs.onclick = async () => { const x = await api('/api/admin/botlevels', { levels: null }); say(x.ok ? 'Back to the defaults.' : (x.error || 'Failed.')); };
    bar.append(sv, rs); body.appendChild(bar);
  }
  if (may('botnames')) {
    body.appendChild($el('h4', '', 'Bot names'));
    const r = await api('/api/admin/botnames', null, 'GET');
    const ta = document.createElement('textarea'); ta.rows = 6; ta.style.cssText = 'width:100%;max-width:560px'; ta.value = (r.names || []).join('\n');
    body.appendChild($el('div', 'dsummary', 'One name per line (2 to 14 letters or numbers, at least 4 names). New matches use them.'));
    body.appendChild(ta);
    const bar = $el('div', 'dacts'); const sv = $el('button', 'dgold', 'Save names'), rs = $el('button', 'dsmall', 'Back to the defaults');
    sv.onclick = async () => { const x = await api('/api/admin/botnames', { names: ta.value.split('\n') }); if (x.ok) ta.value = x.names.join('\n'); say(x.ok ? 'Saved.' : (x.error || 'Failed.')); };
    rs.onclick = async () => { const x = await api('/api/admin/botnames', { names: [] }); if (x.ok) ta.value = x.names.join('\n'); say(x.ok ? 'Back to the defaults.' : (x.error || 'Failed.')); };
    bar.append(sv, rs); body.appendChild(bar);
  }
  if (!body.children.length) body.appendChild($el('div', 'dim', 'You have no bot powers.'));
}

async function requestsTab(body, { api, say, tbl }) {
  const draw = async () => {
    body.innerHTML = '';
    const r = await api('/api/admin/notes', null, 'GET');
    if (!r.ok) { body.appendChild($el('div', 'dim', r.error || 'Could not load.')); return; }
    body.appendChild($el('h4', '', 'Notes and requests'));
    if (r.canSend) {
      const row = $el('div', 'dacts'); const t = input('text', 'A note about a skill, or a change you want…'); t.style.flex = '1'; t.maxLength = 500;
      const go = $el('button', 'dgold', 'Send'); go.onclick = async () => { const x = await api('/api/admin/notes', { text: t.value }); say(x.ok ? 'Sent.' : (x.error || 'Failed.')); if (x.ok) draw(); };
      row.append(t, go); body.appendChild(row);
    }
    body.appendChild(tbl(['When', 'From', 'Note', ''], (r.notes || []).slice().reverse().map((n) => {
      const act = $el('span');
      if (r.canManage) {
        const d = $el('button', 'dsmall', n.done ? 'Reopen' : 'Done'); d.onclick = async () => { await api('/api/admin/notes/update', { id: n.id, done: !n.done }); draw(); };
        const x = $el('button', 'dsmall', '✕'); x.onclick = async () => { await api('/api/admin/notes/update', { id: n.id, delete: true }); draw(); };
        act.append(d, x);
      }
      return [new Date(n.at).toLocaleString(), n.by, (n.done ? '✔ ' : '') + n.text, act];
    }), 'No notes yet.'));
    const s = await api('/api/admin/suggestions', null, 'GET');
    if (s.ok) {
      body.appendChild($el('h4', '', 'Suggestion box'));
      body.appendChild(tbl(['When', 'From', 'Suggestion', ''], (s.suggestions || []).slice().reverse().map((n) => {
        const act = $el('span');
        if (s.canDelete) { const x = $el('button', 'dsmall', 'Delete'); x.onclick = async () => { await api('/api/admin/suggestions/delete', { id: n.id }); draw(); }; act.appendChild(x); }
        return [new Date(n.at).toLocaleString(), n.by, n.text, act];
      }), 'Nothing in the box.'));
    }
  };
  await draw();
}

async function serverTab(body, { api, say, may }) {
  if (may('maintain')) {
    body.appendChild($el('h4', '', 'Announcement'));
    body.appendChild($el('div', 'dsummary', 'A banner for players, in Aim Arena, MMO Arena, or both.'));
    const f = $el('div', 'dacts'); const tx = input('text', 'Announcement'); tx.maxLength = 200; tx.style.flex = '1';
    const to = sel([['aim', 'Aim Arena'], ['mmo', 'MMO Arena'], ['both', 'Both games']]);
    const go = $el('button', 'dgold', 'Send'); go.onclick = async () => { say('Sending…'); const r = await api('/api/admin/announce', { text: tx.value, target: to.value }); say(r.ok ? 'Announcement sent. ' + (r.note || '') : (r.error || 'Failed.')); if (r.ok) tx.value = ''; };
    f.append(tx, to, go); body.appendChild(f);
    body.appendChild($el('h4', '', 'Maintenance mode'));
    const m = await api('/api/admin/maintenance', null, 'GET');
    body.appendChild($el('div', 'dsummary', 'While it is on, nobody but staff can start or join a match. Players get your message.'));
    const row = $el('div', 'dacts'); const t = input('text', 'Message for players'); t.style.flex = '1'; t.maxLength = 160; t.value = (m.maint && m.maint.text) || '';
    const on = $el('button', 'dgold', m.maint && m.maint.on ? 'Switch off' : 'Switch on');
    on.onclick = async () => { const x = await api('/api/admin/maintenance', { on: !(m.maint && m.maint.on), text: t.value }); say(x.ok ? (x.maint.on ? 'Maintenance mode is on.' : 'Maintenance mode is off.') : (x.error || 'Failed.')); body.innerHTML = ''; serverTab(body, { api, say, may }); };
    row.append(t, on); body.appendChild(row);
  }
  if (may('hudall')) {
    body.appendChild($el('h4', '', 'HUD default for everyone'));
    body.appendChild($el('div', 'dsummary', 'Publishes your own HUD layout (made with the HUD editor in the menu) as the starting layout. Players who made their own keep it.'));
    const row = $el('div', 'dacts'); const pub = $el('button', 'dgold', 'Publish my layout'), clr = $el('button', 'dsmall', 'Clear the default');
    pub.onclick = async () => { let l = null; try { l = JSON.parse(localStorage.getItem('aimarena.hudlayout.v1') || 'null'); } catch { l = null; } if (!l || !Object.keys(l).length) return say('Your HUD is the standard one: change it with the HUD editor first.'); const x = await api('/api/admin/hudlayout', { layout: l }); say(x.ok ? 'Published.' : (x.error || 'Failed.')); };
    clr.onclick = async () => { const x = await api('/api/admin/hudlayout', { layout: null }); say(x.ok ? 'Cleared.' : (x.error || 'Failed.')); };
    row.append(pub, clr); body.appendChild(row);
  }
  if (may('redeploy')) {
    body.appendChild($el('h4', '', 'Redeploy'));
    const row = $el('div', 'dacts'); const b = $el('button', 'dgold', 'Redeploy the server');
    b.onclick = async () => { if (!confirm('Redeploy now? Everyone is disconnected for a minute or two.')) return; const x = await api('/api/admin/redeploy', {}); say(x.ok ? 'Redeploy started.' : (x.error || 'Failed.')); };
    row.appendChild(b); body.appendChild(row);
  }
  if (!body.children.length) body.appendChild($el('div', 'dim', 'You have no server powers.'));
}

async function accountsTab(body, { api, say, may, tbl, reload, owner }) {
  body.appendChild($el('h4', '', 'Find an account'));
  const row = $el('div', 'dacts'); const q = input('text', 'account name (empty = top players)'); const go = $el('button', 'dgold', 'Search');
  const out = $el('div'); row.append(q, go); body.append(row, out);
  const run = async () => {
    out.innerHTML = ''; const r = await api('/api/admin/players?q=' + encodeURIComponent(q.value.trim()), null, 'GET');
    if (!r.ok) { out.appendChild($el('div', 'dim', r.error || 'Failed.')); return; }
    out.appendChild(tbl(['Account', 'Rating', 'Kills', 'Deaths', 'Matches', 'Wins', 'XP', ''], r.rows.map((u) => {
      const act = $el('span');
      if (may('ratings') && !u.owner) {
        const sr = $el('button', 'dsmall', 'Set rating'); sr.onclick = async () => { const v = prompt(`New rating for ${u.username}`, String(u.rating)); if (v === null) return; const x = await api('/api/admin/player', { username: u.username, action: 'rating', value: Number(v) }); say(x.ok ? 'Saved.' : (x.error || 'Failed.')); run(); };
        const rs = $el('button', 'dsmall', 'Reset stats'); rs.onclick = async () => { if (!confirm(`Reset all of ${u.username}'s stats and rating?`)) return; const x = await api('/api/admin/player', { username: u.username, action: 'reset' }); say(x.ok ? 'Reset.' : (x.error || 'Failed.')); run(); };
        act.append(sr, rs);
      }
      if (may('moderate') && !u.owner) {
        const bn = $el('button', 'dsmall', u.banned ? 'Unban' : 'Ban');
        bn.onclick = async () => {
          if (u.banned) { const x = await api('/api/admin/unban', { type: 'user', id: u.username }); say(x.ok ? 'Unbanned.' : (x.error || 'Failed.')); return run(); }
          const reason = prompt(`Reason for banning ${u.username}?`, ''); if (reason === null) return; const hours = Number(prompt('Hours (0 = permanent)', '0')); if (!Number.isFinite(hours)) return;
          const x = await api('/api/admin/ban', { type: 'user', id: u.username, hours, reason }); say(x.ok ? 'Banned.' : (x.error || 'Failed.')); run();
        };
        act.appendChild(bn);
      }
      if (owner && !u.owner) { const dv = $el('button', 'dsmall', u.dev ? 'Remove dev' : 'Make dev'); dv.onclick = async () => { const x = await api('/api/admin/dev', { username: u.username, on: !u.dev }); say(x.ok ? (u.dev ? 'No longer a dev.' : 'Now a dev. Set their powers in Permissions.') : (x.error || 'Failed.')); run(); }; act.appendChild(dv); }
      return [u.username + (u.owner ? ' (owner)' : u.dev ? ' (dev)' : '') + (u.banned ? ' — BANNED' : ''), u.rating, u.kills, u.deaths, u.played, u.wins, u.xp, act];
    }), 'No accounts found.'));
  };
  go.onclick = run; q.onkeydown = (e) => { if (e.key === 'Enter') run(); };
  run();
}

async function matchesTab(body, { api, say, may, tbl, watch, owner }) {
  const draw = async () => {
    body.innerHTML = '';
    const r = await api('/api/admin/matches', null, 'GET');
    if (!r.ok) { body.appendChild($el('div', 'dim', r.error || 'Could not load.')); return; }
    const head = $el('div', 'dacts'); const rf = $el('button', 'dsmall', '↻ Refresh'); rf.style.alignSelf = 'center'; rf.onclick = draw; head.append($el('h4', '', `Live matches (${r.matches.length})`), rf); body.appendChild(head);
    body.appendChild(tbl(['Match', 'Map', 'Players', 'Round', 'Watching', ''], r.matches.map((m) => {
      const act = $el('span');
      const w = $el('button', 'dsmall', 'Spectate'); w.onclick = () => watch(m.id); act.appendChild(w);
      if (r.canStop) { const x = $el('button', 'dsmall', 'Stop'); x.onclick = async () => { if (!confirm(`End this ${m.mapName} match for everyone in it?`)) return; const z = await api('/api/admin/match/stop', { id: m.id }); say(z.ok ? 'Match ended.' : (z.error || 'Failed.')); setTimeout(draw, 400); }; act.appendChild(x); }
      return [`${m.mode === 'ffa' ? 'FFA' : m.mode + 'v' + m.mode}${m.ranked ? ' ranked' : ''}${m.priv ? ' private' : ''}${m.paused ? ' (paused)' : ''}`, m.mapName, m.humans.join(', ') + (m.bots ? ` +${m.bots} bots` : ''), `${m.round ?? ''} ${m.phase || ''}`, m.watching, act];
    }), 'No live matches.'));
  };
  await draw();
}
