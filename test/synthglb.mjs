// A small made-up map as a .glb (for the importer's tests and the browser check): a flat arena with walls, crates, a building and a platform with a ramp.
export function boxFaces(x0, x1, y0, y1, z0, z1) {
  const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  return { v, f: [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [3, 2, 6, 7], [0, 3, 7, 4], [1, 2, 6, 5]] };
}
// convex solids, faces wound outwards automatically
function solid({ v, f }, out) {
  const c = [0, 1, 2].map((a) => v.reduce((s, p) => s + p[a], 0) / v.length);
  for (const face of f) {
    const tri = face.length === 4 ? [[0, 1, 2], [0, 2, 3]] : [[0, 1, 2]];
    for (const t of tri) {
      let [a, b, d] = t.map((k) => v[face[k]]);
      const n = [(b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]), (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]), (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0])];
      const dot = n[0] * (a[0] - c[0]) + n[1] * (a[1] - c[1]) + n[2] * (a[2] - c[2]);
      if (dot < 0) [b, d] = [d, b];
      out.push(a, b, d);
    }
  }
}
export function makeArenaGlb({ up = 'y', scale = 1 } = {}) {
  const tri = [];
  solid(boxFaces(-15, 15, -1, 0, -15, 15), tri); // ground slab
  for (const [a, b, c, d] of [[-15, 15, -15, -14], [-15, 15, 14, 15], [-15, -14, -15, 15], [14, 15, -15, 15]]) solid(boxFaces(a, b, 0, 4, c, d), tri); // border walls
  solid(boxFaces(4, 6, 0, 1, 4, 6), tri); solid(boxFaces(-7, -5, 0, 1, 2, 4), tri); // crates
  solid(boxFaces(-11, -5, 0, 3, -11, -5), tri); // a building
  solid(boxFaces(4, 12, 0, 2, -12, -4), tri); // platform
  solid({ v: [[0, 0, -12], [4, 0, -12], [4, 0, -4], [0, 0, -4], [4, 2, -12], [4, 2, -4]], f: [[0, 3, 5, 4], [1, 2, 5, 4], [0, 1, 2, 3], [0, 1, 4], [3, 2, 5]] }, tri); // ramp up to the platform
  const map = { y: (p) => p, z: (p) => [p[0], -p[2], p[1]] }[up];
  const pos = new Float32Array(tri.length * 3);
  tri.forEach((p, i) => { const q = map(p); pos.set([q[0] * scale, q[1] * scale, q[2] * scale], i * 3); });
  const idx = new Uint16Array(tri.length); idx.forEach((_, i) => { idx[i] = i; });
  const posB = Buffer.from(pos.buffer), idxB = Buffer.from(idx.buffer), pad = (4 - (idxB.length % 4)) % 4;
  const bin = Buffer.concat([posB, idxB, Buffer.alloc(pad)]);
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'arena' }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ name: 'stone', pbrMetallicRoughness: { baseColorFactor: [0.7, 0.6, 0.45, 1] } }],
    accessors: [{ bufferView: 0, componentType: 5126, count: tri.length, type: 'VEC3', min: [-15 * scale, -1 * scale, -15 * scale], max: [15 * scale, 4 * scale, 15 * scale] }, { bufferView: 1, componentType: 5123, count: tri.length, type: 'SCALAR' }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: posB.length }, { buffer: 0, byteOffset: posB.length, byteLength: idxB.length }], buffers: [{ byteLength: bin.length }],
  };
  let j = Buffer.from(JSON.stringify(json)); j = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 0x20)]);
  const head = Buffer.alloc(12); head.write('glTF'); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + j.length + 8 + bin.length, 8);
  const ch = (l, t) => { const b = Buffer.alloc(8); b.writeUInt32LE(l, 0); b.writeUInt32LE(t, 4); return b; };
  return Buffer.concat([head, ch(j.length, 0x4e4f534a), j, ch(bin.length, 0x004e4942), bin]);
}
if (process.argv[1] && process.argv[1].endsWith('synthglb.mjs') && process.argv[2]) { (await import('node:fs')).writeFileSync(process.argv[2], makeArenaGlb({ up: process.argv[3] || 'y' })); }
