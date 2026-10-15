// Editing helpers for the Models and Animations pages: undo / redo history, the change list (what differs from the saved numbers, each with a revert),
// copy / paste / mirror / "apply to all bodies", and the check of an uploaded rigged model. Plain data in, plain data out (no 3D here).
import { BONE_GROUPS, BONE_LABEL, BONE_FIELDS, POSE_FIELDS, STYLE_FIELDS, HOLD_FIELDS, GUN_FIELDS, GRIP_FIELDS, HAND_FIELDS, FX_INFO, IK_FIELDS, FOOT_FIELDS, FINGER_FIELDS, KIN_FIELDS } from './rigfx.js';
import { unpackModel } from './modelpack.js';
import { slotInfo } from './clipdata.js';

export const BODY_IDS = ['urban', 'tactical', 'raider', 'shadow'];
export const BODY_NAMES = { urban: 'Urban Enforcer', tactical: 'Tactical Enforcer', raider: 'Raider', shadow: 'Shadow Attacker' };
/** What each section of a body's numbers is called (the pistol and animation numbers are shared by all bodies). */
export const SECTION_NAMES = { bones: 'Body parts', pose: 'Pose', style: 'Style', hold: 'Gun hold', grip: 'Grip offset', ik: 'Hand and foot targets (IK)', fingers: 'Fingers', kin: 'Kinetic options', ready: 'Skill-ready body parts, grip, targets and fingers' };
export const STATES = [['rest', 'One-handed hold'], ['ready', 'Skill ready (two hands)']];
export const SECTIONS = Object.keys(SECTION_NAMES);
const BONES = BONE_GROUPS.flatMap(([, l]) => l);

/** Remove the empty objects the editing screens leave behind when they only look at a number (they would count as changes). */
export function pruneEmpty(o) { if (!o || typeof o !== 'object') return; for (const k of Object.keys(o)) { const v = o[k]; if (v && typeof v === 'object') { pruneEmpty(v); if (!Object.keys(v).length) delete o[k]; } } }
export const clone = (o) => JSON.parse(JSON.stringify(o ?? {}));
/** This body's own numbers inside the draft: the first body is the draft itself, the others sit under `looks`. */
export const bodyStore = (anim, id) => (id === 'urban' ? anim : ((anim.looks ||= {})[id] ||= {}));
/** An object that always reads and writes the current numbers of one body, even after undo, a revert or a reset replaced the objects inside the draft. */
export const liveStore = (get) => new Proxy({}, { get: (_, k) => get()[k], set: (_, k, v) => { get()[k] = v; return true; }, deleteProperty: (_, k) => { delete get()[k]; return true; }, has: (_, k) => k in get(), ownKeys: () => Reflect.ownKeys(get()), getOwnPropertyDescriptor: (_, k) => (k in get() ? { value: get()[k], enumerable: true, configurable: true, writable: true } : undefined) });
/** Replace what is inside `target` with a copy of `src`, keeping `target` itself (other code holds it). */
export function replaceIn(target, src) { for (const k of Object.keys(target)) delete target[k]; Object.assign(target, clone(src)); return target; }

// ------------------------------------------------------------------ undo / redo
export function makeHistory(anim, max = 120) {
  const h = { stack: [{ label: 'Start', json: JSON.stringify(anim) }], at: 0, listeners: [] };
  const fire = () => h.listeners.forEach((f) => f());
  h.commit = (label) => {
    const json = JSON.stringify(anim); if (json === h.stack[h.at].json) return false;
    h.stack.length = h.at + 1; h.stack.push({ label, json }); if (h.stack.length > max) h.stack.shift(); h.at = h.stack.length - 1; fire(); return true;
  };
  h.canUndo = () => h.at > 0; h.canRedo = () => h.at < h.stack.length - 1;
  const go = (i) => { h.at = i; replaceIn(anim, JSON.parse(h.stack[i].json)); fire(); };
  h.undo = () => { if (h.canUndo()) { go(h.at - 1); return true; } return false; };
  h.redo = () => { if (h.canRedo()) { go(h.at + 1); return true; } return false; };
  h.reset = () => { h.stack = [{ label: 'Start', json: JSON.stringify(anim) }]; h.at = 0; fire(); };
  h.label = () => h.stack[h.at].label;
  return h;
}

// ------------------------------------------------------------------ the change list
const leafPaths = (o, p = [], out = {}) => {
  if (o && typeof o === 'object' && !Array.isArray(o)) { for (const [k, v] of Object.entries(o)) leafPaths(v, [...p, k], out); } else if (o !== undefined) out[JSON.stringify(p)] = o;
  return out;
};
/** A readable name for a path inside the draft's numbers: ['looks','raider','bones','head','rx'] → { who, what }. */
export function describe(path) {
  let p = [...path], who = BODY_NAMES.urban, st = '';
  if (p[0] === 'looks') { who = BODY_NAMES[p[1]] || p[1]; p = p.slice(2); }
  { const hm = /^hand([RL])(Ready)?$/.exec(p[0] || ''); if (hm) return { who: hm[1] === 'R' ? 'Right hand (first person)' : 'Left hand (first person)', what: (HAND_FIELDS[p[1]] || [p[1]])[0] + (hm[2] ? ' (skill ready)' : '') }; }
  if (p[0] === 'ready') { p = p.slice(1); st = ' (skill ready)'; }
  if (p[0] === 'gunReady') { p = ['gun', ...p.slice(1)]; st = ' (skill ready)'; }
  const d = describe0(p, who); d.what += st; return d;
}
function describe0(p, who) {
  const [sec, a, b] = p;
  if (sec === 'ik') { const hand = { r: 'Right hand', l: 'Left hand', fr: 'Right foot', fl: 'Left foot' }[a] || a; return { who, what: `${hand} target: ${((IK_FIELDS[b] || FOOT_FIELDS[b]) || [b])[0]}` }; }
  if (sec === 'fingers') return { who, what: `${a === 'r' ? 'Right' : 'Left'} hand: ${(FINGER_FIELDS[b] || [b])[0]}` };
  if (sec === 'kin') return { who, what: `Kinetic: ${(KIN_FIELDS[a] || [a])[0]}` };
  if (sec === 'bones') return { who, what: `${BONE_LABEL[a] || a}: ${(BONE_FIELDS[b] || [b])[0]}` };
  if (sec === 'pose') return { who, what: `Pose: ${(POSE_FIELDS[a] || [a])[0]}` };
  if (sec === 'style') return { who, what: `Style: ${(STYLE_FIELDS[a] || [a])[0]}` };
  if (sec === 'hold') return { who, what: `Gun hold: ${(HOLD_FIELDS[a] || [a])[0]}` };
  if (sec === 'grip') return { who, what: `Grip: ${(GRIP_FIELDS[a] || [a])[0]}` };
  if (sec === 'gun') return { who: 'Pistol', what: (GUN_FIELDS[a] || [a])[0] };
  if (sec === 'clips') return { who: 'Clips', what: `${(slotInfo(a) || { label: a }).label}: ${b}` };
  if (sec === 'fx') return { who: 'Animations', what: `${(FX_INFO[a] || { title: a }).title}: ${((FX_INFO[a] || { fields: {} }).fields[b] || { label: b }).label}` };
  return { who: 'Other', what: p.join(' / ') };
}
const fmt = (v) => (typeof v === 'number' ? String(Math.round(v * 1000) / 1000) : v === undefined ? 'default' : String(v));
/** Every number that differs from `saved`: [{ path, who, what, from, to, revert() }]. `anim` is the draft. */
export function changeList(saved, anim) {
  const a = leafPaths(saved), b = leafPaths(anim), out = [];
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (a[key] === b[key]) continue;
    const path = JSON.parse(key), d = describe(path);
    out.push({ path, ...d, from: fmt(a[key]), to: fmt(b[key]), revert() { setPath(anim, path, a[key]); } });
  }
  return out;
}
export function setPath(root, path, v) {
  let o = root; const trail = [];
  for (let i = 0; i < path.length - 1; i++) { trail.push([o, path[i]]); o = o[path[i]] ??= {}; }
  if (v === undefined) delete o[path[path.length - 1]]; else o[path[path.length - 1]] = v;
  for (let i = trail.length - 1; i >= 0; i--) { const [par, k] = trail[i]; if (par[k] && typeof par[k] === 'object' && !Object.keys(par[k]).length) delete par[k]; else break; }
}

// ------------------------------------------------------------------ copy / paste / mirror
/** Copy the chosen sections of one body's numbers. */
export function copyBody(anim, id, sections = SECTIONS) { const s = bodyStore(anim, id), out = {}; for (const k of sections) if (s[k]) out[k] = clone(s[k]); return out; }
/** Paste what copyBody made onto a body (the chosen sections are replaced; the others stay). */
export function pasteBody(anim, id, clip, sections = SECTIONS) { const s = bodyStore(anim, id); for (const k of sections) { if (clip[k]) s[k] = clone(clip[k]); else delete s[k]; } return s; }
/** The same limb on the other side: `upperarm_l` → `upperarm_r`. */
export const otherSide = (bone) => (/_l$/.test(bone) ? bone.replace(/_l$/, '_r') : /_r$/.test(bone) ? bone.replace(/_r$/, '_l') : null);
/** Copy one part's numbers onto its twin on the other side, mirrored (turn, tilt, twist and sideways move change sign). */
export function mirrorPart(anim, id, bone) {
  const twin = otherSide(bone), s = bodyStore(anim, id); if (!twin || !s.bones?.[bone]) return false;
  const v = { ...s.bones[bone] }; for (const k of ['ry', 'rz', 'tw', 'px']) if (v[k] !== undefined) v[k] = -v[k];
  (s.bones ||= {})[twin] = v; return true;
}
/** Give the other hand this hand's finger numbers, in both holds. */
export function mirrorFingers(anim, id, from = 'r') { const s = bodyStore(anim, id), to = from === 'r' ? 'l' : 'r'; let n = 0; for (const st of [s, s.ready]) if (st && st.fingers && st.fingers[from]) { st.fingers[to] = clone(st.fingers[from]); n++; } return n; }
/** Mirror every limb pair: left → right (or right → left). */
export function mirrorAll(anim, id, from = 'l') {
  const s = bodyStore(anim, id); let n = 0;
  for (const b of Object.keys(s.bones || {})) if (b.endsWith('_' + from) && mirrorPart(anim, id, b)) n++;
  return n;
}
/** Put the chosen sections of one body onto all the others. */
export function applyToAll(anim, fromId, sections = SECTIONS) { const clip = copyBody(anim, fromId, sections); for (const id of BODY_IDS) if (id !== fromId) pasteBody(anim, id, clip, sections); }
export function resetBody(anim, id, sections = SECTIONS) {
  if (sections.includes('grip')) resetPistol(anim); // the pistol's own placement goes with the grip
  const s = id === 'urban' ? anim : (anim.looks || {})[id];
  if (s) for (const k of sections) delete s[k];
  if (id !== 'urban' && anim.looks) { if (anim.looks[id] && !Object.keys(anim.looks[id]).length) delete anim.looks[id]; if (!Object.keys(anim.looks).length) delete anim.looks; }
}
/** Clear the pistol's placement in the hand: its own numbers and every body's grip offset (the first-person numbers and the flash point stay). */
export function resetPistol(anim) {
  for (const n of ['gun', 'gunReady']) if (anim[n]) { for (const k of Object.keys(anim[n])) if (k[0] !== 'f' && k[0] !== 'v') delete anim[n][k]; if (!Object.keys(anim[n]).length) delete anim[n]; }
  for (const id of BODY_IDS) { const s = id === 'urban' ? anim : (anim.looks || {})[id]; if (s) { delete s.grip; if (s.ready) delete s.ready.grip; } }
  pruneEmpty(anim);
}
export function resetAll(anim) { for (const id of BODY_IDS) resetBody(anim, id); delete anim.gun; delete anim.gunReady; for (const h of ['handR', 'handL', 'handRReady', 'handLReady']) delete anim[h]; }
/** Copy one state's body-part and grip numbers (this body) and the pistol's numbers onto the other state: only when asked for. */
export function copyState(anim, id, from, to) {
  const s = bodyStore(anim, id), src = from === 'ready' ? s.ready || {} : s, dst = to === 'ready' ? (s.ready ||= {}) : s;
  for (const k of ['bones', 'grip', 'ik', 'fingers']) { if (src[k]) dst[k] = clone(src[k]); else delete dst[k]; }
  const g = from === 'ready' ? 'gunReady' : 'gun', h = to === 'ready' ? 'gunReady' : 'gun';
  if (anim[g]) anim[h] = clone(anim[g]); else delete anim[h];
}
export const bodyEdited = (anim, id) => { const s = id === 'urban' ? anim : (anim.looks || {})[id]; return !!s && SECTIONS.some((k) => s[k] && Object.keys(s[k]).length); };

// ------------------------------------------------------------------ checking an uploaded model
/** Reads a .glb or .pak the way the game would and reports what it is: a rigged soldier with the standard skeleton (every bone the animator drives), or a plain static model. */
export function inspectModel(buf) {
  let b = buf;
  try { if (new Uint8Array(b, 0, 4).join() !== '103,108,84,70') b = unpackModel(buf); } catch { return { ok: false, error: 'That file is not a .glb or a .pak made for the game.' }; }
  const u8 = new Uint8Array(b), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67) return { ok: false, error: 'That is not a binary glTF (.glb) file.' };
  const jl = dv.getUint32(12, true); let json;
  try { json = JSON.parse(new TextDecoder().decode(u8.subarray(20, 20 + jl))); } catch { return { ok: false, error: 'The model description inside is damaged.' }; }
  const names = new Set((json.nodes || []).map((n) => n.name));
  const missing = BONES.filter((n) => !names.has(n));
  let tris = 0, min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const m of json.meshes || []) for (const p of m.primitives || []) {
    const idx = json.accessors?.[p.indices]; if (idx) tris += idx.count / 3;
    const pos = json.accessors?.[p.attributes?.POSITION]; if (pos?.min && pos?.max) for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], pos.min[i]); max[i] = Math.max(max[i], pos.max[i]); }
  }
  const skinned = (json.skins || []).length > 0;
  const size = Number.isFinite(min[0]) ? max.map((v, i) => +(v - min[i]).toFixed(2)) : null;
  const rigged = skinned && !missing.length;
  return { ok: true, glb: u8, rigged, skinned, missing, bones: BONES.length - missing.length, of: BONES.length, tris: Math.round(tris), size, materials: (json.materials || []).length, textures: (json.textures || []).length, animations: (json.animations || []).length, hasRigMeta: JSON.stringify(json.nodes || []).includes('"rig"') };
}
