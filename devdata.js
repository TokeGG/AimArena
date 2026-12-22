// Validation for what devs upload and save in the dev panel: 3D models (.glb), sounds, animation numbers, the models and
// sounds in use, and custom maps. Pure functions so the tests can run them without a server.
// Same limits as MMO Arena where a thing exists in both: a sound up to 1.5 MB (80 files), a model up to 8 MB (40 files), a picture or map texture up to
// 200 KB / 1 MB. `items` is the cap on all uploads together.
export const LIMITS = { modelBytes: 8_000_000, soundBytes: 1_500_000, imageBytes: 200 * 1024, textureBytes: 1_000_000, items: 200, perKind: { model: 40, sound: 80, image: 60, texture: 20 } };
/** The biggest upload body (base64 in JSON) the server reads for a kind. */
export const uploadBodyMax = (kind) => Math.ceil((kind === 'model' ? LIMITS.modelBytes : kind === 'sound' ? LIMITS.soundBytes : kind === 'texture' ? LIMITS.textureBytes : LIMITS.imageBytes) * 4 / 3) + 4096;
// a skill's picture: one dropped in on its own (/uploads/i...) or one from an icon pack (/uploads/pack/<pack>/<name>.webp)
export const UPLOAD_URL = /^\/uploads\/(i[0-9a-f]{10}\.(png|webp|jpg)|pack\/[a-z0-9][a-z0-9-]{1,23}\/[a-z0-9][a-z0-9-]{0,47}\.webp)$/;
import { SOUND_IDS } from './soundcat.js';
export const SOUND_EVENTS = SOUND_IDS;
export const ANIM_KEYS = { stride: [0, 1.4], armSwing: [0, 1], bob: [0, 0.12], gunRaise: [0.4, 1.6], offHand: [0.4, 1.6], lean: [-0.2, 0.4], crouch: [0.5, 1], speed: [0.4, 2.5] };
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

/** A binary glTF file ("glTF" header, version 2, length matching). Returns an error text or '' when fine. */
export function checkModel(buf) {
  if (!buf || buf.length < 20) return 'That file is too small to be a model.';
  if (buf.length > LIMITS.modelBytes) return `Models can be ${(LIMITS.modelBytes / 1e6)} MB at most (this one is ${(buf.length / 1e6).toFixed(1)} MB). Simplify it or shrink its textures.`;
  if (buf.toString('latin1', 0, 4) !== 'glTF') return 'Use a .glb file (binary glTF).';
  if (buf.readUInt32LE(4) !== 2) return 'Only glTF version 2 is supported.';
  if (buf.readUInt32LE(8) !== buf.length) return 'The file is cut off or damaged.';
  return '';
}
/** WAV, MP3 or OGG by their first bytes. Returns { type } or { error }. */
export function checkSound(buf) {
  if (!buf || buf.length < 64) return { error: 'That file is too small to be a sound.' };
  if (buf.length > LIMITS.soundBytes) return { error: `Sounds can be ${Math.round(LIMITS.soundBytes / 1000)} KB at most (this one is ${Math.round(buf.length / 1000)} KB). Trim or compress it.` };
  const h = buf.toString('latin1', 0, 4);
  if (h === 'RIFF' && buf.toString('latin1', 8, 12) === 'WAVE') return { type: 'audio/wav' };
  if (h === 'OggS') return { type: 'audio/ogg' };
  if (h.startsWith('ID3') || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return { type: 'audio/mpeg' };
  return { error: 'Use a .wav, .mp3 or .ogg file.' };
}
/** PNG, WebP or JPEG by their first bytes (skill art). Returns { type, ext } or { error }. */
export function checkImage(buf) {
  if (!buf || buf.length < 24) return { error: 'That file is too small to be a picture.' };
  if (buf.length > LIMITS.imageBytes) return { error: `Pictures can be ${Math.round(LIMITS.imageBytes / 1024)} KB at most (this one is ${Math.round(buf.length / 1024)} KB). Make it smaller (128 x 128 is plenty).` };
  if (buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG' && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) return { type: 'image/png', ext: 'png' };
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { type: 'image/jpeg', ext: 'jpg' };
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return { type: 'image/webp', ext: 'webp' };
  return { error: 'Use a .png, .webp or .jpg picture.' };
}
/** A map texture: a tileable picture for a custom map's floor or walls. PNG, WebP or JPEG by their first bytes, up to 1 MB, 64 to 1024 px each side, a power of two (it repeats). */
export function checkTexture(buf) {
  if (!buf || buf.length < 24) return { error: 'That file is too small to be a picture.' };
  if (buf.length > LIMITS.textureBytes) return { error: `Map textures can be ${Math.round(LIMITS.textureBytes / 1000)} KB at most (this one is ${Math.round(buf.length / 1000)} KB).` };
  let c = null, w = 0, h = 0;
  if (buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG') { c = { type: 'image/png', ext: 'png' }; w = buf.readUInt32BE(16); h = buf.readUInt32BE(20); }
  else if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    c = { type: 'image/jpeg', ext: 'jpg' };
    for (let i = 2; i + 9 < buf.length;) { if (buf[i] !== 0xff) { i++; continue; } const m = buf[i + 1]; if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { h = buf.readUInt16BE(i + 5); w = buf.readUInt16BE(i + 7); break; } i += 2 + buf.readUInt16BE(i + 2); }
  } else if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    c = { type: 'image/webp', ext: 'webp' };
    const k = buf.toString('latin1', 12, 16);
    if (k === 'VP8X') { w = 1 + buf.readUIntLE(24, 3); h = 1 + buf.readUIntLE(27, 3); }
    else if (k === 'VP8L') { const b = buf.readUInt32LE(21); w = 1 + (b & 0x3fff); h = 1 + ((b >> 14) & 0x3fff); }
    else if (k === 'VP8 ') { w = buf.readUInt16LE(26) & 0x3fff; h = buf.readUInt16LE(28) & 0x3fff; }
  }
  if (!c) return { error: 'Use a .png, .webp or .jpg picture.' };
  const pot = (n) => n >= 64 && n <= 1024 && (n & (n - 1)) === 0;
  if (!pot(w) || !pot(h)) return { error: `A map texture must be 64, 128, 256, 512 or 1024 pixels on each side so it tiles (this one is ${w} x ${h}).` };
  return c;
}
export const cleanName = (s, d = 'Untitled') => String(s || d).replace(/[^\w .,'()+-]/g, '').trim().slice(0, 32) || d;

import { cleanRig, FX_INFO, migrateAnim } from './rigfx.js';
import { cleanClipSlots } from './clipdata.js';
import { cleanVfx } from './vfxdata.js';
import { cleanWallPiece, MAX_PIECES, LEGACY_MAPS } from './maps.js';
import { spreadSpawns, SPAWN_MIN_GAP } from './ffaspawn.js';
export function cleanAnim(rawIn) {
  const out = {};
  if (!rawIn || typeof rawIn !== 'object') return out;
  const raw = migrateAnim(rawIn), had = !!rawIn.v2 || !!rawIn.v3, moved = raw !== rawIn && (raw.ready || raw.gunReady || Object.values(raw.looks || {}).some((l) => l && l.ready));
  for (const [k, [lo, hi]] of Object.entries(ANIM_KEYS)) if (raw[k] !== undefined && raw[k] !== null) out[k] = num(raw[k], lo, hi, undefined);
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  // the rigged warrior's numbers: { fx: { running: { lean: 1.2 } } }, each kept inside its bounds (the same ones rigfx.js uses)
  if (raw.fx && typeof raw.fx === 'object') {
    const fx = {};
    for (const [g, info] of Object.entries(FX_BOUNDS)) for (const [k, [lo, hi]] of Object.entries(info)) {
      const v = raw.fx[g] && raw.fx[g][k];
      if (typeof v === 'number' && Number.isFinite(v)) (fx[g] ??= {})[k] = Math.min(hi, Math.max(lo, v));
    }
    if (Object.keys(fx).length) out.fx = fx;
  }
  Object.assign(out, cleanRig(raw));
  { const vf = cleanVfx(raw.vfx); if (Object.keys(vf).length) out.vfx = vf; } // skill visuals: intensity, size and colour per skill (vfxdata.js)
  { const cs = cleanClipSlots(raw.clips); if (Object.keys(cs).length) out.clips = cs; } // which uploaded clip plays in which slot (the server drops slots whose clip is gone)
  if (had || moved) out.v2 = 1;
  if (out.v2 && (raw.v3 || moved || had)) out.v3 = 1; // the skill-ready numbers are their own from here on (see rigfx.js migrateAnim)
  if (raw.looks && typeof raw.looks === 'object') {
    const looks = {};
    for (const id of ['poseidon', 'athena', 'hades', 'artemis']) { const c = cleanRig(raw.looks[id]); if (Object.keys(c).length) looks[id] = c; }
    if (Object.keys(looks).length) out.looks = looks;
  }; // bones, pose and style of the rigged warrior
  return out;
}
export const FX_BOUNDS = Object.fromEntries(Object.entries(FX_INFO).filter(([g]) => g !== 'attack').map(([g, i]) => [g, Object.fromEntries(Object.entries(i.fields).map(([k, f]) => [k, [f.min, f.max]]))]));

/** What is in use: { body, gun, sounds }. Models and sounds must exist in `ids` (Map id -> kind). */
export function cleanActive(raw, ids) {
  const out = { body: null, gun: null, sounds: {} };
  if (!raw || typeof raw !== 'object') return out;
  for (const slot of ['body', 'gun']) {
    const m = raw[slot];
    if (m && typeof m === 'object' && ids.get(String(m.id)) === 'model') {
      out[slot] = { id: String(m.id), scale: num(m.scale, 0.05, 10, 1), x: num(m.x, -3, 3, 0), y: num(m.y, -3, 3, 0), z: num(m.z, -3, 3, 0), yaw: num(m.yaw, -360, 360, 0), pitch: num(m.pitch, -360, 360, 0), roll: num(m.roll, -360, 360, 0) };
    }
  }
  if (raw.sounds && typeof raw.sounds === 'object') {
    for (const ev of SOUND_EVENTS) {
      const s = raw.sounds[ev];
      if (!s || typeof s !== 'object') continue;
      const e = {};
      if (ids.get(String(s.id)) === 'sound') e.id = String(s.id);
      e.vol = num(s.vol, 0, 2, 1); if (s.pitch !== undefined) e.pitch = num(s.pitch, 0.25, 4, 1); if (s.off === true) e.off = true;
      if (e.id || e.off || e.vol !== 1 || (e.pitch !== undefined && e.pitch !== 1)) out.sounds[ev] = e;
    }
  }
  return out;
}

/** A custom map from the editor: its look comes from the built-in map `from`; walls are checked against that map's size. */
export const MAX_FFA_SPAWNS = 40; // free-for-all spawn points on one map
export function cleanCustomMap(raw, MAPS, over = null) { // over: an imported map's own { size, ffa }
  if (!raw || typeof raw !== 'object') return { error: 'Nothing to save.' };
  const from = MAPS[raw.from] ? raw.from : LEGACY_MAPS[raw.from]; // a map that was retired is saved on the one that replaced it
  const base = MAPS[from];
  if (!base || base.custom || base.range) return { error: 'Pick a built-in map to start from.' };
  if (!Array.isArray(raw.walls) || raw.walls.length > MAX_PIECES) return { error: `Too many pieces (${MAX_PIECES} at most).` };
  const bsize = over ? over.size : base.size, bffa = over ? !!over.ffa : base.ffa, lim = bsize + 4, walls = [];
  for (const w of raw.walls) { const c = cleanWallPiece(w, lim); if (c.error) return { error: c.error }; walls.push(c.wall); }
  const out = { from, name: cleanName(raw.name, 'Custom map').slice(0, 28), walls };
  const pts = (list, yaw, cap) => {
    if (!Array.isArray(list)) return undefined;
    const r = [];
    for (const p of list.slice(0, cap)) {
      const x = Number(p && p.x), z = Number(p && p.z);
      if (!Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x) > bsize || Math.abs(z) > bsize) continue;
      const o = { x: +x.toFixed(2), z: +z.toFixed(2) };
      if (yaw) { const y = Number(p.yaw); o.yaw = Number.isFinite(y) ? +(((y % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)).toFixed(3) : 0; }
      r.push(o);
    }
    return r.length ? r : undefined;
  };
  if (bffa) { const f = pts(raw.ffaSpawns, false, MAX_FFA_SPAWNS); if (f) { out.ffaSpawns = spreadSpawns(f); if (out.ffaSpawns.length < f.length) out.spawnNote = `${f.length - out.ffaSpawns.length} spawn point(s) closer than ${SPAWN_MIN_GAP} m to another were dropped.`; } } else { const t = pts(raw.spawns, true, 8); if (t) out.spawns = t; }
  return out;
}
