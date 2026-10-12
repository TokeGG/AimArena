#!/usr/bin/env node
// Counter-Strike soldier pipeline: a model (static, or with its own skeleton) + a config -> a game-ready skinned GLB on Aim's standard
// skeleton (the same bones as the other bodies, so the shared animator, cosmetics and hold poses work on it).
//   node scripts/rig-cs.mjs <config.json> <out.glb>
// Run with scripts/node_modules linked to a folder that has jpeg-js and meshoptimizer (MMO Arena's node_modules does). See DEVELOPING.md.
import { readFileSync, writeFileSync } from 'node:fs';
import { readGlbFile, readAccessor, GlbWriter } from './lib/glb.mjs';
import { decodePng, resize } from './lib/png.mjs';
import { decodeJpeg, encodeJpeg } from './lib/mesh.mjs';
import { computeWeights, BONES } from './lib/skin.mjs';

const [cfgPath, outPath] = process.argv.slice(2);
if (!cfgPath || !outPath) { console.error('usage: node scripts/rig-cs.mjs <config.json> <out.glb>'); process.exit(1); }
const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
const log = (m) => console.log(m);
const IDX = Object.fromEntries(BONES.map((b, i) => [b.name, i]));
const NB = BONES.length;

// ---- 4x4 helpers (column-major)
const ident = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const fromTRS = (t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) => {
  const [x, y, z, w] = q;
  const r = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0, 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, 0, 0, 0, 1];
  for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) r[c * 4 + k] *= s[c];
  r[12] = t[0]; r[13] = t[1]; r[14] = t[2];
  return r;
};
const apply = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
const applyDir = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2], m[1] * p[0] + m[5] * p[1] + m[9] * p[2], m[2] * p[0] + m[6] * p[1] + m[10] * p[2]];
const invertAffine = (m) => { // rotation*scale + translation
  const a = m[0], b = m[4], c = m[8], d = m[1], e = m[5], f = m[9], g = m[2], h = m[6], i = m[10];
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  const inv = [(e * i - f * h) / det, (f * g - d * i) / det, (d * h - e * g) / det, 0, (c * h - b * i) / det, (a * i - c * g) / det, (b * g - a * h) / det, 0, (b * f - c * e) / det, (c * d - a * f) / det, (a * e - b * d) / det, 0, 0, 0, 0, 1];
  const t = applyDir(inv, [m[12], m[13], m[14]]);
  inv[12] = -t[0]; inv[13] = -t[1]; inv[14] = -t[2];
  return inv;
};

// ---- 1. read the source
const g = readGlbFile(cfg.src);
const J = g.json;
const parentOf = new Map();
J.nodes.forEach((n, i) => (n.children || []).forEach((c) => parentOf.set(c, i)));
const worldCache = new Map();
const world = (i) => {
  if (!worldCache.has(i)) {
    const n = J.nodes[i];
    const local = n.matrix ? n.matrix : fromTRS(n.translation, n.rotation, n.scale);
    worldCache.set(i, parentOf.has(i) ? mul(world(parentOf.get(i)), local) : local);
  }
  return worldCache.get(i);
};
// images: one decoded RGBA per material (diffuse), downscaled
const imageFor = (mi) => {
  const m = J.materials[mi];
  const ti = m.pbrMetallicRoughness?.baseColorTexture?.index ?? m.extensions?.KHR_materials_pbrSpecularGlossiness?.diffuseTexture?.index;
  if (ti === undefined) return null;
  const im = J.images[J.textures[ti].source];
  const bv = J.bufferViews[im.bufferView];
  const bytes = Buffer.from(g.bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength));
  const img = im.mimeType === 'image/png' ? decodePng(bytes) : decodeJpeg(bytes);
  return { width: img.width, height: img.height, data: img.data };
};
const dropRe = cfg.dropMeshes ? new RegExp(cfg.dropMeshes, 'i') : null;

// every primitive that stays: world-space positions, normals, uvs, indices, material
const prims = [];
const skinned = J.skins?.length ? J.skins[0] : null;
J.nodes.forEach((n, ni) => {
  if (n.mesh === undefined) return;
  const mesh = J.meshes[n.mesh];
  for (const pr of mesh.primitives) {
    if (dropRe && dropRe.test(mesh.name || '')) continue;
    if (skinned && pr.attributes.JOINTS_0 === undefined) continue; // props carried by the original rig (its pistol)
    const pos = readAccessor(g, pr.attributes.POSITION).data;
    const nrm = readAccessor(g, pr.attributes.NORMAL).data;
    const uv = readAccessor(g, pr.attributes.TEXCOORD_0).data;
    const idx = readAccessor(g, pr.indices).data;
    const entry = { name: mesh.name || `mesh${n.mesh}`, pos: new Float64Array(pos), nrm: new Float64Array(nrm), uv, idx, mat: pr.material, node: ni };
    if (skinned) { entry.jn = readAccessor(g, pr.attributes.JOINTS_0).data; entry.wt = readAccessor(g, pr.attributes.WEIGHTS_0).data; }
    else { const W = world(ni); for (let i = 0; i < pos.length; i += 3) { const p = apply(W, [pos[i], pos[i + 1], pos[i + 2]]), q = applyDir(W, [nrm[i], nrm[i + 1], nrm[i + 2]]); entry.pos.set(p, i); entry.nrm.set(q, i); } }
    prims.push(entry);
  }
});
log(`${prims.length} primitives: ${prims.map((p) => `${p.name} (${p.idx.length / 3})`).join(', ')}`);

// ---- 2. skinned source: linear-blend the mesh into the pose its joints are in now (the file's rest pose) and map its bones onto ours
const MAP = cfg.boneMap && Object.entries(cfg.boneMap).map(([re, to]) => [new RegExp(re, 'i'), to]);
const jointBone = []; // source joint index -> our bone index
const jointWorldPos = {}; // our bone name -> [x,y,z] world position (first source joint mapped to it)
if (skinned) {
  const sj = skinned.joints;
  const ibm = readAccessor(g, skinned.inverseBindMatrices).data;
  const jw = sj.map((ni) => world(ni));
  sj.forEach((ni, k) => {
    const nm = J.nodes[ni].name || '';
    const hit = MAP.find(([re]) => re.test(nm));
    jointBone[k] = hit ? IDX[hit[1]] : IDX.hips;
    if (hit && !jointWorldPos[hit[1]]) jointWorldPos[hit[1]] = [jw[k][12], jw[k][13], jw[k][14]];
  });
  const skinM = sj.map((_, k) => mul(jw[k], Array.from(ibm.subarray(k * 16, k * 16 + 16))));
  for (const pr of prims) {
    const n = pr.pos.length / 3;
    const np = new Float64Array(n * 3), nn = new Float64Array(n * 3);
    pr.bw = new Float32Array(n * NB); // our per-bone weights
    for (let v = 0; v < n; v++) {
      const p = [pr.pos[v * 3], pr.pos[v * 3 + 1], pr.pos[v * 3 + 2]], q = [pr.nrm[v * 3], pr.nrm[v * 3 + 1], pr.nrm[v * 3 + 2]];
      const op = [0, 0, 0], oq = [0, 0, 0];
      for (let k = 0; k < 4; k++) {
        const w = pr.wt[v * 4 + k];
        if (!w) continue;
        const j = pr.jn[v * 4 + k], m = skinM[j];
        const a = apply(m, p), b = applyDir(m, q);
        for (let c = 0; c < 3; c++) { op[c] += a[c] * w; oq[c] += b[c] * w; }
        pr.bw[v * NB + jointBone[j]] += w;
      }
      np.set(op, v * 3); nn.set(oq, v * 3);
    }
    pr.pos = np; pr.nrm = nn;
  }
}

// ---- 3. normalise: feet on y = 0, centred, height 1; faces +z
let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
for (const pr of prims) for (let i = 0; i < pr.pos.length; i += 3) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], pr.pos[i + c]); hi[c] = Math.max(hi[c], pr.pos[i + c]); }
const H = hi[1] - lo[1];
const cx = cfg.centerX ?? (lo[0] + hi[0]) / 2, cz = cfg.centerZ ?? (lo[2] + hi[2]) / 2;
const norm = (p) => [(p[0] - cx) / H, (p[1] - lo[1]) / H, (p[2] - cz) / H];
for (const pr of prims) for (let i = 0; i < pr.pos.length; i += 3) { const p = norm([pr.pos[i], pr.pos[i + 1], pr.pos[i + 2]]); pr.pos.set(p, i); }
for (const k of Object.keys(jointWorldPos)) jointWorldPos[k] = norm(jointWorldPos[k]);
log(`height ${H.toFixed(3)}, width ${((hi[0] - lo[0]) / H).toFixed(3)}`);

// ---- 4. skeleton joints (fractions of height): from the config, or measured off the source skeleton
const joints = { ...(cfg.joints || {}) };
if (skinned) {
  const jp = (n, d) => jointWorldPos[n] || d;
  const L = (name) => jp(name);
  joints.hips = L('hips'); joints.spine = L('spine'); joints.chest = L('chest'); joints.neck = L('neck'); joints.head = L('head');
  joints.shoulder = L('shoulder_l'); joints.upperarm = L('upperarm_l'); joints.forearm = L('forearm_l'); joints.hand = L('hand_l');
  joints.thigh = L('thigh_l'); joints.shin = L('shin_l'); joints.foot = L('foot_l');
  Object.assign(joints, cfg.joints || {});
}

// ---- 5. one welded surface for the weights (positions that coincide are one node), per source vertex
const vOff = []; let nv = 0;
for (const pr of prims) { vOff.push(nv); nv += pr.pos.length / 3; }
const allPos = new Float32Array(nv * 3);
prims.forEach((pr, k) => { for (let i = 0; i < pr.pos.length; i++) allPos[vOff[k] * 3 + i] = pr.pos[i]; });
const key = new Map(); const nodeOf = new Int32Array(nv); const nodePos = [];
for (let v = 0; v < nv; v++) {
  const kk = `${Math.round(allPos[v * 3] * 20000)},${Math.round(allPos[v * 3 + 1] * 20000)},${Math.round(allPos[v * 3 + 2] * 20000)}`;
  let id = key.get(kk);
  if (id === undefined) { id = nodePos.length / 3; key.set(kk, id); nodePos.push(allPos[v * 3], allPos[v * 3 + 1], allPos[v * 3 + 2]); }
  nodeOf[v] = id;
}
const nodeIdx = [];
prims.forEach((pr, k) => { for (let i = 0; i < pr.idx.length; i += 3) { const a = nodeOf[vOff[k] + pr.idx[i]], b = nodeOf[vOff[k] + pr.idx[i + 1]], c = nodeOf[vOff[k] + pr.idx[i + 2]]; if (a !== b && b !== c && a !== c) nodeIdx.push(a, b, c); } });
log(`${nv} vertices, ${nodePos.length / 3} welded nodes`);

let vJ = new Uint8Array(nv * 4), vW = new Float32Array(nv * 4), jointPos;
if (skinned) {
  // keep the 4 strongest of the mapped weights
  prims.forEach((pr, k) => {
    for (let v = 0; v < pr.pos.length / 3; v++) {
      const row = pr.bw.subarray(v * NB, v * NB + NB);
      const order = Array.from({ length: NB }, (_, b) => b).sort((a, b) => row[b] - row[a]).slice(0, 4);
      const s = order.reduce((a, b) => a + row[b], 0) || 1;
      order.forEach((b, i) => { vJ[(vOff[k] + v) * 4 + i] = row[b] > 0.005 ? b : 0; vW[(vOff[k] + v) * 4 + i] = row[b] > 0.005 ? row[b] / s : 0; });
      if (!vW[(vOff[k] + v) * 4]) { vJ[(vOff[k] + v) * 4] = IDX.hips; vW[(vOff[k] + v) * 4] = 1; }
    }
  });
  jointPos = null;
} else {
  const sk = computeWeights(new Float32Array(nodePos), new Uint32Array(nodeIdx), { ...cfg, joints });
  for (let v = 0; v < nv; v++) for (let c = 0; c < 4; c++) { vJ[v * 4 + c] = sk.joints[nodeOf[v] * 4 + c]; vW[v * 4 + c] = sk.weights[nodeOf[v] * 4 + c]; }
  jointPos = sk.jointPos;
}
if (!jointPos) { // the same joint layout computeWeights uses, from the measured joints
  const mirror = (p) => [-p[0], p[1], p[2]];
  jointPos = BONES.map((b) => {
    const side = b.name.endsWith('_r') ? -1 : 1, base = b.name.replace(/_[lr]$/, '');
    const p = joints[base === 'root' ? null : base];
    if (!p) return [0, 0, 0];
    return side < 0 ? mirror(p) : [...p];
  });
}

// ---- 6. relax a T-pose: swing the arms down about the shoulder by `relaxArms` degrees (the new rest pose is what the file is skinned to)
if (cfg.relaxArms) {
  const th = (cfg.relaxArms * Math.PI) / 180;
  const rot = (side, p, o) => { // rotate p about o around z; left arm (+x) swings down with -angle
    const a = -side * th, c = Math.cos(a), s = Math.sin(a), dx = p[0] - o[0], dy = p[1] - o[1];
    return [o[0] + dx * c - dy * s, o[1] + dx * s + dy * c, p[2]];
  };
  const armBone = (b) => { const n = BONES[b].name; return /^(upperarm|forearm|hand)_[lr]$/.test(n) ? (n.endsWith('_l') ? 1 : -1) : 0; };
  const ou = { 1: jointPos[IDX.upperarm_l], '-1': jointPos[IDX.upperarm_r] };
  const rotate = (side, p) => rot(side, p, ou[side]);
  const posOf = (v, k) => [prims[k].pos[v * 3], prims[k].pos[v * 3 + 1], prims[k].pos[v * 3 + 2]];
  prims.forEach((pr, k) => {
    for (let v = 0; v < pr.pos.length / 3; v++) {
      const p = posOf(v, k), op = [0, 0, 0];
      for (let c = 0; c < 4; c++) {
        const w = vW[(vOff[k] + v) * 4 + c]; if (!w) continue;
        const side = armBone(vJ[(vOff[k] + v) * 4 + c]);
        const q = side ? rotate(side, p) : p;
        for (let a = 0; a < 3; a++) op[a] += q[a] * w;
      }
      pr.pos.set(op, v * 3);
    }
  });
  for (const nm of ['upperarm', 'forearm', 'hand']) for (const [s, suf] of [[1, 'l'], [-1, 'r']]) { const i = IDX[`${nm}_${suf}`]; if (nm !== 'upperarm') jointPos[i] = rotate(s, jointPos[i]); }
  if (joints.handTip) { joints.handTip = rotate(1, joints.handTip); }
  joints.forearm = jointPos[IDX.forearm_l]; joints.hand = jointPos[IDX.hand_l];
  log(`arms relaxed ${cfg.relaxArms}°`);
}
if (cfg.handTip && !joints.handTip) joints.handTip = cfg.handTip;

if (process.env.PRINT_JOINTS) log(JSON.stringify(Object.fromEntries(BONES.filter((b) => !b.name.endsWith('_r') && b.name !== 'root').map((b) => [b.name.replace(/_l$/, ''), jointPos[IDX[b.name]].map((x) => +x.toFixed(3))]))));

// ---- 7. parts and materials, written out
const S = cfg.height ?? 1.85;
const wr = new GlbWriter();
const nodes = [];
const boneNodes = BONES.map((b, i) => {
  const q = jointPos[i], p = b.parent ? jointPos[IDX[b.parent]] : [0, 0, 0];
  return { name: b.name, translation: [(q[0] - p[0]) * S, (q[1] - p[1]) * S, (q[2] - p[2]) * S], children: [] };
});
BONES.forEach((b, i) => b.parent && boneNodes[IDX[b.parent]].children.push(i));
nodes.push(...boneNodes);
const attach = {};
for (const [name, a] of Object.entries(cfg.attach || {})) {
  const bi = IDX[a.bone], q = jointPos[bi];
  const at = a.at ?? [q[0] + (a.off?.[0] || 0), q[1] + (a.off?.[1] || 0), q[2] + (a.off?.[2] || 0)]; // `off`: from the hand joint, in fractions of the height
  nodes.push({ name, translation: [(at[0] - q[0]) * S, (at[1] - q[1]) * S, (at[2] - q[2]) * S] });
  nodes[bi].children.push(nodes.length - 1);
  attach[name] = a.bone;
}
const ibm = new Float32Array(NB * 16);
jointPos.forEach((q, i) => ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -q[0] * S, -q[1] * S, -q[2] * S, 1], i * 16));
const ibmAcc = wr.addAccessor(ibm, 'MAT4');

const matIndex = new Map(), materials = [], textures = [], images = [];
const matOut = (mi) => {
  if (matIndex.has(mi)) return matIndex.get(mi);
  const src = J.materials[mi];
  const m = { name: src.name || `mat${mi}`, doubleSided: true, pbrMetallicRoughness: { metallicFactor: cfg.metallic ?? 0.1, roughnessFactor: cfg.roughness ?? 0.75 } };
  const img = imageFor(mi);
  if (img) {
    const size = cfg.textureSize ?? 1024;
    const sc = Math.min(1, size / Math.max(img.width, img.height));
    const r = sc < 1 ? resize(img, Math.max(8, Math.round(img.width * sc)), Math.max(8, Math.round(img.height * sc))) : img;
    const rgba = r.data ?? r.rgba;
    const jpg = encodeJpeg(rgba, r.width, r.height, cfg.textureQuality ?? 86);
    images.push({ bufferView: wr.addBytes(jpg), mimeType: 'image/jpeg' });
    textures.push({ source: images.length - 1, sampler: 0 });
    m.pbrMetallicRoughness.baseColorTexture = { index: textures.length - 1 };
  }
  materials.push(m); matIndex.set(mi, materials.length - 1);
  return materials.length - 1;
};
const headY = cfg.headY ?? 0.84;
const meshes = []; const partsOut = {}; const sceneNodes = [0];
const partOfTri = (pr, t) => { let y = 0; for (let k = 0; k < 3; k++) y += pr.pos[pr.idx[t * 3 + k] * 3 + 1] / 3; return cfg.headMeshes && new RegExp(cfg.headMeshes, 'i').test(pr.name) ? 'head' : y >= headY ? 'head' : 'body'; };
prims.forEach((pr, k) => {
  const byPart = { body: [], head: [] };
  for (let t = 0; t < pr.idx.length / 3; t++) byPart[partOfTri(pr, t)].push(t);
  for (const [part, list] of Object.entries(byPart)) {
    if (!list.length) continue;
    const remap = new Map(); const P = [], N = [], U = [], Jt = [], Wt = [], I = [];
    for (const t of list) for (let c = 0; c < 3; c++) {
      const v = pr.idx[t * 3 + c];
      let m = remap.get(v);
      if (m === undefined) {
        m = P.length / 3; remap.set(v, m);
        P.push(pr.pos[v * 3] * S, pr.pos[v * 3 + 1] * S, pr.pos[v * 3 + 2] * S);
        const nl = Math.hypot(pr.nrm[v * 3], pr.nrm[v * 3 + 1], pr.nrm[v * 3 + 2]) || 1;
        N.push(pr.nrm[v * 3] / nl, pr.nrm[v * 3 + 1] / nl, pr.nrm[v * 3 + 2] / nl);
        U.push(pr.uv[v * 2], pr.uv[v * 2 + 1]);
        for (let q = 0; q < 4; q++) { Jt.push(vJ[(vOff[k] + v) * 4 + q]); Wt.push(vW[(vOff[k] + v) * 4 + q]); }
      }
      I.push(m);
    }
    const prim = {
      attributes: {
        POSITION: wr.addAccessor(new Float32Array(P), 'VEC3', { target: 34962, minmax: true }),
        NORMAL: wr.addAccessor(new Float32Array(N), 'VEC3', { target: 34962 }),
        TEXCOORD_0: wr.addAccessor(new Float32Array(U), 'VEC2', { target: 34962 }),
        JOINTS_0: wr.addAccessor(new Uint8Array(Jt), 'VEC4', { target: 34962 }),
        WEIGHTS_0: wr.addAccessor(new Float32Array(Wt), 'VEC4', { target: 34962 }),
      },
      indices: wr.addAccessor(new Uint16Array(I), 'SCALAR', { target: 34963 }),
      material: matOut(pr.mat),
    };
    const nm = `${part}__${pr.name.replace(/[^A-Za-z0-9]+/g, '_')}`;
    meshes.push({ name: nm, primitives: [prim] });
    nodes.push({ name: `part_${nm}`, mesh: meshes.length - 1, skin: 0 });
    sceneNodes.push(nodes.length - 1);
    partsOut[nm] = list.length;
  }
});
const scale = (v) => (Array.isArray(v) ? v.map(scale) : typeof v === 'number' ? v * S : v);
const runtime = Object.fromEntries(Object.entries(cfg.runtime || {}).map(([k, v]) => [k, scale(v)]));
nodes[0].extras = { rig: { height: S, tris: partsOut, ...runtime, attach } };
const json = {
  asset: { version: '2.0', generator: 'scripts/rig-cs.mjs' }, scene: 0, scenes: [{ nodes: sceneNodes }], nodes, meshes,
  skins: [{ joints: BONES.map((_, i) => i), inverseBindMatrices: ibmAcc, skeleton: 0 }],
  materials, textures, samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }], images,
};
const out = wr.build(json);
writeFileSync(outPath, out);
log(`wrote ${outPath}: ${Object.values(partsOut).reduce((a, b) => a + b, 0)} triangles, ${(out.length / 1048576).toFixed(2)} MB, parts ${Object.keys(partsOut).join(', ')}`);
