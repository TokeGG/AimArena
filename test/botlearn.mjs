// Bot learning: the numbers, how a person's play moves them, replays, the commit, the training session and the owner route.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { PARAMS, PARAM, defaultParams, clampParam, ema, cleanBrain, emptyBrain, resolveParams, createBotLearner, brainText, commitBrain, targetsFrom, heatGoal, heatAdd, applyBrain, active, LEVEL_MIX, lessonReport, botsWon } from '../botlearn.js';
import { playMatch, trainingSession } from '../botsim.js';
import { Room } from '../game.js';
import { SPELLS } from '../sim.js';

// every skill the bots play has its eagerness number; defaults are inside their ranges; garbage is cleaned
for (const id of Object.keys(SPELLS)) if (['heal', 'shield', 'dash'].includes(id)) assert.ok(PARAM[`${id}.use`], id);
for (const p of PARAMS) assert.ok(p.min <= p.def && p.def <= p.max, p.id);
assert.equal(clampParam('nearMul', 99), PARAM.nearMul.max); assert.equal(clampParam('nearMul', 'x'), 1);
const messy = cleanBrain({ params: { nearMul: 500, bogus: 3 }, levelMix: { easy: -4 }, maps: { nope: { heat: {} } } });
assert.equal(messy.params.nearMul, PARAM.nearMul.max); assert.equal(messy.params.bogus, undefined); assert.ok(!messy.maps.nope);
// levels use a share of what was learned
const b = emptyBrain(); b.params.headAim = 0.6;
assert.ok(Math.abs(resolveParams(b, 'hard', 'hubplaza').headAim - 0.6) < 1e-9);
assert.ok(Math.abs(resolveParams(b, 'easy', 'hubplaza').headAim - 0.6 * LEVEL_MIX.easy) < 1e-9);
assert.ok(resolveParams(b, 'normal', 'hubplaza').farMul * 1 >= 0.4);
// learning steps are slow and bounded
const e = ema('nearMul', 1, 50, 1); assert.ok(e > 1 && e <= 1 + 0.1 * (PARAM.nearMul.max - PARAM.nearMul.min) + 1e-9);

// a learner: people who crouch a lot, headshot a lot, and fight in one corner move the numbers that way
const L = createBotLearner();
const A = { dist: { s: 0, n: 0 }, strafe: { flips: 0, secs: 0 }, crouch: { t: 600, secs: 1000 }, jump: { n: 0, secs: 0 }, stop: { t: 0, secs: 0 }, hits: { n: 100, heads: 70 }, react: { s: 0, n: 0 }, skills: {}, maps: {} };
Object.assign(L.obs.acc, A);
const T = targetsFrom(L.obs.acc); assert.ok(T.crouchRate[0] > 0 && T.headAim[0] > 0.5);
for (let i = 0; i < 5; i++) { Object.assign(L.obs.acc, JSON.parse(JSON.stringify(A))); L.update(); }
assert.ok(L.brain.params.crouchRate > 0 && L.brain.params.headAim > 0, 'learned something');
const hv = L.brain.params.headAim; L.setLock('headAim', true); Object.assign(L.obs.acc, JSON.parse(JSON.stringify(A))); L.update(); assert.equal(L.brain.params.headAim, hv, 'locked numbers stay');
L.setPaused(true); const cr = L.brain.params.crouchRate; Object.assign(L.obs.acc, JSON.parse(JSON.stringify(A))); L.update(); assert.equal(L.brain.params.crouchRate, cr, 'paused learning does not move numbers');
for (let i = 0; i < 400; i++) heatAdd(L.brain, 'hubplaza', 'fights', 10, 10, 1);
const g = heatGoal('hubplaza', () => 0.5, L.brain); assert.ok(g && Math.hypot(g.x - 10, g.z - 10) < 8, 'heat goal near the fights');
L.reset('all'); assert.equal(L.brain.params.crouchRate, PARAM.crouchRate.def); assert.equal(L.brain.params.headAim, hv, 'a locked number keeps its value on reset');

// stored brain survives a restart; the file text round-trips
const mem = new Map(); const store = { get: async (k) => mem.get(k) ?? null, set: async (k, v) => { mem.set(k, v); } };
const L1 = createBotLearner({ store }); L1.setParam('turnMul', 1.3); await L1.save();
const L2 = createBotLearner({ store }); await L2.load(); assert.equal(L2.brain.params.turnMul, 1.3);
assert.equal(cleanBrain(JSON.parse(brainText(L2.brain))).params.turnMul, 1.3);

// replays: people in a recorded match teach the bots; a bots-only match teaches nothing
const frames = []; let x = 0;
for (let i = 0; i < 300; i++) { x += (i % 8 < 4 ? 0.3 : -0.3); frames.push({ ph: 'live', ev: [], p: [{ id: 1, tm: 0, b: 0, x, y: 0, z: 10, hp: 100, mh: 100, a: 1, sf: (i % 20 < 10 ? 16 : 0) }, { id: 2, tm: 1, b: 1, x: 0, y: 0, z: -2, hp: 100, mh: 100, a: 1, sf: 0 }] }); }
const L3 = createBotLearner(); assert.ok(L3.studyReplay({ meta: { map: 'hubplaza', hz: 10 }, frames }) > 0); L3.update(); assert.ok(L3.brain.human.updates === 1);
assert.equal(createBotLearner().studyReplay({ meta: { map: 'hubplaza', hz: 10 }, frames: frames.map((f) => ({ ...f, p: f.p.map((p) => ({ ...p, b: 1 })) })) }), 0);

// a live room: a person fighting a bot is observed; private and bot-only rooms are not
const room = new Room(2, 'hubplaza', { bots: 'normal' });
const L4 = createBotLearner();
for (let i = 0; i < 5; i++) { room.step(); L4.observeRoom(room); }
assert.ok(L4.obs.obs >= 0);
const priv = new Room(2, 'hubplaza', { private: true, bots: 'normal' }); for (let i = 0; i < 5; i++) { priv.step(); L4.observeRoom(priv); } assert.equal(L4.obs.obs, 0);

// the brain changes how bots play without breaking a match (bots with extreme numbers still finish a headless match)
const wild = emptyBrain(); wild.levelMix = { easy: 1, normal: 1, hard: 1, insane: 1 };
for (const p of PARAMS) wild.params[p.id] = p.max;
const r = await playMatch({ mode: 2, map: 'hubplaza', level: 'normal', brains: [wild, emptyBrain()], rounds: 1, time: 20, maxSeconds: 120 });
assert.ok(r.finished && r.teams.length === 2);
const ts = await trainingSession({ a: wild, b: emptyBrain(), matches: 2, rounds: 1, time: 15 }); assert.equal(ts.rows.length, 2);

// replays now remember each player's skill bar (and a change of bar); old replays without it still load and still teach
{
  const { ReplayRecorder, packReplay, unpackReplay } = await import('../replays.js');
  const rec = new ReplayRecorder({ every: 1 });
  const bar = { 1: ['dash', 'heal', 'shield'], 2: ['smoke', 'decoy', 'dash'] };
  for (let i = 0; i < 6; i++) {
    if (i === 4) bar[2] = ['blink', 'decoy', 'dash']; // a bot's bar changes at respawn
    rec.push({ ph: 'live', ev: [], p: [{ id: 1, tm: 0, n: 'a', b: 0, md: 'striker', x: i, y: 0, z: 0 }, { id: 2, tm: 1, n: 'bot', b: 1, md: 'striker', x: 5, y: 0, z: 0 }] }, (id) => bar[id]);
  }
  const back = unpackReplay(packReplay({ map: 'hubplaza' }, rec.frames, rec.roster));
  assert.equal(back.frames[0].p[0].lo, 'dash,heal,shield'); assert.equal(back.frames[5].p[1].lo, 'blink,decoy,dash'); assert.equal(back.frames[3].p[1].lo, 'smoke,decoy,dash');
  const oldRec = new ReplayRecorder({ every: 1 });
  oldRec.push({ ph: 'live', ev: [], p: [{ id: 1, tm: 0, n: 'a', b: 0, x: 0, y: 0, z: 0 }] });
  const old = unpackReplay(packReplay({ map: 'hubplaza' }, oldRec.frames, oldRec.roster)); assert.equal(old.frames[0].p[0].lo, undefined, 'old replays have no bars');
}
// skill-use rates now come out of replays (when the bar is there), and how people beat the bots becomes lessons
{
  const mk = (withBars) => {
    const fr = [];
    for (let i = 0; i < 400; i++) {
      const ev = [];
      if (i % 20 === 5) ev.push({ k: 'spell', id: 1, s: 'dash', x: 0, y: 0, z: 0 }); // the person dashes now and then
      if (i % 25 === 24) ev.push({ k: 'kill', a: 1, v: 2, head: 1, x: 0, y: 0, z: -3 }); // ...and keeps killing the bot, standing still, by headshot, up close
      fr.push({ ph: 'live', ev, p: [{ id: 1, tm: 0, b: 0, x: 0, y: 0, z: 0, hp: 100, mh: 100, a: 1, sf: 0, ...(withBars ? { lo: 'dash,heal,shield' } : {}) }, { id: 2, tm: 1, b: 1, x: 0, y: 0, z: -3, hp: 100, mh: 100, a: 1, sf: 0, ...(withBars ? { lo: 'heal,shield,smoke' } : {}) }] });
    }
    return { meta: { map: 'hubplaza', hz: 10, lv: 'hard', winner: 0, players: [{ tm: 0, b: 0 }, { tm: 1, b: 1 }] }, frames: fr };
  };
  const La = createBotLearner(); assert.ok(La.studyReplay(mk(true)) > 0);
  const acc = La.obs.acc;
  assert.ok(acc.skills.dash && acc.skills.dash.casts > 0 && acc.skills.dash.expo > 0, 'skill exposure and casts come from the bars');
  assert.ok(acc.lessons.deaths >= 10 && acc.lessons.still === acc.lessons.deaths && acc.lessons.head === acc.lessons.deaths, 'bot deaths are classified');
  assert.ok(acc.lessons['u:heal'] > 0, 'died with a defence ready is counted');
  const rep = lessonReport(acc.lessons).map((l) => l.id); assert.ok(rep.includes('still') && rep.includes('head') && rep.includes('u:heal'));
  const before = { ...La.brain.params }; for (let i = 0; i < 4; i++) { Object.assign(La.obs.acc.lessons, { deaths: 20, still: 20, head: 20, 'h:heal': 20, 'u:heal': 20 }); La.update(); }
  assert.ok(La.brain.params.strafeMin < before.strafeMin || La.brain.params.crouchRate > before.crouchRate, 'lessons move the numbers');
  assert.deepEqual(La.brain.human.vs.hard, { games: 1, botWins: 0 }, 'the bots lost this match against a person');
  assert.equal(La.describe().vs.hard.games, 1); assert.ok(Array.isArray(La.describe().lessons));
  const Lb = createBotLearner(); assert.ok(Lb.studyReplay(mk(false)) > 0, 'a replay without bars still teaches'); assert.equal(Lb.obs.acc.skills.dash.expo, 0, 'no bar, no exposure');
  assert.equal(botsWon([{ tm: 0, b: 0 }, { tm: 1, b: 1 }], 1, 0), true); assert.equal(botsWon([{ tm: 0, b: 0 }], 0, 0), null); assert.equal(botsWon([{ tm: 0, b: 0 }, { tm: 1, b: 1 }], 0, 1), null);
  const rt = cleanBrain(JSON.parse(brainText(La.brain))); assert.equal(rt.human.vs.hard.games, 1); assert.ok(rt.human.acc.lessons.deaths > 0, 'the committed file keeps the counts');
}

// "Commit learned bots": branch, file, pull request
const calls = [];
const fakeFetch = async (url, init = {}) => { calls.push([init.method || 'GET', url.replace('https://api.github.com/repos/', ''), init.body]); const u = url; const body = /git\/ref\/heads/.test(u) ? { object: { sha: 'abc' } } : /\/pulls$/.test(u) ? { html_url: 'https://github.com/x/y/pull/1' } : /contents/.test(u) && !init.method ? { sha: 'old' } : {}; return { status: 200, ok: true, json: async () => body }; };
assert.deepEqual(await commitBrain({ env: {}, text: 'x' }), { ok: false, configured: false });
const cr2 = await commitBrain({ env: { GITHUB_TOKEN: 't', GITHUB_REPO: 'a/b' }, fetchFn: fakeFetch, text: '{"v":1}\n', now: () => Date.UTC(2026, 9, 14, 12, 30) });
assert.ok(cr2.ok && cr2.url.endsWith('/pull/1') && cr2.branch.startsWith('learned-bots-'));
const put = calls.find((c) => c[0] === 'PUT'); assert.ok(put[1].startsWith('a/b/contents/data/botbrain.json') && JSON.parse(put[2]).sha === 'old');
assert.ok(calls.every((c) => !/^main$/.test(c[1])) && calls.some((c) => c[0] === 'POST' && /\/pulls$/.test(c[1])), 'opens a pull request, never pushes to main');

// the owner route over HTTP
const port = 4500 + Math.floor(Math.random() * 400), ddir = fs.mkdtempSync(path.join(os.tmpdir(), 'aimbl-'));
const srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(port), DATA_DIR: ddir, ADMIN_KEY: 'test-admin-key-123', OWNER_USERS: 'boss', GITHUB_TOKEN: '' }, stdio: 'ignore' });
try {
  const B = `http://127.0.0.1:${port}`;
  const j = async (p, body, key = 'test-admin-key-123') => { const rr = await fetch(B + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(key ? { 'x-admin-key': key } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { s: rr.status, ...(await rr.json().catch(() => ({}))) }; };
  for (let i = 0; i < 60; i++) { try { await fetch(B + '/api/tuning'); break; } catch { await new Promise((rr) => setTimeout(rr, 250)); } }
  assert.equal((await j('/api/admin/botbrain', null, 'wrong-key-1234567')).s, 401);
  let d = await j('/api/admin/botbrain'); assert.ok(d.ok && d.params.length === PARAMS.length && d.github === false);
  d = await j('/api/admin/botbrain', { op: 'param', id: 'turnMul', value: 1.25, lock: true }); assert.equal(d.params.find((p) => p.id === 'turnMul').value, 1.25); assert.ok(d.params.find((p) => p.id === 'turnMul').locked);
  assert.equal((await j('/api/admin/botbrain', { op: 'param', id: 'nope', value: 1 })).s, 400);
  d = await j('/api/admin/botbrain', { op: 'pause', on: true }); assert.equal(d.paused, true);
  d = await j('/api/admin/botbrain', { op: 'export' }); assert.equal(JSON.parse(d.text).params.turnMul, 1.25);
  d = await j('/api/admin/botbrain', { op: 'commit' }); assert.equal(d.ok, false); assert.match(d.error, /GITHUB_TOKEN/);
  d = await j('/api/admin/botbrain', { op: 'train', matches: 1, map: 'hubplaza' }); assert.ok(d.ok && d.train.running);
  for (let i = 0; i < 240 && d.train.running; i++) { await new Promise((rr) => setTimeout(rr, 500)); d = await j('/api/admin/botbrain'); }
  assert.ok(!d.train.running && d.train.rows.length === 1, 'training session finished');
} finally { srv.kill(); }
console.log('botlearn ok');
