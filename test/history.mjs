// Match history API: needs a session, starts empty for a new account.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aim-hist-'));
const port = 4200 + Math.floor(Math.random() * 90);
const srv = spawn('node', ['server.js'], { cwd: root, env: { ...process.env, PORT: String(port), DATA_DIR: dir }, stdio: ['ignore', 'pipe', 'inherit'] });
try {
  await new Promise((res, rej) => { srv.stdout.on('data', (d) => { if (String(d).includes('running')) res(); }); setTimeout(() => rej(new Error('start timeout')), 5000); });
  const base = `http://127.0.0.1:${port}`;
  assert.equal((await fetch(base + '/api/history')).status, 401, 'history needs a session');
  const up = await (await fetch(base + '/api/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'Histo', password: 'password123' }) })).json();
  assert.ok(up.ok && up.token, 'signup: ' + JSON.stringify(up));
  const h = await (await fetch(base + '/api/history', { headers: { authorization: 'Bearer ' + up.token } })).json();
  assert.deepEqual(h, { ok: true, matches: [] });
  console.log('history ok');
} finally { srv.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
