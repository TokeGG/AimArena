// Puts a god's own skeleton under the static model Blender wrote (art/god_rig.py) and writes the skinned model the game loads.
// node scripts/rig-god.mjs zeus [poseidon …]   art/gods/<god>.glb + <god>.json -> models/god-<god>.glb
// The names and the order of the bones are the shared ones (art/rig.json); where each joint rests and how the made-in stance turns into it is the god's own.
import fs from 'node:fs';
import * as THREE from 'three';
for (const god of process.argv.slice(2)) {
const src = `art/gods/${god}.glb`, out = `models/god-${god}.glb`, own = JSON.parse(fs.readFileSync(`art/gods/${god}.json`, 'utf8'));
const b = fs.readFileSync(src), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), bin = b.subarray(28 + n);
const rig = JSON.parse(fs.readFileSync('art/rig.json', 'utf8'));
for (const r of rig.bones) { // this god's joints; the two hand sockets keep their place against the hand
  const o = own.joints[r.name], p = own.joints[r.parent];
  if (o) { r.local = { t: p ? o.at.map((v, i) => v - p.at[i]) : o.at, r: [0, 0, 0, 1], s: [1, 1, 1] }; r.at = o; }
}
// the sockets: the middle of the closed fist (knight.js and main.js put the weapon 2 cm below and 12 cm behind the socket)
for (const [s, c] of [['l', -1], ['r', 1]]) {
  const m = own.joints['middle_1_' + s].at, n = own.joints['ring_1_' + s].at, h = own.joints['hand_' + s].at, at = [(m[0] + n[0]) / 2 + c * 0.027, (m[1] + n[1]) / 2 - 0.014 + 0.02, (m[2] + n[2]) / 2 + 0.12];
  const f = own.rig.fist; // measured on the fitted hand (art/god_hands.py): the middle of the shaft, from the wrist; mirrored for the left hand
  rig.bones.find((r) => r.name === 'attach_hand_' + s).local = { t: f ? [f[0] * c, f[1] + 0.02, f[2] + 0.12] : at.map((v, i) => v - h[i]), r: [0, 0, 0, 1], s: [1, 1, 1] };
}
const joints = rig.bones.filter((r) => r.joint);
const chunks = [Buffer.from(bin.subarray(0, j.buffers[0].byteLength))]; let len = chunks[0].length;
const add = (typed, extra) => {
  const pad = (4 - (len % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); len += pad; }
  const buf = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
  j.bufferViews.push({ buffer: 0, byteOffset: len, byteLength: buf.length }); chunks.push(buf); len += buf.length;
  j.accessors.push({ bufferView: j.bufferViews.length - 1, ...extra }); return j.accessors.length - 1;
};
const SIZE = { 5126: 4, 5123: 2, 5121: 1 }, NUM = { VEC4: 4, VEC3: 3 };
const read = (i) => {
  const a = j.accessors[i], v = j.bufferViews[a.bufferView], c = NUM[a.type], st = v.byteStride || c * SIZE[a.componentType], o = (v.byteOffset || 0) + (a.byteOffset || 0), r = new Float32Array(a.count * 4);
  for (let k = 0; k < a.count; k++) for (let q = 0; q < c; q++) { const p = o + k * st + q * SIZE[a.componentType]; r[k * 4 + q] = a.componentType === 5126 ? bin.readFloatLE(p) : a.componentType === 5123 ? bin.readUInt16LE(p) / (a.normalized ? 65535 : 1) : bin[p] / (a.normalized ? 255 : 1); }
  return r;
};
const meshNode = j.nodes.findIndex((d) => d.mesh !== undefined), used = new Set(); let verts = 0;
for (const p of j.meshes[j.nodes[meshNode].mesh].primitives) {
  const J = read(p.attributes._SKINJ), W = read(p.attributes._SKINW), ji = new Uint8Array(J.length), w = new Float32Array(W.length);
  for (let k = 0; k < J.length; k += 4) {
    let s = 0; for (let q = 0; q < 4; q++) { const x = Math.round(J[k + q]); if (x < 0 || x >= joints.length) throw new Error('bad joint ' + J[k + q]); w[k + q] = Math.max(0, W[k + q]); s += w[k + q]; ji[k + q] = w[k + q] > 0 ? x : 0; if (w[k + q] > 0) used.add(joints[x].name); }
    if (!(s > 0.5)) throw new Error('vertex without weights'); for (let q = 0; q < 4; q++) w[k + q] /= s;
  }
  const count = J.length / 4; verts += count;
  p.attributes.JOINTS_0 = add(ji, { componentType: 5121, count, type: 'VEC4' }); p.attributes.WEIGHTS_0 = add(w, { componentType: 5126, count, type: 'VEC4' });
  for (const k of Object.keys(p.attributes)) if (k.startsWith('_') || k.startsWith('COLOR')) delete p.attributes[k];
}
const at = {}; for (const r of rig.bones) { at[r.name] = j.nodes.length; j.nodes.push({ name: r.name, translation: r.local.t, rotation: r.local.r, scale: r.local.s }); }
for (const r of rig.bones) if (r.parent && at[r.parent] !== undefined) (j.nodes[at[r.parent]].children ||= []).push(at[r.name]);
const ibm = new Float32Array(joints.length * 16); joints.forEach((r, i) => { const [x, y, z] = r.at.turn, b = r.at.bind; new THREE.Matrix4().set(...x, 0, ...y, 0, ...z, 0, 0, 0, 0, 1).multiply(new THREE.Matrix4().makeTranslation(-b[0], -b[1], -b[2])).toArray(ibm, i * 16); });
j.skins = [{ joints: joints.map((r) => at[r.name]), skeleton: at.root, inverseBindMatrices: add(ibm, { componentType: 5126, count: joints.length, type: 'MAT4' }) }];
Object.assign(j.nodes[meshNode], { name: 'god_' + god, skin: 0 }); for (const k of ['translation', 'rotation', 'scale', 'matrix']) delete j.nodes[meshNode][k];
j.nodes.push({ name: god + '_rig', children: [at.root, meshNode], extras: { rig: { ...rig.rig, tris: undefined, ...own.rig } } });
j.scenes = [{ nodes: [j.nodes.length - 1] }]; j.scene = 0; j.buffers = [{ byteLength: len }];
// drop the views only the helper attributes used
const usedAcc = new Set(j.meshes.flatMap((m) => m.primitives.flatMap((p) => [p.indices, ...Object.values(p.attributes)]))); usedAcc.add(j.skins[0].inverseBindMatrices);
const usedView = new Set([...usedAcc].map((i) => j.accessors[i].bufferView).concat(j.images.map((i) => i.bufferView))); const all = Buffer.concat(chunks), nb = [], vm = new Map(); let o = 0;
j.bufferViews.forEach((v, i) => { if (!usedView.has(i)) return; const d = all.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength), pad = (4 - (o % 4)) % 4; if (pad) { nb.push(Buffer.alloc(pad)); o += pad; } vm.set(i, { ...v, byteOffset: o }); nb.push(d); o += d.length; });
const order = [...vm.keys()], am = [...usedAcc].sort((x, y) => x - y);
j.accessors = am.map((i) => ({ ...j.accessors[i], bufferView: order.indexOf(j.accessors[i].bufferView) })); const ai = (i) => am.indexOf(i);
for (const m of j.meshes) for (const p of m.primitives) { p.indices = ai(p.indices); for (const k in p.attributes) p.attributes[k] = ai(p.attributes[k]); }
j.skins[0].inverseBindMatrices = ai(j.skins[0].inverseBindMatrices); j.images.forEach((i) => { i.bufferView = order.indexOf(i.bufferView); }); j.bufferViews = order.map((i) => vm.get(i));
let body = Buffer.concat(nb); if (body.length % 4) body = Buffer.concat([body, Buffer.alloc(4 - (body.length % 4))]); j.buffers = [{ byteLength: body.length }];
let js = Buffer.from(JSON.stringify(j)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]);
const h = Buffer.alloc(20); h.write('glTF', 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + js.length + body.length, 8); h.writeUInt32LE(js.length, 12); h.write('JSON', 16);
const h2 = Buffer.alloc(8); h2.writeUInt32LE(body.length, 0); h2.write('BIN\0', 4);
fs.writeFileSync(out, Buffer.concat([h, js, h2, body]));
console.log(`${out}: ${((28 + js.length + body.length) / 1048576).toFixed(2)} MB, ${verts} vertices, ${joints.length} joints`);
console.log('joints with no skin:', joints.map((r) => r.name).filter((x) => !used.has(x)).join(', ') || 'none');
}
