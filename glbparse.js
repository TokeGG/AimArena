// A strict, dependency-free reader for binary glTF (.glb) files. It runs in the browser (the map importer), in a Web Worker and on the
// server (which re-reads every uploaded arena model before it stores it), so it never trusts the file: every length, offset, index and
// count is checked against the real buffer and against the limits, and anything odd throws a plain-language Error.
//
//   parseGlb(bytes, limits)            -> { json, bin }            the container (header, JSON chunk, BIN chunk)
//   readAccessor(glb, index)           -> { data, n, count }        an accessor as a Float32Array / Int32Array (normalized ints become floats)
//   extractScene(glb, limits)          -> { prims, materials, stats }   every triangle primitive with its node transforms applied
//   imageBytes(glb, index)             -> { bytes, mime }           an embedded picture (png / jpeg / webp by magic bytes)
export const GLB_LIMITS = {
  jsonBytes: 6_000_000, // the JSON chunk
  nodes: 20000, depth: 40, meshes: 4000, prims: 20000, materials: 400, images: 400, accessors: 60000, bufferViews: 60000,
  tris: 600_000, verts: 1_200_000, imageBytes: 24_000_000,
};
const COMP = { 5120: [1, true], 5121: [1, false], 5122: [2, true], 5123: [2, false], 5125: [4, false], 5126: [4, true] }; // size, signed-or-float
const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const isInt = (v, lo = 0, hi = 2 ** 31) => Number.isInteger(v) && v >= lo && v <= hi;
const fail = (m) => { throw new Error(m); };

/** The container. `bytes` is a Uint8Array. */
export function parseGlb(bytes, limits = GLB_LIMITS) {
  if (!(bytes instanceof Uint8Array)) fail('Not a binary file.');
  if (bytes.length < 28) fail('That file is too small to be a model.');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67) fail('Use a .glb file (binary glTF).');
  if (dv.getUint32(4, true) !== 2) fail('Only glTF version 2 is supported.');
  if (dv.getUint32(8, true) !== bytes.length) fail('The file is cut off or damaged.');
  let off = 12, json = null, bin = null, chunks = 0;
  while (off + 8 <= bytes.length) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    if (len > bytes.length - off - 8) fail('The file is cut off or damaged.');
    const data = bytes.subarray(off + 8, off + 8 + len);
    if (++chunks > 8) fail('Too many chunks in the file.');
    if (type === 0x4e4f534a) {
      if (json) fail('The file has two JSON parts.');
      if (len > limits.jsonBytes) fail('The model description is too big.');
      try { json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data)); } catch { fail('The model description is damaged.'); }
    } else if (type === 0x004e4942) { if (!bin) bin = data; }
    if (len % 4) fail('The file is damaged (a part is not padded).');
    off += 8 + len;
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) fail('The model has no description part.');
  if (!json.asset || String(json.asset.version) !== '2.0') fail('Only glTF version 2 is supported.');
  const need = (k, max) => { if (json[k] !== undefined && (!Array.isArray(json[k]) || json[k].length > max)) fail(`The model has too many ${k}.`); };
  need('nodes', limits.nodes); need('meshes', limits.meshes); need('materials', limits.materials); need('images', limits.images);
  need('accessors', limits.accessors); need('bufferViews', limits.bufferViews); need('textures', limits.images * 2); need('scenes', 64); need('samplers', 256);
  const req = json.extensionsRequired;
  if (req !== undefined && (!Array.isArray(req) || req.some((e) => !['KHR_mesh_quantization', 'KHR_materials_unlit', 'KHR_texture_transform', 'KHR_materials_emissive_strength'].includes(e)))) fail(`The model needs a feature this game cannot read (${Array.isArray(req) ? req.join(', ') : 'extensions'}).`);
  if (json.buffers !== undefined) {
    if (!Array.isArray(json.buffers) || json.buffers.length > 1) fail('Models with several data files are not supported.');
    const b = json.buffers[0];
    if (b && b.uri !== undefined) fail('The model points at an outside file; export it as one .glb with everything inside.');
    if (b && (!isInt(b.byteLength) || !bin || b.byteLength > bin.length)) fail('The model data is cut off.');
  }
  return { json, bin: bin || new Uint8Array(0) };
}

function viewOf(glb, vi) {
  const views = glb.json.bufferViews;
  if (!Array.isArray(views) || !isInt(vi, 0, views.length - 1)) fail('The model refers to data that is not there.');
  const v = views[vi];
  if (!v || (v.buffer !== undefined && v.buffer !== 0)) fail('The model refers to data that is not there.');
  const off = v.byteOffset === undefined ? 0 : v.byteOffset;
  if (!isInt(off) || !isInt(v.byteLength) || off + v.byteLength > glb.bin.length) fail('The model data is cut off.');
  if (v.byteStride !== undefined && !isInt(v.byteStride, 4, 252)) fail('The model has a bad data stride.');
  return { off, len: v.byteLength, stride: v.byteStride || 0 };
}

/** An accessor as numbers. Normalized integers are returned as floats in 0..1 / -1..1; the rest as they are. */
export function readAccessor(glb, ai, limits = GLB_LIMITS) {
  const accs = glb.json.accessors;
  if (!Array.isArray(accs) || !isInt(ai, 0, accs.length - 1)) fail('The model refers to data that is not there.');
  const a = accs[ai], ct = COMP[a.componentType], n = NCOMP[a.type];
  if (!ct || !n || !isInt(a.count, 0, limits.verts * 3)) fail('The model has a data block this game cannot read.');
  if (a.sparse) fail('Models with sparse data are not supported.');
  const out = a.componentType === 5126 || a.normalized ? new Float32Array(a.count * n) : new Int32Array(a.count * n);
  if (a.bufferView === undefined) return { data: out, n, count: a.count };
  const v = viewOf(glb, a.bufferView), size = ct[0], base = v.off + (a.byteOffset || 0);
  if (!isInt(a.byteOffset || 0)) fail('The model has a bad data offset.');
  const stride = v.stride || size * n, last = a.count ? base + (a.count - 1) * stride + n * size : base;
  if (stride < size * n && a.count > 1) fail('The model has a bad data stride.');
  if (last > v.off + v.len) fail('The model data is cut off.');
  const dv = new DataView(glb.bin.buffer, glb.bin.byteOffset, glb.bin.byteLength);
  const get = { 5126: (p) => dv.getFloat32(p, true), 5125: (p) => dv.getUint32(p, true), 5123: (p) => dv.getUint16(p, true), 5121: (p) => dv.getUint8(p), 5122: (p) => dv.getInt16(p, true), 5120: (p) => dv.getInt8(p) }[a.componentType];
  const norm = a.normalized ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535, 5125: 4294967295 }[a.componentType] : 0;
  for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) {
    let x = get(base + i * stride + k * size);
    if (norm) x = Math.max(-1, x / norm);
    out[i * n + k] = x;
  }
  return { data: out, n, count: a.count };
}

// ---- matrices (column-major 4x4, as glTF)
const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mul(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}
function nodeMatrix(n) {
  if (Array.isArray(n.matrix)) { if (n.matrix.length !== 16 || n.matrix.some((x) => !Number.isFinite(x))) fail('A model part has a bad matrix.'); return n.matrix.slice(); }
  const t = n.translation || [0, 0, 0], r = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1];
  if (t.length !== 3 || r.length !== 4 || s.length !== 3 || [...t, ...r, ...s].some((x) => !Number.isFinite(x))) fail('A model part has a bad position.');
  const [x, y, z, w] = r, l = Math.hypot(x, y, z, w) || 1, qx = x / l, qy = y / l, qz = z / l, qw = w / l;
  return [
    (1 - 2 * (qy * qy + qz * qz)) * s[0], 2 * (qx * qy + qz * qw) * s[0], 2 * (qx * qz - qy * qw) * s[0], 0,
    2 * (qx * qy - qz * qw) * s[1], (1 - 2 * (qx * qx + qz * qz)) * s[1], 2 * (qy * qz + qx * qw) * s[1], 0,
    2 * (qx * qz + qy * qw) * s[2], 2 * (qy * qz - qx * qw) * s[2], (1 - 2 * (qx * qx + qy * qy)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}

/**
 * Every triangle primitive of the scene (the default scene, or all root nodes), with node transforms applied, as
 * { mat, pos: Float32Array (x y z), uv: Float32Array (u v) or zeros, idx: Uint32Array } plus the material list
 * ({ name, color: [r,g,b], image: index or -1 }). Strips and fans become triangle lists; points and lines are skipped.
 */
export function extractScene(glb, limits = GLB_LIMITS) {
  const { json } = glb, nodes = json.nodes || [], meshes = json.meshes || [];
  let roots;
  if (Array.isArray(json.scenes) && json.scenes.length) {
    const sc = json.scenes[isInt(json.scene, 0, json.scenes.length - 1) ? json.scene : 0];
    roots = Array.isArray(sc && sc.nodes) ? sc.nodes : [];
  } else {
    const child = new Set(); for (const n of nodes) for (const c of (n && n.children) || []) child.add(c);
    roots = nodes.map((_, i) => i).filter((i) => !child.has(i));
  }
  const prims = [], stats = { tris: 0, verts: 0, nodes: 0, skipped: 0 };
  const seen = new Set();
  const visit = (ni, parent, depth) => {
    if (!isInt(ni, 0, nodes.length - 1)) fail('The model refers to a part that is not there.');
    if (depth > limits.depth) fail('The model parts are nested too deep.');
    if (seen.has(ni) && depth > 0 && seen.size > limits.nodes) fail('The model is too complicated.');
    if (++stats.nodes > limits.nodes * 4) fail('The model is too complicated.');
    seen.add(ni);
    const node = nodes[ni] || {}, m = mul(parent, nodeMatrix(node));
    if (node.mesh !== undefined) {
      if (!isInt(node.mesh, 0, meshes.length - 1)) fail('The model refers to a mesh that is not there.');
      for (const pr of meshes[node.mesh].primitives || []) addPrim(pr, m);
    }
    for (const c of node.children || []) visit(c, m, depth + 1);
  };
  const addPrim = (pr, m) => {
    const mode = pr.mode === undefined ? 4 : pr.mode;
    if (![4, 5, 6].includes(mode) || !pr.attributes || pr.attributes.POSITION === undefined) { stats.skipped++; return; }
    if (prims.length >= limits.prims) fail('The model has too many mesh parts.');
    const P = readAccessor(glb, pr.attributes.POSITION, limits);
    if (P.n !== 3) fail('The model has bad positions.');
    const nv = P.count;
    let I;
    if (pr.indices !== undefined) { I = readAccessor(glb, pr.indices, limits); if (I.n !== 1) fail('The model has bad indices.'); I = I.data; } else { I = new Int32Array(nv); for (let i = 0; i < nv; i++) I[i] = i; }
    for (let i = 0; i < I.length; i++) if (I[i] < 0 || I[i] >= nv) fail('The model has an index that points outside its points.');
    let tri;
    if (mode === 4) { tri = new Uint32Array(I.length - (I.length % 3)); for (let i = 0; i < tri.length; i++) tri[i] = I[i]; }
    else {
      const out = [];
      for (let i = 2; i < I.length; i++) {
        if (mode === 5) out.push(...(i % 2 ? [I[i - 1], I[i - 2], I[i]] : [I[i - 2], I[i - 1], I[i]]));
        else out.push(I[0], I[i - 1], I[i]);
      }
      tri = Uint32Array.from(out);
    }
    stats.tris += tri.length / 3; stats.verts += nv;
    if (stats.tris > limits.tris) fail(`The model has more than ${limits.tris.toLocaleString('en')} triangles.`);
    if (stats.verts > limits.verts) fail(`The model has more than ${limits.verts.toLocaleString('en')} points.`);
    const pos = new Float32Array(nv * 3);
    for (let i = 0; i < nv; i++) {
      const x = P.data[i * 3], y = P.data[i * 3 + 1], z = P.data[i * 3 + 2];
      pos[i * 3] = m[0] * x + m[4] * y + m[8] * z + m[12];
      pos[i * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      pos[i * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      if (!Number.isFinite(pos[i * 3] + pos[i * 3 + 1] + pos[i * 3 + 2])) fail('The model has a point that is not a number.');
    }
    let uv = new Float32Array(nv * 2);
    if (pr.attributes.TEXCOORD_0 !== undefined) { const U = readAccessor(glb, pr.attributes.TEXCOORD_0, limits); if (U.n === 2 && U.count === nv) uv = Float32Array.from(U.data); }
    const mat = isInt(pr.material, 0, (json.materials || []).length - 1) ? pr.material : -1;
    prims.push({ mat, pos, uv, idx: tri });
  };
  for (const r of roots) visit(r, IDENT, 0);
  const materials = (json.materials || []).map((mt) => {
    const pbr = (mt && mt.pbrMetallicRoughness) || {}, bt = pbr.baseColorTexture;
    let image = -1;
    if (bt && isInt(bt.index, 0, (json.textures || []).length - 1)) { const src = json.textures[bt.index].source; if (isInt(src, 0, (json.images || []).length - 1)) image = src; }
    const c = Array.isArray(pbr.baseColorFactor) ? pbr.baseColorFactor : [1, 1, 1, 1];
    return { name: String((mt && mt.name) || '').slice(0, 60), color: [0, 1, 2].map((k) => (Number.isFinite(c[k]) ? Math.min(1, Math.max(0, c[k])) : 1)), image, alpha: mt && mt.alphaMode === 'BLEND' };
  });
  return { prims, materials, stats };
}

const sniff = (b) => (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 ? 'image/png' : b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg' : b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 ? 'image/webp' : '');
/** An embedded picture, by its real bytes (the declared type is not trusted). Throws when it is not png, jpeg or webp. */
export function imageBytes(glb, ii, limits = GLB_LIMITS) {
  const im = (glb.json.images || [])[ii];
  if (!im || im.uri !== undefined || im.bufferView === undefined) fail('A picture in the model is not embedded.');
  const v = viewOf(glb, im.bufferView);
  if (v.len > limits.imageBytes) fail('A picture in the model is too big.');
  const bytes = glb.bin.subarray(v.off, v.off + v.len), mime = sniff(bytes);
  if (!mime) fail('A picture in the model is not a png, jpeg or webp file.');
  return { bytes, mime };
}
/** Width and height from a picture's header, or null. */
export function imageSize(bytes) {
  const mime = sniff(bytes), dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    if (mime === 'image/png') return { w: dv.getUint32(16), h: dv.getUint32(20) };
    if (mime === 'image/webp') {
      const k = String.fromCharCode(...bytes.subarray(12, 16));
      if (k === 'VP8X') return { w: 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)), h: 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)) };
      if (k === 'VP8L') { const b = dv.getUint32(21, true); return { w: 1 + (b & 0x3fff), h: 1 + ((b >> 14) & 0x3fff) }; }
      if (k === 'VP8 ') return { w: dv.getUint16(26, true) & 0x3fff, h: dv.getUint16(28, true) & 0x3fff };
    }
    if (mime === 'image/jpeg') {
      for (let i = 2; i + 9 < bytes.length;) {
        if (bytes[i] !== 0xff) { i++; continue; }
        const m = bytes[i + 1];
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: dv.getUint16(i + 5), w: dv.getUint16(i + 7) };
        i += 2 + dv.getUint16(i + 2);
      }
    }
  } catch { /* a cut-off header */ }
  return null;
}
