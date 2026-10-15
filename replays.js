// Replays: when a match ends, the snapshots the server sends to spectators are kept (about 10 per second, the player roster stored once,
// gzip-compressed, at most 1.5 MB) so staff can watch it again in the spectator view. The newest 40 are kept.
// Backends: files in <DATA_DIR>/replays when the data folder is a file store, in memory when it cannot be written, and OFF for Upstash
// (a remote key/value store with small values, not meant for megabytes of replay).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

export const REPLAY_MAX = 40;
export const REPLAY_BYTES = 1.5 * 1024 * 1024;
export const REPLAY_HZ = 10;
const MAX_FRAMES = 18000; // 30 minutes at 10 Hz
// 'lo' = the player's skill bar as "a,b,c" (older replays have none; the learner then skips skill-use rates). It is stored like the others: in the
// roster at first sight and again in the frames that differ from it (a bar that changes at respawn), so thinning frames never loses a change.
const STATIC = ['tm', 'n', 'md', 'lk', 'mh', 'b', 'lo'];
const ID_RE = /^[a-z0-9]{8,24}$/;
export const validReplayId = (id) => ID_RE.test(String(id || ''));

/** Collects one match. push() takes every snapshot the server broadcasts and keeps one in `every`. */
export class ReplayRecorder {
  constructor({ every = 3, mapId = '', mode = '', ranked = false, humans = [] } = {}) {
    this.every = every; this.mapId = mapId; this.mode = mode; this.ranked = ranked; this.humans = humans;
    this.n = 0; this.frames = []; this.roster = {}; this.evAcc = []; this.startedAt = Date.now(); this.full = false;
  }
  /** `loOf(id)` gives a player's current skill bar (array or string), so replays remember loadouts. */
  push(snap, loOf = null) {
    if (this.full) return;
    if (snap.ev && snap.ev.length) this.evAcc.push(...snap.ev);
    if (this.n++ % this.every !== 0) return;
    if (this.frames.length >= MAX_FRAMES) { this.full = true; return; }
    const out = { ...snap, ev: this.evAcc }; this.evAcc = [];
    out.p = snap.p.map((p) => {
      if (loOf) { const lo = loOf(p.id); if (lo) p = { ...p, lo: Array.isArray(lo) ? lo.join(',') : String(lo) }; }
      const r = this.roster[p.id] || (this.roster[p.id] = Object.fromEntries(STATIC.map((k) => [k, p[k]])));
      const q = { ...p };
      for (const k of STATIC) if (q[k] === r[k]) delete q[k];
      return q;
    });
    this.frames.push(JSON.stringify(out));
  }
  get length() { return this.frames.length; }
}

/** Gzip a recorded match into a Buffer under the byte cap (thinning to every 2nd, 3rd ... frame when it is too big). */
export function packReplay(meta, frameStrs, roster, cap = REPLAY_BYTES) {
  let hz = REPLAY_HZ, frames = frameStrs;
  for (let step = 1; step <= 8; step++) {
    const body = `{"meta":${JSON.stringify({ ...meta, hz })},"roster":${JSON.stringify(roster)},"frames":[${frames.join(',')}]}`;
    const gz = zlib.gzipSync(body, { level: 9 });
    if (gz.length <= cap) return gz;
    const k = step + 1; hz = REPLAY_HZ / k; frames = frameStrs.filter((_, i) => i % k === 0);
  }
  // still too big: keep the beginning
  for (let n = frames.length; n > 10; n = Math.floor(n * 0.8)) {
    const gz = zlib.gzipSync(`{"meta":${JSON.stringify({ ...meta, hz, cut: 1 })},"roster":${JSON.stringify(roster)},"frames":[${frames.slice(0, n).join(',')}]}`, { level: 9 });
    if (gz.length <= cap) return gz;
  }
  return null;
}

/** Gunzip a stored replay and put the per-player roster fields back into every frame. */
export function unpackReplay(gz) {
  const j = JSON.parse(zlib.gunzipSync(gz).toString());
  for (const f of j.frames) f.p = f.p.map((p) => ({ ...(j.roster[p.id] || {}), ...p }));
  return { meta: j.meta, frames: j.frames };
}

export function createReplayStore({ kind = 'file', dir = './data', max = REPLAY_MAX, cap = REPLAY_BYTES } = {}) {
  const enabled = kind !== 'upstash';
  let useFiles = enabled && kind === 'file';
  const rdir = path.join(dir, 'replays');
  if (useFiles) { try { fs.mkdirSync(rdir, { recursive: true }); fs.accessSync(rdir, fs.constants.W_OK); } catch { useFiles = false; } }
  const mem = new Map(); // id -> { meta, gz }  (also the cache of metas for the file backend)
  let loaded = !useFiles;
  async function load() {
    if (loaded) return; loaded = true;
    try {
      for (const f of await fsp.readdir(rdir)) {
        const m = /^([a-z0-9]{8,24})\.meta\.json$/.exec(f); if (!m) continue;
        try { mem.set(m[1], { meta: JSON.parse(await fsp.readFile(path.join(rdir, f), 'utf8')), gz: null }); } catch { /* skip damaged */ }
      }
    } catch { /* empty */ }
  }
  const sorted = () => [...mem.values()].map((e) => e.meta).sort((a, b) => b.at - a.at);
  async function drop(id) {
    mem.delete(id);
    if (useFiles) { await fsp.unlink(path.join(rdir, `${id}.json.gz`)).catch(() => {}); await fsp.unlink(path.join(rdir, `${id}.meta.json`)).catch(() => {}); }
  }
  return {
    enabled, backend: !enabled ? 'off' : useFiles ? 'file' : 'memory',
    /** Save one finished match. Returns its meta, or null when it was too big or replays are off. */
    async save(meta, frames, roster) {
      if (!enabled || !frames.length) return null;
      await load();
      const gz = packReplay(meta, frames, roster, cap); if (!gz) return null;
      const id = (Date.now().toString(36) + Math.random().toString(36).slice(2, 8)).slice(0, 20).padEnd(8, '0');
      const m = { ...meta, id, bytes: gz.length, at: meta.at || Date.now() };
      if (useFiles) {
        try { await fsp.writeFile(path.join(rdir, `${id}.json.gz`), gz); await fsp.writeFile(path.join(rdir, `${id}.meta.json`), JSON.stringify(m)); mem.set(id, { meta: m, gz: null }); }
        catch { useFiles = false; mem.set(id, { meta: m, gz }); }
      } else mem.set(id, { meta: m, gz });
      const all = sorted();
      for (const old of all.slice(max)) await drop(old.id);
      return m;
    },
    async list() { await load(); return sorted(); },
    /** The gzip bytes of one replay, or null. */
    async get(id) {
      if (!validReplayId(id)) return null; await load();
      const e = mem.get(id); if (!e) return null;
      if (e.gz) return e.gz;
      try { return await fsp.readFile(path.join(rdir, `${id}.json.gz`)); } catch { mem.delete(id); return null; }
    },
    async remove(id) { if (!validReplayId(id)) return false; await load(); if (!mem.has(id)) return false; await drop(id); return true; },
    /** Delete every replay (returns how many). */
    async prune() { await load(); const ids = [...mem.keys()]; for (const id of ids) await drop(id); return ids.length; },
  };
}
