// Server side of the map importer: validates what the browser sends (never trusted), and keeps the big pieces outside one store value
// (a free Upstash database holds 1 MB per value): the arena model is cut into chunks, the pieces of an imported map get their own key.
import { MAPS, LEGACY_MAPS, MAX_PIECES, cleanWallPiece, cleanLook, unpackWalls, MAX_CUSTOM_MAPS } from './maps.js';
import { cleanName, MAX_FFA_SPAWNS } from './devdata.js';
import { checkPak, PAK_LIMITS } from './mappak.js';
import { spreadSpawns } from './ffaspawn.js';

export const MAX_IMPORTED = 6; // imported maps at once (each can hold a 6 MB model)
export const IMPORT_BODY_MAX = Math.ceil(PAK_LIMITS.bytes * 4 / 3) + 600_000; // base64 pak plus the pieces as text
const CHUNK = PAK_LIMITS.chunk;

const spawnList = (list, size, yaw, cap) => {
  if (!Array.isArray(list)) return undefined;
  const out = [];
  for (const p of list.slice(0, cap)) {
    const x = Number(p && p.x), z = Number(p && p.z);
    if (!Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x) > size || Math.abs(z) > size) continue;
    const o = { x: +x.toFixed(2), z: +z.toFixed(2) };
    if (yaw) { const y = Number(p.yaw); o.yaw = Number.isFinite(y) ? +(((y % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)).toFixed(3) : 0; }
    out.push(o);
  }
  return out.length ? out : undefined;
};
const cleanCredit = (c) => String(c || '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);

/**
 * Check an import request body. Returns { error } or { def (a custom map record without id / model url), pak (Buffer) }.
 * Pieces are text in the saved-map format (maps.js packWalls); every piece goes through cleanWallPiece.
 */
export function cleanImport(b) {
  if (!b || typeof b !== 'object') return { error: 'Nothing to import.' };
  const size = Math.round(Number(b.size));
  if (!(size >= 16 && size <= 100)) return { error: 'The arena size must be 16 to 100 metres from the middle to the edge.' };
  const from = MAPS[b.from] && !MAPS[b.from].custom && !MAPS[b.from].range ? b.from : LEGACY_MAPS[b.from] || 'dust2';
  if (typeof b.walls !== 'string' || b.walls.length > 900_000) return { error: 'The collision pieces are missing or too big.' };
  if (typeof b.pak !== 'string' || b.pak.length > IMPORT_BODY_MAX || !/^[A-Za-z0-9+/]*={0,2}$/.test(b.pak)) return { error: 'The arena model is missing or not valid.' };
  const lines = b.walls.split('\n');
  if (lines.length > MAX_PIECES) return { error: `Too many pieces (${MAX_PIECES} at most).` };
  const walls = [];
  for (const w of unpackWalls(b.walls)) { const c = cleanWallPiece(w, size + 4); if (c.error) return { error: c.error }; walls.push(c.wall); }
  if (!walls.length) return { error: 'The map has no pieces.' };
  const pak = Buffer.from(b.pak, 'base64');
  if (pak.length > PAK_LIMITS.bytes) return { error: `The arena model is ${(pak.length / 1e6).toFixed(1)} MB; the limit is ${PAK_LIMITS.bytes / 1e6} MB.` };
  const chk = checkPak(new Uint8Array(pak.buffer, pak.byteOffset, pak.length), size);
  if (chk.error) return { error: chk.error };
  const ffa = b.ffa === true;
  const def = { name: cleanName(b.name, 'Imported map').slice(0, 28), from, imp: true, size, ffa, walls, ...cleanLook({ ...b, hidden: b.hidden === true, visual: undefined }) };
  const credit = cleanCredit(b.credit); if (credit) def.credit = credit;
  if (typeof b.cap === 'string' && /^#[0-9a-fA-F]{6}$/.test(b.cap)) def.cap = b.cap.toLowerCase();
  if (typeof b.description === 'string' && b.description.trim()) def.description = b.description.trim().slice(0, 80);
  if (ffa) { const f = spawnList(b.ffaSpawns, size, false, MAX_FFA_SPAWNS); if (!f) return { error: 'The map has no spawn points.' }; def.ffaSpawns = spreadSpawns(f); }
  else {
    const t = spawnList(b.spawns, size, true, 8), t2 = spawnList(b.spawns2, size, true, 8);
    if (!t || !t2) return { error: 'A team map needs spawn points for both teams.' };
    def.spawns = t; def.spawns2 = t2;
  }
  return { def, pak, stats: chk };
}

export function createMapStore(store) {
  const metaKey = (mid) => `mappak:${mid}:meta`;
  return {
    /** Keep a pak in chunks under mappak:<mid>:<n>. */
    async savePak(mid, pak) {
      const n = Math.ceil(pak.length / CHUNK);
      for (let i = 0; i < n; i++) await store.set(`mappak:${mid}:${i}`, pak.subarray(i * CHUNK, (i + 1) * CHUNK).toString('base64'));
      await store.set(metaKey(mid), JSON.stringify({ n, bytes: pak.length }));
    },
    async loadPak(mid) {
      const m = JSON.parse((await store.get(metaKey(mid))) || 'null');
      if (!m || !(m.n > 0 && m.n <= 40)) return null;
      const parts = [];
      for (let i = 0; i < m.n; i++) { const s = await store.get(`mappak:${mid}:${i}`); if (!s) return null; parts.push(Buffer.from(s, 'base64')); }
      const out = Buffer.concat(parts);
      return out.length === m.bytes ? out : null;
    },
    async deletePak(mid) {
      let m = null; try { m = JSON.parse((await store.get(metaKey(mid))) || 'null'); } catch { /* none */ }
      for (let i = 0; i < ((m && m.n) || 0); i++) await store.del(`mappak:${mid}:${i}`).catch(() => {});
      await store.del(metaKey(mid)).catch(() => {});
    },
    saveWalls: (id, text) => store.set(`cfg:mapwalls:${id}`, text || ' '),
    loadWalls: async (id) => (await store.get(`cfg:mapwalls:${id}`)) || '',
    deleteWalls: (id) => store.del(`cfg:mapwalls:${id}`).catch(() => {}),
  };
}
export { MAX_CUSTOM_MAPS };
