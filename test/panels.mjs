// Dev panel uploads: limits (same as MMO Arena), map textures, and the served addresses. Run: node test/panels.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LIMITS, uploadBodyMax, checkTexture, checkImage, checkSound, checkModel } from '../devdata.js';
import { cleanLook, TEXTURE_URL, registerCustomMap, MAPS } from '../maps.js';

assert.equal(LIMITS.soundBytes, 1_500_000); assert.equal(LIMITS.modelBytes, 8_000_000);
assert.ok(uploadBodyMax('model') > 10_000_000 && uploadBodyMax('sound') > 2_000_000 && uploadBodyMax('image') < 400_000);

const png = (w, h, extra = 0) => { const b = Buffer.alloc(33 + extra); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b); b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
assert.equal(checkTexture(png(256, 256)).ext, 'png');
assert.match(checkTexture(png(100, 256)).error, /64, 128, 256/);
assert.match(checkTexture(png(2048, 2048)).error, /64, 128, 256/);
assert.match(checkTexture(png(256, 256, 1_000_000)).error, /at most/);
assert.match(checkTexture(Buffer.alloc(100)).error, /png|picture/i);
assert.equal(checkImage(png(300, 300)).ext, 'png'); // plain pictures keep their own (size only) rule
const sound = Buffer.alloc(1_400_000); sound.write('OggS'); assert.equal(checkSound(sound).type, 'audio/ogg');
assert.match(checkSound(Buffer.alloc(1_600_000)).error, /1500 KB/);
const glb = Buffer.alloc(5_000_000); glb.write('glTF', 0, 'latin1'); glb.writeUInt32LE(2, 4); glb.writeUInt32LE(glb.length, 8); assert.equal(checkModel(glb), '');

assert.ok(TEXTURE_URL.test('/uploads/t0123456789.png') && !TEXTURE_URL.test('/uploads/i0123456789.png') && !TEXTURE_URL.test('https://x/t0123456789.png') && !TEXTURE_URL.test('/uploads/../t0123456789.png'));
assert.deepEqual(cleanLook({ textures: { wall: '/uploads/taabbccddee.webp', floor: 'http://evil/x.png', bogus: '/uploads/t0123456789.png' } }).textures, { wall: '/uploads/taabbccddee.webp' });
assert.equal(cleanLook({ textures: { wall: 'x' } }).textures, undefined);
const base = Object.keys(MAPS).find((k) => !MAPS[k].custom && !MAPS[k].range && !MAPS[k].ffa);
assert.ok(registerCustomMap({ id: 'c_tex1', from: base, name: 'T', walls: [], textures: { sand: '/uploads/t0123456789.jpg' } }));
assert.equal(MAPS.c_tex1.textures.sand, '/uploads/t0123456789.jpg');
const srv = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
assert.ok(srv.includes("kind === 'texture'") && srv.includes('[it][0-9a-f]{10}'), 'server stores and serves textures');
console.log('panels ok');
