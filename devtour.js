// Guided tours of the dev panel and the admin panel, like MMO Arena's: a dimmed screen with one lit part, a card with a title and a plain
// sentence, and Back / Next / Skip. The words live in TOURS (data); every sentence says what Aim Arena's panel really does, so when a
// button is renamed, change it here too. The first time a dev opens the panel the Dev tour runs once (remembered in this browser).
const $el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const KEY = 'aimarena.tours.v1';
const seenSet = () => { try { return new Set(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch { return new Set(); } };
const markSeen = (id) => { try { const s = seenSet(); s.add(id); localStorage.setItem(KEY, JSON.stringify([...s])); } catch { /* private window */ } };
export const tourSeen = (id) => seenSet().has(id);

export const TOURS = {
  dev: {
    name: 'Dev tools', blurb: 'Change skill numbers and try them.', view: 'dev',
    steps: [
      { title: 'Dev tools', text: 'This is where you change the numbers of the game (cooldowns, damage, speeds) and try them. Nothing you type here is live for other players until it is saved or the owner applies it.', sel: '.dcard' },
      { title: 'Two sections', text: 'Edit values is where you change things. Match tools controls a live match: pause, restart the round, damage meter.', sel: '.dsubtabs' },
      { title: 'Pages', text: 'The row reads left to right: What they do (Skills), Look (icons, models, animations, sounds), Rules (Game options) and Maps.', sel: '.dsteps' },
      { title: 'Search and list', text: 'Type part of a name to cut the list down. Pick a skill on the left to see its numbers on the right. "Reset this page" puts the page back.', sel: '.dsearchrow, .dnav' },
      { title: 'Type a number', text: 'Click a number and type a new one. The default shows next to it and the small arrow puts it back. Numbers are grouped in fold-outs: Damage, Timing, Area, Movement, Effects.', sel: '.ddetail' },
      { title: 'Try it, keep it, or propose it', text: 'Keep for my session changes only this browser tab. Propose to owner sends your old and new numbers to the Proposals tab. Save for everyone (owner, or a dev the owner allowed) makes it live from the next match.', sel: '.dbar' },
      { title: 'Changes', text: 'Changes lists every number you changed, old to new, with an Undo for each.', sel: '.dbar button:nth-of-type(5)' },
      { title: 'Put all back', text: 'Puts every skill back to its original numbers, names and icons.', sel: '.dbar button:nth-of-type(4)' },
      { title: 'That is it', text: 'Replay this tour any time from the "? Tours" button at the top of the panel.', sel: '.dtours' },
    ],
  },
  tools: {
    name: 'Match tools', blurb: 'Control a live match.', view: 'dev', before: (h) => h.tools(),
    steps: [
      { title: 'Match tools', text: 'Pick a live match (a bot battle works well). Pause or resume it, restart the round, refill ammo, reset cooldowns, heal everyone, or end it. Each needs the "Control other people\'s matches" power.', sel: '.dtools' },
      { title: 'Damage meter', text: 'The table under the buttons shows each player\'s damage, hits and shots, headshots, skills used and health. It refreshes by itself.', sel: '.dtools table, .dtools .dsummary' },
      { title: 'Spectate', text: 'Spectate opens the match in the spectator view, which has the free camera, the HUD hider and the recorder.', sel: '.dtools .dacts' },
    ],
  },
  admin: {
    name: 'Admin panel', blurb: 'What each tab is for (it switches the tabs for you).', view: 'admin',
    steps: [
      { title: 'Admin panel', text: 'This is where the server is run. A dev sees only the tabs the owner allowed. The tour opens each tab in turn.', sel: '.dcard' },
      { title: 'Tabs', text: 'Click a tab to switch. A number in brackets means something is waiting.', sel: '.databs' },
      { tab: 'dashboard', title: 'Dashboard', text: 'The server at a glance: who is online, live matches, bans, uptime and the latest staff actions.', sel: '.dabody' },
      { tab: 'accounts', title: 'Players', text: 'Search accounts: rating, kills, bans. With the right power: set a rating, reset stats, rename, ban. The owner makes devs here.', sel: '.dabody', optional: true },
      { tab: 'players', title: 'Online', text: 'Everyone connected right now, with their room. Ban an account or an address from here.', sel: '.dabody', optional: true },
      { tab: 'time', title: 'Play time', text: 'Minutes real players spent in matches, per day, and who played most.', sel: '.dabody', optional: true },
      { tab: 'matches', title: 'Live matches', text: 'Every running match: watch it, pause or end it (with the power for that), or kick someone.', sel: '.dabody', optional: true },
      { tab: 'replays', title: 'Replays', text: 'Saved finished matches to watch again at any speed. Newer ones also remember every player\'s skill bar, which is what the bots learn skill use from.', sel: '.dabody', optional: true },
      { tab: 'moderation', title: 'Moderation', text: 'Active bans, reports and flags, and a form to ban an account or IP.', sel: '.dabody', optional: true },
      { tab: 'proposals', title: 'Proposals', text: 'Changes devs sent from the dev panel. The owner applies or rejects them; nothing goes live before that.', sel: '.dabody', optional: true },
      { tab: 'bots', title: 'Bots', text: 'Bot skill levels, bot names, bot battles, and the Bot training section where the owner sees what the bots learned from people.', sel: '.dabody', optional: true },
      { tab: 'requests', title: 'Requests', text: 'What devs asked for that needs a code change.', sel: '.dabody' },
      { tab: 'server', title: 'Server', text: 'Announcements, maintenance mode, the HUD default for everyone and redeploy.', sel: '.dabody', optional: true },
      { tab: 'permissions', title: 'Permissions', text: 'The owner picks, per dev, exactly what they may do. Every power is checked again on the server.', sel: '.dabody', optional: true },
      { tab: 'log', title: 'Log', text: 'Every staff action: who did what and when. Filter it to find one.', sel: '.dabody' },
      { title: 'That is it', text: 'Replay this tour, or one that goes deeper on a single tab, from "? Tours" at the top.', sel: '.dtours' },
    ],
  },
  bots: {
    name: 'Bot training', blurb: 'How the bots learn from people, and how to steer it.', view: 'admin',
    steps: [
      { tab: 'bots', title: 'Bot training', text: 'The bots learn slowly from real matches with people: distances, strafing, crouching, jumps, aim, reaction time, how often each skill is used and where fights happen. Only anonymous totals are kept.', sel: '.dabody' },
      { tab: 'bots', title: 'Learning controls', text: 'Pause learning freezes the numbers. Commit learned bots opens a pull request with data/botbrain.json (or downloads it when the server has no GitHub token). Forget everything starts the bots over; locked numbers keep their value.', sel: '.dabody .dacts', optional: true },
      { tab: 'bots', title: 'Levels', text: 'Each bot level plays a share of what was learned: Easy a little, Hard all of it.', sel: '.dabody .dacts', optional: true },
      { tab: 'bots', title: 'How people beat the bots', text: 'Lessons read from the kills people got on bots: standing still when they died, headshots, dying far away or up close, dying with a defence ready. Each one nudges the matching numbers the other way.', sel: '.dabody', optional: true },
      { tab: 'bots', title: 'The numbers', text: 'Every number a bot plays with, grouped. Type one to set it and lock it; learning never moves a locked number.', sel: '.dabody details', optional: true },
      { tab: 'bots', title: 'Where people fight', text: 'The heat maps show where fights and kills happen on each map. Bots walk towards those places when they lose sight of their target.', sel: '.dabody canvas, .dabody details:last-of-type', optional: true },
      { title: 'Offline tools', text: 'scripts/study-replays.mjs learns from saved replays, scripts/train-bots.mjs trains against the learned style (--calibrate compares the simulator to the real results, --skills trains one skill at a time).', sel: '.dcard' },
    ],
  },
  replays: {
    name: 'Replays', blurb: 'Watching and learning from saved matches.', view: 'admin',
    steps: [
      { tab: 'replays', title: 'Replays', text: 'Every finished match with people in it is saved for a while. Pick one to watch it again with the spectator tools.', sel: '.dabody' },
      { tab: 'replays', title: 'Bots learn from them', text: 'Replays hold positions, shots and each player\'s skill bar, so the bots can learn how people play. The owner can also run scripts/study-replays.mjs on the saved files.', sel: '.dabody', optional: true },
    ],
  },
  perms: {
    name: 'Permissions', blurb: 'What each dev may do (owner).', view: 'admin',
    steps: [
      { tab: 'permissions', title: 'Permissions', text: 'Open a dev to see every power. Powers that are on by default (like saving changes for everyone) can be switched off for one person; the others can be switched on.', sel: '.dabody', optional: true },
      { tab: 'permissions', title: 'Checked on the server', text: 'Every power is checked again by the server, so hiding a button is never the only guard.', sel: '.dabody', optional: true },
    ],
  },
};

/** Run a tour on top of the panel. h = { showView(v), tools(), tab(id) } lets a step switch what is showing. */
export function runTour(id, h = {}, root = document.getElementById('devp')) {
  const def = TOURS[id]; if (!def || !root) return;
  if (h.showView && def.view) h.showView(def.view);
  if (def.before) def.before(h);
  const steps = def.steps.slice();
  let i = 0;
  const veil = $el('div', 'dtourveil'), ring = $el('div', 'dtourring'), card = $el('div', 'dtourcard');
  root.append(veil, ring, card);
  const find = (sel) => { for (const e of root.querySelectorAll(sel)) { const b = e.getBoundingClientRect(); if (b.width > 0 && b.height > 0) return e; } return null; };
  const end = () => { markSeen(id); veil.remove(); ring.remove(); card.remove(); removeEventListener('keydown', key, true); removeEventListener('resize', place); };
  const key = (e) => { if (e.code === 'Escape') { e.stopPropagation(); end(); } else if (e.code === 'ArrowRight' || e.code === 'Enter') { e.stopPropagation(); go(1); } else if (e.code === 'ArrowLeft') { e.stopPropagation(); go(-1); } };
  const place = () => {
    const st = steps[i], t = st && st.sel ? find(st.sel) : null;
    if (t) {
      const b = t.getBoundingClientRect(); ring.style.display = '';
      Object.assign(ring.style, { left: b.left - 6 + 'px', top: b.top - 6 + 'px', width: b.width + 12 + 'px', height: b.height + 12 + 'px' });
      const cw = card.offsetWidth, ch = card.offsetHeight;
      const below = b.bottom + 12 + ch < innerHeight; const top = below ? b.bottom + 12 : Math.max(8, b.top - ch - 12);
      card.style.left = Math.max(8, Math.min(innerWidth - cw - 8, b.left)) + 'px'; card.style.top = top + 'px';
    } else { ring.style.display = 'none'; card.style.left = Math.max(8, (innerWidth - card.offsetWidth) / 2) + 'px'; card.style.top = Math.max(8, (innerHeight - card.offsetHeight) / 3) + 'px'; }
  };
  const show = () => {
    const st = steps[i];
    if (st.tab && h.hasTab && !h.hasTab(st.tab)) { steps.splice(i, 1); if (i >= steps.length) return end(); return show(); }
    if (st.tab && h.tab) h.tab(st.tab);
    if (st.optional && st.sel && !find(st.sel)) { steps.splice(i, 1); if (i >= steps.length) return end(); return show(); }
    card.innerHTML = '';
    card.append($el('div', 'dtourstep', `${i + 1} of ${steps.length}`), $el('b', 'dtourtitle', st.title), $el('div', 'dtourtext', st.text));
    const bar = $el('div', 'dtourbar'); const skip = $el('button', 'dsmall', 'Skip'), back = $el('button', 'dsmall', 'Back'), next = $el('button', 'dgold', i === steps.length - 1 ? 'Done' : 'Next');
    skip.onclick = end; back.onclick = () => go(-1); next.onclick = () => go(1); back.disabled = i === 0;
    bar.append(skip, $el('span', 'dgrow'), back, next); card.appendChild(bar);
    place(); setTimeout(place, 300); // a tab that loads its data fills in a moment later
  };
  const go = (d) => { i += d; if (i < 0) i = 0; if (i >= steps.length) return end(); show(); };
  addEventListener('keydown', key, true); addEventListener('resize', place);
  show();
}

export const TOUR_CSS = `#devp .dtourveil{position:absolute;inset:0;z-index:50;background:rgba(5,3,10,.55)}
#devp .dtourring{position:fixed;z-index:51;border:2px solid #ffd24a;border-radius:8px;box-shadow:0 0 0 9999px rgba(5,3,10,.55);pointer-events:none}
#devp .dtourveil{background:none}
#devp .dtourcard{position:fixed;z-index:52;width:min(340px,calc(100vw - 16px));background:#1b1628;border:1px solid #6b5aa0;border-radius:10px;padding:12px 14px;box-shadow:0 10px 30px rgba(0,0,0,.6);color:#eee}
#devp .dtourstep{font-size:11px;opacity:.6;margin-bottom:2px}#devp .dtourtitle{display:block;font-size:15px;color:#ffd24a;margin-bottom:6px}
#devp .dtourtext{font-size:13px;line-height:1.45}#devp .dtourbar{display:flex;gap:8px;margin-top:10px;align-items:center}
#devp .dtours{margin-right:6px}`;
