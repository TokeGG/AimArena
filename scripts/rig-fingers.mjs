#!/usr/bin/env node
// Adds finger bones to the four soldiers' rigged files (models/*.pak): five fingers of three joints on each hand, found from the hand mesh itself.
//   node scripts/rig-fingers.mjs [name ...]      (default: ct-urban ct-tactical t-raider t-shadow; skips a file that already has them)
// The hands hang down at rest and every bone is aligned with the world axes at rest, so a finger's curl is a turn about the bone's own Z (toward the palm) and its spread a turn about X.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { packModel, unpackModel } from '../modelpack.js';
import { parseGlb, readAccessor } from './lib/glb.mjs';

export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
const sm = (x) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };

/** Adds the finger bones to a GLB buffer. Returns { glb, report }. */
export function addFingers(glbBuf) {
  const g = parseGlb(glbBuf); const J = g.json; const skin = J.skins[0];
  const names = skin.joints.map((i) => J.nodes[i].name);
  if (names.includes('index_1_l')) return { glb: glbBuf, report: { skipped: true } };
  // world rest position of every node (bones have translations only)
  const parent = new Map(); J.nodes.forEach((n, i) => (n.children || []).forEach((c) => parent.set(c, i)));
  const wpos = (i) => { const p = [0, 0, 0]; for (let n = i; n !== undefined; n = parent.get(n)) { const t = J.nodes[n].translation || [0, 0, 0]; for (let c = 0; c < 3; c++) p[c] += t[c]; } return p; };
  const jointIdx = Object.fromEntries(names.map((n, i) => [n, i]));
  // the primitives and their data inside the bin (changed in place: same sizes)
  const prims = [];
  for (const m of J.meshes) for (const pr of m.primitives) {
    const pa = J.accessors[pr.attributes.POSITION], ja = J.accessors[pr.attributes.JOINTS_0], wa = J.accessors[pr.attributes.WEIGHTS_0];
    if (ja.componentType !== 5121 || wa.componentType !== 5126) throw new Error('unexpected skin layout');
    const jv = J.bufferViews[ja.bufferView], wv = J.bufferViews[wa.bufferView];
    const n = pa.count;
    const pos = readAccessor(g, pr.attributes.POSITION).data;
    const jo = (jv.byteOffset || 0) + (ja.byteOffset || 0), wo = (wv.byteOffset || 0) + (wa.byteOffset || 0);
    if ((jv.byteStride && jv.byteStride !== 4) || (wv.byteStride && wv.byteStride !== 16)) throw new Error('interleaved skin data');
    prims.push({ n, pos, J8: new Uint8Array(g.bin.buffer, g.bin.byteOffset + jo, n * 4), W32: new Float32Array(g.bin.buffer.slice(g.bin.byteOffset + wo, g.bin.byteOffset + wo + n * 16)), wo });
  }
  const newNodes = []; const newJoints = []; const report = {};
  for (const side of ['l', 'r']) {
    const hb = jointIdx['hand_' + side], hnode = skin.joints[hb], W = wpos(hnode), hx = side === 'l' ? 1 : -1;
    // the hand's own vertices
    const H = []; // { p, v, k }
    prims.forEach((pr, k) => { for (let v = 0; v < pr.n; v++) { let w = 0; for (let c = 0; c < 4; c++) if (pr.J8[v * 4 + c] === hb) w += pr.W32[v * 4 + c]; if (w > 0.45) H.push({ k, v, w, x: pr.pos[v * 3], y: pr.pos[v * 3 + 1], z: pr.pos[v * 3 + 2] }); } });
    let lowY = Infinity; for (const h of H) lowY = Math.min(lowY, h.y);
    const len = W[1] - lowY, yK = W[1] - 0.42 * len;
    const low = H.filter((h) => h.y < yK + 0.01);
    const zs = low.map((h) => h.z).sort((a, b) => a - b); const zmin = zs[0], zmax = zs[zs.length - 1];
    // the thumb: past the widest gap in the front part of the hand, else the front fifth
    let zT = zmin + 0.78 * (zmax - zmin), gap = 0.006;
    for (let i = 1; i < zs.length; i++) if (zs[i] > zmin + 0.55 * (zmax - zmin) && zs[i] - zs[i - 1] > gap) { gap = zs[i] - zs[i - 1]; zT = (zs[i] + zs[i - 1]) / 2; }
    const fingerZ = (i) => zmin + ((3 - i + 0.5) / 4) * (zT - zmin); // i: 0 index (front) .. 3 pinky
    const xMid = (zc, w) => { let s = 0, n = 0; for (const h of low) if (Math.abs(h.z - zc) < w) { s += h.x; n++; } return n ? s / n : W[0]; };
    const tipY = (zc, w) => { let m = Infinity; for (const h of low) if (Math.abs(h.z - zc) < w) m = Math.min(m, h.y); return m; };
    const chains = []; // { name, base[3], dir[3], L, idx[3] (joint numbers) }
    const bw = (zT - zmin) / 8;
    for (let i = 0; i < 4; i++) {
      const zc = fingerZ(i), tip = Math.min(tipY(zc, bw), yK - 0.03); const L = yK - tip;
      chains.push({ name: FINGERS[i + 1], zc, base: [xMid(zc, bw), yK, zc], dir: [0, -1, 0], L, kind: 'f', w: bw * 2 });
    }
    // thumb: from near the wrist at the front edge towards its farthest vertex
    { const th = H.filter((h) => h.z > zT && h.y < W[1] - 0.05 * len); let far = null, fd = -1;
      const base = [xMid(zT + 0.01, 0.02), W[1] - 0.22 * len, zT];
      for (const h of th) { const d = Math.hypot(h.x - base[0], h.y - base[1], h.z - base[2]); if (d > fd) { fd = d; far = h; } }
      const d = far ? [far.x - base[0], far.y - base[1], far.z - base[2]] : [0, -1, 0.3]; const dl = Math.hypot(...d) || 1;
      chains.push({ name: 'thumb', base, dir: d.map((v) => v / dl), L: dl, kind: 't', zT, zmax }); }
    // new bones: three per chain, each the child of the one before
    const ids = {};
    for (const c of chains) {
      const J3 = [0, 0.4, 0.72].map((f) => c.base.map((b, a) => b + c.dir[a] * c.L * f)); c.joints = J3;
      let par = hnode, parPos = W;
      for (let s = 0; s < 3; s++) {
        const node = { name: `${c.name}_${s + 1}_${side}`, translation: J3[s].map((v, a) => v - parPos[a]) };
        const ni = J.nodes.length + newNodes.length; newNodes.push(node);
        (par < J.nodes.length ? J.nodes[par] : newNodes[par - J.nodes.length]).children = [...((par < J.nodes.length ? J.nodes[par] : newNodes[par - J.nodes.length]).children || []), ni];
        newJoints.push({ ni, pos: J3[s], name: node.name }); (ids[c.name] ||= []).push(skin.joints.length + newJoints.length - 1);
        par = ni; parPos = J3[s];
      }
    }
    // weights: the share of a vertex that sits on the hand bone is shared out among the finger bones by where it lies
    let moved = 0;
    for (const h of H) {
      const pr = prims[h.k], v = h.v, p = [h.x, h.y, h.z];
      // per chain membership
      const mem = [];
      for (const c of chains) {
        let a;
        if (c.kind === 'f') { a = Math.max(0, 1 - Math.abs(p[2] - c.zc) / c.w); if (p[2] > zT + 0.004 && c.name === 'index') a = Math.max(a, 0); }
        else a = sm((p[2] - (c.zT - 0.004)) / 0.012) * sm((W[1] - 0.1 * len - p[1]) / (0.1 * len));
        mem.push(a);
      }
      const tot = mem.reduce((s, a) => s + a, 0); if (tot < 1e-4) continue;
      const bwd = 0.06 * len; const parts = new Map(); let handShare = 1;
      chains.forEach((c, ci) => {
        const a = Math.min(1, mem[ci] / Math.max(1, tot)); if (a <= 0) return;
        const u = c.kind === 'f' ? (yK - p[1]) : (p[0] - c.base[0]) * c.dir[0] + (p[1] - c.base[1]) * c.dir[1] + (p[2] - c.base[2]) * c.dir[2];
        const sj = [0, 0.4, 0.72].map((f) => sm((u - f * c.L + bwd) / (2 * bwd)));
        const wts = [1 - sj[0], sj[0] - sj[1], sj[1] - sj[2], sj[2]]; // hand, joint 1, 2, 3
        handShare -= a * (1 - wts[0]);
        for (let s = 0; s < 3; s++) parts.set(ids[c.name][s], (parts.get(ids[c.name][s]) || 0) + a * wts[s + 1]);
      });
      const hw = h.w; // the hand's own weight is shared; other bones (the forearm) keep theirs
      const cur = new Map(); for (let c = 0; c < 4; c++) if (pr.W32[v * 4 + c] > 0) cur.set(pr.J8[v * 4 + c], (cur.get(pr.J8[v * 4 + c]) || 0) + pr.W32[v * 4 + c]);
      let hp = 0; for (let c = 0; c < 4; c++) if (pr.J8[v * 4 + c] === hb) hp += pr.W32[v * 4 + c];
      cur.set(hb, hp * Math.max(0, handShare)); for (const [j, w] of parts) cur.set(j, (cur.get(j) || 0) + hp * w);
      const top = [...cur.entries()].filter(([, w]) => w > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4); const s = top.reduce((t, e) => t + e[1], 0);
      for (let c = 0; c < 4; c++) { const e = top[c]; pr.J8[v * 4 + c] = e ? e[0] : 0; pr.W32[v * 4 + c] = e ? e[1] / s : 0; }
      void hw; moved++;
    }
    report[side] = { hand: H.length, moved, zT: +zT.toFixed(3), len: +len.toFixed(3), fingers: chains.map((c) => [c.name, +c.L.toFixed(3)]) };
  }
  // write back: weights in place, nodes, skin and a new inverse-bind accessor
  prims.forEach((pr) => { new Uint8Array(g.bin.buffer, g.bin.byteOffset + pr.wo, 0); });
  let pi = 0; for (const m of J.meshes) for (const prim of m.primitives) { const pr = prims[pi++]; const wa = J.accessors[prim.attributes.WEIGHTS_0], wv = J.bufferViews[wa.bufferView]; const wo = (wv.byteOffset || 0) + (wa.byteOffset || 0); Buffer.from(pr.W32.buffer, pr.W32.byteOffset, pr.W32.byteLength).copy(g.bin, wo); }
  J.nodes.push(...newNodes);
  const oldIbm = readAccessor(g, skin.inverseBindMatrices).data; const nb = skin.joints.length;
  const ibm = new Float32Array((nb + newJoints.length) * 16); ibm.set(oldIbm);
  newJoints.forEach((j, i) => ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -j.pos[0], -j.pos[1], -j.pos[2], 1], (nb + i) * 16));
  skin.joints.push(...newJoints.map((j) => j.ni));
  const padLen = (4 - (g.bin.length % 4)) % 4; const off = g.bin.length + padLen;
  const bin2 = Buffer.concat([g.bin, Buffer.alloc(padLen), Buffer.from(ibm.buffer)]);
  J.bufferViews.push({ buffer: 0, byteOffset: off, byteLength: ibm.byteLength }); J.accessors.push({ bufferView: J.bufferViews.length - 1, componentType: 5126, count: nb + newJoints.length, type: 'MAT4' });
  skin.inverseBindMatrices = J.accessors.length - 1; J.buffers[0].byteLength = bin2.length;
  (J.nodes[0].extras ||= {}).rig && (J.nodes[0].extras.rig.fingers = 1);
  return { glb: buildGlb(J, bin2), report };
}
function buildGlb(json, bin) {
  let js = Buffer.from(JSON.stringify(json)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const b = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
  const total = 12 + 8 + js.length + 8 + b.length; const out = Buffer.alloc(total);
  out.writeUInt32LE(0x46546c67, 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(total, 8);
  out.writeUInt32LE(js.length, 12); out.writeUInt32LE(0x4e4f534a, 16); js.copy(out, 20);
  out.writeUInt32LE(b.length, 20 + js.length); out.writeUInt32LE(0x004e4942, 24 + js.length); b.copy(out, 28 + js.length);
  return out;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '../models');
  for (const name of process.argv.slice(2).length ? process.argv.slice(2) : ['ct-urban', 'ct-tactical', 't-raider', 't-shadow']) {
    const f = join(dir, name + '.pak'); const r = addFingers(Buffer.from(unpackModel(readFileSync(f))));
    if (r.report.skipped) { console.log(name, 'already has fingers'); continue; }
    writeFileSync(f, packModel(r.glb)); console.log(name, JSON.stringify(r.report), r.glb.length);
  }
}
