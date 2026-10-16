import assert from 'node:assert/strict';
import { checkImage, checkModel, checkSound, cleanActive, cleanAnim, cleanCustomMap, LIMITS, SOUND_EVENTS } from '../devdata.js';
import { MAPS, TEAM_MAP_IDS, FFA_MAP_IDS, registerCustomMap, hideCustomMap } from '../sim.js';
import { sanitizeLook, MODELS, DEFAULT_MODEL, DEFAULT_LOOK } from '../sim.js';

// models: binary glTF only, right size, header length must match
const glb = (n) => { const b = Buffer.alloc(n); b.write('glTF', 0, 'latin1'); b.writeUInt32LE(2, 4); b.writeUInt32LE(n, 8); return b; };
assert.equal(checkModel(glb(100)), '');
assert.match(checkModel(Buffer.from('not a model at all, sorry')), /glb/);
assert.match(checkModel(glb(LIMITS.modelBytes + 4)), /MB at most/);
const cut = glb(100); cut.writeUInt32LE(999, 8); assert.match(checkModel(cut), /cut off/);

// sounds: wav / ogg / mp3 by their first bytes
const wav = Buffer.alloc(200); wav.write('RIFF', 0, 'latin1'); wav.write('WAVE', 8, 'latin1');
assert.equal(checkSound(wav).type, 'audio/wav');
const ogg = Buffer.alloc(200); ogg.write('OggS', 0, 'latin1'); assert.equal(checkSound(ogg).type, 'audio/ogg');
const mp3 = Buffer.alloc(200); mp3.write('ID3', 0, 'latin1'); assert.equal(checkSound(mp3).type, 'audio/mpeg');
assert.ok(checkSound(Buffer.alloc(200, 7)).error);
assert.ok(checkSound(Buffer.alloc(LIMITS.soundBytes + 1, 1)).error);

// what is in use: only files that exist, numbers clamped
const ids = new Map([['m1', 'model'], ['s1', 'sound']]);
const act = cleanActive({ body: { id: 'm1', scale: 99, yaw: 'x' }, gun: { id: 's1' }, sounds: { shot: { id: 's1', vol: 9 }, hit: { id: 'm1' }, bogus: { id: 's1' } } }, ids);
assert.equal(act.body.scale, 10); assert.equal(act.body.yaw, 0); assert.equal(act.gun, null);
assert.deepEqual(Object.keys(act.sounds), ['shot']); assert.equal(act.sounds.shot.vol, 2);
assert.ok(SOUND_EVENTS.includes('shot'));
assert.deepEqual(cleanAnim({ stride: 5, nope: 1, speed: 'a' }), { stride: 1.4 });

// body parts: unknown bones/fields dropped, numbers clamped, defaults omitted
const rig = cleanAnim({ bones: { head: { rx: 500, ry: 0, bogus: 1 }, nobone: { rx: 5 } }, pose: { stride: 9, elbow: 6.9 }, style: { float: 0.5 } });
// (an older save with one set of body-part numbers gives the skill-ready state its own copy once: v2)
assert.deepEqual(rig, { bones: { head: { rx: 90 } }, ready: { bones: { head: { rx: 90 } } }, pose: { stride: 1.2 }, style: { float: 0.5 }, v2: 1, v3: 1 });
assert.deepEqual(cleanAnim({ v2: 1, bones: { head: { rx: 5 } } }), { bones: { head: { rx: 5 } }, v2: 1, v3: 1 }); // after that, the states stay apart

assert.deepEqual(cleanAnim({ hold: { rx: -9, re: -0.15, bogus: 2 } }), { hold: { rx: -2.2 } });
// custom maps: validated against the template, registered into the pick lists, hidden when deleted
assert.ok(cleanCustomMap({ from: 'range', walls: [] }, MAPS).error, 'range cannot be a template');
assert.ok(cleanCustomMap({ from: 'hubplaza', walls: [{ minX: 5, maxX: 1, minZ: 0, maxZ: 1, h: 3 }] }, MAPS).error);
assert.ok(cleanCustomMap({ from: 'hubplaza', walls: [{ minX: 0, maxX: 500, minZ: 0, maxZ: 1, h: 3 }] }, MAPS).error);
const c = cleanCustomMap({ from: 'hubplaza', name: 'Mine <b>', walls: [{ minX: 0, maxX: 3, minZ: 0, maxZ: 3, h: 3, kind: 'weird' }] }, MAPS);
assert.equal(c.walls[0].kind, 'cover'); assert.ok(!c.name.includes('<'));
assert.ok(registerCustomMap({ id: 'c_abc123', from: 'hubplaza', name: c.name, walls: c.walls }));
assert.ok(MAPS.c_abc123.custom && MAPS.c_abc123.walls.length === 1 && TEAM_MAP_IDS.includes('c_abc123'));
assert.equal(MAPS.hubplaza.walls.length > 1, true, 'the template keeps its walls');
hideCustomMap('c_abc123'); assert.ok(!TEAM_MAP_IDS.includes('c_abc123') && MAPS.c_abc123, 'deleted maps leave the lists but stay known');
assert.ok(!registerCustomMap({ id: 'hubplaza', from: 'hubplaza', walls: [] }), 'ids must look like c_xxxx');

// the Warrior is the default body
assert.equal(DEFAULT_MODEL, 'urban'); assert.ok(MODELS.urban); assert.equal(DEFAULT_LOOK.model, 'urban');
assert.equal(sanitizeLook({ model: 'raider' }).model, 'raider');
assert.equal(sanitizeLook({ model: 'striker' }).model, 'urban', 'old body names fall back to the default');
console.log('devdata: ok');

// custom map spawn points: kept inside the arena, capped, yaw wrapped
{
  const c = cleanCustomMap({ from: TEAM_MAP_IDS[0], walls: [], spawns: [{ x: 1, z: 2, yaw: -1 }, { x: 999, z: 0 }, { x: 'a', z: 1 }] }, MAPS);
  assert.equal(c.spawns.length, 1); assert.ok(c.spawns[0].yaw >= 0 && c.spawns[0].yaw < 2 * Math.PI);
}
{ // skill art uploads: magic bytes and size
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(40)]);
  assert.equal(checkImage(png).ext, 'png');
  assert.equal(checkImage(Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBP'), Buffer.alloc(40)])).ext, 'webp');
  assert.equal(checkImage(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(40)])).ext, 'jpg');
  assert.ok(checkImage(Buffer.from('GIF89a' + 'x'.repeat(40))).error);
  assert.ok(checkImage(Buffer.concat([png, Buffer.alloc(LIMITS.imageBytes)])).error);
}

// skill visuals: only valid, non-default numbers survive
{
  const { cleanVfx } = await import('../vfxdata.js');
  const v = cleanVfx({ dash: { i: 9, s: 1, c: '#FF0000' }, nope: { i: 1 }, firepool: { c: 'red' }, _: { flash: 0.5, aura: 1 } });
  assert.deepEqual(v, { dash: { i: 2.5, c: '#ff0000' }, _: { flash: 0.5 } });
  console.log('devdata: skill effects ok');
}
