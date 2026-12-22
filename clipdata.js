// Animation clips, the part that has no three.js in it (the browser and the server both use it): the bones a clip can drive, the slots a clip can be put in
// (idle, walk, run, strafe, jump, hit, death ...), picking a slot from a file name, the compact clip format the browser makes from a Mixamo .fbx or a .glb,
// and the strict checks the server runs on every upload and every slot setting.
//
// A clip file (the JSON the server stores and players download) holds, for every bone it moves, one quaternion per frame at `fps` (usually 30), quantized to
// 16 bits, plus the hips' movement in units of the source's leg length. The quaternions are the bone's turn in the character's own frame, measured from its rest pose
// (not from the file's own axes), so a clip from any rig size or orientation lands on any body that has the same bone names.
export const CLIP_BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulder_l', 'upperarm_l', 'forearm_l', 'hand_l', 'shoulder_r', 'upperarm_r', 'forearm_r', 'hand_r', 'thigh_l', 'shin_l', 'foot_l', 'thigh_r', 'shin_r', 'foot_r', 'toe_l', 'toe_r'];
export const CLIP_LIMITS = { bytes: 4 * 1024 * 1024, srcBytes: 64 * 1024 * 1024, total: 60, frames: 1800, fps: [10, 60], minBones: 6, name: 32 };
export const CLIP_URL = /^\/uploads\/clip\/(c[0-9a-f]{10})\.json(\?.*)?$/;
export const CLIP_ID = /^c[0-9a-f]{10}$/;
export const clipUrl = (id) => `/uploads/clip/${id}.json`;

/** The canonical bone a name from another rig stands for ("mixamorig:LeftUpLeg", "Bip001 R Hand", "upperarm.L" ...), or null. */
export function canonicalOf(raw) {
  let n = String(raw).toLowerCase().replace(/^.*[:|]/, '').replace(/^mixamorig/, '').replace(/^(bip001|bip01|bn_|b_|def-|def_|mch-|mch_|org-)/, '').replace(/[\s.\-]+/g, '_').replace(/^_+|_+$/g, '');
  if (CLIP_BONES.includes(n)) return n;
  const side = /(^|_)(l|left)(_|$)|^left|left$/.test(n) || /^l_/.test(n) ? 'l' : /(^|_)(r|right)(_|$)|^right|right$/.test(n) || /^r_/.test(n) ? 'r' : '';
  n = n.replace(/^(left|right)_?/, '').replace(/_?(left|right)$/, '').replace(/^(l|r)_/, '').replace(/_(l|r)$/, '').replace(/(left|right)/, '');
  const base = n.replace(/_/g, '');
  const pair = (b) => (side ? `${b}_${side}` : null);
  if (/^(hips|pelvis|root|hip)$/.test(base)) return 'hips';
  if (/^(spine|spine0|spine1|spinelower|spinemid|abdomen)$/.test(base)) return 'spine';
  if (/^(spine2|spine3|chest|upperchest|spineupper|torso)$/.test(base)) return 'chest';
  if (/^(neck|neck1)$/.test(base)) return 'neck';
  if (/^(head)$/.test(base)) return 'head';
  if (/^(shoulder|clavicle|collar)$/.test(base)) return pair('shoulder');
  if (/^(arm|upperarm|uparm|armupper|upperarm1)$/.test(base)) return pair('upperarm');
  if (/^(forearm|lowerarm|armlower|elbow)$/.test(base)) return pair('forearm');
  if (/^(hand|wrist)$/.test(base)) return pair('hand');
  if (/^(upleg|upperleg|thigh|legupper)$/.test(base)) return pair('thigh');
  if (/^(leg|lowerleg|calf|shin|leglower|knee)$/.test(base)) return pair('shin');
  if (/^(foot|ankle)$/.test(base)) return pair('foot');
  if (/^(toe|toebase|ball|toes)$/.test(base)) return pair('toe');
  return null;
}
/** The twin of a bone on the other side ('hand_l' -> 'hand_r'), or the bone itself when it is in the middle. */
export const twinOf = (b) => (/_l$/.test(b) ? b.replace(/_l$/, '_r') : /_r$/.test(b) ? b.replace(/_r$/, '_l') : b);

// ------------------------------------------------------------------------------------------------ slots
/** Which bones a mask lets the clip drive; the rest stay procedural (the gun hold, the arms, the aim twist of the spine). */
export const MASKS = {
  all: ['Whole body', CLIP_BONES],
  lower: ['Legs and hips only', ['hips', 'thigh_l', 'shin_l', 'foot_l', 'toe_l', 'thigh_r', 'shin_r', 'foot_r', 'toe_r']],
  upper: ['Upper body only', ['spine', 'chest', 'neck', 'head', 'shoulder_l', 'upperarm_l', 'forearm_l', 'hand_l', 'shoulder_r', 'upperarm_r', 'forearm_r', 'hand_r']],
  nogun: ['Everything but the arms', ['hips', 'spine', 'chest', 'neck', 'head', 'thigh_l', 'shin_l', 'foot_l', 'toe_l', 'thigh_r', 'shin_r', 'foot_r', 'toe_r']],
};
export const MASK_IDS = Object.keys(MASKS);
/**
 * The slots. kind: 'loop' plays while the state lasts, 'once' plays through from its start (and holds its last frame while the state lasts), 'over' is laid over the
 * locomotion for its length (a hit). `speed` is the ground speed (m/s) a looping clip is matched to when it has root motion to measure.
 */
export const SLOTS = [
  { id: 'idle', label: 'Idle', group: 'Standing', kind: 'loop', hint: 'standing still' },
  { id: 'ready_idle', label: 'Skill-ready idle', group: 'Standing', kind: 'loop', hint: 'standing still with a skill ready (both hands on the gun)' },
  { id: 'walk', label: 'Walk', group: 'Moving', kind: 'loop', speed: 3, hint: 'forward at a walking pace' },
  { id: 'run', label: 'Run', group: 'Moving', kind: 'loop', speed: 7, hint: 'forward at a run (also used for a walk when there is no walk clip)' },
  { id: 'backpedal', label: 'Walk backwards', group: 'Moving', kind: 'loop', speed: 3.5, hint: 'backing straight up' },
  { id: 'strafe_l', label: 'Strafe left', group: 'Moving', kind: 'loop', speed: 5, hint: 'sidestepping to the left' },
  { id: 'strafe_r', label: 'Strafe right', group: 'Moving', kind: 'loop', speed: 5, hint: 'sidestepping to the right' },
  { id: 'diag_fl', label: 'Forward-left', group: 'Moving', kind: 'loop', speed: 6, hint: 'running forward and to the left' },
  { id: 'diag_fr', label: 'Forward-right', group: 'Moving', kind: 'loop', speed: 6, hint: 'running forward and to the right' },
  { id: 'diag_bl', label: 'Backward-left', group: 'Moving', kind: 'loop', speed: 4, hint: 'backing up and to the left' },
  { id: 'diag_br', label: 'Backward-right', group: 'Moving', kind: 'loop', speed: 4, hint: 'backing up and to the right' },
  { id: 'turn_l', label: 'Turn left on the spot', group: 'Moving', kind: 'once', hint: 'the aim swings left while standing still' },
  { id: 'turn_r', label: 'Turn right on the spot', group: 'Moving', kind: 'once', hint: 'the aim swings right while standing still' },
  { id: 'crouch_idle', label: 'Crouch idle', group: 'Crouching', kind: 'loop', hint: 'crouched and still' },
  { id: 'crouch_walk', label: 'Crouch walk', group: 'Crouching', kind: 'loop', speed: 2.6, hint: 'crouched and moving (any direction)' },
  { id: 'jump_start', label: 'Jump take-off', group: 'Jumping', kind: 'once', hint: 'the moment of leaving the ground' },
  { id: 'jump_air', label: 'In the air', group: 'Jumping', kind: 'loop', hint: 'while off the ground (a whole jump clip also goes here)' },
  { id: 'jump_land', label: 'Landing', group: 'Jumping', kind: 'once', hint: 'touching the ground again' },
  { id: 'hit_front', label: 'Hit from the front', group: 'Reactions', kind: 'over', hint: 'shot from the front' },
  { id: 'hit_back', label: 'Hit from behind', group: 'Reactions', kind: 'over', hint: 'shot in the back' },
  { id: 'death', label: 'Death', group: 'Reactions', kind: 'once', hint: 'falling down dead' },
];
export const SLOT_IDS = SLOTS.map((s) => s.id);
export const slotInfo = (id) => SLOTS.find((s) => s.id === id) || null;
export const BODY_KEYS = ['zeus', 'poseidon', 'athena', 'hades', 'artemis'];
export const SLOT_DEFAULTS = { mask: 'all', blend: 0.2, weight: 1, speed: 1, mirror: false, match: true, rootMotion: false, bodies: 'all' };
export const SLOT_RANGES = { blend: [0, 1.5], weight: [0, 1], speed: [0.25, 3] };

/** The slot a file name suggests ("Walking Backwards.fbx" -> backpedal, "Left Strafe.fbx" -> strafe_l ...), or '' when it cannot tell. */
export function detectSlot(fileName) {
  const raw = String(fileName || '').toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/([a-z])([A-Z])/g, '$1 $2');
  const s = ' ' + raw.replace(/[^a-z0-9]+/g, ' ') + ' ';
  const has = (...w) => w.some((x) => s.includes(' ' + x));
  const left = has('left', 'l '), right = has('right', 'r '), back = has('back', 'backward', 'backwards', 'reverse'), fwd = has('forward', 'fwd');
  if (has('death', 'dying', 'die ', 'dead', 'killed')) return 'death';
  if (has('land')) return 'jump_land';
  if (has('jump', 'leap', 'fall')) return has('start', 'begin', 'take off', 'takeoff', 'launch') ? 'jump_start' : 'jump_air';
  if (has('hit', 'react', 'damage', 'impact', 'flinch', 'shot ', 'hurt')) return back ? 'hit_back' : 'hit_front';
  if (has('crouch', 'sneak', 'crouched', 'cover')) return has('walk', 'run', 'move', 'strafe', 'sneak') ? 'crouch_walk' : 'crouch_idle';
  if (has('turn')) return right && !left ? 'turn_r' : 'turn_l';
  if (back && (left || right)) return left ? 'diag_bl' : 'diag_br';
  if (fwd && (left || right) && !has('strafe')) return left ? 'diag_fl' : 'diag_fr';
  if (has('strafe', 'sidestep', 'side step', 'side')) return right && !left ? 'strafe_r' : 'strafe_l';
  if (back) return 'backpedal';
  if (has('ready', 'aim', 'guard', 'combat', 'firing', 'rifle idle', 'pistol idle')) return 'ready_idle';
  if (has('run', 'sprint', 'jog')) return 'run';
  if (has('walk', 'march', 'stroll')) return 'walk';
  if (has('idle', 'stand', 'breath', 'rest', 'wait')) return 'idle';
  return '';
}

// ------------------------------------------------------------------------------------------------ bytes
const hasBuffer = typeof Buffer !== 'undefined';
export function bytesToB64(u8) {
  if (hasBuffer) return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64');
  let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
export function b64ToBytes(b64) {
  if (hasBuffer) { const b = Buffer.from(b64, 'base64'); return new Uint8Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }
  const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u;
}
const toI16 = (arr, scale) => { const o = new Int16Array(arr.length); for (let i = 0; i < arr.length; i++) o[i] = Math.max(-32767, Math.min(32767, Math.round((arr[i] / scale) * 32767))); return o; };
/** Quaternions (4 per frame, any numbers) to 16-bit text. The first frame's sign is kept and every next frame is flipped to the same side so a blend never takes the long way round. */
export function packQuats(q) {
  const f = new Float32Array(q.length);
  for (let i = 0; i < q.length; i += 4) {
    let [x, y, z, w] = [q[i], q[i + 1], q[i + 2], q[i + 3]];
    const n = Math.hypot(x, y, z, w) || 1; x /= n; y /= n; z /= n; w /= n;
    if (i >= 4 && x * f[i - 4] + y * f[i - 3] + z * f[i - 2] + w * f[i - 1] < 0) { x = -x; y = -y; z = -z; w = -w; }
    f[i] = x; f[i + 1] = y; f[i + 2] = z; f[i + 3] = w;
  }
  const i16 = toI16(f, 1);
  return bytesToB64(new Uint8Array(i16.buffer, i16.byteOffset, i16.byteLength));
}
export function unpackQuats(b64, frames) {
  const u = b64ToBytes(b64), i16 = new Int16Array(u.buffer, u.byteOffset, Math.floor(u.byteLength / 2)), out = new Float32Array(frames * 4);
  for (let i = 0; i < frames; i++) {
    const x = i16[i * 4] / 32767, y = i16[i * 4 + 1] / 32767, z = i16[i * 4 + 2] / 32767, w = i16[i * 4 + 3] / 32767, n = Math.hypot(x, y, z, w) || 1;
    out[i * 4] = x / n; out[i * 4 + 1] = y / n; out[i * 4 + 2] = z / n; out[i * 4 + 3] = w / n;
  }
  return out;
}
/** Hips movement (3 per frame, in leg lengths): scale = the biggest value, stored as 16-bit. */
export function packVec3(v) {
  let mx = 1e-6; for (let i = 0; i < v.length; i++) mx = Math.max(mx, Math.abs(v[i]));
  const i16 = toI16(v, mx);
  return { scale: Math.round(mx * 1e5) / 1e5, data: bytesToB64(new Uint8Array(i16.buffer, i16.byteOffset, i16.byteLength)) };
}
export function unpackVec3(b64, scale, frames) {
  const u = b64ToBytes(b64), i16 = new Int16Array(u.buffer, u.byteOffset, Math.floor(u.byteLength / 2)), out = new Float32Array(frames * 3);
  for (let i = 0; i < frames * 3; i++) out[i] = (i16[i] / 32767) * scale;
  return out;
}

// ------------------------------------------------------------------------------------------------ the file checks
const B64 = /^[A-Za-z0-9+/]*={0,2}$/;
export const cleanClipName = (s, d = 'Clip') => String(s || d).replace(/[^\w .,'()+-]/g, '').trim().slice(0, CLIP_LIMITS.name) || d;
/** The file a clip came from, by its first bytes: a binary glTF ('glTF') or a binary FBX ('Kaydara FBX Binary'). Returns '' when fine, else the reason. Text FBX is refused (it can carry anything). */
export function checkSourceHead(head) {
  const b = head && typeof head.length === 'number' ? head : null;
  if (!b || b.length < 20) return 'That file is too small to be an animation.';
  const str = (from, to) => { let r = ''; for (let i = from; i < to; i++) r += String.fromCharCode(b[i]); return r; };
  if (str(0, 4) === 'glTF') return (b[4] | (b[5] << 8) | (b[6] << 16)) === 2 ? '' : 'Only glTF version 2 is supported.';
  if (str(0, 18) === 'Kaydara FBX Binary') return '';
  return 'Use a binary .fbx (Kaydara FBX Binary) or a .glb file with a skeleton and an animation.';
}
/** The name's extension must agree with the contents: a .fbx that is really a glb, or any script, is turned away. */
export function checkSourceName(name) {
  return /^[^\\/\0]{1,120}\.(fbx|glb)$/i.test(String(name || '')) ? '' : 'Only .fbx and .glb animation files.';
}
const finite = (n) => typeof n === 'number' && Number.isFinite(n);
/**
 * A clip as the browser made it, checked down to every byte. Returns { clip } with a rebuilt copy holding only known fields, or { error }.
 * Nothing but numbers and base64 ever reaches a player: unknown keys, odd bone names, wrong lengths, NaN and long text are all refused.
 */
export function validateClip(raw) {
  const bad = (m) => ({ error: m });
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return bad('That is not a clip.');
  if (raw.v !== 1) return bad('Unknown clip version.');
  const fps = Number(raw.fps), frames = Number(raw.frames);
  if (!finite(fps) || fps < CLIP_LIMITS.fps[0] || fps > CLIP_LIMITS.fps[1]) return bad('The clip\'s frame rate is out of range.');
  if (!Number.isInteger(frames) || frames < 2 || frames > CLIP_LIMITS.frames) return bad(`A clip has 2 to ${CLIP_LIMITS.frames} frames (this one has ${raw.frames}).`);
  if (!raw.bones || typeof raw.bones !== 'object' || Array.isArray(raw.bones)) return bad('The clip has no bones.');
  const bones = {};
  for (const [name, data] of Object.entries(raw.bones)) {
    if (!CLIP_BONES.includes(name)) return bad(`"${String(name).slice(0, 24)}" is not a bone this game knows.`);
    if (typeof data !== 'string' || !B64.test(data)) return bad(`The motion of ${name} is not valid.`);
    if (data.length !== Math.ceil((frames * 8) / 3) * 4) return bad(`The motion of ${name} does not have ${frames} frames.`);
    const q = unpackQuats(data, frames); for (let i = 0; i < q.length; i++) if (!finite(q[i])) return bad(`The motion of ${name} has bad numbers.`);
    bones[name] = data;
  }
  if (Object.keys(bones).length < CLIP_LIMITS.minBones) return bad(`Only ${Object.keys(bones).length} bones matched; a clip needs at least ${CLIP_LIMITS.minBones} (hips, spine, arms, legs ...).`);
  const out = { v: 1, name: cleanClipName(raw.name), fps: Math.round(fps * 100) / 100, frames, loop: !!raw.loop, bones };
  const rs = Number(raw.rootSpeed ?? 0); out.rootSpeed = finite(rs) ? Math.max(0, Math.min(30, Math.round(rs * 1000) / 1000)) : 0;
  const ll = Number(raw.legLen ?? 1); out.legLen = finite(ll) ? Math.max(0.05, Math.min(100, ll)) : 1;
  const seam = Number(raw.seam ?? 0); out.seam = finite(seam) ? Math.max(0, Math.min(60, Math.floor(seam))) : 0;
  if (raw.hips !== undefined && raw.hips !== null) {
    const h = raw.hips;
    if (typeof h !== 'object' || !finite(h.scale) || h.scale < 0 || h.scale > 50 || typeof h.data !== 'string' || !B64.test(h.data) || h.data.length !== Math.ceil((frames * 6) / 3) * 4) return bad('The hips movement is not valid.');
    const v = unpackVec3(h.data, h.scale, frames); for (let i = 0; i < v.length; i++) if (!finite(v[i])) return bad('The hips movement has bad numbers.');
    out.hips = { scale: h.scale, data: h.data };
  }
  return { clip: out };
}
/** The list-row facts about a valid clip. */
export const clipFacts = (c) => ({ frames: c.frames, fps: c.fps, dur: Math.round((c.frames / c.fps) * 100) / 100, loop: c.loop, rootSpeed: c.rootSpeed, bones: Object.keys(c.bones).length });

/**
 * The slot settings a dev saved ({ idle: { id, mask, blend, weight, speed, mirror, match, rootMotion, bodies }, ... }), kept inside their bounds. `ids` (a Set of the clips that exist) drops
 * a slot whose clip is gone; null skips that check (the shape only).
 */
export function cleanClipSlots(raw, ids = null) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const sl of SLOT_IDS) {
    const s = raw[sl]; if (!s || typeof s !== 'object') continue;
    const id = String(s.id || ''); if (!CLIP_ID.test(id) || (ids && !ids.has(id))) continue;
    const n = (v, [lo, hi], d) => { const x = Number(v); return finite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
    const o = { id };
    if (MASK_IDS.includes(s.mask) && s.mask !== SLOT_DEFAULTS.mask) o.mask = s.mask;
    const bl = n(s.blend, SLOT_RANGES.blend, SLOT_DEFAULTS.blend); if (bl !== SLOT_DEFAULTS.blend) o.blend = Math.round(bl * 100) / 100;
    const w = n(s.weight, SLOT_RANGES.weight, 1); if (w !== 1) o.weight = Math.round(w * 100) / 100;
    const sp = n(s.speed, SLOT_RANGES.speed, 1); if (sp !== 1) o.speed = Math.round(sp * 100) / 100;
    if (s.mirror === true) o.mirror = true;
    if (s.match === false) o.match = false;
    if (s.rootMotion === true) o.rootMotion = true;
    if (Array.isArray(s.bodies)) { const b = [...new Set(s.bodies.filter((x) => BODY_KEYS.includes(x)))]; if (b.length && b.length < BODY_KEYS.length) o.bodies = b; }
    out[sl] = o;
  }
  return out;
}
/** A slot's full settings (defaults filled in). */
export const slotCfg = (s) => ({ ...SLOT_DEFAULTS, ...(s || {}) });
/** The clip ids the slots use (what a player's browser needs to download). */
export const clipIdsInUse = (slots) => [...new Set(Object.values(slots || {}).map((s) => s && s.id).filter((x) => CLIP_ID.test(x || '')))];
