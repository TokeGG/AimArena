// Authoritative game room: players, bots, rounds, hitscan, skills, status effects.
import {
  DT, eyeH, FIRE_INTERVAL, SHOT_LIMIT, AMMO_KILL, AMMO_MAX, BODY_DMG, HEAD_DMG, RANGE, SPELLS, MODELS, DEFAULT_MODEL, modelForTeam, SLOT_COUNT,
  LOADOUT_BUDGET, loadoutCost, resolveWalls, unstick, PLAYER_R, num,
  WIN_ROUNDS, ROUND_TIME, ROUND_START_FREEZE, ROUND_END_TIME, FFA_KILLS, FFA_TIME, RESPAWN_TIME, SPAWN_PROTECT, HAZARD_DPS,
  BOT_REACT, BOT_REACT_SLOW, BOT_NOISE_YAW, BOT_NOISE_PITCH, BOT_TURN, BOT_NEAR, BOT_FAR,
  eyeAt, headOf,
  WALLS, HAZARDS, DEFAULT_MAP, MAPS, useMap, sanitizeLook, encodeLook, randomLook, stepPlayer, keepInArena, lookDir, rayWalls, rayWorld, rayPlayer, spawnPoint, spawnHeight, ffaSpawn, ffaSpawnCount,
  setGateTime, hasGates, gatesOpen, gatesOpenAt,
} from './sim.js';
import { pickFfaSpawn, SPAWN_HOLD } from './ffaspawn.js';
import { useNav, navNodeAt, navFieldFrom, navField, navReachable, navWaypoint, G as navGrid } from './nav.js'; // bot navigation
import { paramsFor, heatGoal } from './botlearn.js'; // the bot brain (numbers bots play with; learned from real matches)

export { WIN_ROUNDS, ROUND_TIME, FFA_KILLS, FFA_TIME }; // live rules: they are defined in sim.js (RULES_INFO) so the dev panel can change them
export const MATCH_END_TIME = 15; // seconds players get to re-pick champion + skills after a match
export const RANGE_PLAYERS = 6; // you + 5 dummies
export const FFA_PLAYERS = 8;   // free-for-all: humans + bots
/** Custom practice-match settings, clamped. rounds = rounds to win, time = seconds per round (FFA: whole match), kills = FFA target. */
export function cleanCustom(c) {
  const n = (v, lo, hi, d) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.max(lo, Math.min(hi, Math.round(Number(v)))) : d);
  c = c && typeof c === 'object' ? c : {};
  return { rounds: n(c.rounds, 1, 7, WIN_ROUNDS), time: n(c.time, 30, 600, ROUND_TIME), kills: n(c.kills, 3, 60, FFA_KILLS), skills: c.skills !== false, hs: c.hs === true, inf: c.inf === true };
}
export const MAX_REWIND = 22; // ticks (367 ms at 60 Hz): the most a shot can be rewound, however slow the connection

// tuning (everything a skill does lives in sim.js SPELL_FIELDS and is read through num(spell, key); these are not skill numbers)
const FIRE_TOLERANCE = 0.06; // seconds
const BOT_LEAD = 0.5; // how much of its view's lag behind a moving target a bot makes up for (1 = all of it; scaled by aim skill)
const BURN_LINGER = 1.2; // hazards (lava): how long the burn lasts after stepping out
const HAZARD_BURN = 1.0;
const CREDIT_MAX = 12, CREDIT_REFILL = 1.05; // inputs a client may process: ~60/s plus a small burst (stops speed hacks that send inputs faster than real time)
const VIS_GRACE = 0.6, NEAR_REVEAL = 3.5, TRAP_REVEAL = 7, KILLER_REVEAL = 3; // visibility culling (anti wall-hack)
const REMATCH_GO = 2; // seconds left on the post-match timer once everyone voted to play again
let nextDecoyId = 1000000;

const SPELL_IDS = Object.keys(SPELLS);
const MODEL_IDS = Object.keys(MODELS);
export const DEFAULT_BOT_NAMES = ['Achilles', 'Hector', 'Ajax', 'Atalanta', 'Odysseus', 'Theseus', 'Perseus', 'Jason', 'Cassandra', 'Medea', 'Orpheus', 'Daedalus', 'Icarus', 'Penelope', 'Patroclus', 'Diomedes'];
let BOT_NAMES = [...DEFAULT_BOT_NAMES];
/** The names bots play under (the dev panel's Bot names page); an empty or bad list puts the default back. */
export function setBotNames(list) {
  const clean = [...new Set((Array.isArray(list) ? list : []).map((n) => String(n).replace(/[^\p{L}\p{N} _.'-]/gu, '').trim().slice(0, 14)).filter((n) => n.length >= 2))].slice(0, 40);
  BOT_NAMES = clean.length >= 4 ? clean : [...DEFAULT_BOT_NAMES];
  return BOT_NAMES;
}
export const getBotNames = () => BOT_NAMES;
let nextId = 1;
let nextZoneId = 1;
let botNameIdx = 0;

const rand = (a, b) => a + Math.random() * (b - a);
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const angDiff = (a, b) => {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
};
const NEUTRAL = () => ({ seq: 0, mx: 0, mz: 0, yaw: 0, pitch: 0, jump: false, shoot: false, q: false, e: false, r: false, vt: 0 });
const SLOT_FLAG = ['q', 'e', 'r'];

function newAI() {
  return {
    tgt: null, retargetT: 0, strafe: 1, strafeT: 0, seenT: 0, noiseY: 0, noiseP: 0, noiseT: 0,
    stuckT: 0, lx: 0, lz: 0, avoidT: 0, avoidDir: 1, burstT: 0.3, bursting: false,
    navCell: -1, navAt: 0, field: null, stop: false, crouchT: 0, heat: null, heatT: 0,
  };
}

function randomLoadout() {
  for (;;) {
    const out = [];
    while (out.length < SLOT_COUNT) {
      const id = pick(SPELL_IDS);
      if (!out.includes(id)) out.push(id);
    }
    if (loadoutCost(out) <= LOADOUT_BUDGET) return out;
  }
}

/** Everyone has the same stats: the model is only the body style of the player's look. */
function applyModel(p, key) {
  key = modelForTeam(key, p.team); // team matches: team 0 are Enforcers, team 1 Attackers
  const m = MODELS[key] || MODELS[DEFAULT_MODEL];
  p.model = MODELS[key] ? key : DEFAULT_MODEL;
  if (p.look) p.look.model = p.model;
  p.maxHp = m.hp;
  p.speed = m.speed;
  p.healMult = m.healMult || 1;
  p.hp = p.maxHp;
}

function clearStatuses(p) {
  p.rootT = 0; p.slowT = 0; p.burnT = 0; p.bleedT = 0; p.burnDps = 0; p.bleedDps = 0; p.bleedMove = 1; p.burnSrc = null; p.bleedSrc = null;
  p.bleedBuffT = 0; p.bindBuffT = 0; p.invulnT = 0; p.markT = 0; p.markTeam = -9; p.overT = 0; p.polyT = 0;
}

/** Bot difficulty: aim skill range per level (1 = perfect aim and fastest reactions). */
export const BOT_LEVELS = { easy: [0.2, 0.4], normal: [0.55, 0.85], hard: [0.86, 0.96], insane: [0.985, 1] };
export const BOT_LEVEL_IDS = Object.keys(BOT_LEVELS);
const botSkill = (level) => { const r = BOT_LEVELS[level] || BOT_LEVELS.normal; return rand(r[0], r[1]); };

const newMs = () => ({ shots: 0, hits: 0, heads: 0, dmg: 0, casts: 0, streak: 0, best: 0 }); // per-match recap numbers

function makePlayer(team, slot, isBot, name, level = 'normal') {
  const p = {
    id: nextId++, team, slot, isBot, ws: null, name,
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, dvx: 0, dvz: 0, dashT: 0,
    yaw: 0, pitch: 0, alive: true,
    model: DEFAULT_MODEL, look: sanitizeLook(null), maxHp: 150, speed: 7, healMult: 1, hp: 150,
    loadout: randomLoadout(), cd: [0, 0, 0], armed: -1, fireCd: 0, sKills: 0, sDeaths: 0, dHeads: 0, dDmg: 0, dCasts: 0,
    credit: CREDIT_MAX, rttMs: null, strikes: {}, flagT: {}, kicked: false, dyawHist: [], aimLog: [], spawnTick: 0, ammo: SHOT_LIMIT, shieldT: 0,
    lastSeq: 0, lastQueued: 0, queue: [], lastInput: NEUTRAL(),
    kills: 0, deaths: 0, lastHurt: -99, respawnT: 0, invulnT: 0,
    hist: [], // recent positions {n,x,y,z} for lag compensation
    ai: newAI(), skill: botSkill(level), ms: newMs(),
  };
  clearStatuses(p);
  if (isBot) { p.look = randomLook(); applyModel(p, p.look.model); }
  return p;
}

export class Room {
  /** Nobody runs out of shots: the normal rule (Shots per round is 0 in the dev panel), and always so in the practice range or when a custom match asks for it. */
  get infAmmo() { return SHOT_LIMIT <= 0 || this.freeAmmo; }
  constructor(mode, mapId = DEFAULT_MAP, opts = {}) {
    this.mode = mode;
    this.mapId = MAPS[mapId] ? mapId : DEFAULT_MAP;
    this.ranked = !!opts.ranked;
    this.botLevel = !opts.ranked && BOT_LEVELS[opts.bots] ? opts.bots : 'normal'; // ranked always uses normal bots
    this.onMatchEnd = opts.onMatchEnd || null; // (room, winnerTeam) when a ranked match ends
    this.onLeave = opts.onLeave || null;       // (room, player) just before a human is replaced by a bot
    this.onStats = opts.onStats || null;       // (room, winnerTeam) at the end of every match (account stats / XP)
    this.noStats = !!opts.noStats;             // practice range: nothing counts
    this.onRivalKill = opts.onRivalKill || null; // (room, killer, victim) human vs human, different teams
    this.onFlag = opts.onFlag || null;         // (room, player, kind, detail, 'flag'|'kick') suspicious client behaviour
    this.onForfeit = opts.onForfeit || null;   // (room, player) when a human leaves a ranked match early
    this.ffa = mode === 'ffa';
    this.private = !!opts.private; // custom practice match: solo room, never matched into by Quick Play, no stats
    this.custom = opts.custom ? cleanCustom(opts.custom) : null;
    if (this.custom) this.noStats = true;
    this.skillsOn = !this.custom || this.custom.skills;
    this.freeAmmo = !!(opts.range || (this.custom && this.custom.inf));
    this.hsOnly = !!(this.custom && this.custom.hs);
    this.range = !!opts.range; // solo practice: harmless moving dummies, infinite ammo, never ends
    this.size = this.range ? RANGE_PLAYERS : this.ffa ? FFA_PLAYERS : mode;
    this.players = [];
    this.zones = [];
    this.decoys = [];
    this.phase = 'countdown';
    this.phaseT = ROUND_START_FREEZE + 2;
    this.gateT = -1; // gate clock: seconds since the round went live (-1 = gates closed), see gate.js
    this.gateClosed = false; // this map has gates and they are not all open yet (bots wait)
    this.roundT = this.ffa ? this.ffaTime : this.roundTime;
    this.scores = [0, 0];
    this.round = 1;
    this.lastWinner = -1;
    this.winner = -1;
    this.events = [];
    this.tick = 0;
    this.time = 0;
    this.emptyT = 0;
    if (this.range) this.noStats = true;
    this.specs = new Set(); // spectator sockets (watch only, no player)
    if (this.ffa) {
      // free-for-all: every player is their own team (team === slot), so "enemy" simply means "someone else"
      for (let i = 0; i < this.size; i++) this.players.push(makePlayer(i, i, true, BOT_NAMES[botNameIdx++ % BOT_NAMES.length], this.botLevel));
    } else {
      for (const team of [0, 1]) {
        for (let i = 0; i < this.size; i++) {
          this.players.push(makePlayer(team, i, true, BOT_NAMES[botNameIdx++ % BOT_NAMES.length], this.botLevel));
        }
      }
    }
    if (this.range) { this.phaseT = 2; this.roundT = 1e9; this.players.forEach((p, i) => { p.dummy = true; p.name = `Target ${i + 1}`; }); }
    this.resetRound();
  }

  // match rules: a custom match brings its own, otherwise the live global rules (sim.js RULES_INFO) apply
  get winRounds() { return this.custom ? this.custom.rounds : WIN_ROUNDS; }
  get roundTime() { return this.custom ? this.custom.time : ROUND_TIME; }
  get ffaTime() { return this.custom ? this.custom.time : FFA_TIME; }
  get ffaKills() { return this.custom ? this.custom.kills : FFA_KILLS; }

  humans() { return this.players.filter((p) => !p.isBot); }
  hasBot() { return this.players.some((p) => p.isBot); }

  // -------------------------------------------------------------- membership
  /** opts.team: 0/1 = that team only, anything else = whichever team has fewer humans. */
  addHuman(ws, name, loadout, model, opts = {}) {
    const humanCount = [0, 0];
    for (const p of this.players) if (!p.isBot) humanCount[p.team]++;
    let order = humanCount[0] <= humanCount[1] ? [0, 1] : [1, 0];
    if (opts.team === 0 || opts.team === 1) order = [opts.team];
    if (this.ffa) order = [-1];
    for (const team of order) {
      const bot = this.players.find((p) => p.isBot && (this.ffa || p.team === team));
      if (bot) {
        bot.isBot = false;
        bot.dummy = false;
        bot.ws = ws;
        bot.name = name;
        bot.loadout = loadout;
        bot.look = sanitizeLook({ ...(opts.look || {}), model });
        applyModel(bot, bot.look.model);
        clearStatuses(bot);
        bot.queue = [];
        bot.lastSeq = 0;
        bot.lastQueued = 0;
        bot.cd = [0, 0, 0];
        bot.kills = 0;
        bot.deaths = 0;
        bot.ms = newMs();
        bot.uid = opts.uid || null;
        bot.pf = opts.pf || null; // [icon, title, titleColour, nameColour] the account is allowed to show
        bot.credit = CREDIT_MAX; bot.rttMs = null; bot.strikes = {}; bot.flagT = {}; bot.kicked = false; bot.aimLog = [];
        bot.rating = opts.rating || 1000;
        bot.startRating = bot.rating;
        this.emptyT = 0;
        return bot;
      }
    }
    return null;
  }

  /** Open slots a human could take on each team: [team0, team1]. */
  openSlots() {
    const o = [0, 0];
    for (const p of this.players) if (p.isBot) o[this.ffa ? 0 : p.team]++;
    return o;
  }

  /** Apply a champion / skill re-pick (only during the post-match window). */
  setPick(p, model, loadout) {
    if (this.phase !== 'matchEnd' || p.isBot) return false;
    const out = [];
    if (Array.isArray(loadout)) for (const id of loadout) if (SPELLS[id] && !out.includes(id) && out.length < SLOT_COUNT) out.push(id);
    if (out.length === SLOT_COUNT && loadoutCost(out) <= LOADOUT_BUDGET) p.nextLoadout = out;
    return true;
  }

  /** PLAY AGAIN vote during the post-match window. */
  setRematch(p) {
    if (this.phase !== 'matchEnd' || p.isBot) return false;
    p.rematch = true;
    return true;
  }

  removeHuman(p) {
    if (this.onLeave) this.onLeave(this, p);
    if (this.ranked && this.onForfeit && p.uid && this.phase !== 'matchEnd' && this.winner < 0) this.onForfeit(this, p);
    p.uid = null;
    p.pf = null;
    p.tk = null;
    p.isBot = true;
    p.ws = null;
    p.name = BOT_NAMES[botNameIdx++ % BOT_NAMES.length];
    p.ai = newAI();
    p.skill = botSkill(this.botLevel);
    p.queue = [];
  }

  queueInput(p, m) {
    const n = (v, lo, hi) => clamp(Number.isFinite(+v) ? +v : 0, lo, hi);
    const seq = m.seq | 0;
    if (seq <= p.lastQueued) return;
    p.lastQueued = seq;
    p.queue.push({
      seq,
      mx: n(m.mx, -1, 1), mz: n(m.mz, -1, 1),
      yaw: n(m.yaw, -1e4, 1e4), pitch: n(m.pitch, -1.55, 1.55),
      jump: !!m.jump, crouch: !!m.crouch, shoot: !!m.shoot, q: !!m.q, e: !!m.e, r: !!m.r,
      vt: Number.isFinite(+m.vt) ? +m.vt : 0, // server tick the shooter was looking at
      sf: m.sf === undefined ? 1 : n(m.sf, 0, 1), // how far the shooter's picture was between their last two steps
    });
    if (p.queue.length > 20) { p.queue.shift(); this.strike(p, 'flood', 10, 150, 600, 'sending inputs faster than real time'); }
  }

  /** Count a suspicious event; flag it (and eventually ask to kick) when it keeps happening inside a time window. */
  strike(p, kind, windowSec, flagAt, kickAt, detail) {
    if (p.isBot || p.tk || this.range) return; // (p.tk: a dev playing a bot)
    const arr = p.strikes[kind] || (p.strikes[kind] = []);
    const t = this.time;
    arr.push(t);
    while (arr.length && arr[0] < t - windowSec) arr.shift();
    if (arr.length >= flagAt && t - (p.flagT[kind] === undefined ? -999 : p.flagT[kind]) > 30) {
      p.flagT[kind] = t;
      if (this.onFlag) this.onFlag(this, p, kind, detail, 'flag');
    }
    if (arr.length >= kickAt && !p.kicked) {
      p.kicked = true;
      if (this.onFlag) this.onFlag(this, p, kind, detail, 'kick');
    }
  }

  /** rayWalls as the shooter saw the gates: a shot is judged against the gate clock of the moment on its screen (`vt`, like the enemies it is rewound to). */
  rayWallsAt(vt, ox, oy, oz, dx, dy, dz, maxT) {
    if (!hasGates() || this.gateT < 0 || !(vt > 0)) return rayWalls(ox, oy, oz, dx, dy, dz, maxT);
    setGateTime(this.gateT - clamp(this.tick - vt, 0, MAX_REWIND) * DT);
    const t = rayWalls(ox, oy, oz, dx, dy, dz, maxT);
    setGateTime(this.gateT);
    return t;
  }

  /** Rewind limit for a shot: what this player's measured round trip could really explain (plus a margin). */
  clampVt(p, vt) {
    if (!(vt > 0)) return vt;
    const rtt = p.rttMs == null ? 150 : p.rttMs;
    // what the shooter's screen can be behind the server: the round trip, the 80 ms the client draws others in the past, a snapshot gap and some jitter
    const back = Math.min(MAX_REWIND, Math.ceil((rtt + 80 + 34 + 40) / (DT * 1000)));
    return Math.max(vt, this.tick - back);
  }

  /** Aim statistics: a long run of near-perfect headshots is logged for a human to look at (never an automatic ban). */
  aimStat(p, hit) {
    p.aimLog.push(hit ? (hit.head ? 2 : 1) : 0);
    if (p.aimLog.length >= 20) {
      const hits = p.aimLog.filter((v) => v > 0).length, heads = p.aimLog.filter((v) => v === 2).length;
      p.aimLog.length = 0;
      if (hits >= 19 && heads >= 14) { if (this.onFlag) this.onFlag(this, p, 'aim', `${hits}/20 hits, ${heads} headshots`, 'flag'); }
    }
    if (hit && this.tick - p.spawnTick > 60) {
      const mx = Math.max(0, ...p.dyawHist);
      if (mx > 2.2) this.strike(p, 'snap', 600, 4, 1e9, `view snapped ${mx.toFixed(1)} rad right before a hit`);
    }
  }

  // -------------------------------------------------------------- rounds
  resetRound() {
    useMap(this.mapId);
    this.gateT = -1; setGateTime(-1); // the gates close again while everybody is back at the spawns
    const startPlaced = []; this.spawnHeld = [];
    for (const p of this.players) {
      let sp;
      if (this.ffa) {
        const f = this.ffaPlace(p, startPlaced); // spread the starting spots around the map: each one the farthest from those already taken
        sp = { x: f.x, z: f.z, yaw: Math.atan2(f.x, f.z) };
        startPlaced.push({ x: f.x, z: f.z });
      } else sp = spawnPoint(p.team, p.slot);
      p.respawnT = 0;
      p.x = sp.x; p.y = spawnHeight(sp.x, sp.z); p.z = sp.z;
      unstick(p); // a spawn point that a wider body (Body radius rule) or an edited map puts inside cover
      p.vx = p.vy = p.vz = 0; p.crouch = false; p.ck = 0; p.eye = null; p.eh = p.px = p.py = p.pz = undefined;
      p.dvx = p.dvz = 0; p.dashT = 0;
      p.yaw = sp.yaw; p.pitch = 0; p.spawnTick = this.tick; p.dyawHist.length = 0;
      if (MODELS[p.model]) p.maxHp = MODELS[p.model].hp; // live Max health rule
      p.hp = p.maxHp; p.alive = true;
      p.cd = [0, 0, 0]; p.armed = -1; p.fireCd = 0; p.ammo = SHOT_LIMIT; p.shieldT = 0;
      clearStatuses(p);
      p.queue = [];
      p.hist = [];
      p.lastInput = NEUTRAL();
      p.lastInput.yaw = p.yaw;
      p.ai = newAI();
      p.ai.lx = p.x; p.ai.lz = p.z;
    }
    this.zones = [];
    this.decoys = [];
    this.roundT = this.ffa ? this.ffaTime : this.roundTime;
  }

  endRound(w) {
    if (w >= 0) this.scores[w]++;
    this.lastWinner = w;
    this.events.push({ k: 'round', w });
    if (w >= 0 && this.scores[w] >= this.winRounds) {
      this.phase = 'matchEnd';
      this.phaseT = MATCH_END_TIME;
      this.winner = w;
      if (this.ranked && this.onMatchEnd) this.onMatchEnd(this, w);
      if (this.onStats && !this.noStats) this.onStats(this, w);
    } else {
      this.phase = 'roundEnd';
      this.phaseT = ROUND_END_TIME;
    }
  }

  /** FFA: finish the match; the winner is the player with the most kills (fewest deaths breaks ties). */
  endFfa() {
    let best = null;
    for (const p of this.players) {
      if (!best || p.kills > best.kills || (p.kills === best.kills && p.deaths < best.deaths)) best = p;
    }
    this.winner = best ? best.team : -1;
    this.lastWinner = this.winner;
    this.phase = 'matchEnd';
    this.phaseT = MATCH_END_TIME;
    this.events.push({ k: 'round', w: this.winner });
    if (this.onStats && !this.noStats) this.onStats(this, this.winner);
  }

  /** Is the player somewhere the spawns cannot walk to (the flat ground outside the map, a sealed pocket)? */
  outsideInterior(p) {
    const list = MAPS[this.mapId].ffaSpawns || [];
    if (!list.length) return false;
    // Only clearly outside counts: beyond the box around every spawn (plus a margin of the map's own size), i.e. out on the flat ground past the
    // map's outer walls. Anything inside that box is left alone, however odd the spot, so nobody is ever teleported out of a legitimate place.
    if (!this._box || this._box.id !== this.mapId) {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const s of list) { x0 = Math.min(x0, s.x); x1 = Math.max(x1, s.x); z0 = Math.min(z0, s.z); z1 = Math.max(z1, s.z); }
      this._box = { id: this.mapId, x0: x0 - 18, x1: x1 + 18, z0: z0 - 18, z1: z1 + 18 };
    }
    const b = this._box;
    return p.x < b.x0 || p.x > b.x1 || p.z < b.z0 || p.z > b.z1;
  }

  /**
   * FFA: the spawn point for `p` among the map's spots. `others` are the positions it must keep away from (default: every living player); recent
   * respawns reserve their spot for a few seconds, and a spot a living enemy can see is a worse place to come back.
   */
  ffaPlace(p, others) {
    const n = ffaSpawnCount(), spots = [];
    for (let i = 0; i < n; i++) spots.push(ffaSpawn(i));
    const near = others || this.players.filter((o) => o !== p && o.alive);
    const sees = (f, o) => {
      const fy = spawnHeight(f.x, f.z) + 1.5, d = Math.hypot(o.x - f.x, o.z - f.z), dy = (o.y == null ? 0 : o.y) + 1.2 - fy, d3 = Math.hypot(d, dy);
      return d3 > 0.1 && rayWalls(f.x, fy, f.z, (o.x - f.x) / d3, dy / d3, (o.z - f.z) / d3, d3) >= d3 - 0.3;
    };
    if (!this.spawnHeld) this.spawnHeld = [];
    this.spawnHeld = this.spawnHeld.filter((h) => this.time - h.t < SPAWN_HOLD);
    const r = pickFfaSpawn(spots, near, this.spawnHeld, this.time, sees, Math.random);
    this.spawnHeld.push({ x: r.spot.x, z: r.spot.z, t: this.time });
    p.spawnFallback = r.fallback;
    return r.spot;
  }

  /** FFA: bring a dead player back at the free spawn point with the best distance from living enemies. */
  respawn(p) {
    const c = this.ffaPlace(p);
    p.x = c.x; p.y = spawnHeight(c.x, c.z); p.z = c.z;
    unstick(p);
    p.vx = p.vy = p.vz = 0; p.dvx = p.dvz = 0; p.dashT = 0; p.crouch = false; p.ck = 0; p.eye = null; p.eh = p.px = p.py = p.pz = undefined;
    p.yaw = Math.atan2(c.x, c.z); p.pitch = 0; p.spawnTick = this.tick; p.dyawHist.length = 0;
    if (MODELS[p.model]) p.maxHp = MODELS[p.model].hp;
    p.hp = p.maxHp; p.alive = true; p.fireCd = 0; p.ammo = SHOT_LIMIT;
    clearStatuses(p);
    const prot = p.spawnFallback ? Math.max(SPAWN_PROTECT, 3) + 1.5 : SPAWN_PROTECT; // no good spot: a longer protection
    p.invulnT = this.range ? 0 : prot; p.shieldT = this.range ? 0 : prot;
    p.hist = [];
    p.queue = [];
    p.ai = newAI(); p.ai.lx = p.x; p.ai.lz = p.z;
    this.events.push({ k: 'respawn', v: p.id });
  }

  // -------------------------------------------------------------- tick
  step() {
    useMap(this.mapId);
    this.tick++;
    this.time += DT;
    const dt = DT;

    if (this.phase !== 'live') {
      if (this.phase === 'matchEnd' && this.phaseT > REMATCH_GO) { // everyone pressed PLAY AGAIN: skip the rest of the wait
        const hs = this.humans();
        if (hs.length && hs.every((h) => h.rematch)) this.phaseT = REMATCH_GO;
      }
      this.phaseT -= dt;
      if (this.phaseT <= 0) {
        if (this.phase === 'countdown') {
          this.phase = 'live';
          this.phaseT = 0;
        } else if (this.phase === 'roundEnd') {
          this.round++;
          this.resetRound();
          this.phase = 'countdown';
          this.phaseT = ROUND_START_FREEZE;
        } else if (this.phase === 'matchEnd') {
          this.scores = [0, 0];
          this.round = 1;
          this.winner = -1;
          this.lastWinner = -1;
          for (const p of this.players) {
            p.kills = 0; p.deaths = 0; p.rematch = false; p.ms = newMs();
            if (p.nextLoadout) { p.loadout = p.nextLoadout; p.nextLoadout = null; }
            if (p.isBot) { p.look = randomLook(); applyModel(p, p.look.model); p.loadout = randomLoadout(); }
            if (!p.isBot) p.startRating = p.rating; // ratings may have changed at the end of the last match
          }
          this.resetRound();
          this.phase = 'countdown';
          this.phaseT = ROUND_START_FREEZE + 2;
        }
      }
    }

    // the gate clock runs from the moment the round goes live (and on through the round's end, so a gate never shuts on anybody)
    if (this.phase !== 'countdown') this.gateT = this.gateT < 0 ? 0 : this.gateT + dt;
    setGateTime(this.gateT);
    this.gateClosed = hasGates() && !gatesOpen(this.gateT);
    useNav(this.mapId, hasGates() && !this.gateClosed);

    for (const p of this.players) {
      p.fireCd = Math.max(0, p.fireCd - dt);
      for (let s = 0; s < SLOT_COUNT; s++) p.cd[s] = Math.max(0, p.cd[s] - dt);
      p.shieldT = Math.max(0, p.shieldT - dt);
      p.bleedBuffT = Math.max(0, p.bleedBuffT - dt);
      p.invulnT = Math.max(0, p.invulnT - dt);
      p.bindBuffT = Math.max(0, p.bindBuffT - dt);
      p.overT = Math.max(0, p.overT - dt);
      p.markT = Math.max(0, p.markT - dt);
      p.polyT = Math.max(0, p.polyT - dt);

      if (this.ffa && !this.range && p.alive && (this.tick + p.id * 7) % 60 === 0) { // never left outside the map (a stale spawn, a push, a teleport): only after being outside for several checks in a row, never mid-air
        if (Math.abs(p.vy) < 0.5 && this.outsideInterior(p)) { p.outN = (p.outN || 0) + 1; if (p.outN >= 6) { p.outN = 0; this.respawn(p); } } else p.outN = 0;
      }
      if (this.ffa && this.phase === 'live' && !p.alive) {
        p.respawnT -= dt;
        if (p.respawnT <= 0) this.respawn(p);
      }

      if (this.phase === 'countdown') {
        if (p.queue.length) {
          p.lastSeq = p.queue[p.queue.length - 1].seq;
          p.queue.length = 0;
        }
        continue;
      }
      if (p.isBot) {
        if (!p.alive) continue;
        const inp = this.phase === 'live' ? (p.dummy ? dummyThink(this, p, dt) : botThink(this, p, dt)) : NEUTRAL();
        if (this.phase !== 'live') inp.yaw = p.yaw;
        this.applyInput(p, inp, dt);
      } else {
        p.credit = Math.min(CREDIT_MAX, p.credit + CREDIT_REFILL);
        let n = 0;
        while (p.queue.length && n < 8 && p.credit >= 1) {
          p.credit -= 1;
          const inp = p.queue.shift();
          p.lastSeq = inp.seq;
          n++;
          if (p.alive) this.applyInput(p, inp, DT);
        }
      }
    }

    if (this.phase === 'live') {
      this.tickZones(dt);
      this.tickStatuses(dt);

      this.roundT -= dt;
      if (this.ffa) {
        let top = 0;
        for (const p of this.players) top = Math.max(top, p.kills);
        if (!this.range && (top >= this.ffaKills || this.roundT <= 0)) this.endFfa();
      } else {
        const alive = [0, 0];
        const hp = [0, 0];
        for (const p of this.players) if (p.alive) { alive[p.team]++; hp[p.team] += p.hp; }
        if (alive[0] === 0 || alive[1] === 0 || this.roundT <= 0) {
          let w = -1;
          if (alive[0] === 0 && alive[1] === 0) w = -1;
          else if (alive[1] === 0) w = 0;
          else if (alive[0] === 0) w = 1;
          else if (hp[0] !== hp[1]) w = hp[0] > hp[1] ? 0 : 1;
          this.endRound(w);
        }
      }
    } else {
      if (this.zones.length) this.zones.length = 0;
      if (this.decoys.length) this.decoys.length = 0;
    }

    // Record positions so shots can be rewound to what the shooter saw.
    for (const p of this.players) {
      p.hist.push({ n: this.tick, x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, vx: p.vx + (p.dashT > 0 ? p.dvx : 0), vz: p.vz + (p.dashT > 0 ? p.dvz : 0), ck: p.ck || 0 });
      if (p.hist.length > MAX_REWIND + 16) p.hist.shift();
    }

    // (the server clears `events` after every snapshot broadcast, humans or not)
    if (!this.players.some((p) => !p.isBot)) this.emptyT += dt;
  }

  applyInput(p, inp, dt) {
    p.lastInput = inp;
    if (!p.isBot) { p.dyawHist.push(Math.abs(angDiff(inp.yaw, p.yaw))); if (p.dyawHist.length > 4) p.dyawHist.shift(); }
    p.eye = p.isBot ? null : eyeAt(p, inp.sf); // a shot leaves from where the picture was when they clicked, before this step moved them on
    stepPlayer(p, inp, dt);
    p.yaw = inp.yaw;
    p.pitch = inp.pitch;
    if (this.phase !== 'live' || !p.alive || p.polyT > 0) { p.armed = -1; return; } // polymorphed: no shooting, no skills
    if (!p.isBot) {
      inp.vt = this.clampVt(p, inp.vt);
      if (inp.shoot && p.fireCd > FIRE_INTERVAL * 0.35) this.strike(p, 'rapid', 10, 6, 25, 'firing while the weapon is still reloading');
    }
    // skill keys first, so a key and a click that arrive together act in the order the player meant
    for (let s = 0; s < SLOT_COUNT; s++) {
      if (!inp[SLOT_FLAG[s]] || !this.skillsOn) continue;
      const sp = SPELLS[p.loadout[s]];
      if (sp && (sp.aim || sp.buff) && !p.isBot) { // aimed skill: the key arms it (press again to put it away), the next shot fires it
        if (p.armed === s) p.armed = -1;
        else if (p.cd[s] <= 0) p.armed = s;
      } else if (p.cd[s] <= 0) this.cast(p, s, inp);
    }
    // small tolerance: semi-auto clients send one shot per click, so a packet landing a tick early must not be dropped
    if (inp.shoot && p.fireCd <= FIRE_TOLERANCE) {
      if (p.armed >= 0 && SPELLS[p.loadout[p.armed]]?.buff) { // buff skill: the shot is a normal one, and carries the buff
        if (p.ammo > 0 || this.infAmmo) {
          const slot = p.armed; p.armed = -1;
          if (p.cd[slot] <= 0) this.cast(p, slot, inp);
          this.shoot(p, inp);
        }
      } else if (p.armed >= 0) this.fireArmed(p, inp);
      else if (p.ammo > 0 || this.infAmmo) this.shoot(p, inp);
    }
  }

  /** The shot that carries an armed skill: costs the shot cooldown but no ammo; the skill itself lands where the shot lands. */
  fireArmed(p, inp) {
    const slot = p.armed;
    p.armed = -1;
    if (!SPELLS[p.loadout[slot]] || p.cd[slot] > 0) return;
    p.fireCd = FIRE_INTERVAL;
    const [dx, dy, dz] = lookDir(inp.yaw, inp.pitch);
    const { x: ox, y: oy, z: oz } = p.eye || eyeAt(p);
    const tWall = Math.min(this.rayWallsAt(inp.vt, ox, oy, oz, dx, dy, dz, RANGE), RANGE);
    const best = this.firstEnemyHit(p, ox, oy, oz, dx, dy, dz, tWall, inp.vt);
    let t = best ? best.t : tWall;
    if (!best && dy < 0) t = Math.min(t, -oy / dy);
    this.events.push({ k: 'shot', id: p.id, ox: r2(ox), oy: r2(oy), oz: r2(oz), ex: r2(ox + dx * t), ey: r2(oy + dy * t), ez: r2(oz + dz * t), hit: 0, sk: p.loadout[slot] });
    this.cast(p, slot, inp, true);
  }

  /** Where a shot from `p` lands on the ground/wall (pulled back a little so things placed there are not inside a wall). */
  landing(p, inp, range) {
    const [dx, dy, dz] = lookDir(inp.yaw, inp.pitch);
    const { x: ox, y: oy, z: oz } = p.eye || eyeAt(p);
    let t = Math.min(rayWorld(ox, oy, oz, dx, dy, dz, range), range);
    if (!Number.isFinite(t)) t = range;
    const hl = Math.hypot(dx, dz) || 1;
    const back = Math.min(0.7, t);
    const spot = keepInArena({ x: ox + dx * t - (dx / hl) * back, y: 0, z: oz + dz * t - (dz / hl) * back, vx: 0, vz: 0, vy: 0 }, 1);
    resolveWalls(spot);
    return spot;
  }

  // -------------------------------------------------------------- status effects
  tickZones(dt) {
    for (const z of this.zones) {
      z.t -= dt;
      if (z.t <= 0 || z.kind === 'smoke') continue;
      if (z.kind === 'trap') {
        if (z.arm > 0) { z.arm -= dt; continue; }
        for (const o of this.players) {
          if (!o.alive || o.team === z.team || o.y > 1.4 || Math.hypot(o.x - z.x, o.z - z.z) > z.r) continue;
          o.slowT = Math.max(o.slowT, z.slow);
          z.t = 0;
          this.events.push({ k: 'trapped', v: o.id, x: r2(z.x), z: r2(z.z) });
          break;
        }
        continue;
      }
      if (z.kind === 'well') {
        for (const o of this.players) {
          if (!o.alive || o.y > 3) continue;
          const wx = z.x - o.x, wz = z.z - o.z, d = Math.hypot(wx, wz);
          if (d > z.r || d < 0.4) continue;
          const step = Math.min(z.pull * dt * (o.team === z.team ? 0.5 : 1), d - 0.3);
          o.x += (wx / d) * step; o.z += (wz / d) * step;
          resolveWalls(o); unstick(o);
          if (o.team !== z.team) o.slowT = Math.max(o.slowT, 0.3);
        }
        continue;
      }
      for (const o of this.players) {
        if (!o.alive || o.team === z.team) continue;
        if (o.y < 1.2 && Math.hypot(o.x - z.x, o.z - z.z) < z.r) this.ignite(o, z.src, z.linger, z.dps);
      }
    }
    this.zones = this.zones.filter((z) => z.t > 0);
    for (const d of this.decoys) {
      d.t -= dt;
      d.x += -Math.sin(d.yaw) * num('decoy', 'speed') * dt;
      d.z += -Math.cos(d.yaw) * num('decoy', 'speed') * dt;
      resolveWalls(d);
    }
    this.decoys = this.decoys.filter((d) => d.t > 0);
  }

  tickStatuses(dt) {
    for (const p of this.players) {
      if (!p.alive) continue;
      for (const h of HAZARDS) {
        if (p.y < 1.0 && Math.hypot(p.x - h.x, p.z - h.z) < h.r) this.ignite(p, null, HAZARD_BURN, HAZARD_DPS);
      }
      if (p.burnT > 0) {
        p.burnT -= dt;
        this.dot(p, p.burnDps * dt, p.burnSrc);
      }
      if (p.alive && p.bleedT > 0) {
        p.bleedT -= dt;
        const moving = Math.hypot(p.vx, p.vz) > 1;
        this.dot(p, p.bleedDps * (moving ? p.bleedMove : 1) * dt, p.bleedSrc);
      }
    }
  }

  ignite(victim, src, time, dps) {
    victim.burnT = Math.max(victim.burnT, time);
    victim.burnSrc = src;
    victim.burnDps = dps;
  }

  addZone(owner, x, z, r, dur, kind, extra) {
    const zone = { id: nextZoneId++, x, z, r, t: dur, max: dur, team: owner.team, src: owner, kind, ...extra }; // extra: the skill's numbers as they were when it was cast
    this.zones.push(zone);
    return zone;
  }

  /** Damage over time: no hit marker, but kills are credited to the source. */
  dot(victim, amount, src) {
    if (!victim.alive || victim.invulnT > 0) return;
    victim.hp -= amount;
    victim.lastHurt = this.time;
    if (victim.hp <= 0) this.kill(victim, src || victim, false);
  }

  kill(victim, attacker, head) {
    victim.hp = 0;
    victim.alive = false; victim.armed = -1;
    victim.deaths++;
    victim.sDeaths++;
    victim.ms.streak = 0;
    victim.respawnT = RESPAWN_TIME;
    if (attacker !== victim) {
      attacker.kills++;
      if (attacker.team !== victim.team) { attacker.ms.streak++; attacker.ms.best = Math.max(attacker.ms.best, attacker.ms.streak); }
      if (attacker.team !== victim.team && !victim.isBot) attacker.sKills++; // bot kills are worth no stats/XP
      if (attacker.team !== victim.team && !attacker.isBot && !victim.isBot && attacker.uid && victim.uid && this.onRivalKill && !this.noStats) this.onRivalKill(this, attacker, victim);
      if (attacker.team !== victim.team) attacker.ammo = Math.min(AMMO_MAX, attacker.ammo + AMMO_KILL); // a kill refills your ammo
    }
    this.events.push({ k: 'kill', a: attacker.id, v: victim.id, head: head ? 1 : 0, x: r2(victim.x), y: r2(victim.y), z: r2(victim.z) });
  }

  // -------------------------------------------------------------- combat
  shoot(p, inp) {
    p.fireCd = FIRE_INTERVAL;
    if (!this.infAmmo) p.ammo--;
    const bindShot = p.bindBuffT > 0; // Bind: this shot roots whoever it hits (used up even on a miss)
    p.bindBuffT = 0;
    const over = p.overT > 0; // Overcharge: this shot deals double damage (used up even on a miss)
    p.overT = 0;
    const [dx, dy, dz] = lookDir(inp.yaw, inp.pitch);
    const { x: ox, y: oy, z: oz } = p.eye || eyeAt(p);
    const tWall = Math.min(this.rayWallsAt(inp.vt, ox, oy, oz, dx, dy, dz, RANGE), RANGE);
    const best = this.firstEnemyHit(p, ox, oy, oz, dx, dy, dz, tWall, inp.vt);
    p.ms.shots++;
    if (best && !best.decoy) { p.ms.hits++; if (best.head) p.ms.heads++; }
    if (!p.isBot) this.aimStat(p, best && !best.decoy ? best : null);
    let t = best ? best.t : tWall;
    if (!best && dy < 0) t = Math.min(t, -oy / dy); // floor
    this.events.push({
      k: 'shot', id: p.id, ox: r2(ox), oy: r2(oy), oz: r2(oz),
      ex: r2(ox + dx * t), ey: r2(oy + dy * t), ez: r2(oz + dz * t), hit: best ? 1 : 0, bd: bindShot ? 1 : 0, oc: over ? 1 : 0,
    });
    if (best && best.decoy) { // the shot is wasted on a decoy; it pops
      this.decoys = this.decoys.filter((d) => d !== best.who);
      this.events.push({ k: 'decoypop', x: r2(best.who.x), y: r2(best.who.y), z: r2(best.who.z) });
    } else if (best) {
      if (bindShot) {
        const v = best.who;
        v.rootT = num('bind', 'time');
        v.vx = 0; v.vz = 0; v.dashT = 0; v.dvx = 0; v.dvz = 0;
        this.events.push({ k: 'bound', v: v.id });
      }
      this.damage(best.who, this.hsOnly && !best.head ? 0 : (best.head ? HEAD_DMG : BODY_DMG) * (over ? num('overcharge', 'mult') : 1), p, best.head, over ? 'oc' : bindShot ? 'bd' : p.bleedBuffT > 0 ? 'bl' : '');
      this.onRifleHit(p, best.who);
    }
  }

  /** Nearest living enemy along the ray (enemies rewound to the shooter's view time). */
  firstEnemyHit(p, ox, oy, oz, dx, dy, dz, maxT, vt, radius) {
    let best = null;
    for (const o of this.players) {
      if (o.team === p.team || !o.alive) continue;
      const r = rayPlayer(ox, oy, oz, dx, dy, dz, this.rewound(o, vt), radius);
      if (r && r.t < maxT && (!best || r.t < best.t)) best = { t: r.t, head: r.head, who: o };
    }
    if (radius === undefined) { // rifle shots can also hit enemy decoys (Shockwave passes through them)
      for (const d of this.decoys) {
        if (d.team === p.team) continue;
        const r = rayPlayer(ox, oy, oz, dx, dy, dz, d);
        if (r && r.t < maxT && (!best || r.t < best.t)) best = { t: r.t, head: false, who: d, decoy: true };
      }
    }
    return best;
  }

  /** On-hit effects from Barbed Rounds. */
  onRifleHit(p, v) {
    if (!v.alive) return;
    if (p.bleedBuffT > 0) { v.bleedT = num('barbed', 'time'); v.bleedSrc = p; v.bleedDps = num('barbed', 'dps'); v.bleedMove = num('barbed', 'moving'); }
  }

  /** How player `o` stood at (fractional) server tick `vt`: place, turn, lean and crouch; as they are now when vt is missing. */
  rewound(o, vt) {
    const h = o.hist, t = clamp(vt, this.tick - MAX_REWIND, this.tick); if (!(vt > 0) || !h.length) return o;
    let i = h.length - 1; while (i > 0 && h[i].n > t) i--;
    const a = h[i], b = h[i + 1] && Math.hypot(h[i + 1].x - h[i].x, h[i + 1].z - h[i].z) < 2.2 ? h[i + 1] : null /* blinked away in between */, f = b && b.n > a.n ? clamp((t - a.n) / (b.n - a.n), 0, 1) : 0, q = (k) => (b ? a[k] + (b[k] - a[k]) * f : a[k]);
    return { model: o.model, x: q('x'), y: q('y'), z: q('z'), yaw: b ? a.yaw + angDiff(b.yaw, a.yaw) * f : a.yaw, pitch: q('pitch'), vx: q('vx'), vz: q('vz'), ck: q('ck') };
  }

  damage(victim, amount, attacker, head, tag) {
    if (!victim.alive || victim.invulnT > 0) return;
    if (victim.shieldT > 0) amount *= 1 - num('shield', 'reduce') / 100; // Shield: blocks part of the damage
    if (attacker !== victim && attacker.team !== victim.team && !victim.isBot) { // daily-challenge tallies (bots are worth nothing)
      attacker.dDmg += Math.max(0, Math.min(amount, victim.hp));
      if (head) attacker.dHeads++;
    }
    if (attacker !== victim && attacker.team !== victim.team) attacker.ms.dmg += Math.max(0, Math.min(amount, victim.hp));
    victim.hp -= amount;
    victim.lastHurt = this.time;
    if (attacker !== victim) { victim.lastAtkId = attacker.id; victim.lastAtkT = this.time; }
    const tg = tag === 'oc' || tag === 'bd' ? tag : victim.shieldT > 0 ? 'sh' : tag; // what kind of hit it was, for the sound
    this.events.push({ k: 'hit', a: attacker.id, v: victim.id, dmg: Math.round(amount), head: head ? 1 : 0, ...(tg ? { tg } : {}) });
    if (victim.hp <= 0) this.kill(victim, attacker, head);
  }

  cast(p, slot, inp, aimed = false) {
    const id = p.loadout[slot];
    const spell = SPELLS[id];
    if (!spell) return;
    p.cd[slot] = spell.cd;
    p.dCasts++;
    p.ms.casts++;
    const ev = { k: 'spell', id: p.id, s: id, x: r2(p.x), y: r2(p.y), z: r2(p.z) };
    const [dx, dy, dz] = lookDir(inp.yaw, inp.pitch);
    const { x: ox, y: oy, z: oz } = p.eye || eyeAt(p);

    switch (id) {
      case 'dash': {
        const s = Math.sin(inp.yaw), c = Math.cos(inp.yaw);
        let wx = -s * inp.mz + c * inp.mx, wz = -c * inp.mz - s * inp.mx;
        const l = Math.hypot(wx, wz);
        if (l < 0.01) { wx = -s; wz = -c; } else { wx /= l; wz /= l; }
        const dt2 = num('dash', 'time'), sp2 = num('dash', 'dist') / dt2;
        p.dvx = wx * sp2; p.dvz = wz * sp2; p.dashT = dt2;
        break;
      }
      case 'shield':
        p.shieldT = num('shield', 'time');
        break;
      case 'heal':
        p.hp = Math.min(p.maxHp, p.hp + num('heal', 'amount') * p.healMult);
        break;
      case 'shockwave': { // aimed shot: pushes the first enemy hit straight back, no damage
        const range = num('shockwave', 'range');
        const tWall = Math.min(rayWalls(ox, oy, oz, dx, dy, dz, range), range);
        const best = this.firstEnemyHit(p, ox, oy, oz, dx, dy, dz, tWall, inp.vt, num('shockwave', 'radius'));
        let t = best ? best.t : tWall;
        if (!best && dy < 0) t = Math.min(t, -oy / dy);
        if (best) {
          const v = best.who;
          const hl = Math.hypot(dx, dz) || 1;
          v.dvx = (dx / hl) * num('shockwave', 'push'); v.dvz = (dz / hl) * num('shockwave', 'push'); v.dashT = num('shockwave', 'time'); v.vy = 4;
          this.events.push({ k: 'pushed', v: v.id });
        }
        ev.ox = r2(ox); ev.oy = r2(oy); ev.oz = r2(oz);
        ev.ex = r2(ox + dx * t); ev.ey = r2(oy + dy * t); ev.ez = r2(oz + dz * t);
        ev.hit = best ? 1 : 0;
        break;
      }
      case 'pushback': { // radial blast: shoves every enemy within range away from you, no damage
        let n = 0;
        for (const o of this.players) {
          if (o.team === p.team || !o.alive) continue;
          let ddx = o.x - p.x, ddz = o.z - p.z;
          const dd = Math.hypot(ddx, ddz);
          if (dd > num('pushback', 'radius') || Math.abs(o.y - p.y) > 3) continue;
          if (dd < 0.05) { ddx = -Math.sin(inp.yaw); ddz = -Math.cos(inp.yaw); } else { ddx /= dd; ddz /= dd; }
          o.dvx = ddx * num('pushback', 'push'); o.dvz = ddz * num('pushback', 'push'); o.dashT = num('pushback', 'time'); o.vy = 3;
          o.rootT = 0;
          this.events.push({ k: 'pushed', v: o.id });
          n++;
        }
        ev.r = num('pushback', 'radius');
        ev.n = n;
        break;
      }
      case 'bind': p.bindBuffT = num('bind', 'window'); break; // next rifle shot roots its target
      case 'firepool': {
        const range = num('firepool', 'range'), radius = num('firepool', 'radius');
        let t = Math.min(rayWorld(ox, oy, oz, dx, dy, dz, range), range);
        if (!Number.isFinite(t)) t = range;
        const { x: px, z: pz } = keepInArena({ x: ox + dx * t, z: oz + dz * t }, 1);
        this.addZone(p, px, pz, radius, num('firepool', 'time'), undefined, { dps: num('firepool', 'dps'), linger: num('firepool', 'linger') });
        ev.tx = r2(px); ev.tz = r2(pz); ev.r = radius;
        break;
      }
      case 'nova':
        for (const o of this.players) {
          if (o.team === p.team || !o.alive) continue;
          if (Math.hypot(o.x - p.x, o.z - p.z) > num('nova', 'radius') || Math.abs(o.y - p.y) > 3) continue;
          o.slowT = num('nova', 'slow');
          if (num('nova', 'damage') > 0) this.damage(o, num('nova', 'damage'), p, false, 'nv');
        }
        ev.r = num('nova', 'radius');
        break;
      case 'barbed': p.bleedBuffT = num('barbed', 'window'); break;
      case 'blink': {
        const hx = -Math.sin(inp.yaw), hz = -Math.cos(inp.yaw);
        const bd = num('blink', 'dist');
        const wall = Math.min(rayWalls(p.x, 0.5, p.z, hx, 0, hz, bd + 1), rayWalls(p.x, 1.3, p.z, hx, 0, hz, bd + 1));
        const dist = Math.max(0, Math.min(bd, wall - PLAYER_R - 0.15));
        ev.fx = ev.x; ev.fz = ev.z;
        p.x += hx * dist; p.z += hz * dist;
        resolveWalls(p); unstick(p);
        p.vx *= 0.3; p.vz *= 0.3;
        ev.x = r2(p.x); ev.z = r2(p.z); ev.tx = ev.x; ev.tz = ev.z;
        break;
      }
      case 'grapple': {
        const gr = num('grapple', 'range'), gs = num('grapple', 'speed');
        const t = rayWalls(ox, oy, oz, dx, dy, dz, gr);
        if (!Number.isFinite(t) || t > gr) { p.cd[slot] = 1; return; } // nothing to hook: no cooldown spent
        const px = ox + dx * t, py = oy + dy * t, pz = oz + dz * t;
        const hl = Math.hypot(px - p.x, pz - p.z) || 1;
        const move = Math.max(0.1, Math.min(0.55 * Math.max(1, gr / 28), (hl - 1.3) / gs));
        p.dvx = ((px - p.x) / hl) * gs; p.dvz = ((pz - p.z) / hl) * gs; p.dashT = move;
        p.vy = clamp((py - p.y) * 2.2, 2.5, 9);
        ev.ox = r2(ox); ev.oy = r2(oy - 0.25); ev.oz = r2(oz); ev.ex = r2(px); ev.ey = r2(py); ev.ez = r2(pz);
        break;
      }
      case 'smoke': {
        const range = num('smoke', 'range');
        let t = Math.min(rayWorld(ox, oy, oz, dx, dy, dz, range), range);
        if (!Number.isFinite(t)) t = range;
        const { x: px, z: pz } = keepInArena({ x: ox + dx * t, z: oz + dz * t }, 1);
        this.addZone(p, px, pz, num('smoke', 'radius'), num('smoke', 'time'), 'smoke');
        ev.tx = r2(px); ev.tz = r2(pz); ev.r = num('smoke', 'radius');
        break;
      }
      case 'decoy': {
        const at = aimed ? this.landing(p, inp, num('decoy', 'range')) : p;
        this.decoys.push({ id: nextDecoyId++, x: at.x, y: at.y, z: at.z, yaw: inp.yaw, pitch: 0, t: num('decoy', 'time'), team: p.team, model: p.model, look: p.look, crouch: false, ck: 0, vx: 0, vz: 0, hist: [] });
        ev.tx = r2(at.x); ev.tz = r2(at.z);
        break;
      }
      case 'slowtrap': {
        const at = aimed ? this.landing(p, inp, num('slowtrap', 'range')) : p;
        const mine = this.zones.filter((z) => z.kind === 'trap' && z.src === p);
        while (mine.length >= num('slowtrap', 'max')) { const old = mine.shift(); old.t = 0; }
        this.addZone(p, at.x, at.z, num('slowtrap', 'radius'), num('slowtrap', 'time'), 'trap', { slow: num('slowtrap', 'slow') }).arm = num('slowtrap', 'arm');
        ev.tx = r2(at.x); ev.tz = r2(at.z); ev.r = num('slowtrap', 'radius');
        break;
      }
      case 'mark': {
        const range = num('mark', 'range');
        const tWall = Math.min(rayWalls(ox, oy, oz, dx, dy, dz, range), range);
        const best = this.firstEnemyHit(p, ox, oy, oz, dx, dy, dz, tWall, inp.vt, num('mark', 'radius'));
        if (!best) { p.cd[slot] = 1; return; } // nobody under the crosshair: no cooldown spent
        best.who.markT = num('mark', 'time'); best.who.markTeam = p.team;
        this.events.push({ k: 'marked', v: best.who.id });
        break;
      }
      case 'gravity': {
        const range = num('gravity', 'range');
        let t = Math.min(rayWorld(ox, oy, oz, dx, dy, dz, range), range);
        if (!Number.isFinite(t)) t = range;
        const { x: px, z: pz } = keepInArena({ x: ox + dx * t, z: oz + dz * t }, 1);
        this.addZone(p, px, pz, num('gravity', 'radius'), num('gravity', 'time'), 'well', { pull: num('gravity', 'pull') });
        ev.tx = r2(px); ev.tz = r2(pz); ev.r = num('gravity', 'radius');
        break;
      }
      case 'polymorph': {
        const range = num('polymorph', 'range');
        const tWall = Math.min(rayWalls(ox, oy, oz, dx, dy, dz, range), range);
        const best = this.firstEnemyHit(p, ox, oy, oz, dx, dy, dz, tWall, inp.vt, num('polymorph', 'radius'));
        let t = best ? best.t : tWall;
        if (!best && dy < 0) t = Math.min(t, -oy / dy);
        ev.ox = r2(ox); ev.oy = r2(oy); ev.oz = r2(oz);
        ev.ex = r2(ox + dx * t); ev.ey = r2(oy + dy * t); ev.ez = r2(oz + dz * t);
        ev.hit = best ? 1 : 0;
        if (best) {
          const v = best.who;
          v.polyT = num('polymorph', 'time'); v.armed = -1; v.bindBuffT = 0; v.bleedBuffT = 0; v.overT = 0;
          this.events.push({ k: 'poly', v: v.id });
        }
        break;
      }
      case 'overcharge': p.overT = num('overcharge', 'window'); break; // next rifle shot deals double damage
      default: break;
    }
    this.events.push(ev);
  }

  // -------------------------------------------------------------- network payloads
  snapshot() {
    return {
      t: 's', ...(this.paused ? { pz: 1 } : {}), n: this.tick, ph: this.phase, pt: r2(this.phaseT), rt: Math.round(this.roundT * 10) / 10,
      rv: this.phase === 'matchEnd' ? this.humans().filter((h) => h.rematch).length : 0, rh: this.humans().length,
      ...(this.gateT >= 0 && hasGates() ? { gt: r2(Math.min(this.gateT, gatesOpenAt() + 0.5)) } : {}), sc: this.scores, rd: this.round, lw: this.lastWinner, w: this.winner, mode: this.mode, ffa: this.ffa ? 1 : 0, kt: this.ffaKills, wr: this.winRounds,
      ...(this.phase === 'matchEnd' ? { rc: this.players.map((p) => ({ id: p.id, sh: p.ms.shots, hi: p.ms.hits, hd: p.ms.heads, dm: Math.round(p.ms.dmg), cs: p.ms.casts, bs: p.ms.best })) } : {}),
      p: this.players.map((p) => ({
        ...(p.pf ? { pf: p.pf } : {}), id: p.id, tm: p.team, n: p.name, b: p.isBot || p.tk ? 1 : 0, md: p.model, lk: encodeLook(p.look),
        x: r3(p.x), y: r3(p.y), z: r3(p.z), yaw: r3(p.yaw), pit: r3(p.pitch),
        ...(p.ck ? { ck: r2(p.ck) } : {}), hp: Math.ceil(p.hp), mh: p.maxHp, a: p.alive ? 1 : 0, sh: p.shieldT > 0 ? 1 : 0,
        sf: (p.rootT > 0 ? 1 : 0) | (p.slowT > 0 ? 2 : 0) | (p.burnT > 0 ? 4 : 0) | (p.bleedT > 0 ? 8 : 0) | (p.crouch ? 16 : 0) | (p.polyT > 0 ? 32 : 0) | (p.alive && p.cd.some((c) => c <= 0.05) ? 64 : 0), // 64: a skill is ready (the other hand comes up to hold the pistol)
        bf: (p.bleedBuffT > 0 ? 2 : 0) | (p.overT > 0 ? 4 : 0) | (p.bindBuffT > 0 ? 8 : 0),
        mk: p.markT > 0 ? p.markTeam + 2 : 0, // team that marked this player (+2 so 0 means unmarked)
        am: this.infAmmo ? -1 : p.ammo, // rounds left (the ammo bar on the name plate); -1 = unlimited
        ...(p.alive && p.armed >= 0 && p.loadout[p.armed] ? { ak: p.loadout[p.armed] } : {}), // the skill this player has armed and not yet fired (the cast bar)
        k: p.kills, d: p.deaths,
      })),
      zn: this.zones.map((z) => ({ id: z.id, x: r2(z.x), z: r2(z.z), r: z.r, t: r2(z.t), m: z.max, k: z.kind === 'smoke' ? 1 : z.kind === 'trap' ? 2 : z.kind === 'well' ? 3 : 0, tm: z.team })),
      dc: this.decoys.map((d) => ({ id: d.id, tm: d.team, md: d.model, lk: encodeLook(d.look), x: r3(d.x), y: r3(d.y), z: r3(d.z), yaw: r3(d.yaw), pit: 0 })),
      ev: this.events,
    };
  }

  // -------------------------------------------------------------- visibility (anti wall-hack)
  /** Can anyone on `viewer`'s side see enemy `o` (or is it close, marked or the one shooting them)? */
  canReveal(viewer, pov, o) {
    if (o.markT > 0 && o.markTeam === viewer.team) return true; // Mark shows them through walls
    if (viewer.lastAtkId === o.id && this.time - viewer.lastAtkT < (viewer.alive ? KILLER_REVEAL : KILLER_REVEAL + 2)) return true; // whoever just hit you (kill-cam)
    for (const s of pov) {
      const dx = o.x - s.x, dz = o.z - s.z, d = Math.hypot(dx, dz);
      if (d < NEAR_REVEAL) return true;
      const ox = s.x, oy = s.y + eyeH(s), oz = s.z;
      const px = -dz / (d || 1), pz = dx / (d || 1); // sideways, so a body edge sticking out from behind a corner counts
      for (const side of [0, 0.8, -0.8]) {
        for (const h of [1.5, 0.8]) {
          const tx = o.x + px * side, ty = o.y + h, tz = o.z + pz * side;
          const vx = tx - ox, vy = ty - oy, vz = tz - oz, len = Math.hypot(vx, vy, vz) || 1;
          if (rayWalls(ox, oy, oz, vx / len, vy / len, vz / len, len) >= len - 0.05) return true;
        }
      }
    }
    return false;
  }

  /** The snapshot as `viewer` is allowed to know it: enemies they cannot see are sent without their position. */
  viewSnapshot(snap, viewer) {
    if (this.range || !viewer) return snap;
    const mem = viewer.vis || (viewer.vis = new Map());
    const byId = new Map(this.players.map((p) => [p.id, p]));
    const live = this.phase === 'live';
    let pov = [viewer];
    if (!this.ffa) {
      pov = this.players.filter((o) => o.team === viewer.team && o.alive);
      if (!pov.length) pov = [viewer];
    }
    const out = snap.p.map((sp) => {
      const o = byId.get(sp.id);
      const friendly = o === viewer || (!this.ffa && o.team === viewer.team);
      if (friendly || !live || !o.alive || this.canReveal(viewer, pov, o)) {
        mem.set(sp.id, { x: sp.x, y: sp.y, z: sp.z, yaw: sp.yaw, pit: sp.pit, t: this.time });
        return sp;
      }
      const m = mem.get(sp.id);
      if (m && this.time - m.t < VIS_GRACE) return sp; // just stepped out of sight: keep showing them for a moment
      return { ...sp, x: m ? m.x : 0, y: m ? m.y : -50, z: m ? m.z : 0, yaw: m ? m.yaw : 0, pit: 0, sf: 0, sh: 0, bf: 0, mk: 0, am: -1, ak: undefined, hid: 1 };
    });
    const zn = snap.zn.filter((z) => {
      if (z.k !== 2 || z.tm === viewer.team) return true; // enemy mines stay hidden until you walk close
      return Math.hypot(z.x - viewer.x, z.z - viewer.z) < TRAP_REVEAL;
    });
    const dc = snap.dc.filter((d) => {
      if (d.tm === viewer.team && !this.ffa) return true;
      return live ? this.canReveal(viewer, pov, { x: d.x, y: d.y, z: d.z, id: -1 }) : true;
    });
    return { ...snap, p: out, zn, dc };
  }

  meFor(p) {
    return {
      id: p.id, ack: p.lastSeq, ar: p.armed, rs: r2(p.alive ? 0 : Math.max(0, p.respawnT)), am: this.infAmmo ? 99 : p.ammo, cd: p.cd.map((v) => r2(v)), lo: p.loadout, md: p.model,
      st: {
        x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz, dvx: p.dvx, dvz: p.dvz, dashT: p.dashT,
        rootT: p.rootT, slowT: p.slowT, eh: p.eh, ck: p.ck,
      },
    };
  }
}

// ====================================================================== navigation grid
// 1 m cells; a cell is blocked when a player standing at its centre would touch a wall.
// Bot navigation lives in nav.js (a layered grid: the ground plus the tops of ramps and walkways). Kept under their old names here.
export { useNav, navField, navReachable };

/** How often a bot recomputes its route: bigger maps cost more per route. */
const navRefresh = () => (navGrid && navGrid.N > 70 ? 1.2 : 0.6);

// ====================================================================== bot AI
/** Practice-range targets never shoot. Each slot moves differently: stand, strafe, hop, run laps. */
function dummyThink(room, p, dt) {
  const inp = { seq: 0, mx: 0, mz: 0, yaw: p.yaw, pitch: 0, jump: false, shoot: false, q: false, e: false, r: false, vt: 0 };
  const t = room.time + p.slot * 1.9;
  switch (p.slot % 4) {
    case 1: inp.mx = Math.sin(t * 0.9) > 0 ? 1 : -1; break;                 // strafes left / right
    case 2: inp.mx = Math.sin(t * 1.3) > 0 ? 1 : -1; inp.jump = Math.sin(t * 2.6) > 0.92; break; // strafes and hops
    case 3: inp.mz = 1; inp.yaw = p.yaw + 0.9 * dt; break;                  // runs in circles
    default: break;                                                         // stands still
  }
  return inp;
}

function botThink(room, p, dt) {
  const ai = p.ai, skill = p.skill;
  const inp = { seq: 0, mx: 0, mz: 0, yaw: p.yaw, pitch: p.pitch, jump: false, crouch: false, shoot: false, q: false, e: false, r: false, vt: 0 };
  const B = paramsFor(room, p.team); // the brain's numbers for this bot's level and map

  ai.retargetT -= dt;
  if (ai.retargetT <= 0 || !ai.tgt || !ai.tgt.alive) {
    ai.retargetT = 0.6;
    let best = null, bd = Infinity;
    for (const o of room.players) {
      if (o.team === p.team || !o.alive) continue;
      const d = Math.hypot(o.x - p.x, o.z - p.z);
      if (d < bd) { bd = d; best = o; }
    }
    ai.tgt = best;
  }
  const moved = Math.hypot(p.x - ai.lx, p.z - ai.lz);
  ai.lx = p.x; ai.lz = p.z;
  const t = ai.tgt;
  if (!t) return inp;

  const dx = t.x - p.x, dz = t.z - p.z;
  const dist = Math.hypot(dx, dz);
  const ex = p.x, ey = p.y + eyeH(p), ez = p.z;
  // the view eases toward the aim point, so it trails a strafing target by (speed / turn rate); better aim leads by that much (shots hit the body, not a fat cylinder)
  const lead = skill * BOT_LEAD / Math.max(1, (BOT_TURN + skill * 8) * B.turnMul);
  const ddx = t.x - ex, ddy = t.y + (t.crouch ? 0.65 : 1.2) - ey, ddz = t.z - ez;
  const aimDy = B.headAim > 0 ? ddy + B.headAim * (headOf(t)[1] - t.y - (t.crouch ? 0.65 : 1.2)) : ddy; // 0 = chest, 1 = head
  const d3 = Math.hypot(ddx, ddy, ddz);
  const visible = rayWalls(ex, ey, ez, ddx / d3, ddy / d3, ddz / d3, d3) >= d3 - 0.3;
  ai.seenT = visible ? ai.seenT + dt : 0;

  const aimX = ddx + (t.vx || 0) * lead, aimZ = ddz + (t.vz || 0) * lead;
  const wantYaw = Math.atan2(-aimX, -aimZ);
  const wantPitch = Math.atan2(aimDy, Math.hypot(aimX, aimZ));
  let aimed = false;

  if (visible) {
    ai.noiseT -= dt;
    if (ai.noiseT <= 0) {
      ai.noiseT = 0.15;
      ai.noiseY = (Math.random() - 0.5) * 2 * (1 - skill) * BOT_NOISE_YAW;
      ai.noiseP = (Math.random() - 0.5) * 2 * (1 - skill) * BOT_NOISE_PITCH;
    }
    const turn = Math.min(1, (BOT_TURN + skill * 8) * B.turnMul * dt);
    inp.yaw = p.yaw + angDiff(wantYaw + ai.noiseY, p.yaw) * turn;
    inp.pitch = clamp(p.pitch + (wantPitch + ai.noiseP - p.pitch) * turn, -1.4, 1.4);

    const near = BOT_NEAR * B.nearMul, far = Math.max(near + 2, BOT_FAR * B.farMul);
    inp.mz = dist > far ? 1 : dist < near ? -1 : 0;
    ai.strafeT -= dt;
    if (ai.strafeT <= 0) { ai.strafeT = rand(B.strafeMin, B.strafeMax); ai.strafe = Math.random() < 0.5 ? -1 : 1; ai.stop = B.stopRate > 0 && Math.random() < B.stopRate; }
    inp.mx = ai.stop ? 0 : ai.strafe;
    if (Math.random() < B.jumpRate * dt) inp.jump = true;
    if (B.crouchRate > 0) {
      ai.crouchT -= dt;
      if (ai.crouchT <= 0 && Math.random() < B.crouchRate * dt) ai.crouchT = B.crouchHold;
      if (ai.crouchT > 0) { inp.crouch = true; inp.jump = false; }
    }

    const err = Math.abs(angDiff(wantYaw, inp.yaw)) + Math.abs(wantPitch - inp.pitch);
    aimed = err < 0.06;
    ai.burstT -= dt;
    if (ai.burstT <= 0) {
      ai.bursting = !ai.bursting;
      ai.burstT = ai.bursting ? rand(0.6, 1.1) * B.burstMul : rand(0.25, 0.65) * B.pauseMul;
    }
    inp.shoot = ai.bursting && ai.seenT > (BOT_REACT + (1 - skill) * BOT_REACT_SLOW) * B.reactMul && aimed;
  } else {
    // Chase: head for the target, steer around walls.
    if (moved < 0.03) ai.stuckT += dt; else ai.stuckT = Math.max(0, ai.stuckT - dt);
    if (ai.stuckT > 0.35) { ai.avoidT = 0.9; ai.avoidDir = Math.random() < 0.5 ? -1 : 1; ai.stuckT = 0; }
    // follow the walkable route (distance field from the target), not a straight line
    // sometimes head for a place where people fight (the brain's heat map) instead of straight at the target
    if (B.heatPull > 0) {
      ai.heatT -= dt;
      if (ai.heatT <= 0) { ai.heatT = 4; ai.heat = Math.random() < B.heatPull ? heatGoal(room.mapId) : null; }
    }
    let gx = t.x, gy = t.y, gz = t.z;
    if (ai.heat && dist > 12) {
      if (Math.hypot(ai.heat.x - p.x, ai.heat.z - p.z) < 3) { ai.heat = null; ai.heatT = 3; } else { gx = ai.heat.x; gy = 0; gz = ai.heat.z; }
    }
    const tc = navNodeAt(gx, gy, gz);
    if (!ai.field || tc !== ai.navCell || ai.navGate !== room.gateClosed || room.time - ai.navAt > navRefresh()) {
      ai.navGate = room.gateClosed; // (the route changes when the gates open)
      ai.field = navFieldFrom(tc, Infinity, navNodeAt(p.x, p.y, p.z)); // (only as far as this bot needs it)
      ai.navCell = tc;
      ai.navAt = room.time;
    }
    const wp = navWaypoint(ai.field, p.x, p.y, p.z, 10, HAZARDS);
    if (!wp && room.gateClosed) { // no way to the enemy while the gates are shut: wait where we are, looking the way we face
      inp.pitch = p.pitch * 0.9;
      inp.mz = 0;
      ai.bursting = false;
      ai.stuckT = 0;
    } else {
      let heading = wp ? Math.atan2(-(wp.x - p.x), -(wp.z - p.z)) : wantYaw;
      if (ai.avoidT > 0) { heading += ai.avoidDir * 1.2; ai.avoidT -= dt; }
      inp.yaw = p.yaw + angDiff(heading, p.yaw) * Math.min(1, 10 * dt);
      inp.pitch = p.pitch * 0.9;
      inp.mz = 1;
      ai.bursting = false;
    }
  }

  // hop over low walls that block the way (a low wall stops a ray at knee height but not at head height)
  if (inp.mz > 0 || inp.mx !== 0 || !visible) {
    const s2 = Math.sin(inp.yaw), c2 = Math.cos(inp.yaw);
    const mxw = -s2 * inp.mz + c2 * inp.mx, mzw = -c2 * inp.mz - s2 * inp.mx;
    const ml = Math.hypot(mxw, mzw);
    if (ml > 0.1) {
      const ux = mxw / ml, uz = mzw / ml;
      if (rayWalls(p.x, p.y + 0.5, p.z, ux, 0, uz, 1.1) < 1.1 && rayWalls(p.x, p.y + 1.3, p.z, ux, 0, uz, 1.5) > 1.4) inp.jump = true;
    }
  }

  for (let s = 0; s < SLOT_COUNT; s++) {
    if (p.cd[s] > 0) continue;
    const id = p.loadout[s];
    let want = false;
    const use = B[`${id}.use`]; // how eagerly the brain plays this skill (0 = never)
    const go = use === undefined || use >= 1 || Math.random() < use; // a condition that is true is acted on this tick
    const chance = (perSec) => Math.random() < perSec * dt * (use === undefined ? 1 : use);
    switch (id) {
      case 'heal': want = go && p.hp < p.maxHp * B['heal.hp']; break;
      case 'shield': want = go && visible && ai.seenT > 0.1 && room.time - p.lastHurt < B['shield.win']; break;
      case 'shockwave': want = go && visible && aimed && dist < B['shockwave.dist'] && ai.seenT > 0.2; break;
      case 'dash': want = visible && chance(B['dash.rate']); break;
      case 'pushback': want = go && visible && dist < B['pushback.dist']; break;
      case 'nova': want = go && visible && dist < B['nova.dist']; break;
      case 'bind': want = go && visible && p.bindBuffT <= 0 && dist < B['bind.dist'] && ai.seenT > 0.2; break;
      case 'firepool': want = visible && dist < B['firepool.dist'] && chance(B['firepool.rate']); break;
      case 'barbed': want = go && visible && ai.seenT > 0.2 && p.bleedBuffT <= 0 && dist < B['barbed.dist']; break;
      case 'blink': want = visible && dist > B['blink.dist'] && chance(B['blink.rate']); break;
      case 'grapple': want = visible && dist > B['grapple.dist'] && chance(B['grapple.rate']); break;
      case 'smoke': want = visible && room.time - p.lastHurt < 0.5 && chance(B['smoke.rate']); break;
      case 'decoy': want = visible && room.time - p.lastHurt < B['decoy.win'] && chance(B['decoy.rate']); break;
      case 'slowtrap': want = chance(B['slowtrap.rate']) && !visible; break;
      case 'mark': want = go && visible && aimed && dist < B['mark.dist'] && ai.seenT > 0.2; break;
      case 'gravity': want = visible && dist < B['gravity.dist'] && chance(B['gravity.rate']); break;
      case 'polymorph': want = go && visible && aimed && dist < B['polymorph.dist'] && ai.seenT > 0.2; break;
      case 'overcharge': want = go && visible && aimed && p.overT <= 0 && ai.seenT > B['overcharge.seen']; break;
      default: break;
    }
    if (want) inp[SLOT_FLAG[s]] = true;
  }
  return inp;
}
