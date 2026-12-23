import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Room, BOT_LEVEL_IDS, BOT_LEVELS, setBotNames, getBotNames, DEFAULT_BOT_NAMES } from './game.js';
import { Lobby } from './lobby.js';
import { createBotLearner, commitBrain, githubConfig, LEVELS } from './botlearn.js';
import { trainingSession } from './botsim.js';
import { emptyBrain } from './botlearn.js';
import { attachWebSocket } from './ws-lite.js';
import { createStore } from './store.js';
import { createSharedAuth, SHARED_OWNERS } from './shared-auth.js';
import { createSocial } from './social.js';
import { createPlayTime } from './playtime.js';
import { ReplayRecorder, createReplayStore, unpackReplay, REPLAY_HZ } from './replays.js';
import zlib from 'node:zlib';
import * as SIM from './sim.js';
import { createIconPacks, PACK_URL, PACK_ID, SLUG } from './iconpacks.js';
import { validateClip, clipFacts, checkSourceHead, checkSourceName, cleanClipSlots, CLIP_LIMITS, CLIP_URL, CLIP_ID } from './clipdata.js';
import { commitFiles, buildFiles, checkFiles, COMMIT_KINDS } from './ghcommit.js';
import { writeZip } from './zipread.js';
import { createAuth, makeLimiter, eloDelta, publicProfile, rankFor } from './auth.js';
import { nameAllowed, guestName, ipHash, clientIp, createModeration } from './safety.js';
import crypto from 'node:crypto';
import { cleanImport, createMapStore, MAX_IMPORTED, IMPORT_BODY_MAX } from './mapstore.js';
import { cleanLook, applyMapOff, mapAllowed, MAP_OFF, mapIdOf, MAX_PIECES, packWalls, unpackWalls } from './maps.js';
import { checkModel, checkSound, cleanName as cleanAssetName, cleanAnim, cleanActive, cleanCustomMap, LIMITS, checkImage, checkTexture, uploadBodyMax, UPLOAD_URL } from './devdata.js';
import { SKINS, skinOpen } from './skins.js';
import { applyRules, RULES_INFO, BASE_RULES, resolveProf, cleanProfPick, cleanProfText, cleanProfIcon, DT, SPELLS, MODELS, sanitizeLook, MAPS, TEAM_MAP_IDS, FFA_MAP_IDS, DEFAULT_MAP, DEFAULT_MODEL, registerCustomMap, hideCustomMap, MAX_CUSTOM_MAPS, cleanWallPiece, SLOT_COUNT, DEFAULT_LOADOUT, LOADOUT_BUDGET, loadoutCost, clampLook, levelFor, unlocksAt, MAX_LEVEL, XP_PER_KILL, XP_MATCH, XP_WIN, VERSION, dailyFor, dayKey } from './sim.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const SNAPSHOT_EVERY = 2; // ticks (60 Hz sim -> 30 Hz snapshots)
const SPEC_DELAY = Math.max(0, Number(process.env.SPEC_DELAY ?? 8)); // seconds spectators lag behind the live match
const SPEC_DELAY_SNAPS = Math.round(SPEC_DELAY * 30);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

// Only these files are ever served (everything lives in one folder, no subfolders).
const STATIC_FILES = new Set(['index.html', 'main.js', 'hall.js', 'maps-fleche.js', 'theomachy.css', 'skillicons.js', 'powerfx.js', 'hitshape.js', 'skins.js', 'godskin.js', 'stillshadow.js', 'pace.js', 'ui-tours.js', 'world.js', 'sim.js', 'maps.js', 'textures.js', 'character.js', 'weapon.js', 'godshots.js', 'favicon.svg', 'hudlayout.js', 'devpanel.js', 'devtour.js', 'soundcat.js', 'modeledit.js', 'rigkin.js', 'kinedit.js', 'modelwin.js', 'warrior.js', 'assets.js', 'devmodels.js', 'kit.js', 'modelpack.js', 'knight.js', 'devpowers.js', 'cinema.js', 'windows.js', 'staffui.js', 'mapview3d.js', 'nav.js', 'rigpose.js', 'rigfx.js', 'rigloco.js', 'shoutpose.js', 'boxeditor.js', 'rigdress.js', 'modelwin.js', 'modeledit.js', 'soundcat.js', 'viewmodel.js', 'fphands.js', 'fpedit.js', 'mapdata-dust2.js', 'ffaspawn.js', 'mapdata-ffa.js', 'maps-ffa.js', 'gate.js', 'maps-more.js', 'arenamodel.js', 'exelink.js', 'iconpackui.js', 'clipdata.js', 'clipretarget.js', 'clipplay.js', 'clipimport.js', 'clipui.js', 'glbparse.js', 'mapconv.js', 'mappak.js', 'mapimportui.js', 'mapconv-worker.js', 'firefx.js', 'skillfx.js', 'vfxdata.js', 'vfxedit.js']);

function resolveFile(urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath.split('?')[0]); } catch { return null; }
  if (p === '/') p = '/index.html';
  const name = p.slice(1);
  if (/^models\/(arenas\/)?[a-z0-9-]+\.pak$/.test(name) || /^models\/god-[a-z]+-parts\.webp$/.test(name)) return path.join(__dirname, name); // model and texture packs, and which part of a god is cloth, metal or hair (godskin.js)
  if (/^(icons|fx)\/[a-z0-9-]+\.webp$/.test(name)) return path.join(__dirname, name); // skill art and effect sheets
  return STATIC_FILES.has(name) ? path.join(__dirname, name) : null;
}

// ------------------------------------------------------------------ accounts
const store = createStore();
const botLearner = createBotLearner({ store, shipped: (() => { try { return JSON.parse(fs.readFileSync(new URL('./data/botbrain.json', import.meta.url), 'utf8')); } catch { return null; } })() });
const botLearnReady = botLearner.load().catch(() => {});
setInterval(() => { if (botLearner.dirty) botLearner.save(); }, 60000).unref();
let commitBusy = false; // one GitHub commit at a time
let botTrain = null; // the running / last bot training session
const iconPacks = createIconPacks({ store, log: async (who, what, detail) => { mod.add({ kind: 'iconpack', who, detail: `${what}: ${detail}` }); } });
const baseAuth = createAuth(store);
// SHARED_ACCOUNTS=1: sign in with the same accounts as MMO Arena (needs the shared Upstash database).
const sharedFlag = /^(1|true|yes|on)$/i.test(String(process.env.SHARED_ACCOUNTS || '').trim());
const sharedOn = sharedFlag && store.kind === 'upstash';
if (sharedFlag && !sharedOn) console.warn('SHARED_ACCOUNTS=1 needs the Upstash database; shared accounts stay off.');
const auth = sharedOn ? createSharedAuth(store, baseAuth, { prefix: process.env.ACCOUNT_PREFIX || 'wowarena:' }) : baseAuth;
const social = createSocial({ store, auth });
const PATCHES = (() => { try { return JSON.parse(fs.readFileSync(new URL('./patches.json', import.meta.url), 'utf8')); } catch { return []; } })();
const friendLimit = makeLimiter(40, 60_000); // friend calls per account per minute
const authLimit = makeLimiter(12, 60_000); // per IP per minute
const signupLimit = makeLimiter(6, 3_600_000); // new accounts per IP per hour (stops account-spam)
const loginUserLimit = makeLimiter(10, 300_000); // login tries per account per 5 min (stops distributed password guessing)

const mod = createModeration(store);
const playtime = createPlayTime(store);
const replays = createReplayStore({ kind: store.kind, dir: process.env.DATA_DIR || './data' });

// The owner(s): may wear a free-form title / icon / name colour. Set from the admin page (saved in the store) or the OWNER_USERS env var.
const ownerSet = new Set(String(process.env.OWNER_USERS || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean));
const ownerReady = (async () => { try { const j = await store.get('cfg:owners'); if (j) for (const n of JSON.parse(j)) ownerSet.add(String(n).toLowerCase()); } catch { /* ignore */ } })();
/** On the owner's own computer (scripts/dev.mjs sets LOCAL_OWNER) every page is signed in as the owner without a password. Only when nothing is hosted: accounts in local files, no Railway or
 *  Render around it, and the page was opened on this very machine under a local address, not through a proxy. Returns the name, or ''. */
const LOCAL_OWNER = store.kind !== 'upstash' && !Object.keys(process.env).some((k) => /^(RAILWAY_|RENDER)/.test(k)) ? String(process.env.LOCAL_OWNER || '').trim() : '';
function localOwnerFor(req) {
  const from = req.socket.remoteAddress || '', here = from === '::1' || /^(::ffff:)?127\./.test(from);
  return LOCAL_OWNER && here && !req.headers['x-forwarded-for'] && !req.headers.forwarded && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host || '') && (!req.headers.origin || /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.origin)) ? LOCAL_OWNER : '';
}
const isOwner = (name) => ownerSet.has(String(name || '').toLowerCase()) || (sharedOn && SHARED_OWNERS.has(String(name || '').toLowerCase()));
// Devs: accounts the owner trusts with the dev panel (skills, maps, models, sounds, animation). The owner can do everything they can.
import { hasPower, cleanGrants, powersOf, DEV_POWER_IDS } from './devpowers.js';
const devSet = new Set();
const devGrants = new Map(); // dev name -> grants (see devpowers.js)
const devPowersReady = (async () => { try { const j = await store.get('cfg:devpowers'); if (j) for (const [n, g] of Object.entries(JSON.parse(j))) devGrants.set(n, cleanGrants(g)); } catch { /* none saved */ } })();
const saveDevPowers = () => store.set('cfg:devpowers', JSON.stringify(Object.fromEntries(devGrants))).catch(() => {});
/** Whether this account may use a dev power (the owner always may). */
const can = (name, id) => isOwner(name) || (isDev(name) && hasPower(devGrants.get(String(name).toLowerCase()), id));
const devReady = (async () => { try { const j = await store.get('cfg:devs'); if (j) for (const n of JSON.parse(j)) devSet.add(String(n).toLowerCase()); } catch { /* ignore */ } })();
const isDev = (name) => devSet.has(String(name || '').toLowerCase());
const saveDevs = () => store.set('cfg:devs', JSON.stringify([...devSet])).catch(() => {});
const saveOwners = () => store.set('cfg:owners', JSON.stringify([...ownerSet])).catch(() => {});
/** The profile as sent to its own player: stats plus what they may wear and whether they are the owner. */
const profileFor = (u) => ({ ...publicProfile(u), owner: isOwner(u.username), dev: isOwner(u.username) || isDev(u.username), powers: isOwner(u.username) ? DEV_POWER_IDS : isDev(u.username) ? powersOf(devGrants.get(u.username.toLowerCase())) : [] });
const wearFor = (u) => resolveProf(u.prof, u, u.grants || [], isOwner(u.username));
// Skill balance set from the dev panel: cooldown and point cost per skill, kept in the store and applied to the shared SPELLS table
const BASE_SPELLS = Object.fromEntries(Object.entries(SPELLS).map(([id, sp]) => [id, { cd: sp.cd, cost: sp.cost, name: sp.name, desc: sp.desc }]));
let spellTune = {};
let rulesTune = {};
function applyTune(raw) {
  const out = {};
  for (const id of Object.keys(SPELLS)) {
    const o = raw && typeof raw === 'object' ? raw[id] : null;
    SPELLS[id].cd = BASE_SPELLS[id].cd; SPELLS[id].cost = BASE_SPELLS[id].cost; SPELLS[id].name = BASE_SPELLS[id].name; SPELLS[id].desc = BASE_SPELLS[id].desc; delete SPELLS[id].icon;
    if (!o) continue;
    const cd = Number(o.cd), cost = Number(o.cost);
    const e = {};
    if (Number.isFinite(cd) && cd >= 1 && cd <= 120 && cd !== BASE_SPELLS[id].cd) { SPELLS[id].cd = Math.round(cd * 10) / 10; e.cd = SPELLS[id].cd; }
    if (Number.isInteger(cost) && cost >= 1 && cost <= 5 && cost !== BASE_SPELLS[id].cost) { SPELLS[id].cost = cost; e.cost = cost; }
    if (typeof o.name === 'string' && o.name.trim() && o.name.trim().length <= 24 && o.name.trim() !== BASE_SPELLS[id].name) { SPELLS[id].name = o.name.trim(); e.name = SPELLS[id].name; }
    if (typeof o.desc === 'string' && o.desc.trim() && o.desc.trim().length <= 220 && o.desc.trim() !== BASE_SPELLS[id].desc) { SPELLS[id].desc = o.desc.trim(); e.desc = SPELLS[id].desc; }
    if (typeof o.icon === 'string' && ((UPLOAD_URL.test(o.icon.trim()) && (!PACK_URL.test(o.icon.trim()) || iconPacks.has(o.icon.trim()))) || ([...o.icon.trim()].length >= 1 && [...o.icon.trim()].length <= 4 && !o.icon.includes('/')))) { SPELLS[id].icon = o.icon.trim(); e.icon = SPELLS[id].icon; }
    if (Object.keys(e).length) out[id] = e;
  }
  spellTune = out;
}
// Map walls edited in the dev panel: kept in the store and written into the shared MAPS table (the wall lists are changed in place)
const BASE_WALLS = Object.fromEntries(Object.entries(MAPS).map(([id, m]) => [id, m.walls.map((w) => ({ ...w }))]));
const WALL_KINDS = new Set(Object.values(BASE_WALLS).flat().map((w) => w.kind).concat(['low', 'cover', 'shield']));
let mapEdits = {}; // id -> [{minX,maxX,minZ,maxZ,h,kind}]
function cleanWalls(id, raw) {
  const m = MAPS[id];
  if (!m || !Array.isArray(raw) || raw.length > MAX_PIECES) return null;
  const lim = m.size + 4, out = [];
  for (const w of raw) { const c = cleanWallPiece(w, lim); if (c.error) return null; out.push(c.wall); }
  return out;
}
function applyMapEdits(raw, fromStore = false) {
  const out = {};
  for (const id of Object.keys(MAPS)) {
    if (MAPS[id].custom) continue;
    const stale = fromStore && MAPS[id].visual && !(raw && raw._rev && raw._rev[id] === MAPS[id].visual.rev); // edits of an older layout of a map with a model are dropped
    const edited = raw && typeof raw === 'object' && !stale ? cleanWalls(id, typeof raw[id] === 'string' ? unpackWalls(raw[id]) : raw[id]) : null;
    const list = edited || BASE_WALLS[id].map((w) => ({ ...w }));
    MAPS[id].walls.length = 0; MAPS[id].walls.push(...list);
    if (edited) out[id] = edited;
  }
  mapEdits = out;
}
// what devs uploaded and chose: models and sounds (files live under asset:<id>), animation numbers, custom maps
let assetItems = []; // { id, kind: 'model'|'sound', name, type, bytes, by, t }
let assetActive = { body: null, gun: null, sounds: {} };
let animCfg = {};
let clipItems = []; // uploaded animation clips: { id, name, bytes, frames, fps, dur, loop, rootSpeed, bones, by, t }; the clip itself is store key clip:<id>
const clipIds = () => new Set(clipItems.map((c) => c.id));
/** The animation numbers with the slot settings cut down to clips that exist. */
const cleanAnimC = (raw, keep) => { const a = cleanAnim(raw); const cs = cleanClipSlots(keep !== undefined ? keep : raw && raw.clips, clipIds()); if (Object.keys(cs).length) a.clips = cs; else delete a.clips; return a; };
const saveClips = () => store.set('cfg:clips', JSON.stringify(clipItems));
let mapOffCfg = {}; // the owner's per-map switches (modes and queues), see maps.js applyMapOff
let customMaps = {}; // id -> { id, name, from, walls }
const saveAssets = () => store.set('cfg:assets', JSON.stringify({ items: assetItems, active: assetActive, anim: animCfg }));
const mapStore = createMapStore(store);
// (pieces are kept as compact text; an imported map's pieces and arena model live under their own keys, see mapstore.js)
const saveCustomMaps = async () => { for (const d of Object.values(customMaps)) if (d.imp) await mapStore.saveWalls(d.id, packWalls(d.walls)); await store.set('cfg:custommaps', JSON.stringify(Object.fromEntries(Object.entries(customMaps).map(([id, d]) => [id, { ...d, walls: d.imp ? '' : packWalls(d.walls) }])))); };
const idKinds = () => new Map(assetItems.map((a) => [a.id, a.kind]));
const tuneReady = (async () => { try {
  await devReady; await iconPacks.ready;
  const aj = await store.get('cfg:assets'); if (aj) { const a = JSON.parse(aj); assetItems = Array.isArray(a.items) ? a.items : []; assetActive = cleanActive(a.active, idKinds()); animCfg = a.anim; }
  { const cj0 = await store.get('cfg:clips'); if (cj0) { const l = JSON.parse(cj0); clipItems = Array.isArray(l) ? l.filter((c) => c && CLIP_ID.test(c.id)).slice(0, CLIP_LIMITS.total) : []; } animCfg = cleanAnimC(animCfg); }
  const cj = await store.get('cfg:custommaps'); if (cj) { customMaps = JSON.parse(cj) || {}; for (const d of Object.values(customMaps)) { if (d.imp && !d.walls) d.walls = await mapStore.loadWalls(d.id); if (typeof d.walls === 'string') d.walls = unpackWalls(d.walls); registerCustomMap(d); } }
  const oj = await store.get('cfg:mapoff'); if (oj) mapOffCfg = applyMapOff(JSON.parse(oj));
} catch { /* defaults */ } try { const j = await store.get('cfg:spelltune'); if (j) applyTune(JSON.parse(j)); const rj = await store.get('cfg:rules'); if (rj) rulesTune = applyRules(JSON.parse(rj)); const mj = await store.get('cfg:mapedits'); if (mj) applyMapEdits(JSON.parse(mj), true); } catch { /* defaults */ } })();

// ---- staff tools state (each kept in the store): maintenance mode, notes and requests, suggestions, HUD default, bot levels and names
let maint = { on: false, text: '' };
let notes = []; // { id, by, text, at, done }
let suggestions = []; // { id, by, text, at }
let hudDefault = null; // saved as cfg:hudlayout2, a player's own as hud2:<name>; without the 2 are the ones made for Aim Arena's display
let proposals = []; // { id, by, at, title, tune, rules, nums, status:'open'|'applied'|'rejected', note }
let numsTune = {}; // per-skill number fields changed in the dev panel (sim.js SPELL_FIELDS)
const BASE_BOT_LEVELS = JSON.parse(JSON.stringify(BOT_LEVELS));
const staffReady = (async () => {
  try { await tuneReady; } catch { /* defaults */ }
  const get = async (k, f) => { try { const j = await store.get(k); if (j) f(JSON.parse(j)); } catch { /* none saved */ } };
  await get('cfg:maint', (j) => { maint = { on: !!j.on, text: String(j.text || '').slice(0, 160) }; });
  await get('cfg:notes', (j) => { if (Array.isArray(j)) notes = j.slice(-200); });
  await get('cfg:suggestions', (j) => { if (Array.isArray(j)) suggestions = j.slice(-200); });
  await get('cfg:proposals', (j) => { if (Array.isArray(j)) proposals = j.slice(-100); });
  await get('cfg:nums', (j) => { if (j && typeof j === 'object') { numsTune = j; if (typeof SIM.applyNums === 'function') try { SIM.applyNums(j); } catch { /* sim without it */ } } });
  await get('cfg:hudlayout2', (j) => { hudDefault = cleanHud(j); });
  await get('cfg:botlevels', (j) => applyBotLevels(j));
  await get('cfg:botnames', (j) => setBotNames(j));
})();
const saveKey = (k, v) => store.set(k, JSON.stringify(v)).catch(() => {});
function applyBotLevels(raw) {
  for (const id of BOT_LEVEL_IDS) {
    const o = raw && typeof raw === 'object' ? raw[id] : null;
    const lo = Number(o && o[0]), hi = Number(o && o[1]);
    BOT_LEVELS[id][0] = BASE_BOT_LEVELS[id][0]; BOT_LEVELS[id][1] = BASE_BOT_LEVELS[id][1];
    if (Number.isFinite(lo) && Number.isFinite(hi) && lo >= 0 && hi <= 1 && lo <= hi) { BOT_LEVELS[id][0] = Math.round(lo * 1000) / 1000; BOT_LEVELS[id][1] = Math.round(hi * 1000) / 1000; }
  }
}
/** A HUD layout as the client stores it: { itemId: { dx, dy, s, hide } }, numbers kept small. */
function cleanHud(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
  const col = (v) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : undefined);
  for (const [id, o] of Object.entries(raw).slice(0, 40)) {
    if (!/^[a-z]{2,16}$/.test(id) || !o || typeof o !== 'object') continue;
    const r = {};
    if (id === 'nameplates' || id === 'hudskin') { // the nameplate profiles (flat { 'bar.h': 14 } maps per kind) and the look preset, published together with the layout
      if (id === 'hudskin') { if (typeof o.id === 'string' && /^[a-z]{3,12}$/.test(o.id)) out[id] = { id: o.id }; continue; }
      const pl = {};
      for (const k of ['me', 'ally', 'enemy']) {
        const f = o[k]; if (!f || typeof f !== 'object' || Array.isArray(f)) continue;
        const flat = {};
        for (const [fk, fv] of Object.entries(f).slice(0, 60)) {
          if (!/^[a-zA-Z.]{1,24}$/.test(fk)) continue;
          if (typeof fv === 'boolean') flat[fk] = fv; else if (typeof fv === 'number' && Number.isFinite(fv)) flat[fk] = Math.round(Math.max(-1000, Math.min(1000, fv)) * 1000) / 1000; else if (typeof fv === 'string' && /^[#a-z0-9_]{1,16}$/i.test(fv)) flat[fk] = fv;
        }
        pl[k] = flat;
      }
      out[id] = pl; continue;
    }
    if (Number.isFinite(Number(o.fx)) && Number.isFinite(Number(o.fy)) && (Number(o.fx) || Number(o.fy))) { r.fx = Math.round(num(o.fx, -2, 2, 0) * 10000) / 10000; r.fy = Math.round(num(o.fy, -2, 2, 0) * 10000) / 10000; }
    else if (o.dx || o.dy) { r.dx = Math.round(num(o.dx, -3000, 3000, 0)); r.dy = Math.round(num(o.dy, -3000, 3000, 0)); }
    if (o.h) r.h = Math.round(num(o.h, 14, 1400, 0)) || undefined;
    if (o.rad !== undefined && Number(o.rad) >= 0) r.rad = Math.round(num(o.rad, 0, 40, 0));
    if (o.sh) r.sh = 1;
    if (o.opt && typeof o.opt === 'object' && !Array.isArray(o.opt)) { const op = {}; for (const [k, v] of Object.entries(o.opt).slice(0, 8)) if (/^[a-z]{2,12}\.[a-z]{2,12}$/.test(k) && /^[a-z]{1,12}$/.test(String(v))) op[k] = String(v); if (Object.keys(op).length) r.opt = op; }
    for (const [k, lo, hi, d] of [['vz', -40, 40, 0], ['vyaw', -90, 90, 0], ['vpitch', -90, 90, 0], ['vroll', -180, 180, 0], ['vfov', 40, 110, 70], ['vsway', 0, 3, 1], ['vrec', 0, 3, 1]]) if (o[k] !== undefined && Number(o[k]) !== d) r[k] = Math.round(num(o[k], lo, hi, d) * 100) / 100;
    if (o.vnh) r.vnh = true;
    if (col(o.vhand)) r.vhand = col(o.vhand);
    if (col(o.vsleeve)) r.vsleeve = col(o.vsleeve);
    if (o.s !== undefined && Number(o.s) !== 1) r.s = num(o.s, 0.4, 3, 1);
    if (o.hide) r.hide = true;
    if (o.op !== undefined && Number(o.op) !== 1) r.op = num(o.op, 0.1, 1, 1);
    if (o.fs !== undefined && Number(o.fs) !== 1) r.fs = num(o.fs, 0.5, 2.5, 1);
    if (o.w) r.w = Math.round(num(o.w, 60, 1200, 0)) || undefined;
    if (o.z) r.z = Math.round(num(o.z, -20, 20, 0));
    if (col(o.col)) r.col = col(o.col);
    if (col(o.bg)) { r.bg = col(o.bg); r.bga = num(o.bga, 0, 1, 0.8); }
    if (col(o.bd)) { r.bd = col(o.bd); r.bdw = Math.round(num(o.bdw, 0, 8, 1)); }
    for (const k of Object.keys(r)) if (r[k] === undefined) delete r[k];
    out[id] = r; // an empty entry means "built-in place" (it overrides the default for this part)
  }
  return Object.keys(out).length ? out : null;
}
const hudSaveLimit = makeLimiter(60, 60_000);
const STAFF_KINDS = new Set(['rename', 'replay', 'tuning', 'maps', 'dev', 'matchctl', 'kick', 'announce', 'maint', 'botlevels', 'botnames', 'hud', 'player', 'notes', 'redeploy', 'botmatch', 'takeover', 'botbrain', 'iconpack', 'commit']);
const suggestLimit = makeLimiter(3, 3_600_000);
const ADMIN_KEY = String(process.env.ADMIN_KEY || '').trim();
const adminLimit = makeLimiter(8, 60_000);
const sameKey = (a, b) => { const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest(); return crypto.timingSafeEqual(x, y); };

function readJson(req, limit = 4096) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('too big')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString() || '{}')); } catch { reject(new Error('bad json')); } });
    req.on('error', reject);
  });
}

// Browser-side protections: no framing, no MIME sniffing, and scripts only from this site plus the three.js CDN.
const SEC_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000', // browsers ignore this over plain http, so it only bites on the https site
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' blob: data: ws: wss: http://127.0.0.1:47619 https://mmoarena.onrender.com; font-src 'self' data: https://cdn.jsdelivr.net; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
};

const ADMIN_PAGE = "<!doctype html>\n<html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<title>Aim Arena Admin</title>\n<style>\n  :root { --gold:#c9a24a; --gold-d:#6b5a35; --dim:#8b8372; --line:#3a352c; --panel2:linear-gradient(180deg,rgba(34,30,26,.94),rgba(16,14,12,.94)); --serif:Georgia,'Palatino Linotype','Book Antiqua',serif; }\n  * { box-sizing:border-box; }\n  body { margin:0; background:radial-gradient(ellipse at 50% 0,#2a1c12,#0b0d12 70%) fixed; color:#e6e9ef; font:15px/1.4 system-ui,Segoe UI,Roboto,sans-serif; padding:24px 16px 60px; }\n  .wrap { max-width:1000px; margin:0 auto; }\n  h1 { font-family:var(--serif); letter-spacing:.3em; text-transform:uppercase; font-size:34px; margin:0 0 4px; background:linear-gradient(#fff6d0,#f0b84a 52%,#8a5a12); -webkit-background-clip:text; background-clip:text; color:transparent; }\n  a { color:var(--gold); }\n  .card { background:var(--panel2); border:2px solid var(--gold-d); border-radius:12px; padding:16px; margin:14px 0; box-shadow:0 10px 40px rgba(0,0,0,.7), inset 0 0 0 1px rgba(255,220,150,.08); }\n  .row { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }\n  input, select, button { font:inherit; color:#e9dcc0; background:#15141a; border:1px solid var(--gold-d); border-radius:6px; padding:8px 12px; }\n  button { background:#1d1b20; }\n  input { flex:1; min-width:180px; }\n  button { cursor:pointer; } button:hover { border-color:var(--gold); }\n  button.go { background:linear-gradient(#f0c260,#b0781c); color:#2a1900; font-weight:700; border-color:#5c3d08; font-family:var(--serif); }\n  button.on { background:linear-gradient(180deg,#f6d374,#d3a232); border-color:#fff0b8; color:#2b1d03; font-weight:700; }\n  #msg { margin-top:10px; min-height:20px; font-size:14px; }\n  .ok { color:#8be28b; } .bad { color:#ff9a85; } .dim { color:var(--dim); }\n  table { border-collapse:collapse; width:100%; font-size:13px; }\n  th, td { text-align:left; padding:6px 8px; border-bottom:1px solid rgba(226,184,74,.15); vertical-align:top; word-break:break-word; }\n  th { color:var(--gold); font:700 10px var(--serif); letter-spacing:2px; text-transform:uppercase; }\n  code { background:rgba(0,0,0,.45); padding:1px 5px; border-radius:4px; }\n  .hidden { display:none; }\n  #trace { font:12px/1.5 ui-monospace,Consolas,monospace; color:var(--dim); white-space:pre-wrap; margin-top:8px; }\n</style></head>\n<body><div class=\"wrap\">\n  <h1>Admin</h1>\n  <div class=\"dim\"><a href=\"/\">&larr; Back to the game</a> &middot; <span id=\"ver\"></span></div>\n\n  <div class=\"card\">\n    <div class=\"row\">\n      <input id=\"key\" type=\"password\" placeholder=\"Admin key\" autocomplete=\"off\">\n      <button id=\"show\">Show</button>\n      <button id=\"go\" class=\"go\">Unlock</button>\n    </div>\n    <div id=\"msg\" class=\"dim\">Checking the server...</div>\n    <div id=\"trace\"></div>\n  </div>\n\n  <div id=\"panel\" class=\"hidden\">\n    <div class=\"card\"><div class=\"row\"><input id=\"antext\" maxlength=\"200\" placeholder=\"Announcement for players\"><select id=\"anto\"><option value=\"aim\">Aim Arena</option><option value=\"mmo\">MMO Arena</option><option value=\"both\">Both games</option></select><button id=\"ango\" class=\"go\">Announce</button></div></div>\n    <div class=\"row\" style=\"margin-bottom:10px\">\n      <button data-tab=\"online\" class=\"on\">Online</button>\n      <button data-tab=\"log\">Flags &amp; reports</button>\n      <button data-tab=\"bans\">Bans</button>\n      <button data-tab=\"ban\">Ban someone</button>\n      <button data-tab=\"titles\">Owner &amp; titles</button>\n      <button id=\"refresh\">&#8635; Refresh</button>\n      <button id=\"lock\">Lock</button>\n    </div>\n    <div class=\"card\"><div id=\"t-online\"></div><div id=\"t-log\" class=\"hidden\"></div><div id=\"t-bans\" class=\"hidden\"></div>\n      <div id=\"t-titles\" class=\"hidden\">\n        <h3 style=\"margin:0 0 6px;color:var(--gold)\">Owner account</h3>\n        <div class=\"dim\" id=\"ownerinfo\" style=\"margin-bottom:6px\"></div>\n        <div class=\"row\"><input id=\"ownname\" placeholder=\"your game account name\"><button id=\"ownset\" class=\"go\">Make owner</button><button id=\"ownclear\">Clear</button></div>\n        <div class=\"dim\" style=\"margin-top:6px\">The owner can type any title, icon and name colour in Profile &gt; Edit profile.</div>\n        <h3 style=\"margin:18px 0 6px;color:var(--gold)\">Award a title to a player</h3>\n        <div class=\"row\" style=\"margin-bottom:8px\"><input id=\"gname\" placeholder=\"account name\"><button id=\"gload\">Show their awards</button></div>\n        <div class=\"row\"><input id=\"gtext\" maxlength=\"20\" placeholder=\"title (e.g. Founder)\"><input id=\"gicon\" maxlength=\"8\" placeholder=\"icon (emoji)\" style=\"max-width:130px\"><input id=\"gcolor\" type=\"color\" value=\"#ffd54a\" style=\"max-width:56px;padding:2px\"><button id=\"gadd\" class=\"go\">Award</button></div>\n        <div id=\"glist\" style=\"margin-top:10px\"></div>\n      </div>\n      <div id=\"t-ban\" class=\"hidden\">\n        <div class=\"row\" style=\"margin-bottom:8px\">\n          <select id=\"btype\"><option value=\"user\">Account name</option><option value=\"ip\">IP hash</option></select>\n          <input id=\"bid\" placeholder=\"account name or IP hash\">\n        </div>\n        <div class=\"row\">\n          <select id=\"bhours\"><option value=\"1\">1 hour</option><option value=\"24\">1 day</option><option value=\"168\">1 week</option><option value=\"0\">Permanent</option></select>\n          <input id=\"breason\" placeholder=\"reason\">\n          <button id=\"bgo\" class=\"go\">Ban</button>\n        </div>\n      </div>\n    </div>\n  </div>\n</div>\n<script>\n(function () {\n  var $ = function (id) { return document.getElementById(id); };\n  var KEY = 'aim-admin-key';\n  var traceLines = [];\n  function trace(s) { traceLines.push(s); if (traceLines.length > 8) traceLines.shift(); $('trace').textContent = traceLines.join('\\n'); }\n  function esc(t) { return String(t == null ? '' : t).replace(/[&<>\"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', \"'\": '&#39;' }[c]; }); }\n  function say(text, cls) { $('msg').textContent = text; $('msg').className = cls || ''; }\n\n  function tok() { try { return JSON.parse(localStorage.getItem('aimarena.token') || '\"\"') || ''; } catch (e) { return ''; } }\n  function hdr() {\n    var h = { 'x-admin-key': $('key').value.trim(), 'Content-Type': 'application/json' };\n    if (!h['x-admin-key'] && tok()) h.Authorization = 'Bearer ' + tok();\n    return h;\n  }\n  function api(path, body) {\n    var ac = new AbortController(), timer = setTimeout(function () { ac.abort(); }, 15000);\n    trace((body ? 'POST ' : 'GET ') + path + ' ...');\n    return fetch(path, {\n      method: body ? 'POST' : 'GET', cache: 'no-store', signal: ac.signal,\n      headers: hdr(),\n      body: body ? JSON.stringify(body) : undefined\n    }).then(function (r) {\n      return r.text().then(function (txt) {\n        trace('  -> HTTP ' + r.status + ' (' + txt.length + ' bytes)');\n        try { return JSON.parse(txt); } catch (e) { return { ok: false, error: 'Server answered HTTP ' + r.status + ' but not with data: ' + txt.slice(0, 100) }; }\n      });\n    }).catch(function (e) {\n      trace('  -> failed: ' + (e && e.name));\n      return { ok: false, error: e && e.name === 'AbortError' ? 'The server did not answer in 15 seconds. It may be waking up; try again.' : 'Could not reach the server.' };\n    }).then(function (d) { clearTimeout(timer); return d; });\n  }\n\n  function table(head, rows, empty) {\n    if (!rows.length) return '<div class=\"dim\">' + esc(empty) + '</div>';\n    return '<table><tr>' + head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr>' + rows.join('') + '</table>';\n  }\n  function draw(d) {\n    var online = (d.online || []).map(function (o) {\n      return '<tr><td>' + esc(o.name) + '</td><td>' + esc(o.uid || 'guest') + '</td><td><code>' + esc(o.ip) + '</code></td><td>' + esc(o.room) + ' (' + esc(o.mode) + ')</td><td>' +\n        (o.uid ? '<button data-qt=\"user\" data-qid=\"' + esc(o.uid) + '\">Ban account</button> ' : '') + '<button data-qt=\"ip\" data-qid=\"' + esc(o.ip) + '\">Ban IP</button></td></tr>';\n    });\n    $('t-online').innerHTML = table(['Name', 'Account', 'IP hash', 'Room', ''], online, 'Nobody is online right now.');\n    var log = (d.log || []).map(function (e) {\n      return '<tr><td>' + esc(new Date(e.t).toLocaleString()) + '</td><td>' + esc(e.kind) + (e.flag ? ' / ' + esc(e.flag) : '') + (e.reason ? ' / ' + esc(e.reason) : '') + (e.sev ? ' (' + esc(e.sev) + ')' : '') +\n        '</td><td>' + esc(e.who) + (e.by ? '<br><small>by ' + esc(e.by) + '</small>' : '') + '</td><td><code>' + esc(e.ip || '') + '</code></td><td>' + esc(e.detail || '') + '</td></tr>';\n    });\n    $('t-log').innerHTML = table(['When', 'Type', 'Who', 'IP hash', 'Detail'], log, 'Nothing has been flagged or reported yet.');\n    var bans = (d.bans || []).map(function (b) {\n      return '<tr><td>' + esc(b.type) + '</td><td>' + esc(b.id) + '</td><td>' + (b.until ? esc(new Date(b.until).toLocaleString()) : 'permanent') + '</td><td>' + esc(b.reason) + '</td><td><button data-un=\"' + esc(b.type) + '|' + esc(b.id) + '\">Unban</button></td></tr>';\n    });\n    $('ownerinfo').textContent = (d.owners && d.owners.length) ? 'Current owner: ' + d.owners.join(', ') : 'No owner set yet.';\n    $('t-bans').innerHTML = table(['Type', 'Id', 'Until', 'Reason', ''], bans, 'No active bans.');\n  }\n  function tab(name) {\n    ['online', 'log', 'bans', 'ban', 'titles'].forEach(function (n) { $('t-' + n).classList.toggle('hidden', n !== name); });\n    Array.prototype.forEach.call(document.querySelectorAll('[data-tab]'), function (b) { b.classList.toggle('on', b.dataset.tab === name); });\n  }\n  function load() {\n    if (!$('key').value.trim() && !tok()) { say('Type your admin key first.', 'bad'); return Promise.resolve(); }\n    say('Checking the key...', 'dim');\n    return api('/api/admin/log').then(function (d) {\n      if (!d || !d.ok) { say((d && d.error) || 'Failed.', 'bad'); $('panel').classList.add('hidden'); return; }\n      try { if ($('key').value.trim()) sessionStorage.setItem(KEY, $('key').value.trim()); } catch (e) {}\n      say('Unlocked. ' + (d.online || []).length + ' online, ' + (d.log || []).length + ' log entries, ' + (d.bans || []).length + ' bans.', 'ok');\n      $('panel').classList.remove('hidden');\n      try { draw(d); } catch (e) { say('Unlocked, but drawing failed: ' + e.message, 'bad'); }\n    });\n  }\n\n\n  function glist(d) {\n    if (!d.ok) { $('glist').innerHTML = '<div class=\"bad\">' + esc(d.error || 'Failed') + '</div>'; return; }\n    $('glist').innerHTML = '<div class=\"dim\" style=\"margin-bottom:4px\">' + esc(d.username || $('gname').value) + (d.owner ? ' (owner)' : '') + ' awards:</div>' + ((d.grants || []).map(function (g) {\n      return '<div class=\"row\" style=\"margin:3px 0\"><span style=\"color:' + esc(g.color) + '\">' + esc(g.icon || '') + ' ' + esc(g.text || '') + '</span><button data-ungrant=\"' + esc(g.id) + '\">Remove</button></div>';\n    }).join('') || '<div class=\"dim\">None yet.</div>');\n  }\n  $('ownset').onclick = function () { api('/api/admin/owner', { username: $('ownname').value.trim() }).then(function (r) { if (!r.ok) { say(r.error || 'Failed', 'bad'); return; } $('ownerinfo').textContent = 'Current owner: ' + (r.owners.join(', ') || 'none'); say('Owner saved.', 'ok'); }); };\n  $('ownclear').onclick = function () { api('/api/admin/owner', { username: '' }).then(function (r) { $('ownerinfo').textContent = r.ok && r.owners.length ? 'Current owner: ' + r.owners.join(', ') : 'No owner set yet.'; say('Owner cleared.', 'ok'); }); };\n  $('gload').onclick = function () { api('/api/admin/grants?user=' + encodeURIComponent($('gname').value.trim())).then(glist); };\n  $('gadd').onclick = function () { api('/api/admin/grant', { username: $('gname').value.trim(), text: $('gtext').value, icon: $('gicon').value, color: $('gcolor').value }).then(function (r) { if (!r.ok) { say(r.error || 'Failed', 'bad'); return; } say('Awarded.', 'ok'); $('gtext').value = ''; $('gicon').value = ''; return api('/api/admin/grants?user=' + encodeURIComponent($('gname').value.trim())).then(glist); }); };\n  $('ango').onclick = function () { say('Sending...', 'dim'); api('/api/admin/announce', { text: $('antext').value, target: $('anto').value }).then(function (r) { say(r.ok ? 'Announcement sent.' + (r.note ? ' ' + r.note : '') : (r.error || 'Failed.'), r.ok ? 'ok' : 'bad'); if (r.ok) $('antext').value = ''; }); };\n  $('go').onclick = load;\n  $('refresh').onclick = load;\n  $('key').addEventListener('keydown', function (e) { if (e.key === 'Enter') load(); });\n  $('show').onclick = function () { var k = $('key'); k.type = k.type === 'password' ? 'text' : 'password'; $('show').textContent = k.type === 'password' ? 'Show' : 'Hide'; };\n  $('lock').onclick = function () { try { sessionStorage.removeItem(KEY); } catch (e) {} $('key').value = ''; $('panel').classList.add('hidden'); say('Locked.', 'dim'); };\n  document.addEventListener('click', function (e) {\n    var t = e.target.closest ? e.target.closest('button') : null; if (!t) return;\n    if (t.dataset.tab) tab(t.dataset.tab);\n    else if (t.dataset.qt) { $('btype').value = t.dataset.qt; $('bid').value = t.dataset.qid; tab('ban'); $('breason').focus(); }\n    else if (t.dataset.ungrant) { api('/api/admin/ungrant', { username: $('gname').value.trim(), gid: t.dataset.ungrant }).then(function () { return api('/api/admin/grants?user=' + encodeURIComponent($('gname').value.trim())); }).then(glist); }\n    else if (t.dataset.un) { var p = t.dataset.un.split('|'); api('/api/admin/unban', { type: p[0], id: p[1] }).then(load); }\n  });\n  $('bgo').onclick = function () {\n    api('/api/admin/ban', { type: $('btype').value, id: $('bid').value.trim(), hours: Number($('bhours').value), reason: $('breason').value }).then(function (r) {\n      if (!r.ok) { say(r.error || 'Ban failed.', 'bad'); return; }\n      $('bid').value = ''; $('breason').value = ''; load().then(function () { say('Banned.', 'ok'); tab('bans'); });\n    });\n  };\n\n  fetch('/api/admin/ping', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {\n    $('ver').textContent = 'server v' + j.version;\n    if (!j.enabled && !tok()) { say('Admin is switched off on the server: ADMIN_KEY is not set (or shorter than 12 characters). Add ADMIN_KEY to the environment variables where the server is hosted, wait for the redeploy, then reload this page.', 'bad'); return; }\n    say('Admin is on. Enter your key and press Unlock.', 'dim');\n    var saved = ''; try { saved = sessionStorage.getItem(KEY) || ''; } catch (e) {}\n    if (saved) { $('key').value = saved; load(); }\n    else if (tok()) { say('Checking your account...', 'dim'); load().then(function () { if (!$('panel').classList.contains('hidden')) say('Unlocked with your owner account.', 'ok'); }); }\n  }).catch(function () { say('Could not reach the server.', 'bad'); });\n})();\n</script></body></html>\n";

function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...SEC_HEADERS });
  res.end(JSON.stringify(obj));
}

const bearer = (req) => String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');

/** Per-skill number fields: keep only known fields inside their limits and hand them to the sim when it supports them. */
async function saveNums(raw) {
  const out = {};
  for (const f of SIM.SPELL_FIELDS || []) {
    const v = raw && raw[f.spell] ? Number(raw[f.spell][f.key]) : NaN;
    if (!Number.isFinite(v) || v === f.base || v < f.min || v > f.max) continue;
    (out[f.spell] || (out[f.spell] = {}))[f.key] = v;
  }
  numsTune = out;
  if (typeof SIM.applyNums === 'function') try { SIM.applyNums(out); } catch { /* sim without it */ }
  await store.set('cfg:nums', JSON.stringify(out));
}
const cleanProposal = (b, by) => {
  const num = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? JSON.parse(JSON.stringify(o)) : {});
  const tune = num(b.tune), rules = num(b.rules), nums = num(b.nums);
  for (const o of Object.values(tune)) if (o && typeof o.icon === 'string' && !UPLOAD_URL.test(o.icon.trim()) && ([...o.icon.trim()].length > 4 || o.icon.includes('/'))) delete o.icon;
  return { id: crypto.randomBytes(5).toString('hex'), by, at: Date.now(), title: String(b.title || '').replace(/[<>]/g, '').trim().slice(0, 80) || 'Changes from the dev panel', tune, rules, nums, status: 'open', note: '' };
};

/** Owner-only moderation API. Disabled unless the ADMIN_KEY env var (12+ characters) is set. */
async function handleAdmin(req, res, route) {
  // the owner's signed-in account opens the panel without the key (the same account as in MMO Arena)
  let sessionOwner = false, sessionDev = '', sessionName = '';
  const tk = bearer(req);
  if (tk) { try { const su = await auth.userFromToken(tk); sessionOwner = !!su && isOwner(su.username); if (su) sessionName = su.username; if (su && !sessionOwner && isDev(su.username)) sessionDev = su.username; } catch { /* fall back to the key */ } }
  // devs get the dev tools and moderation; owner-only: who is owner or dev, titles, announcements
  if (sessionDev && /^\/api\/admin\/(owner|dev|grant|ungrant|replay\/delete|replays\/prune|botbrain)/.test(route)) return sendJson(res, 403, { ok: false, error: 'Only the owner can do that.' });
  if (!sessionOwner && !sessionDev) {
  if (ADMIN_KEY.length < 12) return sendJson(res, 503, { ok: false, error: 'Admin is switched off on the server. Add ADMIN_KEY (12 or more characters) to the environment variables where the server is hosted, let it redeploy, then type that same key here.' });
  if (!sameKey(String(req.headers['x-admin-key'] || '').trim(), ADMIN_KEY.trim())) {
    // only wrong keys count toward the limit, so using the panel never locks you out
    if (!adminLimit(clientIp(req))) return sendJson(res, 429, { ok: false, error: 'Too many wrong keys. Wait a minute and try again.' });
    return sendJson(res, 401, { ok: false, error: 'Wrong key' });
  }
  }
  if (sessionDev) { // a dev only gets the powers the owner left on for them (Permissions tab)
    const POWER_FOR = [[/^\/api\/admin\/(tuning|rules)$/, 'tuning'], [/^\/api\/admin\/(tuning|rules)$/, 'savelive'], [/^\/api\/admin\/(maps|custommap)/, 'maps'], [/^\/api\/admin\/mapimport$/, 'mapimport'], [/^\/api\/admin\/mapimport$/, 'maps'], [/^\/api\/admin\/(ban|unban)$/, 'moderate'],
      [/^\/api\/admin\/(announce|maintenance)$/, 'maintain'], [/^\/api\/admin\/players$/, 'players'], [/^\/api\/admin\/player$/, 'ratings'], [/^\/api\/admin\/playtime$/, 'time'], [/^\/api\/admin\/rename$/, 'rename'], [/^\/api\/admin\/replays?$/, 'replays'], [/^\/api\/admin\/botlevels$/, 'botadmin'], [/^\/api\/admin\/botnames$/, 'botnames'],
      [/^\/api\/admin\/clips?(\/|$)/, 'clips'], [/^\/api\/admin\/hudlayout$/, 'hudall'], [/^\/api\/admin\/botmatch$/, 'botmatch'], [/^\/api\/admin\/redeploy$/, 'redeploy'], [/^\/api\/admin\/notes\/update$/, 'requestsadm'], [/^\/api\/admin\/suggestions\/delete$/, 'suggestions']];
    if (/^\/api\/admin\/assets?(\/|$)/.test(route) && !can(sessionDev, 'models') && !(can(sessionDev, 'tuning') && route !== '/api/admin/assets/active')) return sendJson(res, 403, { ok: false, error: 'The owner has not given you that power.' }); // skill art needs Skills tuning, models and sounds need Models
    if (/^\/api\/admin\/iconpacks?(\/|$)/.test(route) && !can(sessionDev, 'models') && !can(sessionDev, 'tuning')) return sendJson(res, 403, { ok: false, error: 'The owner has not given you that power.' }); // pack art is skill art
    if (route === '/api/admin/commit' && !can(sessionDev, 'commit')) return sendJson(res, 403, { ok: false, error: 'The owner has not given you that power.' });
    if (/^\/api\/admin\/match(es|\/)/.test(route) && !can(sessionDev, 'matchctl') && !can(sessionDev, 'watchall')) return sendJson(res, 403, { ok: false, error: 'The owner has not given you that power.' });
    for (const [re, need] of POWER_FOR) if (re.test(route) && !can(sessionDev, need)) return sendJson(res, 403, { ok: false, error: 'The owner has not given you that power.' });
  }
  const actor = sessionName || 'admin';
  if (route === '/api/admin/tuning' && req.method === 'POST') { // dev panel: skill cooldowns and costs
    const tb = await readJson(req);
    if (tb.tune && typeof tb.tune === 'object') for (const o of Object.values(tb.tune)) if (o && typeof o.icon === 'string' && o.icon.startsWith('/uploads/') && !iconPacks.has(o.icon.trim()) && !assetItems.some((a) => a.kind === 'image' && o.icon.trim() === `/uploads/${a.id}.${a.ext}`)) delete o.icon;
    applyTune(tb.tune);
    await store.set('cfg:spelltune', JSON.stringify(spellTune));
    if (tb.nums && typeof tb.nums === 'object') await saveNums(tb.nums);
    mod.add({ kind: 'tuning', who: 'dev panel', detail: `skill tuning saved (${Object.keys(spellTune).length} changed)` });
    return sendJson(res, 200, { ok: true, tune: spellTune, nums: numsTune });
  }
  if (route === '/api/admin/proposals' && req.method === 'GET') { // devs see their own, the owner sees all
    return sendJson(res, 200, { ok: true, proposals: (sessionOwner || !sessionDev ? proposals : proposals.filter((p) => p.by === sessionDev)).slice().reverse(), canReview: sessionOwner || !sessionDev });
  }
  if (route === '/api/admin/proposals' && req.method === 'POST') {
    const b = await readJson(req);
    if (b.op === 'add') {
      if (sessionDev && !can(sessionDev, 'tuning')) return sendJson(res, 403, { ok: false, error: 'The owner has not given you that power.' });
      const p = cleanProposal(b, actor);
      if (!Object.keys(p.tune).length && !Object.keys(p.rules).length && !Object.keys(p.nums).length) return sendJson(res, 400, { ok: false, error: 'There is nothing to propose.' });
      proposals.push(p); proposals = proposals.slice(-100); await saveKey('cfg:proposals', proposals);
      mod.add({ kind: 'tuning', who: actor, detail: `proposed "${p.title}"` });
      return sendJson(res, 200, { ok: true, proposal: p });
    }
    if (sessionDev) return sendJson(res, 403, { ok: false, error: 'Only the owner can do that.' });
    const p = proposals.find((x) => x.id === b.id);
    if (!p) return sendJson(res, 404, { ok: false, error: 'No such proposal.' });
    if (b.op === 'apply') {
      if (p.status !== 'open') return sendJson(res, 400, { ok: false, error: 'Already handled.' });
      if (Object.keys(p.tune).length) { applyTune({ ...spellTune, ...Object.fromEntries(Object.entries(p.tune).map(([id, o]) => [id, { ...(spellTune[id] || {}), ...o }])) }); await store.set('cfg:spelltune', JSON.stringify(spellTune)); }
      if (Object.keys(p.rules).length) { rulesTune = applyRules({ ...rulesTune, ...p.rules }); await store.set('cfg:rules', JSON.stringify(rulesTune)); }
      if (Object.keys(p.nums).length) { const m = JSON.parse(JSON.stringify(numsTune)); for (const [sp, o] of Object.entries(p.nums)) m[sp] = { ...(m[sp] || {}), ...o }; await saveNums(m); }
      p.status = 'applied'; p.note = String(b.note || '').slice(0, 200);
      mod.add({ kind: 'tuning', who: actor, detail: `applied proposal "${p.title}" from ${p.by}` });
    } else if (b.op === 'reject') {
      p.status = 'rejected'; p.note = String(b.note || '').slice(0, 200);
      mod.add({ kind: 'tuning', who: actor, detail: `rejected proposal "${p.title}" from ${p.by}` });
    } else if (b.op === 'delete') proposals = proposals.filter((x) => x !== p);
    else return sendJson(res, 400, { ok: false, error: 'Unknown action.' });
    await saveKey('cfg:proposals', proposals);
    return sendJson(res, 200, { ok: true, proposals: proposals.slice().reverse() });
  }
  if (route === '/api/admin/rules' && req.method === 'POST') { // dev panel: game options (speeds, damage, ammo ...), live for the next round
    const rb = await readJson(req);
    rulesTune = applyRules(rb.rules);
    await store.set('cfg:rules', JSON.stringify(rulesTune));
    mod.add({ kind: 'tuning', who: 'dev panel', detail: `game options saved (${Object.keys(rulesTune).length} changed)` });
    return sendJson(res, 200, { ok: true, rules: rulesTune });
  }
  if (route === '/api/admin/maps/avail' && req.method === 'POST') { // which modes / queues each map is on offer in
    const ab = await readJson(req);
    mapOffCfg = applyMapOff(ab.off); await store.set('cfg:mapoff', JSON.stringify(mapOffCfg));
    mod.add({ kind: 'maps', who: sessionDev || 'owner', detail: `map availability saved (${Object.keys(mapOffCfg).length} maps with something switched off)` });
    return sendJson(res, 200, { ok: true, off: mapOffCfg });
  }
  if (route === '/api/admin/maps' && req.method === 'POST') { // dev panel: edit one map's walls (walls: null puts the original back)
    const mb = await readJson(req, 1_500_000);
    if (typeof mb.id !== 'string' || !MAPS[mb.id]) return sendJson(res, 400, { ok: false, error: 'Unknown map.' });
    const next = { ...mapEdits };
    if (mb.walls === null) delete next[mb.id];
    else { const w = cleanWalls(mb.id, mb.walls); if (!w) return sendJson(res, 400, { ok: false, error: 'Those walls are not valid (size, height, or too many).' }); next[mb.id] = w; }
    applyMapEdits(next);
    await store.set('cfg:mapedits', JSON.stringify({ ...Object.fromEntries(Object.entries(mapEdits).map(([id, w]) => [id, packWalls(w)])), _rev: Object.fromEntries(Object.keys(mapEdits).filter((id) => MAPS[id].visual).map((id) => [id, MAPS[id].visual.rev])) }));
    mod.add({ kind: 'maps', who: 'dev panel', detail: `${MAPS[mb.id].name}: ${mb.walls === null ? 'reset to the original' : `${mapEdits[mb.id].length} walls saved`}` });
    return sendJson(res, 200, { ok: true, walls: MAPS[mb.id].walls, edited: !!mapEdits[mb.id] });
  }

  await staffReady;
  if (route === '/api/admin/maintenance' && req.method === 'POST') {
    const b = await readJson(req);
    maint = { on: !!b.on, text: String(b.text || '').replace(/[<>]/g, '').trim().slice(0, 160) };
    await saveKey('cfg:maint', maint);
    mod.add({ kind: 'maint', who: actor, detail: maint.on ? `maintenance mode on: ${maint.text}` : 'maintenance mode off' });
    if (maint.on) announceHere(maint.text || 'The server is going into maintenance. New matches cannot start.', actor);
    return sendJson(res, 200, { ok: true, maint });
  }
  if (route === '/api/admin/maintenance' && req.method === 'GET') return sendJson(res, 200, { ok: true, maint });
  if (route === '/api/admin/players' && req.method === 'GET') { // search accounts
    const q = String(new URL(req.url, 'http://x').searchParams.get('q') || '').trim().toLowerCase().slice(0, 24);
    const rows = [];
    const add = (u) => { if (u && !rows.some((r) => r.username === u.username)) rows.push({ username: u.username, rating: u.rating, kills: u.kills || 0, deaths: u.deaths || 0, played: u.mplayed || u.matches || 0, wins: u.mwins || u.wins || 0, xp: u.xp || 0, banned: mod.isBanned('user', u.username), dev: isDev(u.username), owner: isOwner(u.username) }); };
    if (q) { try { add(await auth.getUser(q)); } catch { /* none */ } }
    if (typeof auth.allUsers === 'function') for (const u of await auth.allUsers(q, 30)) add(u);
    for (const u of (await auth.leaderboard('rating', 500).catch(() => [])).concat(await auth.leaderboard('wins', 500).catch(() => []))) if (!q || u.username.toLowerCase().includes(q)) { try { add(await auth.getUser(u.username)); } catch { /* skip */ } if (rows.length >= 30) break; }
    return sendJson(res, 200, { ok: true, rows });
  }
  if (route === '/api/admin/player' && req.method === 'POST') { // ratings power: set a rating or reset stats
    const b = await readJson(req);
    const name = String(b.username || '').trim().toLowerCase();
    if (!/^[a-z0-9_ .-]{2,24}$/.test(name)) return sendJson(res, 400, { ok: false, error: 'Type the account name.' });
    if (isOwner(name) && !sessionOwner) return sendJson(res, 403, { ok: false, error: 'Only the owner can change the owner.' });
    let u;
    if (b.action === 'rating') { const r = Math.round(Number(b.value)); if (!Number.isFinite(r) || r < 100 || r > 3000) return sendJson(res, 400, { ok: false, error: 'A rating from 100 to 3000.' }); u = await auth.updateUser(name, (x) => { x.rating = r; }); }
    else if (b.action === 'reset') u = await auth.updateUser(name, (x) => { x.kills = 0; x.deaths = 0; x.xp = 0; x.mplayed = 0; x.mwins = 0; x.matches = 0; x.wins = 0; x.rating = 1000; x.rivals = {}; });
    else return sendJson(res, 400, { ok: false, error: 'Unknown action.' });
    if (!u) return sendJson(res, 404, { ok: false, error: 'No account with that name.' });
    mod.add({ kind: 'player', who: actor, detail: `${name}: ${b.action === 'rating' ? `rating set to ${u.rating}` : 'stats reset'}` });
    return sendJson(res, 200, { ok: true, user: { username: u.username, rating: u.rating } });
  }
  if (route === '/api/admin/playtime' && req.method === 'GET') { // time tab: minutes played per day (all accounts) and the top players
    const who = String(new URL(req.url, 'http://x').searchParams.get('user') || '').trim().toLowerCase();
    const rep = await playtime.report(40);
    if (who) { const r = await playtime.get(who); rep.user = { name: who, totalMinutes: Math.round(r.total / 60), days: Object.fromEntries(Object.entries(r.days).map(([d, s]) => [d, Math.round(s / 60)])) }; }
    return sendJson(res, 200, { ok: true, ...rep });
  }
  if (route === '/api/admin/rename' && req.method === 'POST') { // rename an account (same rules as signup)
    const b = await readJson(req);
    const from = String(b.from || '').trim().toLowerCase(), to = String(b.to || '').trim();
    if (auth.shared) return sendJson(res, 400, { ok: false, error: 'Accounts are shared with MMO Arena. Rename them there.' });
    if (!/^[a-z0-9_ .-]{2,24}$/.test(from)) return sendJson(res, 400, { ok: false, error: 'Type the account name.' });
    if (isOwner(from)) return sendJson(res, 403, { ok: false, error: 'The owner account cannot be renamed here (the owner is set by name).' });
    if (mod.isBanned('user', from)) return sendJson(res, 400, { ok: false, error: 'Unban the account first (bans are kept by name).' });
    const r = await auth.rename(from, to);
    if (!r.ok) return sendJson(res, 400, { ok: false, error: r.error });
    const lo = to.toLowerCase();
    if (lo !== from) {
      await playtime.rename(from, lo).catch(() => {});
      if (devSet.delete(from)) { devSet.add(lo); saveDevs(); }
      if (devGrants.has(from)) { devGrants.set(lo, devGrants.get(from)); devGrants.delete(from); saveDevPowers(); }
      for (const w of sockets) if (w.player && String(w.player.uid || "").toLowerCase() === from) { send(w, { t: 'error', msg: 'Your account was renamed. Sign in again with the new name.' }); setTimeout(() => w.terminate(), 50); }
    }
    mod.add({ kind: 'rename', who: actor, detail: `${from} -> ${to}` });
    return sendJson(res, 200, { ok: true, from, to });
  }
  if (route === '/api/admin/replays' && req.method === 'GET') { // saved matches, newest first
    const list = (await replays.list()).map((m) => ({ ...m, old: m.ver !== VERSION }));
    return sendJson(res, 200, { ok: true, enabled: replays.enabled, backend: replays.backend, version: VERSION, canDelete: sessionOwner || !sessionDev, replays: list });
  }
  if (route === '/api/admin/replay' && req.method === 'GET') { // one replay: the frames (gzip) to play, or ?raw=1 the stored file
    const q = new URL(req.url, 'http://x').searchParams, id = String(q.get('id') || '');
    const gz = await replays.get(id);
    if (!gz) return sendJson(res, 404, { ok: false, error: 'That replay is gone.' });
    if (q.get('raw')) { res.writeHead(200, { 'Content-Type': 'application/gzip', 'Content-Disposition': `attachment; filename="aim-replay-${id}.json.gz"`, 'Cache-Control': 'no-store', ...SEC_HEADERS }); return res.end(gz); }
    let out; try { out = zlib.gzipSync(JSON.stringify(unpackReplay(gz))); } catch { return sendJson(res, 500, { ok: false, error: 'That replay is damaged.' }); }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', 'Cache-Control': 'no-store', ...SEC_HEADERS });
    return res.end(out);
  }
  if (route === '/api/admin/replay/delete' && req.method === 'POST') {
    const b = await readJson(req);
    if (!(await replays.remove(String(b.id || '')))) return sendJson(res, 404, { ok: false, error: 'That replay is gone.' });
    mod.add({ kind: 'replay', who: actor, detail: `deleted replay ${String(b.id).slice(0, 20)}` });
    return sendJson(res, 200, { ok: true });
  }
  if (route === '/api/admin/replays/prune' && req.method === 'POST') {
    const n = await replays.prune();
    mod.add({ kind: 'replay', who: actor, detail: `deleted all replays (${n})` });
    return sendJson(res, 200, { ok: true, removed: n });
  }
  if (route === '/api/admin/botlevels') {
    if (req.method === 'POST') { const b = await readJson(req); applyBotLevels(b.levels === null ? null : b.levels); await saveKey('cfg:botlevels', b.levels === null ? null : b.levels); mod.add({ kind: 'botlevels', who: actor, detail: b.levels === null ? 'bot levels back to normal' : 'bot skill levels changed' }); }
    return sendJson(res, 200, { ok: true, levels: BOT_LEVELS, base: BASE_BOT_LEVELS });
  }
  if (route === '/api/admin/botbrain') { // Bot training tab: what the bots learned from real matches (owner only; devs are refused above)
    await botLearnReady;
    if (req.method === 'POST') {
      const b = await readJson(req, 16384), L = botLearner;
      const done = (detail) => { mod.add({ kind: 'botbrain', who: actor, detail }); L.save(); };
      if (b.op === 'param') { if (!L.setParam(String(b.id), Number(b.value), b.lock === undefined ? undefined : !!b.lock)) return sendJson(res, 400, { ok: false, error: 'Unknown number.' }); done(`bot number ${String(b.id).slice(0, 30)} set`); }
      else if (b.op === 'lock') { if (!L.setLock(String(b.id), !!b.on)) return sendJson(res, 400, { ok: false, error: 'Unknown number.' }); done(`bot number ${String(b.id).slice(0, 30)} ${b.on ? 'locked' : 'unlocked'}`); }
      else if (b.op === 'pause') { L.setPaused(!!b.on); done(b.on ? 'bot learning paused' : 'bot learning resumed'); }
      else if (b.op === 'levelmix') { L.setLevelMix(b.mix); done('bot level mix changed'); }
      else if (b.op === 'reset') { if (!L.reset(b.scope === 'map' ? 'map' : 'all', String(b.map || ''))) return sendJson(res, 400, { ok: false, error: 'Unknown map.' }); done(b.scope === 'map' ? `bot learning reset for ${String(b.map).slice(0, 30)}` : 'bot learning reset'); }
      else if (b.op === 'commit') {
        try { const r = await commitBrain({ text: L.exportText(), by: actor }); if (r.ok) mod.add({ kind: 'botbrain', who: actor, detail: 'learned bots committed' }); return sendJson(res, 200, r.configured ? r : { ok: false, configured: false, error: 'Set GITHUB_TOKEN (and GITHUB_REPO) on the server to commit from here. Download the file instead and commit it by hand.' }); }
        catch (e) { return sendJson(res, 502, { ok: false, error: String(e && e.message || e).slice(0, 200) }); }
      }
      else if (b.op === 'train') {
        if (botTrain && botTrain.running) return sendJson(res, 409, { ok: false, error: 'A training session is already running.' });
        const job = botTrain = { running: true, cancel: false, rows: [], total: Math.max(1, Math.min(20, Number(b.matches) || 6)), summary: null, startedAt: Date.now() };
        const mode = Number(b.mode) === 3 ? 3 : 2, lvl = BOT_LEVEL_IDS.includes(b.level) ? b.level : 'normal';
        trainingSession({ a: JSON.parse(JSON.stringify(L.brain)), b: emptyBrain(), matches: job.total, mode, level: lvl, map: MAPS[b.map] ? b.map : null, yieldFn: () => new Promise((r) => setImmediate(r)), onRow: (row) => job.rows.push(row), cancelled: () => job.cancel })
          .then((sum) => { job.summary = sum; }).catch((e) => { job.error = String(e && e.message || e); }).finally(() => { job.running = false; });
        done(`bot training session started (${job.total} matches)`);
      }
      else if (b.op === 'export') return sendJson(res, 200, { ok: true, text: L.exportText() });
      else if (b.op === 'cancel') { if (botTrain) botTrain.cancel = true; }
      else return sendJson(res, 400, { ok: false, error: 'Unknown action.' });
    }
    const { token, repo } = githubConfig();
    return sendJson(res, 200, { ok: true, ...botLearner.describe(), levels: LEVELS, github: !!token, repo, train: botTrain && { running: botTrain.running, total: botTrain.total, rows: botTrain.rows, summary: botTrain.summary, error: botTrain.error || null } });
  }
  if (route === '/api/admin/botnames') {
    if (req.method === 'POST') { const b = await readJson(req, 8192); const list = setBotNames(b.names); await saveKey('cfg:botnames', Array.isArray(b.names) ? list : null); mod.add({ kind: 'botnames', who: actor, detail: `${list.length} bot names` }); }
    return sendJson(res, 200, { ok: true, names: getBotNames(), defaults: DEFAULT_BOT_NAMES });
  }
  if (route === '/api/admin/hudlayout' && req.method === 'POST') {
    const b = await readJson(req, 16384);
    hudDefault = b.layout === null ? null : cleanHud(b.layout);
    await saveKey('cfg:hudlayout2', hudDefault);
    mod.add({ kind: 'hud', who: actor, detail: hudDefault ? 'new HUD default for everyone' : 'HUD default cleared' });
    return sendJson(res, 200, { ok: true, layout: hudDefault });
  }
  if (route === '/api/admin/notes' && req.method === 'GET') return sendJson(res, 200, { ok: true, notes, canManage: sessionOwner || (sessionDev && can(sessionDev, 'requestsadm')), canSend: sessionOwner || (sessionDev && can(sessionDev, 'notes')) });
  if (route === '/api/admin/notes' && req.method === 'POST') {
    if (sessionDev && !can(sessionDev, 'notes')) return sendJson(res, 403, { ok: false, error: 'The owner has not given you that power.' });
    const b = await readJson(req);
    const text = String(b.text || '').replace(/[<>]/g, '').trim().slice(0, 500);
    if (text.length < 3) return sendJson(res, 400, { ok: false, error: 'Write a few words first.' });
    notes.push({ id: crypto.randomBytes(5).toString('hex'), by: actor, text, at: Date.now(), done: false }); notes = notes.slice(-200);
    await saveKey('cfg:notes', notes); mod.add({ kind: 'notes', who: actor, detail: text.slice(0, 80) });
    return sendJson(res, 200, { ok: true, notes });
  }
  if (route === '/api/admin/notes/update' && req.method === 'POST') {
    const b = await readJson(req); const n = notes.find((x) => x.id === b.id);
    if (!n) return sendJson(res, 404, { ok: false, error: 'No such note.' });
    if (b.delete) notes = notes.filter((x) => x !== n); else n.done = !!b.done;
    await saveKey('cfg:notes', notes);
    return sendJson(res, 200, { ok: true, notes });
  }
  if (route === '/api/admin/suggestions' && req.method === 'GET') {
    if (sessionDev && !can(sessionDev, 'suggestions') && !can(sessionDev, 'requestsadm')) return sendJson(res, 403, { ok: false, error: 'The owner has not given you that power.' });
    return sendJson(res, 200, { ok: true, suggestions, canDelete: sessionOwner || (sessionDev && can(sessionDev, 'suggestions')) });
  }
  if (route === '/api/admin/suggestions/delete' && req.method === 'POST') {
    const b = await readJson(req); suggestions = suggestions.filter((x) => x.id !== b.id); await saveKey('cfg:suggestions', suggestions);
    return sendJson(res, 200, { ok: true, suggestions });
  }
  if (route === '/api/admin/redeploy' && req.method === 'POST') {
    const hook = String(process.env.RENDER_DEPLOY_HOOK_URL || '').trim();
    if (!/^https:\/\/api\.render\.com\/deploy\//.test(hook)) return sendJson(res, 400, { ok: false, error: 'No deploy hook is set here. Merging to main on GitHub deploys the server by itself; to restart it without a change, use Redeploy on the hosting dashboard.' });
    try { const r = await fetch(hook, { method: 'POST' }); mod.add({ kind: 'redeploy', who: actor, detail: `redeploy requested (${r.status})` }); return sendJson(res, r.ok ? 200 : 502, { ok: r.ok, error: r.ok ? undefined : `Render answered ${r.status}.` }); } catch { return sendJson(res, 502, { ok: false, error: 'Could not reach Render.' }); }
  }
  if (route === '/api/admin/botmatch' && req.method === 'POST') { // bots against bots, watched live
    const b = await readJson(req);
    const mode = b.mode === 'ffa' ? 'ffa' : b.mode === 3 ? 3 : 2;
    const map = typeof b.map === 'string' && MAPS[b.map] && !MAPS[b.map].hidden && b.map !== 'range' ? b.map : null;
    if (!map || (mode === 'ffa') !== FFA_MAP_IDS.includes(map)) return sendJson(res, 400, { ok: false, error: 'Pick a map that fits the mode.' });
    if (rooms.filter((r) => r.botmatch).length >= 4) return sendJson(res, 429, { ok: false, error: 'Four bot battles are already running.' });
    const room = new Room(mode, map, { private: true, bots: BOT_LEVEL_IDS.includes(b.bots) ? b.bots : 'normal', onFlag });
    room.rid = nextRid++; room.botmatch = actor; room.noStats = true;
    rooms.push(room);
    mod.add({ kind: 'botmatch', who: actor, detail: `${MAPS[map].name} (${mode === 'ffa' ? 'free-for-all' : mode + 'v' + mode})` });
    return sendJson(res, 200, { ok: true, room: room.rid });
  }
  if (route === '/api/admin/dev' && req.method === 'POST') { // owner: make an account a dev (or take it away)
    const db = await readJson(req);
    const name = String(db.username || '').trim().toLowerCase();
    if (!/^[a-z0-9_ .-]{2,24}$/.test(name)) return sendJson(res, 400, { ok: false, error: 'Type the account name.' });
    if (db.powers !== undefined) { devGrants.set(name, cleanGrants(db.powers)); await saveDevPowers(); if (db.on === undefined) { mod.add({ kind: 'dev', who: 'admin', detail: `${name}: dev powers changed` }); return sendJson(res, 200, { ok: true, devs: [...devSet], grants: Object.fromEntries(devGrants) }); } }
    if (db.on === false) devSet.delete(name); else { const u = await auth.getUser(name).catch(() => null); if (!u) return sendJson(res, 404, { ok: false, error: 'No account with that name.' }); devSet.add(name); }
    await saveDevs();
    mod.add({ kind: 'dev', who: 'admin', detail: `${name} ${db.on === false ? 'is no longer a dev' : 'is now a dev'}` });
    return sendJson(res, 200, { ok: true, devs: [...devSet], grants: Object.fromEntries(devGrants) });
  }
  if (route === '/api/admin/devs' && req.method === 'GET') return sendJson(res, 200, { ok: true, devs: [...devSet], grants: Object.fromEntries(devGrants) });
  if (route === '/api/admin/asset' && req.method === 'POST') { // upload a .glb model or a sound (base64 in JSON)
    const ub = await readJson(req, uploadBodyMax('texture') > uploadBodyMax('model') ? uploadBodyMax('texture') : uploadBodyMax('model'));
    const kind = ub.kind === 'sound' ? 'sound' : ub.kind === 'image' ? 'image' : ub.kind === 'texture' ? 'texture' : 'model';
    if (sessionDev && kind !== 'image' && kind !== 'texture' && !can(sessionDev, 'models')) return sendJson(res, 403, { ok: false, error: 'The owner has not given you that power.' });
    if (sessionDev && kind === 'image' && !can(sessionDev, 'tuning') && !can(sessionDev, 'models')) return sendJson(res, 403, { ok: false, error: 'The owner has not given you that power.' });
    if (sessionDev && kind === 'texture' && !can(sessionDev, 'maps') && !can(sessionDev, 'models')) return sendJson(res, 403, { ok: false, error: 'The owner has not given you that power.' });
    if (typeof ub.data !== 'string' || ub.data.length > uploadBodyMax(kind) || !/^[A-Za-z0-9+/=\s]*$/.test(ub.data)) return sendJson(res, 400, { ok: false, error: 'That upload is not valid or too big.' });
    if (assetItems.length >= LIMITS.items) return sendJson(res, 400, { ok: false, error: `Up to ${LIMITS.items} files; delete one first.` });
    if (assetItems.filter((a) => a.kind === kind).length >= LIMITS.perKind[kind]) return sendJson(res, 400, { ok: false, error: `There are already ${LIMITS.perKind[kind]} uploaded ${kind === 'image' ? 'pictures' : kind === 'texture' ? 'map textures' : kind + 's'}. Delete some first.` });
    let buf; try { buf = Buffer.from(String(ub.data || ''), 'base64'); } catch { buf = null; }
    let type = 'model/gltf-binary';
    let ext = '';
    if (kind === 'model') { const e = checkModel(buf); if (e) return sendJson(res, 400, { ok: false, error: e }); }
    else if (kind === 'image' || kind === 'texture') { const c = (kind === 'texture' ? checkTexture : checkImage)(buf); if (c.error) return sendJson(res, 400, { ok: false, error: c.error }); type = c.type; ext = c.ext; }
    else { const c = checkSound(buf); if (c.error) return sendJson(res, 400, { ok: false, error: c.error }); type = c.type; }
    const id = (kind === 'model' ? 'm' : kind === 'image' ? 'i' : kind === 'texture' ? 't' : 's') + crypto.randomBytes(5).toString('hex');
    try { await store.set(`asset:${id}`, buf.toString('base64')); } catch { return sendJson(res, 500, { ok: false, error: 'The server could not store that file (too big for its storage?).' }); }
    const item = { id, kind, name: cleanAssetName(ub.name, kind === 'model' ? 'Model' : kind === 'image' ? 'Picture' : kind === 'texture' ? 'Texture' : 'Sound'), type, bytes: buf.length, by: sessionDev || 'owner', t: Date.now(), ...(ext ? { ext, url: `/uploads/${id}.${ext}` } : {}) };
    assetItems.push(item); await saveAssets();
    mod.add({ kind: 'asset', who: item.by, detail: `uploaded ${kind} "${item.name}" (${Math.round(buf.length / 1024)} KB)` });
    return sendJson(res, 200, { ok: true, item, items: assetItems });
  }
  if (route === '/api/admin/asset/delete' && req.method === 'POST') {
    const db = await readJson(req);
    const i = assetItems.findIndex((a) => a.id === db.id);
    if (i < 0) return sendJson(res, 404, { ok: false, error: 'No such file.' });
    if (sessionDev && assetItems[i].kind !== 'image' && assetItems[i].kind !== 'texture' && !can(sessionDev, 'models')) return sendJson(res, 403, { ok: false, error: 'The owner has not given you that power.' });
    const [gone] = assetItems.splice(i, 1);
    await store.del(`asset:${gone.id}`).catch(() => {});
    assetActive = cleanActive(assetActive, idKinds()); await saveAssets();
    if (gone.kind === 'image') { const t = JSON.parse(JSON.stringify(spellTune)); for (const o of Object.values(t)) if (o.icon === `/uploads/${gone.id}.${gone.ext}`) delete o.icon; applyTune(t); await store.set('cfg:spelltune', JSON.stringify(spellTune)); }
    mod.add({ kind: 'asset', who: sessionDev || 'owner', detail: `deleted ${gone.kind} "${gone.name}"` });
    return sendJson(res, 200, { ok: true, items: assetItems, active: assetActive });
  }
  if (route === '/api/admin/clips' && req.method === 'GET') { await tuneReady; return sendJson(res, 200, { ok: true, items: clipItems, slots: animCfg.clips || {}, limits: { bytes: CLIP_LIMITS.bytes, total: CLIP_LIMITS.total } }); }
  if (route === '/api/admin/clip' && req.method === 'POST') { // a clip the browser converted from a Mixamo .fbx / .glb: compact JSON, strictly checked
    await tuneReady;
    const ub = await readJson(req, Math.ceil(CLIP_LIMITS.bytes * 1.4) + 4096);
    const nameErr = checkSourceName(ub.file); if (nameErr) return sendJson(res, 400, { ok: false, error: nameErr });
    let head = null; try { head = Buffer.from(String(ub.head || ''), 'base64'); } catch { /* none */ }
    const headErr = checkSourceHead(head); if (headErr) return sendJson(res, 400, { ok: false, error: headErr });
    if (!ub.clip || typeof ub.clip !== 'object') return sendJson(res, 400, { ok: false, error: 'No clip in that upload.' });
    const v = validateClip({ ...ub.clip, name: ub.name || ub.clip.name });
    if (v.error) return sendJson(res, 400, { ok: false, error: v.error });
    const text = JSON.stringify(v.clip);
    if (Buffer.byteLength(text) > CLIP_LIMITS.bytes) return sendJson(res, 400, { ok: false, error: `A clip can be ${CLIP_LIMITS.bytes / 1048576} MB at most (this one is ${(Buffer.byteLength(text) / 1048576).toFixed(1)} MB).` });
    if (clipItems.length >= CLIP_LIMITS.total) return sendJson(res, 400, { ok: false, error: `Up to ${CLIP_LIMITS.total} clips; delete one first.` });
    const id = 'c' + crypto.randomBytes(5).toString('hex');
    try { await store.set(`clip:${id}`, text); } catch { return sendJson(res, 500, { ok: false, error: 'The server could not store that clip.' }); }
    const item = { id, name: v.clip.name, bytes: Buffer.byteLength(text), ...clipFacts(v.clip), by: sessionDev || 'owner', t: Date.now() };
    clipItems.push(item); await saveClips();
    mod.add({ kind: 'asset', who: item.by, detail: `uploaded animation clip "${item.name}" (${Math.round(item.bytes / 1024)} KB)` });
    return sendJson(res, 200, { ok: true, item, items: clipItems });
  }
  if (route === '/api/admin/clip/delete' && req.method === 'POST') {
    await tuneReady;
    const db = await readJson(req); const i = clipItems.findIndex((c) => c.id === db.id);
    if (i < 0) return sendJson(res, 404, { ok: false, error: 'No such clip.' });
    const [gone] = clipItems.splice(i, 1); await store.del(`clip:${gone.id}`).catch(() => {});
    animCfg = cleanAnimC(animCfg); await saveClips(); await saveAssets();
    mod.add({ kind: 'asset', who: sessionDev || 'owner', detail: `deleted animation clip "${gone.name}"` });
    return sendJson(res, 200, { ok: true, items: clipItems, anim: animCfg });
  }
  if (route === '/api/admin/assets/active' && req.method === 'POST') { // which models and sounds everyone gets, with their placement
    const ab = await readJson(req);
    assetActive = cleanActive(ab.active, idKinds());
    if (ab.anim !== undefined) animCfg = cleanAnimC(ab.anim, sessionDev && !can(sessionDev, 'clips') ? animCfg.clips : undefined); // a dev without the clips power cannot change which clip plays where
    await saveAssets();
    mod.add({ kind: 'assets', who: sessionDev || 'owner', detail: `models/sounds/animation saved (body ${assetActive.body ? 'custom' : 'built-in'}, gun ${assetActive.gun ? 'custom' : 'built-in'}, ${Object.keys(assetActive.sounds).length} sounds)` });
    return sendJson(res, 200, { ok: true, active: assetActive, anim: animCfg });
  }
  if (route === '/api/admin/iconpacks' && req.method === 'GET') { // icon packs: the list (devs with skill art powers)
    await tuneReady;
    return sendJson(res, 200, { ok: true, ...iconPacks.list() });
  }
  if (route === '/api/admin/iconpacks' && req.method === 'POST') { // a new pack: pictures the browser made into 128 x 128 WebP, and/or a zip of such WebP files
    const pb = await readJson(req, 12_000_000);
    const r = await iconPacks.upload(actor, { pack: pb.pack, name: pb.name, icons: pb.icons, zip: pb.zip });
    return sendJson(res, r.ok ? 200 : r.status, r.ok ? { ok: true, ...r, ...iconPacks.list() } : { ok: false, error: r.text });
  }
  if (route === '/api/admin/iconpack/rename' && req.method === 'POST') {
    const rb = await readJson(req);
    const r = await iconPacks.rename(actor, String(rb.id || ''), rb.name);
    return sendJson(res, r.ok ? 200 : r.status, r.ok ? { ok: true, ...iconPacks.list() } : { ok: false, error: r.text });
  }
  if (route === '/api/admin/iconpack/delete' && req.method === 'POST') { // skills that used its pictures go back to their own art
    const rb = await readJson(req);
    const r = await iconPacks.remove(actor, String(rb.id || ''));
    if (!r.ok) return sendJson(res, r.status, { ok: false, error: r.text });
    const t = JSON.parse(JSON.stringify(spellTune)); let n = 0;
    for (const o of Object.values(t)) { const m = PACK_URL.exec(o.icon || ''); if (m && m[1] === r.pack) { delete o.icon; n++; } }
    if (n) { applyTune(t); await store.set('cfg:spelltune', JSON.stringify(spellTune)); }
    return sendJson(res, 200, { ok: true, reset: n, tune: spellTune, ...iconPacks.list() });
  }
  if (route === '/api/admin/commit') { // commit the live data to GitHub: a pull request (or straight onto main), whitelisted files only
    const owner = !sessionDev, may = (id) => owner || can(sessionDev, id);
    const kinds = COMMIT_KINDS.filter((k) => (owner || !k.owner) && k.needs.every(may));
    const { token, repo, base } = githubConfig();
    if (req.method === 'GET') return sendJson(res, 200, { ok: true, github: !!token, repo, base, kinds: kinds.map((k) => ({ id: k.id, label: k.label })), direct: may('numberslive') });
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'POST or GET.' });
    const cb = await readJson(req, 4096);
    const want = [...new Set(Array.isArray(cb.kinds) ? cb.kinds.map(String) : [])];
    if (!want.length) return sendJson(res, 400, { ok: false, error: 'Tick what to commit.' });
    if (want.some((w) => !kinds.some((k) => k.id === w))) return sendJson(res, 403, { ok: false, error: 'The owner has not given you that power.' });
    const direct = !!cb.direct;
    if (direct && !may('numberslive')) return sendJson(res, 403, { ok: false, error: 'The owner has not given you that power.' });
    await tuneReady; await botLearnReady;
    const files = await buildFiles(want, { spellTune, numsTune, rulesTune, mapEdits, customMaps, mapOff: mapOffCfg, hud: hudDefault, clipItems, clipSlots: animCfg.clips || {}, clipFiles: async () => Promise.all(clipItems.map(async (c) => ({ id: c.id, text: await store.get(`clip:${c.id}`) }))), packs: () => iconPacks.all(), brainText: botLearner.exportText() });
    const bad = checkFiles(files);
    if (bad) return sendJson(res, 400, { ok: false, error: bad });
    if (!token) return sendJson(res, 200, { ok: false, configured: false, error: 'No GITHUB_TOKEN on the server, so nothing was committed. Download the files and add them to the repository by hand.', zip: writeZip(files.map((f) => ({ name: f.path, data: f.data }))).toString('base64'), files: files.map((f) => f.path) });
    if (commitBusy) return sendJson(res, 409, { ok: false, error: 'Another commit is still running. Wait a moment.' });
    commitBusy = true;
    try {
      const note = String(cb.note || '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 200);
      const title = `Live changes: ${want.map((w) => COMMIT_KINDS.find((k) => k.id === w).label.toLowerCase()).join(', ')}`.slice(0, 120);
      const r = await commitFiles({ files, title, body: note, by: actor, mode: direct ? 'main' : 'pr', tag: 'live' });
      mod.add({ kind: 'commit', who: actor, detail: r.ok ? `${direct ? 'committed' : 'opened a pull request with'} ${want.join(', ')} (${r.files} files)` : `commit of ${want.join(', ')} failed: ${String(r.error || '').slice(0, 80)}` });
      return sendJson(res, r.ok ? 200 : (r.status || 502), r.ok ? { ok: true, url: r.url, direct: r.direct, files: r.files, branch: r.branch } : { ok: false, error: r.error });
    } finally { commitBusy = false; }
  }
  if (route === '/api/admin/custommap' && req.method === 'POST') { // create or save a custom map (id omitted = new)
    const cb = await readJson(req, 1_500_000);
    const old = typeof cb.id === 'string' ? customMaps[cb.id] : null;
    const c = cleanCustomMap(cb, MAPS, old && old.imp ? old : null);
    if (c.error) return sendJson(res, 400, { ok: false, error: c.error });
    let id = typeof cb.id === 'string' && customMaps[cb.id] ? cb.id : '';
    if (!id) {
      if (Object.keys(customMaps).length >= MAX_CUSTOM_MAPS) return sendJson(res, 400, { ok: false, error: `Up to ${MAX_CUSTOM_MAPS} custom maps; delete one first.` });
      id = `c_${crypto.randomBytes(4).toString('hex').slice(0, 6)}`;
    }
    customMaps[id] = old && old.imp ? { id, name: c.name, from: c.from, imp: true, size: old.size, ffa: old.ffa, model: old.model, mrev: old.mrev, ...(old.credit ? { credit: old.credit } : {}), ...(old.cap ? { cap: old.cap } : {}), walls: c.walls, ...(c.spawns ? { spawns: c.spawns } : { spawns: old.spawns }), ...(old.spawns2 ? { spawns2: old.spawns2 } : {}), ...(c.ffaSpawns ? { ffaSpawns: c.ffaSpawns } : {}), ...(typeof cb.description === 'string' && cb.description.trim() ? { description: cb.description.trim().slice(0, 80) } : {}), ...cleanLook(cb) } : { id, name: c.name, from: c.from, ...(MAPS[c.from].visual ? { rev: MAPS[c.from].visual.rev } : {}), walls: c.walls, ...(c.spawns ? { spawns: c.spawns } : {}), ...(c.ffaSpawns ? { ffaSpawns: c.ffaSpawns } : {}), ...(typeof cb.description === 'string' && cb.description.trim() ? { description: cb.description.trim().slice(0, 80) } : {}), ...cleanLook(cb) };
    registerCustomMap(customMaps[id]); await saveCustomMaps();
    mod.add({ kind: 'maps', who: sessionDev || 'owner', detail: `custom map "${c.name}" saved (${c.walls.length} pieces)` });
    return sendJson(res, 200, { ok: true, map: customMaps[id] });
  }
  if (route === '/api/admin/mapimport' && req.method === 'POST') { // a converted 3D model: pieces + spawns + arena model (the browser did the heavy work, everything is checked again here)
    let ib; try { ib = await readJson(req, IMPORT_BODY_MAX); } catch { return sendJson(res, 400, { ok: false, error: 'That upload is too big or damaged.' }); }
    const c = cleanImport(ib);
    if (c.error) return sendJson(res, 400, { ok: false, error: c.error });
    if (Object.keys(customMaps).length >= MAX_CUSTOM_MAPS) return sendJson(res, 400, { ok: false, error: `Up to ${MAX_CUSTOM_MAPS} custom maps; delete one first.` });
    if (Object.values(customMaps).filter((d) => d.imp).length >= MAX_IMPORTED) return sendJson(res, 400, { ok: false, error: `Up to ${MAX_IMPORTED} imported maps; delete one first.` });
    const id = `c_${crypto.randomBytes(4).toString('hex').slice(0, 6)}`, mid = crypto.randomBytes(5).toString('hex');
    try { await mapStore.savePak(mid, c.pak); } catch { await mapStore.deletePak(mid); return sendJson(res, 500, { ok: false, error: 'The server could not store the arena model.' }); }
    customMaps[id] = { id, ...c.def, model: `/uploads/map/m${mid}.glb`, mrev: 1 };
    registerCustomMap(customMaps[id]); await saveCustomMaps();
    mod.add({ kind: 'maps', who: sessionDev || 'owner', detail: `imported map "${c.def.name}" (${c.def.walls.length} pieces, ${Math.round(c.pak.length / 1024)} KB model)` });
    return sendJson(res, 200, { ok: true, map: customMaps[id] });
  }
  if (route === '/api/admin/custommap/delete' && req.method === 'POST') {
    const db = await readJson(req);
    if (!customMaps[db.id]) return sendJson(res, 404, { ok: false, error: 'No such custom map.' });
    const gone = customMaps[db.id]; delete customMaps[db.id]; hideCustomMap(db.id); await saveCustomMaps();
    if (gone.imp) { await mapStore.deleteWalls(gone.id); const mm = /m([0-9a-f]{10})\.glb$/.exec(gone.model || ''); if (mm) await mapStore.deletePak(mm[1]); }
    mod.add({ kind: 'maps', who: sessionDev || 'owner', detail: `custom map "${gone.name}" deleted` });
    return sendJson(res, 200, { ok: true });
  }
  if (route === '/api/admin/matches' && req.method === 'GET') { // live matches (staff see private ones too)
    const list = rooms.filter((r) => (r.humans().length > 0 || r.botmatch) && !r.range).map((r) => ({ id: r.rid, mode: r.mode, map: r.mapId, mapName: MAPS[r.mapId].name, ranked: !!r.ranked, priv: !!r.private, phase: r.phase, round: r.round, scores: r.scores, humans: r.humans().map((p) => p.name), bots: r.players.filter((p) => p.isBot).length, watching: r.specs.size, paused: !!r.paused }));
    return sendJson(res, 200, { ok: true, matches: list, canStop: sessionOwner || !sessionDev || can(sessionDev, 'matchctl') });
  }
  if (route === '/api/admin/match/info' && req.method === 'GET') { // match tools: the damage meter and state of one live match
    const room = rooms.find((r) => String(r.rid) === new URL(req.url, 'http://x').searchParams.get('id') && !r.range);
    if (!room) return sendJson(res, 404, { ok: false, error: 'That match is over.' });
    room.emptyT = 0; // somebody is looking at it from the panel: keep a bot battle alive
    return sendJson(res, 200, { ok: true, id: room.rid, map: room.mapId, mapName: MAPS[room.mapId].name, mode: room.mode, paused: !!room.paused, phase: room.phase, scores: room.scores || null, players: room.players.filter((p) => !p.dummy).map((p) => ({ id: p.id, name: p.name, team: p.team, bot: !!p.isBot, alive: !!p.alive, hp: Math.round(p.hp), ammo: p.ammo, dmg: Math.round((p.ms && p.ms.dmg) || 0), shots: (p.ms && p.ms.shots) || 0, hits: (p.ms && p.ms.hits) || 0, heads: (p.ms && p.ms.heads) || 0, casts: (p.ms && p.ms.casts) || 0 })) });
  }
  if (route === '/api/admin/match/ctl' && req.method === 'POST') { // match tools: pause, resume, restart the round, refill ammo, reset cooldowns, heal
    if (sessionDev && !can(sessionDev, 'matchctl')) return sendJson(res, 403, { ok: false, error: 'The owner has not given you that power.' });
    const b = await readJson(req); const room = rooms.find((r) => String(r.rid) === String(b.id) && !r.range);
    if (!room) return sendJson(res, 404, { ok: false, error: 'That match is over.' });
    const act = String(b.act || '');
    if (act === 'pause' || act === 'resume') room.paused = act === 'pause';
    else if (act === 'restart') { room.paused = false; room.resetRound(); }
    else if (act === 'ammo') for (const p of room.players) p.ammo = 99;
    else if (act === 'cooldowns') for (const p of room.players) p.cd = p.cd.map(() => 0);
    else if (act === 'heal') for (const p of room.players) if (p.alive) p.hp = p.maxHp;
    else return sendJson(res, 400, { ok: false, error: 'Unknown action.' });
    mod.add({ kind: 'matchctl', who: sessionDev || sessionName || 'admin', detail: `${act} on ${MAPS[room.mapId].name} (match tools)` });
    return sendJson(res, 200, { ok: true, paused: !!room.paused });
  }
  if (route === '/api/admin/match/stop' && req.method === 'POST') {
    if (sessionDev && !can(sessionDev, 'matchctl')) return sendJson(res, 403, { ok: false, error: 'The owner has not given you that power.' });
    const mb = await readJson(req);
    const room = rooms.find((r) => r.rid === mb.id && !r.range);
    if (!room) return sendJson(res, 404, { ok: false, error: 'That match is already over.' });
    const stop = (w) => { send(w, { t: 'error', msg: 'This match was ended by staff.' }); setTimeout(() => { try { w.close(); } catch { /* gone */ } }, 100); };
    for (const p of room.humans()) if (p.ws) stop(p.ws);
    for (const w of [...room.specs]) stop(w);
    mod.add({ kind: 'matchctl', who: sessionDev || sessionName || 'admin', detail: `ended ${MAPS[room.mapId].name} from the admin panel` });
    return sendJson(res, 200, { ok: true });
  }
  if (route === '/api/admin/log' && req.method === 'GET') {
    const online = [...sockets].filter((w) => w.player).map((w) => ({ name: w.player.name, uid: w.player.uid || '', ip: w.ipH || '', room: w.room ? w.room.rid : '-', mode: w.room ? w.room.mode : '-' }));
    const liveRooms = rooms.filter((r) => (r.humans().length > 0 || r.botmatch) && !r.range).length;
    const fullLog = !sessionDev || can(sessionDev, 'changelog');
    return sendJson(res, 200, { ok: true, log: fullLog ? mod.list(200) : mod.list(200).filter((e) => !STAFF_KINDS.has(e.kind)), bans: mod.bans(), online, owners: [...ownerSet], devs: [...devSet], devGrants: Object.fromEntries(devGrants), rooms: liveRooms, uptime: Math.round(process.uptime()), version: VERSION, edits: { skills: Object.keys(spellTune).length, maps: Object.keys(mapEdits).length } });
  }
  if (route === '/api/admin/announce' && req.method === 'POST') { // a banner for Aim Arena, MMO Arena, or both
    const ab = await readJson(req);
    const text = String(ab.text || '').trim().slice(0, 200);
    const target = ab.target === 'mmo' || ab.target === 'both' ? ab.target : 'aim';
    if (!text) return sendJson(res, 400, { ok: false, error: 'Type a message first.' });
    if (target !== 'mmo') announceHere(text, 'Admin');
    mod.add({ kind: 'announce', who: 'admin', detail: `[${target === 'both' ? 'both games' : target === 'mmo' ? 'MMO Arena' : 'Aim Arena'}] ${text.slice(0, 120)}` });
    if (target === 'aim') return sendJson(res, 200, { ok: true });
    const r = await social.announce(text, 'Admin'); // may wait for MMO Arena to wake up
    return sendJson(res, r.ok ? 200 : 502, r.ok ? { ok: true, note: target === 'both' ? 'Sent to both games.' : 'Sent to MMO Arena.' } : { ok: false, error: target === 'both' ? `Shown here, but not in MMO Arena: ${r.reason}` : r.reason });
  }
  if (route === '/api/admin/grants' && req.method === 'GET') {
    const u = await auth.getUser(String(new URL(req.url, 'http://x').searchParams.get('user') || ''));
    return u ? sendJson(res, 200, { ok: true, username: u.username, grants: u.grants || [], owner: isOwner(u.username) }) : sendJson(res, 404, { ok: false, error: 'No account with that name' });
  }
  if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'POST only' });
  const body = await readJson(req);
  if (route === '/api/admin/owner') { // who is the owner (one account). Empty name = nobody (the OWNER_USERS env var still applies)
    const name = String(body.username || '').trim().toLowerCase();
    if (name && !(await auth.getUser(name))) return sendJson(res, 404, { ok: false, error: 'No account with that name. Sign up in the game first.' });
    const envOnly = new Set(String(process.env.OWNER_USERS || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean));
    ownerSet.clear(); for (const n of envOnly) ownerSet.add(n); if (name) ownerSet.add(name);
    await saveOwners();
    return sendJson(res, 200, { ok: true, owners: [...ownerSet] });
  }
  if (route === '/api/admin/grant' || route === '/api/admin/ungrant') { // award (or take back) a custom title / icon / colour for one account
    const name = String(body.username || '').trim();
    const u = await auth.getUser(name);
    if (!u) return sendJson(res, 404, { ok: false, error: 'No account with that name' });
    if (route === '/api/admin/ungrant') {
      const r = await auth.updateUser(u.username, (rec) => { rec.grants = (rec.grants || []).filter((g) => g.id !== String(body.gid)); });
      return sendJson(res, 200, { ok: true, grants: r.grants });
    }
    const text = cleanProfText(body.text, 20), icon = cleanProfIcon(body.icon), color = /^#[0-9a-f]{6}$/i.test(body.color) ? body.color : '#ffffff';
    if (!text && !icon) return sendJson(res, 400, { ok: false, error: 'Give it a title, an icon, or both' });
    const gid = crypto.randomBytes(3).toString('hex');
    const r = await auth.updateUser(u.username, (rec) => { rec.grants = [...(rec.grants || []), { id: gid, text, icon, color }].slice(-12); });
    mod.add({ kind: 'grant', who: u.username.toLowerCase(), detail: `awarded "${icon} ${text}"` });
    return sendJson(res, 200, { ok: true, grants: r.grants });
  }
  const type = body.type === 'ip' ? 'ip' : 'user';
  const id = String(body.id || '').toLowerCase().slice(0, 40);
  if (route === '/api/admin/ban') {
    const hours = Math.max(0, Math.min(24 * 365, Number(body.hours) || 0));
    if (!mod.ban(type, id, hours, body.reason)) return sendJson(res, 400, { ok: false, error: 'Bad ban' });
    mod.add({ kind: 'ban', who: id, detail: `${type} ban, ${hours ? `${hours}h` : 'permanent'}: ${String(body.reason || '').slice(0, 80)}` });
    for (const w of sockets) if ((type === 'user' && w.player && w.player.uid === id) || (type === 'ip' && w.ipH === id)) { send(w, { t: 'error', msg: 'You have been removed from the game.' }); setTimeout(() => w.terminate(), 50); }
    if (type === 'user' && social.enabled) shareModeration(id, 'ban', hours * 60, body.reason);
    return sendJson(res, 200, { ok: true });
  }
  if (route === '/api/admin/unban') {
    const okUnban = mod.unban(type, id);
    if (type === 'user' && social.enabled) shareModeration(id, 'unban', 0, '');
    return sendJson(res, 200, { ok: okUnban });
  }
  return sendJson(res, 404, { ok: false, error: 'Not found' });
}

/** A ban or unban of an account here also applies in MMO Arena (it may be asleep, so this runs in the background and logs a failure). */
function shareModeration(id, op, minutes, reason) {
  social.moderate(id, op, minutes, reason, 'Aim Arena admin').then((r) => {
    if (!r.ok) mod.add({ kind: 'flag', sev: 'flag', flag: 'shared-ban', who: id, detail: `${op} not shared with MMO Arena: ${r.reason}` });
  });
}

/** The latest announcement from an admin (here or from MMO Arena): shown to everyone connected, and to menus for ten minutes. */
let announcement = null;
const ANNOUNCE_SHOW_MS = 10 * 60_000;
function announceHere(text, by) {
  announcement = { t: 'announce', id: Date.now(), text: String(text).slice(0, 200), by: String(by || 'admin').slice(0, 40) };
  for (const w of sockets) send(w, announcement);
}

async function handleApi(req, res, route) {
  try {
    if (route === '/api/games' && req.method === 'GET') {
      let all = false;
      const tk = bearer(req);
      if (tk) { try { const u = await auth.userFromToken(tk); all = !!u && can(u.username, 'watchall'); } catch { /* a normal list */ } }
      const games = rooms.filter((r) => r.humans().length > 0 && !r.range && (all || !r.private)).map((r) => ({ priv: !!r.private,
        id: r.rid, mode: r.mode, map: r.mapId, mapName: MAPS[r.mapId].name, ranked: !!r.ranked, ph: r.phase, rd: r.round, sc: r.scores,
        humans: r.humans().map((p) => p.name), size: r.players.length, watching: r.specs.size,
      })).sort((a, b) => b.humans.length - a.humans.length);
      return sendJson(res, 200, { ok: true, games });
    }
    if (route === '/api/history' && req.method === 'GET') { // the signed-in player's last matches (newest first)
      const u = await auth.userFromToken(bearer(req));
      if (!u) return sendJson(res, 401, { ok: false, error: 'Not signed in' });
      return sendJson(res, 200, { ok: true, matches: Array.isArray(u.hist) ? u.hist.slice(0, 50) : [] });
    }
    if (route === '/api/leaderboard' && req.method === 'GET') {
      const by = new URL(req.url, 'http://x').searchParams.get('by');
      const rows = await auth.leaderboard(by === 'kills' || by === 'rating' ? by : 'wins', 25);
      const shown = rows.map(({ prof, grants, ...r }) => ({ ...r, pf: resolveProf(prof, r, grants || [], isOwner(r.username)) }));
      return sendJson(res, 200, { ok: true, by: by === 'kills' || by === 'rating' ? by : 'wins', rows: shown, persistent: store.kind === 'upstash' });
    }
    if (route === '/api/admin/ping') return sendJson(res, 200, { enabled: ADMIN_KEY.trim().length >= 12, version: VERSION });
    if (route === '/api/status') {
      return sendJson(res, 200, { maint: maint.on ? maint.text || 'Maintenance' : '', version: VERSION, persistent: store.kind === 'upstash', storage: store.kind, online: onlineCount(), sharedAccounts: sharedOn, serviceKey: String(process.env.SERVICE_KEY || '').trim().length >= 20 });
    }
    if (route === '/api/hudmine') { // a signed-in player's own HUD (layout + look), kept on the account
      const u = await auth.userFromToken(bearer(req));
      if (!u) return sendJson(res, 401, { ok: false, error: 'Not signed in' });
      if (req.method === 'POST') {
        if (!hudSaveLimit(clientIp(req))) return sendJson(res, 429, { ok: false, error: 'Slow down' });
        const b = await readJson(req, 32768);
        const layout = b.layout === null ? null : cleanHud(b.layout) || {};
        const style = b.style && typeof b.style === 'object' && !Array.isArray(b.style) && JSON.stringify(b.style).length < 12000 ? b.style : null;
        await store.set(`hud2:${u.username.toLowerCase()}`, JSON.stringify({ layout, style }));
        return sendJson(res, 200, { ok: true });
      }
      let h = null; try { h = JSON.parse((await store.get(`hud2:${u.username.toLowerCase()}`)) || 'null'); } catch { h = null; }
      return sendJson(res, 200, { ok: true, layout: h ? h.layout : undefined, style: h ? h.style : undefined, has: !!h });
    }
    if (route === '/api/hudlayout' && req.method === 'GET') { await staffReady; return sendJson(res, 200, { ok: true, layout: hudDefault }); }
    if (route === '/api/suggest' && req.method === 'POST') { // the suggestion box: signed-in or not, a few a hour
      await staffReady;
      if (!suggestLimit(clientIp(req))) return sendJson(res, 429, { ok: false, error: 'You have sent a few already. Try again later.' });
      const b = await readJson(req);
      const text = String(b.text || '').replace(/[<>]/g, '').trim().slice(0, 300);
      if (text.length < 5) return sendJson(res, 400, { ok: false, error: 'Write a little more.' });
      let by = 'guest';
      const tk = bearer(req);
      if (tk) { try { const u = await auth.userFromToken(tk); if (u) by = u.username; } catch { /* guest */ } }
      suggestions.push({ id: crypto.randomBytes(5).toString('hex'), by, text, at: Date.now() }); suggestions = suggestions.slice(-200);
      await saveKey('cfg:suggestions', suggestions);
      return sendJson(res, 200, { ok: true });
    }
    if (route === '/api/tuning' && req.method === 'GET') { await tuneReady; return sendJson(res, 200, { ok: true, tune: spellTune, rules: rulesTune, rulesInfo: RULES_INFO, rulesBase: BASE_RULES, spellFields: SIM.SPELL_FIELDS || [], nums: numsTune, base: BASE_SPELLS, maps: mapEdits, custom: customMaps, mapoff: MAP_OFF }); }
    if (route === '/api/assets' && req.method === 'GET') { await tuneReady; return sendJson(res, 200, { ok: true, items: assetItems, active: assetActive, anim: animCfg }); }
    if (route.startsWith('/api/asset/') && req.method === 'GET') {
      await tuneReady;
      const it = assetItems.find((a) => a.id === route.slice('/api/asset/'.length));
      const b64 = it ? await store.get(`asset:${it.id}`) : null;
      if (!it || !b64) return sendJson(res, 404, { ok: false, error: 'No such file.' });
      const data = Buffer.from(b64, 'base64');
      res.writeHead(200, { 'Content-Type': it.type, 'Content-Length': data.length, 'Cache-Control': 'public, max-age=31536000, immutable', ...SEC_HEADERS });
      return res.end(data);
    }
    if (route === '/api/patches' && req.method === 'GET') { // public: MMO Arena's menu shows these next to its own
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*', ...SEC_HEADERS });
      return res.end(JSON.stringify({ ok: true, patches: PATCHES }));
    }
    if (route === '/api/announce' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, announcement: announcement && Date.now() - announcement.id < ANNOUNCE_SHOW_MS ? announcement : null });
    }
    if (route === '/api/sso/start' && req.method === 'POST') { // a ticket so MMO Arena can open signed in as this player
      const u = await auth.userFromToken(bearer(req));
      if (!u || !sharedOn) return sendJson(res, 401, { ok: false });
      return sendJson(res, 200, { ok: true, ticket: await auth.ssoStart(u.username) });
    }
    if (route === '/api/sso/redeem' && req.method === 'POST') {
      if (!sharedOn) return sendJson(res, 400, { ok: false });
      const body = await readJson(req);
      const r = await auth.ssoRedeem(body.ticket);
      return r.ok ? sendJson(res, 200, { ok: true, token: r.token, user: r.user }) : sendJson(res, 400, { ok: false, error: r.error });
    }
    if (route === '/api/local-owner' && req.method === 'POST') { // see localOwnerFor
      const name = localOwnerFor(req); if (!name) return sendJson(res, 404, { ok: false });
      const r = await auth.adopt(name); return sendJson(res, 200, { ok: true, token: r.token });
    }
    if (route === '/api/me' && req.method === 'GET') {
      const u = await auth.userFromToken(bearer(req));
      return u ? sendJson(res, 200, { ok: true, profile: profileFor(u) }) : sendJson(res, 401, { ok: false, error: 'Not signed in' });
    }
    if (route.startsWith('/api/admin/')) return await handleAdmin(req, res, route);
    if (route === '/api/svc/announce') { // from MMO Arena's server, signed with the shared SERVICE_KEY
      const want = String(process.env.SERVICE_KEY || '').trim();
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, reason: 'POST only' });
      if (want.length < 20) return sendJson(res, 503, { ok: false, reason: 'Aim Arena has no SERVICE_KEY set.' });
      if (!sameKey(String(req.headers['x-service-key'] || '').trim(), want)) return sendJson(res, 403, { ok: false, reason: 'Bad service key.' });
      const body = await readJson(req);
      if (typeof body.text !== 'string' || !body.text.trim()) return sendJson(res, 400, { ok: false, reason: 'Bad request.' });
      announceHere(body.text.trim(), `${String(body.by || 'admin').replace(/[^A-Za-z0-9_ ]/g, '').slice(0, 32) || 'admin'} (MMO Arena)`);
      return sendJson(res, 200, { ok: true });
    }
    if (route === '/api/svc/profile') { // from MMO Arena's server: this player's Aim Arena stats, for the game selection page
      const want = String(process.env.SERVICE_KEY || '').trim();
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, reason: 'POST only' });
      if (want.length < 20) return sendJson(res, 503, { ok: false, reason: 'Aim Arena has no SERVICE_KEY set.' });
      if (!sameKey(String(req.headers['x-service-key'] || '').trim(), want)) return sendJson(res, 403, { ok: false, reason: 'Bad service key.' });
      const body = await readJson(req);
      const pu = typeof body.name === 'string' ? await auth.getUser(body.name) : null;
      if (!pu) return sendJson(res, 200, { ok: true, profile: null });
      return sendJson(res, 200, { ok: true, profile: { rating: pu.rating, rank: rankFor(pu.rating), wins: pu.wins, losses: pu.losses, kills: pu.kills || 0, deaths: pu.deaths || 0, xp: pu.xp || 0, matches: pu.matches } });
    }
    if (route === '/api/friends' || route === '/api/friends/op' || route === '/api/presence') {
      const u = await auth.userFromToken(bearer(req));
      if (!u) return sendJson(res, 401, { ok: false, error: 'Not signed in' });
      if (!social.enabled) return sendJson(res, 200, { ok: true, enabled: false, friends: [], requests: [] });
      if (!friendLimit(u.username.toLowerCase())) return sendJson(res, 429, { ok: false, error: 'Slow down a little.' });
      if (route === '/api/presence') {
        if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'POST only' });
        await readJson(req);
        if (!sockets.size || ![...sockets].some((w) => w.player && w.player.uid === u.username)) await social.setPresence(u.username, 'menu', '');
        return sendJson(res, 200, { ok: true });
      }
      let note, reason;
      if (route === '/api/friends/op') {
        if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'POST only' });
        const body = await readJson(req);
        const r = await social.op(u.username, body.op, body.name);
        if (r.ok) note = r.note; else reason = r.reason;
      } else if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'GET only' });
      const list = await social.list(u.username);
      return sendJson(res, 200, { ok: !reason, enabled: true, ...list, ...(note ? { note } : {}), ...(reason ? { error: reason } : {}) });
    }
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'POST only' });
    if (!authLimit(clientIp(req))) return sendJson(res, 429, { ok: false, error: 'Too many attempts, wait a minute' });
    if (route === '/api/profile') {
      const u = await auth.userFromToken(bearer(req));
      if (!u) return sendJson(res, 401, { ok: false, error: 'Not signed in' });
      const body = await readJson(req);
      const pick = cleanProfPick(body.prof);
      const after = await auth.updateUser(u.username, (rec) => { rec.prof = pick; });
      return sendJson(res, 200, { ok: true, profile: profileFor(after) });
    }
    if (route === '/api/logout') {
      await auth.logout(bearer(req));
      return sendJson(res, 200, { ok: true });
    }
    if (route === '/api/signup' || route === '/api/login') {
      const body = await readJson(req);
      if (route === '/api/signup' && !nameAllowed(body.username)) return sendJson(res, 400, { ok: false, error: 'That username is not allowed' });
      if (route === '/api/signup' && !signupLimit(clientIp(req))) return sendJson(res, 429, { ok: false, error: 'Too many new accounts from this connection, try again later' });
      if (route === '/api/login' && typeof body.username === 'string' && !loginUserLimit(body.username.toLowerCase().slice(0, 32))) return sendJson(res, 429, { ok: false, error: 'Too many tries for that account, wait a few minutes' });
      const r = await (route === '/api/signup' ? auth.signup(body.username, body.password) : auth.login(body.username, body.password));
      if (!r.ok) return sendJson(res, 400, r);
      return sendJson(res, 200, { ok: true, token: r.token, profile: profileFor(r.user) });
    }
    return sendJson(res, 404, { ok: false, error: 'Not found' });
  } catch (err) {
    console.error('api error', route, err && err.message);
    return sendJson(res, 500, { ok: false, error: 'Server error, try again' });
  }
}

// Static files carry an ETag (and a gzip copy for text) so leaving a match, which reloads the page, answers 304 instead of sending every script and model pack again.
const staticCache = new Map(); // file -> { mtime, size, etag, data, gz }
function sendStatic(req, res, file) {
  fs.stat(file, (e1, st) => {
    if (e1 || !st.isFile()) { res.writeHead(404, SEC_HEADERS).end('not found'); return; }
    const c = staticCache.get(file);
    const send = (ent) => {
      const ext = path.extname(file);
      const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': /\.(pak|webp)$/.test(file) ? (/[?&]v=\w+/.test(req.url || '') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600') : 'no-cache', ETag: ent.etag, Vary: 'Accept-Encoding', ...SEC_HEADERS };
      if (req.headers['if-none-match'] === ent.etag) { res.writeHead(304, headers).end(); return; }
      const gz = ent.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
      if (gz) headers['Content-Encoding'] = 'gzip';
      const body = gz ? ent.gz : ent.data;
      headers['Content-Length'] = body.length;
      res.writeHead(200, headers);
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    if (c && c.mtime === st.mtimeMs && c.size === st.size) return send(c);
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404, SEC_HEADERS).end('not found'); return; }
      const ent = { mtime: st.mtimeMs, size: st.size, data, etag: `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`, gz: null };
      if (/\.(js|html|svg|json)$/.test(file) && data.length > 1024) { try { ent.gz = zlib.gzipSync(data, { level: 6 }); } catch { /* send plain */ } }
      if (staticCache.size < 400) staticCache.set(file, ent);
      send(ent);
    });
  });
}

const server = http.createServer((req, res) => {
  const route = (req.url || '').split('?')[0];
  if (!route.startsWith('/api/') && req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD', ...SEC_HEADERS }).end('method not allowed');
    return;
  }
  if (route === '/version') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache', ...SEC_HEADERS });
    res.end(JSON.stringify({ version: VERSION }));
    return;
  }
  if (route === '/admin' || route === '/admin/' || route === '/admin.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...SEC_HEADERS });
    res.end(ADMIN_PAGE);
    return;
  }
  if (route.startsWith('/api/')) { handleApi(req, res, route); return; }
  const pk = PACK_URL.exec((req.url || '').split('?')[0]);
  if (pk) { // an icon pack picture: only packs and names the store lists, always a WebP
    iconPacks.file(pk[1], pk[2]).then((data) => {
      if (!data) { res.writeHead(404, SEC_HEADERS).end('not found'); return; }
      res.writeHead(200, { 'Content-Type': 'image/webp', 'Content-Length': data.length, 'Cache-Control': 'public, max-age=3600', ...SEC_HEADERS });
      res.end(data);
    }).catch(() => { try { res.writeHead(500, SEC_HEADERS).end('error'); } catch { /* closed */ } });
    return;
  }
  const cu = CLIP_URL.exec(req.url || '');
  if (cu) { // an animation clip: only ids in the list, always JSON
    (async () => {
      await tuneReady;
      const txt = clipItems.some((c) => c.id === cu[1]) ? await store.get(`clip:${cu[1]}`) : null;
      if (!txt) { res.writeHead(404, SEC_HEADERS).end('not found'); return; }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(txt), 'Cache-Control': 'public, max-age=31536000, immutable', ...SEC_HEADERS });
      res.end(txt);
    })().catch(() => { try { res.writeHead(500, SEC_HEADERS).end('error'); } catch { /* closed */ } });
    return;
  }
  const mp = /^\/uploads\/map\/m([0-9a-f]{10})\.pak(\?.*)?$/.exec(req.url || '');
  if (mp) { // the arena model of an imported map: only ids a map lists
    (async () => {
      await tuneReady;
      const listed = Object.values(customMaps).some((d) => d.imp && d.model === `/uploads/map/m${mp[1]}.glb`);
      const data = listed ? await mapStore.loadPak(mp[1]) : null;
      if (!data) { res.writeHead(404, SEC_HEADERS).end('not found'); return; }
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': data.length, 'Cache-Control': 'public, max-age=31536000, immutable', ...SEC_HEADERS });
      res.end(data);
    })().catch(() => { try { res.writeHead(500, SEC_HEADERS).end('error'); } catch { /* closed */ } });
    return;
  }
  const up = /^\/uploads\/([it][0-9a-f]{10})\.(png|webp|jpg)(\?.*)?$/.exec(req.url || '');
  if (up) { // skill art a dev dropped in: only ids in the asset list, only images, served with their own type
    (async () => {
      await tuneReady;
      const it = assetItems.find((a) => a.id === up[1] && (a.kind === 'image' || a.kind === 'texture') && a.ext === up[2]);
      const b64 = it ? await store.get(`asset:${it.id}`) : null;
      if (!it || !b64) { res.writeHead(404, SEC_HEADERS).end('not found'); return; }
      const data = Buffer.from(b64, 'base64');
      res.writeHead(200, { 'Content-Type': it.type, 'Content-Length': data.length, 'Cache-Control': 'public, max-age=31536000, immutable', ...SEC_HEADERS });
      res.end(data);
    })().catch(() => { try { res.writeHead(500, SEC_HEADERS).end('error'); } catch { /* closed */ } });
    return;
  }
  const file = resolveFile(req.url || '/');
  if (!file) { res.writeHead(404, SEC_HEADERS).end('not found'); return; }
  sendStatic(req, res, file);
});

// ------------------------------------------------------------------ ranked bookkeeping
function teamAvg(room, team) {
  const ps = room.players.filter((p) => p.team === team);
  return ps.reduce((a, p) => a + (p.isBot || !p.uid ? 1000 : p.rating), 0) / Math.max(1, ps.length);
}

/** Apply a rating change to a human's account and tell their client. */
function applyRating(player, delta, won) {
  if (!player.uid) return;
  const uid = player.uid;
  player.rating = Math.max(0, player.rating + delta);
  auth.updateUser(uid, (u) => {
    u.peak = Math.max(u.peak || 0, u.rating || 0); u.rating = Math.max(0, u.rating + delta); u.peak = Math.max(u.peak, u.rating);
    u.matches++;
    if (won) u.wins++; else u.losses++;
    // match history: the entry is written by flushStats; whichever of the two runs second joins the rating change to it
    const h0 = Array.isArray(u.hist) ? u.hist[0] : null;
    if (h0 && h0.r === undefined && Date.now() - h0.at < 60000) h0.r = delta; else u.pendR = { delta, at: Date.now() };
  }).then((u) => {
    if (u && player.ws && player.ws.readyState === 1) {
      player.ws.send(JSON.stringify({ t: 'rating', delta, rating: u.rating, rank: rankFor(u.rating), won: !!won }));
    }
  }).catch((e) => console.error('rating update failed', e && e.message));
}

function onMatchEnd(room, winner) {
  for (const p of room.players) {
    if (p.isBot || !p.uid) continue;
    const mine = teamAvg(room, p.team), theirs = teamAvg(room, 1 - p.team);
    const won = winner === p.team;
    applyRating(p, eloDelta(mine, theirs, won ? 1 : 0), won);
  }
}

function onForfeit(room, p) { // left a ranked match before it ended: counts as a loss
  const mine = teamAvg(room, p.team), theirs = teamAvg(room, 1 - p.team);
  applyRating(p, eloDelta(mine, theirs, 0), false);
}

// ------------------------------------------------------------------ lobby + sockets
/** What an account has earned towards skins (skins.js); a guest has nothing yet, the owner everything. */
const whoOf = (u) => (u ? { level: levelFor(u.xp || 0), peak: Math.max(u.peak || 0, u.rating || 0), gods: u.gods || {}, all: isOwner(u.username) } : { level: 1 });
/** Send a human's pending kills/deaths (and, at match end, the match itself) to their account. */
function flushStats(room, p, matchEnded, winner) {
  if (!p.uid || p.isBot || room.noStats) return;
  const kills = p.sKills, deaths = p.sDeaths;
  const rivals = p.rvDelta && Object.keys(p.rvDelta).length ? p.rvDelta : null;
  p.rvDelta = {};
  const daily = { kills, heads: p.dHeads, damage: Math.round(p.dDmg), casts: p.dCasts };
  p.sKills = 0; p.sDeaths = 0; p.dHeads = 0; p.dDmg = 0; p.dCasts = 0;
  const won = matchEnded && winner === p.team && winner >= 0;
  const xp = kills * XP_PER_KILL + (matchEnded ? XP_MATCH + (won ? XP_WIN : 0) : 0);
  if (matchEnded && room.humans().length >= 2) { daily.played = 1; if (won) daily.wins = 1; } // matches against bots only do not count
  if (!kills && !deaths && !matchEnded && !daily.heads && !daily.damage && !daily.casts) return;
  const before = p.xp || 0;
  p.xp = before + xp;
  if (matchEnded) { // keep a compact history entry per finished (non-practice) match, newest 50
    const entry = { at: Date.now(), map: room.mapId, mode: room.ffa ? 'ffa' : room.mode, res: room.ffa ? (won ? 'win' : 'loss') : winner < 0 ? 'draw' : won ? 'win' : 'loss', sc: room.ffa ? [p.kills, p.deaths].slice(0, 1) : room.scores.slice(), k: p.kills, d: p.deaths, ranked: !!room.ranked };
    auth.updateUser(p.uid, (u) => {
      if (u.pendR && Date.now() - u.pendR.at < 60000 && room.ranked) { entry.r = u.pendR.delta; u.pendR = null; }
      u.hist = [entry, ...(Array.isArray(u.hist) ? u.hist : [])].slice(0, 50);
    }).catch((e) => console.error('history update failed', e && e.message));
  }
  auth.addStats(p.uid, { god: p.model, kills, deaths, xp, played: matchEnded, won, daily, rivals }).then((u) => {
    if (!u) return;
    p.xp = u.xp;
    if (matchEnded && p.ws && p.ws.readyState === 1) {
      const lv0 = levelFor(before), lv1 = levelFor(u.xp);
      const unlocked = [];
      for (let l = lv0 + 1; l <= lv1; l++) unlocked.push(...unlocksAt(l));
      { const now = whoOf(u), was = { ...now, level: lv0, gods: { ...now.gods, [p.model]: { ...(now.gods[p.model] || {}), w: ((now.gods[p.model] || {}).w || 0) - (won ? 1 : 0), k: ((now.gods[p.model] || {}).k || 0) - kills } } }; for (const s of SKINS) if (!now.all && skinOpen(s, now) && !skinOpen(s, was)) unlocked.push(s.god ? `${s.name}, a skin for ${MODELS[s.god].name}` : `the ${s.name} skin`); }
      p.ws.send(JSON.stringify({ t: 'xp', gained: xp, xp: u.xp, level: lv1, up: lv1 > lv0, unlocked, kills: u.kills, mwins: u.mwins, gods: u.gods, peak: u.peak, daily: u.daily, newDaily: u.newDaily || [], dailyXp: dailyFor(dayKey()).filter((c) => (u.newDaily || []).includes(c.id)).reduce((a, c) => a + c.xp, 0) }));
    }
  }).catch((e) => console.error('stats update failed', e && e.message));
}
const onStats = (room, winner) => { for (const p of room.players) flushStats(room, p, true, winner); };
const onLeave = (room, p) => flushStats(room, p, false, -1);
/** Two real players killed each other: keep both sides' lifetime tally and tell them. */
function onRivalKill(room, killer, victim) {
  const upd = (me, opp, iKilled) => {
    me.rivals = me.rivals || {};
    me.rvDelta = me.rvDelta || {};
    const key = opp.uid;
    const r = me.rivals[key] || { n: opp.name, k: 0, d: 0 };
    const dd = me.rvDelta[key] || { n: opp.name, k: 0, d: 0 };
    if (iKilled) { r.k++; dd.k++; } else { r.d++; dd.d++; }
    r.n = opp.name; dd.n = opp.name;
    me.rivals[key] = r; me.rvDelta[key] = dd;
    if (me.ws && me.ws.readyState === 1) me.ws.send(JSON.stringify({ t: 'riv', key, n: opp.name, k: r.k, d: r.d, won: iKilled ? 1 : 0 }));
  };
  upd(killer, victim, true);
  upd(victim, killer, false);
}

/** Called by rooms when a client does something a real client never does. */
function onFlag(room, p, kind, detail, sev) {
  const ws = p.ws;
  mod.add({ kind: 'flag', sev, flag: kind, who: p.uid || p.name, guest: !p.uid, ip: ws && ws.ipH, room: room.rid, mode: room.mode, detail });
  console.warn(`[anti-cheat] ${sev} ${kind} ${p.uid || p.name}: ${detail}`);
  if (sev === 'kick' && ws) { send(ws, { t: 'error', msg: 'Disconnected: unusual network behaviour.' }); setTimeout(() => ws.terminate(), 50); }
}
let nextRid = 1;
const lobby = new Lobby((mode, mapId, ranked, bots) => { const r = new Room(mode, mapId, { ranked, bots, onMatchEnd, onForfeit, onStats, onLeave, onFlag, onRivalKill }); r.rid = nextRid++; return r; });
const rooms = lobby.rooms;
const sockets = new Set();
const onlineCount = () => [...sockets].filter((w) => w.player).length;

function cleanName(raw) {
  const n = String(raw || '').replace(/[^\w \-]/g, '').trim().slice(0, 14);
  return n || 'Player';
}

function cleanLoadout(raw) {
  const out = [];
  if (Array.isArray(raw)) for (const id of raw) if (SPELLS[id] && !out.includes(id) && out.length < SLOT_COUNT) out.push(id);
  for (const id of [...DEFAULT_LOADOUT, ...Object.keys(SPELLS)]) if (out.length < SLOT_COUNT && !out.includes(id)) out.push(id);
  return loadoutCost(out) <= LOADOUT_BUDGET ? out : [...DEFAULT_LOADOUT]; // over the point budget: fall back to the default set
}

function cleanModel(raw) {
  return typeof raw === 'string' && Object.hasOwn(MODELS, raw) ? raw : DEFAULT_MODEL;
}

const send = (ws, obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };

async function handleJoin(ws, m) {
  if (ws.player || ws.ticket || ws.specRoom) return;
  const isRange = m.mode === 'range';
  const ffa = m.mode === 'ffa' || isRange;
  const mode = ffa ? 'ffa' : m.mode === 3 ? 3 : 2;
  // team modes use team maps, free-for-all uses the big deathmatch map(s)
  const allowed = ffa ? FFA_MAP_IDS : TEAM_MAP_IDS;
  const ranked = !ffa && m.queue === 'ranked'; // no ranked free-for-all
  const modeKey = ffa ? 'ffa' : mode === 3 ? 'm3' : 'm2', qKey = ranked ? 'ranked' : 'quick';
  const offer = allowed.filter((id) => mapAllowed(id, modeKey, qKey)); // the owner can switch maps off per mode and queue
  const wantMap = typeof m.map === 'string' ? mapIdOf(m.map) : '';
  const map = isRange ? 'range' : offer.includes(wantMap) ? wantMap : (offer[0] || allowed[0]);
  // "random" (the default): Quick Play and ranked rotate through every map that is on for this mode, never a custom one
  const pool = offer.filter((id) => !(MAPS[id] && MAPS[id].custom));
  const bots = !ranked && BOT_LEVEL_IDS.includes(m.bots) ? m.bots : 'normal';
  const team = !ffa && (m.team === 0 || m.team === 1) ? m.team : -1;
  let user = null;
  if (typeof m.token === 'string' && m.token) {
    try { user = await auth.userFromToken(m.token); } catch { user = null; }
  }
  if (ranked && !user) { send(ws, { t: 'error', msg: 'Sign in to play ranked.' }); return; }
  if (maint.on && !(user && (isOwner(user.username) || isDev(user.username)))) { send(ws, { t: 'error', msg: maint.text || 'The game is in maintenance. Try again in a little while.' }); return; }
  if (user && mod.isBanned('user', user.username)) { send(ws, { t: 'error', msg: 'This account is suspended.' }); return; }
  if (user && sharedOn) { // a ban given in MMO Arena (or here) applies in both games
    let why = null;
    try { why = await auth.banOf(user.username); } catch { why = null; }
    if (why) { send(ws, { t: 'error', msg: why }); return; }
  }
  if (ws.readyState !== 1 || ws.player || ws.ticket) return;

  ws.uid = user ? user.username : null;
  let name = user ? user.username : guestName(m.name);
  if (!user) { // a guest may not pose as a registered player
    let taken = null;
    try { taken = await auth.getUser(name); } catch { taken = null; }
    if (taken) name = guestName('');
  }
  const loadout = cleanLoadout(m.loadout);
  const level = user ? (isOwner(user.username) ? MAX_LEVEL : levelFor(user.xp || 0)) : 1; // the owner has every look unlocked
  const look = clampLook({ ...(m.look && typeof m.look === 'object' ? m.look : {}), model: cleanModel(m.look && m.look.model ? m.look.model : m.model) }, level, whoOf(user));
  const model = look.model;
  const rating = user ? user.rating : 1000;

  const ticket = {
    mode, map, ranked, team, rating, since: 0, bots,
    offer: !isRange && m.queue !== 'custom' && m.map === 'random' && pool.length ? pool : null,
    place(room) {
      const w = user ? wearFor(user) : null;
      const p = room.addHuman(ws, name, loadout, model, { team, look, uid: user ? user.username : null, rating, pf: w && (w.i || w.t || w.nc || w.ns) ? [w.i, w.t, w.tc, w.nc, w.ns] : null });
      if (p) { p.xp = user ? user.xp || 0 : 0; p.rivals = user && user.rivals ? JSON.parse(JSON.stringify(user.rivals)) : {}; p.rvDelta = {}; }
      if (!p) return false;
      ws.player = p; ws.room = room; ws.ticket = null;
      if (user && social.enabled) social.setPresence(user.username, 'match', describeRoom(room));
      send(ws, {
        t: 'welcome', id: p.id, team: p.team, mode, map: room.mapId, ranked, loadout: p.loadout, model: p.model, look: p.look, name,
        rating: user ? rating : null, rank: user ? rankFor(rating) : null, range: !!room.range, custom: room.custom || null, level, xp: user ? user.xp || 0 : 0,
      });
      return true;
    },
  };
  if (m.queue === 'custom' && !isRange) { // custom practice match: a private room with your own rules, bots fill every other slot, nothing counts
    const room = new Room(mode, map, { private: true, custom: m.custom, bots, onFlag });
    room.rid = nextRid++;
    lobby.rooms.push(room);
    ticket.place(room);
    return;
  }
  if (isRange) { // a private room for this player only (never matched with anyone else, not listed, no stats)
    const room = new Room('ffa', 'range', { range: true, onFlag });
    room.rid = nextRid++;
    lobby.rooms.push(room);
    ticket.place(room);
    return;
  }
  if (!lobby.enter(ticket)) {
    ws.ticket = ticket;
    if (user && social.enabled) social.setPresence(user.username, 'queue', 'Searching for a match');
    send(ws, { t: 'queue', waited: 0, searching: lobby.queueInfo(ticket).searching });
  }
}

const ipConns = new Map();
const MAX_CONN_PER_IP = Number(process.env.MAX_CONN_PER_IP) || 10;
/** Handshake gate: same-site origins only, banned IPs out, and a cap on sockets per address. */
function verifyUpgrade(req) {
  const origin = req.headers.origin;
  if (origin) {
    let host = '';
    try { host = new URL(origin).host; } catch { return false; }
    const ok = [req.headers.host, ...String(process.env.ALLOWED_ORIGINS || '').split(',').map((x) => x.trim()).filter(Boolean)];
    if (!ok.some((a) => a === host || a === origin)) return false;
  }
  const ip = ipHash(clientIp(req));
  if (mod.isBanned('ip', ip)) return false;
  return (ipConns.get(ip) || 0) < MAX_CONN_PER_IP;
}

attachWebSocket(server, (ws, req) => {
  ws.ipH = ipHash(clientIp(req));
  ipConns.set(ws.ipH, (ipConns.get(ws.ipH) || 0) + 1);
  ws.win = { t: 0, n: 0, strikes: 0 };
  ws.player = null;
  ws.room = null;
  ws.ticket = null;
  ws.specRoom = null;
  sockets.add(ws);

  ws.on('message', (raw) => {
    const nowMs = Date.now();
    if (nowMs - ws.win.t > 1000) { ws.win.t = nowMs; ws.win.n = 0; }
    if (++ws.win.n > 150) { // a real client sends about 65 messages a second
      if (ws.win.n === 151 && ++ws.win.strikes >= 5) { mod.add({ kind: 'flag', sev: 'kick', flag: 'spam', who: ws.player ? ws.player.uid || ws.player.name : 'unknown', ip: ws.ipH, detail: 'message flood' }); ws.terminate(); }
      return;
    }
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;

    if (m.t === 'in') {
      if (ws.player) ws.room.queueInput(ws.player, m);
    } else if (m.t === 'ping') {
      ws.send(JSON.stringify({ t: 'pong', ts: m.ts }));
    } else if (m.t === 'sq') { // answer to the server's own round-trip probe (used to limit lag-compensation rewind)
      if (ws.probe && m.n === ws.probe.n && ws.player) {
        const rtt = performance.now() - ws.probe.t;
        ws.player.rttMs = ws.player.rttMs == null ? rtt : ws.player.rttMs * 0.8 + rtt * 0.2;
        ws.probe = null;
      }
    } else if (m.t === 'report') {
      handleReport(ws, m);
    } else if (m.t === 'spectate') {
      spectate(ws, m).catch((e) => console.error('spectate error', e && e.message));
    } else if (m.t === 'devctl') {
      devControl(ws, m);
    } else if (m.t === 'join') {
      handleJoin(ws, m).catch((e) => console.error('join error', e && e.message));
    } else if (m.t === 'cancel') {
      if (ws.ticket) { lobby.cancel(ws.ticket); ws.ticket = null; }
    } else if (m.t === 'rematch') {
      if (ws.player) ws.room.setRematch(ws.player);
    } else if (m.t === 'pick') {
      if (ws.player) ws.room.setPick(ws.player, cleanModel(m.model), cleanLoadout(m.loadout));
    }
  });

  ws.on('close', () => {
    sockets.delete(ws);
    ipConns.set(ws.ipH, Math.max(0, (ipConns.get(ws.ipH) || 1) - 1));
    if (ws.ticket) { lobby.cancel(ws.ticket); ws.ticket = null; }
    if (ws.specRoom) { ws.specRoom.specs.delete(ws); ws.specRoom = null; }
    if (ws.player) ws.room.removeHuman(ws.player);
    ws.player = null;
    // leaving a game puts them back in the menu (their next menu heartbeat keeps it fresh)
    if (ws.uid && social.enabled) social.setPresence(ws.uid, 'menu', '');
  });
}, verifyUpgrade);


/** Watch a game. A dev with the "watch any match" power also gets private matches, live (no delay), and match controls. */
async function spectate(ws, m) {
  if (ws.player || ws.ticket || ws.specRoom) return;
  let who = null;
  if (m.token) { try { const u = await auth.userFromToken(String(m.token)); if (u && (isOwner(u.username) || isDev(u.username))) who = u.username; } catch { /* watch as a normal spectator */ } }
  const live = !!who && can(who, 'watchall');
  const room = rooms.find((r) => r.rid === m.room && !r.range && (!r.private || live || (who && r.botmatch === who)));
  if (ws.readyState !== 1 || ws.player || ws.specRoom) return;
  if (!room || room.specs.size >= 20) { send(ws, { t: 'error', msg: 'That game is no longer available.' }); return; }
  ws.spDev = who; ws.spLive = live;
  room.specs.add(ws); ws.specRoom = room;
  send(ws, { t: 'welcome', spec: true, id: -1, team: 0, mode: room.mode, map: room.mapId, ranked: !!room.ranked, loadout: [], name: 'Spectator', ctl: who ? { pause: can(who, 'matchctl'), end: can(who, 'matchctl'), kick: can(who, 'moderate'), takeover: can(who, 'takeover'), live } : null });
}
/** Staff controls while watching: pause / resume / end the match, kick a player. Each needs its power. */
function devControl(ws, m) {
  const room = ws.specRoom, who = ws.spDev;
  if (!room || !who) return;
  const stop = (w, msg) => { send(w, { t: 'error', msg }); setTimeout(() => { try { w.close(); } catch { /* gone */ } }, 100); };
  if ((m.act === 'pause' || m.act === 'resume') && can(who, 'matchctl')) {
    room.paused = m.act === 'pause';
    mod.add({ kind: 'matchctl', who, detail: `${room.paused ? 'paused' : 'resumed'} ${MAPS[room.mapId].name}` });
  } else if (m.act === 'end' && can(who, 'matchctl')) {
    mod.add({ kind: 'matchctl', who, detail: `ended ${MAPS[room.mapId].name}` });
    for (const p of room.humans()) if (p.ws) stop(p.ws, 'This match was ended by staff.');
    for (const w of [...room.specs]) if (w !== ws) stop(w, 'This match was ended by staff.');
    stop(ws, 'You ended the match.');
  } else if (m.act === 'takeover' && can(who, 'takeover')) { // play a bot, secretly (its name stays, it still shows as a bot)
    const p = room.players.find((q) => q.id === m.id && q.isBot && !q.dummy);
    if (!p || ws.player) return;
    room.specs.delete(ws); ws.specRoom = null;
    p.isBot = false; p.tk = who; p.ws = ws; p.uid = null; p.pf = null; p.queue = []; p.lastSeq = 0; p.lastQueued = 0; p.rttMs = null; p.credit = 1e6; p.strikes = {}; p.flagT = {}; p.kicked = false; p.aimLog = []; p.rating = 1000; p.startRating = 1000;
    ws.player = p; ws.room = room; ws.spDev = null;
    mod.add({ kind: 'takeover', who, detail: `took over ${p.name} in ${MAPS[room.mapId].name}` });
    send(ws, { t: 'welcome', id: p.id, team: p.team, mode: room.mode, map: room.mapId, ranked: !!room.ranked, loadout: p.loadout, model: p.model, look: p.look, name: p.name, rating: null, rank: null, range: false, custom: room.custom || null, level: 30, xp: 0, tk: true });
  } else if (m.act === 'kick' && can(who, 'moderate')) {
    const p = room.humans().find((h) => h.id === m.id);
    if (!p || !p.ws) return;
    mod.add({ kind: 'kick', who, detail: `kicked ${p.name} from ${MAPS[room.mapId].name}` });
    stop(p.ws, 'You were removed from the match by staff.');
  }
}

// Every 30 s: tell the shared presence records what each signed-in player in a game is doing.
function describeRoom(room) {
  const size = room.mode === 'ffa' ? 'Free-for-all' : `${room.mode}v${room.mode}`;
  return room.range ? 'Practice range' : `${room.ranked ? 'Ranked' : 'Casual'} ${size}`;
}
if (social.enabled) {
  const beat = setInterval(() => {
    for (const w of sockets) {
      if (!w.uid) continue;
      auth.banOf(w.uid).then((why) => { if (why && w.readyState === 1) { send(w, { t: 'error', msg: why }); setTimeout(() => w.terminate(), 50); } }).catch(() => {});
      if (w.player && w.room) social.setPresence(w.uid, 'match', describeRoom(w.room));
      else if (w.ticket) social.setPresence(w.uid, 'queue', 'Searching for a match');
    }
  }, 30_000);
  beat.unref?.();
}

/** A player reports another human. Three different reporters inside ten minutes raise a flag for review. */
function handleReport(ws, m) {
  if (!ws.player || !ws.room) return;
  const now = Date.now();
  ws.reports = (ws.reports || []).filter((t) => now - t < 600_000);
  if (ws.reports.length >= 3) { send(ws, { t: 'notice', msg: 'You have sent a lot of reports. Try again in a few minutes.' }); return; }
  const target = ws.room.players.find((x) => x.id === (m.id | 0) && !x.isBot && x !== ws.player);
  if (!target) return;
  const reason = ['cheating', 'name', 'other'].includes(m.reason) ? m.reason : 'other';
  const by = ws.player.uid || `${ws.player.name}#${ws.ipH}`;
  ws.reports.push(now);
  mod.add({ kind: 'report', reason, who: target.uid || target.name, by, room: ws.room.rid, ip: target.ws && target.ws.ipH });
  target.repBy = target.repBy || new Map();
  target.repBy.set(by, now);
  for (const [k, t] of target.repBy) if (now - t > 600_000) target.repBy.delete(k);
  if (target.repBy.size >= 3 && !target.repFlagged) {
    target.repFlagged = true;
    mod.add({ kind: 'flag', sev: 'flag', flag: 'reports', who: target.uid || target.name, ip: target.ws && target.ws.ipH, room: ws.room.rid, detail: `${target.repBy.size} different players reported them` });
  }
  send(ws, { t: 'notice', msg: 'Report sent. Thank you.' });
}

// ------------------------------------------------------------------ main loop
let last = performance.now();
let acc = 0;
let lastQueueTick = 0, lastProbe = 0, probeN = 0;
let lastFlush = Date.now();
/** A match hit a bug. Once in a while it carries on; when it keeps failing its players are sent back to the menu and it is closed. */
function roomFailed(room, e) {
  room.fails = (room.fails || 0) + 1; if (room.fails <= 3 || room.fails === 60) console.error(`match ${room.rid} (${room.mapId}):`, (e && e.stack) || e); room.events = [];
  if (room.fails < 60) return;
  for (const p of room.humans()) if (p.ws) { try { send(p.ws, { t: 'error', msg: 'This match stopped because of a problem on our side. Please start a new one.' }); } catch { /* gone already */ } const w = p.ws; setTimeout(() => w.terminate(), 50); }
  rooms.delete ? rooms.delete(room) : rooms.splice(rooms.indexOf(room), 1);
}
setInterval(() => {
  const now = performance.now();
  acc += (now - last) / 1000;
  last = now;
  let steps = 0;
  while (acc >= DT && steps < 5) {
    for (const room of rooms) {
      try {
        if (room.paused) { room.pauseN = (room.pauseN || 0) + 1; if (room.pauseN % SNAPSHOT_EVERY === 0) broadcast(room); continue; } // frozen, but everyone still hears about it
        room.step();
        botLearner.observeRoom(room);
        if (room.tick % SNAPSHOT_EVERY === 0) broadcast(room);
      } catch (e) { roomFailed(room, e); } // one broken match never stops the others
    }
    acc -= DT;
    steps++;
  }
  if (steps >= 5) acc = 0;
  if (now - lastFlush > 60000) { // save kills/deaths of people who stay in one long match
    lastFlush = now;
    for (const room of rooms) for (const p of room.humans()) flushStats(room, p, false, -1);
  }
  if (now - lastProbe > 2000) {
    lastProbe = now;
    for (const ws of sockets) if (ws.player && ws.readyState === 1) { ws.probe = { n: ++probeN, t: now }; ws.send(JSON.stringify({ t: 'sp', n: probeN })); }
  }
  if (now - lastQueueTick > 500) {
    lastQueueTick = now;
    lobby.tick();
    for (const ws of sockets) if (ws.ticket) send(ws, { t: 'queue', ...lobby.queueInfo(ws.ticket) });
  }
  lobby.sweep();
}, 4);

/** Keep this match for the Replays tab: every 3rd spectator snapshot (10 Hz), saved when the match ends. */
function recordReplay(room, snap, nHumans) {
  if (!replays.enabled) return;
  if (!nHumans) { room.rec = null; return; }
  const rec = room.rec || (room.rec = new ReplayRecorder({ every: 3 }));
  rec.push(snap, (id) => { const q = room.players.find((x) => x.id === id); return q && !q.isDecoy ? q.loadout : null; }); // the skill bars go into the replay too (bot learning reads them)
  if (snap.ph !== 'matchEnd') return;
  room.rec = null;
  if (rec.length < 20) return;
  const meta = { at: Date.now(), startedAt: rec.startedAt, dur: Math.round(rec.length / REPLAY_HZ), map: room.mapId, mapName: MAPS[room.mapId] ? MAPS[room.mapId].name : room.mapId, mode: room.mode, ffa: room.ffa ? 1 : 0, ranked: !!room.ranked, priv: !!room.private, custom: !!room.custom,
    ver: VERSION, lv: room.botLevel || 'normal', scores: room.scores, winner: room.winner, players: room.players.map((p) => ({ n: p.name, tm: p.team, b: p.isBot ? 1 : 0, k: p.kills, d: p.deaths, ...(Array.isArray(p.loadout) ? { lo: p.loadout.join(',') } : {}) })) };
  replays.save(meta, rec.frames, rec.roster).catch((e) => console.error('replay save failed', e && e.message));
}

function broadcast(room) {
  const humans = room.humans();
  if (room.specs.size) room.emptyT = 0; // somebody is watching: keep the room alive
  if (humans.length || room.specs.size) {
    const snap = room.snapshot();
    if (!room.range) recordReplay(room, snap, humans.length);
    for (const p of humans) {
      if (p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify({ ...room.viewSnapshot(snap, p), me: room.meFor(p) }));
    }
    if (!room.range) { // spectators see the match a few seconds late, so nobody can relay enemy positions to a player
      const buf = room.specBuf || (room.specBuf = []);
      buf.push(JSON.stringify(snap));
      if (buf.length > SPEC_DELAY_SNAPS + 2) buf.shift();
      const liveTxt = buf[buf.length - 1];
      const lateTxt = buf.length > SPEC_DELAY_SNAPS ? buf[buf.length - 1 - SPEC_DELAY_SNAPS] : null;
      for (const w of room.specs) if (w.readyState === 1) { const t = w.spLive ? liveTxt : lateTxt; if (t) w.send(t); }
    }
  }
  room.events = [];
}

// Slow-loris / oversized-header protection (WebSocket upgrades are unaffected once the handshake is done).
server.headersTimeout = 15_000;
server.requestTimeout = 30_000;
server.keepAliveTimeout = 10_000;
server.maxHeadersCount = 60;
server.maxRequestsPerSocket = 500;
server.on('clientError', (_err, socket) => { try { socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); } catch { /* ignore */ } });
// A bug or hostile input in one handler must never take the whole arena down.
process.on('uncaughtException', (e) => { console.error('uncaught:', e && e.stack || e); });
process.on('unhandledRejection', (e) => { console.error('unhandled rejection:', e && e.stack || e); });

server.listen(PORT, () => {
  console.log(`Aim Arena v${VERSION} running on http://localhost:${PORT} (accounts stored in: ${store.kind})`);
});

// Play time: one second per real person per second spent in a match (not the practice range, not the end screen, not while paused).
{
  let lastPt = Date.now(), n = 0;
  setInterval(() => {
    const t = Date.now(), sec = Math.min(2, (t - lastPt) / 1000); lastPt = t;
    for (const room of rooms) {
      if (room.range || room.paused || room.phase === 'matchEnd') continue;
      for (const p of room.humans()) if (p.uid && p.ws && p.ws.readyState === 1) playtime.add(p.uid, sec, t);
    }
    if (++n % 60 === 0) playtime.flush().catch(() => {});
  }, 1000).unref();
}

const shutdown = async () => { try { await playtime.flush(); } catch { /* ignore */ } try { await store.flush(); } catch { /* ignore */ } process.exit(0); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
