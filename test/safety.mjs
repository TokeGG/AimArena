// Server-level safety checks: security headers, admin API, bans, origin check, name rules, reports. Run: node test/safety.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { clientIp } from '../safety.js';

// whose address is it: the host's own header when CLIENT_IP_HEADER names one, never something a player can type
{
  const keep = { h: process.env.CLIENT_IP_HEADER, p: process.env.TRUST_PROXY_HOPS };
  const put = (k, v) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
  const req = (headers) => ({ headers, socket: { remoteAddress: '10.0.0.9' } });
  put('TRUST_PROXY_HOPS'); put('CLIENT_IP_HEADER', 'X-Real-IP');
  assert.equal(clientIp(req({ 'x-real-ip': '203.0.113.7', 'x-forwarded-for': '1.2.3.4' })), '203.0.113.7', 'the named header wins over a typed X-Forwarded-For');
  assert.equal(clientIp(req({ 'x-forwarded-for': '1.2.3.4' })), '10.0.0.9', 'without the named header the connection address is used, not X-Forwarded-For');
  put('CLIENT_IP_HEADER');
  assert.equal(clientIp(req({ 'x-real-ip': '203.0.113.7' })), '10.0.0.9', 'X-Real-IP means nothing unless the server was told to trust it');
  put('TRUST_PROXY_HOPS', '1');
  assert.equal(clientIp(req({ 'x-forwarded-for': '1.2.3.4, 198.51.100.2' })), '198.51.100.2', 'TRUST_PROXY_HOPS still works');
  put('CLIENT_IP_HEADER', keep.h); put('TRUST_PROXY_HOPS', keep.p);
}

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = 4100 + Math.floor(Math.random() * 90);
const KEY = 'test-admin-key-123456';
const srv = spawn('node', ['server.js'], { cwd: root, env: { ...process.env, PORT: String(port), ADMIN_KEY: KEY, DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'aim-safe-')) }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res, rej) => { srv.stdout.on('data', (d) => { if (String(d).includes('running')) res(); }); setTimeout(() => rej(new Error('start timeout')), 5000); });
const base = `http://localhost:${port}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const open = async (origin) => {
  const w = new WebSocket(`ws://localhost:${port}`, origin ? { headers: { Origin: origin } } : undefined);
  w.got = []; w.onmessage = (e) => w.got.push(JSON.parse(e.data));
  await new Promise((r, j) => { w.onopen = r; w.onerror = () => j(new Error('refused')); });
  return w;
};
const post = async (p, body, key = KEY) => (await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-admin-key': key }, body: JSON.stringify(body) })).json();
try {
  // headers
  const r = await fetch(base + '/');
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  { const pg = await fetch(base + '/admin'); const t = await pg.text(); assert.equal(pg.status, 200); assert.ok(t.includes('Aim Arena Admin') && t.includes('/api/admin/log'), 'admin page is served by the server'); }
  assert.equal((await (await fetch(base + '/api/admin/ping')).json()).enabled, true);
  assert.equal((await fetch(base + '/server.js')).status, 404, 'source files that are not served stay hidden');

  // admin API needs the key
  assert.equal((await fetch(base + '/api/admin/log')).status, 401);
  assert.equal((await fetch(base + '/api/admin/log', { headers: { 'x-admin-key': 'nope-nope-nope-nope' } })).status, 401);
  const log0 = await (await fetch(base + '/api/admin/log', { headers: { 'x-admin-key': KEY } })).json();
  assert.equal(log0.ok, true);

  // signup refuses bad names
  const bad = await (await fetch(base + '/api/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'Admin', password: 'secret123' }) })).json();
  assert.equal(bad.ok, false); assert.match(bad.error, /not allowed/);

  // cross-site websocket is refused, same-site / no-origin is fine
  await assert.rejects(open('https://evil.example'), /refused/);
  const okWs = await open(`http://localhost:${port}`);
  okWs.close();

  // guest names are filtered
  const g = await open();
  g.send(JSON.stringify({ t: 'join', name: 'f u c k', mode: 2, map: 'hubplaza' }));
  await wait(300);
  const wel = g.got.find((m) => m.t === 'welcome');
  assert.ok(wel && /^Player\d{3}$/.test(wel.name), `filtered guest name (${wel && wel.name})`);

  // oversize frame kills the connection
  const big = await open();
  big.send('x'.repeat(20000));
  await wait(300);
  assert.notEqual(big.readyState, 1, 'oversize message closes the socket');

  // reports
  const a = await open(), b = await open();
  a.send(JSON.stringify({ t: 'join', name: 'Alpha', mode: 2, map: 'hubplaza', team: 0 }));
  b.send(JSON.stringify({ t: 'join', name: 'Bravo', mode: 2, map: 'hubplaza', team: 1 }));
  await wait(500);
  const wa = a.got.find((m) => m.t === 'welcome'), wb = b.got.find((m) => m.t === 'welcome');
  assert.ok(wa && wb);
  a.send(JSON.stringify({ t: 'report', id: wb.id, reason: 'cheating' }));
  await wait(300);
  assert.ok(a.got.some((m) => m.t === 'notice'), 'reporter gets a confirmation');
  a.send(JSON.stringify({ t: 'report', id: wa.id, reason: 'cheating' })); // cannot report yourself
  const log1 = await (await fetch(base + '/api/admin/log', { headers: { 'x-admin-key': KEY } })).json();
  assert.ok(log1.log.some((e) => e.kind === 'report' && e.who === 'Bravo' && e.reason === 'cheating'));
  assert.equal(log1.log.filter((e) => e.kind === 'report').length, 1);
  const bravo = log1.online.find((o) => o.name === 'Bravo');
  assert.ok(bravo && /^[0-9a-f]{12}$/.test(bravo.ip), 'only hashed addresses are exposed');

  // banning an address removes the player and refuses new sockets
  assert.equal((await post('/api/admin/ban', { type: 'ip', id: bravo.ip, hours: 1, reason: 'test' })).ok, true);
  await wait(300);
  assert.notEqual(b.readyState, 1, 'banned player is disconnected');
  await assert.rejects(open(), /refused/);
  assert.equal((await post('/api/admin/unban', { type: 'ip', id: bravo.ip })).ok, true);
  (await open()).close();

  // account ban blocks joins
  const su = await (await fetch(base + '/api/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'Troll_1', password: 'secret123' }) })).json();
  assert.equal(su.ok, true);
  await post('/api/admin/ban', { type: 'user', id: 'troll_1', hours: 0, reason: 'test' });
  const t = await open();
  t.send(JSON.stringify({ t: 'join', name: 'x', mode: 2, map: 'hubplaza', token: su.token }));
  await wait(300);
  assert.ok(t.got.some((m) => m.t === 'error' && /suspended/.test(m.msg)), 'banned account cannot join');
  // v0.9.2 hardening
  assert.equal(r.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert.ok(r.headers.get('strict-transport-security'));
  assert.equal((await fetch(base + '/', { method: 'POST' })).status, 405, 'static files only answer GET/HEAD');
  for (const bad of ['__proto__', 'constructor', 'Admin_Bob', 'Owner']) {
    const x = await (await fetch(base + '/api/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: bad, password: 'secret123' }) })).json();
    assert.equal(x.ok, false, `reserved name ${bad} refused`);
  }
  // raw socket abuse: each of these must get the connection dropped, and the server must keep serving
  const net = await import('node:net');
  const rawWs = (frames) => new Promise((resolve) => {
    const sock = net.connect(port, 'localhost', () => {
      sock.write(`GET / HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`);
    });
    let sent = false; let closed = false;
    sock.on('data', (d) => { if (!sent && String(d).includes('101')) { sent = true; for (const f of frames) sock.write(f); } });
    sock.on('close', () => { closed = true; resolve(true); });
    sock.on('error', () => {});
    setTimeout(() => { if (!closed) { sock.destroy(); resolve(false); } }, 1500);
  });
  const frame = (op, fin, payload) => { const m = Buffer.from([1, 2, 3, 4]); const p = Buffer.from(payload); for (let i = 0; i < p.length; i++) p[i] ^= m[i & 3]; return Buffer.concat([Buffer.from([(fin ? 0x80 : 0) | op, 0x80 | p.length]), m, p]); };
  const chunk = 'x'.repeat(100);
  assert.equal(await rawWs([frame(0x1, false, chunk), ...Array(100).fill(0).map(() => frame(0x0, false, chunk))]), true, 'endless fragmented message is cut off');
  assert.equal(await rawWs([frame(0x9, false, 'hi')]), true, 'fragmented control frame is refused');
  assert.equal(await rawWs([frame(0x3, true, 'hi')]), true, 'unknown opcode is refused');
  assert.equal(await rawWs([frame(0x0, true, 'hi')]), true, 'continuation with no start is refused');
  assert.equal((await fetch(base + '/version')).status, 200, 'server still healthy after abuse');
  console.log('safety: ok');
} finally { srv.kill(); }
