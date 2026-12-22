// Tests for the staff tools: play time buckets, account rename, replay save / list / prune. Run: node test/devtools.mjs
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { createStore } from '../store.js';
import { createAuth, usernameError } from '../auth.js';
import { createPlayTime } from '../playtime.js';
import { ReplayRecorder, createReplayStore, unpackReplay, packReplay } from '../replays.js';
import { hasPower } from '../devpowers.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aimdt-'));
const store = createStore({ DATA_DIR: dir });

// ---- play time ----
let clock = Date.UTC(2026, 9, 12, 12, 0, 0);
const pt = createPlayTime(store, () => clock);
pt.add('Alice', 90); pt.add('alice', 30); pt.add('bob', 600);
pt.add('', 5); pt.add('x', -3); pt.add('bad name!!', 5); // ignored
clock -= 86400000; pt.add('alice', 60, clock); // yesterday
clock -= 40 * 86400000; pt.add('alice', 600, clock); // 40 days ago: counts in the lifetime total only
clock = Date.UTC(2026, 9, 12, 13, 0, 0);
let rep = await pt.report();
assert.equal(rep.days.length, 30);
assert.equal(rep.days[29].day, '2026-10-12'); assert.equal(rep.days[28].day, '2026-10-11');
assert.equal(rep.days[29].minutes, 12); // 120 s + 600 s = 12 min
assert.equal(rep.days[28].minutes, 1);
assert.equal(rep.players, 2);
assert.equal(rep.top[0].name, 'alice');
assert.equal(rep.top[0].totalMinutes, Math.round((120 + 60 + 600) / 60)); assert.equal(rep.top[0].minutes30, 3);
assert.equal(rep.top[1].name, 'bob');
const rec = await pt.get('alice'); assert.ok(!Object.keys(rec.days).includes('2026-09-02')); assert.equal(rec.total, 780);
// persists through the store and a rename moves it
const pt2 = createPlayTime(store, () => clock); assert.equal((await pt2.get('bob')).total, 600);
await pt2.rename('bob', 'robert'); assert.equal((await pt2.get('bob')).total, 0); assert.equal((await pt2.get('robert')).total, 600);
assert.deepEqual((await pt2.report()).top.map((r) => r.name).sort(), ['alice', 'robert']);

// ---- rename ----
const auth = createAuth(store);
assert.equal(usernameError('good_name'), ''); assert.ok(usernameError('ab')); assert.ok(usernameError('adminfoo')); assert.ok(usernameError('has space'));
await auth.signup('Carol', 'secret1'); await auth.signup('Dave', 'secret2');
await store.set('hud:carol', '{"layout":1}'); await store.set('hud2:carol', '{"layout":2}');
assert.equal((await auth.rename('carol', 'ab')).ok, false);          // too short
assert.equal((await auth.rename('carol', 'admin1')).ok, false);      // reserved
assert.equal((await auth.rename('carol', 'dave')).error, 'Username taken');
assert.equal((await auth.rename('nobody', 'zed')).ok, false);
const r = await auth.rename('carol', 'Caroline'); assert.equal(r.ok, true);
assert.equal(await auth.getUser('carol'), null);
assert.equal((await auth.getUser('caroline')).username, 'Caroline');
assert.equal(await store.get('hud:carol'), null); assert.equal(await store.get('hud:caroline'), '{"layout":1}'); assert.equal(await store.get('hud2:carol'), null); assert.equal(await store.get('hud2:caroline'), '{"layout":2}');
assert.equal((await auth.login('Caroline', 'secret1')).ok, true);     // same password
assert.equal((await auth.login('carol', 'secret1')).ok, false);
assert.equal((await auth.rename('Caroline', 'CAROLINE')).ok, true);   // changing only the case is fine
assert.ok(JSON.parse(await store.get('idx:users')).includes('caroline') && !JSON.parse(await store.get('idx:users')).includes('carol'));
await auth.updateUser('dave', (u) => { u.wins = 5; u.mwins = 5; });
assert.ok((await auth.leaderboard('wins', 10)).some((u) => u.username === 'Dave'));
await auth.rename('dave', 'Davey'); assert.ok((await auth.leaderboard('wins', 10)).some((u) => u.username === 'Davey'));
assert.ok(!(await auth.leaderboard('wins', 10)).some((u) => u.username === 'Dave'));

assert.ok((await auth.allUsers('', 10)).length >= 2); assert.deepEqual((await auth.allUsers('davey', 10)).map((u) => u.username), ['Davey']);

{ const sim = await import('../sim.js'); const f = sim.SPELL_FIELDS[0], b = sim.num(f.spell, f.key); sim.applyNums({ [f.spell]: { [f.key]: f.max } }); assert.equal(sim.num(f.spell, f.key), f.max); sim.applyNums({}); assert.equal(sim.num(f.spell, f.key), b); }

// ---- powers ----
for (const id of ['time', 'rename', 'replays']) { assert.equal(hasPower([], id), false); assert.equal(hasPower([`power:${id}`], id), true); }

// ---- replays ----
const mkSnap = (n, extra = {}) => ({ t: 's', n, ph: 'live', p: [{ id: 0, tm: 0, n: 'Ann', md: 'x', lk: 'abc', mh: 100, b: 0, x: n, hp: 100 }, { id: 1, tm: 1, n: 'Bot', md: 'y', lk: 'def', mh: 100, b: 1, x: -n, hp: 90 }], ev: [{ k: 'hit', n }], ...extra });
const recr = new ReplayRecorder({ every: 3 });
for (let i = 0; i < 300; i++) recr.push(mkSnap(i));
assert.equal(recr.length, 100);
const sample = JSON.parse(recr.frames[1]);
assert.equal(sample.p[0].n, undefined); assert.equal(sample.p[0].x, 3);   // roster fields are stored once
assert.equal(sample.ev.length, 3);                                        // events of the skipped snapshots are kept
const rs = createReplayStore({ kind: 'file', dir, max: 3 });
assert.equal(rs.backend, 'file'); assert.equal(rs.enabled, true);
const ids = [];
for (let i = 0; i < 5; i++) { const m = await rs.save({ at: 1000 + i, map: 'm', mode: 2, ver: '0.1.0', dur: 10 }, recr.frames, recr.roster); assert.ok(m && m.id && m.bytes > 0); ids.push(m.id); }
let list = await rs.list(); assert.equal(list.length, 3); assert.deepEqual(list.map((m) => m.id), ids.slice(2).reverse()); // newest first, oldest dropped
assert.ok(!fs.existsSync(path.join(dir, 'replays', `${ids[0]}.json.gz`)));
const full = unpackReplay(await rs.get(ids[4]));
assert.equal(full.frames.length, 100); assert.equal(full.frames[5].p[1].n, 'Bot'); assert.equal(full.meta.ver, '0.1.0'); assert.equal(full.meta.hz, 10);
assert.equal(await rs.get('../etc/passwd'), null); assert.equal(await rs.get(ids[0]), null);
// survives a restart (metas are re-read from the folder)
assert.equal((await createReplayStore({ kind: 'file', dir, max: 3 }).list()).length, 3);
assert.equal(await rs.remove(ids[4]), true); assert.equal(await rs.remove(ids[4]), false); assert.equal((await rs.list()).length, 2);
assert.equal(await rs.prune(), 2); assert.equal((await rs.list()).length, 0);
// size cap: noise does not compress, so the frame rate is thinned or the end is cut until it fits
const big = new ReplayRecorder({ every: 1 });
for (let i = 0; i < 400; i++) big.push(mkSnap(i, { junk: Array.from({ length: 200 }, () => Math.random()) }));
const gz = packReplay({ map: 'm' }, big.frames, big.roster, 150 * 1024);
assert.ok(gz && gz.length <= 150 * 1024); const small = unpackReplay(gz); assert.ok(small.frames.length < 400);
assert.equal(packReplay({}, big.frames, big.roster, 50), null);
// other backends
const up = createReplayStore({ kind: 'upstash', dir }); assert.equal(up.enabled, false); assert.equal(await up.save({}, ['{}'], {}), null);
fs.writeFileSync(path.join(dir, 'blocker'), 'x');
const mem = createReplayStore({ kind: 'file', dir: path.join(dir, 'blocker') }); assert.equal(mem.backend, 'memory');
const mm = await mem.save({ at: 5 }, recr.frames, recr.roster); assert.ok(mm); assert.equal((await mem.list()).length, 1); assert.ok(await mem.get(mm.id));

// ---- staff routes over HTTP: proposals, save-for-everyone power, match tools ----
{
  const { spawn } = await import('node:child_process');
  const port = 3640 + Math.floor(Math.random() * 50), ddir = fs.mkdtempSync(path.join(os.tmpdir(), 'aimst-'));
  const srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(port), DATA_DIR: ddir, OWNER_USERS: 'boss', ADMIN_KEY: '' }, stdio: 'ignore' });
  try {
    const B = `http://127.0.0.1:${port}`;
    const j = async (p, b, tk) => { const r = await fetch(B + p, { method: b ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(tk ? { Authorization: 'Bearer ' + tk } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, ...(await r.json().catch(() => ({}))) }; };
    for (let i = 0; i < 50; i++) { try { await fetch(B + '/api/tuning'); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
    const tok = async (n) => (await j('/api/signup', { username: n, password: 'passw0rd!x' })).token;
    const boss = await tok('boss'), dev = await tok('devy'), plain = await tok('plainy');
    assert.equal((await j('/api/admin/dev', { username: 'devy', on: true }, boss)).ok, true);
    // nobody but staff sees proposals
    assert.equal((await j('/api/admin/proposals', null, plain)).s === 200, false);
    assert.equal((await j('/api/admin/proposals', null)).s === 200, false);
    // saving live is on for devs by default; the owner can take it away (then the dev proposes)
    const cur0 = (await j('/api/admin/devs', null, boss)).grants;
    assert.equal((await j('/api/admin/dev', { username: 'devy', powers: [...(cur0.devy || []), 'deny:savelive'] }, boss)).ok, true);
    assert.equal((await j('/api/admin/tuning', { tune: { dash: { cd: 4 } } }, dev)).s, 403);
    assert.equal((await j('/api/admin/proposals', { op: 'add', tune: {} }, dev)).ok, false); // empty
    const pr = await j('/api/admin/proposals', { op: 'add', title: 'Faster dash', tune: { dash: { cd: 4 } } }, dev); assert.equal(pr.ok, true);
    assert.equal((await j('/api/admin/proposals', { op: 'apply', id: pr.proposal.id }, dev)).s, 403); // only the owner applies
    assert.equal((await j('/api/tuning')).tune.dash, undefined);
    assert.equal((await j('/api/admin/proposals', null, dev)).proposals.length, 1);
    const ap = await j('/api/admin/proposals', { op: 'apply', id: pr.proposal.id }, boss); assert.equal(ap.ok, true);
    assert.equal((await j('/api/tuning')).tune.dash.cd, 4);
    assert.equal((await j('/api/admin/proposals', { op: 'apply', id: pr.proposal.id }, boss)).ok, false); // already handled
    // give it back and the dev saves live
    const cur = (await j('/api/admin/devs', null, boss)).grants;
    assert.equal((await j('/api/admin/dev', { username: 'devy', powers: (cur.devy || []).filter((g) => g !== 'deny:savelive') }, boss)).ok, true);
    assert.equal((await j('/api/admin/tuning', { tune: {} }, dev)).ok, true);
    // match tools need the matchctl power and a live match
    assert.equal((await j('/api/admin/match/ctl', { id: 'x', act: 'pause' }, dev)).s, 403);
    assert.equal((await j('/api/admin/match/ctl', { id: 'nope', act: 'pause' }, boss)).s, 404);
    assert.equal((await j('/api/admin/match/info?id=nope', null, boss)).s, 404);
    assert.equal((await j('/api/admin/match/info?id=nope', null, plain)).s === 404, false);
  } finally { srv.kill(); await new Promise((r) => setTimeout(r, 400)); try { fs.rmSync(ddir, { recursive: true, force: true, maxRetries: 5 }); } catch { /* temp folder */ } }
}

await store.flush(); fs.rmSync(dir, { recursive: true, force: true });
console.log('devtools: ok');
