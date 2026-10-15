// Icon packs and the commit routes over HTTP: upload, serve, assign to a skill, delete falls back, dev powers and their deny toggles, audit log.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { readZip, writeZip } from '../zipread.js';

function webp(w = 128, h = 128) {
  const data = Buffer.alloc(10); data[0] = 0x2f; data.writeUInt32LE((w - 1) | ((h - 1) << 14), 1);
  const chunk = Buffer.concat([Buffer.from('VP8L'), Buffer.alloc(4), data]); chunk.writeUInt32LE(data.length, 4);
  const body = Buffer.concat([Buffer.from('WEBP'), chunk]); const b = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), body]); b.writeUInt32LE(body.length, 4); return b;
}
const port = 4100 + Math.floor(Math.random() * 300), ddir = fs.mkdtempSync(path.join(os.tmpdir(), 'aimpk-'));
const srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(port), DATA_DIR: ddir, OWNER_USERS: 'boss', ADMIN_KEY: 'test-admin-key-123', GITHUB_TOKEN: '' }, stdio: 'ignore' });
try {
  const B = `http://127.0.0.1:${port}`;
  const j = async (p, b, tk) => { const r = await fetch(B + p, { method: b ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(tk ? { Authorization: 'Bearer ' + tk } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, ...(await r.json().catch(() => ({}))) }; };
  for (let i = 0; i < 60; i++) { try { await fetch(B + '/api/tuning'); break; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  const tok = async (n) => (await j('/api/signup', { username: n, password: 'passw0rd!x' })).token;
  const boss = await tok('boss'), devy = await tok('devy'), plain = await tok('plainy');
  assert.ok((await j('/api/admin/dev', { username: 'devy', on: true }, boss)).ok);
  const icon = webp().toString('base64');

  // upload: owner and dev with the default powers; players and strangers are refused
  assert.equal((await j('/api/admin/iconpacks', { pack: 'x-pack', icons: [{ name: 'a', webp: icon }] }, plain)).s, 401);
  assert.equal((await j('/api/admin/iconpacks', { pack: 'x-pack', icons: [{ name: 'a', webp: icon }] })).s, 401);
  let r = await j('/api/admin/iconpacks', { pack: 'fire-pack', icons: [{ name: 'Ball', webp: icon }, { name: 'Bolt', webp: icon }] }, boss);
  assert.ok(r.ok && r.count === 2 && r.packs.length === 1, JSON.stringify(r));
  assert.equal((await j('/api/admin/iconpacks', { pack: 'bad', icons: [{ name: 'a', webp: webp(64, 64).toString('base64') }] }, boss)).s, 400);
  r = await j('/api/admin/iconpacks', { pack: 'zip-pack', zip: writeZip([{ name: 'a.webp', data: webp() }, { name: '../x.webp', data: webp() }]).toString('base64') }, devy);
  assert.equal(r.s, 400); assert.match(r.error, /unsafe path/);
  r = await j('/api/admin/iconpacks', { pack: 'zip-pack', zip: writeZip([{ name: 'a.webp', data: webp() }]).toString('base64') }, devy);
  assert.ok(r.ok && r.count === 1);
  assert.equal((await j('/api/admin/iconpacks', null, plain)).s, 401);
  assert.equal((await j('/api/admin/iconpacks', null, boss)).icons.length, 3);

  // served as WebP from the safe path only
  const f = await fetch(B + '/uploads/pack/fire-pack/ball.webp'); assert.equal(f.status, 200); assert.equal(f.headers.get('content-type'), 'image/webp'); assert.deepEqual(Buffer.from(await f.arrayBuffer()), webp());
  for (const u of ['/uploads/pack/fire-pack/nope.webp', '/uploads/pack/nope-pack/ball.webp', '/uploads/pack/fire-pack/..%2fball.webp', '/uploads/pack/../server.js', '/uploads/pack/fire-pack/ball.png']) assert.notEqual((await fetch(B + u)).status, 200, u);

  // assign to a skill: what players load shows it; an icon from a pack that does not exist is dropped
  const url = '/uploads/pack/fire-pack/ball.webp';
  r = await j('/api/admin/tuning', { tune: { dash: { icon: url }, blink: { icon: '/uploads/pack/ghost-pack/a.webp' } } }, boss);
  assert.ok(r.ok && r.tune.dash.icon === url && !r.tune.blink, JSON.stringify(r.tune));
  assert.equal((await j('/api/tuning')).tune.dash.icon, url);
  // rename, then delete: the skill falls back to its own art and the picture is gone
  assert.ok((await j('/api/admin/iconpack/rename', { id: 'fire-pack', name: 'Fire' }, boss)).packs.some((p) => p.name === 'Fire'));
  r = await j('/api/admin/iconpack/delete', { id: 'fire-pack' }, boss);
  assert.ok(r.ok && r.reset === 1 && !r.tune.dash, JSON.stringify(r));
  assert.equal((await j('/api/tuning')).tune.dash, undefined); assert.equal((await fetch(B + url)).status, 404);
  assert.equal((await j('/api/admin/iconpack/delete', { id: 'fire-pack' }, boss)).s, 404);

  // the deny toggles: icon packs follow the skill art powers; commit follows commit / tuneany / numberslive
  const setDev = (powers) => j('/api/admin/dev', { username: 'devy', powers }, boss);
  await setDev(['deny:tuning', 'deny:models']); assert.equal((await j('/api/admin/iconpacks', null, devy)).s, 403);
  await setDev(['deny:tuning']); assert.equal((await j('/api/admin/iconpacks', null, devy)).s, 200);
  await setDev([]);
  let st = await j('/api/admin/commit', null, devy);
  assert.ok(st.ok && st.github === false && st.direct === false); assert.deepEqual(st.kinds.map((k) => k.id), ['tuning', 'rules', 'hud', 'maps', 'iconpacks', 'clips']);
  st = await j('/api/admin/commit', null, boss); assert.ok(st.kinds.some((k) => k.id === 'botbrain'));
  await setDev(['deny:tuneany']); st = await j('/api/admin/commit', null, devy); assert.deepEqual(st.kinds.map((k) => k.id), ['tuning', 'rules', 'hud']);
  assert.equal((await j('/api/admin/commit', { kinds: ['maps'] }, devy)).s, 403);
  assert.equal((await j('/api/admin/commit', { kinds: ['botbrain'] }, devy)).s, 403);
  await setDev(['deny:commit']); assert.equal((await j('/api/admin/commit', null, devy)).s, 403); assert.equal((await j('/api/admin/commit', { kinds: ['tuning'] }, devy)).s, 403);
  await setDev([]); assert.equal((await j('/api/admin/commit', { kinds: ['tuning'], direct: true }, devy)).s, 403, 'straight to main needs its own power');
  await setDev(['power:numberslive']); assert.equal((await j('/api/admin/commit', null, devy)).direct, true);
  assert.equal((await j('/api/admin/commit', { kinds: [] }, boss)).s, 400);
  assert.equal((await j('/api/admin/commit', { kinds: ['tuning'] }, plain)).s, 401);

  // no token: the files come back as a zip to download instead, and nothing says anything about a token value
  r = await j('/api/admin/commit', { kinds: ['tuning', 'rules', 'iconpacks', 'botbrain'] }, boss);
  assert.equal(r.ok, false); assert.equal(r.configured, false); assert.match(r.error, /GITHUB_TOKEN/);
  const z = readZip(Buffer.from(r.zip, 'base64')); assert.ok(z.files.some((x) => x.name === 'data/live/tuning.json') && z.files.some((x) => x.name === 'icons/packs/zip-pack/a.webp') && z.files.some((x) => x.name === 'data/botbrain.json'));
  assert.ok(z.files.every((x) => x.name.startsWith('data/') || x.name.startsWith('icons/packs/')));
  // the audit log heard about the packs
  const log = await j('/api/admin/log', null, boss); const text = JSON.stringify(log.log);
  assert.match(text, /uploaded an icon pack: fire-pack/); assert.match(text, /deleted an icon pack: fire-pack/);
  console.log('packsrv: ok');
} finally { srv.kill(); try { fs.rmSync(ddir, { recursive: true, force: true }); } catch { /* the server was still writing */ } }
