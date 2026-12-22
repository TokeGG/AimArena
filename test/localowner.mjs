// The owner is always signed in on their own computer, and nobody can be anywhere else (server.js localOwnerFor).
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)), base = 39000 + Math.floor(Math.random() * 900);
const ask = (port, p, { method = 'GET', headers = {}, host = '127.0.0.1' } = {}) => new Promise((res, rej) => { const q = http.request({ host, port, path: p, method, headers }, (r) => { const c = []; r.on('data', (d) => c.push(d)); r.on('end', () => { let j = {}; try { j = JSON.parse(Buffer.concat(c)); } catch { /* not json */ } res({ s: r.statusCode, j }); }); }); q.on('error', rej); q.end(); });
async function withServer(i, env, f) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aim-owner-')), port = base + i, clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(RAILWAY_|RENDER|UPSTASH_|LOCAL_OWNER|OWNER_USERS)/.test(k)));
  const srv = spawn(process.execPath, ['server.js'], { cwd: root, stdio: 'ignore', env: { ...clean, DATA_DIR: dir, PORT: String(port), ...env } });
  try { for (let k = 0; k < 60; k++) { try { await ask(port, '/version'); break; } catch { await new Promise((r) => setTimeout(r, 150)); } } await f(port); } finally { srv.kill(); await new Promise((r) => setTimeout(r, 100)); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
}
const POST = { method: 'POST' }, on = { LOCAL_OWNER: 'Toke', OWNER_USERS: 'toke' };
await Promise.all([
  withServer(0, on, async (port) => {
    const r = await ask(port, '/api/local-owner', POST); assert.equal(r.s, 200); assert.ok(r.j.token);
    const me = await ask(port, '/api/me', { headers: { authorization: 'Bearer ' + r.j.token } }); assert.equal(me.j.profile.username, 'Toke'); assert.equal(me.j.profile.owner, true, 'may open the dev panel');
    assert.equal((await ask(port, '/api/local-owner', { ...POST, headers: { 'x-forwarded-for': '1.2.3.4' } })).s, 404, 'not through a proxy');
    assert.equal((await ask(port, '/api/local-owner', { ...POST, headers: { host: 'evil.example' } })).s, 404, 'not under another name');
    assert.equal((await ask(port, '/api/local-owner', { ...POST, headers: { origin: 'https://evil.example' } })).s, 404, 'not for another site');
    assert.notEqual((await ask(port, '/api/local-owner')).s, 200, 'a plain visit does nothing');
    const lan = Object.values(os.networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && !a.internal);
    if (lan) { const far = await ask(port, '/api/local-owner', { ...POST, host: lan.address, headers: { host: 'localhost:' + port } }).catch(() => ({ s: 404 })); assert.equal(far.s, 404, 'not from the network'); }
  }),
  withServer(1, {}, async (port) => assert.equal((await ask(port, '/api/local-owner', POST)).s, 404, 'off unless asked for')),
  withServer(2, { ...on, RAILWAY_ENVIRONMENT: 'production' }, async (port) => assert.equal((await ask(port, '/api/local-owner', POST)).s, 404, 'never when hosted')),
]);
console.log('localowner: ok');
