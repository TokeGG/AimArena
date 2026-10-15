// The map importer's engine. It runs in a Web Worker (so the page stays smooth while a big model is analysed); `handle` is also exported so the
// page can run the same code itself where workers are not available (and the tests can call it).
import { parseGlb, extractScene, imageBytes, imageSize } from './glbparse.js';
import { prepareModel, makeGrid, cellFor, levelFor, analyse, convert, guessUp, PIECE_BUDGET } from './mapconv.js';
import { buildPak } from './mappak.js';
import { MAX_PIECES } from './maps.js';

/** A fresh engine state. */
export const newState = () => ({ glb: null, scene: null, model: null, A: null, key: '', result: null, base: 0 });

const mini = (A, model, px = 160) => { // which spots have floor a player could stand on, for the start-point picker
  const { G } = A, n = Math.min(px, G.N), k = G.N / n, out = new Uint8Array(n * n);
  for (const [c, list] of A.floors) {
    if (!list.some((f) => A.standable(f))) continue;
    const i = c % G.N, j = (c - i) / G.N;
    out[Math.floor(j / k) * n + Math.floor(i / k)] = 1;
  }
  return { n, data: out };
};
const risers = (A) => { // the stairs' step height, to suggest a vertical squash
  const bins = new Map(), { G } = A;
  for (const [c, list] of A.floors) {
    const i = c % G.N, j = (c - i) / G.N;
    for (const [dx, dz] of [[1, 0], [0, 1]]) {
      if (i + dx >= G.N || j + dz >= G.N) continue;
      const l2 = A.floors.get((j + dz) * G.N + i + dx);
      if (!l2) continue;
      for (const f of list) for (const g of l2) { const d = Math.abs(f.h - g.h); if (d >= 0.2 && d <= 0.9 && A.standable(f) && A.standable(g)) { const b = Math.round(d / 0.02); bins.set(b, (bins.get(b) || 0) + 1); } }
    }
  }
  let best = 0, bn = 0; for (const [b, n] of bins) if (n > bn) { bn = n; best = b; }
  if (bn < 20) return null;
  const riser = best * 0.02;
  return { riser: +riser.toFixed(2), count: bn, squash: riser > 0.45 ? +Math.max(0.5, 0.44 / riser).toFixed(2) : 1 };
};

/** Handle one message { cmd, ... } and return the answer (a plain object; `transfer` lists buffers the worker may hand over). */
export function handle(S, msg, progress = () => {}) {
  if (msg.cmd === 'load') {
    S.glb = parseGlb(msg.bytes); S.scene = extractScene(S.glb); S.model = S.A = S.result = null; S.key = '';
    const used = new Set(S.scene.prims.map((p) => p.mat));
    const materials = S.scene.materials.map((m, i) => {
      let w = 0, h = 0, bytes = 0;
      if (m.image >= 0) { try { const im = imageBytes(S.glb, m.image); bytes = im.bytes.length; const s = imageSize(im.bytes); if (s) { w = s.w; h = s.h; } } catch { /* a picture that cannot be read */ } }
      return { index: i, name: m.name, color: m.color, image: m.image, imgBytes: bytes, w, h, used: used.has(i), tris: S.scene.prims.filter((p) => p.mat === i).reduce((a, p) => a + p.idx.length / 3, 0) };
    });
    return { stats: S.scene.stats, materials, guessUp: guessUp(S.scene), bytes: msg.bytes.length };
  }
  if (msg.cmd === 'analyse') {
    const o = msg.opts;
    S.model = prepareModel(S.scene, o);
    if (!S.model.n) throw new Error('The model has no surfaces to use.');
    const lvl = o.cell ? [0.25, 0.5, 1].indexOf(o.cell) : levelFor(S.model.size);
    S.level = lvl < 0 ? levelFor(S.model.size) : lvl;
    const G = makeGrid(S.model.size, cellFor(S.model.size, S.level));
    S.A = analyse(S.model, G, progress);
    S.result = null;
    const m = S.model;
    return { up: m.up, upm: m.upm, size: m.size, outside: m.outside, tris: m.n, grid: { cell: G.cell, N: G.N }, extent: { x: m.hi[0] - m.lo[0], y: m.hi[1] - m.lo[1], z: m.hi[2] - m.lo[2] }, regions: S.A.regions.map((r) => ({ x: r.x, z: r.z, cells: r.cells })), mini: mini(S.A, m), risers: risers(S.A) };
  }
  if (msg.cmd === 'convert') {
    if (!S.A) throw new Error('Analyse the model first.');
    let r = convert(S.model, S.A, msg.opts, progress);
    // too many pieces for the editor: run again on bigger cells
    while (r.pieces.length > PIECE_BUDGET && S.level < 2 && !msg.opts.cell) {
      S.level++;
      progress(0, `${r.pieces.length} pieces is too many; trying bigger cells`);
      S.A = analyse(S.model, makeGrid(S.model.size, cellFor(S.model.size, S.level)), progress);
      r = convert(S.model, S.A, msg.opts, progress);
    }
    if (r.pieces.length > MAX_PIECES) throw new Error(`The map needs ${r.pieces.length} pieces and a map can have ${MAX_PIECES}. Make the arena smaller or the model simpler.`);
    S.result = r; S.base = r.base;
    const { hf, P, ...rest } = r;
    const n = Math.min(160, r.grid.N), k = r.grid.N / n, floor = new Uint8Array(n * n);
    for (let c = 0; c < P.length; c++) if (P[c]) { const i = c % r.grid.N, j = (c - i) / r.grid.N; floor[Math.floor(j / k) * n + Math.floor(i / k)] = 1; }
    return { ...rest, floorMini: { n, data: floor } };
  }
  if (msg.cmd === 'pak') {
    if (!S.result) throw new Error('Convert the model first.');
    const images = new Map((msg.images || []).map((i) => [i.mat, { bytes: i.bytes, mime: i.mime }]));
    const b = buildPak(S.model, S.scene, S.base, images, { credit: msg.credit, mats: msg.opts && msg.opts.mats });
    return { pak: b.pak, glb: b.glb, bytes: b.bytes, tris: b.tris, verts: b.verts };
  }
  if (msg.cmd === 'image') { // the original picture of a material (for the page to re-encode)
    const m = S.scene.materials[msg.mat];
    if (!m || m.image < 0) return { none: true };
    const im = imageBytes(S.glb, m.image);
    return { bytes: im.bytes.slice(), mime: im.mime };
  }
  throw new Error('unknown step');
}

if (typeof WorkerGlobalScope !== 'undefined' && typeof self !== 'undefined' && self instanceof WorkerGlobalScope) {
  const S = newState();
  self.onmessage = (e) => {
    const { id, ...msg } = e.data;
    try {
      const out = handle(S, msg, (f, t) => self.postMessage({ id, progress: f, text: t }));
      const transfer = []; for (const k of ['pak', 'glb', 'bytes']) if (out[k] instanceof Uint8Array) transfer.push(out[k].buffer);
      self.postMessage({ id, done: out }, transfer);
    } catch (err) { self.postMessage({ id, error: String((err && err.message) || err) }); }
  };
}
