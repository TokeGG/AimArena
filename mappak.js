// The arena model of an imported map: building it from the converted scene (in the importing browser) and checking it (on the server, which
// never trusts what a browser sends). The format is the one models/arenas/dust2.pak has: a quantized .glb (positions as 16-bit integers of
// 5 mm, normals as bytes, uvs as floats, textures as webp) scrambled by modelpack.js.
import { packModel, unpackModel } from './modelpack.js';
import { parseGlb, readAccessor, imageBytes, imageSize } from './glbparse.js';

export const PAK_LIMITS = { bytes: 6_000_000, tris: 400_000, verts: 400_000, materials: 64, imageBytes: 1_500_000, imageSide: 2048, chunk: 512 * 1024 };
export const QSCALE = 0.005; // metres per integer step: +-163 m
const MAGIC_OK = ['image/webp', 'image/png', 'image/jpeg'];

/** A rough size of the pak before it is built: { bytes, tris, verts }. */
export function estimatePak(model, imageBytesTotal = 0) {
  return { tris: model.n, verts: model.n * 2, bytes: model.n * 2 * 20 + model.n * 3 * 2 + imageBytesTotal };
}

/**
 * Build the pak. `model` is from prepareModel, `scene` from extractScene, `base` the height that becomes y = 0, `images` maps a material index to
 * { bytes, mime } (already re-encoded). Materials without a picture get their plain colour. Returns Uint8Array.
 */
export function buildPak(model, scene, base, images, meta = {}) {
  const { f, cx, cz, k, sq } = model.move, groups = new Map();
  const chunks = [], views = [], accessors = [], gimages = [], textures = [], materials = [], primitives = [];
  let size = 0;
  const push = (buf, extra = {}) => { const pad = (4 - (size % 4)) % 4; if (pad) { chunks.push(new Uint8Array(pad)); size += pad; } views.push({ buffer: 0, byteOffset: size, byteLength: buf.length, ...extra }); chunks.push(buf); size += buf.length; return views.length - 1; };
  const hide = new Set(Object.entries(meta.mats || {}).filter(([, v]) => v === 'hide').map(([i]) => +i));
  let tris = 0, verts = 0;
  for (const p of scene.prims) {
    if (hide.has(p.mat)) continue;
    if (!groups.has(p.mat)) groups.set(p.mat, []);
    groups.get(p.mat).push(p);
  }
  const matIndex = new Map();
  for (const [mi, plist] of groups) {
    const m = scene.materials[mi] || { name: 'material', color: [0.8, 0.75, 0.65], image: -1 };
    const img = images && images.get(mi);
    const gm = { name: m.name || `material_${mi}`, doubleSided: true, pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 1 } };
    if (img) {
      gimages.push({ bufferView: push(img.bytes), mimeType: img.mime, name: gm.name });
      textures.push({ source: gimages.length - 1, sampler: 0 });
      gm.pbrMetallicRoughness.baseColorTexture = { index: textures.length - 1 };
    } else gm.pbrMetallicRoughness.baseColorFactor = [...m.color, 1];
    materials.push(gm); matIndex.set(mi, materials.length - 1);
    for (const p of plist) {
      // game-space positions of this primitive
      const nv = p.pos.length / 3, g = new Float32Array(nv * 3);
      for (let i = 0; i < nv; i++) { const q = f(p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]); g[i * 3] = (q[0] - cx) * k; g[i * 3 + 1] = q[1] * k * sq - base; g[i * 3 + 2] = (q[2] - cz) * k; }
      const idx = Array.from(p.idx);
      if (meta.flip) for (let t = 0; t < idx.length; t += 3) { const s = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = s; }
      // split into runs of at most 65000 vertices
      let start = 0;
      while (start < idx.length) {
        const remap = new Map(), vlist = [], il = [];
        let t = start;
        for (; t < idx.length && vlist.length + 3 <= 65000; t += 3) for (let q = 0; q < 3; q++) { const v = idx[t + q]; let r = remap.get(v); if (r === undefined) { r = vlist.length; remap.set(v, r); vlist.push(v); } il.push(r); }
        start = t;
        const n = vlist.length, nrm = new Float32Array(n * 3), vb = new Uint8Array(n * 20), dv = new DataView(vb.buffer);
        for (let a = 0; a < il.length; a += 3) {
          const A = vlist[il[a]] * 3, B = vlist[il[a + 1]] * 3, C = vlist[il[a + 2]] * 3;
          const ux = g[B] - g[A], uy = g[B + 1] - g[A + 1], uz = g[B + 2] - g[A + 2], vx = g[C] - g[A], vy = g[C + 1] - g[A + 1], vz = g[C + 2] - g[A + 2];
          const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
          for (let q = 0; q < 3; q++) { nrm[il[a + q] * 3] += nx; nrm[il[a + q] * 3 + 1] += ny; nrm[il[a + q] * 3 + 2] += nz; }
        }
        const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < n; i++) {
          const s = vlist[i];
          for (let a = 0; a < 3; a++) { const qv = Math.max(-32767, Math.min(32767, Math.round(g[s * 3 + a] / QSCALE))); mn[a] = Math.min(mn[a], qv); mx[a] = Math.max(mx[a], qv); dv.setInt16(i * 20 + a * 2, qv, true); }
          const l = Math.hypot(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]) || 1;
          for (let a = 0; a < 3; a++) dv.setInt8(i * 20 + 8 + a, Math.round((nrm[i * 3 + a] / l) * 127));
          dv.setFloat32(i * 20 + 12, p.uv[s * 2], true); dv.setFloat32(i * 20 + 16, p.uv[s * 2 + 1], true);
        }
        const vview = push(vb, { byteStride: 20, target: 34962 });
        const ib = new Uint8Array(il.length * 2), idv = new DataView(ib.buffer);
        il.forEach((v, i) => idv.setUint16(i * 2, v, true));
        const iview = push(ib, { target: 34963 });
        const acc = (o) => { accessors.push(o); return accessors.length - 1; };
        primitives.push({ attributes: { POSITION: acc({ bufferView: vview, byteOffset: 0, componentType: 5122, count: n, type: 'VEC3', min: mn, max: mx }), NORMAL: acc({ bufferView: vview, byteOffset: 8, componentType: 5120, normalized: true, count: n, type: 'VEC3' }), TEXCOORD_0: acc({ bufferView: vview, byteOffset: 12, componentType: 5126, count: n, type: 'VEC2' }) }, indices: acc({ bufferView: iview, componentType: 5123, count: il.length, type: 'SCALAR' }), material: materials.length - 1 });
        tris += il.length / 3; verts += n;
      }
    }
  }
  let body = new Uint8Array(size + ((4 - (size % 4)) % 4)); let o = 0; for (const c of chunks) { body.set(c, o); o += c.length; }
  const gltf = {
    asset: { version: '2.0', generator: 'aim-arena map importer', ...(meta.credit ? { copyright: String(meta.credit).slice(0, 300) } : {}) },
    extensionsUsed: ['KHR_mesh_quantization'], extensionsRequired: ['KHR_mesh_quantization'],
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'arena', mesh: 0, scale: [QSCALE, QSCALE, QSCALE] }], meshes: [{ name: 'arena', primitives }],
    materials, ...(textures.length ? { textures, images: gimages, samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }] } : {}),
    accessors, bufferViews: views, buffers: [{ byteLength: body.length }],
  };
  let j = new TextEncoder().encode(JSON.stringify(gltf)); if (j.length % 4) { const p = new Uint8Array(j.length + (4 - (j.length % 4))).fill(0x20); p.set(j); j = p; }
  const out = new Uint8Array(12 + 8 + j.length + 8 + body.length), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, j.length, true); dv.setUint32(16, 0x4e4f534a, true); out.set(j, 20);
  dv.setUint32(20 + j.length, body.length, true); dv.setUint32(24 + j.length, 0x004e4942, true); out.set(body, 28 + j.length);
  const pak = packModel(out);
  return { pak, glb: out, tris, verts, bytes: pak.length };
}

/**
 * Check an uploaded pak with the same strictness as any file from outside. Returns { error } or { ok, tris, verts, materials, glb }.
 * `size` is the arena half-extent the map claims: no point may lie outside it (plus a margin).
 */
export function checkPak(bytes, size, limits = PAK_LIMITS) {
  try {
    if (!(bytes instanceof Uint8Array)) return { error: 'The model is not a file.' };
    if (bytes.length > limits.bytes) return { error: `The arena model is ${(bytes.length / 1e6).toFixed(1)} MB; the limit is ${limits.bytes / 1e6} MB. Use smaller textures or a simpler model.` };
    let plain;
    try { plain = new Uint8Array(unpackModel(bytes)); } catch { return { error: 'The arena model is not a valid pack.' }; }
    const glb = parseGlb(plain, { jsonBytes: 1_000_000, nodes: 8, depth: 4, meshes: 4, prims: 600, materials: limits.materials, images: limits.materials, accessors: 3000, bufferViews: 3000, tris: limits.tris, verts: limits.verts, imageBytes: limits.imageBytes });
    const j = glb.json;
    if (j.extensionsRequired && j.extensionsRequired.some((e) => e !== 'KHR_mesh_quantization')) return { error: 'The model needs an unsupported feature.' };
    for (const key of ['animations', 'skins', 'cameras']) if (j[key] && j[key].length) return { error: 'The arena model must be a still model.' };
    if (JSON.stringify(j).includes('"uri"')) return { error: 'The arena model must not point at outside files.' };
    if (!j.nodes || j.nodes.length !== 1 || j.nodes[0].mesh !== 0 || (j.meshes || []).length !== 1) return { error: 'The arena model has an unexpected layout.' };
    const sc = j.nodes[0].scale;
    if (!Array.isArray(sc) || sc.length !== 3 || sc.some((v) => Math.abs(v - QSCALE) > 1e-9) || j.nodes[0].translation || j.nodes[0].rotation || j.nodes[0].matrix || j.nodes[0].children) return { error: 'The arena model has an unexpected scale.' };
    let tris = 0, verts = 0;
    const lim = (size + 6) / QSCALE;
    for (const pr of j.meshes[0].primitives) {
      if ((pr.mode !== undefined && pr.mode !== 4) || !pr.attributes || Object.keys(pr.attributes).some((a) => !['POSITION', 'NORMAL', 'TEXCOORD_0'].includes(a))) return { error: 'The arena model has an unsupported mesh part.' };
      const pa = j.accessors[pr.attributes.POSITION];
      if (!pa || pa.componentType !== 5122 || pa.type !== 'VEC3' || pa.normalized) return { error: 'The arena model has unsupported positions.' };
      const P = readAccessor(glb, pr.attributes.POSITION);
      for (let i = 0; i < P.data.length; i += 3) if (Math.abs(P.data[i]) > lim || Math.abs(P.data[i + 2]) > lim || P.data[i + 1] > 40 / QSCALE || P.data[i + 1] < -6 / QSCALE) return { error: 'The arena model reaches outside the arena.' };
      const I = readAccessor(glb, pr.indices);
      if (I.count % 3) return { error: 'The arena model has a broken triangle list.' };
      for (let i = 0; i < I.data.length; i++) if (I.data[i] >= P.count) return { error: 'The arena model has a bad index.' };
      if (pr.attributes.NORMAL !== undefined) readAccessor(glb, pr.attributes.NORMAL);
      if (pr.attributes.TEXCOORD_0 !== undefined) readAccessor(glb, pr.attributes.TEXCOORD_0);
      if (pr.material !== undefined && !(j.materials || [])[pr.material]) return { error: 'The arena model has a bad material.' };
      tris += I.count / 3; verts += P.count;
    }
    if (tris > limits.tris || verts > limits.verts) return { error: 'The arena model has too many triangles.' };
    for (let i = 0; i < (j.images || []).length; i++) {
      const im = imageBytes(glb, i, limits);
      if (!MAGIC_OK.includes(im.mime) || im.bytes.length > limits.imageBytes) return { error: 'A texture of the arena model is not allowed.' };
      const s = imageSize(im.bytes);
      if (!s || s.w < 1 || s.h < 1 || s.w > limits.imageSide || s.h > limits.imageSide) return { error: 'A texture of the arena model has a bad size.' };
    }
    for (const t of j.textures || []) if (!Number.isInteger(t.source) || t.source >= (j.images || []).length) return { error: 'A texture of the arena model is broken.' };
    for (const m of j.materials || []) { const bt = m.pbrMetallicRoughness && m.pbrMetallicRoughness.baseColorTexture; if (bt && !(j.textures || [])[bt.index]) return { error: 'A material of the arena model is broken.' }; }
    return { ok: true, tris, verts, materials: (j.materials || []).length };
  } catch (e) { return { error: String((e && e.message) || 'The arena model is not valid.').slice(0, 160) }; }
}
