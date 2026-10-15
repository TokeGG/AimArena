// Playing clips on the soldiers: which slot a body's state calls for, which clip is in it, the blend between slots and with the procedural motion (rigpose.js), per bone mask.
// The state comes from the very numbers poseKnight already works out from the snapshot (speed along and across the facing, crouch, height off the floor, the aim's turn, a hit, death), so
// nothing new crosses the network. A slot with no clip (or a clip that is loading, failed, or not for this body) is skipped and the procedural motion plays: clips are an optional override.
import * as THREE from 'three';
import { RIG_BONES } from './rigpose.js';
import { ClipRig, compileClip } from './clipretarget.js';
import { MASKS, SLOTS, slotCfg, slotInfo, validateClip, clipUrl, clipIdsInUse, cleanClipSlots } from './clipdata.js';

// ------------------------------------------------------------------------------------------------ what is configured and loaded
const slotsNow = { slots: {} };
const store = new Map(); // id -> { json, status: 'loading' | 'ok' | 'failed', comp: Map }
/** Replace the slot settings (from the saved animation numbers). */
export function setClipSlots(raw) { slotsNow.slots = cleanClipSlots(raw); for (const id of clipIdsInUse(slotsNow.slots)) loadClip(id); }
export const getClipSlots = () => slotsNow.slots;
export const clipsActive = () => Object.keys(slotsNow.slots).length > 0;
/** Put a clip in the store by hand (the editor's just-converted files, tests). */
export function putClip(id, json) { const r = validateClip(json); if (r.error) throw new Error(r.error); store.set(id, { json: r.clip, status: 'ok', comp: new Map() }); return r.clip; }
export const clipStatus = (id) => (store.get(id) || {}).status || 'none';
/** Download a clip once; players only ever fetch the ones a slot uses. */
export function loadClip(id, fetchFn = (typeof fetch === 'function' ? fetch : null)) {
  if (store.has(id) || !fetchFn) return;
  const e = { json: null, status: 'loading', comp: new Map() }; store.set(id, e);
  Promise.resolve(fetchFn(clipUrl(id))).then((r) => (r.ok ? r.json() : Promise.reject(new Error('missing')))).then((j) => { const v = validateClip(j); if (v.error) throw new Error(v.error); e.json = v.clip; e.status = 'ok'; }).catch(() => { e.status = 'failed'; });
}
export function forgetClips() { store.clear(); }
function compiled(id, loop) {
  const e = store.get(id); if (!e || e.status !== 'ok') return null;
  const k = loop ? 1 : 0; let c = e.comp.get(k); if (!c) { c = compileClip(e.json, loop && true); e.comp.set(k, c); } return c;
}

// ------------------------------------------------------------------------------------------------ which slot
export const WALK_RUN_SPEED = 4.5, MOVING = 0.6, TURN_RATE = 1.5;
/**
 * The slots a state asks for, best first (the first one that has a clip plays). st: { vf, vs, spd, crouch, air, ready, yawRate, dead }. Pure, so a test can read it.
 * Directions are against the way the body faces: vf forward, vs to the left.
 */
export function slotWish(st) {
  if (st.dead) return ['death'];
  if (st.air > 0.04) return ['jump_air'];
  const moving = st.spd > MOVING;
  if (st.crouch) return moving ? ['crouch_walk'] : ['crouch_idle', 'idle'];
  if (!moving) {
    if (Math.abs(st.yawRate || 0) > TURN_RATE) return [st.yawRate > 0 ? 'turn_l' : 'turn_r', st.ready ? 'ready_idle' : 'idle', 'idle'];
    return st.ready ? ['ready_idle', 'idle'] : ['idle'];
  }
  const a = Math.atan2(st.vs, st.vf) * 180 / Math.PI, ab = Math.abs(a), left = a > 0;
  const fwd = st.spd > WALK_RUN_SPEED ? ['run', 'walk'] : ['walk', 'run'];
  if (ab < 22.5) return fwd;
  if (ab < 67.5) return [left ? 'diag_fl' : 'diag_fr', ...fwd];
  if (ab < 112.5) return [left ? 'strafe_l' : 'strafe_r'];
  if (ab < 157.5) return [left ? 'diag_bl' : 'diag_br', 'backpedal'];
  return ['backpedal'];
}

const smooth = (x) => { const k = Math.max(0, Math.min(1, x)); return k * k * (3 - 2 * k); };
const maskIdx = {}; // mask id -> boolean per animator bone
for (const [id, [, list]] of Object.entries(MASKS)) maskIdx[id] = RIG_BONES.map((n) => list.includes(n));

/** One body's clip player. Built by poseKnight the first time clips are on. */
export class ClipLayer {
  constructor(anim, bodyKey = 'urban', unit = 1) {
    this.anim = anim; this.body = bodyKey; this.unit = unit;
    this.rig = new ClipRig(anim).setNames(RIG_BONES);
    this.tracks = []; this.over = null; this.lock = null; this.wasAir = false; this.clock = 0;
    this.force = null; // { slot, t0 }: the editor's preview plays this slot whatever the body is doing
    this.shown = ''; // the slot playing now (for the editor and tests)
  }
  usable(slot) {
    const c = slotsNow.slots[slot]; if (!c) return null;
    if (!this.force && c.bodies && !c.bodies.includes(this.body)) return null;
    const info = slotInfo(slot); const cc = compiled(c.id, info.kind === 'loop'); return cc ? { cfg: slotCfg(c), clip: cc, info } : null;
  }
  /** Decide the slot for this frame and move the tracks. st: see slotWish, plus launch (just left the ground), landK, time, hurtAge (-1 = none) and hurtFrom (1 front, -1 behind). */
  update(st, dt) {
    this.clock += dt;
    let pick = null;
    if (this.force) pick = this.usable(this.force.slot) && this.force.slot;
    else {
      if (this.lock && this.clock >= this.lock.until) this.lock = null;
      const airNow = st.air > 0.04 && !st.dead;
      if (!st.dead && airNow && !this.wasAir) { const u = this.usable('jump_start'); if (u) this.lock = { slot: 'jump_start', until: this.clock + u.clip.dur / Math.max(0.3, u.cfg.speed) }; }
      if (!st.dead && !airNow && this.wasAir) { const u = this.usable('jump_land'); if (u) this.lock = { slot: 'jump_land', until: this.clock + u.clip.dur / Math.max(0.3, u.cfg.speed) }; }
      this.wasAir = airNow;
      if (this.lock) pick = this.lock.slot;
      else for (const s of slotWish(st)) if (this.usable(s)) { pick = s; break; }
    }
    const top = this.tracks[this.tracks.length - 1];
    if (pick && (!top || top.slot !== pick || top.target === 0)) {
      const u = this.usable(pick), blend = this.tracks.length || this.shown ? u.cfg.blend : u.cfg.blend;
      this.tracks.push({ slot: pick, u, t: this.force ? Math.max(0, this.clock - this.force.t0) : 0, w: blend <= 0 ? 1 : 0, target: 1, blend });
      for (const t of this.tracks) if (t !== this.tracks[this.tracks.length - 1]) { t.target = 0; t.fade = Math.max(0.001, blend); }
    } else if (!pick && top && top.target !== 0) for (const t of this.tracks) { t.target = 0; t.fade = Math.max(0.001, t.u.cfg.blend || 0.001); }
    this.shown = pick || '';
    const spd = st.spd || 0, legW = Math.max(0.05, this.rig.legLen * this.unit);
    for (const t of this.tracks) {
      const u = this.usable(t.slot) || t.u; t.u = u;
      const m = u.cfg.match && u.clip.rootSpeed > 0.05 && u.info.kind === 'loop' ? Math.max(0.5, Math.min(1.8, spd / (u.clip.rootSpeed * legW))) : 1;
      t.t += dt * u.cfg.speed * m;
      const step = dt / Math.max(0.001, t.target ? t.blend : t.fade || t.blend);
      t.w = t.target ? Math.min(1, t.w + (t.blend <= 0 ? 1 : step)) : Math.max(0, t.w - step);
    }
    this.tracks = this.tracks.filter((t) => t.w > 0 || t.target);
    // when the newest has fully arrived, the older ones are no longer needed
    const n = this.tracks.length; if (n > 1 && this.tracks[n - 1].w >= 1) this.tracks.splice(0, n - 1);
    // a hit lays its clip over the locomotion for its length
    this.over = null;
    if (!this.force && st.hurtAge !== undefined && st.hurtAge >= 0 && !st.dead) {
      const slot = st.hurtFrom < 0 ? 'hit_back' : 'hit_front', u = this.usable(slot) || this.usable(slot === 'hit_back' ? 'hit_front' : 'hit_back');
      if (u) { const d = u.clip.dur / u.cfg.speed; if (st.hurtAge < d) this.over = { u, t: st.hurtAge * u.cfg.speed, w: Math.min(1, st.hurtAge / Math.max(0.03, u.cfg.blend * 0.4)) * (1 - smooth((st.hurtAge - (d - 0.2)) / 0.2)) }; }
    }
  }
  /** Lay the clips over the bones the animator just wrote. */
  apply() {
    const an = this.anim, rig = this.rig;
    const lay = (u, t, w) => {
      if (w <= 0.001) return;
      rig.pose(u.clip, t, { mirror: u.cfg.mirror, rootMotion: u.cfg.rootMotion });
      const mk = maskIdx[u.cfg.mask] || maskIdx.all, k = w * u.cfg.weight;
      for (let i = 0; i < an.bones.length; i++) if (mk[i] && rig.has[i]) an.bones[i].quaternion.slerp(rig.local[i], k);
      if (mk[0] && u.clip.hp) {
        const h = an.bones[0].position; h.set(h.x + (an.rest[0].x + rig.hips.x - h.x) * k, h.y + (an.rest[0].y + rig.hips.y - h.y) * k, h.z + (an.rest[0].z + rig.hips.z - h.z) * k);
      }
    };
    for (const t of this.tracks) lay(t.u, t.t, t.w);
    if (this.over) lay(this.over.u, this.over.t, this.over.w);
  }
}
export { SLOTS };
