// Bot brain and bot learning (the Aim Arena version of MMO Arena's botlearn / botbrain / "Bot training" tab).
// SERVER ONLY: the client never loads this file.
//  - PARAMS: every number a bot's behaviour reads (distances, strafing, crouching, aim, reactions, how eagerly each skill is used...).
//  - The brain: those numbers, per-map overrides and a coarse heat map per map (where people fight and die), loaded from
//    data/botbrain.json at boot and then from the store, so what was learned survives restarts.
//  - The observer: during real matches with people it collects anonymised aggregate numbers (no names, no accounts) and, slowly,
//    moves the brain towards how people play (an exponential moving average, every number clamped to a sane range).
//  - game.js reads the brain through paramsFor() and heatGoal(); changing a number changes how bots play.
import { SPELLS, BOT_NEAR, BOT_FAR, BOT_REACT, HEAD_Y, rayWalls, eyeH } from './sim.js';
import { MAPS } from './maps.js';

export const BRAIN_VERSION = 1;
export const HEAT_CELL = 4; // metres per heat-map cell
export const HEAT_KILL_WEIGHT = 6; // a kill/death counts this many times a place where people merely fought
const HEAT_CAP = 60000, HEAT_TOTAL_MAX = 400000; // one cell's top count; when a map's total passes the second number everything is halved
export const ALPHA = 0.08; // how far one learning step moves a number towards what people do (slow on purpose)
export const STEP_MAX = 0.1; // ...and never more than this share of the number's range in one step
const UPDATE_EVERY_OBS = 2400; // learn after this many person-observations (20 per second: two minutes of one person fighting)
const MIN_MAP_DIST_N = 150;

export const LEVELS = ['easy', 'normal', 'hard', 'insane'];
/** How much of what was learned each level plays: 0 = the stock bot, 1 = fully as learned. */
export const LEVEL_MIX = { easy: 0.4, normal: 0.75, hard: 1, insane: 1 };

// ---------------------------------------------------------------- the numbers
export const PARAMS = [];
const def = (id, group, label, v, min, max, hint, perMap) => PARAMS.push({ id, group, label, def: v, min, max, hint, perMap: !!perMap });
def('nearMul', 'Distance', 'Back-off distance', 1, 0.4, 2.2, 'Times the stock distance (Bot back-off distance in the dev panel): bots step back when closer than this.', true);
def('farMul', 'Distance', 'Approach distance', 1, 0.4, 2.4, 'Times the stock distance: bots walk closer when farther than this.', true);
def('strafeMin', 'Movement', 'Strafe change, shortest (s)', 0.5, 0.15, 2, 'Shortest time before a bot changes its sideways direction.');
def('strafeMax', 'Movement', 'Strafe change, longest (s)', 1.7, 0.4, 4, 'Longest time before a bot changes its sideways direction.');
def('stopRate', 'Movement', 'Stand still to shoot', 0, 0, 0.7, 'Share of strafe stretches in which the bot stops (a peek and shoot).');
def('crouchRate', 'Movement', 'Crouch in fights (per s)', 0, 0, 1.5, 'How often a bot ducks while it sees an enemy.');
def('crouchHold', 'Movement', 'Crouch length (s)', 0.6, 0.2, 1.5, 'How long one crouch lasts.');
def('jumpRate', 'Movement', 'Jumps in fights (per s)', 0.24, 0, 2, 'How often a bot hops while it sees an enemy.');
def('turnMul', 'Aim', 'Aim turn speed', 1, 0.4, 1.8, 'Times the stock turn speed. Lower is smoother and slower.');
def('headAim', 'Aim', 'Aim for the head', 0, 0, 0.8, '0 aims at the chest, 1 at the head (the harder shot).');
def('reactMul', 'Aim', 'Reaction time', 1, 0.5, 1.8, 'Times the stock reaction time. Higher is slower.');
def('burstMul', 'Aim', 'Burst length', 1, 0.5, 2, 'Times the stock time a bot keeps firing.');
def('pauseMul', 'Aim', 'Pause between bursts', 1, 0.4, 2, 'Times the stock pause between bursts.');
def('heatPull', 'Routes', 'Go where people fight', 0, 0, 0.8, 'Chance, each few seconds, that a bot who cannot see its target first walks to a place where people fight (the map heat).');
// skills: <id>.use is how eagerly the skill is used (0 never, 1 as stock, up to 2); the others are its conditions
const SK = [
  ['heal', 'hp', 'Heal below health', 0.5, 0.15, 0.9, 'Heal when health is below this share.'],
  ['shield', 'win', 'Shield after a hit (s)', 1, 0.3, 3, 'Shield when hurt within this many seconds.'],
  ['shockwave', 'dist', 'Shockwave range (m)', 20, 8, 40, 'Shockwave only closer than this.'],
  ['dash', 'rate', 'Dash (per s)', 0.6, 0, 3, 'How often a bot dashes while it sees an enemy.'],
  ['pushback', 'dist', 'Pushback range (m)', 5.5, 2, 9, 'Pushback only closer than this.'],
  ['nova', 'dist', 'Nova range (m)', 4.5, 2, 8, 'Nova only closer than this.'],
  ['bind', 'dist', 'Bind range (m)', 30, 10, 45, 'Bind only closer than this.'],
  ['firepool', 'dist', 'Fire pool range (m)', 26, 10, 40, 'Fire pool only closer than this.'],
  ['firepool', 'rate', 'Fire pool (per s)', 1.2, 0, 4, 'How often a bot drops a fire pool while it sees an enemy.'],
  ['barbed', 'dist', 'Barbed rounds range (m)', 30, 10, 45, 'Barbed rounds only closer than this.'],
  ['blink', 'dist', 'Blink from farther than (m)', 12, 5, 25, 'Blink only when the enemy is farther than this.'],
  ['blink', 'rate', 'Blink (per s)', 0.6, 0, 3, 'How often a bot blinks.'],
  ['grapple', 'dist', 'Grapple from farther than (m)', 16, 6, 30, 'Grapple only when the enemy is farther than this.'],
  ['grapple', 'rate', 'Grapple (per s)', 0.48, 0, 3, 'How often a bot grapples.'],
  ['smoke', 'rate', 'Smoke when hurt (per s)', 4.8, 0, 12, 'How eagerly a bot smokes right after being hit.'],
  ['decoy', 'win', 'Decoy after a hit (s)', 1, 0.3, 3, 'Decoy when hurt within this many seconds.'],
  ['decoy', 'rate', 'Decoy when hurt (per s)', 6, 0, 12, 'How eagerly a bot drops a decoy after being hit.'],
  ['slowtrap', 'rate', 'Slow trap (per s)', 0.24, 0, 1.5, 'How often a bot lays a trap out of sight.'],
  ['mark', 'dist', 'Mark range (m)', 45, 15, 60, 'Mark only closer than this.'],
  ['gravity', 'dist', 'Gravity well range (m)', 24, 8, 40, 'Gravity well only closer than this.'],
  ['gravity', 'rate', 'Gravity well (per s)', 1.2, 0, 4, 'How often a bot opens a gravity well.'],
  ['polymorph', 'dist', 'Polymorph range (m)', 30, 10, 45, 'Polymorph only closer than this.'],
  ['overcharge', 'seen', 'Overcharge after seeing (s)', 0.3, 0.05, 1.5, 'Overcharge once the enemy has been seen this long.'],
];
const SKILL_IDS = [...new Set(['heal', 'shield', 'shockwave', 'dash', 'pushback', 'nova', 'bind', 'firepool', 'barbed', 'blink', 'grapple', 'smoke', 'decoy', 'slowtrap', 'mark', 'gravity', 'polymorph', 'overcharge'])];
for (const id of SKILL_IDS) def(`${id}.use`, 'Skill: ' + (SPELLS[id] ? SPELLS[id].name : id), 'Use eagerness', 1, 0, 2, '0 never uses it, 1 as the stock bot, 2 twice as eagerly.');
for (const [id, k, label, v, min, max, hint] of SK) def(`${id}.${k}`, 'Skill: ' + (SPELLS[id] ? SPELLS[id].name : id), label, v, min, max, hint);
export const PARAM = Object.fromEntries(PARAMS.map((p) => [p.id, p]));
export const PARAM_IDS = PARAMS.map((p) => p.id);
export const MAP_PARAM_IDS = PARAMS.filter((p) => p.perMap).map((p) => p.id);
export const defaultParams = () => Object.fromEntries(PARAMS.map((p) => [p.id, p.def]));

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
export const clampParam = (id, v) => { const p = PARAM[id]; return p ? Math.max(p.min, Math.min(p.max, finite(+v) ? +v : p.def)) : null; };
const round4 = (v) => Math.round(v * 10000) / 10000;

/** One slow learning step: move `value` towards `target` by ALPHA (scaled by confidence 0..1), at most STEP_MAX of the range, and keep it in range. */
export function ema(id, value, target, confidence = 1) {
  const p = PARAM[id];
  if (!p || !finite(target)) return value;
  const goal = Math.max(p.min, Math.min(p.max, target));
  const span = p.max - p.min;
  const step = Math.max(-STEP_MAX * span, Math.min(STEP_MAX * span, (goal - value) * ALPHA * Math.max(0, Math.min(1, confidence))));
  return round4(clampParam(id, value + step));
}

// ---------------------------------------------------------------- the brain object
const mapIds = () => Object.keys(MAPS).filter((id) => id !== 'range');
export const heatSize = (mapId) => { const m = MAPS[mapId]; return m ? Math.max(2, Math.ceil((m.size * 2) / HEAT_CELL)) : 0; };
export const emptyHeat = (mapId) => { const n = heatSize(mapId) ** 2; return { fights: new Array(n).fill(0), kills: new Array(n).fill(0) }; };
const emptyMap = (mapId) => ({ params: {}, heat: emptyHeat(mapId), n: { fights: 0, kills: 0, dist: 0 } });
const emptyHuman = () => ({ updates: 0, obs: 0, firstAt: 0, lastAt: 0, acc: null, vs: {} });
export const emptyBrain = () => ({ v: BRAIN_VERSION, rev: 0, params: defaultParams(), n: {}, locks: [], paused: false, levelMix: { ...LEVEL_MIX }, maps: {}, human: emptyHuman(), updatedAt: 0 });

const cleanInts = (a, len) => { const out = new Array(len).fill(0); if (Array.isArray(a)) for (let i = 0; i < len; i++) { const v = Math.round(Number(a[i])); if (Number.isFinite(v) && v > 0) out[i] = Math.min(HEAT_CAP, v); } return out; };
const LESSON_KEY = /^(deaths|botWins|still|head|far|near|[hu]:[a-z0-9_]+)$/;
const cleanLessons = (l) => { const out = {}; if (l && typeof l === 'object') for (const [k, v] of Object.entries(l)) if (LESSON_KEY.test(k) && finite(+v) && +v > 0) out[k] = Math.min(1e6, Math.round(+v * 100) / 100); return out; };
/** The bots' results against people: { level: { games, botWins } }. */
const cleanVs = (v) => { const out = {}; if (v && typeof v === 'object') for (const l of LEVELS) { const e = v[l]; if (e && finite(+e.games) && +e.games > 0) out[l] = { games: Math.round(+e.games), botWins: Math.max(0, Math.min(Math.round(+e.games), Math.round(+e.botWins) || 0)) }; } return out; };
const cleanAcc = (a) => {
  if (!a || typeof a !== 'object') return null;
  const out = {};
  for (const k of Object.keys(ACC0())) { const v = a[k]; out[k] = v && typeof v === 'object' ? Object.fromEntries(Object.keys(ACC0()[k]).map((f) => [f, finite(+v[f]) ? Math.max(0, +v[f]) : 0])) : ACC0()[k]; }
  out.skills = {};
  if (a.skills && typeof a.skills === 'object') for (const id of Object.keys(a.skills)) if (SPELLS[id]) { const s = a.skills[id]; out.skills[id] = Object.fromEntries(Object.keys(SKACC()).map((f) => [f, finite(+s[f]) ? Math.max(0, +s[f]) : 0])); }
  out.lessons = cleanLessons(a.lessons);
  out.maps = {};
  if (a.maps && typeof a.maps === 'object') for (const id of Object.keys(a.maps)) if (MAPS[id]) out.maps[id] = { s: finite(+a.maps[id].s) ? +a.maps[id].s : 0, n: finite(+a.maps[id].n) ? +a.maps[id].n : 0 };
  return out;
};

/** Make any stored/imported brain safe: unknown keys dropped, every number clamped, heat arrays the right length. Never throws. */
export function cleanBrain(raw) {
  const b = emptyBrain();
  if (!raw || typeof raw !== 'object') return b;
  if (raw.params && typeof raw.params === 'object') for (const id of PARAM_IDS) if (raw.params[id] !== undefined) b.params[id] = round4(clampParam(id, raw.params[id]));
  if (raw.n && typeof raw.n === 'object') for (const id of PARAM_IDS) if (finite(+raw.n[id]) && +raw.n[id] > 0) b.n[id] = Math.round(+raw.n[id]);
  if (Array.isArray(raw.locks)) b.locks = [...new Set(raw.locks.filter((id) => PARAM[id]))];
  b.paused = raw.paused === true;
  if (raw.levelMix && typeof raw.levelMix === 'object') for (const l of LEVELS) if (finite(+raw.levelMix[l])) b.levelMix[l] = round4(Math.max(0, Math.min(1.25, +raw.levelMix[l])));
  if (raw.maps && typeof raw.maps === 'object') {
    for (const id of mapIds()) {
      const m = raw.maps[id];
      if (!m || typeof m !== 'object') continue;
      const out = emptyMap(id);
      if (m.params && typeof m.params === 'object') for (const k of MAP_PARAM_IDS) if (m.params[k] !== undefined) out.params[k] = round4(clampParam(k, m.params[k]));
      const len = heatSize(id);
      if (m.heat && m.heat.fights && m.heat.kills && m.heat.fights.length === len * len && m.heat.kills.length === len * len) { out.heat.fights = cleanInts(m.heat.fights, len * len); out.heat.kills = cleanInts(m.heat.kills, len * len); } // (a map that changed size, like Dust 2, forgets heat learned on its old layout)
      for (const k of ['fights', 'kills', 'dist']) if (m.n && finite(+m.n[k]) && +m.n[k] > 0) out.n[k] = Math.round(+m.n[k]);
      b.maps[id] = out;
    }
  }
  if (raw.human && typeof raw.human === 'object') {
    const h = raw.human;
    b.human = { updates: Math.max(0, Math.round(+h.updates) || 0), obs: Math.max(0, Math.round(+h.obs) || 0), firstAt: Math.max(0, +h.firstAt || 0), lastAt: Math.max(0, +h.lastAt || 0), acc: cleanAcc(h.acc), vs: cleanVs(h.vs) };
    if (!b.human.acc && h.lessons) { b.human.acc = newAcc(); b.human.acc.lessons = cleanLessons(h.lessons); } // the committed file keeps the outplay counts
  }
  b.updatedAt = Math.max(0, +raw.updatedAt || 0);
  return b;
}

/** The live brain every bot reads (mutated in place, rev goes up on every change so cached lookups notice). */
export const active = emptyBrain();
export function applyBrain(raw) {
  const b = cleanBrain(raw);
  const rev = active.rev + 1;
  for (const k of Object.keys(active)) delete active[k];
  Object.assign(active, b, { rev });
  return active;
}
export const touch = () => { active.rev++; };

/** The numbers one bot plays with: stock + (learned - stock) * how much its level uses, with the map's own overrides on top. */
export function resolveParams(brain, level, mapId) {
  const mix = brain.levelMix && finite(brain.levelMix[level]) ? brain.levelMix[level] : LEVEL_MIX[level] ?? 0.75;
  const m = brain.maps && brain.maps[mapId];
  const out = {};
  for (const p of PARAMS) {
    let v = brain.params && finite(brain.params[p.id]) ? brain.params[p.id] : p.def;
    if (p.perMap && m && m.params && finite(m.params[p.id])) v = m.params[p.id];
    out[p.id] = Math.max(p.min, Math.min(p.max, p.def + (v - p.def) * mix));
  }
  if (out.strafeMax < out.strafeMin + 0.1) out.strafeMax = out.strafeMin + 0.1;
  return out;
}
/** What game.js asks for each bot: cached per room and team (training matches give each team its own brain in room.brainTeams). */
export function paramsFor(room, team) {
  const own = room.brainTeams && room.brainTeams[team];
  const c = room.bpCache || (room.bpCache = new Map());
  const key = own ? 't' + team : 'g';
  const rev = own ? 0 : active.rev;
  let e = c.get(key);
  if (!e || e.rev !== rev) { e = { rev, v: resolveParams(own || active, room.botLevel, room.mapId) }; c.set(key, e); }
  return e.v;
}

// ---------------------------------------------------------------- heat maps
export function heatCell(mapId, x, z) {
  const g = heatSize(mapId), half = MAPS[mapId].size;
  const ix = Math.max(0, Math.min(g - 1, Math.floor((x + half) / HEAT_CELL))), iz = Math.max(0, Math.min(g - 1, Math.floor((z + half) / HEAT_CELL)));
  return iz * g + ix;
}
/** Add to a map's heat (layer 'fights' or 'kills'); halves the whole map when it gets too big, so the store stays bounded and old fights fade. */
export function heatAdd(brain, mapId, layer, x, z, w = 1) {
  if (!MAPS[mapId] || !Number.isFinite(x) || !Number.isFinite(z)) return;
  const m = brain.maps[mapId] || (brain.maps[mapId] = emptyMap(mapId));
  const arr = m.heat[layer], i = heatCell(mapId, x, z);
  arr[i] = Math.min(HEAT_CAP, arr[i] + w);
  m.n[layer] = (m.n[layer] || 0) + 1;
  m.tot = (m.tot || arr.reduce((a, v) => a + v, 0) - w) + w;
  if (m.tot > HEAT_TOTAL_MAX) { for (const l of ['fights', 'kills']) m.heat[l] = m.heat[l].map((v) => Math.floor(v / 2)); m.tot = undefined; }
}
export const heatValue = (m, i) => m.heat.fights[i] + HEAT_KILL_WEIGHT * m.heat.kills[i];
export const heatTotal = (m) => m.heat.fights.reduce((a, v, i) => a + v + HEAT_KILL_WEIGHT * m.heat.kills[i], 0);
/** A place on the map where people fight, picked by weight (null until there is enough data). */
export function heatGoal(mapId, rng = Math.random, brain = active) {
  const m = brain.maps[mapId];
  if (!m) return null;
  const g = heatSize(mapId);
  let tot = 0;
  for (let i = 0; i < g * g; i++) tot += heatValue(m, i);
  if (tot < 60) return null;
  let r = rng() * tot;
  for (let i = 0; i < g * g; i++) {
    r -= heatValue(m, i);
    if (r <= 0) {
      const half = MAPS[mapId].size;
      return { x: -half + (i % g + 0.3 + rng() * 0.4) * HEAT_CELL, z: -half + (Math.floor(i / g) + 0.3 + rng() * 0.4) * HEAT_CELL };
    }
  }
  return null;
}

// ---------------------------------------------------------------- what is measured from people
const ACC0 = () => ({ dist: { s: 0, n: 0 }, strafe: { flips: 0, secs: 0 }, crouch: { t: 0, secs: 0 }, jump: { n: 0, secs: 0 }, stop: { t: 0, secs: 0 }, hits: { n: 0, heads: 0 }, react: { s: 0, n: 0 } });
const SKACC = () => ({ casts: 0, expo: 0, dS: 0, dN: 0, hpS: 0, hpN: 0 });
const newAcc = () => ({ ...ACC0(), skills: {}, maps: {}, lessons: {} });
const DECAY = 0.6; // after each learning step the sums keep this share, so the newest matches count most but history is not lost
const decayAcc = (a) => { for (const k of Object.keys(a)) { if (k === 'lessons') { for (const f of Object.keys(a.lessons)) a.lessons[f] *= DECAY; } else if (k === 'skills' || k === 'maps') for (const o of Object.values(a[k])) for (const f of Object.keys(o)) o[f] *= DECAY; else for (const f of Object.keys(a[k])) a[k][f] *= DECAY; } };

/** Turns frames (live rooms or replays) into the sums. A frame: { mapId, live, sample, dt, t, players:[{id,team,x,y,z,vx,vz,crouch,alive,human,hp,maxHp,loadout}], events }. */
export class Observer {
  constructor(brain) { this.brain = brain; this.acc = brain.human.acc || (brain.human.acc = newAcc()); this.obs = 0; }
  rebind(brain) { this.brain = brain; this.acc = brain.human.acc || (brain.human.acc = newAcc()); }
  feed(f, st) {
    const byId = new Map(f.players.map((p) => [p.id, p]));
    const hs = (id) => st.h.get(id) || (st.h.set(id, { vis: false, sawAt: 0, lostAt: -9, shot: false, fresh: false, lat: 0, air: false, nd: null, hpf: 1 }), st.h.get(id));
    if (f.live && f.sample) for (const p of f.players) if (!p.human && p.alive) { const b = botState(st, p.id); b.spd = 0.6 * b.spd + 0.4 * Math.hypot(p.vx || 0, p.vz || 0); }
    for (const e of f.events || []) {
      const who = byId.get(e.id ?? e.a);
      if (e.k === 'spell' && who && !who.human && SPELLS[e.s]) botState(st, who.id).cast[e.s] = f.t; // what the bots cast (for "died with it ready")
      if (e.k === 'shot' && who && who.human) {
        const s = hs(who.id);
        if (s.vis && !s.shot && s.fresh) { const r = f.t - s.sawAt; if (r >= 0.05 && r <= 2) { this.acc.react.s += r; this.acc.react.n++; } }
        if (s.vis) s.shot = true;
      } else if (e.k === 'hit' && who && who.human && e.tg !== 'nv') {
        const v = byId.get(e.v);
        if (v && v.team !== who.team) { this.acc.hits.n++; if (e.head) this.acc.hits.heads++; }
      } else if (e.k === 'spell' && who && who.human && SPELLS[e.s]) {
        const s = hs(who.id), a = this.acc.skills[e.s] || (this.acc.skills[e.s] = SKACC());
        a.casts++;
        if (s.nd !== null) { a.dS += s.nd; a.dN++; }
        a.hpS += s.hpf; a.hpN++;
      } else if (e.k === 'kill' && MAPS[f.mapId]) {
        const a = byId.get(e.a), v = byId.get(e.v);
        if ((a && a.human) || (v && v.human)) heatAdd(this.brain, f.mapId, 'kills', e.x, e.z, 1);
        if (a && v && a.team !== v.team) this.outplay(f, st, a, v, e);
      }
    }
    if (!f.live || !f.sample) return;
    const dt = f.dt;
    for (const h of f.players) {
      if (!h.human || !h.alive) continue;
      const s = hs(h.id);
      s.hpf = h.maxHp ? h.hp / h.maxHp : 1;
      this.obs++;
      if (Array.isArray(h.loadout)) for (const id of h.loadout) { const a = this.acc.skills[id] || (this.acc.skills[id] = SKACC()); a.expo += dt; }
      let near = null, nd = Infinity;
      for (const o of f.players) {
        if (!o.alive || o.team === h.team) continue;
        const d = Math.hypot(o.x - h.x, o.z - h.z);
        if (d >= nd) continue;
        const ex = h.x, ey = h.y + eyeH(h), ez = h.z, tx = o.x - ex, ty = o.y + 1.2 - ey, tz = o.z - ez, l = Math.hypot(tx, ty, tz) || 1;
        if (rayWalls(ex, ey, ez, tx / l, ty / l, tz / l, l) >= l - 0.3) { near = o; nd = d; }
      }
      if (!near || nd > 60) { if (s.vis) { s.vis = false; s.lostAt = f.t; } s.nd = null; s.lat = 0; continue; }
      if (!s.vis) { s.vis = true; s.sawAt = f.t; s.shot = false; s.fresh = f.t - s.lostAt > 1.2; }
      s.nd = nd;
      this.acc.dist.s += nd; this.acc.dist.n++;
      const am = this.acc.maps[f.mapId] || (this.acc.maps[f.mapId] = { s: 0, n: 0 }); am.s += nd; am.n++;
      this.acc.strafe.secs += dt; this.acc.crouch.secs += dt; this.acc.jump.secs += dt; this.acc.stop.secs += dt;
      const dx = near.x - h.x, dz = near.z - h.z, d = nd || 1;
      const lat = (h.vx || 0) * (-dz / d) + (h.vz || 0) * (dx / d);
      const sign = lat > 1.5 ? 1 : lat < -1.5 ? -1 : 0;
      if (sign && s.lat && sign !== s.lat) this.acc.strafe.flips++;
      if (sign) s.lat = sign;
      if (h.crouch) this.acc.crouch.t += dt;
      if (Math.hypot(h.vx || 0, h.vz || 0) < 0.8) this.acc.stop.t += dt;
      const air = h.y > 0.25;
      if (air && !s.air) this.acc.jump.n++;
      s.air = air;
      heatAdd(this.brain, f.mapId, 'fights', h.x, h.z, 1);
    }
  }
  /** One kill between a person and a bot: how the person beat the bot (or what the bot did to the person). Counts go into acc.lessons. */
  outplay(f, st, a, v, e) {
    const L = this.acc.lessons || (this.acc.lessons = {}), inc = (k) => { L[k] = (L[k] || 0) + 1; };
    if (!a.human && v.human) { inc('botWins'); return; }
    if (!(a.human && !v.human)) return;
    const bs = botState(st, v.id), d = Math.hypot(a.x - v.x, a.z - v.z);
    inc('deaths');
    if (bs.spd < 0.8) inc('still'); // it was standing when it died
    if (e.head) inc('head');
    if (d > BOT_FAR * 1.15) inc('far'); else if (d < BOT_NEAR * 0.6) inc('near');
    if (Array.isArray(v.loadout)) for (const id of v.loadout) {
      if (!DEF_SKILLS.includes(id) || !SPELLS[id]) continue;
      inc(`h:${id}`);
      const last = bs.cast[id];
      if (last === undefined || f.t - last >= SPELLS[id].cd) inc(`u:${id}`); // died with the skill ready
    }
  }
}

// ---------------------------------------------------------------- outplay lessons: what people did to beat the bots
const MIN_DEATHS = 8;
const LESSON_RULES = [
  { id: 'still', thr: 0.3, text: (r) => `${pct(r)} of bot deaths came while the bot was standing still`, moves: [['strafeMin', -1], ['strafeMax', -1], ['stopRate', -1]] },
  { id: 'head', thr: 0.3, text: (r) => `${pct(r)} of bot deaths were headshots`, moves: [['crouchRate', 1], ['jumpRate', 1]] },
  { id: 'far', thr: 0.35, text: (r) => `${pct(r)} of bots died far from the person who beat them`, moves: [['farMul', -1]] },
  { id: 'near', thr: 0.25, text: (r) => `${pct(r)} of bots died right on top of the person`, moves: [['nearMul', 1]] },
];
const DEF_MOVES = { heal: ['heal.hp', 1], shield: ['shield.win', 1], decoy: ['decoy.win', 1], dash: ['dash.rate', 1], blink: ['blink.rate', 1], smoke: ['smoke.rate', 1] };
const pct = (r) => `${Math.round(r * 100)}%`;
/** The lessons the counts hold, for the report: [{ id, text, count, of, rate, moves:[paramId...] }] (only the ones strong enough to teach). */
export function lessonReport(L) {
  const out = [];
  if (!L || !(L.deaths >= MIN_DEATHS)) return out;
  for (const r of LESSON_RULES) { const rate = (L[r.id] || 0) / L.deaths; if (rate > r.thr) out.push({ id: r.id, text: r.text(rate), count: Math.round(L[r.id] || 0), of: Math.round(L.deaths), rate, moves: r.moves.map((m) => m[0]) }); }
  for (const id of DEF_SKILLS) {
    const h = L[`h:${id}`] || 0, u = L[`u:${id}`] || 0;
    if (h >= 5 && u / h > 0.4) out.push({ id: `u:${id}`, text: `bots died with ${SPELLS[id] ? SPELLS[id].name : id} ready in ${pct(u / h)} of the deaths that had it`, count: Math.round(u), of: Math.round(h), rate: u / h, moves: [DEF_MOVES[id][0], `${id}.use`] });
  }
  return out;
}
/** What the lessons ask of the numbers, as [[paramId, target, confidence]]. Targets are measured from the shipped numbers, so repeating a lesson converges instead of drifting. */
export function lessonTargets(L, baseParams) {
  const out = [];
  if (!L || !(L.deaths >= MIN_DEATHS)) return out;
  const conf = Math.min(1, L.deaths / 40) * 0.5;
  const push = (id, dir, strength) => { const p = PARAM[id]; if (p) out.push([id, Math.max(p.min, Math.min(p.max, (baseParams[id] ?? p.def) + dir * strength * (p.max - p.min))), conf]); };
  for (const r of LESSON_RULES) { const rate = (L[r.id] || 0) / L.deaths; if (rate > r.thr) for (const [id, dir] of r.moves) push(id, dir, 0.3 * Math.min(1, (rate - r.thr) / (1 - r.thr))); }
  for (const id of DEF_SKILLS) {
    const h = L[`h:${id}`] || 0, u = L[`u:${id}`] || 0;
    if (h >= 5 && u / h > 0.4) { const s = 0.3 * Math.min(1, (u / h - 0.4) / 0.6); push(DEF_MOVES[id][0], DEF_MOVES[id][1], s); push(`${id}.use`, 1, s); }
  }
  return out;
}
/** Did the bots win this match against people? true / false, or null when it is not a people-against-bots team match. */
export function botsWon(players, winner, ffa) {
  if (ffa || (winner !== 0 && winner !== 1)) return null;
  const humans = new Set(players.filter((p) => !p.b && !p.isBot).map((p) => p.tm ?? p.team)), bots = new Set(players.filter((p) => p.b || p.isBot).map((p) => p.tm ?? p.team));
  if (!humans.size || !bots.size) return null;
  if (humans.has(winner) && bots.has(winner)) return null; // mixed sides: not a clean result
  return bots.has(winner);
}

const DEF_SKILLS = ['heal', 'shield', 'smoke', 'decoy', 'dash', 'blink'];
const botState = (st, id) => { const m = st.b || (st.b = new Map()); return m.get(id) || (m.set(id, { spd: 3, cast: {} }), m.get(id)); };
const SKILL_USE_MAP = (frac) => 0.25 + 1.5 * frac; // using a skill about every other time it is ready -> 1 (as stock)
/** What the sums say people do, as { id: [target, samples, needed] } for the global numbers, and per-map distance targets. */
export function targetsFrom(acc) {
  const T = {};
  const put = (id, target, n, need) => { if (finite(target) && n > 0) T[id] = [target, n, need]; };
  const d = acc.dist;
  if (d.n >= 20) {
    const mean = d.s / d.n;
    put('nearMul', (0.7 * mean) / BOT_NEAR, d.n, 400);
    put('farMul', (1.3 * mean) / BOT_FAR, d.n, 400);
  }
  if (acc.strafe.secs >= 20) {
    const f = Math.max(0.05, acc.strafe.flips / acc.strafe.secs); // direction flips per second a person strafes
    const period = 0.5 / f; // a bot flips on half of its changes
    put('strafeMin', period * 0.45, acc.strafe.secs * 20, 8000);
    put('strafeMax', period * 1.55, acc.strafe.secs * 20, 8000);
  }
  if (acc.crouch.secs >= 20) { const c = Math.min(0.9, acc.crouch.t / acc.crouch.secs); put('crouchRate', c / (0.6 * (1 - c)), acc.crouch.secs * 20, 8000); }
  if (acc.jump.secs >= 20) put('jumpRate', acc.jump.n / acc.jump.secs, acc.jump.secs * 20, 8000);
  if (acc.stop.secs >= 20) put('stopRate', acc.stop.t / acc.stop.secs, acc.stop.secs * 20, 8000);
  if (acc.hits.n >= 10) put('headAim', acc.hits.heads / acc.hits.n, acc.hits.n, 200);
  if (acc.react.n >= 5) put('reactMul', acc.react.s / acc.react.n / 0.4, acc.react.n, 60);
  for (const [id, a] of Object.entries(acc.skills)) {
    const sp = SPELLS[id];
    if (!sp || !PARAM[`${id}.use`]) continue;
    if (a.expo >= 120) put(`${id}.use`, SKILL_USE_MAP(Math.min(1, (a.casts * sp.cd) / a.expo)), a.expo, 900);
    if (a.dN >= 5) {
      const mean = a.dS / a.dN;
      if (PARAM[`${id}.dist`]) put(`${id}.dist`, ['blink', 'grapple'].includes(id) ? mean * 0.8 : mean * 1.25, a.dN, 40);
    }
    if (id === 'heal' && a.hpN >= 5) put('heal.hp', Math.min(0.9, a.hpS / a.hpN + 0.1), a.hpN, 30);
  }
  return T;
}

// ---------------------------------------------------------------- the learner (brain + store + observer)
const KEY = 'botbrain';
export function createBotLearner({ store = null, shipped = null, now = Date.now } = {}) {
  const base = cleanBrain(shipped); // the brain that shipped with the code: what "reset" goes back to for the file's own numbers
  applyBrain(base);
  const obs = new Observer(active);
  const states = new WeakMap();
  let dirty = false, saving = Promise.resolve(), sinceUpdate = 0;
  const learner = {
    brain: active,
    obs,
    ready: Promise.resolve(),
    get dirty() { return dirty; },
    /** Stored brain wins over the shipped file (it is what was learned since). */
    async load() {
      if (!store) return;
      try { const raw = await store.get(KEY); if (raw) { applyBrain(JSON.parse(raw)); obs.rebind(active); } } catch { /* a bad record means the shipped brain */ }
    },
    save() {
      if (!store) return saving;
      dirty = false;
      const text = JSON.stringify(active);
      saving = saving.then(() => store.set(KEY, text)).catch(() => { dirty = true; });
      return saving;
    },
    /** Feed one live room (call after every room.step()). */
    observeRoom(room) {
      if (active.paused || !room || room.range || room.custom || room.private || room.botmatch) return;
      let st = states.get(room);
      if (!st) states.set(room, st = { h: new Map(), ev: 0, phase: room.phase, last: -99 });
      const evs = room.events || [];
      if (evs.length < st.ev) st.ev = 0;
      const fresh = evs.slice(st.ev); st.ev = evs.length;
      const humans = room.players.filter((p) => !p.isBot && !p.tk);
      const sample = room.phase === 'live' && humans.length > 0 && room.tick % 3 === 0;
      if (humans.length && (fresh.length || sample)) {
        const f = {
          mapId: room.mapId, live: room.phase === 'live', sample, dt: 3 / 60, t: room.time, events: fresh,
          players: room.players.map((p) => ({ id: p.id, team: p.team, x: p.x, y: p.y, z: p.z, vx: p.vx, vz: p.vz, crouch: !!p.crouch, alive: p.alive, human: !p.isBot && !p.tk, hp: p.hp, maxHp: p.maxHp, loadout: p.loadout })),
        };
        obs.feed(f, st);
        if (fresh.length || sample) dirty = true;
        if (sample) sinceUpdate++;
      }
      if (room.phase === 'matchEnd' && st.phase !== 'matchEnd') {
        st.h.clear();
        const won = botsWon(room.players.filter((p) => !p.tk).map((p) => ({ team: p.team, isBot: p.isBot })), room.winner, room.ffa);
        if (won !== null) learner.noteResult(room.botLevel, won);
        learner.update(); learner.save();
      }
      else if (sinceUpdate * humans.length >= UPDATE_EVERY_OBS / 3) { learner.update(); learner.save(); }
      st.phase = room.phase;
    },
    /** Learn from a saved match (an unpacked replay: { meta, frames }). Velocity and crouch come from the positions and flags;
     *  Newer replays carry each player's skill bar (so skill-use rates and "died with it ready" are learned); older ones do not (skill ranges still are). Returns the samples used. */
    studyReplay(rep) {
      const frames = rep && Array.isArray(rep.frames) ? rep.frames : [];
      const hz = (rep.meta && rep.meta.hz) || 10, mapId = rep.meta && rep.meta.map;
      if (!MAPS[mapId] || frames.length < 2) return 0;
      const st = { h: new Map() }, prev = new Map();
      const before = obs.obs;
      for (let fi = 0; fi < frames.length; fi++) {
        const fr = frames[fi], live = fr.ph === 'live';
        const players = (fr.p || []).map((q) => {
          const o = prev.get(q.id);
          const vx = o ? (q.x - o.x) * hz : 0, vz = o ? (q.z - o.z) * hz : 0;
          prev.set(q.id, { x: q.x, z: q.z });
          return { id: q.id, team: q.tm, x: q.x, y: q.y, z: q.z, vx, vz, crouch: !!((q.sf || 0) & 16), alive: !!q.a, human: !q.b, hp: q.hp, maxHp: q.mh, loadout: typeof q.lo === 'string' && q.lo ? q.lo.split(',').filter((id) => SPELLS[id]) : null };
        });
        if (!players.some((p) => p.human)) return 0;
        obs.feed({ mapId, live, sample: live, dt: 1 / hz, t: fi / hz, events: fr.ev || [], players }, st);
      }
      const m = rep.meta || {}, won = Array.isArray(m.players) ? botsWon(m.players, m.winner, m.ffa) : null;
      if (won !== null) learner.noteResult(m.lv, won);
      return obs.obs - before;
    },
    /** The bots' result against people in one match, per bot level (shown next to the simulated win rate by train-bots --calibrate). */
    noteResult(level, won) {
      const l = LEVELS.includes(level) ? level : 'normal', e = active.human.vs[l] || (active.human.vs[l] = { games: 0, botWins: 0 });
      e.games++; if (won) e.botWins++;
      dirty = true;
    },
    /** One slow learning step from what has been measured. Returns how many numbers moved. */
    update() {
      sinceUpdate = 0;
      const acc = obs.acc, T = targetsFrom(acc);
      let moved = 0;
      if (!active.paused) {
        const locked = new Set(active.locks);
        for (const [id, [target, n, need]] of Object.entries(T)) {
          if (locked.has(id)) continue;
          const was = active.params[id], next = ema(id, was, target, Math.min(1, n / need));
          if (next !== was) { active.params[id] = next; moved++; }
          active.n[id] = (active.n[id] || 0) + Math.round(n);
        }
        // outplay lessons: how people beat the bots (standing still, headshots, dying with a defence ready ...)
        for (const [id, target, conf] of lessonTargets(acc.lessons, base.params)) {
          if (locked.has(id)) continue;
          const was = active.params[id], next = ema(id, was, target, conf);
          if (next !== was) { active.params[id] = next; moved++; }
        }
        // the one-way pull towards places people fight: grows with how much heat there is
        if (!locked.has('heatPull')) {
          let heat = 0;
          for (const m of Object.values(active.maps)) heat += heatTotal(m);
          if (heat >= 300) { const was = active.params.heatPull, next = ema('heatPull', was, 0.35, Math.min(1, heat / 3000)); if (next !== was) { active.params.heatPull = next; moved++; } }
        }
        // each map keeps its own distances once it has enough fights
        for (const [mid, a] of Object.entries(acc.maps)) {
          if (!MAPS[mid] || a.n < MIN_MAP_DIST_N) continue;
          const m = active.maps[mid] || (active.maps[mid] = emptyMap(mid));
          const mean = a.s / a.n;
          for (const [id, target] of [['nearMul', (0.7 * mean) / BOT_NEAR], ['farMul', (1.3 * mean) / BOT_FAR]]) {
            if (locked.has(id)) continue;
            const was = m.params[id] ?? active.params[id], next = ema(id, was, target, Math.min(1, a.n / 600));
            if (next !== was) { m.params[id] = next; moved++; }
          }
          m.n.dist += Math.round(a.n);
        }
        if (active.maps) for (const m of Object.values(active.maps)) { const lo = m.params.nearMul, hi = m.params.farMul; if (lo !== undefined && hi !== undefined && hi * BOT_FAR < lo * BOT_NEAR + 2) m.params.farMul = round4(Math.min(PARAM.farMul.max, (lo * BOT_NEAR + 2) / BOT_FAR)); }
        if (active.params.farMul * BOT_FAR < active.params.nearMul * BOT_NEAR + 2) active.params.farMul = round4(Math.min(PARAM.farMul.max, (active.params.nearMul * BOT_NEAR + 2) / BOT_FAR));
        decayAcc(acc);
        acc.maps = Object.fromEntries(Object.entries(acc.maps).filter(([, a]) => a.n > 1));
      }
      active.human.updates++;
      active.human.obs += obs.obs; obs.obs = 0;
      if (!active.human.firstAt) active.human.firstAt = now();
      active.human.lastAt = active.updatedAt = now();
      active.rev++;
      dirty = true;
      return moved;
    },
    /** The owner sets a number by hand (it is clamped); `lock` keeps learning from moving it. */
    setParam(id, value, lock) {
      if (!PARAM[id]) return false;
      active.params[id] = round4(clampParam(id, value));
      if (lock === true && !active.locks.includes(id)) active.locks.push(id);
      if (lock === false) active.locks = active.locks.filter((x) => x !== id);
      active.updatedAt = now(); active.rev++; dirty = true;
      return true;
    },
    setLock(id, on) { if (!PARAM[id]) return false; active.locks = active.locks.filter((x) => x !== id); if (on) active.locks.push(id); active.rev++; dirty = true; return true; },
    setPaused(on) { active.paused = !!on; dirty = true; return active.paused; },
    setLevelMix(mix) { if (mix && typeof mix === 'object') for (const l of LEVELS) if (finite(+mix[l])) active.levelMix[l] = round4(Math.max(0, Math.min(1.25, +mix[l]))); active.rev++; dirty = true; return active.levelMix; },
    /** Forget what was learned: everything ('all': numbers, heat, the measurements; locked numbers keep their value) or one map. */
    reset(scope, mapId) {
      if (scope === 'map') {
        if (!MAPS[mapId]) return false;
        delete active.maps[mapId];
        delete obs.acc.maps[mapId];
      } else {
        const keep = Object.fromEntries(active.locks.map((id) => [id, active.params[id]]));
        const locks = active.locks, paused = active.paused, levelMix = active.levelMix;
        applyBrain({});
        Object.assign(active.params, keep); active.locks = locks; active.paused = paused; active.levelMix = levelMix;
        obs.rebind(active);
      }
      sinceUpdate = 0;
      active.updatedAt = now(); active.rev++; dirty = true;
      return true;
    },
    /** What the Bot training tab shows. */
    describe() {
      return {
        params: PARAMS.map((p) => ({ id: p.id, group: p.group, label: p.label, hint: p.hint, min: p.min, max: p.max, def: p.def, perMap: p.perMap, value: active.params[p.id], locked: active.locks.includes(p.id), samples: active.n[p.id] || 0, shipped: base.params[p.id] })),
        maps: Object.fromEntries(mapIds().map((id) => {
          const m = active.maps[id];
          return [id, { g: heatSize(id), cell: HEAT_CELL, size: MAPS[id].size, fights: m ? m.heat.fights : null, kills: m ? m.heat.kills : null, n: m ? m.n : { fights: 0, kills: 0, dist: 0 }, params: m ? m.params : {} }];
        })),
        lessons: lessonReport(obs.acc.lessons), vs: active.human.vs, levelMix: active.levelMix, paused: active.paused, updates: active.human.updates, obs: active.human.obs + obs.obs, firstAt: active.human.firstAt, updatedAt: active.updatedAt, humanData: active.human.updates > 0,
      };
    },
    /** The brain as the file in the repository (data/botbrain.json): compact, without the raw sums. */
    exportText() { return brainText(active); },
  };
  return learner;
}

/** The repository file's text for a brain (arrays of numbers on one line each). */
export function brainText(brain) {
  const o = cleanBrain(brain);
  const out = { v: BRAIN_VERSION, params: o.params, n: o.n, locks: o.locks, levelMix: o.levelMix, human: { updates: o.human.updates, obs: o.human.obs, firstAt: o.human.firstAt, lastAt: o.human.lastAt, vs: o.human.vs, lessons: o.human.acc ? o.human.acc.lessons : {} }, updatedAt: o.updatedAt, maps: {} };
  for (const id of Object.keys(o.maps).sort()) { const m = o.maps[id]; if (m.heat.fights.some((v) => v) || m.heat.kills.some((v) => v) || Object.keys(m.params).length) out.maps[id] = m; }
  return JSON.stringify(out, null, 1).replace(/\[\s*([-\d.,\s]*?)\s*\]/g, (_, s) => '[' + s.replace(/\s+/g, '') + ']') + '\n';
}

// ---------------------------------------------------------------- "Commit learned bots": a branch and a pull request through the GitHub API
export const BRAIN_PATH = 'data/botbrain.json';
export function githubConfig(env = process.env) {
  return { token: String(env.GITHUB_TOKEN || '').trim(), repo: String(env.GITHUB_REPO || 'TokeGG/aimarena').trim(), base: String(env.GITHUB_BASE || 'main').trim() };
}
export async function commitBrain({ env = process.env, fetchFn = fetch, text, by = 'owner', now = Date.now }) {
  const { token, repo, base } = githubConfig(env);
  if (!token) return { ok: false, configured: false };
  const api = async (path, init = {}, okMissing) => {
    const r = await fetchFn(`https://api.github.com/repos/${repo}${path}`, { ...init, headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'content-type': 'application/json', 'user-agent': 'aim-arena-bots' } });
    const body = await r.json().catch(() => ({}));
    if (r.status === 404 && okMissing) return null;
    if (!r.ok) throw new Error(`GitHub: ${body.message || r.status}`);
    return body;
  };
  const head = await api(`/git/ref/heads/${encodeURIComponent(base)}`);
  const branch = `learned-bots-${new Date(now()).toISOString().replace(/[-:T]/g, '').slice(0, 12)}`;
  await api('/git/refs', { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: head.object.sha }) });
  const cur = await api(`/contents/${BRAIN_PATH}?ref=${encodeURIComponent(base)}`, {}, true);
  await api(`/contents/${BRAIN_PATH}`, { method: 'PUT', body: JSON.stringify({ message: `Learned bots (${by})`, content: Buffer.from(text, 'utf8').toString('base64'), branch, ...(cur && cur.sha ? { sha: cur.sha } : {}) }) });
  const pr = await api('/pulls', { method: 'POST', body: JSON.stringify({ title: 'Learned bots', head: branch, base, body: `What the bots learned from real matches (Bot training tab), committed by ${by}.\n\nOnly ${BRAIN_PATH} changes.` }) });
  return { ok: true, configured: true, url: pr.html_url, branch };
}
