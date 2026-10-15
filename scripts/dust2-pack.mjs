#!/usr/bin/env node
// Pull the surface textures out of the Dust2 model, re-encode them as webp and write them as one texture pack the game loads
// (models/arenas/dust.pak: a .glb with one swatch node `mat_<name>` per material, packed like the other arena packs, see kit.js).
//   node scripts/dust2-pack.mjs <de_dust2.glb>         (needs ImageMagick's `convert` for the webp step)
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packModel } from '../modelpack.js';

const src = process.argv[2];
if (!src) { console.error('usage: node scripts/dust2-pack.mjs <de_dust2.glb>'); process.exit(1); }
// source image index -> the name the styles use (credits, ads and blank placeholders are left out)
const NAMES = {
  1: 'brick', 2: 'plaster', 3: 'rock', 4: 'crate', 7: 'plasterx', 8: 'brickA', 9: 'plywood', 12: 'cratedark', 13: 'steel', 14: 'steelb',
  15: 'sand', 16: 'door', 18: 'cobblemark', 19: 'doorR', 20: 'brickB', 21: 'doorgraf', 22: 'doorA', 24: 'doorexit', 25: 'steelhazard',
  26: 'rust', 28: 'brickvent', 29: 'cobble', 30: 'sandfine', 31: 'doorplain', 32: 'graffiti', 33: 'plank', 0: 'frieze', 27: 'lamp',
};
const buf = readFileSync(src);
let off = 12, json = null, bin = null;
while (off < buf.length) {
  const len = buf.readUInt32LE(off), type = buf.readUInt32LE(off + 4), d = buf.subarray(off + 8, off + 8 + len);
  if (type === 0x4e4f534a) json = JSON.parse(d.toString()); else if (type === 0x004e4942) bin = d;
  off += 8 + len;
}
const tmp = mkdtempSync(join(tmpdir(), 'dust-'));
const parts = [], images = [], textures = [], materials = [], nodes = [], views = [];
let at = 0;
for (const [idx, name] of Object.entries(NAMES)) {
  const im = json.images[+idx], bv = json.bufferViews[im.bufferView];
  const inp = join(tmp, `${name}.${im.mimeType.includes('png') ? 'png' : 'jpg'}`), out = join(tmp, `${name}.webp`);
  writeFileSync(inp, bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength));
  execFileSync('convert', [inp, '-quality', '90', out]);
  const data = readFileSync(out), pad = (4 - (data.length % 4)) % 4;
  parts.push(data, Buffer.alloc(pad));
  views.push({ buffer: 0, byteOffset: at, byteLength: data.length });
  at += data.length + pad;
  const i = images.length;
  images.push({ bufferView: i, mimeType: 'image/webp', name });
  textures.push({ source: i });
  materials.push({ name, pbrMetallicRoughness: { baseColorTexture: { index: i }, metallicFactor: 0 } });
  nodes.push({ name: 'mat_' + name });
}
rmSync(tmp, { recursive: true, force: true });
const body = Buffer.concat(parts);
const gltf = { asset: { version: '2.0', generator: 'aim-arena dust2-pack' }, scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes, materials, textures, images, bufferViews: views, buffers: [{ byteLength: body.length }] };
let j = Buffer.from(JSON.stringify(gltf)); j = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 0x20)]);
const head = Buffer.alloc(12); head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + j.length + 8 + body.length, 8);
const ch = (len, t) => { const b = Buffer.alloc(8); b.writeUInt32LE(len, 0); b.writeUInt32LE(t, 4); return b; };
const glb = Buffer.concat([head, ch(j.length, 0x4e4f534a), j, ch(body.length, 0x004e4942), body]);
const dest = join(dirname(fileURLToPath(import.meta.url)), '../models/arenas/dust.pak');
writeFileSync(dest, packModel(new Uint8Array(glb)));
console.log(`wrote ${dest}: ${Object.keys(NAMES).length} textures, ${Math.round(glb.length / 1024)} KB`);
