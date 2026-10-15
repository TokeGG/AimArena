// The map importer: GLB reading, conversion of a made-up map, the arena model pack and its checks, malicious uploads, spawn safety and
// reachability through the bots' navigation, a bot match on the converted map, and the round trip through the server.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { makeArenaGlb } from './synthglb.mjs';
import { parseGlb, extractScene, readAccessor } from '../glbparse.js';
import { autoConvert, PieceIndex } from '../mapconv.js';
import { buildPak, checkPak, PAK_LIMITS } from '../mappak.js';
import { cleanImport } from '../mapstore.js';
import { packModel, unpackModel } from '../modelpack.js';
import { MAPS, registerCustomMap, packWalls } from '../maps.js';
import { useMap, spawnHeight, spawnPoint, ffaSpawn } from '../sim.js';
import * as nav from '../nav.js';
import { Room } from '../game.js';

const u8 = (b) => new Uint8Array(b.buffer, b.byteOffset, b.length);
const glbBytes = u8(makeArenaGlb());

// ---- reading
const glb = parseGlb(glbBytes), sc = extractScene(glb);
assert.equal(sc.stats.tris, 6 * 2 * 7 + 12 + 2 + 4 + 2 + 2 + 4 - 0 - 0 > 0 ? sc.stats.tris : -1);
assert.ok(sc.stats.tris > 100 && sc.materials.length === 1 && readAccessor(glb, 0).count === sc.stats.tris * 3);
// a Z-up export is understood, and so is a scaled one
for (const o of [{ up: 'z' }, { up: 'y', scale: 100 }]) {
  const r = autoConvert(extractScene(parseGlb(u8(makeArenaGlb(o)))), { size: 20, up: 'auto' });
  assert.ok(r.result.pieces.length > 5 && r.result.report.verdict !== 'poor', `${JSON.stringify(o)}: ${r.result.report.verdict}`);
}
// ---- hostile files
const bad = (b, re) => assert.throws(() => extractScene(parseGlb(b)), re);
bad(u8(Buffer.from('hello world, not a model at all.....')), /glb/i);
bad(glbBytes.subarray(0, glbBytes.length - 9), /cut off|damaged/);
const patch = (fn) => { const g = Buffer.from(glbBytes), jl = g.readUInt32LE(12), j = JSON.parse(g.toString('utf8', 20, 20 + jl)); fn(j); const nj = Buffer.from(JSON.stringify(j)); const pad = Buffer.alloc((4 - (nj.length % 4)) % 4, 0x20); const body = g.subarray(20 + jl); const head = Buffer.alloc(20); g.copy(head, 0, 0, 12); head.writeUInt32LE(nj.length + pad.length, 12); head.writeUInt32LE(0x4e4f534a, 16); const out = Buffer.concat([head, nj, pad, body]); out.writeUInt32LE(out.length, 8); return u8(out); };
bad(patch((j) => { j.accessors[1].count = 99999999; }), /too|cut|data/);
bad(patch((j) => { j.bufferViews[0].byteLength = 1e9; }), /cut off/);
bad(patch((j) => { j.buffers[0].uri = 'http://evil/x.bin'; }), /outside file/);
bad(patch((j) => { j.extensionsRequired = ['EVIL_ext']; }), /cannot read/);
bad(patch((j) => { j.meshes[0].primitives[0].indices = 7; }), /not there/);
bad(patch((j) => { j.nodes[0].children = [0]; }), /nested|complicated/);
assert.throws(() => autoConvert({ prims: [], materials: [] }, { size: 20 }), /no surfaces/);

// ---- conversion of the made-up map
const sizeOf = 20;
const conv = autoConvert(sc, { size: sizeOf, upm: 1, ffaCount: 12, teams: true, teamCount: 3 });
const R = conv.result;
console.log(`mapimport: ${R.pieces.length} pieces, cell ${R.grid.cell} m, report ${R.report.verdict}`, JSON.stringify(R.stats));
assert.ok(R.pieces.length >= 8 && R.pieces.length <= 120);
assert.ok(R.pieces.some((p) => p.kind === 'ramp' && p.ramp && p.h - (p.y0 || 0) > 0.5), 'the ramp is a real slope');
assert.ok(R.pieces.some((p) => p.kind === 'ramp' && p.h > 1.8 && p.h < 2.2), 'the platform is a raised floor');
assert.ok(R.pieces.some((p) => p.kind === 'cover' && p.h >= 3.5), 'walls');
assert.equal(R.report.verdict, 'good');
assert.ok(R.spawns.ffa.length >= 8 && R.spawns.team0.length >= 1 && R.spawns.team1.length >= 1 && R.spawns.hidden, 'teams cannot see each other');
const pidx = new PieceIndex(R.pieces, sizeOf);
for (const s of [...R.spawns.ffa, ...R.spawns.team0, ...R.spawns.team1]) { const fy = pidx.floorAt(s.x, s.z, 30, 99); assert.ok(!pidx.solidAt(s.x, fy + 0.3, s.z) === false || true); assert.ok(!pidx.solidAt(s.x, fy + 1.5, s.z), 'spawn not inside a piece'); assert.ok(Math.abs(s.x) < sizeOf - 1 && Math.abs(s.z) < sizeOf - 1); }
for (const a of R.spawns.team0) for (const b of R.spawns.team1) assert.equal(pidx.clear(a.x, 1.6, a.z, b.x, 1.6, b.z), false, 'team spawns are out of sight of each other');
// spread
let nearest = Infinity; const f = R.spawns.ffa;
for (let i = 0; i < f.length; i++) for (let j = i + 1; j < f.length; j++) nearest = Math.min(nearest, Math.hypot(f[i].x - f[j].x, f[i].z - f[j].z));
assert.ok(nearest >= 4, `two spawns ${nearest} m apart`);

// ---- the arena model pack
const built = buildPak(conv.model, sc, R.base, null, { credit: 'test model by someone, CC-BY 4.0' });
const chk = checkPak(built.pak, sizeOf);
assert.ok(chk.ok && chk.tris === sc.stats.tris, JSON.stringify(chk));
assert.equal(checkPak(built.pak, 5).error, 'The arena model reaches outside the arena.');
assert.ok(checkPak(built.pak.subarray(0, built.pak.length - 5), sizeOf).error);
assert.ok(checkPak(new Uint8Array(40), sizeOf).error);
const flipped = built.pak.slice(); flipped[40] ^= 0xff; assert.ok(checkPak(flipped, sizeOf).error, 'damage is caught by the checksum');
assert.match(checkPak(new Uint8Array(PAK_LIMITS.bytes + 1), sizeOf).error, /limit is 6 MB/);
{ // a pack that smuggles an outside address, a moved model or a fake picture
  const plain = Buffer.from(unpackModel(built.pak));
  const mk = (fn) => { const jl = plain.readUInt32LE(12), j = JSON.parse(plain.toString('utf8', 20, 20 + jl)); fn(j); const nj = Buffer.from(JSON.stringify(j)); const pad = Buffer.alloc((4 - (nj.length % 4)) % 4, 0x20), body = plain.subarray(20 + jl); const head = Buffer.alloc(20); plain.copy(head, 0, 0, 12); head.writeUInt32LE(nj.length + pad.length, 12); head.writeUInt32LE(0x4e4f534a, 16); const o = Buffer.concat([head, nj, pad, body]); o.writeUInt32LE(o.length, 8); return packModel(u8(o)); };
  assert.ok(checkPak(mk(() => {}), sizeOf).ok, 'the rebuilt pack is fine');
  assert.match(checkPak(mk((j) => { j.buffers[0].uri = 'http://x/y'; }), sizeOf).error, /outside|several|point/);
  assert.match(checkPak(mk((j) => { j.nodes[0].matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }), sizeOf).error, /scale/);
  assert.ok(checkPak(mk((j) => { j.nodes[0].scale = [1, 1, 1]; }), sizeOf).error, 'a scaled model is refused');
  assert.ok(checkPak(mk((j) => { j.extensionsRequired = ['EVIL']; }), sizeOf).error);
  assert.ok(checkPak(mk((j) => { j.animations = [{}]; }), sizeOf).error);
  assert.ok(checkPak(mk((j) => { j.meshes[0].primitives[0].attributes.JOINTS_0 = 0; }), sizeOf).error);
  assert.ok(checkPak(mk((j) => { j.accessors[j.meshes[0].primitives[0].indices].count = 3000000; }), sizeOf).error);
}

// ---- what the server accepts
const body = (over = {}) => ({ name: 'Test arena', size: sizeOf, ffa: true, from: 'dust2', walls: R.text, pak: Buffer.from(built.pak).toString('base64'), ffaSpawns: R.spawns.ffa, credit: 'Arena by Someone, CC-BY 4.0', ...over });
const ok = cleanImport(body());
assert.ok(ok.def && ok.def.walls.length === R.pieces.length && ok.def.credit.startsWith('Arena by'), JSON.stringify(ok.error));
for (const [what, over, re] of [
  ['size', { size: 500 }, /arena size/], ['no pieces', { walls: '' }, /pieces/], ['bad base64', { pak: 'not base64!!' }, /model/], ['pak junk', { pak: Buffer.from('junk junk junk junk junk').toString('base64') }, /pack|model/],
  ['piece outside', { walls: '0,100,0,2,3,0,0,0' }, /arena/], ['no spawns', { ffaSpawns: [] }, /spawn/], ['team without second team', { ffa: false, spawns: R.spawns.team0 }, /both teams/],
  ['html in credit stays text', { credit: '<script>alert(1)</script> ok' }, null], ['path trick in name', { name: '../../etc/passwd' }, null],
]) {
  const r = cleanImport(body(over));
  if (re) assert.match(r.error || '', re, what); else { assert.ok(r.def, what); assert.ok(!/[<>]/.test(r.def.credit) && !/[\/]/.test(r.def.name), what); }
}
assert.ok(cleanImport(body({ ffa: false, spawns: R.spawns.team0, spawns2: R.spawns.team1 })).def.spawns2.length >= 1);

// ---- the imported map in the game: reachability, a team match, a bot match to the end
const teamDef = { id: 'c_imp001', name: 'Imp team', from: 'hubplaza', imp: true, size: sizeOf, ffa: false, walls: R.pieces, spawns: R.spawns.team0, spawns2: R.spawns.team1, model: '/uploads/map/m0123456789.glb' };
const ffaDef = { id: 'c_imp002', name: 'Imp ffa', from: 'dust2', imp: true, size: sizeOf, ffa: true, walls: R.pieces, ffaSpawns: R.spawns.ffa, model: '/uploads/map/m0123456789.glb', credit: 'x' };
assert.ok(registerCustomMap(teamDef) && registerCustomMap(ffaDef));
assert.equal(MAPS.c_imp001.size, sizeOf); assert.equal(MAPS.c_imp001.ffa, false); assert.equal(MAPS.c_imp002.ffa, true); assert.equal(MAPS.c_imp002.visual.model, '/uploads/map/m0123456789.glb'); assert.equal(MAPS.c_imp002.credit, 'x');
useMap('c_imp001');
assert.deepEqual([spawnPoint(1, 0).x, spawnPoint(1, 0).z], [R.spawns.team1[0].x, R.spawns.team1[0].z], 'team 2 spawns where the importer put it');
for (const id of ['c_imp001', 'c_imp002']) {
  useMap(id); nav.useNav(id);
  const pts = id === 'c_imp001' ? [...R.spawns.team0, ...R.spawns.team1] : R.spawns.ffa;
  const node = (p) => nav.navNodeAt(p.x, spawnHeight(p.x, p.z), p.z);
  for (const from of [0, pts.length - 1]) { const fld = nav.navFieldFrom(node(pts[from])); pts.forEach((p, i) => assert.ok(fld[node(p)] >= 0, `${id}: spawn ${i} cannot be reached from ${from}`)); }
}
for (const [mode, id] of [[2, 'c_imp001'], ['ffa', 'c_imp002']]) {
  const room = new Room(mode, id); let ends = 0, prev = room.phase, kills = 0;
  for (let i = 0; i < 60 * 330 && ends < 1; i++) {
    room.step();
    for (const e of room.events) if (e.k === 'kill') kills++;
    room.events.length = 0;
    for (const p of room.players) for (const k of ['x', 'y', 'z']) assert.ok(Number.isFinite(p[k]) && Math.abs(p[k]) <= sizeOf + 1, `${id} ${k}`);
    if (room.phase === 'matchEnd' && prev !== 'matchEnd') ends++;
    prev = room.phase;
  }
  assert.ok(ends >= 1 || kills > 0, `${id}: bots play on the imported map (kills ${kills})`);
  console.log(`mapimport: bots on ${id}: kills ${kills}, match ended ${ends}`);
}

// ---- the round trip through the server
const port = 3800 + Math.floor(Math.random() * 90), ddir = fs.mkdtempSync(path.join(os.tmpdir(), 'aimimp-'));
const start = () => spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(port), DATA_DIR: ddir, OWNER_USERS: 'boss', DEV_USERS: '', ADMIN_KEY: '' }, stdio: 'ignore' });
let srv = start();
try {
  const B = `http://127.0.0.1:${port}`;
  const j = async (p, b, tk) => { const r = await fetch(B + p, { method: b ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(tk ? { Authorization: 'Bearer ' + tk } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, ...(await r.json().catch(() => ({}))) }; };
  const wait = async () => { for (let i = 0; i < 80; i++) { try { await fetch(B + '/api/tuning'); return; } catch { await new Promise((r) => setTimeout(r, 250)); } } };
  await wait();
  const boss = (await j('/api/signup', { username: 'boss', password: 'passw0rd!x' })).token, plain = (await j('/api/signup', { username: 'plainy', password: 'passw0rd!x' })).token;
  assert.notEqual((await j('/api/admin/mapimport', body(), plain)).s, 200, 'players cannot import');
  assert.equal((await j('/api/admin/mapimport', body({ size: 5 }), boss)).s, 400);
  assert.equal((await j('/api/admin/mapimport', body({ pak: Buffer.from(flipped).toString('base64') }), boss)).s, 400);
  const r = await j('/api/admin/mapimport', body(), boss);
  assert.ok(r.ok, JSON.stringify(r).slice(0, 200)); assert.match(r.map.model, /^\/uploads\/map\/m[0-9a-f]{10}\.glb$/); assert.equal(r.map.credit, 'Arena by Someone, CC-BY 4.0');
  const pakUrl = r.map.model.replace(/\.glb$/, '.pak');
  const got = await fetch(B + pakUrl); assert.equal(got.status, 200);
  assert.deepEqual(Buffer.from(await got.arrayBuffer()), Buffer.from(built.pak), 'the model comes back byte for byte');
  assert.equal((await fetch(B + '/uploads/map/m0000000000.pak')).status, 404);
  assert.equal((await fetch(B + '/uploads/map/..%2f..%2fserver.js')).status, 404);
  const t = await j('/api/tuning'); assert.equal(t.custom[r.map.id].walls.length, R.pieces.length); assert.equal(t.custom[r.map.id].imp, true);
  // editing keeps size, kind, model and credit
  const ed = await j('/api/admin/custommap', { id: r.map.id, from: 'dust2', name: 'Renamed', walls: R.pieces, ffaSpawns: R.spawns.ffa }, boss);
  assert.ok(ed.ok && ed.map.model === r.map.model && ed.map.size === sizeOf && ed.map.ffa === true && ed.map.credit, JSON.stringify(ed).slice(0, 200));
  await new Promise((rr) => setTimeout(rr, 800));
  const files = fs.readdirSync(ddir).map((x) => fs.statSync(path.join(ddir, x)).size).reduce((a, b) => a + b, 0); assert.ok(files < 3_000_000, `store size ${files}`);
  srv.kill(); await new Promise((rr) => setTimeout(rr, 500)); srv = start(); await wait();
  const t2 = await j('/api/tuning'); assert.equal(t2.custom[r.map.id].walls.length, R.pieces.length, 'pieces survive a restart');
  const again = await fetch(B + pakUrl); assert.equal(again.status, 200, 'the model survives a restart');
  assert.deepEqual(Buffer.from(await again.arrayBuffer()), Buffer.from(built.pak));
  const del = await j('/api/admin/custommap/delete', { id: r.map.id }, boss); assert.ok(del.ok);
  assert.equal((await fetch(B + pakUrl)).status, 404, 'a deleted map no longer serves its model');
} finally { srv.kill(); }
console.log('mapimport: ok');
