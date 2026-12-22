// The dev panel's staff tabs that sit on top of Aim's own features: Bots (bot battles, skill levels, names), Requests (notes and the
// suggestion box), Server (maintenance, HUD default for everyone, redeploy) and the account search with rating tools.
// Each one only shows what the dev's powers allow (devpowers.js); the server checks every call again.
const $el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const input = (type, ph, w) => { const i = $el('input'); i.type = type; if (ph) i.placeholder = ph; if (w) i.style.width = w; return i; };
const sel = (opts) => { const s = document.createElement('select'); for (const [v, t] of opts) { const o = document.createElement('option'); o.value = v; o.textContent = t; s.appendChild(o); } return s; };

export function staffTab(tab, body, k) {
  const { api, say, may, MAPS, TEAM_MAP_IDS, FFA_MAP_IDS, watch, tbl, reload, owner, token } = k;
  if (tab === 'matches') return matchesTab(body, { api, say, may, tbl, watch, owner });
  if (tab === 'bots') return botsTab(body, { api, say, may, MAPS, TEAM_MAP_IDS, FFA_MAP_IDS, watch, owner });
  if (tab === 'requests') return requestsTab(body, { api, say, tbl });
  if (tab === 'server') return serverTab(body, { api, say, may });
  if (tab === 'time') return timeTab(body, { api, say, tbl });
  if (tab === 'replays') return replaysTab(body, { api, say, tbl, watch, token });
  if (tab === 'proposals') return proposalsTab(body, { api, say, tbl, SPELLS: k.SPELLS });
  if (tab === 'log') return logTab(body, { tbl, data: k.data });
  if (tab === 'accounts') return accountsTab(body, { api, say, may, tbl, reload, owner });
}

async function botsTab(body, { api, say, may, MAPS, TEAM_MAP_IDS, FFA_MAP_IDS, watch, owner }) {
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
  if (owner) { const box = $el('div'); body.appendChild(box); await trainingPanel(box, { api, say, MAPS, TEAM_MAP_IDS }); }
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
    body.appendChild($el('div', 'dsummary', 'A banner for players, in Theomachy, MMO Arena, or both.'));
    const f = $el('div', 'dacts'); const tx = input('text', 'Announcement'); tx.maxLength = 200; tx.style.flex = '1';
    const to = sel([['aim', 'Theomachy'], ['mmo', 'MMO Arena'], ['both', 'Both games']]);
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
    pub.onclick = async () => { let l = null; try { l = JSON.parse(localStorage.getItem('theomachy.hudlayout.v1') || 'null'); } catch { l = null; } if (!l || !Object.keys(l).length) return say('Your HUD is the standard one: change it with the HUD editor first.'); const x = await api('/api/admin/hudlayout', { layout: l }); say(x.ok ? 'Published.' : (x.error || 'Failed.')); };
    clr.onclick = async () => { const x = await api('/api/admin/hudlayout', { layout: null }); say(x.ok ? 'Cleared.' : (x.error || 'Failed.')); };
    row.append(pub, clr); body.appendChild(row);
  }
  if (may('redeploy')) {
    body.appendChild($el('h4', '', 'Redeploy'));
    const row = $el('div', 'dacts'); const b = $el('button', 'dgold', 'Redeploy the server');
    b.onclick = async () => { if (!confirm('Redeploy now? Everyone is disconnected for a minute or two.')) return; const x = await api('/api/admin/redeploy', {}); say(x.ok ? 'Redeploy started.' : (x.error || 'Failed.')); };
    row.appendChild(b); body.appendChild(row);
  }
  if (may('commit')) await commitBlock(body, { api, say });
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
      if (may('rename') && !u.owner) {
        const rn = $el('button', 'dsmall', 'Rename'); rn.onclick = async () => { const v = prompt(`New name for ${u.username} (3-14 letters, digits, _ or -)`, u.username); if (v === null || v === u.username) return; const x = await api('/api/admin/rename', { from: u.username, to: v.trim() }); say(x.ok ? `Renamed to ${x.to}. They sign in again with the new name.` : (x.error || 'Failed.')); run(); };
        act.appendChild(rn);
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

const SVGNS = 'http://www.w3.org/2000/svg';
const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);

/** Time tab: minutes played per day over the last 30 days (all players together) and the players who played most. */
async function timeTab(body, { api, say, tbl }) {
  body.appendChild($el('h4', '', 'Play time'));
  body.appendChild($el('div', 'dsummary', 'Minutes real players spent inside matches (not the practice range, not menus). Days are UTC. Only staff with the Time power see this.'));
  const r = await api('/api/admin/playtime', null, 'GET');
  if (!r.ok) { body.appendChild($el('div', 'dim', r.error || 'Could not load.')); return; }
  const max = Math.max(1, ...r.days.map((d) => d.minutes)), W = 640, H = 150, bw = W / r.days.length;
  const svg = document.createElementNS(SVGNS, 'svg'); svg.setAttribute('viewBox', `0 0 ${W} ${H + 18}`); svg.style.cssText = 'width:100%;max-width:700px;background:#15111f;border-radius:8px';
  r.days.forEach((d, i) => {
    const h = Math.round((d.minutes / max) * H), rc = document.createElementNS(SVGNS, 'rect');
    rc.setAttribute('x', String(i * bw + 2)); rc.setAttribute('y', String(H - h)); rc.setAttribute('width', String(bw - 4)); rc.setAttribute('height', String(Math.max(h, d.minutes ? 1 : 0))); rc.setAttribute('fill', '#ffd54a');
    const tt = document.createElementNS(SVGNS, 'title'); tt.textContent = `${d.day}: ${fmtMin(d.minutes)}`; rc.appendChild(tt); svg.appendChild(rc);
    if (i % 5 === 0 || i === r.days.length - 1) { const tx = document.createElementNS(SVGNS, 'text'); tx.setAttribute('x', String(i * bw)); tx.setAttribute('y', String(H + 13)); tx.setAttribute('fill', '#9a90b0'); tx.setAttribute('font-size', '10'); tx.textContent = d.day.slice(5); svg.appendChild(tx); }
  });
  body.appendChild(svg);
  const total = r.days.reduce((a, d) => a + d.minutes, 0);
  body.appendChild($el('div', 'dim', `Last 30 days: ${fmtMin(total)} in total, busiest day ${fmtMin(max === 1 && !total ? 0 : max)}. ${r.players} players recorded.`));
  body.appendChild($el('h4', '', 'Top players'));
  body.appendChild(tbl(['Player', 'Last 30 days', 'All time'], r.top.map((p) => [p.name, fmtMin(p.minutes30), fmtMin(p.totalMinutes)]), 'Nobody has played yet since play time started being counted.'));
}

/** Replays tab: saved matches. Play opens the spectator view and plays the frames back; only the owner deletes. */
async function replaysTab(body, { api, say, tbl, watch, token }) {
  const draw = async () => {
    body.innerHTML = '';
    const r = await api('/api/admin/replays', null, 'GET');
    if (!r.ok) { body.appendChild($el('div', 'dim', r.error || 'Could not load.')); return; }
    const head = $el('div', 'dacts'); head.appendChild($el('h4', '', `Replays (${r.replays.length})`));
    const rf = $el('button', 'dsmall', '↻ Refresh'); rf.onclick = draw; head.appendChild(rf);
    if (r.canDelete && r.replays.length) { const pr = $el('button', 'dsmall', 'Delete all'); pr.onclick = async () => { if (!confirm('Delete every saved replay?')) return; const x = await api('/api/admin/replays/prune', {}); say(x.ok ? `Deleted ${x.removed}.` : (x.error || 'Failed.')); draw(); }; head.appendChild(pr); }
    body.appendChild(head);
    body.appendChild($el('div', 'dsummary', !r.enabled ? 'Replays are off: this server keeps its data in a remote database (Upstash), which is not meant for replay files.' : `The newest 40 finished matches are kept (${r.backend === 'file' ? 'saved in the data folder' : 'kept in memory only, lost on restart'}).`));
    body.appendChild(tbl(['When', 'Map', 'Mode', 'Length', 'Players', 'Result', ''], r.replays.map((m) => {
      const act = $el('span');
      const pl = $el('button', 'dsmall', 'Play'); pl.onclick = () => watch('replay:' + m.id); act.appendChild(pl);
      const dl = $el('button', 'dsmall', 'Download'); dl.onclick = async () => { const x = await fetch('/api/admin/replay?raw=1&id=' + m.id, { headers: { Authorization: 'Bearer ' + token() } }); if (!x.ok) return say('Could not download.'); const a = document.createElement('a'); a.href = URL.createObjectURL(await x.blob()); a.download = `aim-replay-${m.id}.json.gz`; a.click(); }; act.appendChild(dl);
      if (r.canDelete) { const x = $el('button', 'dsmall', 'Delete'); x.onclick = async () => { if (!confirm('Delete this replay?')) return; const z = await api('/api/admin/replay/delete', { id: m.id }); say(z.ok ? 'Deleted.' : (z.error || 'Failed.')); draw(); }; act.appendChild(x); }
      if (m.old) { const b = $el('span', 'dim', ` recorded on v${m.ver}`); b.title = 'Recorded on an older version: it still plays, but the map or skills may look different.'; act.appendChild(b); }
      const names = (m.players || []).filter((p) => !p.b).map((p) => p.n).join(', ') || 'bots';
      const res = m.ffa ? ((m.players || []).find((p) => p.tm === m.winner) || {}).n || '-' : m.winner < 0 ? 'Draw' : `Team ${m.winner === 0 ? 'Blue' : 'Red'} won ${(m.scores || [0, 0]).join('-')}`;
      return [new Date(m.at).toLocaleString(), m.mapName, `${m.ffa ? 'FFA' : m.mode + 'v' + m.mode}${m.ranked ? ' ranked' : ''}${m.priv ? ' private' : ''}`, fmtMin(Math.max(1, Math.round(m.dur / 60))) + ` (${m.dur}s)`, names, res + (m.old ? ' (older version)' : ''), act];
    }), r.enabled ? 'No replays yet. Finished matches with real players show up here.' : 'Replays are off.'));
  };
  await draw();
}

/** Proposals tab: changes devs sent from the dev panel (old to new). The owner applies, rejects or deletes; a dev sees only their own. */
async function proposalsTab(body, { api, say, tbl, SPELLS }) {
  const draw = async () => {
    body.innerHTML = '';
    const r = await api('/api/admin/proposals', null, 'GET');
    if (!r.ok) { body.appendChild($el('div', 'dim', r.error || 'Could not load.')); return; }
    body.appendChild($el('h4', '', `Proposals (${r.proposals.filter((p) => p.status === 'open').length} waiting)`));
    body.appendChild($el('div', 'dsummary', r.canReview ? 'Changes devs sent from the dev panel. Apply puts them live for everyone from the next match; nothing changes until you do.' : 'Changes you sent. The owner applies or rejects them.'));
    const nm = (id) => (SPELLS && SPELLS[id] ? SPELLS[id].name : id);
    const lines = (p) => [
      ...Object.entries(p.tune || {}).flatMap(([id, o]) => Object.entries(o).map(([k, v]) => `${nm(id)} ${k}: ${String(v).slice(0, 40)}`)),
      ...Object.entries(p.nums || {}).flatMap(([id, o]) => Object.entries(o).map(([k, v]) => `${nm(id)} ${k}: ${v}`)),
      ...Object.entries(p.rules || {}).map(([k, v]) => `rule ${k}: ${v}`),
    ];
    body.appendChild(tbl(['When', 'From', 'Title', 'Changes', 'State', ''], r.proposals.map((p) => {
      const act = $el('span');
      if (r.canReview && p.status === 'open') {
        const ap = $el('button', 'dgold', 'Apply'); ap.onclick = async () => { const x = await api('/api/admin/proposals', { op: 'apply', id: p.id }); say(x.ok ? 'Applied: live from the next match.' : (x.error || 'Failed.')); draw(); };
        const rj = $el('button', 'dsmall', 'Reject'); rj.onclick = async () => { const why = prompt('Why? (optional, the dev sees it)', ''); if (why === null) return; await api('/api/admin/proposals', { op: 'reject', id: p.id, note: why }); draw(); };
        act.append(ap, rj);
      }
      if (r.canReview) { const x = $el('button', 'dsmall', 'Delete'); x.onclick = async () => { await api('/api/admin/proposals', { op: 'delete', id: p.id }); draw(); }; act.appendChild(x); }
      const l = lines(p), c = $el('div'); c.style.cssText = 'max-width:380px;font-size:12px'; c.textContent = l.slice(0, 8).join(' · ') + (l.length > 8 ? ` · +${l.length - 8} more` : '');
      return [new Date(p.at).toLocaleString(), p.by, p.title, c, p.status + (p.note ? ` (${p.note})` : ''), act];
    }), 'No proposals yet. Devs send them from the dev panel with "Propose to owner".'));
  };
  await draw();
}

const LOG_GROUPS = [['all', 'Everything'], ['mod', 'Reports and flags', ['report', 'flag']], ['bans', 'Bans', ['ban', 'unban']], ['tuning', 'Tuning and rules', ['tuning', 'maps']], ['match', 'Match control', ['matchctl', 'kick', 'takeover', 'botmatch']], ['staff', 'Staff and server', ['dev', 'player', 'rename', 'announce', 'maint', 'redeploy', 'notes', 'hud', 'botlevels', 'botnames', 'replay']]];
/** Log tab: the audit log with a type filter, a text search and a "who" filter. */
function logTab(body, { tbl, data }) {
  const row = $el('div', 'dacts'); const f = document.createElement('select');
  for (const [id, label] of LOG_GROUPS) { const o = document.createElement('option'); o.value = id; o.textContent = label; f.appendChild(o); }
  const q = input('text', 'Search who or what…'); q.style.flex = '1'; const out = $el('div'); const cnt = $el('span', 'dim');
  row.append(f, q, cnt); body.append(row, out);
  const draw = () => {
    const kinds = (LOG_GROUPS.find((g) => g[0] === f.value) || [])[2], t = q.value.trim().toLowerCase();
    const rows = data.log.slice().reverse().filter((e) => (!kinds || kinds.includes(e.kind)) && (!t || `${e.who} ${e.kind} ${e.detail || ''} ${e.reason || ''}`.toLowerCase().includes(t)));
    cnt.textContent = `${rows.length} of ${data.log.length}`;
    out.innerHTML = ''; out.appendChild(tbl(['When', 'Type', 'Who', 'Detail'], rows.map((e) => [new Date(e.t).toLocaleString(), String(e.kind) + (e.flag ? ' / ' + e.flag : ''), String(e.who ?? ''), String(e.detail ?? e.reason ?? '')]), 'Nothing logged yet.'));
  };
  f.onchange = draw; q.oninput = draw; draw();
}

/** Match tools: one live match at a time. Pause, resume, restart the round, refill ammo, reset cooldowns, heal everyone, end it, and a damage meter that refreshes itself. */
export function matchTools(box, { api, say, tbl, watch, may, quick }) {
  let sel = '', timer = 0;
  const stop = () => { clearInterval(timer); timer = 0; };
  const draw = async () => {
    if (!box.isConnected) return stop();
    const r = await api('/api/admin/matches', null, 'GET');
    if (!r.ok) { box.innerHTML = ''; box.appendChild($el('div', 'dim', r.error || 'You may not control matches.')); return; }
    if (!r.matches.find((m) => m.id === sel)) sel = (r.matches[0] || {}).id || '';
    const info = sel ? await api('/api/admin/match/info?id=' + encodeURIComponent(sel), null, 'GET') : null;
    box.innerHTML = '';
    const pick = document.createElement('select'); for (const m of r.matches) { const o = document.createElement('option'); o.value = m.id; o.textContent = `${m.mapName} · ${m.mode === 'ffa' ? 'FFA' : m.mode + 'v' + m.mode} · ${m.humans.join(', ') || 'bots'}`; pick.appendChild(o); }
    pick.value = sel; pick.onchange = () => { sel = pick.value; draw(); };
    const head = $el('div', 'dacts'); head.style.alignItems = 'center'; head.append($el('b', '', 'Match'), ...(r.matches.length ? [pick] : []), ...(r.matches.length ? [] : [$el('span', 'dim', 'No live match.')]));
    if (!r.matches.length && quick) { const q = $el('button', 'dgold', 'Start a bot battle (2v2)'); q.onclick = async () => { const x = await quick(); say(x.ok ? 'Started.' : (x.error || 'Failed.')); draw(); }; head.appendChild(q); }
    box.appendChild(head);
    if (!info || !info.ok) return;
    const act = async (a, msg) => { const x = await api('/api/admin/match/ctl', { id: sel, act: a }); say(x.ok ? msg : (x.error || 'Failed.')); draw(); };
    const bar = $el('div', 'dacts');
    const mk = (t, f, cls = '') => { const b = $el('button', cls || 'dsmall', t); b.onclick = f; bar.appendChild(b); };
    mk(info.paused ? '▶ Resume' : '⏸ Pause', () => act(info.paused ? 'resume' : 'pause', info.paused ? 'Resumed.' : 'Paused.'), 'dgold');
    mk('↻ Restart round', () => act('restart', 'Round restarted.'));
    mk('Refill ammo', () => act('ammo', 'Ammo refilled.'));
    mk('Reset cooldowns', () => act('cooldowns', 'Cooldowns reset.'));
    mk('Heal everyone', () => act('heal', 'Healed.'));
    mk('Spectate', () => watch(sel));
    mk('End match', async () => { if (!confirm('End this match for everyone in it?')) return; const x = await api('/api/admin/match/stop', { id: sel }); say(x.ok ? 'Ended.' : (x.error || 'Failed.')); draw(); });
    box.appendChild(bar);
    box.appendChild($el('div', 'dsummary', `${info.mapName}${info.paused ? ' (paused)' : ''}${info.scores ? ' · score ' + [].concat(info.scores).join(' - ') : ''}. Spectating gives you the free camera, the HUD hider and the recorder.`));
    const total = Math.max(1, ...info.players.map((p) => p.dmg));
    box.appendChild($el('h4', '', 'Damage meter'));
    box.appendChild(tbl(['Player', 'Team', 'Damage', '', 'Hits / shots', 'Headshots', 'Skills', 'HP', 'Ammo'], info.players.slice().sort((a, b) => b.dmg - a.dmg).map((p) => {
      const bar2 = $el('div'); bar2.style.cssText = `height:8px;border-radius:4px;background:${p.team === 0 ? '#3b82ff' : '#ff5436'};width:${Math.round((p.dmg / total) * 120)}px`;
      return [p.name + (p.bot ? ' (bot)' : ''), p.team === 0 ? 'Blue' : 'Red', p.dmg, bar2, `${p.hits} / ${p.shots}`, p.heads, p.casts, p.alive ? p.hp : 'dead', p.ammo];
    }), 'Nobody here.'));
  };
  draw(); timer = setInterval(draw, 2500);
  return stop;
}

// ---- Bot training (owner): what the bots learned from how people play, the numbers they play with, and the commit button
async function trainingPanel(box, { api, say, MAPS, TEAM_MAP_IDS }) {
  const OP = '/api/admin/botbrain';
  const draw = async (r) => {
    r = r || await api(OP, null, 'GET');
    box.innerHTML = '';
    if (!r.ok) { box.appendChild($el('div', 'dim', r.error || 'Could not load the bot training data.')); return; }
    box.appendChild($el('h4', '', 'Bot training'));
    box.appendChild($el('div', 'dsummary', `Bots learn slowly from real matches with people (no names, only aggregate numbers: distances, strafing, crouching, jumps, aim, reaction, skill use, and where fights happen). ${r.humanData ? `${r.updates} learning steps from ${r.obs} observations` + (r.updatedAt ? `, last ${new Date(r.updatedAt).toLocaleString()}` : '') + '.' : 'Nothing learned yet: the bots play on the shipped numbers.'}`));
    const bar = $el('div', 'dacts');
    const act = (label, body, msg, cls) => { const b = $el('button', cls || 'dsmall', label); b.onclick = async () => { const x = await api(OP, body); say(x.ok ? msg : (x.error || 'Failed.')); if (x.ok) draw(x); }; return b; };
    bar.append(act(r.paused ? 'Resume learning' : 'Pause learning', { op: 'pause', on: !r.paused }, r.paused ? 'Learning resumed.' : 'Learning paused.'));
    const cm = $el('button', 'dgold', 'Commit learned bots');
    cm.title = r.github ? `Opens a pull request on ${r.repo} with data/botbrain.json` : 'GITHUB_TOKEN is not set on the server: this downloads the file instead.';
    cm.onclick = async () => {
      if (!r.github) { const x = await api(OP, { op: 'export' }); if (!x.ok) return say(x.error || 'Failed.'); const a = $el('a'); a.href = URL.createObjectURL(new Blob([x.text], { type: 'application/json' })); a.download = 'botbrain.json'; a.click(); return say('Downloaded botbrain.json: put it in data/ and commit it.'); }
      say('Committing…'); const x = await api(OP, { op: 'commit' }); say(x.ok ? `Pull request opened: ${x.url}` : (x.error || 'Failed.'));
    };
    const rs = $el('button', 'dsmall', 'Forget everything learned'); rs.onclick = async () => { if (!confirm('Forget everything the bots learned? Locked numbers keep their value.')) return; const x = await api(OP, { op: 'reset', scope: 'all' }); say(x.ok ? 'Reset.' : (x.error || 'Failed.')); if (x.ok) draw(x); };
    bar.append(cm, rs); box.appendChild(bar);
    // levels: how much of what was learned each level plays
    box.appendChild($el('h4', '', 'How much each level uses of what was learned'));
    const lr = $el('div', 'dacts'); const mix = {};
    for (const l of r.levels) { const i = input('number', '', '70px'); i.min = 0; i.max = 1.25; i.step = 0.05; i.value = r.levelMix[l]; i.onchange = () => { mix[l] = Number(i.value); }; lr.append($el('span', 'dim', l), i); }
    const sm = $el('button', 'dsmall', 'Save'); sm.onclick = async () => { const x = await api(OP, { op: 'levelmix', mix }); say(x.ok ? 'Saved.' : (x.error || 'Failed.')); if (x.ok) draw(x); };
    lr.appendChild(sm); box.appendChild(lr);
    // how people beat the bots, and how the bots do against people
    box.appendChild($el('h4', '', 'How people beat the bots'));
    if (r.lessons && r.lessons.length) { for (const l of r.lessons) box.appendChild($el('div', 'dsummary', `${l.text} (${l.count} of ${l.of}). The bots lean the other way: ${l.moves.join(', ')}.`)); }
    else box.appendChild($el('div', 'dim', 'Not enough bot deaths against people yet to say. Lessons show here once about eight have been seen.'));
    const vsRows = Object.entries(r.vs || {});
    if (vsRows.length) box.appendChild($el('div', 'dsummary', 'Bots against people: ' + vsRows.map(([lv, e]) => `${lv} won ${e.botWins} of ${e.games}`).join(', ') + '. The training script (--calibrate) puts these next to what the simulator expects.'));
    // the numbers
    box.appendChild($el('h4', '', 'The numbers bots play with'));
    const grp = {};
    for (const p of r.params) (grp[p.group] || (grp[p.group] = [])).push(p);
    for (const [g, list] of Object.entries(grp)) {
      const det = $el('details'); det.appendChild($el('summary', '', g));
      const t = $el('table'); t.style.cssText = 'font-size:12px;border-collapse:collapse';
      for (const p of list) {
        const tr = $el('tr'); const v = input('number', '', '80px'); v.min = p.min; v.max = p.max; v.step = (p.max - p.min) / 100; v.value = p.value;
        const lock = $el('input'); lock.type = 'checkbox'; lock.checked = p.locked; lock.title = 'Locked: learning never moves it';
        v.onchange = async () => { const x = await api(OP, { op: 'param', id: p.id, value: Number(v.value), lock: true }); say(x.ok ? `${p.label} set and locked.` : (x.error || 'Failed.')); if (x.ok) draw(x); };
        lock.onchange = async () => { const x = await api(OP, { op: 'lock', id: p.id, on: lock.checked }); say(x.ok ? 'Saved.' : (x.error || 'Failed.')); };
        const c = (n) => { const td = $el('td'); td.style.padding = '2px 8px'; td.append(n); return td; };
        tr.append(c($el('span', '', p.label)), c(v), c(lock), c($el('span', 'dim', `stock ${Math.round(p.shipped * 1000) / 1000} (${p.min} to ${p.max}), ${p.samples} samples`)));
        tr.title = p.hint; t.appendChild(tr);
      }
      det.appendChild(t); box.appendChild(det);
    }
    // heat maps
    box.appendChild($el('h4', '', 'Where people fight'));
    const hs = $el('div', 'dacts'); const pick = sel(TEAM_MAP_IDS.filter((id) => r.maps[id]).map((id) => [id, MAPS[id] ? MAPS[id].name : id]));
    const cv = document.createElement('canvas'); cv.width = cv.height = 240; cv.style.cssText = 'border:1px solid #3a352c;margin-top:6px;display:block';
    const paint = () => {
      const m = r.maps[pick.value], g = m.g, c = cv.getContext('2d'); c.fillStyle = '#111'; c.fillRect(0, 0, 240, 240);
      if (!m.fights) { c.fillStyle = '#888'; c.fillText('No fights seen here yet', 50, 120); return; }
      const w = 240 / g; let mx = 1; const val = (i) => m.fights[i] + 6 * m.kills[i]; for (let i = 0; i < g * g; i++) mx = Math.max(mx, val(i));
      for (let i = 0; i < g * g; i++) { const a = val(i) / mx; if (a > 0) { c.fillStyle = `rgba(255,${Math.round(200 - 160 * a)},40,${0.15 + 0.85 * a})`; c.fillRect((i % g) * w, Math.floor(i / g) * w, w, w); } }
    };
    pick.onchange = paint; const rm = $el('button', 'dsmall', 'Forget this map'); rm.onclick = async () => { const x = await api(OP, { op: 'reset', scope: 'map', map: pick.value }); say(x.ok ? 'Forgot this map.' : (x.error || 'Failed.')); if (x.ok) draw(x); };
    hs.append(pick, rm); box.append(hs, cv); if (pick.value) paint();
    // training session: learned bots against the stock bots, headless
    box.appendChild($el('h4', '', 'Training session'));
    box.appendChild($el('div', 'dsummary', 'Plays the learned bots against the stock bots without anybody watching (sides swap each match), to check the learned numbers are not worse.'));
    const tr = $el('div', 'dacts'); const n = input('number', '', '60px'); n.value = 6; n.min = 1; n.max = 20;
    const md = sel([['2', '2 v 2'], ['3', '3 v 3']]); const mp = sel([['all', 'All maps'], ...TEAM_MAP_IDS.map((id) => [id, MAPS[id] ? MAPS[id].name : id])]); const lv = sel(r.levels.map((l) => [l, l])); lv.value = 'normal';
    const go = $el('button', 'dgold', r.train && r.train.running ? 'Running…' : 'Start'); go.disabled = !!(r.train && r.train.running);
    go.onclick = async () => { const x = await api(OP, { op: 'train', matches: Number(n.value), mode: Number(md.value), map: mp.value, level: lv.value }); say(x.ok ? 'Training started.' : (x.error || 'Failed.')); if (x.ok) draw(x); };
    tr.append(n, md, mp, lv, go);
    if (r.train && r.train.running) { const cx = $el('button', 'dsmall', 'Stop'); cx.onclick = async () => { await api(OP, { op: 'cancel' }); }; tr.appendChild(cx); }
    box.appendChild(tr);
    if (r.train) {
      const t = r.train, out = $el('div', 'dsummary');
      out.textContent = `${t.rows.length} of ${t.total} matches played` + (t.error ? ` (stopped: ${t.error})` : '') + (t.summary ? `. Learned bots won ${t.summary.wins}, lost ${t.summary.losses}, drew ${t.summary.draws} (${Math.round(t.summary.winRate * 100)}%); kills ${t.summary.kills[0]} to ${t.summary.kills[1]}; accuracy ${Math.round(t.summary.accuracy[0] * 100)}% to ${Math.round(t.summary.accuracy[1] * 100)}%.` : '');
      box.appendChild(out);
      if (t.running) setTimeout(() => { if (box.isConnected) draw(); }, 3000);
    }
  };
  await draw();
}

// ---- Commit to GitHub: the live numbers, options, HUD default, maps, icon packs (and, for the owner, the learned bots) as a pull request
async function commitBlock(body, { api, say }) {
  body.appendChild($el('h4', '', 'Commit to GitHub'));
  const st = await api('/api/admin/commit', null, 'GET');
  if (!st.ok) { body.appendChild($el('div', 'dim', st.error || 'Could not load the commit tools.')); return; }
  body.appendChild($el('div', 'dsummary', st.github
    ? `Saves what is live now into the repository ${st.repo}: by default a pull request (a branch of its own, nothing changes for players until it is merged). Only data files are written.`
    : 'No GITHUB_TOKEN is set on the server, so nothing can be committed from here. The button downloads the files as a zip instead: unpack it in the repository and commit it by hand. (Owner: set GITHUB_TOKEN, a fine-grained token with Contents and Pull requests read and write, and GITHUB_REPO.)'));
  const boxes = [];
  for (const k of st.kinds) {
    const row = $el('label', 'dsummary'); row.style.display = 'block';
    const c = $el('input'); c.type = 'checkbox'; c.value = k.id; c.checked = k.id !== 'botbrain'; boxes.push(c);
    row.append(c, document.createTextNode(' ' + k.label)); body.appendChild(row);
  }
  const note = input('text', 'Note for the pull request (optional)'); note.maxLength = 200; note.style.cssText = 'width:100%;max-width:520px;margin:6px 0';
  body.appendChild(note);
  let direct = null;
  if (st.direct && st.github) {
    const row = $el('label', 'dsummary'); direct = $el('input'); direct.type = 'checkbox';
    row.append(direct, document.createTextNode(` Commit straight onto ${st.base} (no pull request, no review)`)); body.appendChild(row);
  }
  const out = $el('div', 'dsummary');
  const go = $el('button', 'dgold', st.github ? 'Open the pull request' : 'Download the files');
  if (direct) direct.onchange = () => { go.textContent = direct.checked ? `Commit to ${st.base}` : 'Open the pull request'; };
  go.onclick = async () => {
    const kinds = boxes.filter((b) => b.checked).map((b) => b.value);
    if (!kinds.length) return say('Tick what to commit.');
    if (direct && direct.checked && !confirm(`Commit straight to ${st.base}? There is no review and the live game updates on the next deploy.`)) return;
    go.disabled = true; say('Working…'); out.textContent = '';
    const x = await api('/api/admin/commit', { kinds, note: note.value, direct: !!(direct && direct.checked) });
    go.disabled = false;
    if (x.ok) { say(x.direct ? 'Committed.' : 'Pull request opened.'); out.textContent = ''; const a = $el('a', '', x.direct ? 'Open the commit' : 'Open the pull request'); a.href = x.url; a.target = '_blank'; a.rel = 'noopener'; out.append(`${x.files} files. `, a); return; }
    if (x.configured === false && x.zip) {
      const bin = atob(x.zip), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const a = $el('a'); a.href = URL.createObjectURL(new Blob([u8], { type: 'application/zip' })); a.download = 'aimarena-live-data.zip'; a.click();
      say('No GITHUB_TOKEN: downloaded the files instead.'); out.textContent = `Files: ${x.files.join(', ')}`; return;
    }
    say(x.error || 'Failed.'); out.textContent = x.error || '';
  };
  body.append(go, out);
}
