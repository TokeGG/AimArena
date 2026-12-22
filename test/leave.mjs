// Leaving a match: every leave route goes through leaveMatch (stop the match, show Loading, then reload),
// and the static server answers repeat loads (the reload) with 304 and gzip instead of resending everything.
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';

const main = fs.readFileSync(new URL('../main.js', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
for (const id of ['leave', 'endleave', 'specleave', 'searchcancel']) {
  const m = new RegExp(`\\$\\('${id}'\\)\\.onclick = [^\\n]*`).exec(main);
  assert.ok(m, id + ' handler exists');
  assert.ok(/leaveMatch\(\)/.test(m[0]) && !/location\.reload/.test(m[0]), id + ' leaves through leaveMatch');
}
assert.ok(/lv\.onclick = \(\) => leaveMatch\(\)/.test(main), 'the replay Leave button uses leaveMatch');
const grab = (name) => new RegExp(`function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`).exec(main)[0];
const reloadFn = grab('reloadToMenu'), exitFn = grab('exitToMenu'), leaveFn = grab('leaveMatch');
for (const need of ['playing = false', 'searching = false', 'ws.close()', "'boot'", 'location.reload']) assert.ok(reloadFn.includes(need), 'reloadToMenu: ' + need);
// the in-place leave: resets every match variable and overlay, checks itself, and falls back to the reload
for (const need of ['clearInterval(pingTimer)', 'ws.close()', 'ws = null', 'playing = false', 'searching = false', 'spec = false', 'inRange = false', 'latest = null', 'snaps = []', 'pending = []', 'kc = null', 'ents.clear()', 'syncZones([])', 'tickEffects(Infinity)', 'floaters.length = 0', 'menuMapHook()', "$('menu').classList.remove('hidden')", "'hud', 'pause', 'pickover'", 'throw new Error']) assert.ok(exitFn.includes(need), 'exitToMenu: ' + need);
assert.ok(!/location\.reload/.test(exitFn), 'exitToMenu never reloads by itself');
assert.ok(/try \{ exitToMenu\(\); \} catch/.test(leaveFn) && leaveFn.includes('reloadToMenu()'), 'leaveMatch falls back to the reload when the reset fails');
assert.ok(/replayOpen/.test(leaveFn), 'a replay still reloads');
assert.ok(/function frame\(now\) \{\r?\n  if \(leaving\) return;/.test(main), 'the frame loop stops while reloading');
assert.ok(html.includes('id="boot"') && main.includes("getElementById('boot')"), 'a Loading splash covers the page until the menu is ready');

// pure state check: the reload path against a fake DOM
{
  const calls = [];
  const state = { playing: true, searching: true, leaving: false };
  const mk = new Function('document', 'location', 'ws', 'setTimeout', 'state', 'return ' + reloadFn.replace('function reloadToMenu()', 'function f()').replace(/\bleaving\b/g, 'state.leaving').replace(/\bplaying = false/, 'state.playing = false').replace(/\bsearching = false/, 'state.searching = false'));
  const doc = { pointerLockElement: {}, exitPointerLock() { calls.push('unlock'); }, getElementById: () => null, createElement: () => ({ style: {} }), body: { append() { calls.push('splash'); } } };
  const leave = mk(doc, { reload() { calls.push('reload'); } }, { close() { calls.push('close'); } }, (f) => f(), state);
  leave();
  assert.deepEqual(calls, ['unlock', 'close', 'splash', 'reload']);
  assert.equal(state.playing, false); assert.equal(state.searching, false);
}

// static server: ETag + 304 + gzip
const port = 38000 + Math.floor(Math.random() * 1000);
const srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(port) }, cwd: fileURLToPath(new URL('..', import.meta.url)), stdio: 'ignore' });
const get = (p, h = {}) => new Promise((res, rej) => { http.get({ port, path: p, headers: h }, (r) => { const c = []; r.on('data', (d) => c.push(d)); r.on('end', () => res({ r, body: Buffer.concat(c) })); }).on('error', rej); });
try {
  for (let i = 0; i < 50; i++) { try { await get('/version'); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
  const a = await get('/main.js', { 'accept-encoding': 'gzip' });
  assert.equal(a.r.statusCode, 200);
  assert.equal(a.r.headers['content-encoding'], 'gzip');
  assert.ok(a.r.headers.etag);
  assert.equal(zlib.gunzipSync(a.body).toString(), main, 'gzip body is the file');
  const b = await get('/main.js', { 'if-none-match': a.r.headers.etag, 'accept-encoding': 'gzip' });
  assert.equal(b.r.statusCode, 304); assert.equal(b.body.length, 0);
  const c = await get('/main.js');
  assert.equal(c.r.statusCode, 200); assert.equal(c.body.toString(), main, 'no gzip unless asked');
  const d = await get('/models/glock.pak');
  assert.equal(d.r.statusCode, 200); assert.ok(d.r.headers.etag);
  assert.equal((await get('/models/glock.pak', { 'if-none-match': d.r.headers.etag })).r.statusCode, 304);
  assert.match(d.r.headers['cache-control'], /max-age=3600/);
  assert.match((await get('/models/glock.pak?v=2')).r.headers['cache-control'], /immutable/, 'versioned packs are cached for good');
} finally { srv.kill(); }
console.log('leave ok');
