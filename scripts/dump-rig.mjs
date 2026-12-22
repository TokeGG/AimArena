// Writes the joint layout (names, parents, rest matrices) the animator expects, so new bodies can be built on it. No mesh or texture data.
// node scripts/dump-rig.mjs <models/file.pak> <out.json>
import fs from 'node:fs';
import * as THREE from 'three';
import * as pack from '../modelpack.js';
const [, , src, out] = process.argv;
const open = pack.unpackModel || pack.unpack || pack.openModel;
if (!open) { console.error('unpack function not found; exports:', Object.keys(pack)); process.exit(1); }
const buf = Buffer.from(open(new Uint8Array(fs.readFileSync(src))));
const n = buf.readUInt32LE(12), j = JSON.parse(buf.subarray(20, 20 + n));
const nodes = j.nodes.map((d) => {
  const o = new THREE.Object3D(); o.name = d.name || '';
  if (d.matrix) new THREE.Matrix4().fromArray(d.matrix).decompose(o.position, o.quaternion, o.scale);
  else { if (d.translation) o.position.fromArray(d.translation); if (d.rotation) o.quaternion.fromArray(d.rotation); if (d.scale) o.scale.fromArray(d.scale); }
  return o;
});
j.nodes.forEach((d, i) => (d.children || []).forEach((c) => nodes[i].add(nodes[c])));
const roots = nodes.filter((o) => !o.parent); roots.forEach((r) => r.updateMatrixWorld(true));
const joints = new Set(j.skins.flatMap((s) => s.joints));
const p = new THREE.Vector3();
const rows = nodes.map((o, i) => ({ o, i })).filter(({ o, i }) => joints.has(i) || o.name.startsWith('attach_')).map(({ o, i }) => {
  p.setFromMatrixPosition(o.matrixWorld);
  return { name: o.name, joint: joints.has(i), parent: o.parent ? o.parent.name : null, pos: p.toArray().map((v) => +v.toFixed(5)), local: { t: o.position.toArray(), r: o.quaternion.toArray(), s: o.scale.toArray() }, world: o.matrixWorld.toArray() };
});
let rig = null; j.nodes.forEach((d) => { if (d.extras && d.extras.rig) rig = d.extras.rig; });
fs.writeFileSync(out, JSON.stringify({ rig, bones: rows }, null, 1));
console.log('rig info:', JSON.stringify(rig)); console.log(rows.length, 'joints');
for (const r of rows) console.log(r.name.padEnd(18), String(r.parent).padEnd(14), r.pos.map((v) => v.toFixed(3)).join(' '));
