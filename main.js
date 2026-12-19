import * as THREE from 'three';
import { AMMO_MAX,
  DT, EYE_H, eyeH, FIRE_INTERVAL, LOOK_UNLOCK, levelFor, xpForLevel, clampLook, MAX_LEVEL, LOADOUT_BUDGET, loadoutCost, AMMO_START, AMMO_KILL, SPELLS, fillDesc, skillNumbers, MODELS, SIDES, SLOT_KEYS, SLOT_COUNT, DEFAULT_LOADOUT, DEFAULT_MODEL, BODY_DMG, HEAD_DMG,
  PROF_TITLES, PROF_ICONS, PROF_COLORS, PROF_STYLES, OWNER_TITLE, profMeets, profReqText, resolveProf, cleanProfIcon,
  MOVE_SPEED, setGateTime, applyNums, VERSION, floorAt, dayKey, dailyFor, msUntilDailyReset, MAPS, LOOK_PARTS, LOOK_PALETTES, DEFAULT_LOOK, sanitizeLook, randomLook, decodeLook, encodeLook, MAP_IDS, TEAM_MAP_IDS, FFA_MAP_IDS, DEFAULT_MAP, useMap, stepPlayer, lookDir, rayWorld, rayPlayer, HIT_R, HEAD_R, HEAD_Y, CROUCH_HEAD_Y, PLAYER_H, CROUCH_H, spawnPoint,
} from '/sim.js';
import { LEGACY_NAMES, mapAllowed, mapSwatch } from '/maps.js';
import { buildRifle, updateViewGun } from '/weapon.js';
import { setActiveBody } from '/rigfx.js';
import { makeHands, applyViewHand, LEFT_AWAY, supportVisible } from '/viewmodel.js';
import { poseWarrior, DEFAULT_ANIM } from '/warrior.js';
import { poseKnight, applyKnightAnim, loadKnight, retryKnight, buildKnight, customRigBody, RIGGED_LOOKS } from '/knight.js';
import { Cinema } from '/cinema.js';
import { autoWindows } from '/windows.js';
import { loadAssets, ensureSounds, customBody, customGun, customSfx, wrapSfx, gateSfx, soundMuted, assetVer, state as assetState } from '/assets.js';
import { hudViewmodel, hudEditing, applyHudLayout, editHudLayout, setHudDefault, hudBind, hudPull, hudSyncSoon, openPlateEditor, plateProfile, plateVersion, plateWorld, drawPlate, PLATE_CW, PLATE_CH, PLATE_AY } from '/hudlayout.js';
import { openDevPanel, loadTuning } from '/devpanel.js';
import { initFx, updateFx, setFxQuality, setFxReduced, clearParticles, addFire, removeFire, fx as fxState } from '/firefx.js';
import { initSkillFx, setVfx, skillSpell, skillTarget, skillTrail, skillMuzzle, overShot, skillColor, skillCss, zoneTick, firePoolLanded, previewSkill, playerAura, sweepAuras, dropAura, ropeTick, ringFx } from '/skillfx.js';
import { LAUNCHER_OUT, wantsSignout, lobbyCode, presenceUrl, presenceKind } from '/exelink.js';
import { TEAM_COLOR, buildWorld, buildShowroom, placeShowroom, buildModel, lookKey, setCharacterDetail, SHOWROOM } from '/world.js';

// Must match VERSION in sim.js and what the server reports at /version. If someone uploads only some files, the menu warns.
const CLIENT_VERSION = '0.29.20';

const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
const INTERP_MS = 80; // render other players this far in the past (snapshots arrive at 30 Hz)

// ------------------------------------------------------------------ settings
const store = {
  get(k, d) { try { const v = localStorage.getItem('aimarena.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('aimarena.' + k, JSON.stringify(v)); } catch { /* ignore */ } },
};
const cfg = {
  name: store.get('name', 'Player'),
  mode: store.get('mode', 2),
  sens: store.get('sens', 1),
  volume: Number(store.get('volume', 0.7)),
  loadout: store.get('loadout3', DEFAULT_LOADOUT),
  look: sanitizeLook(store.get('look', { model: store.get('model', DEFAULT_MODEL) })),
  quality: store.get('quality', 'high'),
  map: store.get('map', DEFAULT_MAP),     // last team map
  ffaMap: store.get('ffaMap', FFA_MAP_IDS[0]), // last free-for-all map
  team: store.get('team', -1),
  bots: store.get('bots', 'normal'),      // bot difficulty: easy / normal / hard / insane
};
if (!['easy', 'normal', 'hard', 'insane'].includes(cfg.bots)) cfg.bots = 'normal';
if (!store.get('csBodies', false)) { store.set('csBodies', true); cfg.look.model = DEFAULT_MODEL; store.set('look', cfg.look); } // everyone starts on the Counter-Strike bodies; players can still pick another
if (!Array.isArray(cfg.loadout) || cfg.loadout.length > SLOT_COUNT || !cfg.loadout.every((s) => SPELLS[s]) || loadoutCost(cfg.loadout) > LOADOUT_BUDGET) cfg.loadout = [...DEFAULT_LOADOUT];
if (cfg.quality !== 'low') cfg.quality = 'high';
if (!TEAM_MAP_IDS.includes(cfg.map)) cfg.map = DEFAULT_MAP;
if (!FFA_MAP_IDS.includes(cfg.ffaMap)) cfg.ffaMap = FFA_MAP_IDS[0];
if (![2, 3, 'ffa'].includes(cfg.mode)) cfg.mode = 2;
const isFfaMode = () => cfg.mode === 'ffa';
let menuMapHook = null; // set once the 3D scene exists; swaps the menu background to the map being picked
const chosenMap = () => (isFfaMode() ? cfg.ffaMap : cfg.map);
if (![-1, 0, 1].includes(cfg.team)) cfg.team = -1;
cfg.rnd = store.get('maprnd', true) !== false; // Quick Play and ranked rotate through the maps (like MMO Arena); a map you pick turns it off
const TEAM_COLOR_CSS = ['#3b82ff', '#ff5436'];
// Free-for-all: everyone else is an enemy; give each player their own colour so they can be told apart.
const FFA_COLORS = [0xff5436, 0xffb020, 0xb36bff, 0x35d0a0, 0xff6fb5, 0x9be04a, 0x4fd8e8, 0xe8e8e8];
let inFfa = false;
const colorOf = (tm) => (inFfa ? FFA_COLORS[tm % FFA_COLORS.length] : TEAM_COLOR[tm]);
const cssOf = (tm) => (inFfa ? hex(FFA_COLORS[tm % FFA_COLORS.length]) : TEAM_COLOR_CSS[tm]);

// ------------------------------------------------------------------ audio
let actx = null, master = null, sfxBus = null;
let sfxLevel = (() => { const v = Number(store.get('sfxVol', 1)); return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1; })();
function audio() {
  if (!actx) {
    try {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      // master chain: volume -> gentle low-pass (takes the sting off) -> compressor (no sudden loud peaks) -> speakers
      master = actx.createGain();
      master.gain.value = Number.isFinite(cfg.volume) ? cfg.volume : 0.7;
      const lp = actx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200; lp.Q.value = 0.5;
      const comp = actx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 6;
      sfxBus = actx.createGain(); sfxBus.gain.value = sfxLevel; sfxBus.connect(master);
      master.connect(lp); lp.connect(comp); comp.connect(actx.destination);
    } catch { /* ignore */ }
    if (actx) ensureSounds(actx);
  }
  return actx;
}
const setVolume = (v) => { cfg.volume = v; if (master) master.gain.value = v; };
const SOFTEN = { square: 'triangle', sawtooth: 'triangle' }; // buzzy waves become rounder ones
function beep(freq = 440, dur = 0.08, type = 'square', vol = 0.05, slide = 0) {
  const a = audio();
  if (!a || !master || cfg.volume <= 0 || soundMuted()) return;
  const o = a.createOscillator(), g = a.createGain(), t0 = a.currentTime;
  o.type = SOFTEN[type] || type;
  o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(vol * 0.85, t0 + 0.006); // short fade-in: no click
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(sfxBus || master);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

function noise(dur = 0.1, vol = 0.05, freq = 2000, type = 'bandpass', q = 1) {
  const a = audio();
  if (!a || !master || cfg.volume <= 0 || soundMuted()) return;
  const n = Math.max(1, Math.floor(a.sampleRate * dur));
  const buf = a.createBuffer(1, n, a.sampleRate), data = buf.getChannelData(0);
  for (let i = 0; i < n; i++) { const k = 1 - i / n; data[i] = (Math.random() * 2 - 1) * k * k; }
  const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  src.buffer = buf; f.type = type; f.frequency.value = Math.min(freq, 4500); f.Q.value = q; g.gain.value = vol;
  src.connect(f).connect(g).connect(sfxBus || master);
  src.start();
}
const later = (ms, fn) => setTimeout(fn, ms);
/** Every kind of hit and effect has its own sound, so you can tell what just happened with your eyes closed. */
const SFX = {
  // rifle: a soft "thump" and a short breath of noise, instead of a buzzing tone
  shot(vol = 1) { noise(0.09, 0.075 * vol, 1500, 'bandpass', 0.7); beep(130, 0.11, 'sine', 0.13 * vol, -70); },
  dry() { noise(0.025, 0.04, 2500, 'bandpass', 1.2); },
  arm() { beep(520, 0.06, 'sine', 0.04, 160); },
  hitBody() { beep(620, 0.06, 'sine', 0.07, -80); },
  hitHead() { beep(880, 0.07, 'sine', 0.07); later(50, () => beep(1320, 0.1, 'sine', 0.06)); },
  hitOver(head) { beep(110, 0.25, 'sine', 0.15, -60); noise(0.1, 0.07, 2500, 'bandpass'); later(40, () => beep(head ? 1500 : 900, 0.12, 'sine', 0.06, 300)); },
  hitBind() { beep(1000, 0.05, 'sine', 0.06); later(55, () => beep(780, 0.06, 'sine', 0.06)); later(110, () => beep(200, 0.14, 'sine', 0.08, -60)); },
  hitShield() { beep(760, 0.18, 'sine', 0.07); beep(1140, 0.14, 'sine', 0.04); },
  hitBarbed() { noise(0.12, 0.06, 700, 'lowpass'); beep(260, 0.1, 'sine', 0.06, -100); },
  hitNova() { beep(1500, 0.12, 'sine', 0.05, -500); beep(1900, 0.1, 'sine', 0.035, -600); },
  hurt() { beep(150, 0.14, 'sine', 0.09, -50); noise(0.06, 0.03, 600, 'lowpass'); },
  hurtOver() { beep(70, 0.3, 'sine', 0.18, -30); noise(0.16, 0.07, 400, 'lowpass'); },
  kill() { beep(520, 0.12, 'sine', 0.08); later(90, () => beep(780, 0.2, 'sine', 0.08)); },
  poly() { for (let i = 0; i < 4; i++) later(i * 70, () => beep(i % 2 ? 420 : 340, 0.09, 'sine', 0.05, i % 2 ? -30 : 30)); },
  trap() { noise(0.05, 0.07, 3500, 'bandpass'); beep(150, 0.16, 'sine', 0.1, -60); },
  trapPlace() { beep(420, 0.05, 'sine', 0.045); later(70, () => beep(320, 0.07, 'sine', 0.045)); },
  mark() { beep(900, 0.16, 'sine', 0.06); later(130, () => beep(900, 0.12, 'sine', 0.03)); },
  gravity() { beep(70, 0.5, 'sine', 0.13, 110); noise(0.4, 0.04, 300, 'lowpass'); },
  overcharge() { beep(240, 0.3, 'sine', 0.06, 500); later(200, () => beep(1000, 0.1, 'sine', 0.05)); },
  whoosh(f = 300, vol = 0.05) { noise(0.22, vol, f, 'bandpass', 0.6); },
};
// a dev can swap any of these for an uploaded sound (dev panel > Sounds); the built-in one plays otherwise
const csfx = (ev, gain = 1) => customSfx(ev, actx, master, gain);
wrapSfx(SFX, csfx); // every sound in soundcat.js can be swapped, tuned or switched off (dev panel > Sounds)
const hitSound = (tg, head) => {
  if (tg === 'oc') SFX.hitOver(head);
  else if (tg === 'bd') SFX.hitBind();
  else if (tg === 'sh') SFX.hitShield();
  else if (tg === 'bl') SFX.hitBarbed();
  else if (tg === 'nv') SFX.hitNova();
  else if (head) SFX.hitHead(); else SFX.hitBody();
};

// ------------------------------------------------------------------ keybinds
// A bind is a keyboard code ('KeyW') or a mouse code: 'Mouse0' left, 'Mouse1' middle, 'Mouse2' right,
// 'Mouse3' / 'Mouse4' side buttons, 'WheelUp' / 'WheelDown'.
const DEFAULT_BINDS = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space',
  crouch: 'KeyC', crouch2: 'ShiftLeft', shoot: 'Mouse0', skill1: 'KeyQ', skill2: 'KeyE', skill3: 'KeyR',
};
const BIND_LABELS = {
  forward: 'Move forward', back: 'Move back', left: 'Move left', right: 'Move right', jump: 'Jump',
  crouch: 'Crouch', crouch2: 'Crouch (second key)', shoot: 'Fire', skill1: 'Skill 1', skill2: 'Skill 2', skill3: 'Skill 3',
};
const binds = { ...DEFAULT_BINDS };
{
  const saved = store.get('binds', {});
  for (const k of Object.keys(DEFAULT_BINDS)) if (saved && typeof saved[k] === 'string' && saved[k].length < 24) binds[k] = saved[k];
}
// second key per action ('binds2'): empty by default, right-click a box to clear it
const alt = {};
{ const sv = store.get('binds2', {}); for (const k of Object.keys(DEFAULT_BINDS)) if (sv && typeof sv[k] === 'string' && sv[k].length < 24) alt[k] = sv[k]; }
const isBind = (code, act) => code === binds[act] || (!!alt[act] && code === alt[act]);
const MOUSE_NAMES = { Mouse0: 'Left Click', Mouse1: 'Middle Click', Mouse2: 'Right Click', Mouse3: 'Mouse 4', Mouse4: 'Mouse 5', WheelUp: 'Wheel Up', WheelDown: 'Wheel Down' };
const MOUSE_SHORT = { Mouse0: 'LMB', Mouse1: 'MMB', Mouse2: 'RMB', Mouse3: 'M4', Mouse4: 'M5', WheelUp: 'Wh↑', WheelDown: 'Wh↓' };
function keyName(code, short = false) {
  if (!code) return '-';
  if (short && MOUSE_SHORT[code]) return MOUSE_SHORT[code];
  if (MOUSE_NAMES[code]) return MOUSE_NAMES[code];
  if (code.startsWith('Mouse')) return `Mouse ${Number(code.slice(5)) + 1}`;
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const map = { Space: 'Space', ShiftLeft: 'L-Shift', ShiftRight: 'R-Shift', ControlLeft: 'L-Ctrl', ControlRight: 'R-Ctrl', AltLeft: 'L-Alt', AltRight: 'R-Alt', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Tab: 'Tab', CapsLock: 'Caps' };
  return map[code] || code;
}
const slotLabel = (i) => keyName(binds[`skill${i + 1}`], true);
let listening = null; // action currently being rebound
let bindNote = '';
function renderBinds() {
  const box = $('bindlist');
  if ($('bindnote')) $('bindnote').textContent = listening ? 'Press a key or mouse button. Esc cancels.' : bindNote;
  box.innerHTML = '';
  for (const act of Object.keys(DEFAULT_BINDS)) {
    const row = document.createElement('div');
    row.className = 'bindrow';
    const label = document.createElement('span');
    label.textContent = BIND_LABELS[act];
    const btn = document.createElement('button');
    btn.className = listening === act ? 'listening' : '';
    btn.textContent = listening === act ? 'press a key...' : keyName(binds[act]);
    btn.onclick = (e) => { if (listening) return; listening = act; renderBinds(); e.stopPropagation(); };
    btn.oncontextmenu = (e) => { e.preventDefault(); if (listening) return; if (alt[act]) { binds[act] = alt[act]; alt[act] = ''; } else binds[act] = ''; store.set('binds', binds); store.set('binds2', alt); bindNote = `${BIND_LABELS[act]} cleared.`; renderBinds(); renderMenu(); };
    const b2 = document.createElement('button');
    b2.className = listening === act + ':2' ? 'listening' : '';
    b2.textContent = listening === act + ':2' ? 'press a key...' : (alt[act] ? keyName(alt[act]) : '');
    b2.title = 'Second key for this action. Right-click to clear.';
    b2.onclick = (e) => { if (listening) return; listening = act + ':2'; renderBinds(); e.stopPropagation(); };
    b2.oncontextmenu = (e) => { e.preventDefault(); if (listening) return; alt[act] = ''; store.set('binds2', alt); renderBinds(); };
    row.append(label, btn, b2);
    box.appendChild(row);
  }
}
function setBind(act, code) {
  if (act.endsWith(':2')) { // second key: a key used elsewhere is taken from that action
    const a2 = act.slice(0, -2); let lost = null;
    for (const o of Object.keys(binds)) { if (o !== a2 && binds[o] === code) { binds[o] = alt[o] || ''; alt[o] = ''; lost = o; } else if (o !== a2 && alt[o] === code) { alt[o] = ''; lost = o; } }
    if (binds[a2] === code) { bindNote = ''; return; }
    alt[a2] = code;
    bindNote = lost ? `${keyName(code)} moved here from ${BIND_LABELS[lost]}.` : '';
    store.set('binds', binds); store.set('binds2', alt); return;
  }
  let clash = null;
  for (const other of Object.keys(binds)) if (other !== act && binds[other] === code) { binds[other] = binds[act]; clash = other; } // swap
  binds[act] = code;
  bindNote = clash ? `${keyName(code)} was already ${BIND_LABELS[clash]}: the two actions swapped keys.` : '';
  for (const o of Object.keys(alt)) if (o !== act && alt[o] === code) { alt[o] = ''; }
  if (alt[act] === code) alt[act] = '';
  store.set('binds', binds); store.set('binds2', alt);
}
function finishBind(code) {
  if (code) setBind(listening, code);
  listening = null;
  renderBinds();
  if (typeof buildSpellHud === 'function' && playing) buildSpellHud();
  renderMenu();
}
window.addEventListener('keydown', (e) => {
  if (!listening) return;
  e.preventDefault(); e.stopPropagation();
  finishBind(e.code === 'Escape' ? null : e.code);
}, true);
// While a bind is waiting, any mouse button or the wheel can be used (the click that started it has already finished).
window.addEventListener('mousedown', (e) => {
  if (!listening) return;
  e.preventDefault(); e.stopPropagation();
  finishBind(`Mouse${e.button}`);
}, true);
window.addEventListener('wheel', (e) => {
  if (!listening || !e.deltaY) return;
  e.preventDefault(); e.stopPropagation();
  finishBind(e.deltaY < 0 ? 'WheelUp' : 'WheelDown');
}, { capture: true, passive: false });
const openBinds = () => { listening = null; bindNote = ''; renderBinds(); $('binds').classList.remove('hidden'); };
$('controlsbtn').onclick = openBinds;
$('controlsbtn2').onclick = openBinds;
$('bindclose').onclick = () => { listening = null; $('binds').classList.add('hidden'); };
$('bindreset').onclick = () => { Object.assign(binds, DEFAULT_BINDS); for (const k in alt) alt[k] = ''; store.set('binds', binds); store.set('binds2', alt); renderBinds(); renderMenu(); if (playing) buildSpellHud(); };

// ------------------------------------------------------------------ crosshair
const DEFAULT_XH = { shape: 'cross', color: '#ffffff', length: 7, thick: 2, gap: 4, opacity: 1, outline: true, dot: true };
const XH_COLORS = ['#ffffff', '#4ade80', '#22d3ee', '#facc15', '#ff4d4d', '#ff6fb5', '#b36bff'];
const xh = { ...DEFAULT_XH };
{
  const saved = store.get('xhair', {});
  if (saved && typeof saved === 'object') {
    if (['cross', 'tcross', 'dot', 'circle'].includes(saved.shape)) xh.shape = saved.shape;
    if (typeof saved.color === 'string' && /^#[0-9a-f]{6}$/i.test(saved.color)) xh.color = saved.color;
    for (const [k, lo, hi] of [['length', 1, 20], ['thick', 1, 6], ['gap', 0, 14], ['opacity', 0.2, 1]]) if (Number.isFinite(saved[k])) xh[k] = clamp(saved[k], lo, hi);
    if (typeof saved.outline === 'boolean') xh.outline = saved.outline;
    if (typeof saved.dot === 'boolean') xh.dot = saved.dot;
  }
}
/** The crosshair as SVG (64 x 64 view box, centre at 32,32). */
function crosshairSvg(c) {
  const m = 32, L = c.length, g = c.gap, t = c.thick;
  const parts = [];
  const line = (x1, y1, x2, y2, w, col) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="${w}" stroke-linecap="butt"/>`;
  const draw = (col, extra) => {
    if (c.shape === 'cross' || c.shape === 'tcross') {
      if (c.shape === 'cross') parts.push(line(m, m - g - L, m, m - g, t + extra, col));
      parts.push(line(m, m + g, m, m + g + L, t + extra, col));
      parts.push(line(m - g - L, m, m - g, m, t + extra, col));
      parts.push(line(m + g, m, m + g + L, m, t + extra, col));
      if (c.dot) parts.push(`<circle cx="${m}" cy="${m}" r="${t / 2 + 0.4 + extra / 2}" fill="${col}"/>`);
    } else if (c.shape === 'dot') {
      parts.push(`<circle cx="${m}" cy="${m}" r="${Math.max(1, L / 3) + extra / 2}" fill="${col}"/>`);
    } else {
      parts.push(`<circle cx="${m}" cy="${m}" r="${g + L / 2 + 2}" fill="none" stroke="${col}" stroke-width="${t + extra}"/>`);
      if (c.dot) parts.push(`<circle cx="${m}" cy="${m}" r="${t / 2 + 0.4 + extra / 2}" fill="${col}"/>`);
    }
  };
  if (c.outline) draw('#000', 2);
  draw(c.color, 0);
  return `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" opacity="${c.opacity}">${parts.join('')}</svg>`;
}
function applyCrosshair() {
  $('crosshair').innerHTML = crosshairSvg(xh);
  if (!$('xh').classList.contains('hidden')) $('xhprev').innerHTML = crosshairSvg(xh);
}
function renderXhList() {
  const box = $('xhlist');
  box.innerHTML = '';
  const row = (label, control) => {
    const r = document.createElement('div');
    r.className = 'bindrow';
    const l = document.createElement('span');
    l.textContent = label;
    r.append(l, control);
    box.appendChild(r);
  };
  const seg = (opts, cur, set) => {
    const d = document.createElement('div'); d.className = 'seg';
    for (const [v, text] of opts) {
      const b = document.createElement('button'); b.textContent = text; b.className = cur === v ? 'on' : '';
      b.onclick = () => { set(v); store.set('xhair', xh); applyCrosshair(); renderXhList(); };
      d.appendChild(b);
    }
    return d;
  };
  const slider = (key, min, max, step) => {
    const i = document.createElement('input');
    i.type = 'range'; i.min = min; i.max = max; i.step = step; i.value = xh[key];
    i.oninput = () => { xh[key] = Number(i.value); store.set('xhair', xh); applyCrosshair(); };
    return i;
  };
  row('Shape', seg([['cross', 'Cross'], ['tcross', 'T'], ['dot', 'Dot'], ['circle', 'Ring']], xh.shape, (v) => { xh.shape = v; }));
  const sw = document.createElement('div'); sw.className = 'swatches';
  for (const c of XH_COLORS) {
    const b = document.createElement('button'); b.style.background = c; b.className = xh.color.toLowerCase() === c ? 'on' : '';
    b.onclick = () => { xh.color = c; store.set('xhair', xh); applyCrosshair(); renderXhList(); };
    sw.appendChild(b);
  }
  const pick = document.createElement('input'); pick.type = 'color'; pick.value = xh.color; pick.title = 'Custom colour';
  pick.oninput = () => { xh.color = pick.value; store.set('xhair', xh); applyCrosshair(); };
  sw.appendChild(pick);
  row('Colour', sw);
  row('Size', slider('length', 1, 20, 1));
  row('Thickness', slider('thick', 1, 6, 1));
  row('Gap', slider('gap', 0, 14, 1));
  row('Opacity', slider('opacity', 0.2, 1, 0.05));
  row('Outline', seg([[true, 'On'], [false, 'Off']], xh.outline, (v) => { xh.outline = v; }));
  row('Centre dot', seg([[true, 'On'], [false, 'Off']], xh.dot, (v) => { xh.dot = v; }));
}
const openXh = () => { renderXhList(); $('xh').classList.remove('hidden'); applyCrosshair(); };
$('xhbtn').onclick = openXh;
$('xhbtn2').onclick = openXh;
$('xhclose').onclick = () => $('xh').classList.add('hidden');
$('xhreset').onclick = () => { Object.assign(xh, DEFAULT_XH); store.set('xhair', xh); renderXhList(); applyCrosshair(); };
applyCrosshair();


// ------------------------------------------------------------------ HUD style: damage numbers, overhead health bars, your own health bar
const DEFAULT_HS = {
  dOn: true, dSize: 20, dHead: 28, dColor: '#ffffff', dHeadColor: '#ffd54a', dOutline: true, dStyle: 'rise', dTime: 800,
  bOn: true, bScale: 1, bName: true, bNum: false, bMode: 'team', bAlly: '#4ade80', bEnemy: '#ff5436', bOpacity: 1, bThick: 12,
  mScale: 1, mMode: 'health', mColor: '#4ade80', mNum: true,
  pShow: 'all', pWidth: 'normal', pText: 'md', pHp: 'none', pIcon: true, pTitle: true, pNameCol: 'team',
};
const hs = { ...DEFAULT_HS };
let hsVer = 0; // bumps whenever the style changes so cached name plates are redrawn
{
  const saved = store.get('hudstyle', {});
  const isCol = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
  if (saved && typeof saved === 'object') {
    for (const k of Object.keys(DEFAULT_HS)) {
      const d = DEFAULT_HS[k], v = saved[k];
      if (typeof d === 'boolean' && typeof v === 'boolean') hs[k] = v;
      else if (typeof d === 'number' && Number.isFinite(v)) hs[k] = v;
      else if (typeof d === 'string' && /color|ally|enemy|dColor|dHeadColor|mColor/i.test(k) && isCol(v)) hs[k] = v;
    }
    if (['rise', 'pop', 'still'].includes(saved.dStyle)) hs.dStyle = saved.dStyle;
    if (['team', 'health', 'custom'].includes(saved.bMode)) hs.bMode = saved.bMode;
    if (['health', 'solid'].includes(saved.mMode)) hs.mMode = saved.mMode;
    for (const [k, ok] of [['pShow', ['all', 'enemies', 'allies', 'off']], ['pWidth', ['narrow', 'normal', 'wide', 'xwide']], ['pText', ['sm', 'md', 'lg']], ['pHp', ['none', 'percent', 'value']], ['pNameCol', ['team', 'player']]]) hs[k] = ok.includes(saved[k]) ? saved[k] : DEFAULT_HS[k];
    if (saved.pHp === undefined && saved.bNum) hs.pHp = 'value'; // the old "Health number" switch
    hs.dSize = clamp(hs.dSize, 12, 44); hs.dHead = clamp(hs.dHead, 12, 56); hs.dTime = clamp(hs.dTime, 300, 2000);
    hs.bScale = clamp(hs.bScale, 0.5, 1.8); hs.bOpacity = clamp(hs.bOpacity, 0.2, 1); hs.bThick = clamp(hs.bThick, 6, 20); hs.mScale = clamp(hs.mScale, 0.6, 1.5);
  }
}
const PLATE_W = PLATE_CW, PLATE_H = PLATE_CH; // the plates are drawn by hudlayout.js (profiles for you / allies / enemies, see the nameplate editor)
/** Paint a name plate onto its canvas with the profile of its kind ('me' | 'ally' | 'enemy'). Used by every player plate and by the style preview. */
function paintPlate(cv, name, hp, mh, ally, pf, kind, extra) {
  drawPlate(cv, { name, hp, mh, ally, kind: kind || (ally ? 'ally' : 'enemy'), pf: pfObj(pf) || {}, ...(extra || {}) });
}
function applyHudStyle() {
  hsVer++;
  const bl = $('bl');
  bl.style.transform = `scale(${hs.mScale})`; bl.style.transformOrigin = 'left bottom';
  $('hpval').style.display = hs.mNum ? '' : 'none';
  $('hpfill').dataset.mode = hs.mMode;
  if (!$('hs').classList.contains('hidden')) renderHsPreview();
}
function renderHsPreview() {
  const sample = { i: '\u{1F525}', t: 'Veteran', tc: '#ffd54a', nc: '#5fd8f0', ns: 'fire' };
  const cv = $('hsplate'); cv.width = PLATE_W; cv.height = PLATE_H;
  paintPlate(cv, 'Enemy', 70, 100, false, sample, 'enemy');
  const cv2 = $('hsplate2'); cv2.width = PLATE_W; cv2.height = PLATE_H;
  paintPlate(cv2, 'Teammate', 40, 100, true, sample, 'ally');
  const n = $('hsnum'), nh = $('hsnumh');
  for (const [el, head] of [[n, false], [nh, true]]) {
    el.style.fontSize = `${head ? hs.dHead : hs.dSize}px`;
    el.style.color = head ? hs.dHeadColor : hs.dColor;
    el.style.textShadow = hs.dOutline ? '0 2px 4px #000, 0 0 6px #000' : 'none';
    el.style.opacity = hs.dOn ? '1' : '0.25';
  }
}
function renderHsList() {
  const box = $('hslist'); box.innerHTML = '';
  const save = () => { store.set('hudstyle', hs); applyHudStyle(); hudSyncSoon(); };
  const row = (label, control) => { const r = document.createElement('div'); r.className = 'bindrow'; const l = document.createElement('span'); l.textContent = label; r.append(l, control); box.appendChild(r); };
  const head = (t) => { const h = document.createElement('h3'); h.textContent = t; h.style.margin = '14px 0 4px'; box.appendChild(h); };
  const seg = (opts, key) => {
    const d = document.createElement('div'); d.className = 'seg';
    for (const [v, text] of opts) { const b = document.createElement('button'); b.textContent = text; b.className = hs[key] === v ? 'on' : ''; b.onclick = () => { hs[key] = v; save(); renderHsList(); }; d.appendChild(b); }
    return d;
  };
  const slider = (key, min, max, step) => { const i = document.createElement('input'); i.type = 'range'; i.min = min; i.max = max; i.step = step; i.value = hs[key]; i.oninput = () => { hs[key] = Number(i.value); save(); }; return i; };
  const colour = (key) => {
    const sw = document.createElement('div'); sw.className = 'swatches';
    for (const c of XH_COLORS) { const b = document.createElement('button'); b.style.background = c; b.className = hs[key].toLowerCase() === c ? 'on' : ''; b.onclick = () => { hs[key] = c; save(); renderHsList(); }; sw.appendChild(b); }
    const pick = document.createElement('input'); pick.type = 'color'; pick.value = hs[key]; pick.oninput = () => { hs[key] = pick.value; save(); };
    sw.appendChild(pick); return sw;
  };
  const onoff = (key) => seg([[true, 'On'], [false, 'Off']], key);
  head('Damage numbers');
  row('Show', onoff('dOn'));
  row('Size', slider('dSize', 12, 44, 1));
  row('Headshot size', slider('dHead', 12, 56, 1));
  row('Colour', colour('dColor'));
  row('Headshot colour', colour('dHeadColor'));
  row('Outline', onoff('dOutline'));
  row('Motion', seg([['rise', 'Rise'], ['pop', 'Pop'], ['still', 'Still']], 'dStyle'));
  row('Lasts', slider('dTime', 300, 2000, 50));
  head('Nameplates and health bars over heads');
  { const b = document.createElement('button'); b.textContent = 'Edit nameplates\u2026'; b.title = 'Size, place and style the plates: separate looks for you, allies and enemies, with a live preview'; b.onclick = () => openPlateEditor(); const r = document.createElement('div'); r.className = 'bindrow'; const l = document.createElement('span'); l.textContent = 'Width, height, colours, text, numbers, distance'; r.append(l, b); box.appendChild(r); }
  head('Your health bar');
  row('Size', slider('mScale', 0.6, 1.5, 0.05));
  row('Number', onoff('mNum'));
  row('Bar colour', seg([['health', 'By health'], ['solid', 'Solid']], 'mMode'));
  if (hs.mMode === 'solid') row('Colour', colour('mColor'));
}
const openHs = () => { renderHsList(); $('hs').classList.remove('hidden'); renderHsPreview(); };
$('hsbtn').onclick = openHs;
$('hsbtn2').onclick = openHs;
$('hsclose').onclick = () => $('hs').classList.add('hidden');
$('hsreset').onclick = () => { Object.assign(hs, DEFAULT_HS); store.set('hudstyle', hs); renderHsList(); applyHudStyle(); hudSyncSoon(); };
applyHudStyle();

// ------------------------------------------------------------------ account
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let account = null; // { username, rating, rank, wins, losses } when signed in
let token = store.get('token', '');
async function apiPost(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body || {}) });
  return r.json();
}

// ------------------------------------------------------------------ titles, icons and name colours (profile)
const HEX = /^#[0-9a-f]{6}$/i;
const pfObj = (pf) => (Array.isArray(pf) ? { i: pf[0], t: pf[1], tc: pf[2], nc: pf[3], ns: pf[4] } : pf && typeof pf === 'object' ? pf : null);
/** Icon + coloured name + title, as HTML. `name` is plain text; `base` is the colour used when the player picked none. */
function pfHtml(pf, name, base = '') {
  const o = pfObj(pf) || {};
  const nc = HEX.test(o.nc || '') ? o.nc : base;
  const tc = HEX.test(o.tc || '') ? o.tc : '#ffffff';
  const st = PROF_STYLES.find((x) => x.id === o.ns);
  let ncls = '', nsty = nc ? `color:${nc}` : '';
  if (st && st.stops) { ncls = st.id === 'rainbow' ? 'ns-grad ns-anim' : 'ns-grad'; nsty = `background-image:linear-gradient(90deg,${st.stops.join(',')})`; }
  else if (st) { ncls = `ns-${st.id}`; nsty += `;--c:${nc || base || '#fff'}`; }
  return `${o.i ? `<span class="pfi">${esc(o.i)}</span> ` : ''}<span${ncls ? ` class="${ncls}"` : ''}${nsty ? ` style="${nsty}"` : ''}>${esc(name)}</span>${o.t ? ` <em class="pft" style="color:${tc}">${esc(o.t)}</em>` : ''}`;
}
const wear = (a) => resolveProf(a.prof, a, a.grants || [], !!a.owner);
function renderAcct() {
  const box = $('acct');
  if (account) {
    box.innerHTML = `<div class="who"><b>${pfHtml(wear(account), account.username)}</b><span class="rankpill">${esc(account.rank)}</span><small>Lv ${levelFor(account.xp || 0)} &middot; ${account.rating} rating &middot; ${account.kills || 0} kills &middot; ${account.mwins || 0} wins</small></div><button id="logoutbtn">Log out</button>`;
    $('logoutbtn').onclick = async () => { try { await apiPost('/api/logout'); } catch { /* ignore */ } token = ''; store.set('token', ''); account = null; renderAcct(); $('frbtn').classList.add('hidden'); try { if (sessionStorage.getItem('arena-exe') === '1') location.href = LAUNCHER_OUT; } catch { /* not in the app */ } }; // in the Windows app, the launcher signs out the other game too
  } else {
    box.innerHTML = '<div class="who">Playing as guest<small>Sign in to keep your rank and play ranked</small></div><button id="loginbtn">Sign in</button>';
    $('loginbtn').onclick = () => openAuth('login');
  }
  $('nameblock').classList.toggle('hidden', !!account);
  setRankedSub();
  renderCharSum();
  setPreview(effLook());
  if (!$('lookview').classList.contains('hidden')) renderLookView();
  hudPull();
}
function setRankedSub() {
  $('rankedsub').textContent = isFfaMode() ? 'team modes only' : account ? `${account.rating} · ${account.rank}` : 'sign in to play';
}
async function loadAccount() {
  try {
    const st = await (await fetch('/api/status', { cache: 'no-store' })).json();
    $('persist').classList.toggle('hidden', !!st.persistent);
  } catch { /* ignore */ }
  // the Windows app asks for a clean slate (signed out or switched account there): drop our own saved sign-in BEFORE any sso ticket is redeemed
  try {
    if (wantsSignout(location.search)) {
      token = ''; store.set('token', ''); account = null;
      const q0 = new URLSearchParams(location.search); q0.delete('signout');
      history.replaceState(null, '', location.pathname + (q0.toString() ? '?' + q0 : '') + location.hash);
    }
  } catch { /* stay as is */ }
  // opened from the other game with a sign-in ticket: trade it for a session here (unless already signed in)
  try {
    const q = new URLSearchParams(location.search);
    const tk = q.get('sso');
    if (tk) {
      if (!token) {
        const r = await apiPost('/api/sso/redeem', { ticket: tk });
        if (r.ok && r.token) { token = r.token; store.set('token', token); }
      }
      q.delete('sso');
      history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash);
    }
  } catch { /* stay as is */ }
  if (token) {
    try {
      const j = await (await fetch('/api/me', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })).json();
      if (j.ok) account = j.profile; else { token = ''; store.set('token', ''); }
    } catch { /* offline: stay a guest */ }
  }
  renderAcct();
}
let authMode = 'login';
function openAuth(mode) {
  authMode = mode;
  $('authtitle').textContent = mode === 'login' ? 'Sign in' : 'Create account';
  $('authgo').textContent = mode === 'login' ? 'SIGN IN' : 'CREATE ACCOUNT';
  $('authswitch').textContent = mode === 'login' ? 'Create account' : 'I have an account';
  $('authpass').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  $('autherr').textContent = '';
  $('auth').classList.remove('hidden');
  $('authuser').focus();
}
$('authswitch').onclick = () => openAuth(authMode === 'login' ? 'signup' : 'login');
$('authclose').onclick = () => $('auth').classList.add('hidden');
async function submitAuth() {
  const username = $('authuser').value.trim(), password = $('authpass').value;
  $('autherr').textContent = '';
  $('authgo').disabled = true;
  try {
    const j = await apiPost(authMode === 'login' ? '/api/login' : '/api/signup', { username, password });
    if (!j.ok) { $('autherr').textContent = j.error || 'Something went wrong'; return; }
    token = j.token; store.set('token', token); account = j.profile;
    $('authpass').value = '';
    $('auth').classList.add('hidden');
    renderAcct(); renderMenu(); checkFriends();
  } catch { $('autherr').textContent = 'Cannot reach the server'; } finally { $('authgo').disabled = false; }
}
$('authgo').onclick = submitAuth;
$('authpass').addEventListener('keydown', (e) => { if (e.key === 'Enter') submitAuth(); });
$('authuser').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('authpass').focus(); });

// ------------------------------------------------------------------ menu
const ICON = {
  dash: '\u{1F4A8}', shield: '\u{1F6E1}️', heal: '\u{1F49A}', shockwave: '\u{1F4A5}', bind: '⛓️',
  firepool: '\u{1F30B}', nova: '❄️', pushback: '\u{1F32A}️', barbed: '\u{1FA78}',
  blink: '✨', grapple: '\u{1FA9D}', smoke: '☁️', decoy: '\u{1F465}',
  slowtrap: '\u{1FAA4}', mark: '\u{1F3AF}', gravity: '\u{1F300}', polymorph: '\u{1F411}', overcharge: '⚡',
};
// Skill art (from MMO Arena's spell icons); an icon the dev panel changed shows as its text instead
const ICON_BASE = { ...ICON };
const iconHtml = (id) => (ICON[id] === ICON_BASE[id] && SPELLS[id] ? `<img class="sico" src="/icons/${id}.webp" alt="" draggable="false">` : /^\/uploads\/(i[0-9a-f]{10}\.(png|webp|jpg)|pack\/[a-z0-9][a-z0-9-]{1,23}\/[a-z0-9][a-z0-9-]{0,47}\.webp)$/.test(ICON[id] || '') ? `<img class="sico" src="${ICON[id]}" alt="" draggable="false">` : esc(ICON[id] || ''));
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

/** The 3 keybind slots as a fixed-size array (null = empty). Removing a skill leaves its slot empty, so the next pick drops back into it. */
function slotArr(st) {
  const holes = new Set(st.holes || []);
  const arr = new Array(SLOT_COUNT).fill(null);
  let k = 0;
  for (let p = 0; p < SLOT_COUNT && k < st.loadout.length; p++) if (!holes.has(p)) arr[p] = st.loadout[k++];
  for (let p = 0; p < SLOT_COUNT && k < st.loadout.length; p++) if (!arr[p]) arr[p] = st.loadout[k++]; // stale holes: just fill what is free
  return arr;
}
function setSlots(st, arr) {
  st.loadout = arr.filter(Boolean);
  st.holes = arr.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0);
}

/** 3 skills picker, used by the main menu and by the 15 second window after a match. */
function renderPicker(ids, st, onChange) {
  const slots = $(ids.slots);
  slots.innerHTML = '';
  const arr = slotArr(st);
  for (let i = 0; i < SLOT_COUNT; i++) {
    const id = arr[i];
    const d = document.createElement('div');
    if (id) {
      d.className = 'slot filled';
      d.innerHTML = `<span class="k">${esc(slotLabel(i))}</span><span class="x">&#10005;</span><div class="ic">${iconHtml(id)}</div><div class="nm">${SPELLS[id].name}</div>`;
      d.onclick = () => { const a = slotArr(st); a[i] = null; setSlots(st, a); onChange('skills'); };
    } else {
      d.className = 'slot';
      d.innerHTML = `<span class="k">${esc(slotLabel(i))}</span><div class="empty">pick a skill</div>`;
    }
    slots.appendChild(d);
  }

  const box = $(ids.spells);
  box.innerHTML = '';
  const used = loadoutCost(st.loadout);
  const pts = document.createElement('div');
  pts.className = 'pts' + (used >= LOADOUT_BUDGET ? ' full' : '');
  pts.textContent = `Skill points: ${used} / ${LOADOUT_BUDGET} spent`;
  box.appendChild(pts);
  for (const [id, s] of Object.entries(SPELLS)) {
    const slot = arr.indexOf(id);
    const tooCostly = slot < 0 && used + s.cost > LOADOUT_BUDGET;
    const b = document.createElement('button');
    b.className = 'spellcard' + (slot >= 0 ? ' on' : '') + (tooCostly ? ' costly' : '');
    b.innerHTML = `${slot >= 0 ? `<span class="badge">${esc(slotLabel(slot))}</span>` : ''}<span class="ic">${iconHtml(id)}</span><span><b>${s.name} <em class="cost">${s.cost} pt${s.cost > 1 ? 's' : ''}</em></b><small>${esc(fillDesc(id))}</small><small class="nums">${esc(skillNumbers(id))}</small></span>`;
    b.onclick = () => {
      const a = slotArr(st);
      if (slot >= 0) a[slot] = null;
      else if (tooCostly) { pts.classList.add('shake'); setTimeout(() => pts.classList.remove('shake'), 400); return; }
      else { const free = a.indexOf(null); if (free < 0) return; a[free] = id; }
      setSlots(st, a);
      onChange('skills');
    };
    box.appendChild(b);
  }
}

// ------------------------------------------------------------------ progression
const myLevel = () => (account ? (account.owner ? MAX_LEVEL : levelFor(account.xp || 0)) : 1); // the owner has every look unlocked
/** The look you actually wear: your saved choice, minus anything you have not unlocked yet. */
const effLook = () => clampLook(cfg.look, myLevel());

// ------------------------------------------------------------------ customizer
const LOOK_GROUPS = [['helm', 'Headgear'], ['shoulder', 'Shoulders'], ['back', 'Back piece'], ['mat', 'Material'], ['gun', 'Pistol finish'], ['fx', 'Kill effect']];
const COLOR_GROUPS = [['c1', 'Primary colour'], ['c2', 'Secondary colour'], ['glow', 'Glow colour']];
function renderCharSum() {
  const l = effLook();
  $('charsum').innerHTML = `${esc(MODELS[l.model].name)} &middot; ${esc(LOOK_PARTS.helm[l.helm])}`
    + ` <span class="dots"><i style="background:${l.c1}"></i><i style="background:${l.c2}"></i><i style="background:${l.glow}"></i></span>`;
}
function lookChanged() {
  store.set('look', cfg.look);
  renderLookView();
  renderCharSum();
  setPreview(effLook());
}
function seg(label, items, cur, onPick, req) {
  const g = document.createElement('div');
  g.className = 'lgroup';
  g.innerHTML = `<h4>${esc(label)}</h4>`;
  const row = document.createElement('div');
  row.className = 'seg';
  items.forEach((nm, i) => {
    const b = document.createElement('button');
    const need = req ? req[i] : 1;
    const locked = need > myLevel();
    b.textContent = locked ? `\u{1F512} ${nm} \u00b7 Lv ${need}` : nm;
    b.className = (i === cur ? 'on' : '') + (locked ? ' locked' : '');
    if (locked) b.title = account ? `Reach level ${need} to unlock` : `Sign in and reach level ${need} to unlock`;
    b.onclick = () => { if (!locked) onPick(i); };
    row.appendChild(b);
  });
  g.appendChild(row);
  return g;
}
let lookTab = store.get('lookTab', 'body'), lookQ = '';
const LOOK_TABS = [['body', 'Body', 'model soldier enforcer attacker raider shadow tactical urban side'], ['head', 'Headgear', 'helm hat mask goggles beret cap'], ['shoulders', 'Shoulders', 'shoulder plates radio'], ['back', 'Back', 'pack bag back piece'], ['finish', 'Finish', 'material uniform camo'], ['pistol', 'Pistol finish', 'gun glock skin'], ['effect', 'Kill effect', 'fx kill particles'], ['colours', 'Colours', 'colour color primary secondary glow']];
function renderLookView() {
  renderLookBody();
  const box = $('looklist'), n = Object.keys(SIDES).length + 1;
  const kids = [...box.children];
  const secOf = (i) => (i < n ? 'body' : i < n + LOOK_GROUPS.length ? ['head', 'shoulders', 'back', 'finish', 'pistol', 'effect'][i - n] : 'colours');
  const q = lookQ.trim().toLowerCase();
  const hits = new Set(q ? LOOK_TABS.filter(([, l, w]) => (l + ' ' + w).toLowerCase().includes(q)).map((t) => t[0]) : [lookTab]);
  kids.forEach((k, i) => { k.hidden = !hits.has(secOf(i)); });
  const tabs = $('looktabs'); tabs.innerHTML = '';
  for (const [id, label] of LOOK_TABS) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.className = 'looktab' + (!q && id === lookTab ? ' on' : '') + (q && hits.has(id) ? ' hit' : '');
    b.onclick = () => { lookTab = id; lookQ = ''; $('looksearch').value = ''; store.set('lookTab', id); renderLookView(); };
    tabs.appendChild(b);
  }
  { const BL = { body: 'Your soldier. In team matches the first team plays Enforcers and the second Attackers.', head: 'Headgear worn over the body\u2019s own head gear.', shoulders: 'Plates, radios and rank tabs.', back: 'Packs, bags and cases.', finish: 'Uniform finish.', pistol: 'Finish for your pistol. Everyone sees it; it never changes how you fight.', effect: 'The burst of light when you take someone down.', colours: 'Primary, secondary and glow colours.' };
    $('lookblurb').textContent = q ? 'Search results. Everyone sees your look; it never changes how you fight.' : (BL[lookTab] || ''); }
  if (q && !hits.size) { const e = document.createElement('div'); e.className = 'dim'; e.textContent = 'Nothing matches that. Try a slot name like "hat", "pack" or "glow".'; box.appendChild(e); }
}
function renderLookBody() {
  const box = $('looklist');
  box.innerHTML = '';
  for (const [sid, side] of Object.entries(SIDES)) {
    const names = Object.keys(MODELS).filter((id) => MODELS[id].side === sid);
    box.appendChild(seg(`${side.name} (${side.short})`, names.map((id) => MODELS[id].name), names.indexOf(cfg.look.model), (i) => { cfg.look.model = names[i]; lookChanged(); }));
  }
  const note = document.createElement('div');
  note.className = 'dim';
  note.textContent = 'In team matches the first team plays the Enforcers and the second the Attackers: you wear the same slot on your team\u2019s side. In free-for-all you wear what you pick.';
  box.appendChild(note);
  for (const [key, label] of LOOK_GROUPS) box.appendChild(seg(label, LOOK_PARTS[key], effLook()[key], (i) => { cfg.look[key] = i; lookChanged(); if (key === 'fx' && preview && !playing) { showDrag.fxHide = performance.now() + 1500; killFx(effLook().fx, SHOWROOM.x, SHOWROOM.y, SHOWROOM.z, 0x6fa3ff); } }, LOOK_UNLOCK[key]));
  for (const [key, label] of COLOR_GROUPS) {
    const g = document.createElement('div');
    g.className = 'lgroup';
    g.innerHTML = `<h4>${esc(label)}</h4>`;
    const row = document.createElement('div');
    row.className = 'swatches';
    for (const c of LOOK_PALETTES[key]) {
      const b = document.createElement('button');
      b.style.background = c;
      b.className = cfg.look[key] === c ? 'on' : '';
      b.title = c;
      b.onclick = () => { cfg.look[key] = c; lookChanged(); };
      row.appendChild(b);
    }
    const inp = document.createElement('input');
    inp.type = 'color';
    inp.value = cfg.look[key];
    inp.title = 'Custom colour';
    inp.onchange = () => { cfg.look[key] = inp.value.toLowerCase(); lookChanged(); };
    row.appendChild(inp);
    g.appendChild(row);
    box.appendChild(g);
  }
}
const SUBS = ['lookview', 'mapview', 'skillview', 'optview'];
function openSub(id) {
  $('side').classList.add('looking'); $('side').classList.toggle('lookdock', id === 'lookview'); showFrame = id === 'lookview' ? showFrame : 'body'; { const lc = $('lookcam'); if (lc) lc.classList.toggle('hidden', id !== 'lookview'); }
  for (const v of SUBS) $(v).classList.toggle('hidden', v !== id);
  $('side').scrollTop = 0;
  if (id === 'lookview') { lookQ = ''; if ($('looksearch')) $('looksearch').value = ''; renderLookView(); }
}
function closeSub() {
  $('side').classList.remove('looking'); $('side').classList.remove('lookdock'); showFrame = 'body'; { const lc = $('lookcam'); if (lc) lc.classList.add('hidden'); }
  for (const v of SUBS) $(v).classList.add('hidden');
  $('side').scrollTop = 0;
}
$('customizebtn').onclick = () => openSub('lookview');
$('mapbtn').onclick = () => openSub('mapview');
$('skillbtn').onclick = () => openSub('skillview');
$('optbtn').onclick = () => openSub('optview');
$('lookdone').onclick = closeSub;
for (const b of document.querySelectorAll('[data-close]')) b.onclick = closeSub;
if ($('looksearch')) $('looksearch').oninput = (e) => { lookQ = e.target.value; renderLookView(); };
$('lookrandom').onclick = () => { cfg.look = clampLook(randomLook(), myLevel()); lookChanged(); };
$('lookreset').onclick = () => { cfg.look = sanitizeLook(DEFAULT_LOOK); lookChanged(); };

function renderMenu() {
  $('name').value = cfg.name;
  $('m2').classList.toggle('on', cfg.mode === 2);
  $('m3').classList.toggle('on', cfg.mode === 3);
  $('mffa').classList.toggle('on', isFfaMode());
  $('ffa-note').classList.toggle('hidden', !isFfaMode());
  $('teamblock').classList.toggle('hidden', isFfaMode());
  $('botlvl').value = cfg.bots;
  $('botlvl').disabled = false;
  $('qh').classList.toggle('on', cfg.quality === 'high');
  $('ql').classList.toggle('on', cfg.quality === 'low');
  $('sens').value = cfg.sens;
  $('sensv').textContent = Number(cfg.sens).toFixed(2);
  $('sfxvol').value = sfxLevel; $('sfxvolv').textContent = `${Math.round(sfxLevel * 100)}%`;
  $('vol').value = cfg.volume; $('volv').textContent = `${Math.round(cfg.volume * 100)}%`;
  for (const b of document.querySelectorAll('#teampick button')) b.classList.toggle('on', Number(b.dataset.team) === cfg.team);
  // MMO-style drop-downs in the Match panel
  $('teamsel').value = String(cfg.team);
  $('teamrow').classList.toggle('hidden', isFfaMode());
  $('gfxsel').value = cfg.quality;
  { const vs = $('volsel'); const want = [0, 0.25, 0.5, 0.75, 1].reduce((a, v) => (Math.abs(v - cfg.volume) < Math.abs(a - cfg.volume) ? v : a), 1); vs.value = String(want); }
  { const mk = isFfaMode() ? 'ffa' : cfg.mode === 3 ? 'm3' : 'm2', ms = $('mapsel'), ids = (isFfaMode() ? FFA_MAP_IDS : TEAM_MAP_IDS).filter((id) => mapAllowed(id, mk, 'quick') || mapAllowed(id, mk, 'ranked')); // maps the owner switched off for this mode stay out of the list
    ms.innerHTML = '';
    { const o = document.createElement('option'); o.value = 'random'; o.textContent = 'Random (rotates)'; ms.appendChild(o); }
    for (const id of ids) { const o = document.createElement('option'); o.value = id; o.textContent = MAPS[id].name; ms.appendChild(o); }
    ms.value = cfg.rnd || ![...ms.options].some((o) => o.value === chosenMap()) ? 'random' : chosenMap(); }

  const mp = $('mappick');
  mp.innerHTML = '';
  { const b = document.createElement('button');
    b.className = 'mapcard' + (cfg.rnd ? ' on' : '');
    b.innerHTML = '<div class="sw" style="background:linear-gradient(110deg,#3a4a66,#6a4a7a 55%,#c9a24a)"></div><div class="tx"><b>Random</b><small>a different map each time</small></div>';
    b.onclick = () => { cfg.rnd = true; store.set('maprnd', true); renderMenu(); closeSub(); };
    mp.appendChild(b); }
  for (const id of isFfaMode() ? FFA_MAP_IDS : TEAM_MAP_IDS) {
    const m = MAPS[id], t = m.theme;
    const b = document.createElement('button');
    b.className = 'mapcard' + (!cfg.rnd && chosenMap() === id ? ' on' : '');
    b.innerHTML = `<div class="sw" style="background:${mapSwatch(t)}"></div><div class="tx"><b>${esc(m.name)}</b><small>${esc(m.tagline)} &middot; ${m.size * 2}m wide</small></div>`;
    b.onclick = () => { if (isFfaMode()) cfg.ffaMap = id; else cfg.map = id; cfg.rnd = false; store.set('maprnd', false); renderMenu(); closeSub(); };
    mp.appendChild(b);
  }

  renderPicker({ slots: 'slots', spells: 'spellpick' }, cfg, () => renderMenu());
  renderCharSum();
  if (menuMapHook) menuMapHook();
  { const cm = MAPS[chosenMap()], ct = cm.theme;
    $('mapname').textContent = cfg.rnd ? 'Random' : cm.name;
    $('mapsw').style.background = mapSwatch(ct);
    const left = SLOT_COUNT - cfg.loadout.length, sb = $('skillsum');
    sb.classList.toggle('warn', left > 0);
    sb.textContent = left > 0 ? `Pick ${left} more` : cfg.loadout.map((id) => SPELLS[id].name).join(' · '); }
  const ready = cfg.loadout.length === SLOT_COUNT;
  $('quick').disabled = !ready;
  $('ranked').disabled = !ready || isFfaMode();
  setRankedSub();
  $('quick').firstChild.textContent = ready ? 'QUICK PLAY' : `PICK ${SLOT_COUNT - cfg.loadout.length} MORE SKILL${SLOT_COUNT - cfg.loadout.length > 1 ? 'S' : ''}`;
}
$('botlvl').onchange = (e) => { cfg.bots = e.target.value; store.set('bots', cfg.bots); renderMenu(); };
$('m2').onclick = () => { cfg.mode = 2; renderMenu(); };
$('m3').onclick = () => { cfg.mode = 3; renderMenu(); };
$('mffa').onclick = () => { cfg.mode = 'ffa'; renderMenu(); };
$('mapsel').onchange = (e) => { cfg.rnd = e.target.value === 'random'; store.set('maprnd', cfg.rnd); if (!cfg.rnd) { if (isFfaMode()) cfg.ffaMap = e.target.value; else cfg.map = e.target.value; } renderMenu(); };
$('teamsel').onchange = (e) => { cfg.team = Number(e.target.value); renderMenu(); };
$('gfxsel').onchange = (e) => { $(e.target.value === 'high' ? 'qh' : 'ql').click(); };
$('volsel').onchange = (e) => { const v = $('vol'); v.value = e.target.value; v.dispatchEvent(new Event('input', { bubbles: true })); renderMenu(); };
for (const b of document.querySelectorAll('#teampick button')) b.onclick = () => { cfg.team = Number(b.dataset.team); renderMenu(); };
$('qh').onclick = () => { cfg.quality = 'high'; renderMenu(); applyQuality(); setPreview(effLook()); };
$('ql').onclick = () => { cfg.quality = 'low'; renderMenu(); applyQuality(); setPreview(effLook()); };
$('sfxvol').oninput = (e) => { sfxLevel = Number(e.target.value); store.set('sfxVol', sfxLevel); if (sfxBus) sfxBus.gain.value = sfxLevel; $('sfxvolv').textContent = `${Math.round(sfxLevel * 100)}%`; if (audio()) SFX.hitBody(); };
$('vol').oninput = (e) => { setVolume(Number(e.target.value)); store.set('volume', cfg.volume); $('volv').textContent = `${Math.round(cfg.volume * 100)}%`; if (audio()) { SFX.hitBody(); } };
$('sens').oninput = (e) => { cfg.sens = Number(e.target.value); $('sensv').textContent = cfg.sens.toFixed(2); };
// quick settings in the Esc and pause cards: the same sliders as Options (MMO Arena's pause card has them); they drive the Options ones
{
  const rows = [['Mouse sensitivity', 'sens', 'sensv'], ['Brightness', 'bright', 'brightv'], ['Master volume', 'vol', 'volv'], ['Effects', 'sfxvol', 'sfxvolv']];
  const synced = [];
  for (const host of document.querySelectorAll('.qs-host')) for (const [label, src, val] of rows) {
    const s = $(src), row = document.createElement('div'); row.className = 'srow';
    const lab = document.createElement('span'); lab.className = 'sl'; lab.textContent = label;
    const r = document.createElement('input'); r.type = 'range'; r.min = s.min; r.max = s.max; r.step = s.step; r.setAttribute('aria-label', label);
    const v = document.createElement('span');
    const pull = () => { r.value = s.value; v.textContent = $(val).textContent; };
    r.oninput = () => { s.value = r.value; s.dispatchEvent(new Event('input', { bubbles: true })); v.textContent = $(val).textContent; };
    row.append(lab, r, v); host.appendChild(row); synced.push(pull);
  }
  const pullAll = () => synced.forEach((f) => f());
  for (const id of ['mmenu', 'pause']) new MutationObserver(() => { if (!$(id).classList.contains('hidden')) pullAll(); }).observe($(id), { attributes: true, attributeFilter: ['class'] });
}
$('ver').textContent = `v${CLIENT_VERSION}`;

// Tell people when a new version went live (the server restarted on an update), so they know to refresh: checked after a dropped connection
// (retrying while the server restarts) and every few minutes while the page stays open. Same notice as MMO Arena.
let updateShown = '';
function showUpdateNotice(v) {
  if (updateShown === v && document.querySelector('.update-notice')) return;
  document.querySelector('.update-notice')?.remove();
  updateShown = v;
  const root = document.createElement('div'); root.className = 'update-notice'; root.setAttribute('role', 'status');
  const text = document.createElement('div'); const head = document.createElement('b'); head.textContent = 'New update available';
  text.append(head, `The game was updated to v${v}. Refresh to keep playing.`);
  const go = document.createElement('button'); go.className = 'big'; go.textContent = 'Refresh now'; go.onclick = () => location.reload();
  const later = document.createElement('button'); later.className = 'update-x'; later.textContent = 'Later'; later.title = 'Hide this (the game may not work properly until you refresh)'; later.onclick = () => root.remove();
  root.append(text, go, later); document.body.append(root);
}
async function checkVersion() {
  try {
    const j = await (await fetch('/version', { cache: 'no-store' })).json();
    if (typeof j.version === 'string' && /^\d+(\.\d+)*$/.test(j.version) && (j.version !== CLIENT_VERSION || VERSION !== CLIENT_VERSION)) { showUpdateNotice(j.version); return true; }
  } catch {}
  return false;
}
let versionRetry = 0;
function versionAfterDrop() { // a connection closed: the server may be restarting, so ask again every few seconds for about two minutes
  clearTimeout(versionRetry);
  let tries = 0;
  const go = async () => { if (await checkVersion()) return; if (++tries < 24) versionRetry = setTimeout(go, 5000); };
  versionRetry = setTimeout(go, 3000);
}
checkVersion(); setInterval(checkVersion, 180000);

// ------------------------------------------------------------------ three.js scene
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(80, 1, 0.08, 400);
renderer.autoClear = false;
let gunCam = null;
camera.rotation.order = 'YXZ';
scene.add(camera);
let world = buildWorld(scene, DEFAULT_MAP);
let worldMapId = DEFAULT_MAP;
let showroom = buildShowroom(scene);
menuMapHook = () => {
  if (playing) return;
  const id = chosenMap();
  if (id === worldMapId && showroom.visible) return;
  if (id !== worldMapId) {
    world.dispose();
    world = buildWorld(scene, id);
    worldMapId = id;
    applyQuality();
  }
  placeShowroom(MAPS[id].size);
  scene.remove(showroom);
  showroom = buildShowroom(scene); // rebuilt so its torches animate again and it sits at the new distance
};
// The arena for the match we joined (the menu always shows the first one).
function enterMap(id) {
  useMap(id);
  if (id === worldMapId) return;
  world.dispose();
  world = buildWorld(scene, id);
  worldMapId = id;
  applyQuality();
}
function applyQuality() { setFxQuality(cfg.quality); setCharacterDetail(cfg.quality === 'low' ? 0.55 : 1); world.setQuality(renderer, cfg.quality); resize(); }
function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  if (gunCam) { gunCam.aspect = camera.aspect; gunCam.updateProjectionMatrix(); }
  viewOffsetOn = false;
}
let viewOffsetOn = false, viewOffsetX = 0;
window.addEventListener('resize', resize);
applyQuality();

// Viewmodel gun: drawn in its own pass on top of the world (depth cleared first), so it can never
// poke through a wall when you stand against it.
const gunScene = new THREE.Scene();
gunCam = new THREE.PerspectiveCamera(70, 1, 0.02, 10);
resize();
gunScene.add(new THREE.HemisphereLight(0xdfe6ff, 0x4a4050, 1.6));
const gunLight = new THREE.DirectionalLight(0xffffff, 1.2);
gunLight.position.set(1, 2, 2);
gunScene.add(gunLight);
const gun = new THREE.Group();
let GUN_X = 0.15, GUN_Y = -0.23, GUN_Z = -0.52, GUN_SCALE = 1.0; const GUN_X0 = 0.15, GUN_Y0 = -0.23, GUN_Z0 = -0.52, GUN_SCALE0 = 1.0, GUN_RX0 = 0.05, GUN_RY0 = 0.16, GUN_RZ0 = -0.04; // GUN_* follow the HUD editor's 'Gun and hands' settings (applyViewmodelHud); // viewmodel placement: tune here (the pistol is 0.26 long; Counter-Strike's sits low and to the right with the forearm leaving the bottom corner)
gun.position.set(GUN_X, GUN_Y, GUN_Z);
gun.rotation.set(0.05, 0.16, -0.04);
gunScene.add(gun);
let animCfg = { ...DEFAULT_ANIM }; // the dev panel's animation editor can replace these (see assets.js)
let seenAssetVer = 0;
let gunKey = '', gunRifle = null, vmHands = null, vmRight = null, vmLeft = null, vmRig = null, vmReadyK = 0;
let vmMats = [], vmSleeve0 = 0x4d4b3f, vmSet = hudViewmodel(); // the glove / sleeve materials (the editor recolours them) and the editor's settings in force
/** The gloved hands and sleeves of the viewmodel, in the pistol's own frame (origin: middle of the grip, muzzle -Z, slide up +Y). side 1 = right hand (grips from behind), -1 = left (cups the grip from below and the left). */
/** (Re)build the first-person pistol in the finish you wear, with the hands of your side's uniform. */
/** The HUD editor's 'Gun and hands' settings (hudlayout.js): the screen offset in pixels becomes an offset at the gun's depth; depth, scale, rotation, field of view and hand colours follow. */
let vmHudKey = '';
function applyViewmodelHud() {
  const v = hudViewmodel(), key = `${v.dx},${v.dy},${v.s},${v.hide},${v.z},${v.yaw},${v.pitch},${v.roll},${v.fov},${v.hands},${v.hand},${v.sleeve},${innerHeight}`;
  if (key === vmHudKey) return; vmHudKey = key; vmSet = v;
  if (gunCam.fov !== v.fov) { gunCam.fov = v.fov; gunCam.updateProjectionMatrix(); }
  GUN_Z = GUN_Z0 + v.z;
  const perPx = (2 * Math.abs(GUN_Z0) * Math.tan((v.fov * Math.PI) / 360)) / Math.max(1, innerHeight), depth = Math.abs(GUN_Z) / Math.abs(GUN_Z0); // moving it deeper keeps its place on screen
  GUN_X = (GUN_X0 + v.dx * perPx) * depth; GUN_Y = (GUN_Y0 - v.dy * perPx) * depth; GUN_SCALE = GUN_SCALE0 * v.s;
  if (gunRifle) gunRifle.scale.setScalar(GUN_SCALE);
  if (vmHands) { vmHands.scale.setScalar(GUN_SCALE); vmHands.visible = v.hands; }
  for (const x of vmMats) { const c = x.glove ? v.hand : v.sleeve; if (x.base) x.m.color.copy(x.base); if (x.base) { if (c) x.m.color.set(c); } else x.m.color.set(c || (x.glove ? 0x17181a : vmSleeve0)); } // the real arms keep their own colours unless the editor sets one
  gun.userData.hudHide = v.hide;
}
// A soft glow at the muzzle while a skill is armed (in the skill's colour); the over-charged shot and bind / barbed windows glow too.
let armGlow = null;
function updateArmGlow(now) {
  if (!armGlow) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    armGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), blending: THREE.AdditiveBlending, transparent: true, depthTest: false, depthWrite: false }));
    armGlow.renderOrder = 30; armGlow.visible = false;
  }
  const id = meAlive && meArmed >= 0 ? meLoadout[meArmed] : (meBf & 4) ? 'overcharge' : (meBf & 8) ? 'bind' : (meBf & 2) ? 'barbed' : '';
  if (!id || fxState.reduced || !gunRifle) { armGlow.visible = false; return; }
  if (armGlow.parent !== gunRifle) { gunRifle.add(armGlow); }
  const f = gunRifle.userData.flash; if (f) armGlow.position.copy(f.position);
  armGlow.material.color.setHex(skillColor(id)); armGlow.visible = true;
  const p = 0.8 + 0.2 * Math.sin(now / 110);
  armGlow.scale.setScalar(0.16 * p); armGlow.material.opacity = 0.55 + 0.25 * p;
}
/** The gun's per-frame motion: idle sway, recoil (kick), the muzzle flash and the support hand (comes up when a skill is ready, or always / never as set in the HUD editor). */
function updateViewmodel(dt, now, anyReady) {
  kick = Math.max(0, kick - dt * 0.5);
  flashT = Math.max(0, flashT - dt);
  applyViewmodelHud();
  const v = vmSet, t = now / 1000, sw = v.sway;
  gun.position.set(GUN_X + Math.sin(t * 1.3) * 0.0018 * sw, GUN_Y + Math.sin(t * 1.9 + 1) * 0.0022 * sw, GUN_Z + kick * 2 * v.rec);
  gun.rotation.set(GUN_RX0 + v.pitch + kick * 3.2 * v.rec + Math.sin(t * 1.1) * 0.004 * sw, GUN_RY0 + v.yaw + Math.sin(t * 0.8) * 0.005 * sw, GUN_RZ0 + v.roll); // the muzzle climbs with each shot
  gun.userData.flash.visible = flashT > 0;
  updateArmGlow(now);
  vmReadyK += ((v.left === 'always' ? 1 : v.left === 'off' ? 0 : anyReady ? 1 : 0) - vmReadyK) * Math.min(1, dt * 12);
  updateViewGun(gunRifle, vmReadyK); // the dev's one-handed and two-handed pistol numbers, blended with the other hand coming up
  if (vmRig && vmHands.visible) vmRig.update(vmReadyK, t); // the real arms take the hold (same animator as the third-person body)
  if (vmRight) applyViewHand(vmRight, vmReadyK); // the dev's hand numbers (Models > First person), one-handed and ready blended
  if (vmLeft) { applyViewHand(vmLeft, vmReadyK, LEFT_AWAY.map((c) => c * (1 - vmReadyK))); vmLeft.visible = supportVisible(vmReadyK); }
}
/** Where the gun and hands are on screen (for the HUD editor's frame around them). */
const _vmBox = new THREE.Box3(), _vmV = new THREE.Vector3();
function vmScreenRect() {
  if (!gunRifle) return null;
  gunScene.updateMatrixWorld(true); gunCam.updateMatrixWorld(true);
  _vmBox.makeEmpty(); _vmBox.expandByObject(gunRifle); // the pistol (the hands follow it; their long sleeves would make the frame huge)
  if (_vmBox.isEmpty()) return null;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (let i = 0; i < 8; i++) {
    _vmV.set(i & 1 ? _vmBox.max.x : _vmBox.min.x, i & 2 ? _vmBox.max.y : _vmBox.min.y, i & 4 ? _vmBox.max.z : _vmBox.min.z).project(gunCam);
    const px = (_vmV.x + 1) / 2 * innerWidth, py = (1 - _vmV.y) / 2 * innerHeight;
    x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
  }
  { const px = (x1 - x0) * 0.12, py = (y1 - y0) * 0.12; x0 -= px; x1 += px; y0 -= py; y1 += py; } // a little room around it to grab
  x0 = clamp(x0, 6, innerWidth - 46); y0 = clamp(y0, 6, innerHeight - 36); x1 = clamp(x1, x0 + 40, innerWidth - 6); y1 = clamp(y1, y0 + 30, innerHeight - 6);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
function setViewGun(look) {
  setActiveBody(['urban', 'tactical', 'raider', 'shadow'].includes(look.model) ? look.model : 'urban'); // the pistol, flash and hand numbers of the body you play as
  const key = `${look.gun}|${look.glow}|${look.model}|${assetVer}`;
  if (key === gunKey) return;
  gunKey = key;
  if (gunRifle) gun.remove(gunRifle);
  if (vmHands) gun.remove(vmHands);
  const rifle = customGun(true) || buildRifle(look.gun, look.glow, { flash: true, view: true });
  rifle.scale.setScalar(GUN_SCALE);
  gun.add(rifle);
  gunRifle = rifle;
  gun.userData.flash = rifle.userData.flash;
  const sleeve = (MODELS[look.model] || MODELS[DEFAULT_MODEL]).side === 'attacker' ? 0x4d4b3f : 0x2c3a31;
  vmSleeve0 = sleeve; vmMats = [];
  vmHands = new THREE.Group();
  vmHands.scale.setScalar(GUN_SCALE);
  const H = makeHands(look, sleeve, colorOf((() => { try { return myTeam; } catch { return 0; } })())); // the real arms of the body you play as; the procedural ones until its model has loaded
  vmMats = H.mats; vmRig = H.rig; vmRight = H.right; vmLeft = H.left;
  vmHands.add(vmRight, vmLeft);
  gun.add(vmHands);
  vmHudKey = ''; // the editor's colours and visibility go onto the new hands
}
setViewGun(effLook());
function drawFrame(showGun) {
  renderer.clear();
  renderer.render(scene, camera);
  if (showGun) {
    renderer.clearDepth();
    renderer.render(gunScene, gunCam);
  }
}

// ------------------------------------------------------------------ entities
const ents = new Map();
const shieldGeo = new THREE.SphereGeometry(1.15, 24, 16);
/** The shield bubble: a hex pattern that glows at the rim (so the middle stays clear to see through) and ripples where it was hit. */
function shieldMaterial() {
  const c = new THREE.Color(skillColor('shield'));
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uHitT: { value: 9 }, uHitA: { value: 0 }, uCol: { value: c } },
    vertexShader: 'varying vec3 vN; varying vec3 vO; varying vec3 vV; void main() { vO = normal; vN = normalize(mat3(modelMatrix) * normal); vec4 wp = modelMatrix * vec4(position, 1.0); vV = normalize(cameraPosition - wp.xyz); gl_Position = projectionMatrix * viewMatrix * wp; }',
    fragmentShader: `uniform float uTime; uniform float uHitT; uniform float uHitA; uniform vec3 uCol; varying vec3 vN; varying vec3 vO; varying vec3 vV;
      float hexd(vec2 p) { p = abs(p); return max(dot(p, vec2(0.866025, 0.5)), p.y); }
      void main() {
        float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
        vec2 q = vec2(atan(vO.z, vO.x) * 2.5465, vO.y * 4.2);
        vec2 r = vec2(1.0, 1.7320508); vec2 h = r * 0.5;
        vec2 a = mod(q, r) - h; vec2 b = mod(q - h, r) - h;
        float d = min(hexd(a), hexd(b)) * 2.0;
        float line = smoothstep(0.78, 0.97, d);
        float sh = 0.5 + 0.5 * sin(uTime * 2.0 + vO.y * 5.0);
        vec3 hd = vec3(cos(uHitA), 0.0, sin(uHitA));
        float rip = max(0.0, 1.0 - uHitT * 1.8) * smoothstep(0.35, 0.0, abs(acos(clamp(dot(normalize(vN), hd), -1.0, 1.0)) - uHitT * 2.4));
        float a2 = 0.05 + fres * 0.42 + line * (0.1 + fres * 0.5 + 0.1 * sh) + rip * 0.7;
        gl_FragColor = vec4(uCol * (0.7 + rip + fres * 0.6), min(0.85, a2));
      }`,
    transparent: true, depthWrite: false, side: THREE.FrontSide,
  });
}
const auraGeo = new THREE.SphereGeometry(0.95, 16, 12);
const glowMat = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
const AURA_MATS = { burn: glowMat(0xff6a1a, 0.08), bleed: glowMat(0xd01030, 0.08), slow: glowMat(0x6ab8ff, 0.1) }; // faint body tint; the flames, drips and frost are particles (skillfx.js)
const discGeo = new THREE.CircleGeometry(0.62, 24);
const rootGeo = new THREE.RingGeometry(0.55, 0.75, 28);
const rootMat = new THREE.MeshBasicMaterial({ color: 0xb36bff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });

let markTex = null;
function markTexture() {
  if (markTex) return markTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#ffd24a'; g.strokeStyle = '#3a2a00'; g.lineWidth = 5;
  g.beginPath(); g.moveTo(8, 12); g.lineTo(56, 12); g.lineTo(32, 56); g.closePath(); g.stroke(); g.fill();
  markTex = new THREE.CanvasTexture(c);
  return markTex;
}
function makeEntity(pd) {
  const color = colorOf(pd.tm);
  const group = new THREE.Group();
  const model = pd.body || customRigBody(color) || customBody() || buildModel(decodeLook(pd.md, pd.lk), color);
  group.add(model);
  // Polymorph: a little sheep stands in for the soldier
  const sheep = new THREE.Group();
  const wool = new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 1 }), dark = new THREE.MeshStandardMaterial({ color: 0x2a2623, roughness: 1 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.55, 1.0), wool); body.position.set(0, 0.62, 0);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.32, 0.34), dark); head.position.set(0, 0.8, -0.62);
  sheep.add(body, head);
  for (const [lx, lz] of [[-0.22, -0.34], [0.22, -0.34], [-0.22, 0.34], [0.22, 0.34]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.4, 0.1), dark); leg.position.set(lx, 0.2, lz); sheep.add(leg);
  }
  sheep.visible = false;
  group.add(sheep);
  const lk = decodeLook(pd.md, pd.lk);
  const g = customGun(false) || buildRifle(lk.gun, lk.glow, { shadow: true });
  if (model.userData.warrior) { // the knight holds the rifle in its right hand (the arm raises it, see poseWarrior)
    const hand = model.userData.rig.armR;
    const real = model.userData.knight; // the rigged knight's hand group: grip at (0,-0.62,0.05), inside the model's scale
    g.scale.setScalar(real ? 1 / model.userData.scale : 0.82);
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)));
    g.position.set(0, real ? -0.64 : -0.52, real ? -0.07 : 0.03); // the grip sits in the palm (z is up while the arm is raised)
    hand.add(g);
  } else {
    g.scale.setScalar(0.72);
    g.position.set(0.3, 1.02, -0.3);
    group.add(g);
  }
  const shield = new THREE.Mesh(shieldGeo, shieldMaterial());
  shield.position.y = 0.9;
  shield.visible = false;
  group.add(shield);
  // status auras (burning / bleeding / slowed) and a ring on the floor while rooted
  const auras = {};
  for (const k of Object.keys(AURA_MATS)) {
    const a = new THREE.Mesh(auraGeo, AURA_MATS[k]);
    a.position.y = 0.9;
    a.visible = false;
    group.add(a);
    auras[k] = a;
  }
  const root = new THREE.Mesh(rootGeo, rootMat);
  root.rotation.x = -Math.PI / 2;
  root.position.y = 0.06;
  root.visible = false;
  group.add(root);

  const cv = document.createElement('canvas');
  cv.width = PLATE_W; cv.height = PLATE_H;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: true, transparent: true }));
  sprite.scale.set(2.6, 0.65, 1);
  sprite.position.y = 2.3;
  sprite.renderOrder = 10;
  group.add(sprite);
  const disc = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false }));
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.035;
  group.add(disc);
  scene.add(group);
  const mk = new THREE.Sprite(new THREE.SpriteMaterial({ map: markTexture(), depthTest: false, depthWrite: false, transparent: true }));
  mk.scale.set(0.6, 0.6, 1); mk.position.y = 3.0; mk.renderOrder = 999; mk.visible = false;
  group.add(mk);
  return { group, model, gun: g, sheep, mk, shield, auras, root, sprite, cv, tex, cy: 1, key: '', x: pd.x, y: pd.y, z: pd.z, yaw: pd.yaw, pit: pd.pit };
}

// Menu showroom: the chosen model turns on a podium next to the menu panel.
// the showroom's camera and pose can be pinned from the address (?srd=distance&sry=turn&srm=ready|rest&srmodel=raider) to look at a body or a hold up close
const SRQ = new URLSearchParams(location.search);
const SR = { dist: Number(SRQ.get('srd')) || 0, yaw: SRQ.get('sry') !== null ? Number(SRQ.get('sry')) : null, ready: SRQ.get('srm') === 'ready' ? true : SRQ.get('srm') === 'rest' ? false : null };
let preview = null, previewWant = '', previewRetry = 0;
/** What the menu soldier depends on: the chosen look and every model file that can change what it wears. */
const previewKeyOf = (look) => `${look.model}|${lookKey(look)}|${look.gun}|${assetVer}|${SRQ.get('srmodel') || ''}`;
/** The body the menu should show for this look, or null while its file is still on the way: the menu shows nothing rather than a stand-in. */
function previewBody(look) {
  const color = colorOf(0);
  if (assetState.active.body) return customRigBody(color) || customBody() || null; // the owner's own body: wait for it
  if (RIGGED_LOOKS.includes(look.model)) return buildKnight(color, undefined, look.model, look); // null until the soldier's file has loaded
  return buildModel(look, color);
}
function setPreview(look) {
  if (SRQ.get('srmodel') && MODELS[SRQ.get('srmodel')]) look = { ...look, model: SRQ.get('srmodel') };
  previewWant = previewKeyOf(look);
  if (preview) { scene.remove(preview.group); try { disposeTree(preview.group); } catch { /* ignore */ } preview = null; } // never leave the previous body standing while the new one loads
  canvas.dataset.preview = 'loading';
  let body = null;
  try { body = previewBody(look); } catch { body = null; }
  if (!body) {
    if (RIGGED_LOOKS.includes(look.model) && !assetState.active.body) {
      const want = previewWant;
      loadKnight(look.model).then((ok) => {
        if (ok) { if (previewWant === want && !preview) setPreview(effLook()); return; }
        // the file did not arrive (slow or blocked network): try again a few times, still showing nothing wrong in the meantime
        if (previewRetry++ < 6) setTimeout(() => { retryKnight(look.model); if (previewWant === want) setPreview(effLook()); }, 4000);
      });
    }
    return;
  }
  previewRetry = 0;
  preview = makeEntity({ tm: 0, md: look.model, lk: encodeLook(look), x: 0, y: 0, z: 0, yaw: 0, pit: 0, body });
  preview.sprite.visible = false;
  preview.group.scale.setScalar(1.35);
  preview.group.position.set(SHOWROOM.x, SHOWROOM.y, SHOWROOM.z);
  canvas.dataset.preview = look.model + (assetState.active.body ? '+custom' : '');
}
// the menu soldier's small in-place movement: stands and breathes, and now and then takes a few slow steps or side steps on the spot
const showMove = { next: 0, from: 0, dur: 0, kind: 'walk', dir: 1 };
function showMotion(t) {
  if (!showMove.next) showMove.next = t + 3.5;
  if (t >= showMove.next && !showMove.dur) { showMove.from = t; showMove.dur = 2.4; showMove.kind = Math.random() < 0.5 ? 'walk' : 'strafe'; showMove.dir = Math.random() < 0.5 ? 1 : -1; }
  let env = 0;
  if (showMove.dur) {
    const u = (t - showMove.from) / showMove.dur;
    if (u >= 1) { showMove.dur = 0; showMove.next = t + 6 + Math.random() * 4; } else env = Math.sin(Math.PI * u) ** 0.6;
  }
  const v = 2.1 * env;
  return showMove.kind === 'walk' ? { speed: v * showMove.dir, side: 0 } : { speed: 0, side: v * showMove.dir };
}

function drawTag(ent, pd, ally) {
  const label = pd.n;
  const kind = pd.id === myId ? 'me' : ally ? 'ally' : 'enemy';
  // the cast bar: a skill just used (it fills and fades over half a second) or one the player has armed and not yet fired (held full and pulsing)
  const now = performance.now() / 1000, ca = castAt.get(pd.id);
  let cast = null;
  if (pd.ak && SPELLS[pd.ak]) cast = { name: SPELLS[pd.ak].name, p: 1, armed: true };
  else if (ca && pd.a && now - ca.t < 0.6 && SPELLS[ca.s]) cast = { name: SPELLS[ca.s].name, p: Math.min(1, (now - ca.t) / 0.15), armed: false };
  const am = typeof pd.am === 'number' ? pd.am : -1;
  const key = `${label}|${pd.hp}|${pd.mh}|${kind}|${hsVer}|${plateVersion()}|${pd.pf ? pd.pf.join('~') : ''}|${am}|${cast ? cast.name + (cast.armed ? 'a' + Math.floor(now * 12) : Math.floor((now - ca.t) * 30)) : ''}`;
  if (key === ent.key) return;
  ent.key = key;
  paintPlate(ent.cv, label, pd.hp, pd.mh, ally, pd.pf, kind, { am, amMax: AMMO_MAX, cast, now });
  ent.tex.needsUpdate = true;
}

// ------------------------------------------------------------------ effects
const effects = [];
function addEffect(obj, dur, update) {
  scene.add(obj);
  effects.push({ obj, t0: performance.now(), dur: dur * 1000, update });
}
function addTracer(a, b, color, dur = 0.1, width = 0.012) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.01) return;
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 });
  const m = new THREE.Mesh(new THREE.CylinderGeometry(width, width, len, 5), mat);
  m.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / len, dy / len, dz / len));
  addEffect(m, dur, (f) => { mat.opacity = 0.9 * (1 - f); });
}

// Fire pools: one group per server zone id (flat glowing disc + flickering flames).
const zoneMeshes = new Map();
const zoneDiscGeo = new THREE.CircleGeometry(1, 40);
const smokeGeo = new THREE.SphereGeometry(1, 10, 8);
const zoneEdgeGeo = new THREE.RingGeometry(0.92, 1, 40);
const zoneDiscMat = new THREE.MeshBasicMaterial({ color: 0xff5a14, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false });
const zoneEdgeMat = new THREE.MeshBasicMaterial({ color: 0xffb04a, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
function syncZones(zn) {
  const ids = new Set();
  for (const z of zn) {
    ids.add(z.id);
    let m = zoneMeshes.get(z.id);
    if (!m && (z.k === 2 || z.k === 3)) {
      const group = new THREE.Group();
      const own = z.tm === myTeam;
      const col = z.k === 2 ? 0x6ab8ff : 0xa070ff;
      const disc = new THREE.Mesh(zoneDiscGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: z.k === 2 ? (own ? 0.4 : 0.15) : 0.3, side: THREE.DoubleSide, depthWrite: false }));
      disc.rotation.x = -Math.PI / 2; disc.position.y = 0.04; disc.scale.set(z.r, z.r, 1);
      const edge = new THREE.Mesh(zoneEdgeGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: z.k === 2 ? (own ? 0.9 : 0.3) : 0.9, side: THREE.DoubleSide, depthWrite: false }));
      edge.rotation.x = -Math.PI / 2; edge.position.y = 0.05; edge.scale.set(z.r, z.r, 1);
      group.add(disc, edge);
      group.userData.spin = z.k === 3 ? [] : null; group.userData.r = z.r;
      if (z.k === 3) { // rings that keep collapsing toward the centre
        for (let i = 0; i < 3; i++) {
          const r2m = new THREE.Mesh(zoneEdgeGeo, edge.material);
          r2m.rotation.x = -Math.PI / 2; r2m.position.y = 0.3 + i * 0.35;
          group.add(r2m); group.userData.spin.push(r2m);
        }
      }
      group.position.set(z.x, 0, z.z);
      group.userData.flames = [];
      scene.add(group);
      m = group;
      zoneMeshes.set(z.id, m);
    }
    if (!m && z.k === 1) {
      const group = new THREE.Group();
      const puffMat = new THREE.MeshBasicMaterial({ color: 0xc4c9d0, transparent: true, opacity: 0.9, depthWrite: false });
      const puffs = [];
      for (let i = 0; i < 9; i++) {
        const p = new THREE.Mesh(smokeGeo, puffMat);
        const a = Math.random() * Math.PI * 2, dd = Math.sqrt(Math.random()) * z.r * 0.7;
        p.position.set(Math.cos(a) * dd, 0.9 + Math.random() * 1.6, Math.sin(a) * dd);
        p.scale.setScalar(z.r * (0.45 + Math.random() * 0.25));
        p.userData.phase = Math.random() * 6.28; p.userData.y0 = p.position.y;
        group.add(p); puffs.push(p);
      }
      group.position.set(z.x, 0, z.z);
      group.userData.puffs = puffs; group.userData.mat = puffMat; group.userData.flames = [];
      scene.add(group);
      m = group;
      zoneMeshes.set(z.id, m);
    }
    if (!m) {
      const group = new THREE.Group();
      const disc = new THREE.Mesh(zoneDiscGeo, zoneDiscMat);
      disc.rotation.x = -Math.PI / 2; disc.position.y = 0.04; disc.scale.set(z.r, z.r, 1);
      const edge = new THREE.Mesh(zoneEdgeGeo, zoneEdgeMat);
      edge.rotation.x = -Math.PI / 2; edge.position.y = 0.05; edge.scale.set(z.r, z.r, 1);
      group.add(disc, edge);
      group.userData.fire = addFire({ kind: 'zone', x: z.x, y: 0.05, z: z.z, r: z.r, size: 1, i: 1 }); // flames, glow and embers (firefx.js)
      const flames = [];
      group.position.set(z.x, 0, z.z);
      group.userData.flames = flames;
      scene.add(group);
      m = group;
      zoneMeshes.set(z.id, m);
    }
    m.userData.t = z.t;
    const zd = m.userData.zd || (m.userData.zd = { x: z.x, z: z.z, r: z.r, k: z.k, t: 0, fxAcc: 0 });
    zd.t = z.t;
  }
  for (const [id, m] of zoneMeshes) {
    if (!ids.has(id)) { scene.remove(m); if (m.userData.fire) removeFire(m.userData.fire); zoneMeshes.delete(id); }
  }
}
let zoneLast = 0, armCss = '';
const ropeTmp = [0, 0, 0];
const ropePos = (id, out) => { const e = id === myId ? me : ents.get(id); if (!e) return false; out[0] = e.x; out[1] = e.y; out[2] = e.z; return true; };
function animateZones(now) {
  const zdt = Math.min(0.1, Math.max(0, (now - zoneLast) / 1000)); zoneLast = now;
  for (const m of zoneMeshes.values()) {
    if (m.userData.spin) m.userData.spin.forEach((s, i) => { const f = (now / 900 + i / 3) % 1, rr = m.userData.r * (1 - f); s.scale.set(rr, rr, 1); });
    if (m.userData.puffs) {
      for (const p of m.userData.puffs) p.position.y = p.userData.y0 + Math.sin(now / 700 + p.userData.phase) * 0.15;
      m.userData.mat.opacity = Math.min(0.9, m.userData.t > 1 ? 0.9 : m.userData.t * 0.9);
    }
    if (m.userData.fire) m.userData.fire.fade = Math.min(1, m.userData.t / 0.8); // the flames die down as the pool runs out
    if (m.userData.zd) zoneTick(m.userData.zd, zdt, camera.position);
  }
  const pulse = 0.3 + 0.1 * Math.sin(now / 150);
  zoneDiscMat.opacity = pulse;
}
// Kill effects: whatever the KILLER equipped plays where the victim fell.
const pBox = new THREE.BoxGeometry(1, 1, 1), pBall = new THREE.SphereGeometry(1, 8, 6);
function killFx(id, x, y, z, teamCol) {
  const g = new THREE.Group();
  g.position.set(x, y + 0.9, z);
  const parts = [];
  const R = (a, b) => a + Math.random() * (b - a);
  const add = (color, size, o, v, grav, geo = pBox, sc = null) => {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, depthWrite: false });
    const mesh = new THREE.Mesh(geo, mat);
    if (sc) mesh.scale.set(sc[0], sc[1], sc[2]); else mesh.scale.setScalar(size);
    g.add(mesh);
    parts.push({ mesh, mat, o, v, grav });
  };
  const burst = (n, cols, size, spd, up, grav) => {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = R(spd * 0.4, spd);
      add(cols[i % cols.length], size * R(0.7, 1.3), [0, 0, 0], [Math.cos(a) * s, R(0, up), Math.sin(a) * s], grav);
    }
  };
  let dur = 0.8, fade = 2;
  switch (id) {
    case 1: // Embers
      for (let i = 0; i < 20; i++) add(i % 3 ? 0xff7a1a : 0xffd24a, R(0.05, 0.1), [R(-0.3, 0.3), R(-0.5, 0), R(-0.3, 0.3)], [R(-0.7, 0.7), R(1.2, 3.4), R(-0.7, 0.7)], -0.8);
      ring(x, y, z, 0xff7a1a, 1.8, 0.5); dur = 1.2; break;
    case 2: // Frost shatter
      burst(18, [0xbfefff, 0x6ab8ff, 0xffffff], 0.13, 3.2, 2.5, 9);
      ring(x, y, z, 0x9fe8ff, 2.2, 0.45); break;
    case 3: // Lightning
      for (let i = 0; i < 4; i++) add(i ? 0xb7d4ff : 0xffffff, 0, [R(-0.25, 0.25), 0.9, R(-0.25, 0.25)], [0, 0, 0], 0, pBox, [i ? 0.04 : 0.09, 3.2, i ? 0.04 : 0.09]);
      ring(x, y, z, 0xffffff, 2.6, 0.35); dur = 0.45; fade = 1; break;
    case 4: // Confetti
      burst(30, [0xff4d6d, 0xffd24a, 0x4ade80, 0x6ab8ff, 0xc27bff, 0xffffff], 0.09, 2.6, 6, 9);
      dur = 1.5; fade = 4; break;
    case 5: // Ghost rise
      add(0xdff3ff, 0.32, [0, -0.2, 0], [0, 1.3, 0], 0, pBall);
      add(0xdff3ff, 0.18, [0, 0.15, 0], [0, 1.3, 0], 0, pBall);
      for (let i = 0; i < 6; i++) add(0xbfe6ff, 0.07, [R(-0.3, 0.3), R(-0.4, 0.2), R(-0.3, 0.3)], [R(-0.3, 0.3), R(0.6, 1.6), R(-0.3, 0.3)], 0, pBall);
      ring(x, y, z, 0xdff3ff, 1.6, 0.8); dur = 1.4; break;
    case 6: // Gold coins
      for (let i = 0; i < 16; i++) { const a = Math.random() * 6.28, s = R(0.8, 2.4); add(i % 4 ? 0xffd24a : 0xfff0a0, 0, [0, 0, 0], [Math.cos(a) * s, R(3.5, 6), Math.sin(a) * s], 14, pBox, [0.13, 0.025, 0.13]); }
      ring(x, y, z, 0xffd24a, 1.8, 0.5); dur = 1.3; fade = 4; break;
    case 7: // Void collapse
      for (let i = 0; i < 24; i++) {
        const a = Math.random() * 6.28, b = R(-0.8, 0.8), r = R(1.2, 2);
        const o = [Math.cos(a) * r, b, Math.sin(a) * r];
        add(i % 2 ? 0xa070ff : 0x3a1a6a, 0.1, o, [-o[0] / 0.7, -o[1] / 0.7, -o[2] / 0.7], 0);
      }
      add(0x120820, 0.5, [0, 0, 0], [0, 0, 0], 0, pBall);
      ring(x, y, z, 0xa070ff, 2.4, 0.6); dur = 0.8; fade = 3; break;
    default: // Burst
      burst(14, [teamCol, 0xffffff], 0.09, 3.6, 2.5, 8); break;
  }
  addEffect(g, dur, (f) => {
    const t = f * dur;
    for (const p of parts) {
      p.mesh.position.set(p.o[0] + p.v[0] * t, p.o[1] + p.v[1] * t - 0.5 * p.grav * t * t, p.o[2] + p.v[2] * t);
      p.mat.opacity = id === 3 ? (Math.random() < 0.6 ? 1 - f : 0.2) : Math.max(0, 1 - Math.pow(f, fade));
      if (id === 7 && p.mesh.scale.x === 0.5) p.mesh.scale.setScalar(0.5 * (1 - f * 0.6));
    }
  });
}

const ring = ringFx; // rings are pooled particles (skillfx.js)

// Floating damage numbers (DOM, projected each frame) and the red damage-direction arc.
const floaters = [];
function addFloater(x, y, z, dmg, head) {
  if (!hs.dOn) return;
  const el = document.createElement('div');
  el.className = 'dmgnum' + (head ? ' head' : '');
  el.textContent = String(dmg);
  el.style.fontSize = `${head ? hs.dHead : hs.dSize}px`;
  el.style.color = head ? hs.dHeadColor : hs.dColor;
  if (!hs.dOutline) el.style.textShadow = 'none';
  $('dmgnums').appendChild(el);
  floaters.push({ el, x: x + (Math.random() - 0.5) * 0.5, y, z, t0: performance.now() });
  if (floaters.length > 24) floaters.shift().el.remove();
}
const _fv = new THREE.Vector3();
function updateFloaters(now) {
  const W = window.innerWidth, H = window.innerHeight;
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i], age = (now - f.t0) / hs.dTime;
    if (age >= 1) { f.el.remove(); floaters.splice(i, 1); continue; }
    _fv.set(f.x, f.y + (hs.dStyle === 'still' ? 0 : age * (hs.dStyle === 'pop' ? 0.4 : 0.8)), f.z).project(camera);
    if (_fv.z > 1) { f.el.style.display = 'none'; continue; }
    f.el.style.display = '';
    f.el.style.left = `${(_fv.x * 0.5 + 0.5) * W}px`;
    f.el.style.top = `${(-_fv.y * 0.5 + 0.5) * H}px`;
    f.el.style.opacity = String(1 - age * age);
    f.el.style.transform = hs.dStyle === 'pop' ? `translate(-50%,-50%) scale(${(1 + 0.7 * Math.max(0, 1 - age * 5)).toFixed(2)})` : 'translate(-50%,-50%)';
  }
}
let dmgDirT = 0;
function showDamageDir(ax, az) {
  const rel = Math.atan2(-(ax - me.x), -(az - me.z)) - yaw;
  const el = $('dmgdir');
  el.style.transform = `rotate(${(-rel * 180) / Math.PI}deg)`;
  el.classList.add('on');
  clearTimeout(dmgDirT);
  dmgDirT = setTimeout(() => el.classList.remove('on'), 700);
}

// ------------------------------------------------------------------ game state
let ws = null, pingTimer = 0, replayOpen = false;
let playing = false, locked = false;
let myId = -1, myTeam = 0;
let inRange = false, infAmmo = false;
let rs = { shots: 0, hits: 0, heads: 0, kills: 0 }; // practice range stats
let spec = false, specId = -1; // spectator mode: watching a live game without a player
let yaw = 0, pitch = 0;
let seq = 0, pending = [];
let shotCount = 0;
let meAmmo = AMMO_START, ammoShown = -1, gainT = 0;
let fireCd = 0, kick = 0, flashT = 0, shootBuf = 0, eyeCur = EYE_H;
let castQ = false, castE = false, castR = false;
let vmCastUntil = 0; // the first-person support hand stays up until this time (ms) after a skill is used
let meArmed = -1, armHold = 0; // slot of the aimed skill waiting for your next shot (-1 = none); armHold = ignore the server's value for a moment after we change it
const SKILL_COLOR = { shockwave: 0xffb347, firepool: 0xff6a1a, grapple: 0xcfd8e6, smoke: 0xc8ccd4, decoy: 0x8fd0ff, slowtrap: 0x6ab8ff, mark: 0xffd24a, gravity: 0xb36bff, polymorph: 0xffffff };
const keys = {};
const me = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, dvx: 0, dvz: 0, dashT: 0, rootT: 0, slowT: 0, speed: MOVE_SPEED, crouch: false };
let meAlive = true, meHp = 100, meMax = 100, meSf = 0, meBf = 0, meCd = [0, 0, 0], meLoadout = cfg.loadout, cdAt = 0;
const errOff = { x: 0, y: 0, z: 0 };
let snaps = [], latest = null, snapAt = 0;
let phase = 'countdown', phaseT = 0;
let pingMs = 0;

const toState = (st) => ({ crouch: me.crouch,  x: st.x, y: st.y, z: st.z, vx: st.vx, vy: st.vy, vz: st.vz, dvx: st.dvx, dvz: st.dvz, dashT: st.dashT, rootT: st.rootT || 0, slowT: st.slowT || 0 });

function buildSpellHud() {
  const box = $('spells');
  box.innerHTML = '';
  meLoadout.forEach((id, i) => {
    const d = document.createElement('div');
    d.className = 'spell';
    d.innerHTML = `<div class="rdy">READY</div><div class="key">${esc(slotLabel(i))}</div><div class="ic">${iconHtml(id)}</div><div class="nm">${SPELLS[id].name}</div><div class="cdo"></div><div class="cdt"></div>`;
    box.appendChild(d);
  });
}

// ------------------------------------------------------------------ networking
let searching = false, phaseOverride = null, deadOverride = false;
let yawInit = false, meRespawn = 0;
let ranked = false, meModel = cfg.look.model, ratingMsg = '', myRating = null;
function connect(queue) {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  ws.onopen = () => {
    const cu = queue === 'custom' ? cust : null;
    ws.send(JSON.stringify({ t: 'join', name: cfg.name, mode: queue === 'range' ? 'range' : cu ? cu.mode : cfg.mode, map: cu ? cu.map : (cfg.rnd && queue !== 'range' ? 'random' : chosenMap()), queue, team: cfg.team, bots: cu ? cu.bots : cfg.bots,
      custom: cu ? { rounds: cu.rounds, time: cu.mode === 'ffa' ? cu.ffaTime : cu.time, kills: cu.kills, skills: cu.skills, hs: cu.hs, inf: cu.inf } : undefined, loadout: cfg.loadout, model: cfg.look.model, look: effLook(), token }));
    clearInterval(pingTimer); pingTimer = setInterval(() => { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'ping', ts: performance.now() })); }, 2000);
  };
  ws.onmessage = wsHandler;
  ws.onclose = () => { versionAfterDrop(); if (playing || searching) showMessage('Disconnected', 'The server connection was lost.'); };
  ws.onerror = () => showMessage('Cannot connect', 'Is the server running?');
}
let toastTimer = 0;
function toast(msg, ms = 3200) {
  const t = $('toast');
  t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
}

function wsHandler(e) {
  {
    const m = JSON.parse(e.data);
    if (m.t === 'sp') { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'sq', n: m.n })); return; } // server round-trip probe
    if (m.t === 'notice') { toast(m.msg); return; }
    if (m.t === 'announce') { showAnnouncement(m); return; }
    if (m.t === 'riv') { // lifetime head-to-head against another real player
      if (account) { account.rivals = account.rivals || {}; account.rivals[m.key] = { n: m.n, k: m.k, d: m.d }; }
      if (m.k + m.d >= 2) toast(`\u2694 ${m.n}  \u00b7  you ${m.k} \u2013 ${m.d} them${m.k + 2 <= m.d ? '  \u00b7  NEMESIS' : m.d + 2 <= m.k ? '  \u00b7  YOUR RIVAL FEARS YOU' : ''}`, 3600);
      return;
    }
    if (m.t === 'welcome' && m.spec) {
      spec = true; myId = -1; myTeam = 0; playing = true; inFfa = m.mode === 'ffa'; showroom.visible = false;
      document.body.classList.add('spec');
      enterMap(m.map);
      for (const id of ['games', 'search']) $(id).classList.add('hidden');
      $('menu').classList.add('hidden');
      $('hud').classList.remove('hidden');
      $('specbar').classList.remove('hidden');
      specCtl = m.ctl || null; $('specctl').classList.toggle('hidden', !specCtl); $('specpause').classList.toggle('hidden', !(specCtl && specCtl.pause)); $('spectake').classList.toggle('hidden', !(specCtl && specCtl.takeover)); $('specend').classList.toggle('hidden', !(specCtl && specCtl.end)); $('speckick').classList.toggle('hidden', !(specCtl && specCtl.kick));
      $('scB').classList.toggle('ffa', inFfa); $('scR').classList.toggle('ffa', inFfa);
    } else if (m.t === 'welcome') {
      if (spec) { spec = false; document.body.classList.remove('spec'); $('specbar').classList.add('hidden'); $('pausedbar').classList.add('hidden'); try { lockPointer(); } catch { /* needs a click */ } }
      myId = m.id; myTeam = m.team; meLoadout = m.loadout; playing = true;
      inFfa = m.mode === 'ffa'; inRange = !!m.range; yawInit = false; showroom.visible = false;
      infAmmo = inRange || !!(m.custom && m.custom.inf);
      $('spells').style.display = m.custom && !m.custom.skills ? 'none' : '';
      document.body.classList.toggle('range', inRange);
      rs = { shots: 0, hits: 0, heads: 0, kills: 0 };
      setViewGun(m.look ? sanitizeLook(m.look) : effLook());
      ranked = !!m.ranked; meModel = m.model || meModel; myRating = m.rating;
      enterMap(m.map);
      me.speed = (MODELS[m.model] || MODELS[DEFAULT_MODEL]).speed;
      const sp = spawnPoint(m.team, 0, m.mode);
      yaw = sp.yaw;
      buildSpellHud();
      $('search').classList.add('hidden');
      $('menu').classList.add('hidden');
      $('hud').classList.remove('hidden');
      // ranked: we could not lock the mouse while searching, so ask for a click
      if (!locked) { $('pausetitle').textContent = 'MATCH FOUND'; $('pausesub').textContent = 'Click to take control.'; $('pause').classList.remove('hidden'); }
      $('scB').classList.toggle('mine', !inFfa && myTeam === 0);
      $('scR').classList.toggle('mine', !inFfa && myTeam === 1);
      $('scB').classList.toggle('ffa', inFfa);
      $('scR').classList.toggle('ffa', inFfa);
    } else if (m.t === 's') onSnapshot(m);
    else if (m.t === 'pong') pingMs = Math.round(performance.now() - m.ts);
    else if (m.t === 'full') showMessage('Match is full', 'Try again in a moment.');
    else if (m.t === 'queue') {
      $('search').classList.remove('hidden');
      $('searchtime').textContent = `${m.waited}s`;
      $('searchinfo').textContent = m.searching > 1 ? `${m.searching} players searching on this map` : 'Looking for players near your rating...';
    } else if (m.t === 'error') { searching = false; showMessage('Cannot join', m.msg || 'Something went wrong.'); }
    else if (m.t === 'xp') {
      if (account) { account.xp = m.xp; account.kills = m.kills; account.mwins = m.mwins; if (m.daily) account.daily = m.daily; renderAcct(); }
      const dn = (m.newDaily || []).length ? ` \u00b7 Daily challenge complete! +${m.dailyXp} XP` : '';
      $('xpline').textContent = `+${m.gained + (m.dailyXp || 0)} XP${dn}  \u00b7 Level ${m.level}${m.up ? ' \u2014 LEVEL UP!' : ''}${m.unlocked && m.unlocked.length ? ` \u00b7 Unlocked: ${m.unlocked.join(', ')}` : ''}`;
    }
    else if (m.t === 'rating') {
      myRating = m.rating;
      ratingMsg = `${m.delta >= 0 ? '+' : ''}${m.delta} rating \u2192 ${m.rating} (${m.rank})`;
      if (account) { account.rating = m.rating; account.rank = m.rank; if (m.won) account.wins++; else account.losses++; renderAcct(); }
      $('ratingline').textContent = `RANKED  ${ratingMsg}`;
    }
  }
}

// ------------------------------------------------------------------ leaderboard + profile
let lbBy = 'wins', lbTimer = 0;
async function loadLeaderboard() {
  for (const b of document.querySelectorAll('#lbtabs button')) b.classList.toggle('on', b.dataset.by === lbBy);
  const box = $('lblist');
  let j;
  try { j = await (await fetch(`/api/leaderboard?by=${lbBy}`, { cache: 'no-store' })).json(); } catch { box.innerHTML = '<div class="empty">Could not load the leaderboard.</div>'; return; }
  const unit = lbBy === 'kills' ? 'kills' : lbBy === 'rating' ? 'rating' : 'wins';
  if (!j.rows.length) { box.innerHTML = '<div class="empty">Nobody here yet. Sign in and play a match to get on the board.</div>'; return; }
  box.innerHTML = j.rows.map((r, i) => {
    const me = account && r.username.toLowerCase() === account.username.toLowerCase();
    return `<div class="lbrow${me ? ' me' : ''}"><span class="pos">${i + 1}</span><span class="nm">${pfHtml(r.pf, r.username)} <em>Lv ${levelFor(r.xp || 0)}</em></span><b>${r.value}</b><small>${unit}</small></div>`;
  }).join('');
  $('lbnote').classList.toggle('hidden', !!j.persistent);
}
for (const b of document.querySelectorAll('#lbtabs button')) b.onclick = () => { lbBy = b.dataset.by; loadLeaderboard(); };
$('lbbtn').onclick = () => { $('lb').classList.remove('hidden'); loadLeaderboard(); lbTimer = setInterval(loadLeaderboard, 10000); };
$('lbclose').onclick = () => { $('lb').classList.add('hidden'); clearInterval(lbTimer); };

let profTab = 'overview';
const TIERS = [['Bronze', 0], ['Silver', 1000], ['Gold', 1200], ['Platinum', 1400], ['Diamond', 1600], ['Olympian', 1800]];
function renderProfile() {
  const box = $('profbody');
  if (!account) { box.innerHTML = '<div class="empty">Sign in to keep a profile: level, kills, wins and rank.</div>'; return; }
  box.innerHTML = `<div class="proftabs">${[['overview', 'Overview'], ['matches', 'Matches'], ['board', 'Leaderboard']].map(([id, l]) => `<button type="button" data-pt="${id}" class="${profTab === id ? 'on' : ''}">${l}</button>`).join('')}</div><div id="proftab"></div>`;
  for (const b of box.querySelectorAll('[data-pt]')) b.onclick = () => { profTab = b.dataset.pt; renderProfile(); };
  const tab = $('proftab');
  if (profTab === 'overview') renderProfileOverview(tab);
  else if (profTab === 'matches') renderProfileMatches(tab);
  else renderProfileBoard(tab);
}
async function renderProfileMatches(box) {
  box.innerHTML = '<div class="empty">Loading...</div>';
  let j; try { j = await (await fetch('/api/history', { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } })).json(); } catch { box.innerHTML = '<div class="empty">Could not load your matches.</div>'; return; }
  const ms = (j && j.matches) || [];
  if (!ms.length) { box.innerHTML = '<div class="empty">No finished matches yet. Your last 50 show up here.</div>'; return; }
  box.innerHTML = ms.map((m) => {
    const mp = MAPS[m.map], res = m.res === 'win' ? 'Victory' : m.res === 'draw' ? 'Draw' : 'Defeat';
    const sc = m.mode === 'ffa' ? `${m.k} kills` : `${(m.sc || [0, 0]).join(' \u2013 ')}`;
    const r = m.r === undefined ? '' : `<b class="${m.r >= 0 ? 'up' : 'down'}">${m.r >= 0 ? '+' : ''}${m.r}</b>`;
    return `<div class="mrow ${m.res}"><span class="mres">${res}</span><span class="mwhat">${esc(mp ? mp.name : LEGACY_NAMES[m.map] || m.map)} <em>${m.mode === 'ffa' ? 'Free-for-all' : `${m.mode} v ${m.mode}`}${m.ranked ? ' \u00b7 ranked' : ''}</em></span><span>${sc}</span><span class="mkd">${m.k}/${m.d}</span>${r}<small>${new Date(m.at).toLocaleDateString()}</small></div>`;
  }).join('');
}
async function renderProfileBoard(box) {
  box.innerHTML = '<div class="empty">Loading...</div>';
  let j; try { j = await (await fetch('/api/leaderboard?by=rating', { cache: 'no-store' })).json(); } catch { box.innerHTML = '<div class="empty">Could not load the leaderboard.</div>'; return; }
  box.innerHTML = j.rows.length ? j.rows.map((r, i) => `<div class="lbrow${account && r.username.toLowerCase() === account.username.toLowerCase() ? ' me' : ''}"><span class="pos">${i + 1}</span><span class="nm">${pfHtml(r.pf, r.username)} <em>Lv ${levelFor(r.xp || 0)}</em></span><b>${r.value}</b><small>rating</small></div>`).join('') : '<div class="empty">Nobody here yet.</div>';
}
function renderProfileOverview(box) {
  if (!account) { box.innerHTML = '<div class="empty">Sign in to keep a profile: level, kills, wins and rank.</div>'; return; }
  const a = account, lv = levelFor(a.xp || 0);
  const lo = xpForLevel(lv), hi = xpForLevel(lv + 1);
  const pct = lv >= MAX_LEVEL ? 100 : Math.round(((a.xp - lo) / (hi - lo)) * 100);
  const kd = a.deaths ? (a.kills / a.deaths).toFixed(2) : String(a.kills || 0);
  const next = [];
  for (const [k, label] of [['helm', 'Headgear'], ['shoulder', 'Shoulders'], ['back', 'Back'], ['mat', 'Material'], ['gun', 'Pistol finish'], ['fx', 'Kill effect']]) {
    LOOK_UNLOCK[k].forEach((req, i) => { if (req === lv + 1) next.push(LOOK_PARTS[k][i]); });
  }
  box.innerHTML = `<div class="who"><b>${pfHtml(wear(a), a.username)}</b><span class="rankpill">${esc(a.rank)}</span><button id="peopen" style="margin-left:auto">Edit profile</button></div>
    <div class="lvl"><b>Level ${lv}</b><div class="xpbar"><i style="width:${pct}%"></i></div><small>${lv >= MAX_LEVEL ? 'MAX' : `${a.xp - lo} / ${hi - lo} XP to level ${lv + 1}${next.length ? ` &middot; unlocks ${esc(next.join(', '))}` : ''}`}</small></div>
    <div class="statgrid">
      <div><b>${a.mwins || 0}</b><small>match wins</small></div><div><b>${a.mplayed || 0}</b><small>matches</small></div>
      <div><b>${a.kills || 0}</b><small>kills</small></div><div><b>${a.deaths || 0}</b><small>deaths</small></div>
      <div><b>${kd}</b><small>K/D</small></div><div><b>${a.rating}</b><small>rating</small></div>
      <div><b>${a.wins}-${a.losses}</b><small>ranked W-L</small></div><div><b>${a.xp || 0}</b><small>total XP</small></div>
    </div>${rivalsHtml(a)}`;
  $('peopen').onclick = openProfEditor;
  { const rt = account.rating || 0, cur = TIERS.reduce((a, t) => (rt >= t[1] ? t : a), TIERS[0]), nx = TIERS.find((t) => t[1] > rt);
    const row = document.createElement('div'); row.className = 'tiers';
    row.innerHTML = TIERS.map(([n, v]) => `<div class="tier${n === cur[0] ? ' on' : ''}"><b>${n}</b><small>${v}+</small></div>`).join('') + `<div class="tiernote">${nx ? `${nx[1] - rt} rating to ${nx[0]}` : 'Top tier'}</div>`;
    box.appendChild(row);
    const l = effLook(), cs = document.createElement('div'); cs.className = 'cosprev';
    cs.innerHTML = `<h4 class="rvh">Cosmetics</h4><div class="cosrow"><span class="dots"><i style="background:${l.c1}"></i><i style="background:${l.c2}"></i><i style="background:${l.glow}"></i></span><div><b>${esc(MODELS[l.model].name)}</b><small>${esc([LOOK_PARTS.helm[l.helm], LOOK_PARTS.shoulder[l.shoulder], LOOK_PARTS.back[l.back], LOOK_PARTS.gun[l.gun]].join(' \u00b7 '))}</small></div><button type="button" id="proflook" class="mm-small">Customize in Look \u203a</button></div>`;
    box.appendChild(cs);
    $('proflook').onclick = () => { $('prof').classList.add('hidden'); openSub('lookview'); }; }
}
function rivalsHtml(a) {
  const rows = Object.values(a.rivals || {}).sort((x, y) => (y.k + y.d) - (x.k + x.d)).slice(0, 6);
  if (!rows.length) return '<h4 class="rvh">Rivals</h4><div class="hint">Play other real players and your head-to-head record shows up here.</div>';
  return `<h4 class="rvh">Rivals</h4>${rows.map((r) => `<div class="lbrow"><span class="nm">${esc(r.n)} <em>${r.k > r.d ? 'you lead' : r.d > r.k ? 'they lead' : 'even'}</em></span><b>${r.k} \u2013 ${r.d}</b></div>`).join('')}`;
}
// ------------------------------------------------------------------ daily challenges
let dailyTimer = 0;
function renderDaily() {
  const k = dayKey();
  const d = account && account.daily && account.daily.day === k ? account.daily : { prog: {}, done: [] };
  const left = msUntilDailyReset();
  $('dailybody').innerHTML = dailyFor(k).map((c) => {
    const have = Math.min(c.goal, Math.floor(d.prog[c.stat] || 0)), done = d.done.includes(c.id);
    return `<div class="dq ${done ? 'done' : ''}"><div class="top"><b>${esc(c.text)}</b><span class="xp">${done ? '\u2713 ' : '+'}${c.xp} XP</span></div><div class="bar"><i style="width:${Math.round((have / c.goal) * 100)}%"></i></div><small>${have} / ${c.goal}</small></div>`;
  }).join('');
  $('dailynote').textContent = `${account ? '' : 'Sign in to track progress. '}New challenges in ${Math.floor(left / 3600000)}h ${Math.floor((left % 3600000) / 60000)}m. Kills and damage on bots do not count; Practice range counts nothing.`;
}
$('dailybtn').onclick = () => { renderDaily(); $('daily').classList.remove('hidden'); dailyTimer = setInterval(renderDaily, 30000); };
$('dailyclose').onclick = () => { $('daily').classList.add('hidden'); clearInterval(dailyTimer); };

// Admin is its own page (/admin), served by the server itself.

// ------------------------------------------------------------------ patch notes
let pnWhich = 'aim';
const pnCache = {};
async function showPatches() {
  const box = $('pnlist');
  const tabs = `<div class="row" style="margin-bottom:8px"><button id="pntabaim" class="${pnWhich === 'aim' ? 'on' : ''}">Aim Arena</button><button id="pntabmmo" class="${pnWhich === 'mmo' ? 'on' : ''}">MMO Arena</button></div>`;
  box.innerHTML = tabs + '<div class="empty">Loading...</div>';
  $('pntabaim').onclick = () => { pnWhich = 'aim'; showPatches(); };
  $('pntabmmo').onclick = () => { pnWhich = 'mmo'; showPatches(); };
  try {
    if (!pnCache[pnWhich]) {
      const url = pnWhich === 'aim' ? '/api/patches' : 'https://mmoarena.onrender.com/api/patches';
      pnCache[pnWhich] = (await (await fetch(url, { cache: 'no-store' })).json()).patches || [];
    }
    const j = { patches: pnCache[pnWhich] };
    { const seenV = store.get('patchSeen', ''); const cv = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let k = 0; k < 3; k++) { const d = (x[k] || 0) - (y[k] || 0); if (d) return d; } return 0; };
      box.insertAdjacentHTML('beforeend', (j.patches || []).map((p, i) => { const fresh = pnWhich === 'aim' && !!seenV && cv(p.version, seenV) > 0; return `<section class="mm-patch${i === 0 ? ' latest' : ''}${fresh ? ' fresh' : ''}"><h3><span class="pv">v${esc(p.version)}</span><span class="pt">${esc(p.title)}</span>${p.by ? `<span class="pby">by ${esc(p.by)}</span>` : ''}${fresh ? '<span class="pnew">NEW</span>' : i === 0 ? '<span class="pnew">Latest</span>' : ''}<span class="pd">${esc(p.date)}</span></h3><ul>${(p.changes || []).map((c) => `<li>${esc(c)}</li>`).join('')}</ul></section>`; }).join('')); }
    box.querySelector('.empty')?.remove();
  } catch { const e = box.querySelector('.empty'); if (e) e.textContent = pnWhich === 'aim' ? 'Could not load the patch notes.' : 'MMO Arena did not answer. It may be asleep; try again in a minute.'; }
}
$('patchbtn').onclick = () => { $('pn').classList.remove('hidden'); pnWhich = 'aim'; showPatches(); };
$('pnclose').onclick = $('pnx').onclick = () => $('pn').classList.add('hidden');
$('pn').addEventListener('click', (e) => { if (e.target === $('pn')) $('pn').classList.add('hidden'); }); // a click on the dim area closes it too
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('pn').classList.contains('hidden')) { $('pn').classList.add('hidden'); e.stopPropagation(); } }, true);

// ------------------------------------------------------------------ announcements (from an admin of either game)
let announceSeen = Number(store.get('announceSeen', 0)) || 0, announceHide = 0;
function showAnnouncement(a) {
  if (!a || !a.text || a.id === announceSeen) return;
  announceSeen = a.id; store.set('announceSeen', a.id);
  const bar = $('announcebar');
  bar.innerHTML = `<b>Announcement from ${esc(a.by || 'admin')}</b>${esc(a.text)}<button aria-label="Close">&times;</button>`;
  bar.classList.remove('hidden');
  bar.querySelector('button').onclick = () => bar.classList.add('hidden');
  clearTimeout(announceHide);
  announceHide = setTimeout(() => bar.classList.add('hidden'), 20000);
}
async function pollAnnouncement() {
  try { const j = await (await fetch('/api/announce', { cache: 'no-store' })).json(); if (j && j.announcement) showAnnouncement(j.announcement); } catch { /* try again later */ }
}
setInterval(pollAnnouncement, 30000);
setTimeout(pollAnnouncement, 2000);

// ------------------------------------------------------------------ friends (shared with MMO Arena)
let frTimer = 0, frBeat = 0;
const GAME_NAMES = { aim: 'Aim Arena', mmo: 'MMO Arena' };
function friendLine(f) {
  if (f.status === 'offline') return 'Offline';
  const what = f.status === 'match' ? 'In a match' : f.status === 'queue' ? 'Searching' : 'In the menu';
  return `${GAME_NAMES[f.game] || 'Online'} \u00b7 ${what}${f.detail ? ` \u00b7 ${f.detail}` : ''}`;
}
function drawFriends(j) {
  if (!j.enabled) { $('frlist').innerHTML = '<div class="empty">Friends are not switched on for this server yet.</div>'; $('frreq').innerHTML = ''; return; }
  $('frreq').innerHTML = j.requests && j.requests.length
    ? `<h3>Requests</h3>${j.requests.map((n) => `<div class="fr"><b>${esc(n)}</b><button data-op="accept" data-n="${esc(n)}">Accept</button><button data-op="decline" data-n="${esc(n)}">Decline</button></div>`).join('')}`
    : '';
  $('frlist').innerHTML = j.friends && j.friends.length
    ? j.friends.map((f) => `<div class="fr ${f.status === 'offline' ? 'off' : ''}"><span class="dot ${f.status}"></span><b>${esc(f.name)}<small>${esc(friendLine(f))}</small></b><button data-op="remove" data-n="${esc(f.name)}" title="Remove friend">&times;</button></div>`).join('')
    : '<div class="empty">No friends yet. Add someone by name.</div>';
}
async function loadFriends(op, name) {
  if (!token) { $('frlist').innerHTML = '<div class="empty">Sign in to use friends.</div>'; return; }
  try {
    const j = op
      ? await apiPost('/api/friends/op', { op, name })
      : await (await fetch('/api/friends', { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } })).json();
    if (op) $('frmsg').textContent = j.ok ? (j.note || 'Done.') : (j.error || 'That did not work.');
    else if (!j.ok && j.error) { $('frmsg').textContent = j.error; return; }
    drawFriends(j);
  } catch { $('frmsg').textContent = 'Could not reach the server.'; }
}
$('frbtn').onclick = () => {
  $('fr').classList.remove('hidden');
  $('frmsg').textContent = '';
  loadFriends();
  frTimer = setInterval(() => loadFriends(), 20000);
};
$('frclose').onclick = () => { $('fr').classList.add('hidden'); clearInterval(frTimer); };
$('fraddgo').onclick = async () => {
  const n = $('fradd').value.trim();
  if (!n) return;
  $('frmsg').textContent = 'Contacting the friends service...';
  await loadFriends('add', n);
  $('fradd').value = '';
};
$('fradd').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('fraddgo').click(); });
$('fr').addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('button[data-op]');
  if (!b) return;
  $('frmsg').textContent = 'Contacting the friends service...';
  loadFriends(b.dataset.op, b.dataset.n);
});
/** Show the Friends button when signed in and the server has shared friends on; keep "in the menu" fresh while here. */
async function checkFriends() {
  if (!token || !account) { $('frbtn').classList.add('hidden'); return; }
  try {
    const j = await (await fetch('/api/friends', { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } })).json();
    $('frbtn').classList.toggle('hidden', !(j && j.enabled));
  } catch { /* leave it as it was */ }
}
setInterval(() => {
  if (token && account && !playing && !searching && !$('frbtn').classList.contains('hidden')) apiPost('/api/presence', {}).catch(() => {});
}, 30000);
setTimeout(checkFriends, 1500);

$('adminbtn').onclick = () => { if (account && (account.owner || account.dev)) openDevPanel({ SPELLS, MAPS, ICON, token: () => token, tab: 'admin', tryMap, watch: (rid) => startSpectate(rid), powers: account.owner ? null : account.powers }); else location.href = '/admin'; };


// ---- profile editor
let peDraft = null;
function openProfEditor() {
  if (!account) return;
  peDraft = { title: '', icon: '', color: '', ns: '', ct: '', cc: '#ffd54a', ci: '', cn: '#ffffff', ...(account.prof || {}) };
  if (!HEX.test(peDraft.cc || '')) peDraft.cc = '#ffd54a';
  if (!HEX.test(peDraft.cn || '')) peDraft.cn = '#ffffff';
  renderProfEditor();
  $('pe').classList.remove('hidden');
}
function renderProfEditor() {
  const a = account, d = peDraft, owner = !!a.owner, grants = a.grants || [];
  const w = resolveProf(d, a, grants, owner);
  const box = $('pelist');
  box.innerHTML = '';
  $('peprev').innerHTML = pfHtml(w, a.username);
  const sect = (t) => { const h3 = document.createElement('h3'); h3.textContent = t; h3.style.margin = '14px 0 6px'; box.appendChild(h3); const g = document.createElement('div'); g.className = 'pegrid'; box.appendChild(g); return g; };
  const btn = (g, label, on, locked, hint, click, style) => {
    const b = document.createElement('button');
    b.className = (on ? 'on ' : '') + (locked ? 'locked' : '');
    b.innerHTML = `${label}${locked ? `<small>${esc(hint)}</small>` : ''}`;
    if (style) b.style.cssText = style;
    if (!locked) b.onclick = () => { click(); renderProfEditor(); };
    g.appendChild(b);
  };
  // title
  let g = sect('Title');
  btn(g, 'None', !d.title, false, '', () => { d.title = ''; });
  if (owner) btn(g, `<span style="color:${OWNER_TITLE.color}">${OWNER_TITLE.name}</span>`, d.title === 'owner', false, '', () => { d.title = 'owner'; });
  for (const x of grants) if (x.text) btn(g, `<span style="color:${esc(x.color)}">${esc(x.text)}</span><small>awarded</small>`, d.title === `g:${x.id}`, false, '', () => { d.title = `g:${x.id}`; });
  for (const t of PROF_TITLES) { const ok = owner || profMeets(t.req, a); btn(g, `<span style="color:${t.color}">${esc(t.name)}</span>`, d.title === t.id, !ok, profReqText(t.req), () => { d.title = t.id; }); }
  // icon
  g = sect('Icon');
  btn(g, 'None', !d.icon, false, '', () => { d.icon = ''; });
  for (const x of grants) if (x.icon) btn(g, `<span class="pfi">${esc(x.icon)}</span><small>awarded</small>`, d.icon === `g:${x.id}`, false, '', () => { d.icon = `g:${x.id}`; });
  for (const ic of PROF_ICONS) { const ok = owner || profMeets(ic.req, a); btn(g, `<span class="pfi">${ic.ch}</span>`, d.icon === ic.id, !ok, profReqText(ic.req), () => { d.icon = ic.id; }); }
  // name colour
  g = sect('Name colour');
  btn(g, 'Default', !d.color, false, '', () => { d.color = ''; });
  for (const c of PROF_COLORS) { const ok = owner || profMeets(c.req, a); btn(g, `<span style="color:${c.hex}">${c.name}</span>`, d.color === c.id, !ok, profReqText(c.req), () => { d.color = c.id; }); }
  // special style
  g = sect('Name style');
  btn(g, 'None', !d.ns, false, '', () => { d.ns = ''; });
  for (const x of PROF_STYLES) { const ok = owner || profMeets(x.req, a); btn(g, pfHtml({ ns: x.id, nc: d.color ? '' : '' }, x.name, '#ffffff'), d.ns === x.id, !ok, profReqText(x.req), () => { d.ns = x.id; }); }
  // owner: anything you like
  if (owner) {
    const h3 = document.createElement('h3'); h3.textContent = 'Owner: your own'; h3.style.margin = '16px 0 6px'; box.appendChild(h3);
    const card = document.createElement('div'); card.className = 'pecustom';
    card.innerHTML = `<div class="hint" style="margin:0 0 8px">Type anything. These only work for the owner account.</div>
      <div class="pecrow"><label>Title</label><input id="pect" maxlength="20" placeholder="e.g. Creator of Aim Arena"><input id="pecc" type="color" title="Title colour"><button id="pecuse1">Use</button></div>
      <div class="pecrow"><label>Icon</label><input id="peci" maxlength="8" placeholder="any emoji or letters"><button id="pecuse2">Use</button></div>
      <div class="pecrow"><label>Name colour</label><input id="pecn" type="color" title="Name colour"><button id="pecuse3">Use</button></div>`;
    box.appendChild(card);
    $('pect').value = d.ct || ''; $('pecc').value = d.cc; $('peci').value = d.ci || ''; $('pecn').value = d.cn;
    const live = () => { d.ct = $('pect').value; d.cc = $('pecc').value; d.ci = cleanProfIcon($('peci').value); d.cn = $('pecn').value; };
    for (const id of ['pect', 'pecc', 'peci', 'pecn']) $(id).oninput = () => { live(); $('peprev').innerHTML = pfHtml(resolveProf(d, a, grants, owner), a.username); };
    $('pecuse1').onclick = () => { live(); d.title = 'custom'; renderProfEditor(); };
    $('pecuse2').onclick = () => { live(); d.icon = 'custom'; renderProfEditor(); };
    $('pecuse3').onclick = () => { live(); d.color = 'custom'; renderProfEditor(); };
  }
}
$('pesave').onclick = async () => {
  const b = $('pesave'); b.disabled = true; $('pemsg').textContent = 'Saving...';
  try {
    const j = await apiPost('/api/profile', { prof: peDraft });
    if (!j.ok) { $('pemsg').textContent = j.error || 'Could not save.'; b.disabled = false; return; }
    account = j.profile; renderAcct(); renderProfile();
    $('pe').classList.add('hidden');
  } catch { $('pemsg').textContent = 'Could not reach the server.'; }
  b.disabled = false;
};
$('peclose').onclick = () => $('pe').classList.add('hidden');

$('profbtn').onclick = () => { renderProfile(); $('prof').classList.remove('hidden'); };
$('profclose').onclick = () => $('prof').classList.add('hidden');

let specShown = -2;
function specCycle(dir) {
  if (!latest) return;
  const alive = latest.p.filter((p) => p.a);
  if (!alive.length) return;
  const i = alive.findIndex((p) => p.id === specId);
  specId = alive[(i + dir + alive.length * 2) % alive.length].id;
}
let specCtl = null, specPaused = false;
const ctlSend = (act, extra = {}) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'devctl', act, ...extra })); };
$('spectake').onclick = () => { const p = latest && latest.p ? latest.p.find((q) => q.id === specId) : null; if (!p || !p.b) { toast('Follow a bot first, then press Take over.'); return; } ctlSend('takeover', { id: p.id }); };
$('specpause').onclick = () => ctlSend(specPaused ? 'resume' : 'pause');
$('specend').onclick = () => { if (confirm('End this match for everyone in it?')) ctlSend('end'); };
$('speckick').onclick = () => { const p = latest && latest.p ? latest.p.find((q) => q.id === specId) : null; if (!p || p.b) { toast('Follow a real player first, then press Kick.'); return; } if (confirm(`Remove ${p.n} from this match?`)) ctlSend('kick', { id: p.id }); };
// recorder (F9), clips window: ported from MMO Arena's cinematic tools
const cinema = new Cinema({
  canvas,
  audioStream: () => { const a = audio(); if (!a || !master) return null; if (!audio.dest) { audio.dest = a.createMediaStreamDestination(); master.connect(audio.dest); } return audio.dest.stream; },
  onChange: () => { $('specrec').textContent = cinema.recording ? `\u23fa ${cinema.recordTime}` : '\u23fa Record'; $('specrec').classList.toggle('on', cinema.recording); },
});
$('specrec').onclick = (e) => cinema.toggleRecording(e.shiftKey);
$('specclips').onclick = () => cinema.openWindow();
$('specnext').onclick = () => specCycle(1);
$('specprev').onclick = () => specCycle(-1);
$('specleave').onclick = () => leaveMatch();
// spectator camera + HUD options (same ideas as MMO Arena: follow / third person / free camera, three HUD levels)
const sp2 = { free: false, third: false, drag: false, x: 0, y: 8, z: 0, yaw: 0, pit: -0.4, speed: 12 };
let specHudLvl = 0;
function specHud(l) {
  specHudLvl = l;
  document.body.classList.toggle('spec-hud-1', l >= 1); document.body.classList.toggle('spec-hud-2', l >= 2);
  $('spechud').textContent = l === 0 ? '\u{1F441} HUD: full' : l === 1 ? '\u{1F441} HUD: names only' : '\u{1F441} HUD: hidden';
  $('specshow').classList.toggle('hidden', l < 2);
}
function specFree(on) {
  sp2.free = on; $('specfree').classList.toggle('on', on);
  if (on) { sp2.x = camera.position.x; sp2.y = camera.position.y + 2; sp2.z = camera.position.z; sp2.yaw = camera.rotation.y; sp2.pit = -0.3; }
  $('spechint').textContent = on ? 'WASD fly \u00b7 Space/Ctrl up/down \u00b7 Shift fast \u00b7 wheel speed \u00b7 drag to look \u00b7 F back to following' : 'Click or arrow keys to switch player \u00b7 F free cam \u00b7 V third person \u00b7 H HUD';
}
function specThird(on) { sp2.third = on; $('specthird').classList.toggle('on', on); }
$('spechud').onclick = () => specHud((specHudLvl + 1) % 3);
$('specshow').onclick = () => specHud(0);
$('specfree').onclick = () => specFree(!sp2.free);
$('specthird').onclick = () => specThird(!sp2.third);

function startSpectate(roomId) {
  if (String(roomId).startsWith('replay:')) return startReplay(String(roomId).slice(7));
  searching = false;
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  ws.onopen = () => {
    ws.send(JSON.stringify({ t: 'spectate', room: roomId, token: token || undefined }));
    clearInterval(pingTimer); pingTimer = setInterval(() => { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'ping', ts: performance.now() })); }, 2000);
  };
  ws.onmessage = wsHandler;
  ws.onclose = () => { versionAfterDrop(); if (playing) showMessage('Disconnected', 'The server connection was lost.'); };
}
// Replay player (staff, from the admin Replays tab): the saved snapshots go through the same path as a live spectated match.
async function startReplay(id) {
  searching = false;
  let j = null;
  try { const r = await fetch('/api/admin/replay?id=' + encodeURIComponent(id), { headers: { Authorization: 'Bearer ' + token } }); if (r.ok) j = await r.json(); } catch { j = null; }
  if (!j || !j.frames || !j.frames.length) { showMessage('Replay', 'Could not load that replay.'); return; }
  const m = j.meta, hz = m.hz || 10, n = j.frames.length;
  if (!MAPS[m.map]) { showMessage('Replay', `This match was played on ${LEGACY_NAMES[m.map] || m.map}, a map that is no longer in the game, so it cannot be shown.`); return; }
  replayOpen = true;
  wsHandler({ data: JSON.stringify({ t: 'welcome', spec: true, id: -1, team: 0, mode: m.mode, map: m.map, ranked: !!m.ranked, loadout: [], name: 'Replay' }) });
  let pos = 0, playingR = true, speed = 1, last = performance.now(), shown = -1;
  const bar = document.createElement('div');
  bar.style.cssText = 'position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:60;display:flex;gap:8px;align-items:center;background:#000a;color:#fff;padding:6px 10px;border-radius:8px;font:13px sans-serif';
  const pb = document.createElement('button'), sp = document.createElement('select'), sk = document.createElement('input'), tm = document.createElement('span'), lv = document.createElement('button');
  pb.textContent = 'Pause'; lv.textContent = 'Leave';
  for (const v of [0.25, 0.5, 1, 2, 4]) { const o = document.createElement('option'); o.value = String(v); o.textContent = v + 'x'; if (v === 1) o.selected = true; sp.appendChild(o); }
  sk.type = 'range'; sk.min = '0'; sk.max = String(n - 1); sk.value = '0'; sk.style.width = '240px';
  bar.append(pb, sp, sk, tm, lv); document.body.appendChild(bar);
  const show = (i) => { if (i === shown) return; shown = i; onSnapshot({ ...j.frames[i] }); sk.value = String(i); tm.textContent = `${Math.floor(i / hz / 60)}:${String(Math.floor(i / hz) % 60).padStart(2, '0')} / ${Math.floor((n - 1) / hz / 60)}:${String(Math.floor((n - 1) / hz) % 60).padStart(2, '0')}`; };
  pb.onclick = () => { if (!playingR && pos >= n - 1) pos = 0; playingR = !playingR; pb.textContent = playingR ? 'Pause' : 'Play'; };
  sp.onchange = () => { speed = Number(sp.value) || 1; };
  sk.oninput = () => { pos = Number(sk.value); show(Math.floor(pos)); };
  lv.onclick = () => leaveMatch();
  show(0);
  setInterval(() => {
    const now = performance.now(), dt = (now - last) / 1000; last = now;
    if (!playingR) return;
    pos = Math.min(n - 1, pos + dt * hz * speed);
    show(Math.floor(pos));
    if (pos >= n - 1) { playingR = false; pb.textContent = 'Play'; }
  }, 33);
}
async function loadGames() {
  const box = $('gamelist');
  let games = [];
  try { games = (await (await fetch('/api/games', { cache: 'no-store', headers: token ? { Authorization: 'Bearer ' + token } : {} })).json()).games || []; } catch { box.innerHTML = '<div class="empty">Could not load games.</div>'; return; }
  if (!games.length) { box.innerHTML = '<div class="empty">No live games right now. Games with real players show up here.</div>'; return; }
  box.innerHTML = '';
  for (const g of games) {
    const d = document.createElement('div');
    d.className = 'g';
    const mode = g.mode === 'ffa' ? 'Free for all' : `${g.mode}v${g.mode}`;
    const score = g.mode === 'ffa' ? '' : ` &middot; ${g.sc[0]}-${g.sc[1]}`;
    d.innerHTML = `<div class="tx"><b>${esc(g.mapName)}</b>${g.priv ? ' &middot; PRIVATE' : ''} &middot; ${mode}${g.ranked ? ' &middot; RANKED' : ''}${score}<small>${esc(g.humans.join(', '))} &middot; ${g.watching} watching</small></div><button>WATCH</button>`;
    d.querySelector('button').onclick = () => startSpectate(g.id);
    box.appendChild(d);
  }
}
let gamesTimer = 0;
$('watchbtn').onclick = () => { $('games').classList.remove('hidden'); loadGames(); gamesTimer = setInterval(loadGames, 4000); };
const closeGames = () => { $('games').classList.add('hidden'); clearInterval(gamesTimer); };
$('gamesclose').onclick = closeGames;
$('gamesrefresh').onclick = loadGames;

function showMessage(title, sub) {
  playing = false;
  if (document.pointerLockElement) document.exitPointerLock();
  $('msgt').textContent = title;
  $('msgs').textContent = sub;
  $('msg').classList.remove('hidden');
  $('pause').classList.add('hidden');
  $('search').classList.add('hidden');
  $('pickover').classList.add('hidden');
}

function onSnapshot(d) {
  const now = performance.now();
  d.byId = {};
  for (const p of d.p) d.byId[p.id] = p;
  d.pl = d.p;
  if (d.dc && d.dc.length) { // decoys are drawn like players but are not in the roster
    const extra = d.dc.map((x) => (d.byId[x.id] = { ...x, a: 1, hp: 100, mh: 100, sf: 0, sh: 0, n: '', k: 0, d: 0, b: 1, dcy: 1 }));
    d.pl = d.p.concat(extra);
  }
  snaps.push({ t: now, d });
  if (snaps.length > 110) snaps.shift(); // ~3.5 s of history for the kill-cam
  latest = d; snapAt = now;
  gateSnap = d.gt === undefined ? -1 : d.gt; gateSnapAt = now;
  if (!!d.pz !== specPaused) { specPaused = !!d.pz; $('pausedbar').classList.toggle('hidden', !specPaused); $('specpause').textContent = specPaused ? 'Resume' : 'Pause'; }
  phase = phaseOverride || d.ph; phaseT = d.pt;

  const mp = d.byId[myId];
  if (d.me && d.me.lo && d.me.lo.join() !== meLoadout.join()) { meLoadout = d.me.lo; buildSpellHud(); }
  if (d.me && d.me.md && d.me.md !== meModel) { meModel = d.me.md; me.speed = (MODELS[meModel] || MODELS[DEFAULT_MODEL]).speed; }
  if (mp) {
    meAlive = !!mp.a && !deadOverride; meHp = mp.hp; meMax = mp.mh || 100; meSf = mp.sf || 0; meBf = mp.bf || 0;
    if (!yawInit) { yawInit = true; yaw = mp.yaw; pitch = 0; } // face the way the server spawned us
  }
  meRespawn = d.me ? d.me.rs || 0 : 0;
  syncZones(d.zn || []);

  if (d.me) {
    const px = me.x, py = me.y, pz = me.z;
    Object.assign(me, toState(d.me.st));
    meCd = d.me.cd; cdAt = now;
    if (performance.now() > armHold) meArmed = d.me.ar === undefined ? -1 : d.me.ar;
    pending = pending.filter((i) => i.seq > d.me.ack);
    if (d.me.am !== undefined) meAmmo = Math.max(0, d.me.am - pending.filter((i) => i.shoot && !i.sk).length);
    if (meAlive && phase !== 'countdown') for (const i of pending) stepPlayer(me, i, DT);
    const ox = px - me.x, oy = py - me.y, oz = pz - me.z;
    if (Math.hypot(ox, oy, oz) < 3) { errOff.x += ox; errOff.y += oy; errOff.z += oz; }
    else { errOff.x = errOff.y = errOff.z = 0; }
  }
  for (const ev of d.ev) {
    if (ev.k === 'kill' && ev.a === myId && ev.v !== myId && d.byId[ev.v] && d.byId[ev.v].tm !== myTeam) gainT = performance.now();
    handleEvent(ev, d);
  }
  updateRoster(d);
  updatePickWindow();
}

function nameOf(id) { const p = latest && latest.byId[id]; return p ? p.n : '?'; }

const shotAt = new Map(); // player id -> when they last fired (the soldier's gun arm kicks with it)
const castAt = new Map(); // player id -> { t, s }: the skill they last used (the cast bar on their name plate)
const hurtAt = new Map(); // player id -> { t, from, side } of the last hit on them (the body flinches away from the shot)
function handleEvent(ev, d) {
  gateSfx(ev, csfx); // the dev's sound for this effect plays and the built-in beeps of this event stay quiet
  const cam = camera.position;
  if (ev.k === 'shot') {
    shotAt.set(ev.id, performance.now() / 1000);
    if (ev.id === myId) return;
    const shooter = d.byId[ev.id];
    if (ev.sk && (ev.sk === 'shockwave' || ev.sk === 'polymorph' || ev.sk === 'grapple')) return; // those draw their own beam
    if (ev.sk) { skillTrail(ev.sk, ev.ox, ev.oy - 0.25, ev.oz, ev.ex, ev.ey, ev.ez, false); return; }
    addTracer([ev.ox, ev.oy - 0.25, ev.oz], [ev.ex, ev.ey, ev.ez], ev.oc ? 0xffd24a : ev.bd ? 0xb36bff : shooter ? colorOf(shooter.tm) : 0xffffff, ev.bd || ev.oc ? 0.25 : 0.1, ev.bd || ev.oc ? 0.03 : 0.012);
    const dist = Math.hypot(ev.ox - cam.x, ev.oz - cam.z);
    const vol = 0.04 * clamp(1 - dist / 60, 0, 1);
    if (vol > 0.002) SFX.shot(vol / 0.04 * 0.5);
  } else if (ev.k === 'hit') {
    if (ev.tg === 'sh') { const vp1 = d.byId[ev.v], ap1 = d.byId[ev.a]; if (vp1) { const ang = ap1 ? Math.atan2(ap1.z - vp1.z, ap1.x - vp1.x) : 0; skillTarget('shieldhit', vp1.x, vp1.y, vp1.z, cam, ang); const en = ents.get(ev.v); if (en) { en.shHitT = performance.now() / 1000; en.shHitA = ang; } if (Math.hypot(vp1.x - cam.x, vp1.z - cam.z) < 30) beep(1300, 0.05, 'triangle', 0.02, -400); } }
    { // the victim's body flinches: thrown back from a shot in the front, pitched forward from one behind, twisted to the side it came from
      const vp0 = d.byId[ev.v], ap0 = d.byId[ev.a];
      if (vp0) {
        let from = 1, side = 0;
        if (ap0 && ap0 !== vp0) { const dx = ap0.x - vp0.x, dz = ap0.z - vp0.z, l = Math.hypot(dx, dz) || 1, fx = -Math.sin(vp0.yaw), fz = -Math.cos(vp0.yaw); from = (dx * fx + dz * fz) / l; side = (dx * -fz + dz * fx) / l; }
        hurtAt.set(ev.v, { t: performance.now() / 1000, from: Math.max(-1, Math.min(1, from * 1.6)), side });
      }
    }
    if (ev.a === myId) {
      const h = $('hitm');
      h.classList.toggle('head', !!ev.head);
      h.classList.add('on');
      setTimeout(() => h.classList.remove('on'), 90);
      rs.hits++; if (ev.head) rs.heads++;
      hitSound(ev.tg, !!ev.head);
      const vp = d.byId[ev.v];
      if (vp) addFloater(vp.x, vp.y + (ev.head ? 1.9 : 1.4), vp.z, ev.dmg, !!ev.head);
    }
    if (ev.v === myId) {
      const f = $('flash');
      f.classList.add('on');
      setTimeout(() => f.classList.remove('on'), 60);
      if (ev.tg === 'oc') SFX.hurtOver(); else SFX.hurt();
      const at = d.byId[ev.a];
      if (at && at.id !== myId) showDamageDir(at.x, at.z);
    }
  } else if (ev.k === 'kill') {
    const row = document.createElement('div');
    const a = d.byId[ev.a], v = d.byId[ev.v];
    const col = (p) => (!p ? '#fff' : inFfa ? (p.id === myId ? '#6fa3ff' : cssOf(p.tm)) : p.tm === 0 ? '#6fa3ff' : '#ff7a62');
    row.innerHTML = `<span style="color:${col(a)}">${a && a.pf && a.pf[0] ? esc(a.pf[0]) + ' ' : ''}${esc(nameOf(ev.a))}</span> ${ev.head ? '&#127919;' : '&#10140;'} <span style="color:${col(v)}">${v && v.pf && v.pf[0] ? esc(v.pf[0]) + ' ' : ''}${esc(nameOf(ev.v))}</span>`;
    $('killfeed').appendChild(row);
    setTimeout(() => row.remove(), 5000);
    if (ev.a === myId) { SFX.kill(); rs.kills++; }
    if (v && a && ev.a !== ev.v) killFx(a.b ? 0 : decodeLook(a.md, a.lk).fx, ev.x ?? v.x, ev.y ?? v.y, ev.z ?? v.z, colorOf(a.tm));
    if (ev.v === myId && ev.a !== myId) startKillCam(ev.a);
  } else if (ev.k === 'spell') {
    castAt.set(ev.id, { t: performance.now() / 1000, s: ev.s });
    skillSpell(ev, ev.id === myId, cam);
    if (ev.s === 'firepool') firePoolLanded(ev.tx, ev.tz, ev.r);
    if (ev.s === 'shockwave') { SFX.whoosh(250, 0.07); beep(110, 0.2, 'sine', 0.08, -50); }
    else if (ev.s === 'heal') { if (!csfx('heal')) beep(520, 0.25, 'sine', 0.06, 400); }
    else if (ev.s === 'shield') { if (!csfx('shield')) beep(700, 0.2, 'triangle', 0.05, -300); }
    else if (ev.s === 'dash') { if (!csfx('dash')) beep(250, 0.15, 'sawtooth', 0.04, 400); }
    else if (ev.s === 'nova') { beep(180, 0.3, 'triangle', 0.07, 500); beep(1800, 0.12, 'sine', 0.03, -900); }
    else if (ev.s === 'firepool') { beep(120, 0.35, 'sawtooth', 0.07, 200); }
    else if (ev.s === 'bind') { beep(420, 0.1, 'triangle', 0.05, 200); }
    else if (ev.s === 'pushback') { beep(100, 0.3, 'sawtooth', 0.08, -40); }
    else if (ev.s === 'blink') { beep(900, 0.12, 'sine', 0.05, -500); }
    else if (ev.s === 'grapple') { beep(220, 0.18, 'square', 0.05, 300); }
    else if (ev.s === 'smoke') { beep(150, 0.25, 'triangle', 0.05, -60); }
    else if (ev.s === 'decoy') { beep(500, 0.1, 'triangle', 0.04, 150); }
    else if (ev.s === 'slowtrap') { SFX.trapPlace(); }
    else if (ev.s === 'gravity') { SFX.gravity(); }
    else if (ev.s === 'overcharge') { SFX.overcharge(); }
    else if (ev.s === 'polymorph') { beep(700, 0.25, 'triangle', 0.07, -400); }
    else if (ev.s === 'barbed') { beep(200, 0.2, 'sawtooth', 0.05, -80); }
  } else if (ev.k === 'trapped') {
    skillTarget('trapped', ev.x, 0, ev.z, cam); SFX.trap();
  } else if (ev.k === 'marked') {
    const v = d.byId[ev.v]; if (v) { skillTarget('marked', v.x, v.y, v.z, cam); SFX.mark(); }
  } else if (ev.k === 'poly') {
    const v = d.byId[ev.v]; if (v) { skillTarget('poly', v.x, v.y, v.z, cam); SFX.poly(); }
  } else if (ev.k === 'decoypop') {
    skillTarget('decoypop', ev.x, ev.y, ev.z, cam);
    beep(700, 0.1, 'square', 0.05, -400);
  } else if (ev.k === 'pushed') {
    const v = d.byId[ev.v];
    if (v) { skillTarget('pushed', v.x, v.y, v.z, cam); beep(120, 0.2, 'square', 0.06, -50); }
  } else if (ev.k === 'bound') {
    const v = d.byId[ev.v];
    if (v) { skillTarget('bound', v.x, v.y, v.z, cam); beep(150, 0.25, 'square', 0.06, -60); }
  } else if (ev.k === 'respawn') {
    const v = d.byId[ev.v];
    if (v) ring(v.x, v.y, v.z, 0xffffff, 1.8, 0.5, true);
    if (ev.v === myId && v) { yaw = v.yaw; pitch = 0; errOff.x = errOff.y = errOff.z = 0; }
  }
}

let rosterHtml = '';
function updateRoster(d) {
  const pct = (p) => Math.min(100, Math.round((p.hp / (p.mh || 100)) * 100));
  let html;
  if (inFfa) {
    // leaderboard: most kills first
    const list = [...d.p].sort((a, b) => b.k - a.k || a.d - b.d);
    html = list.map((p) => `<div class="r ${p.a ? '' : 'dead'}"><span class="nm" style="color:${p.id === myId ? '#6fa3ff' : cssOf(p.tm)}">${p.pf ? `<span class="pfi">${esc(p.pf[0] || '')}</span>` : ''}${esc(p.n)}${p.id === myId ? ' (you)' : p.b ? ' &#9881;' : ''}</span>` +
      `<b class="kc">${p.k}</b></div>`).join('');
    const top = list[0], second = list.find((p) => p.id !== myId);
    const mine = spec ? list[0] : d.byId[myId];
    $('scB').textContent = mine ? mine.k : 0;
    $('scR').textContent = (top && top.id !== myId ? top : second || top) ? (top && top.id !== myId ? top : second || top).k : 0;
    $('rd').textContent = `FREE FOR ALL · FIRST TO ${d.kt}`;
  } else {
    const mine = d.p.filter((p) => p.tm === myTeam), theirs = d.p.filter((p) => p.tm !== myTeam);
    const row = (p) => `<div class="r ${p.a ? '' : 'dead'}"><span class="nm" style="color:${p.tm === 0 ? '#6fa3ff' : '#ff7a62'}">${p.pf ? `<span class="pfi">${esc(p.pf[0] || '')}</span>` : ''}${esc(p.n)}${p.id === myId ? ' (you)' : p.b ? ' &#9881;' : ''}</span>` +
      `<span class="bar"><i style="width:${pct(p)}%;background:${p.tm === myTeam ? '#4ade80' : '#ff5436'}"></i></span></div>`;
    html = mine.map(row).join('') + '<hr>' + theirs.map(row).join('');
    $('scB').textContent = d.sc[0];
    $('scR').textContent = d.sc[1];
    $('rd').textContent = `ROUND ${d.rd} · FIRST TO ${d.wr || 3}`;
  }
  if (html !== rosterHtml) { rosterHtml = html; $('roster').innerHTML = html; }
}

// ------------------------------------------------------------------ input
const held = (act) => !!keys[binds[act]] || (!!alt[act] && !!keys[alt[act]]);
/** A key / mouse button / wheel notch went down: cast skills, queue a shot (semi-auto: one press = one shot). */
function pressCode(code) {
  keys[code] = true;
  if (isBind(code, 'skill1')) castQ = true;
  if (isBind(code, 'skill2')) castE = true;
  if (isBind(code, 'skill3')) castR = true;
  if (isBind(code, 'shoot')) shootBuf = 0.14; // short buffer so fast clicks are not lost
}
// F2: the dev + admin tools window anywhere (menu, match, watching); Shift+F2 switches tab; owners only
let devTab = 'dev';
window.addEventListener('keydown', (e) => {
  if (e.code !== 'F2') return;
  e.preventDefault();
  if (!(account && (account.owner || account.dev))) return;
  const open = document.getElementById('devp');
  if (open) { open.remove(); if (e.shiftKey) { devTab = devTab === 'dev' ? 'admin' : 'dev'; openDevPanel({ SPELLS, MAPS, ICON, token: () => token, tab: devTab, tryMap, watch: (rid) => startSpectate(rid), powers: account.owner ? null : account.powers }); } return; }
  if (document.pointerLockElement) document.exitPointerLock(); // free the mouse so the panel can be clicked
  if (e.shiftKey) devTab = devTab === 'dev' ? 'admin' : 'dev';
  openDevPanel({ SPELLS, MAPS, ICON, token: () => token, tab: devTab, tryMap, watch: (rid) => startSpectate(rid), powers: account.owner ? null : account.powers });
});
window.addEventListener('keydown', (e) => {
  if (!playing || listening) return;
  if (e.code === 'Tab') e.preventDefault();
  if (e.repeat) return;
  if (spec) {
    if (e.code === 'F9') { e.preventDefault(); cinema.toggleRecording(e.shiftKey); return; }
    if (e.code === 'KeyH') { specHud((specHudLvl + 1) % 3); return; }
    if (e.code === 'KeyF') { specFree(!sp2.free); return; }
    if (e.code === 'KeyV') { specThird(!sp2.third); return; }
    if (sp2.free) { keys[e.code] = true; if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault(); return; }
    if (e.code === 'ArrowRight' || e.code === 'KeyD') specCycle(1); else if (e.code === 'ArrowLeft' || e.code === 'KeyA') specCycle(-1); return;
  }
  if (locked || !isBind(e.code, 'shoot')) pressCode(e.code);
  if (e.code === 'Space' || isBind(e.code, 'jump') || e.code.startsWith('Arrow')) e.preventDefault();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; shootBuf = 0; });
// the character in the menu: drag to turn it, wheel to move closer or further away
// camera framing presets for the Look window (Body / Head / Weapon), like MMO's toolbar
const FRAMES = { body: { d: 7.2, cy: 1.7, ly: 1.1 }, head: { d: 3.0, cy: 1.75, ly: 1.62 }, weapon: { d: 3.6, cy: 1.35, ly: 1.15 } };
let showFrame = 'body';
const showFr = { d: 7.2, cy: 1.7, ly: 1.1 };
const showDrag = { on: false, yaw: 0, idle: 99, last: 0, lastSpin: 0, zoom: 0, x: 0 };
canvas.addEventListener('pointerdown', (e) => { if (playing || e.button !== 0) return; showDrag.on = true; showDrag.x = e.clientX; try { canvas.setPointerCapture(e.pointerId); } catch { /* fine */ } canvas.style.cursor = 'grabbing'; });
canvas.addEventListener('pointermove', (e) => { if (!showDrag.on) return; showDrag.yaw += (e.clientX - showDrag.x) * 0.012; showDrag.x = e.clientX; });
const endShowDrag = () => { showDrag.on = false; canvas.style.cursor = ''; };
canvas.addEventListener('pointerup', endShowDrag); canvas.addEventListener('pointercancel', endShowDrag);
canvas.addEventListener('wheel', (e) => { if (playing) return; showDrag.zoom = Math.max(-3.5, Math.min(2.5, showDrag.zoom + Math.sign(e.deltaY) * 0.4)); }, { passive: true });
canvas.addEventListener('mousedown', (e) => {
  if (!playing || listening) return;
  e.preventDefault();
  if (spec) { if (sp2.free) { sp2.drag = true; return; } specCycle(e.button === 2 ? -1 : 1); return; }
  if (!locked) { lockPointer(); return; }
  pressCode(`Mouse${e.button}`);
});
window.addEventListener('mousemove', (e) => { if (spec && sp2.free && sp2.drag) { sp2.yaw -= e.movementX * 0.003; sp2.pit = Math.max(-1.5, Math.min(1.5, sp2.pit - e.movementY * 0.003)); } });
window.addEventListener('wheel', (e) => { if (spec && sp2.free) sp2.speed = Math.max(2, Math.min(60, sp2.speed * (e.deltaY < 0 ? 1.15 : 0.87))); }, { passive: true });
window.addEventListener('mouseup', (e) => { sp2.drag = false; keys[`Mouse${e.button}`] = false; if (e.button > 2 && locked) e.preventDefault(); });
window.addEventListener('auxclick', (e) => { if (locked) e.preventDefault(); });
// Mouse wheel binds: each notch is a quick press and release.
window.addEventListener('wheel', (e) => {
  if (!playing || !locked || listening || !e.deltaY) return;
  e.preventDefault();
  const code = e.deltaY < 0 ? 'WheelUp' : 'WheelDown';
  pressCode(code);
  setTimeout(() => { keys[code] = false; }, 90);
}, { passive: false });
window.addEventListener('contextmenu', (e) => e.preventDefault());
// Raw (unaccelerated) mouse where the browser supports it, plain pointer lock otherwise.
function lockPointer() {
  try {
    const r = canvas.requestPointerLock({ unadjustedMovement: true });
    if (r && r.catch) r.catch(() => canvas.requestPointerLock());
  } catch { canvas.requestPointerLock(); }
}
let ignoreMoves = 0;
window.addEventListener('mousemove', (e) => {
  if (!locked || !playing) return;
  if (ignoreMoves > 0) { ignoreMoves--; return; } // first events after locking can carry a bogus jump
  if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return; // browser glitch spike, not a real flick
  const s = 0.0022 * cfg.sens;
  yaw -= e.movementX * s;
  pitch = clamp(pitch - e.movementY * s, -1.5, 1.5);
});
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === canvas;
  if (locked) ignoreMoves = 3;
  if (!locked) shootBuf = 0;
  $('pause').classList.toggle('hidden', locked || !playing || pickOpen || !$('binds').classList.contains('hidden') || !$('xh').classList.contains('hidden'));
});

function startGame(queue) {
  if (queue === 'ranked' && isFfaMode()) return;
  if (queue === 'range') cfg.mode = cfg.mode; // (the range ignores the chosen mode and map)
  if (queue === 'ranked' && !account) { openAuth('login'); return; }
  if (cfg.loadout.length !== SLOT_COUNT) return;
  cfg.name = ($('name').value || 'Player').trim().slice(0, 14) || 'Player';
  for (const k of ['name', 'mode', 'sens', 'quality', 'map', 'ffaMap', 'team']) store.set(k, cfg[k]);
  store.set('loadout3', cfg.loadout);
  audio();
  if (queue === 'ranked') { searching = true; $('search').classList.remove('hidden'); $('searchtime').textContent = '0s'; }
  else { $('menu').classList.add('hidden'); lockPointer(); }
  connect(queue);
}
$('quick').onclick = () => startGame('quick');
$('ranked').onclick = () => startGame('ranked');

// ------------------------------------------------------------------ practice: aim range + custom match settings
const DEFAULT_CUSTOM = { mode: 2, map: DEFAULT_MAP, bots: 'normal', rounds: 3, time: 90, ffaTime: 300, kills: 20, skills: true, hs: false, inf: false };
const cust = { ...DEFAULT_CUSTOM };
{
  const s = store.get('custom', {});
  if (s && typeof s === 'object') {
    if (s.mode === 3 || s.mode === 'ffa') cust.mode = s.mode;
    if (['easy', 'normal', 'hard', 'insane'].includes(s.bots)) cust.bots = s.bots;
    for (const [k, lo, hi] of [['rounds', 1, 7], ['time', 30, 600], ['ffaTime', 60, 900], ['kills', 3, 60]]) if (Number.isFinite(s[k])) cust[k] = clamp(Math.round(s[k]), lo, hi);
    for (const k of ['skills', 'hs', 'inf']) if (typeof s[k] === 'boolean') cust[k] = s[k];
    if (typeof s.map === 'string') cust.map = s.map;
  }
  if (!(cust.mode === 'ffa' ? FFA_MAP_IDS : TEAM_MAP_IDS).includes(cust.map)) cust.map = cust.mode === 'ffa' ? FFA_MAP_IDS[0] : DEFAULT_MAP;
}
function renderPracList() {
  const box = $('praclist'); box.innerHTML = '';
  const save = () => store.set('custom', cust);
  const row = (label, control) => { const r = document.createElement('div'); r.className = 'bindrow'; const l = document.createElement('span'); l.textContent = label; r.append(l, control); box.appendChild(r); };
  const seg = (opts, key, after) => {
    const d = document.createElement('div'); d.className = 'seg';
    for (const [v, text] of opts) { const b = document.createElement('button'); b.textContent = text; b.className = cust[key] === v ? 'on' : ''; b.onclick = () => { cust[key] = v; if (after) after(); save(); renderPracList(); }; d.appendChild(b); }
    return d;
  };
  const ffa = cust.mode === 'ffa';
  row('Mode', seg([[2, '2 v 2'], [3, '3 v 3'], ['ffa', 'Free-for-all']], 'mode', () => { cust.map = (cust.mode === 'ffa' ? FFA_MAP_IDS : TEAM_MAP_IDS).includes(cust.map) ? cust.map : (cust.mode === 'ffa' ? FFA_MAP_IDS[0] : DEFAULT_MAP); }));
  const sel = document.createElement('select');
  for (const id of ffa ? FFA_MAP_IDS : TEAM_MAP_IDS) { const o = document.createElement('option'); o.value = id; o.textContent = MAPS[id].name; if (id === cust.map) o.selected = true; sel.appendChild(o); }
  sel.onchange = () => { cust.map = sel.value; save(); };
  row('Map', sel);
  row('Bots', seg([['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard'], ['insane', 'Insane']], 'bots'));
  if (ffa) {
    row('Kills to win', seg([[10, '10'], [20, '20'], [30, '30'], [50, '50']], 'kills'));
    row('Match length', seg([[180, '3 min'], [300, '5 min'], [600, '10 min']], 'ffaTime'));
  } else {
    row('Rounds to win', seg([[1, '1'], [2, '2'], [3, '3'], [5, '5']], 'rounds'));
    row('Round length', seg([[45, '45s'], [90, '90s'], [120, '2 min'], [180, '3 min']], 'time'));
  }
  row('Skills', seg([[true, 'On'], [false, 'Off']], 'skills'));
  row('Headshots only', seg([[false, 'Off'], [true, 'On']], 'hs'));
  row('Ammo', seg([[false, 'Normal'], [true, 'Infinite']], 'inf'));
}
/** Dev panel "Save & try it": a practice match with bots on that map, as the map editor in MMO does. */
function tryMap(id) {
  if (!MAPS[id]) return;
  cust.mode = FFA_MAP_IDS.includes(id) ? 'ffa' : 2; cust.map = id; store.set('custom', cust);
  startGame('custom');
}
$('rangebtn').onclick = () => { renderPracList(); $('prac').classList.remove('hidden'); };
$('pracclose').onclick = () => $('prac').classList.add('hidden');
$('pracrange').onclick = () => { $('prac').classList.add('hidden'); startGame('range'); };
$('pracstart').onclick = () => { $('prac').classList.add('hidden'); startGame('custom'); };
$('searchcancel').onclick = () => { try { ws.send(JSON.stringify({ t: 'cancel' })); } catch { /* ignore */ } leaveMatch(); };
$('resume').onclick = () => { lockPointer(); $('pause').classList.add('hidden'); };
$('leave').onclick = () => leaveMatch();
async function goToGames(ask, text = 'Leave this match and go back to the game selection?') {
  if (ask && !confirm(text)) return;
  let q = '';
  try {
    const exe = sessionStorage.getItem('arena-exe') === '1';
    if (token) { const r = await apiPost('/api/sso/start'); if (r.ok) q = '?sso=' + encodeURIComponent(r.ticket) + (exe ? '&exe=1' : ''); }
    if (!q && exe) q = '?exe=1';
  } catch { /* go without signing in */ }
  location.href = 'https://mmoarena.onrender.com/launcher.html' + q;
}
$('gamesbtn2').onclick = () => goToGames(true);
$('gamesmenubtn').onclick = () => goToGames(false);
$('suggestbtn').onclick = async () => {
  const text = prompt('Your suggestion for Aim Arena (up to 300 characters):'); if (!text || text.trim().length < 5) return;
  try { const r = await (await fetch('/api/suggest', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify({ text }) })).json(); toast(r.ok ? 'Thanks! The suggestion was sent.' : (r.error || 'Could not send it.')); } catch { toast('Could not send it.'); }
};
// Esc in the main menu: close an open page first, then open the Menu card (Esc again closes it)
{
  const mm = $('mmenu');
  const closeMenu = () => mm.classList.add('hidden');
  const acts = {
    resume: () => {},
    look: () => openSub('lookview'), skills: () => openSub('skillview'), opts: () => openSub('optview'),
    binds: () => openBinds(), hud: () => $('hudlbtn').click(), help: () => $('helplink').click(),
    patch: () => $('patchbtn').click(), prof: () => $('profbtn').click(), friends: () => $('frbtn').click(), daily: () => $('dailybtn').click(),
    games: () => goToGames(false), out: () => { const b = $('logoutbtn'); if (b) b.click(); },
  };
  for (const b of mm.querySelectorAll('[data-mm]')) b.onclick = () => { closeMenu(); acts[b.dataset.mm](); };
  mm.addEventListener('mousedown', (e) => { if (e.target === mm) closeMenu(); });
  addEventListener('keydown', (e) => {
    if (e.code !== 'Escape' || playing || listening) return;
    if (document.body.classList.contains('tour-open') || document.querySelector('.tour-help, .modal:not(.hidden), #devp, #hl-bar')) return;
    if (!mm.classList.contains('hidden')) { closeMenu(); return; }
    if ($('side').classList.contains('looking')) { closeSub(); return; }
    $('mm-friends').classList.toggle('hidden', $('frbtn').classList.contains('hidden'));
    $('mm-out').classList.toggle('hidden', !account);
    mm.classList.remove('hidden');
  });
}
function openReport() {
  const list = latest ? latest.p.filter((p) => !p.b && p.id !== myId) : [];
  if (!list.length) { toast('There is nobody else to report in this match.'); return; }
  $('repwho').innerHTML = list.map((p) => `<option value="${p.id}">${esc(p.n)}</option>`).join('');
  $('report').classList.remove('hidden');
}
$('hudbtn2').onclick = () => $('hudlbtn').click();
$('reportbtn').onclick = openReport;
$('endreport').onclick = openReport;
$('repclose').onclick = () => $('report').classList.add('hidden');
$('repsend').onclick = () => {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'report', id: Number($('repwho').value), reason: $('repwhy').value }));
  $('report').classList.add('hidden');
};
$('endleave').onclick = () => leaveMatch();
$('playagain').onclick = () => {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'rematch' }));
  $('playagain').disabled = true; $('playagain').textContent = 'READY';
  lockPointer(); // the click is the user gesture the browser needs, so the next match starts with no menu in the way
};

// ------------------------------------------------------------------ 15 second pick window after a match
let pickOpen = false;
const pickSt = { loadout: [...cfg.loadout] };
let lastSentPick = '';
function sendPick() {
  if (pickSt.loadout.length !== SLOT_COUNT) return;
  const key = JSON.stringify(pickSt.loadout);
  if (key === lastSentPick) return;
  lastSentPick = key;
  cfg.loadout = [...pickSt.loadout];
  store.set('loadout3', cfg.loadout);
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'pick', loadout: pickSt.loadout }));
}
function renderPickOverlay() {
  renderPicker({ slots: 'pslots', spells: 'pspellpick' }, pickSt, () => { renderPickOverlay(); sendPick(); });
}
function updatePickWindow() {
  const want = phase === 'matchEnd' && !spec;
  if (want && !pickOpen) {
    pickOpen = true;
    pickSt.loadout = [...meLoadout]; pickSt.holes = [];
    lastSentPick = JSON.stringify(pickSt.loadout);
    if (document.pointerLockElement) document.exitPointerLock();
    $('pause').classList.add('hidden');
    $('ratingline').textContent = ranked ? (ratingMsg ? `RANKED  ${ratingMsg}` : 'RANKED  updating your rating...') : '';
    renderPickOverlay();
    $('playagain').disabled = false; $('playagain').textContent = 'PLAY AGAIN'; $('rvnote').textContent = '';
    $('pickover').classList.remove('hidden');
  } else if (!want && pickOpen) {
    pickOpen = false;
    ratingMsg = '';
    $('xpline').textContent = '';
    $('pickover').classList.add('hidden');
    if (!locked) { $('pausetitle').textContent = 'NEXT MATCH'; $('pausesub').textContent = 'Click to take control.'; $('pause').classList.remove('hidden'); }
  }
}


// ------------------------------------------------------------------ scoreboard (hold Tab) and match recap
let sbHeld = false;
function sbRows(list, myIdv) {
  return list.map((q) => `<tr class="${q.id === myIdv ? 'me' : ''} ${q.a ? '' : 'dead'}"><td>${pfHtml(q.pf, q.n)}${q.b ? '<span class="bot">BOT</span>' : ''}</td><td>${q.k}</td><td>${q.d}</td><td>${q.k + q.d ? (q.k / Math.max(1, q.d)).toFixed(2) : '0.00'}</td></tr>`).join('');
}
function renderScoreboard(rt) {
  const box = $('sb');
  if (!sbHeld || !playing || !latest) { box.classList.add('hidden'); return; }
  const ps = [...latest.p].sort((a, b) => b.k - a.k || a.d - b.d);
  const head = '<tr><th>Player</th><th>K</th><th>D</th><th>K/D</th></tr>';
  let body;
  if (inFfa) body = `<div class="sbteams one"><div class="sbt tf"><h4>FREE FOR ALL \u00b7 first to ${latest.kt || 20} kills</h4><table>${head}${sbRows(ps, myId)}</table></div></div>`;
  else {
    const mine = myTeam, other = 1 - myTeam;
    const col = (tm, label) => `<div class="sbt t${tm}"><h4>${label} \u00b7 ${latest.sc ? latest.sc[tm] : 0}</h4><table>${head}${sbRows(ps.filter((q) => q.tm === tm), myId)}</table></div>`;
    body = `<div class="sbteams">${col(mine, tm2name(mine) + ' (YOU)')}${col(other, tm2name(other))}</div>`;
  }
  const t = `${Math.floor(rt / 60)}:${String(Math.floor(rt % 60)).padStart(2, '0')}`;
  const info = inFfa ? t : `Round ${latest.rd} \u00b7 ${t}`;
  const html = `<div class="sbhead"><span>SCOREBOARD</span><small>${esc(MAPS[worldMapId] ? MAPS[worldMapId].name : '')} \u00b7 ${info}</small></div>${body}`;
  if (box._h !== html) { box.innerHTML = html; box._h = html; }
  box.classList.remove('hidden');
}
const tm2name = (t) => (t === 0 ? 'BLUE' : 'RED');
window.addEventListener('keydown', (e) => { if (e.code === 'Tab' && playing && !listening) { e.preventDefault(); sbHeld = true; } });
window.addEventListener('keyup', (e) => { if (e.code === 'Tab') { sbHeld = false; $('sb').classList.add('hidden'); } });
window.addEventListener('blur', () => { sbHeld = false; $('sb').classList.add('hidden'); });

let recapKey = '';
function renderRecap() {
  const box = $('recap');
  if (!latest || !latest.rc) { box.innerHTML = ''; recapKey = ''; return; }
  const key = latest.rc.map((r) => `${r.id}:${r.sh}:${r.hi}:${r.dm}`).join('|') + `|${latest.w}`;
  if (key === recapKey) return;
  recapKey = key;
  const byId = new Map(latest.p.map((q) => [q.id, q]));
  const rows = latest.rc.map((r) => ({ ...r, q: byId.get(r.id) })).filter((r) => r.q);
  const mine = rows.find((r) => r.id === myId);
  const score = (r) => r.q.k * 100 + r.dm / 10 + r.hd * 5 - r.q.d * 20;
  const mvp = rows.length ? rows.reduce((a, b) => (score(b) > score(a) ? b : a)) : null;
  const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '-');
  let big = '';
  if (mine) {
    big = `<div class="rbig"><div><b>${mine.q.k} / ${mine.q.d}</b><small>Kills / Deaths</small></div><div><b>${pct(mine.hi, mine.sh)}</b><small>Accuracy</small></div><div><b>${pct(mine.hd, mine.hi)}</b><small>Headshots</small></div><div><b>${mine.dm}</b><small>Damage</small></div><div><b>${mine.bs}</b><small>Best streak</small></div><div><b>${mine.cs}</b><small>Skills used</small></div></div>`;
  }
  const sorted = [...rows].sort((a, b) => b.q.k - a.q.k || a.q.d - b.q.d);
  const trs = sorted.map((r) => `<tr class="${r.id === myId ? 'me' : ''}"><td>${pfHtml(r.q.pf, r.q.n)}${r.q.b ? '<span class="bot" style="color:var(--dim);font-size:10px;margin-left:4px">BOT</span>' : ''}${mvp && r.id === mvp.id ? '<span class="mvp">MVP</span>' : ''}</td><td>${r.q.k}</td><td>${r.q.d}</td><td>${pct(r.hi, r.sh)}</td><td>${r.dm}</td></tr>`).join('');
  box.innerHTML = `<h3>Match recap</h3>${big}<table><tr><th>Player</th><th>K</th><th>D</th><th>Acc</th><th>Dmg</th></tr>${trs}</table>`;
}

// ------------------------------------------------------------------ fixed-step update (60 Hz)
function step() {
  if (!playing || spec || !ws || ws.readyState !== 1) return;
  fireCd = Math.max(0, fireCd - DT);
  shootBuf = Math.max(0, shootBuf - DT);
  if (!meAlive || phase === 'countdown') { castQ = castE = castR = false; meArmed = -1; return; }
  const sheep = (meSf & 32) !== 0; // polymorphed: the server ignores shots and skills, so don't predict them either
  if (sheep) { castQ = castE = castR = false; shootBuf = 0; meArmed = -1; }
  const inp = {
    seq: ++seq,
    mx: (held('right') ? 1 : 0) - (held('left') ? 1 : 0),
    mz: (held('forward') ? 1 : 0) - (held('back') ? 1 : 0),
    yaw, pitch,
    jump: held('jump'),
    crouch: held('crouch') || held('crouch2') || (binds.crouch2 === 'ShiftLeft' && !!keys.ShiftRight),
    shoot: false,
    q: castQ, e: castE, r: castR,
  };
  // aimed skills: the key arms them (press again to put away); the next shot fires them
  {
    const tNow = performance.now();
    [inp.q, inp.e, inp.r].forEach((pressed, i) => {
      const sp = SPELLS[meLoadout[i]];
      if (!pressed || !sp) return;
      const rem = Math.max(0, (meCd[i] || 0) - (tNow - cdAt) / 1000);
      if (rem <= 0.05) vmCastUntil = tNow + 700; // the support hand comes up for a moment when you use a skill
      if (!(sp.aim || sp.buff)) return;
      if (meArmed === i) meArmed = -1; else if (rem <= 0.05) { meArmed = i; SFX.arm(); }
      armHold = tNow + 300;
    });
  }
  if (shootBuf > 0 && locked && phase === 'live' && fireCd <= 0) {
    shootBuf = 0;
    if (meAmmo > 0 || (meArmed >= 0 && SPELLS[meLoadout[meArmed]]?.aim)) inp.shoot = true;
    else { fireCd = 0.25; SFX.dry(); gainT = -performance.now() - 900; } // dry click: flash NO AMMO
  }
  // Tell the server which moment of the world we are looking at, so it can rewind enemies to match.
  if (inp.shoot || inp.q || inp.e || inp.r) inp.vt = viewTick(performance.now());
  castQ = castE = castR = false;
  stepPlayer(me, inp, DT);
  pending.push(inp);
  if (pending.length > 120) pending.shift();
  ws.send(JSON.stringify({ t: 'in', ...inp }));
  if (inp.shoot) {
    fireCd = FIRE_INTERVAL;
    if (meArmed >= 0 && SPELLS[meLoadout[meArmed]]?.aim) { // this shot carries the armed skill: no ammo, no rifle damage
      inp.sk = true;
      localSkillShot(meLoadout[meArmed]);
      meArmed = -1; armHold = performance.now() + 300;
    } else { if (meArmed >= 0) { meArmed = -1; armHold = performance.now() + 300; } meAmmo = Math.max(0, meAmmo - 1); rs.shots++; localShot(); }
  }
}

/** Where this shot would hit a drawn enemy, judged against the bodies as they are on screen with the same routine the server uses (so the tracer ends where the crosshair was). Returns the distance or Infinity. */
function predictShotT(ox, oy, oz, dx, dy, dz, maxT) {
  let best = Infinity;
  if (!latest) return best;
  for (const [id, ent] of ents) {
    const pd = latest.byId[id];
    if (!pd || id === myId || pd.hid || !pd.a || !ent.group.visible || (!inFfa && pd.tm === myTeam) || pd.dcy) continue;
    const r = rayPlayer(ox, oy, oz, dx, dy, dz, { x: ent.x, y: ent.y, z: ent.z, crouch: !!(pd.sf & 16) });
    if (r && r.t < best && r.t < maxT) best = r.t;
  }
  return best;
}

// Dev option "Show hit volumes": draws what counts as a hit on every enemy (body cylinder and head sphere, from the same numbers the shot routine uses).
let hitVolOn = store.get('hitvol', false);
window.__setHitVol = (on) => { hitVolOn = !!on; store.set('hitvol', hitVolOn); };
const hitVols = new Map(); // player id -> { body, head }
const hitVolMat = new THREE.MeshBasicMaterial({ color: 0x3df2ff, wireframe: true, transparent: true, opacity: 0.7, depthTest: false });
const hitVolHeadMat = new THREE.MeshBasicMaterial({ color: 0xff4a4a, wireframe: true, transparent: true, opacity: 0.85, depthTest: false });
function updateHitVolumes() {
  for (const [id, v] of hitVols) if (!hitVolOn || !ents.has(id) || !ents.get(id).group.visible) { scene.remove(v.body); scene.remove(v.head); v.body.geometry.dispose(); v.head.geometry.dispose(); hitVols.delete(id); }
  if (!hitVolOn || !latest) return;
  for (const [id, ent] of ents) {
    const pd = latest.byId[id];
    if (!pd || id === myId || !pd.a || !ent.group.visible || pd.hid) continue;
    const crouch = !!(pd.sf & 16), top = crouch ? CROUCH_H : PLAYER_H, headY = crouch ? CROUCH_HEAD_Y : HEAD_Y;
    let v = hitVols.get(id);
    const key = `${HIT_R}|${HEAD_R}|${crouch ? 1 : 0}|${HEAD_Y}|${CROUCH_HEAD_Y}|${CROUCH_H}`;
    if (v && v.key !== key) { scene.remove(v.body); scene.remove(v.head); v.body.geometry.dispose(); v.head.geometry.dispose(); v = null; }
    if (!v) {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(HIT_R, HIT_R, headY, 12, 1, true), hitVolMat);
      const head = new THREE.Mesh(new THREE.SphereGeometry(HEAD_R, 10, 8), hitVolHeadMat);
      body.renderOrder = head.renderOrder = 999;
      scene.add(body); scene.add(head);
      v = { body, head, key }; hitVols.set(id, v);
    }
    v.body.position.set(ent.x, ent.y + headY / 2, ent.z);
    v.head.position.set(ent.x, ent.y + top - HEAD_R, ent.z);
  }
}

function localSkillShot(id) {
  const [dx, dy, dz] = lookDir(yaw, pitch);
  const ex = me.x, ey = me.y + eyeH(me), ez = me.z;
  let t = rayWorld(ex, ey, ez, dx, dy, dz, 80);
  if (!Number.isFinite(t)) t = 80;
  t = Math.min(t, predictShotT(ex, ey, ez, dx, dy, dz, t));
  const rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const start = [ex + rx * 0.25 + dx * 0.7, ey - 0.22 + dy * 0.7, ez + rz * 0.25 + dz * 0.7];
  skillTrail(id, start[0], start[1], start[2], ex + dx * t, ey + dy * t, ez + dz * t, true); skillMuzzle(id, start[0], start[1], start[2]);
  flashT = 0.05;
  kick = 0.09;
  SFX.whoosh(900, 0.06); beep(180, 0.1, 'sine', 0.08, -60);
}

/** Fractional server tick that other players are currently drawn at (same logic as sampleRemote). */
function viewTick(now) {
  if (!snaps.length) return 0;
  const rt = now - INTERP_MS;
  for (let i = snaps.length - 1; i >= 0; i--) {
    if (snaps[i].t <= rt) {
      const a = snaps[i], b = snaps[i + 1];
      if (!b) return a.d.n;
      return a.d.n + (b.d.n - a.d.n) * clamp((rt - a.t) / (b.t - a.t), 0, 1);
    }
  }
  return snaps[0].d.n;
}

const overShot2 = (st, x, y, z) => overShot(st[0], st[1], st[2], x, y, z);
function localShot() {
  shotCount++; shotAt.set(myId, performance.now() / 1000);
  const [dx, dy, dz] = lookDir(yaw, pitch);
  const ex = me.x, ey = me.y + eyeH(me), ez = me.z;
  let t = rayWorld(ex, ey, ez, dx, dy, dz, 80);
  if (!Number.isFinite(t)) t = 80;
  t = Math.min(t, predictShotT(ex, ey, ez, dx, dy, dz, t));
  const rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const start = [ex + rx * 0.25 + dx * 0.7, ey - 0.22 + dy * 0.7, ez + rz * 0.25 + dz * 0.7];
  const bindShot = (meBf & 8) !== 0, overShot = (meBf & 4) !== 0;
  if (overShot) overShot2(start, ex + dx * t, ey + dy * t, ez + dz * t);
  addTracer(start, [ex + dx * t, ey + dy * t, ez + dz * t], overShot ? 0xffd24a : bindShot ? 0xb36bff : colorOf(myTeam), bindShot || overShot ? 0.25 : 0.1, bindShot || overShot ? 0.03 : 0.012);
  flashT = 0.04;
  kick = 0.07;
  SFX.shot();
}

// ------------------------------------------------------------------ rendering
const setText = (el, v) => { if (el.textContent !== v) el.textContent = v; };

// Kill-cam: after you die, replay the last ~2.5 s from your killer's eyes using the stored snapshots.
let kc = null; // { killer, t0, from, dur }
const KC_BACK = 2500, KC_DUR = 3200;
function startKillCam(killerId) {
  if (spec || kc || !snaps.length || killerId === myId) return;
  kc = { killer: killerId, t0: performance.now(), from: performance.now() - KC_BACK, dur: KC_DUR };
}
const kcTime = (now) => kc.from + (now - kc.t0) * (KC_BACK / KC_DUR) * 1.0; // replay runs a bit slower than real time
function snapAtTime(t) {
  for (let i = snaps.length - 1; i >= 0; i--) if (snaps[i].t <= t) return snaps[i].d;
  return snaps[0].d;
}

function sampleRemote(id, now) {
  if (!snaps.length) return null;
  const rt = now - INTERP_MS;
  let a = null, b = null;
  for (let i = snaps.length - 1; i >= 0; i--) {
    if (snaps[i].t <= rt) { a = snaps[i]; b = snaps[i + 1] || null; break; }
  }
  if (!a) { a = snaps[0]; b = null; }
  let pa = a.d.byId[id], pb = b ? b.d.byId[id] : null;
  if (!pa && !pb) return null;
  if (pa && pa.hid && pb && !pb.hid) pa = pb; // just came into view: do not slide in from where they were last seen
  if (pb && pb.hid && pa && !pa.hid) pb = pa;
  if (pa && pb) {
    const f = clamp((rt - a.t) / (b.t - a.t), 0, 1);
    return {
      x: pa.x + (pb.x - pa.x) * f, y: pa.y + (pb.y - pa.y) * f, z: pa.z + (pb.z - pa.z) * f,
      yaw: pa.yaw + angDiff(pb.yaw, pa.yaw) * f, pit: pa.pit + (pb.pit - pa.pit) * f,
    };
  }
  return pa || pb;
}

let last = performance.now(), acc = 0;
let fpsEma = 60, slowWindows = 0, winFrames = 0, winMs = 0, toastT = 0;
function trackPerformance(rawMs) {
  fpsEma += (1000 / Math.max(1, rawMs) - fpsEma) * 0.05;
  winFrames++; winMs += rawMs;
  if (winMs < 2500) return;
  const avg = winMs / winFrames;
  winFrames = 0; winMs = 0;
  // Slow machine on High graphics: switch to Fast by itself after two slow windows in a row.
  if (playing && cfg.quality === 'high' && avg > 30) {
    if (++slowWindows >= 2) {
      cfg.quality = 'low'; store.set('quality', 'low'); applyQuality();
      slowWindows = 0; toastT = performance.now() + 5000;
    }
  } else slowWindows = 0;
}

/** Back to the main menu without reloading the page: close the connection, drop everything that belongs to the match (players, effects, zones, snapshots, overlays) and show the menu at once, reusing what is already loaded. If anything throws or a check fails, fall back to a reload behind a Loading splash. */
let leaving = false;
function reloadToMenu() {
  leaving = true; playing = false; searching = false;
  try { if (document.pointerLockElement) document.exitPointerLock(); } catch { /* ignore */ }
  try { if (ws) { ws.onclose = null; ws.close(); } } catch { /* ignore */ }
  let boot = document.getElementById('boot');
  if (!boot) { boot = document.createElement('div'); boot.id = 'boot'; boot.textContent = 'Loading…'; boot.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:#0d0b14;color:#e8c97a;font:600 20px Georgia,serif;letter-spacing:.2em;pointer-events:none'; document.body.append(boot); }
  setTimeout(() => location.reload(), 40);
}
/** Free the GPU buffers and textures of everything under an object (three.js re-uploads whatever is still shared when it is drawn again). */
function disposeTree(obj) {
  obj.traverse((o) => {
    if (o.skeleton) o.skeleton.dispose(); // the bone texture of a skinned body
    if (o.geometry) o.geometry.dispose();
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) { for (const k in m) { const v = m[k]; if (v && v.isTexture) v.dispose(); } m.dispose(); }
  });
}
function disposeEntity(e) {
  scene.remove(e.group);
  try { disposeTree(e.group); if (e.tex) e.tex.dispose(); } catch { /* ignore */ }
}
function exitToMenu() {
  clearInterval(pingTimer); pingTimer = 0; clearTimeout(versionRetry);
  if (ws) { ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null; try { ws.close(); } catch { /* ignore */ } ws = null; }
  playing = false; searching = false; spec = false; specId = -1; specCtl = null; specPaused = false; inRange = false; infAmmo = false; inFfa = false;
  myId = -1; myTeam = 0; yawInit = false; kc = null; phaseOverride = null; deadOverride = false; phase = 'countdown'; phaseT = 0;
  snaps = []; latest = null; snapAt = 0; pending = []; meAlive = true; meArmed = -1; fireCd = 0; shootBuf = 0; kick = 0; flashT = 0;
  castQ = castE = castR = false; sbHeld = false; pickOpen = false; lastSentPick = ''; ratingMsg = ''; myRating = null; ranked = false;
  gateSnap = -1; gateSnapAt = 0;
  for (const k of Object.keys(keys)) keys[k] = false;
  for (const e of ents.values()) disposeEntity(e);
  ents.clear(); shotAt.clear(); castAt.clear(); hurtAt.clear();
  syncZones([]);
  tickEffects(Infinity); clearParticles();
  for (const f of floaters) f.el.remove();
  floaters.length = 0;
  $('dmgnums').innerHTML = '';
  try { if (document.pointerLockElement) document.exitPointerLock(); } catch { /* ignore */ }
  document.body.classList.remove('spec', 'range');
  for (const id of ['hud', 'pause', 'pickover', 'msg', 'search', 'specbar', 'pausedbar', 'sb', 'report', 'games']) $(id).classList.add('hidden');
  $('spells').style.display = '';
  $('xpline').textContent = ''; $('ratingline').textContent = '';
  $('playagain').disabled = false; $('playagain').textContent = 'PLAY AGAIN'; $('rvnote').textContent = '';
  const oldShow = showroom;
  showroom.visible = false; // menuMapHook rebuilds it (and swaps the arena back to the one picked in the menu)
  if (menuMapHook) menuMapHook();
  if (showroom !== oldShow) { try { disposeTree(oldShow); } catch { /* ignore */ } }
  showroom.visible = true;
  $('menu').classList.remove('hidden');
  // checks: anything left over sends us to the safe path (a reload)
  if (ents.size || effects.length || zoneMeshes.size || playing || latest || $('menu').classList.contains('hidden')) throw new Error('menu reset incomplete');
}
function leaveMatch() {
  if (leaving) return;
  if (replayOpen) return reloadToMenu();
  try { exitToMenu(); } catch (err) { console.warn('leave: falling back to a reload', err); reloadToMenu(); }
}
let gateSnap = -1, gateSnapAt = 0; // the gate clock from the newest snapshot (see gate.js); a little extrapolation keeps the gate moving smoothly between snapshots
function syncGate(now) {
  const t = gateSnap < 0 ? -1 : gateSnap + Math.min(0.12, (now - gateSnapAt) / 1000);
  setGateTime(t);
  if (world && world.setGate) world.setGate(t);
}
function frame(now) {
  if (leaving) return; // leaving: stop drawing the match so the page can reload straight away
  syncGate(now);
  trackPerformance(now - last);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  acc += dt;
  let n = 0;
  while (acc >= DT && n < 8) { step(); acc -= DT; n++; }
  if (n >= 8) acc = 0;
  render(dt, now);
  requestAnimationFrame(frame);
}

function render(dt, now) {
  if (assetVer !== seenAssetVer) { // a dev's model, sound or animation arrived: rebuild what uses it
    seenAssetVer = assetVer; setVfx(assetState.anim.vfx); animCfg = { ...DEFAULT_ANIM, ...assetState.anim }; applyKnightAnim(assetState.anim);
    setViewGun(effLook());
    if (!playing) setPreview(effLook());
  }
  if (!playing || !latest) {
    if (previewWant !== previewKeyOf({ ...effLook(), ...(SRQ.get('srmodel') && MODELS[SRQ.get('srmodel')] ? { model: SRQ.get('srmodel') } : {}) })) setPreview(effLook()); // any path that changed the look or its files (a match, the Look screen, a late model pack) shows the right soldier
    // menu: camera looks at the podium; the view is shifted so the model sits right of the menu panel
    const t = now / 1000;
    const W = window.innerWidth, H = window.innerHeight;
    // the model stands in the middle between the panels; when the character editor is open (panel on the left) it moves right
    const looking = $('side').classList.contains('looking') && $('lookview') && !$('lookview').classList.contains('hidden');
    const offX = looking && W > 700 ? Math.min(440, W) / 2 : 0; // the Look panel is docked on the right, so the model moves left
    if (!viewOffsetOn || offX !== viewOffsetX) { camera.setViewOffset(W, H, offX, 0, W, H); viewOffsetOn = true; viewOffsetX = offX; }
    { const T = FRAMES[showFrame] || FRAMES.body; for (const k of ['d', 'cy', 'ly']) showFr[k] += (T[k] - showFr[k]) * 0.14; }
    camera.position.set(SHOWROOM.x + (SR.yaw !== null ? 0 : Math.sin(t * 0.15) * 0.8 * (showFr.d / 7.2)), SHOWROOM.y + (SR.dist ? 1.3 : showFr.cy), SHOWROOM.z + (SR.dist || showFr.d + showDrag.zoom * (showFr.d / 7.2)));
    camera.lookAt(SHOWROOM.x, SHOWROOM.y + (SR.dist ? 1.2 : showFr.ly), SHOWROOM.z);
    gun.visible = false;
    if (preview) {
      preview.group.visible = now > (showDrag.fxHide || 0); // the body 'falls' while its kill effect plays, so the effect is not drawn over it
      // drag the model to turn it (like MMO's menu); it otherwise just stands, a little turned towards the camera
      showDrag.last = now;
      preview.group.rotation.y = SR.yaw !== null ? SR.yaw : Math.PI - 0.32 + showDrag.yaw;
      if (preview.model.userData.knight) poseKnight(preview.model, t, { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, ready: SR.ready === true, ...showMotion(t) }); // holds the pistol like in a match; a few slow steps or side steps now and then
      else if (preview.model.userData.warrior) poseWarrior(preview.model, t, 0, animCfg, {});
      preview.group.position.y = SHOWROOM.y;
      preview.group.position.z = SHOWROOM.z;
    }
    world.update(now, camera);
    animateZones(now);
    tickEffects(now);
    updateFx(now, camera, dt); sweepAuras(now);
    const vmPreview = hudEditing() && !!gunRifle; // the HUD editor shows the real 3D gun and hands over the showroom
    if (vmPreview) { updateViewmodel(dt, now, false); gun.visible = !vmSet.hide; }
    drawFrame(vmPreview && !vmSet.hide);
    return;
  }
  if (viewOffsetOn) { camera.clearViewOffset(); viewOffsetOn = false; }
  if (preview) preview.group.visible = false;

  world.update(now, camera);
  // entities
  const seen = new Set();
  let spectateTarget = null;
  if (kc && (meAlive || phase === 'countdown' || now - kc.t0 > kc.dur || !ents.has(kc.killer))) { kc = null; }
  const kcNow = kc ? kcTime(now) : 0;
  const view = kc ? snapAtTime(kcNow) : latest;
  const sampleT = kc ? kcNow + INTERP_MS : now;
  for (const pd of (view.pl || view.p)) {
    seen.add(pd.id);
    if (pd.hid) { const h = ents.get(pd.id); if (h) h.group.visible = false; continue; } // server hides enemies you cannot see
    let ent = ents.get(pd.id);
    const pLook = decodeLook(pd.md, pd.lk);
    const lkKey = `${lookKey(pLook)}|${pLook.gun}|${assetVer}`;
    if (ent && ent.lkKey !== lkKey) { disposeEntity(ent); ents.delete(pd.id); ent = null; }
    if (!ent) { ent = makeEntity(pd); ent.lkKey = lkKey; ents.set(pd.id, ent); }
    if (pd.id === myId && !kc) { ent.group.visible = false; continue; }
    const s = sampleRemote(pd.id, sampleT) || pd;
    { const dx = s.x - ent.x, dz = s.z - ent.z; ent.spd = (ent.spd || 0) + ((dt > 0 ? Math.min(12, Math.hypot(dx, dz) / dt) : 0) - (ent.spd || 0)) * Math.min(1, dt * 10); }
    ent.eye = EYE_H; ent.x = s.x; ent.y = s.y; ent.z = s.z; ent.yaw = s.yaw; ent.pit = s.pit;
    if (ent.model.userData.knight) poseKnight(ent.model, now / 1000, { x: s.x, y: s.y, z: s.z, yaw: s.yaw, pitch: s.pit, crouch: !!(pd.sf & 16), ready: !!pd.ak || (castAt.has(pd.id) && performance.now() / 1000 - castAt.get(pd.id).t < 0.7), floor: floorAt(s.x, s.z, s.y), recoilAt: shotAt.get(pd.id), hurtAt: hurtAt.has(pd.id) ? hurtAt.get(pd.id).t : undefined, hurtFrom: hurtAt.has(pd.id) ? hurtAt.get(pd.id).from : 1, hurtSide: hurtAt.has(pd.id) ? hurtAt.get(pd.id).side : 0 });
    else if (ent.model.userData.warrior) poseWarrior(ent.model, now / 1000, ent.spd || 0, animCfg, { pitch: s.pit });
    ent.group.visible = !!pd.a && !(kc && pd.id === kc.killer);
    ent.group.position.set(s.x, s.y, s.z);
    if (pd.dcy) { if (!ent.born) ent.born = now; if (now - ent.born < 450) ent.group.visible = ((now - ent.born) / 55 | 0) % 2 === 0; ent.sprite.visible = false; ent.group.rotation.y = s.yaw; ent.group.scale.set(1, 1, 1); ent.shield.visible = false; for (const k in ent.auras) ent.auras[k].visible = false; ent.root.visible = false; continue; }
    ent.group.rotation.y = s.yaw;
    const sheeped = !!(pd.sf & 32);
    if (ent.sheep.visible !== sheeped) { ent.sheep.visible = sheeped; ent.model.visible = !sheeped; ent.gun.visible = !sheeped; }
    const marked = !!pd.mk && pd.mk - 2 === myTeam && pd.tm !== myTeam;
    ent.mk.visible = marked; if (marked) ent.mk.position.y = 3.0 + Math.sin(performance.now() / 180) * 0.12;
    ent.shield.visible = !!pd.sh;
    ent.auras.burn.visible = !!(pd.sf & 4);
    ent.auras.bleed.visible = !!(pd.sf & 8) && !(pd.sf & 4);
    ent.auras.slow.visible = !!(pd.sf & 2) && !(pd.sf & 12);
    ent.root.visible = !!(pd.sf & 1);
    { // everything else a status shows: flames, drips, frost, vines, sparks (skillfx.js), and the shield's hex bubble
      const cast = castAt.get(pd.id), dist = Math.hypot(camera.position.x - s.x, camera.position.z - s.z);
      playerAura(pd, s.x, s.y, s.z, dt, dist, cast ? cast.s : '', cast ? now / 1000 - cast.t : 9, marked, now);
      if (sheeped !== !!ent.sheepWas) { if (ent.sheepWas !== undefined && !sheeped) skillTarget('polyend', s.x, s.y, s.z, camera.position); ent.sheepWas = sheeped; }
      if (pd.sh) { if (!ent.shOn) { ent.shOn = now; } const k = Math.min(1, (now - ent.shOn) / 260); ent.shield.scale.setScalar(0.55 + 0.45 * (1 - Math.pow(1 - k, 3))); const u = ent.shield.material.uniforms; u.uTime.value = now / 1000; u.uHitT.value = ent.shHitT ? now / 1000 - ent.shHitT : 9; u.uHitA.value = ent.shHitA || 0; }
      else ent.shOn = 0;
    }
    const crouching = !!(pd.sf & 16);
    ent.cy += ((crouching ? (animCfg.crouch || 0.78) : 1) - ent.cy) * Math.min(1, dt * 14);
    ent.group.scale.set(1, ent.model.userData.knight ? 1 : ent.cy, 1); // a rigged body crouches with its knees (squashing it as well would bend it twice)
    ent.eye = crouching ? 1.25 : EYE_H;
    const ally = !inFfa && pd.tm === myTeam;
    { // the nameplate profile of this player's kind (you / ally / enemy): size, height, fading and visibility (see the nameplate editor)
      const prof = plateProfile(pd.id === myId ? 'me' : ally ? 'ally' : 'enemy');
      const pw = plateWorld(prof, Math.hypot(camera.position.x - s.x, camera.position.y - s.y, camera.position.z - s.z));
      ent.sprite.scale.set(pw.w, pw.h / (ent.model.userData.knight ? 1 : ent.cy), 1);
      ent.sprite.center.set(0.5, pw.cy); ent.sprite.position.y = pw.y;
      ent.sprite.material.opacity = pw.alpha;
      ent.sprite.visible = prof.show && pw.alpha > 0.02;
      ent.plateWall = prof.wall;
    }
    drawTag(ent, pd, ally);
    // teammates' plates show through walls; an enemy's plate is only visible while you can actually see the enemy
    const seeThrough = ent.plateWall === 'always' || (ent.plateWall !== 'never' && (ally || marked));
    if (ent.plateAlly !== seeThrough) { ent.plateAlly = seeThrough; ent.sprite.material.depthTest = !seeThrough; ent.sprite.material.needsUpdate = true; }
    if (pd.a && ally && !spectateTarget) spectateTarget = ent;
  }
  for (const [id, ent] of ents) {
    if (!seen.has(id)) { disposeEntity(ent); ents.delete(id); }
  }
  updateHitVolumes();
  if (kc) {
    spectateTarget = ents.get(kc.killer) || null;
  } else if (spec) {
    spectateTarget = null;
    const cur = latest.byId[specId];
    if (!cur || !cur.a) { // followed player died (or none chosen yet): move to the next one alive
      const alive = latest.p.filter((p) => p.a);
      const nx = alive.find((p) => p.tm === (cur ? cur.tm : 0)) || alive[0];
      if (nx) specId = nx.id;
    }
    spectateTarget = ents.get(specId) || null;
    const sp = latest.byId[specId];
    if (sp && specId !== specShown) { specShown = specId; $('specname').textContent = sp.n; $('specname').style.color = cssOf(sp.tm); }
  } else if (!spectateTarget) {
    for (const pd of latest.p) {
      const ent = ents.get(pd.id);
      if (pd.a && pd.id !== myId && ent) { spectateTarget = ent; break; }
    }
  }

  // camera
  const decay = Math.exp(-12 * dt);
  errOff.x *= decay; errOff.y *= decay; errOff.z *= decay;
  if (meAlive && !spec) {
    eyeCur += (eyeH(me) - eyeCur) * Math.min(1, dt * 16);
    camera.position.set(me.x + errOff.x, me.y + eyeCur + errOff.y, me.z + errOff.z);
    camera.rotation.set(pitch, yaw, 0);
    gun.visible = !gun.userData.hudHide;
  } else if (spec && sp2.free) {
    const sp = (keys.ShiftLeft || keys.ShiftRight ? 3 : 1) * sp2.speed * dt;
    const fx = -Math.sin(sp2.yaw), fz = -Math.cos(sp2.yaw), rx = Math.cos(sp2.yaw), rz = -Math.sin(sp2.yaw);
    const f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0), r = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0), u = (keys.Space ? 1 : 0) - (keys.ControlLeft || keys.ControlRight ? 1 : 0);
    sp2.x += (fx * f + rx * r) * sp; sp2.z += (fz * f + rz * r) * sp; sp2.y = Math.max(0.5, sp2.y + u * sp);
    camera.position.set(sp2.x, sp2.y, sp2.z); camera.rotation.set(sp2.pit, sp2.yaw, 0);
    gun.visible = false;
  } else if (spectateTarget && spec && sp2.third) {
    const t = spectateTarget, d = 4.2;
    camera.position.set(t.x + Math.sin(t.yaw) * d * Math.cos(t.pit), t.y + t.eye + 1.2 - Math.sin(t.pit) * d, t.z + Math.cos(t.yaw) * d * Math.cos(t.pit));
    camera.rotation.set(t.pit - 0.12, t.yaw, 0);
    gun.visible = false;
  } else if (spectateTarget) {
    // seen through their eyes: sit just in front of the face, so the camera is not inside their head or helmet
    const st = spectateTarget, fwd = 0.42, cp = Math.cos(st.pit);
    camera.position.set(st.x - Math.sin(st.yaw) * cp * fwd, st.y + st.eye + Math.sin(st.pit) * fwd + 0.03, st.z - Math.cos(st.yaw) * cp * fwd);
    camera.rotation.set(st.pit, st.yaw, 0);
    gun.visible = false;
  }

  updateFloaters(now);

  // viewmodel recoil + muzzle flash
  { // a skill is ready: the off hand comes up and cups the grip (Counter-Strike's two-handed hold), the same cue other players see on your body
    const anyReady = meAlive && (meArmed >= 0 || performance.now() < vmCastUntil); // one-handed hold by default; the other hand cups the grip only while a skill is armed or being used
    updateViewmodel(dt, now, anyReady);
  }

  animateZones(now);

  tickEffects(now);
  if (window.__fxCam) { const c = window.__fxCam; camera.position.set(c[0], c[1], c[2]); camera.rotation.set(c[4] || 0, c[3] || 0, 0); } // test hook: look at a place from outside the match
  ropeTick(ropePos, ropeTmp);
  sweepAuras(now);
  updateFx(now, camera, dt);

  drawFrame(meAlive);
  updateHud(now);
}

/** Advance and expire the one-shot effects (kill effects, rings, ...). Runs in the menu too, so a kill effect picked in the character screen plays and ends. */
function tickEffects(now) {
  for (let i = effects.length - 1; i >= 0; i--) {
    const e = effects[i];
    const f = (now - e.t0) / e.dur;
    if (f >= 1) {
      scene.remove(e.obj);
      if (e.obj.geometry) e.obj.geometry.dispose();
      if (e.obj.material) e.obj.material.dispose();
      effects.splice(i, 1);
    } else e.update(f);
  }
}
function updateRangeHud() {
  const el = $('rangestats');
  const acc = rs.shots ? Math.round((rs.hits / rs.shots) * 100) : 0;
  const html = `<b>PRACTICE RANGE</b><span>Shots ${rs.shots}</span><span>Hits ${rs.hits}</span><span>Accuracy ${acc}%</span><span>Headshots ${rs.heads}</span><span>Kills ${rs.kills}</span><small>Backspace resets</small>`;
  if (el.innerHTML !== html) el.innerHTML = html;
}
window.addEventListener('keydown', (e) => { if (inRange && playing && e.code === 'Backspace') { rs = { shots: 0, hits: 0, heads: 0, kills: 0 }; e.preventDefault(); } });

function updateHud(now) {
  if (inRange) updateRangeHud();
  if (meAmmo !== ammoShown) { ammoShown = meAmmo; setText($('ammon'), infAmmo ? '\u221e' : String(meAmmo)); $('ammo').classList.toggle('low', meAmmo <= 3); }
  const gt = gainT > 0 ? now - gainT : -1;
  const ag = $('ammogain');
  if (gainT < 0 && now + gainT < 0) { setText(ag, 'NO AMMO'); ag.style.opacity = '1'; }
  else if (gt >= 0 && gt < 1400) { setText(ag, `+${AMMO_KILL} AMMO`); ag.style.opacity = String(1 - gt / 1400); }
  else ag.style.opacity = '0';
  $('firebar').style.width = `${clamp(fireCd / FIRE_INTERVAL, 0, 1) * 100}%`;
  setText($('hpval'), String(meAlive ? meHp : 0));
  const hf = $('hpfill');
  hf.style.width = `${meAlive ? clamp(meHp / meMax, 0, 1) * 100 : 0}%`;
  { const fr = meHp / meMax; hf.style.backgroundColor = hs.mMode === 'solid' ? hs.mColor : fr > 0.5 ? '#4ade80' : fr > 0.25 ? '#facc15' : '#f87171'; hf.style.color = hf.style.backgroundColor; }

  const spells = $('spells').children;
  for (let i = 0; i < spells.length; i++) {
    const total = SPELLS[meLoadout[i]].cd;
    const rem = Math.max(0, (meCd[i] || 0) - (now - cdAt) / 1000);
    const isReady = rem <= 0.05 && meAlive;
    spells[i].classList.toggle('ready', isReady);
    spells[i].querySelector('.cdo').style.height = isReady ? '0%' : `${clamp(rem / total, 0, 1) * 100}%`;
    // READY shows the glowing icon and no number; cooling down shows seconds left (tenths under 1s so it never sits on "1")
    setText(spells[i].querySelector('.cdt'), isReady || !meAlive ? '' : rem < 1 ? rem.toFixed(1) : String(Math.ceil(rem)));
  }

  for (let i = 0; i < spells.length; i++) {
    const on = meAlive && meArmed === i;
    spells[i].classList.toggle('armed', on);
    const tag = spells[i].querySelector('.rdy'); const want = on ? 'SHOOT!' : 'READY';
    if (tag.textContent !== want) tag.textContent = want;
  }
  { const armedOn = meAlive && meArmed >= 0; $('crosshair').classList.toggle('armed', armedOn); const ac = armedOn && meLoadout[meArmed] ? skillCss(meLoadout[meArmed]) : ''; if (ac !== armCss) { armCss = ac; if (ac) $('crosshair').style.setProperty('--armc', ac); } }
  const BUFF_BIT = { barbed: 2, bind: 8, overcharge: 4 };
  for (let i = 0; i < spells.length; i++) spells[i].classList.toggle('buffed', !!(meAlive && (meBf & (BUFF_BIT[meLoadout[i]] || 0))));
  const tags = [];
  if (meAlive) {
    if (meSf & 1) tags.push('<span style="color:#b36bff">ROOTED</span>');
    if (meSf & 2) tags.push('<span style="color:#6ab8ff">SLOWED</span>');
    if (meSf & 4) tags.push('<span style="color:#ff8a3a">BURNING</span>');
    if (meSf & 8) tags.push('<span style="color:#ff4060">BLEEDING</span>');
    if (meBf & 2) tags.push('<span style="color:#ff6a80">BARBED ROUNDS</span>');
    if (meBf & 8) tags.push('<span style="color:#c79bff">BIND: NEXT SHOT ROOTS</span>');
    if (meBf & 4) tags.push('<span style="color:#ffd24a">OVERCHARGE: NEXT SHOT x2</span>');
    if (meArmed >= 0 && SPELLS[meLoadout[meArmed]]) tags.push(`<span style="color:#ffe9a0">${esc(SPELLS[meLoadout[meArmed]].name.toUpperCase())} ARMED: SHOOT TO CAST</span>`);
    if (meSf & 32) tags.push('<span style="color:#fff">BAA! YOU ARE A SHEEP</span>');
  }
  const tagHtml = tags.join('');
  const st = $('status');
  if (st.innerHTML !== tagHtml) st.innerHTML = tagHtml;

  const sinceSnap = (now - snapAt) / 1000;
  const rt = phase === 'live' ? Math.max(0, latest.rt - sinceSnap) : latest.rt;
  renderScoreboard(rt);
  if (phase === 'matchEnd') renderRecap();
  setText($('timer'), `${Math.floor(rt / 60)}:${String(Math.floor(rt % 60)).padStart(2, '0')}`);

  let big = '', small = '';
  if (phase === 'countdown') {
    big = String(Math.max(1, Math.ceil(phaseT - sinceSnap)));
    small = inFfa ? 'FREE FOR ALL' : `ROUND ${latest.rd}`;
  } else if (phase === 'roundEnd') {
    big = latest.lw === -1 ? 'DRAW' : latest.lw === myTeam ? 'ROUND WON' : 'ROUND LOST';
  } else if (phase === 'matchEnd') {
    big = latest.w === myTeam ? 'VICTORY' : 'DEFEAT';
    small = inFfa && latest.byId && latest.byId[latest.p.find((q) => q.tm === latest.w)?.id] ? `WINNER: ${esc(latest.p.find((q) => q.tm === latest.w).n)} · NEXT MATCH STARTING...` : 'NEXT MATCH STARTING...';
    if (ranked && ratingMsg) big += `<span class="rt">${esc(ratingMsg)}</span>`;
  }
  const banner = $('banner');
  const html = big ? `${big}${small ? `<small>${small}</small>` : ''}` : '';
  if (banner.innerHTML !== html) banner.innerHTML = html;

  const sp = $('spectate');
  sp.classList.toggle('hidden', spec || meAlive || phase === 'countdown');
  if (kc) setText(sp, `KILL CAM \u00b7 ${nameOf(kc.killer)}`);
  else if (inFfa && !meAlive && phase === 'live') setText(sp, `RESPAWNING IN ${Math.max(1, Math.ceil(meRespawn - sinceSnap))}`); else setText(sp, 'SPECTATING');
  $('pickcount').textContent = String(Math.max(0, Math.ceil(phaseT - sinceSnap)));
  if (phase === 'matchEnd') setText($('rvnote'), latest.rh > 1 ? `${latest.rv || 0}/${latest.rh} ready` : '');
  setText($('ping'), `${Math.round(fpsEma)} fps \u00b7 ${pingMs} ms${performance.now() < toastT ? ' \u00b7 switched to Fast graphics' : ''}`);
}

setPreview(effLook());
renderMenu();
renderAcct();
loadAccount().then(() => {
  // aimarena://lobby/<code> from the Windows app: the code is a live game's id, so join it as a viewer (a game that is gone says so)
  const code = lobbyCode(location.search);
  if (!code) return;
  const q = new URLSearchParams(location.search); q.delete('lobby');
  history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash);
  startSpectate(code);
});
initSkillFx(); setVfx(assetState.anim.vfx);
requestAnimationFrame(frame);

// Small read-only handle used by automated browser tests.
window.__aim = {
  me, errOff, ents, killFx, SFX, hitSound,
  get phase() { return phase; },
  get latest() { return latest; },
  get pending() { return pending; },
  get alive() { return meAlive; },
  get shots() { return shotCount; },
  get mapId() { return worldMapId; },
  get team() { return myTeam; },
  get ranked() { return ranked; },
  forcePhase(p) { phaseOverride = p; if (p) phase = p; updatePickWindow(); },
  get sceneObjects() { let n = 0; scene.traverse((o) => { if (o.isMesh) n++; }); return n; },
  get myId() { return myId; },
  get ffa() { return inFfa; },
  get binds() { return binds; },
  get xh() { return xh; },
  press(code) { pressCode(code); },
  get range() { return inRange; },
  get rs() { return rs; },
  get killcam() { return !!kc; },
  forceDead(v) { deadOverride = v; meAlive = !v; },
  forceKillCam(id) { startKillCam(id); },
  forceFire(v) { locked = v; shootBuf = v ? 0.14 : 0; },
  playFx(id) { previewSkill(id, camera); },
  fx: fxState, camera,
};

// Discord status in the Windows app (only inside it: the launcher adds ?exe=1): menu, queue, match or watching
{
  let exe = false;
  try { if (new URLSearchParams(location.search).get('exe') === '1') sessionStorage.setItem('arena-exe', '1'); exe = sessionStorage.getItem('arena-exe') === '1'; } catch {}
  let lastRep = '';
  if (exe) setInterval(() => {
    const map = MAPS[worldMapId]?.name || '';
    const per = latest && latest.p ? latest.p.filter((p) => p.tm === myTeam).length : 0;
    const mode = inFfa ? 'Free for all' : (ranked ? 'Ranked' : 'Match') + (per > 0 ? ` ${per}v${per}` : '');
    const rt = ranked && myRating ? ` \u00b7 ${myRating} rating` : '';
    const s = !playing ? (searching ? 'In the ranked queue' : 'In the menu')
      : spec ? 'Watching a match' + (map ? ' \u00b7 ' + map : '')
      : inRange ? 'Practice range' + (map ? ' \u00b7 ' + map : '')
      : mode + (map ? ' \u00b7 ' + map : '') + rt;
    if (s === lastRep) return;
    lastRep = s;
    fetch(presenceUrl(s, presenceKind({ playing, searching, spec })), { mode: 'no-cors' }).catch(() => {});
  }, 3000);
}

// HUD customization: drag, resize and hide the parts of the in-game HUD
fetch('/api/hudlayout').then((r) => r.json()).then((j) => { if (j && j.layout) { setHudDefault(j.layout); applyHudLayout(); } }).catch(() => {});
applyHudLayout();
hudBind({
  token: () => token, account: () => account, onStyle: (j) => { Object.assign(hs, DEFAULT_HS, j); applyHudStyle(); }, openPlates: () => openPlateEditor(),
  vmRect: vmScreenRect, vmShot: () => { kick = 0.09; flashT = 0.05; }, // the editor's frame over the real 3D gun, and its test shot
  editViewmodel: () => openModelEditorFirstPerson(),
  hs: () => hs, legacyHs: () => hs, hsSet: (patch) => { Object.assign(hs, patch); store.set('hudstyle', hs); applyHudStyle(); hudSyncSoon(); }, // damage numbers and your health bar are set from the editor too
  openCrosshair: () => openXh(), profStyles: () => PROF_STYLES,
});
/** Open the HUD editor from the main menu, or over a match from the pause screen (the pause card steps aside meanwhile and comes back). */
function openHudEditor() {
  const pauseWas = !$('pause').classList.contains('hidden');
  $('pause').classList.add('hidden');
  editHudLayout(() => { if (playing && !locked && pauseWas) $('pause').classList.remove('hidden'); });
}
$('hudlbtn').textContent = '\u25A6 HUD editor'; $('hudlbtn').onclick = openHudEditor;
{ const hb = document.createElement('button'); hb.id = 'hudbtn2'; hb.textContent = '\u25A6 HUD editor'; hb.title = 'Move, resize and restyle every part of the HUD, the gun and the nameplates'; hb.onclick = openHudEditor; const anchor = $('reportbtn'); if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(hb, anchor); }

// dev panel (owner): skill balance. Everyone loads the current balance at start so cooldowns and costs match the server.
loadTuning(SPELLS, MAPS, ICON).then((j) => {
  // the live game numbers (global rules and per-skill numbers) also drive this client's own prediction, or movement would not match the server
  try { if (j && j.nums) applyNums(j.nums); me.speed = (MODELS[meModel] || MODELS[DEFAULT_MODEL]).speed; } catch { /* base numbers */ }
  try { renderMenu(); } catch { /* menu not ready */ }
});
loadAssets(); for (const id of RIGGED_LOOKS) loadKnight(id); autoWindows();
/** The HUD editor's 'Edit in model editor': opens the dev panel on Models with the First person view and the pistol picked (staff only). */
function openModelEditorFirstPerson(item = 'pistol') {
  if (!account || !(account.owner || account.dev)) { return false; }
  window.__mmView = { view: 'first', item };
  if (!document.getElementById('devp')) openDevPanel({ SPELLS, MAPS, ICON, token: () => token, tab: 'dev', tryMap, watch: (rid) => startSpectate(rid), powers: account.owner ? null : account.powers });
  let tries = 0; const go = () => { const b = [...document.querySelectorAll('#devp .dpage')].find((x) => x.textContent.trim() === 'Models'); if (b) b.click(); else if (++tries < 60) setTimeout(go, 150); }; go();
  return true;
}
$('devbtn').onclick = () => openDevPanel({ SPELLS, MAPS, ICON, token: () => token, tab: 'dev', tryMap, watch: (rid) => startSpectate(rid), powers: account && !account.owner ? account.powers : null });
// the staff buttons only exist for signed-in staff: a guest sees neither
const syncStaffButtons = () => { const staff = !!(account && (account.owner || account.dev)); $('devbtn').classList.toggle('hidden', !staff); $('adminbtn').classList.toggle('hidden', !staff); };
syncStaffButtons();
setInterval(syncStaffButtons, 1000);

// full screen button and F11, like MMO Arena
function toggleFullscreen() {
  try { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); } catch { /* not allowed here */ }
}
for (const b of document.querySelectorAll('[data-fwd]')) b.onclick = () => $(b.dataset.fwd).click();
// the round icon buttons forward to the buttons they stand for
for (const b of document.querySelectorAll('.hdr-btn[data-target]')) {
  b.onclick = () => { if (b.dataset.target === 'fsbtn') toggleFullscreen(); else $(b.dataset.target).click(); };
}

addEventListener('keydown', (e) => { if (e.code === 'F11') { e.preventDefault(); toggleFullscreen(); } });
const syncHeader = () => {
  $('hdr').style.display = playing ? 'none' : '';
  for (const t of ['frbtn', 'devbtn', 'adminbtn']) { const bt = $('h_' + t); if (bt) bt.classList.toggle('hidden', $(t).classList.contains('hidden')); } // the header icons follow the menu buttons (hidden for guests)
};
syncHeader();
setInterval(syncHeader, 500);

// ------------------------------------------------------------------ MMO parity: settings, click sounds, tips, tours (menu UI only)
{
  const on = (id, ev, fn) => { const e = $(id); if (e) e.addEventListener(ev, fn); };
  const setCls = (c, v) => document.body.classList.toggle(c, !!v);
  // ---- accessibility + sound mixer settings (saved per browser)
  const ui = { scale: Number(store.get('uiScale', 1)) || 1, cb: store.get('colorblind', 'off'), rm: !!store.get('reduceMotion', false), tips: store.get('showTips', true) !== false, bright: Number(store.get('brightness', 1)) || 1, uivol: Number(store.get('uiVol', 0.6)) };
  const applyUi = () => {
    document.documentElement.style.setProperty('--ui', String(ui.scale));
    for (const k of ['protan', 'deutan', 'tritan']) setCls('cb-' + k, ui.cb === k);
    setCls('rm', ui.rm);
    const cv = $('c'); if (cv) cv.style.filter = ui.cb !== 'off' ? `url(#cb${ui.cb[0].toUpperCase()}${ui.cb.slice(1)}) brightness(${ui.bright})` : (ui.bright !== 1 ? `brightness(${ui.bright})` : '');
    const tp = $('mmtip'); if (tp) tp.style.display = ui.tips ? '' : 'none';
  };
  const syncOpts = () => {
    if (!$('uiscale')) return;
    $('uiscale').value = String(ui.scale); $('cbsel').value = ui.cb; $('rmtog').checked = ui.rm; $('rmval').textContent = ui.rm ? 'On' : 'Off';
    $('tipstog').checked = ui.tips; $('tipsval').textContent = ui.tips ? 'On' : 'Off';
    $('bright').value = ui.bright; $('brightv').textContent = `${Math.round(ui.bright * 100)}%`;
    $('uivol').value = ui.uivol; $('uivolv').textContent = `${Math.round(ui.uivol * 100)}%`;
  };
  on('uiscale', 'change', (e) => { ui.scale = Number(e.target.value) || 1; store.set('uiScale', ui.scale); applyUi(); });
  on('cbsel', 'change', (e) => { ui.cb = e.target.value; store.set('colorblind', ui.cb); applyUi(); });
  { const fxOn = !!store.get('reduceFx', false); setFxReduced(fxOn); $('fxtog').checked = fxOn; $('fxval').textContent = fxOn ? 'On' : 'Off'; }
  on('fxtog', 'change', (e) => { store.set('reduceFx', e.target.checked); setFxReduced(e.target.checked); $('fxval').textContent = e.target.checked ? 'On' : 'Off'; });
  on('rmtog', 'change', (e) => { ui.rm = e.target.checked; store.set('reduceMotion', ui.rm); $('rmval').textContent = ui.rm ? 'On' : 'Off'; applyUi(); });
  on('tipstog', 'change', (e) => { ui.tips = e.target.checked; store.set('showTips', ui.tips); $('tipsval').textContent = ui.tips ? 'On' : 'Off'; applyUi(); });
  on('bright', 'input', (e) => { ui.bright = Number(e.target.value); store.set('brightness', ui.bright); $('brightv').textContent = `${Math.round(ui.bright * 100)}%`; applyUi(); });
  on('uivol', 'input', (e) => { ui.uivol = Number(e.target.value); store.set('uiVol', ui.uivol); $('uivolv').textContent = `${Math.round(ui.uivol * 100)}%`; uiClick(); });
  applyUi(); syncOpts();
  $('optbtn')?.addEventListener('click', syncOpts);

  // ---- a soft tick on every menu button (MMO plays one too); not in a match
  function uiClick() {
    if (playing || ui.uivol <= 0 || cfg.volume <= 0) return;
    beep(660, 0.045, 'sine', 0.05 * ui.uivol * 2, -180);
  }
  document.addEventListener('pointerdown', (e) => {
    const b = e.target.closest && e.target.closest('button, .tile, select, .tour-btns button');
    if (b && !b.disabled) uiClick();
  }, true);

  // ---- tips (the same idea as MMO's tips.ts); only facts that are true in Aim Arena
  const TIPS = [
    'Headshots hit harder than body shots; the damage number turns gold.',
    'Skills are picked in the Skills menu. Your loadout has a point budget, so choose what suits your style.',
    'Every key can be changed in Options, Keybinds. Mouse buttons and the wheel work too.',
    'Daily challenges give bonus XP. Kills on bots do not count towards them.',
    'The Practice range is a safe place to warm up your aim: moving dummies and infinite ammo.',
    'Rank up your account to unlock more looks. Everyone has the same health and speed, looks are cosmetic.',
    'Press F11 for full screen. The HUD can be moved and resized with the HUD layout editor.',
    'Free-for-all: eight players, every player for themselves. First to 20 kills wins.',
    'Sign in to keep your rating, level and settings on any device.',
    'Reduced motion, a larger UI and colour-blind modes are in Options, Accessibility.',
  ];
  let tipI = Math.floor(Math.random() * TIPS.length);
  const showTip = () => { const t = $('mmtip'); if (t) t.innerHTML = `<b>Tip</b>${esc(TIPS[tipI])}`; const q = $('searchtip'); if (q) q.innerHTML = `<b>Tip</b>${esc(TIPS[(tipI + 3) % TIPS.length])}`; };
  showTip();
  setInterval(() => { if (!document.hidden) { tipI = (tipI + 1) % TIPS.length; showTip(); } }, 14000);

  // tours and the Help window live in /ui-tours.js; they reach the menu through these hooks
  window.AimUI = { store, esc, openSub, closeSub, isPlaying: () => playing };
  import('/ui-tours.js').catch(() => {});


  // ---- MMO-style modal header: the title on the left, a small Close button on the right (the bottom Close button is hidden)
  for (const id of ['games', 'fr', 'lb', 'daily', 'prof']) {
    const m = $(id); const card = m && m.querySelector('.card'); const h = card && card.querySelector('h2'); if (!h || h.parentElement.classList.contains('mm-modal-head')) continue;
    const cb = [...card.querySelectorAll('button')].find((b) => /close$/.test(b.id) && !b.classList.contains('playbtn')); if (!cb) continue;
    const head = document.createElement('div'); head.className = 'mm-modal-head'; h.replaceWith(head); head.append(h);
    const x = document.createElement('button'); x.type = 'button'; x.className = 'mm-small'; x.textContent = 'Close'; x.onclick = () => cb.click(); head.append(x);
    cb.classList.add('mm-bottom-close');
  }
  // ---- Look window camera toolbar (Body / Head / Weapon / Spin)
  for (const b of document.querySelectorAll('#lookcam [data-frame]')) b.addEventListener('click', () => { showFrame = b.dataset.frame; for (const o of document.querySelectorAll('#lookcam [data-frame]')) o.classList.toggle('on', o === b); });
  on('lookspin', 'click', () => { showDrag.idle = 99; showDrag.yaw += Math.PI / 2; });
  // ---- patch notes: unseen badge on the header icon (the number of newer entries) and NEW marks
  const cmpV = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let k = 0; k < 3; k++) { const d = (x[k] || 0) - (y[k] || 0); if (d) return d; } return 0; };
  const badge = document.createElement('span'); badge.className = 'hdr-badge new hidden';
  $('h_patchbtn')?.appendChild(badge);
  window.__patchSeen = () => store.get('patchSeen', '');
  fetch('/api/patches', { cache: 'no-store' }).then((r) => r.json()).then((j) => {
    const list = j.patches || []; if (!list.length) return;
    const seen = store.get('patchSeen', null);
    if (seen === null) { store.set('patchSeen', list[0].version); return; } // first visit: nothing is "news" yet
    const n = list.filter((p) => cmpV(p.version, seen) > 0).length;
    if (n) { badge.textContent = String(n); badge.classList.remove('hidden'); }
  }).catch(() => {});
  on('patchbtn', 'click', () => setTimeout(() => {
    const seen = store.get('patchSeen', '');
    const first = pnCache.aim && pnCache.aim[0];
    if (first) { store.set('patchSeen', first.version); badge.classList.add('hidden'); }
    for (const h of document.querySelectorAll('#pnlist .pn')) { const v = (h.querySelector('h3')?.textContent.match(/^v([\d.]+)/) || [])[1]; if (v && seen && cmpV(v, seen) > 0) h.classList.add('unseen'); }
  }, 4000));
}
window.__aimReach = () => { const seen = new Set(); for (const root of [scene, gunScene]) root.traverse((o) => { for (const m of o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []) for (const k in m) { const v = m[k]; if (v && v.isTexture) seen.add(v); } }); return seen.size; };
window.__aimDbg = () => ({ reach: window.__aimReach(), geo: renderer.info.memory.geometries, tex: renderer.info.memory.textures, ents: ents.size, effects: effects.length, zones: zoneMeshes.size, kids: scene.children.length, playing, listeners: pingTimer ? 1 : 0, menuHidden: $('menu').classList.contains('hidden'), world: worldMapId }); // read by the leave/rejoin checks
{ const boot = document.getElementById('boot'); if (boot) boot.remove(); } // the page is ready: drop the Loading splash
