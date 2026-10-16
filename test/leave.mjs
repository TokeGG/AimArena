// Leaving a match: every leave route goes through leaveMatch (stop the match, show Loading, then reload),
// and the static server answers repeat loads (the reload) with 304 and gzip instead of resending everything.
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
const fn = /function leaveMatch\(\) \{[\s\S]*?\n\}/.exec(main)[0];
for (const need of ['playing = false', 'searching = false', 'ws.close()', "'boot'", 'location.reload']) assert.ok(fn.includes(need), 'leaveMatch: ' + need);
assert.ok(/function frame\(now\) \{\n  if \(leaving\) return;/.test(main), 'the frame loop stops once leaving');
assert.ok(html.includes('id="boot"') && main.includes("getElementById('boot')"), 'a Loading splash covers the page until the menu is ready');

// pure state-reset check: run leaveMatch against a fake DOM
{
  const g = globalThis;
  const calls = [];
  const state = { playing: true, searching: true, leaving: false };
  const mk = new Function('document', 'location', 'ws', 'setTimeout', 'state', fn.replace('function leaveMatch() {', 'return function leaveMatch() {').replace(/\bleaving\b/g, 'state.leaving').replace(/\bplaying = false/, 'state.playing = false').replace(/\bsearching = false/, 'state.searching = false') + '\n');
  const doc = { pointerLockElement: {}, exitPointerLock() { calls.push('unlock'); }, getElementById: () => null, createElement: () => ({ style: {} }), body: { append() { calls.push('splash'); } } };
  const sock = { close() { calls.push('close'); } };
  const loc = { reload() { calls.push('reload'); } };
  const leave = mk(doc, loc, sock, (f) => f(), state);
  leave(); leave();
  assert.deepEqual(calls, ['unlock', 'close', 'splash', 'reload'], 'leave runs once: unlock, close, splash, reload');
  assert.equal(state.playing, false); assert.equal(state.searching, false);
  void g;
}

// static server: ETag + 304 + gzip
const port = 38000 + Math.floor(Math.random() * 1000);
const srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(port) }, cwd: new URL('..', import.meta.url).pathname, stdio: 'ignore' });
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
} finally { srv.kill(); }
console.log('leave ok');
