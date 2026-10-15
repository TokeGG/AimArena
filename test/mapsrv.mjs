// Map look / tint / availability: the data rules (maps.js) and the owner routes over HTTP (server.js).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { MAPS, TEAM_MAP_IDS, FFA_MAP_IDS, cleanWallPiece, cleanLook, cleanMapOff, applyMapOff, mapAllowed, registerCustomMap, hideCustomMap } from '../maps.js';

// per-piece tint is validated and optional
assert.equal(cleanWallPiece({ minX: 0, maxX: 2, minZ: 0, maxZ: 2, h: 3, tint: '#AABBCC' }, 50).wall.tint, '#aabbcc');
assert.equal(cleanWallPiece({ minX: 0, maxX: 2, minZ: 0, maxZ: 2, h: 3, tint: 'red' }, 50).wall.tint, undefined);
assert.equal(cleanWallPiece({ minX: 0, maxX: 2, minZ: 0, maxZ: 2, h: 3 }, 50).wall.tint, undefined);
assert.deepEqual(cleanLook({ colors: { stone: '#112233', floor: '#fff', gold: '#000000' } }), { colors: { stone: '#112233', gold: '#000000' } });
// availability: unknown maps and non-false values are dropped; off everywhere = out of the pick lists, off in one mode = still listed
assert.deepEqual(cleanMapOff({ hubplaza: { m2: false, ranked: 1 }, nope: { m2: false }, range: { m2: false } }), { hubplaza: { m2: false } });
applyMapOff({ cellblock: { m2: false, m3: false }, dust2: { quick: false }, highline: { ranked: false } });
assert.ok(!TEAM_MAP_IDS.includes('cellblock') && FFA_MAP_IDS.includes('dust2') && TEAM_MAP_IDS.includes('highline'));
assert.equal(mapAllowed('highline', 'm2', 'ranked'), false); assert.equal(mapAllowed('highline', 'm2', 'quick'), true); assert.equal(mapAllowed('hubplaza', 'm3', 'ranked'), true);
applyMapOff({}); assert.ok(TEAM_MAP_IDS.includes('cellblock'));
// a draft stays out of the lists through an availability change
registerCustomMap({ id: 'c_tint01', name: 'T', from: 'cellblock', walls: [], style: 'sandstone', colors: { stone: '#445566' }, hidden: true });
assert.equal(MAPS.c_tint01.colors.stone, '#445566'); assert.equal(typeof MAPS.c_tint01.theme.floor, 'string', 'the floor css colour is not replaced'); applyMapOff({}); assert.ok(!TEAM_MAP_IDS.includes('c_tint01')); hideCustomMap('c_tint01');

// the routes
const port = 3700 + Math.floor(Math.random() * 90), ddir = fs.mkdtempSync(path.join(os.tmpdir(), 'aimmap-'));
const srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(port), DATA_DIR: ddir, OWNER_USERS: 'boss', ADMIN_KEY: '' }, stdio: 'ignore' });
try {
  const B = `http://127.0.0.1:${port}`;
  const j = async (p, b, tk) => { const r = await fetch(B + p, { method: b ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(tk ? { Authorization: 'Bearer ' + tk } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, ...(await r.json().catch(() => ({}))) }; };
  for (let i = 0; i < 60; i++) { try { await fetch(B + '/api/tuning'); break; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  const boss = (await j('/api/signup', { username: 'boss', password: 'passw0rd!x' })).token, plain = (await j('/api/signup', { username: 'plainy', password: 'passw0rd!x' })).token;
  const wall = { minX: -2, maxX: 2, minZ: -1, maxZ: 1, h: 3, kind: 'cover', tint: '#aa5500' };
  const r1 = await j('/api/admin/custommap', { from: 'hubplaza', name: 'Tinted', walls: [wall, { ...wall, minX: 5, maxX: 8, tint: 'bad' }], style: 'sandstone', colors: { stone: '#112233', gold: 'zzz' }, hidden: true }, boss);
  assert.ok(r1.ok, JSON.stringify(r1)); assert.equal(r1.map.style, 'sandstone'); assert.deepEqual(r1.map.colors, { stone: '#112233' }); assert.equal(r1.map.hidden, true);
  assert.equal(r1.map.walls[0].tint, '#aa5500'); assert.equal(r1.map.walls[1].tint, undefined);
  const t = await j('/api/tuning'); assert.equal(t.custom[r1.map.id].style, 'sandstone');
  // an old-format save (no look fields) stays plain
  const r2 = await j('/api/admin/custommap', { from: 'cellblock', name: 'Plain', walls: [] }, boss); assert.ok(r2.ok); assert.equal(r2.map.style, undefined); assert.equal(r2.map.hidden, undefined);
  // availability: owner only, validated, persisted in the tuning answer
  assert.notEqual((await j('/api/admin/maps/avail', { off: { cellblock: { m2: false } } }, plain)).s, 200);
  const a = await j('/api/admin/maps/avail', { off: { cellblock: { m2: false, quick: 'x' }, ghost: { m2: false } } }, boss);
  assert.ok(a.ok); assert.deepEqual(a.off, { cellblock: { m2: false } });
  assert.deepEqual((await j('/api/tuning')).mapoff, { cellblock: { m2: false } });
  console.log('mapsrv: ok');
} finally { srv.kill(); fs.rmSync(ddir, { recursive: true, force: true }); }
