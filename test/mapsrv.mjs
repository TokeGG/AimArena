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
registerCustomMap({ id: 'c_avail1', name: 'A', from: 'hubplaza', walls: [] });
applyMapOff({ colosseum: { m2: false, m3: false }, colosseumffa: { quick: false }, c_avail1: { ranked: false } });
assert.ok(!TEAM_MAP_IDS.includes('colosseum') && FFA_MAP_IDS.includes('colosseumffa') && TEAM_MAP_IDS.includes('c_avail1'));
assert.equal(mapAllowed('c_avail1', 'm2', 'ranked'), false); assert.equal(mapAllowed('c_avail1', 'm2', 'quick'), true); assert.equal(mapAllowed('hubplaza', 'm3', 'ranked'), true);
applyMapOff({}); assert.ok(TEAM_MAP_IDS.includes('colosseum')); hideCustomMap('c_avail1');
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
  // Dust 2 is thousands of pieces: saving a copy and editing the built-in map both work, are kept compactly, and survive a restart
  const d2 = MAPS.dust2, big = await j('/api/admin/custommap', { from: 'dust2', name: 'Dust copy', walls: d2.walls.map((w) => ({ ...w })), ffaSpawns: d2.ffaSpawns }, boss);
  assert.ok(big.ok, JSON.stringify(big).slice(0, 200)); assert.equal(big.map.walls.length, d2.walls.length); assert.equal(big.map.ffaSpawns.length, d2.ffaSpawns.length);
  const ed = await j('/api/admin/maps', { id: 'dust2', walls: d2.walls.map((w) => (w.minX === d2.walls[0].minX && w.minZ === d2.walls[0].minZ ? { ...w, h: 4 } : { ...w })) }, boss);
  assert.ok(ed.ok, JSON.stringify(ed).slice(0, 200));
  await new Promise((r) => setTimeout(r, 800)); // (the store writes a moment after a change)
  const kept = fs.readdirSync(ddir).map((f) => fs.statSync(path.join(ddir, f)).size).reduce((a, b) => a + b, 0);
  assert.ok(kept < 700000, `the saved maps take ${kept} bytes`);
  srv.kill(); await new Promise((r) => setTimeout(r, 400));
  const srv2 = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(port), DATA_DIR: ddir, OWNER_USERS: 'boss', ADMIN_KEY: '' }, stdio: 'ignore' });
  try {
    for (let i = 0; i < 60; i++) { try { await fetch(B + '/api/tuning'); break; } catch { await new Promise((r) => setTimeout(r, 250)); } }
    const t2 = await j('/api/tuning');
    assert.equal(t2.custom[big.map.id].walls.length, d2.walls.length, 'the copy is back after a restart');
    assert.deepEqual(t2.custom[big.map.id].walls[100], d2.walls[100]); assert.ok(t2.custom[big.map.id].walls.some((w) => w.roof), 'ceilings keep their mark');
    assert.equal(t2.maps.dust2.length, d2.walls.length, 'the edited built-in map is back after a restart');
  } finally { srv2.kill(); }
  console.log('mapsrv: ok');
} finally { srv.kill(); fs.rmSync(ddir, { recursive: true, force: true }); }
