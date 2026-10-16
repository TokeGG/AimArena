// HUD editor (the same behaviour and look as MMO Arena's "Edit HUD"): every part of the in-game HUD can be dragged, resized by its eight handles
// (free width and height, Shift on a corner: scale), snapped to a grid / to other parts / to the screen edges (guide lines), aligned, nudged with the
// arrow keys, restyled (opacity, text, colours, border, corners, shadow, per-part options), hidden, put in front of or behind another part, reset, undone
// and redone. Saved as FRACTIONS of the screen, so a layout made on a big window still fits a small one. Presets (Classic / Arena / Minimal / Glass /
// Compact), import and export, a tour. The first-person gun and hands are edited live in 3D (position, depth, scale, rotation, field of view, sway,
// recoil, support hand, colours). The nameplates over heads have their own visual editor with separate profiles for you, allies and enemies.
// Saved in this browser and on the account for signed-in players. Staff with the "HUD default for everyone" power can publish the layout, the
// nameplates and the skin for everyone (everyone's parts they never touched follow it).
const KEY = 'aimarena.hudlayout.v2';
const KEY_V1 = 'aimarena.hudlayout.v1';
const GRID_KEY = 'aimarena.hudgrid.v1';
const SKIN_KEY = 'aimarena.hudskin.v1';
const PLATE_KEY = 'aimarena.plates.v1';
const PLATE_UI_KEY = 'aimarena.plates.ui.v1';
const TOUR_KEY = 'aimarena.hudtour.v1';
const DEF_CACHE = 'aimarena.hudDefault';

/** [id, label, flags]: box = free width and height; fixed = cannot be moved (the crosshair must stay where the shots go); size = resized by scale only;
 *  vm = the 3D gun and hands; virt = only has options (no place of its own). */
export const HUD_ITEMS = [
  ['topbar', 'Score and timer', { box: 1 }], ['roster', 'Players', { box: 1 }], ['killfeed', 'Kill feed', { box: 1 }], ['status', 'Status effects', { box: 1 }],
  ['bl', 'Health', { box: 1 }], ['ammo', 'Ammo', { box: 1 }], ['spells', 'Skill bar', { box: 1 }], ['ping', 'Ping and fps', { box: 1 }], ['rangestats', 'Practice stats', { box: 1 }],
  ['banner', 'Round banner', { box: 1 }], ['sb', 'Scoreboard', { box: 1 }], ['toast', 'Messages', { box: 1 }], ['crosshair', 'Crosshair', { fixed: 1, size: 1 }],
  ['dmgnums', 'Damage numbers', { virt: 1 }], ['viewmodel', 'Gun and hands (your screen)', { vm: 1, size: 1 }],
];
const LAYOUT_IDS = HUD_ITEMS.filter(([, , f]) => !(f && f.virt)).map(([id]) => id);
const FLAGS = Object.fromEntries(HUD_ITEMS.map(([id, , f]) => [id, f || {}]));
const LABEL = Object.fromEntries(HUD_ITEMS.map(([id, l]) => [id, l]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const HEX = /^#[0-9a-f]{6}$/i;
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? clamp(n, lo, hi) : d; };
const r2 = (n) => Math.round(n * 100) / 100;
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };
const jget = (k, d) => { try { const r = lsGet(k); return r == null ? d : JSON.parse(r); } catch { return d; } };

/** Options only some parts have: id -> [option id, label, [[value, text]...]]. Applied as classes (see the CSS below). */
const OPTIONS = {
  spells: [['gap', 'Space between buttons', [['', 'Normal'], ['none', 'None'], ['tight', 'Tight'], ['wide', 'Wide'], ['huge', 'Very wide']]], ['names', 'Skill names', [['', 'Shown'], ['hide', 'Hidden']]], ['keys', 'Key labels', [['', 'Shown'], ['hide', 'Hidden']]]],
  killfeed: [['lines', 'Look', [['', 'Default'], ['compact', 'Compact'], ['spaced', 'Spaced out'], ['bare', 'Text only']]]],
  roster: [['bars', 'Health bars', [['', 'Shown'], ['hide', 'Hidden']]], ['lines', 'Look', [['', 'Default'], ['compact', 'Compact'], ['spaced', 'Spaced out']]]],
  topbar: [['round', 'Round label', [['', 'Shown'], ['hide', 'Hidden']]], ['scores', 'Score boxes', [['', 'Default'], ['bare', 'No background']]]],
  ammo: [['label', 'AMMO label', [['', 'Shown'], ['hide', 'Hidden']]]],
  bl: [['bar', 'Health bar', [['', 'Shown'], ['hide', 'Hidden']]]],
};
const OPT_VALUES = {};
for (const [id, list] of Object.entries(OPTIONS)) for (const [oid, , ch] of list) OPT_VALUES[`${id}.${oid}`] = ch.map(([v]) => v);

/** One part's settings, cleaned: only what differs from the built-in look is kept. Pixel offsets of old saves (dx, dy) become screen fractions. */
function norm(o, W = innerWidth || 1280, H = innerHeight || 720) {
  o = o && typeof o === 'object' ? o : {};
  const r = {};
  let fx = Number(o.fx), fy = Number(o.fy);
  if (!Number.isFinite(fx)) fx = Number(o.dx) / W;
  if (!Number.isFinite(fy)) fy = Number(o.dy) / H;
  fx = Number.isFinite(fx) ? Math.round(clamp(fx, -2, 2) * 10000) / 10000 : 0;
  fy = Number.isFinite(fy) ? Math.round(clamp(fy, -2, 2) * 10000) / 10000 : 0;
  if (fx || fy) { r.fx = fx; r.fy = fy; }
  const s = num(o.s, 0.4, 3, 1); if (s !== 1) r.s = r2(s);
  if (o.hide) r.hide = true;
  const op = num(o.op, 0.1, 1, 1); if (op !== 1) r.op = r2(op);
  const fs = num(o.fs, 0.5, 2.5, 1); if (fs !== 1) r.fs = r2(fs);
  const w = Number(o.w) > 0 ? Math.round(num(o.w, 30, 1800, 0)) : 0; if (w) r.w = w;
  const h = Number(o.h) > 0 ? Math.round(num(o.h, 14, 1400, 0)) : 0; if (h) r.h = h;
  const z = Math.round(num(o.z, -20, 20, 0)); if (z) r.z = z;
  if (HEX.test(o.col || '')) r.col = o.col.toLowerCase();
  if (HEX.test(o.bg || '')) { r.bg = o.bg.toLowerCase(); r.bga = r2(num(o.bga, 0, 1, 0.8)); }
  if (HEX.test(o.bd || '')) { r.bd = o.bd.toLowerCase(); r.bdw = Math.round(num(o.bdw, 0, 8, 1)); }
  const rr = Number(o.rad); if (o.rad !== undefined && o.rad !== null && Number.isFinite(rr) && rr >= 0) r.rad = Math.round(clamp(rr, 0, 40));
  if (o.sh) r.sh = 1;
  if (o.opt && typeof o.opt === 'object') {
    const op2 = {};
    for (const [k, v] of Object.entries(o.opt)) if (OPT_VALUES[k] && v && OPT_VALUES[k].includes(String(v))) op2[k] = String(v);
    if (Object.keys(op2).length) r.opt = op2;
  }
  // the gun and hands: depth (cm), rotation (degrees), field of view, sway, recoil, support hand, colours
  const nv = (k, lo, hi, d, dp) => { const n = num(o[k], lo, hi, d); if (n !== d) r[k] = Math.round(n * 10 ** dp) / 10 ** dp; };
  nv('vz', -40, 40, 0, 1); nv('vyaw', -90, 90, 0, 1); nv('vpitch', -90, 90, 0, 1); nv('vroll', -180, 180, 0, 1);
  nv('vfov', 40, 110, 70, 0); nv('vsway', 0, 3, 1, 2); nv('vrec', 0, 3, 1, 2);
  if (o.vleft === 'off' || o.vleft === 'always') r.vleft = o.vleft;
  if (o.vnh) r.vnh = true;
  if (HEX.test(o.vhand || '')) r.vhand = o.vhand.toLowerCase();
  if (HEX.test(o.vsleeve || '')) r.vsleeve = o.vsleeve.toLowerCase();
  return r;
}
const cleanMap = (m) => { const out = {}; if (m && typeof m === 'object') for (const id of LAYOUT_IDS) if (id in m) out[id] = norm(m[id]); return out; };

// ------------------------------------------------------------------ nameplate profiles (the drawing code of the plates lives here, so the editor and the game agree)
export const PLATE_KINDS = ['me', 'ally', 'enemy'];
const KIND_LABEL = { me: 'You', ally: 'Allies', enemy: 'Enemies' };
export const PLATE_PARTS = ['icon', 'name', 'title', 'bar', 'res', 'cast'];
const PART_LABEL = { icon: 'Icon', name: 'Name', title: 'Title', bar: 'Health bar', res: 'Ammo bar', cast: 'Cast bar' };
/** The plate is drawn on a CW x CH canvas; its anchor (the bottom middle of the stack) sits at (AX, AY). One canvas pixel is PX metres at scale 1. */
export const PLATE_CW = 512, PLATE_CH = 192, PLATE_AX = 256, PLATE_AY = 168, PLATE_PX = 2.6 / 384;
const fld = (path, label, group, kind, extra = {}) => ({ path, label, group, kind, ...extra });
const WEIGHTS = [['normal', 'Normal'], ['bold', 'Bold'], ['heavy', 'Heavy']];
export const PLATE_FIELDS = [
  fld('show', 'Show this nameplate', 'Plate', 'bool'),
  fld('scaleW', 'Width scale', 'Plate', 'num', { min: 0.4, max: 3, step: 0.05, unit: '×' }),
  fld('scaleH', 'Height scale', 'Plate', 'num', { min: 0.4, max: 3, step: 0.05, unit: '×' }),
  fld('opacity', 'Opacity', 'Plate', 'num', { min: 0.2, max: 1, step: 0.05 }),
  fld('anchor', 'Anchored at', 'Plate', 'choice', { choices: [['head', 'The head (above the model)'], ['feet', 'The feet (on the ground)']] }),
  fld('offsetY', 'Height offset', 'Plate', 'num', { min: -120, max: 120, step: 1, unit: 'px' }),
  fld('wall', 'Visible through walls', 'Plate', 'choice', { choices: [['auto', 'Allies and marked enemies'], ['always', 'Always'], ['never', 'Never']] }),
  fld('fade.on', 'Fade with distance', 'Plate', 'bool'),
  fld('fade.near', 'Fully visible up to', 'Plate', 'num', { min: 3, max: 80, step: 1, unit: 'm' }),
  fld('fade.far', 'Gone at', 'Plate', 'num', { min: 8, max: 150, step: 1, unit: 'm' }),
  fld('distScale', 'Shrink with distance', 'Plate', 'bool'),
  fld('name.show', 'Show the name', 'Name', 'bool'),
  fld('name.size', 'Text size', 'Name', 'num', { min: 10, max: 60, step: 1, unit: 'px' }),
  fld('name.weight', 'Weight', 'Name', 'choice', { choices: WEIGHTS }),
  fld('name.color', 'Colour', 'Name', 'choice', { choices: [['team', 'Team colour'], ['player', "The player's own colour and style"], ['custom', 'Custom']] }),
  fld('name.custom', 'Custom colour', 'Name', 'color'),
  fld('name.outline', 'Outline', 'Name', 'choice', { choices: [['none', 'None'], ['soft', 'Soft shadow'], ['strong', 'Strong outline']] }),
  fld('icon.show', "Show the player's icon", 'Name', 'bool'),
  fld('icon.size', 'Icon size', 'Name', 'num', { min: 10, max: 60, step: 1, unit: 'px' }),
  fld('title.show', "Show the player's title", 'Name', 'bool'),
  fld('title.size', 'Title size', 'Name', 'num', { min: 8, max: 40, step: 1, unit: 'px' }),
  fld('bar.show', 'Show the health bar', 'Health bar', 'bool'),
  fld('bar.w', 'Width', 'Health bar', 'num', { min: 40, max: 420, step: 1, unit: 'px' }),
  fld('bar.h', 'Height', 'Health bar', 'num', { min: 3, max: 44, step: 1, unit: 'px' }),
  fld('bar.color', 'Colour', 'Health bar', 'choice', { choices: [['team', 'Ally / enemy colours'], ['health', 'Green to red by health'], ['custom', 'Custom']] }),
  fld('bar.allyCol', 'Ally colour', 'Health bar', 'color'),
  fld('bar.enemyCol', 'Enemy colour', 'Health bar', 'color'),
  fld('bar.custom', 'Custom colour', 'Health bar', 'color'),
  fld('bar.border', 'Border', 'Health bar', 'choice', { choices: [['none', 'None'], ['thin', 'Thin'], ['thick', 'Thick']] }),
  fld('bar.bg', 'Dark back', 'Health bar', 'num', { min: 0, max: 1, step: 0.05 }),
  fld('bar.text', 'Text', 'Health bar', 'choice', { choices: [['none', 'Hidden'], ['percent', 'Percent'], ['value', 'Value'], ['both', 'Value and percent']] }),
  fld('bar.textSize', 'Text size', 'Health bar', 'num', { min: 8, max: 30, step: 1, unit: 'px' }),
  fld('res.show', 'Show the ammo bar', 'Ammo bar', 'bool'),
  fld('res.h', 'Height', 'Ammo bar', 'num', { min: 2, max: 8, step: 1, unit: 'px' }),
  fld('res.color', 'Colour', 'Ammo bar', 'color'),
  fld('cast.show', 'Show the cast bar', 'Cast bar', 'bool'),
  fld('cast.h', 'Height', 'Cast bar', 'num', { min: 4, max: 12, step: 1, unit: 'px' }),
  fld('cast.text', 'Skill name on the bar', 'Cast bar', 'bool'),
];
const FIELD_BY_PATH = Object.fromEntries(PLATE_FIELDS.map((f) => [f.path, f]));
const FIELD_GROUPS = [...new Set(PLATE_FIELDS.map((f) => f.group))];
const PART_RE = /^parts\.(icon|name|title|bar|res|cast)\.(dx|dy)$/;
export const defaultProfile = () => ({
  show: true, scaleW: 1, scaleH: 1, opacity: 1, anchor: 'head', offsetY: 0, wall: 'auto',
  fade: { on: false, near: 25, far: 70 }, distScale: false,
  name: { show: true, size: 28, weight: 'bold', color: 'team', custom: '#ffffff', outline: 'soft' },
  icon: { show: true, size: 28 }, title: { show: true, size: 16 },
  bar: { show: true, w: 220, h: 12, color: 'team', custom: '#3fbf5f', allyCol: '#4ade80', enemyCol: '#ff5436', border: 'thin', text: 'none', textSize: 12, bg: 0.75 },
  res: { show: true, h: 5, color: '#e2b84a' }, cast: { show: true, h: 9, text: true },
  parts: { icon: { dx: 0, dy: 0 }, name: { dx: 0, dy: 0 }, title: { dx: 0, dy: 0 }, bar: { dx: 0, dy: 0 }, res: { dx: 0, dy: 0 }, cast: { dx: 0, dy: 0 } },
});
const cloneProfile = (p) => JSON.parse(JSON.stringify(p));
function getPath(o, path) { let c = o; for (const k of path.split('.')) { if (!c || typeof c !== 'object') return undefined; c = c[k]; } return c; }
function setPath(o, path, v) { const ks = path.split('.'); let c = o; for (let i = 0; i < ks.length - 1; i++) { if (!c[ks[i]] || typeof c[ks[i]] !== 'object') c[ks[i]] = {}; c = c[ks[i]]; } c[ks[ks.length - 1]] = v; }
function cleanValue(f, raw, fb) {
  switch (f.kind) {
    case 'bool': return typeof raw === 'boolean' ? raw : fb;
    case 'num': { if (typeof raw !== 'number' || !Number.isFinite(raw)) return fb; const st = f.step || 1; return Math.round(clamp(Math.round(raw / st) * st, f.min, f.max) * 1000) / 1000; }
    case 'choice': return typeof raw === 'string' && f.choices.some(([v]) => v === raw) ? raw : fb;
    default: return typeof raw === 'string' && HEX.test(raw) ? raw.toLowerCase() : fb;
  }
}
/** A profile from what is saved (a flat map of the settings that differ from the built-in look, e.g. { 'bar.h': 14, 'parts.name.dy': -6 }) or from a whole profile. */
export function sanitizeProfile(raw) {
  const p = defaultProfile();
  if (!raw || typeof raw !== 'object') return p;
  const flat = {};
  const walk = (o, pre) => { for (const [k, v] of Object.entries(o)) { const key = pre + k; if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, key + '.'); else flat[key] = v; } };
  walk(raw, '');
  for (const [k, v] of Object.entries(flat)) {
    if (FIELD_BY_PATH[k]) setPath(p, k, cleanValue(FIELD_BY_PATH[k], v, getPath(p, k)));
    else if (PART_RE.test(k)) setPath(p, k, Math.round(num(v, -220, 220, 0)));
  }
  if (p.fade.far <= p.fade.near) p.fade.far = Math.min(150, p.fade.near + 5);
  return p;
}
/** What differs from the built-in look, flat (this is what is saved and synced). */
export function compactProfile(p) {
  const d = defaultProfile(), out = {};
  for (const f of PLATE_FIELDS) { const v = getPath(p, f.path); if (v !== getPath(d, f.path)) out[f.path] = v; }
  for (const id of PLATE_PARTS) for (const a of ['dx', 'dy']) { const v = p.parts[id][a]; if (v) out[`parts.${id}.${a}`] = v; }
  return out;
}
/** The look the old "Numbers and bars" screen made (width, name size, health text...), for players who never opened the nameplate editor. */
function legacyProfile(kind) {
  const p = defaultProfile();
  let h = null; try { h = bound.legacyHs && bound.legacyHs(); } catch { h = null; }
  if (!h) return p;
  const W = { narrow: 150, normal: 220, wide: 290, xwide: 360 }, T = { sm: 22, md: 28, lg: 36 };
  p.show = h.bOn !== false && !(kind === 'ally' && h.pShow === 'enemies') && !(kind === 'enemy' && h.pShow === 'allies') && h.pShow !== 'off';
  const sc = Number(h.bScale); if (Number.isFinite(sc)) { p.scaleW = clamp(sc, 0.4, 3); p.scaleH = clamp(sc, 0.4, 3); }
  const op = Number(h.bOpacity); if (Number.isFinite(op)) p.opacity = clamp(op, 0.2, 1);
  p.name.show = h.bName !== false; p.name.size = T[h.pText] || 28; p.icon.size = p.name.size; p.title.size = Math.round(p.name.size * 0.58);
  if (h.pNameCol === 'player') p.name.color = 'player';
  p.icon.show = h.pIcon !== false; p.title.show = h.pTitle !== false;
  p.bar.w = W[h.pWidth] || 220; p.bar.h = clamp(Math.round(Number(h.bThick) || 12), 3, 44);
  if (h.bMode === 'health' || h.bMode === 'custom') p.bar.color = h.bMode === 'custom' ? 'team' : 'health';
  if (h.bMode === 'custom') { if (HEX.test(h.bAlly || '')) p.bar.allyCol = h.bAlly; if (HEX.test(h.bEnemy || '')) p.bar.enemyCol = h.bEnemy; }
  p.bar.text = h.pHp === 'percent' || h.pHp === 'value' ? h.pHp : 'none';
  return p;
}
let ownPlates = {}, defPlates = {}, draftPlates = {}, plateVer = 1;
const plateCache = {};
export const plateVersion = () => plateVer;
const flatOf = (map, kind) => (map[kind] && typeof map[kind] === 'object' ? map[kind] : null);
const profileFor = (kind, map) => { const f = flatOf(map, kind); return f ? sanitizeProfile(f) : legacyProfile(kind); };
/** The profile in force in the game for a kind: the player's own, else the one staff published, else the look of the old settings. */
export function plateProfile(kind) {
  const k = PLATE_KINDS.includes(kind) ? kind : 'enemy', c = plateCache[k];
  if (c && c.v === plateVer) return c.p;
  const p = profileFor(k, { ...defPlates, ...ownPlates });
  plateCache[k] = { v: plateVer, p };
  return p;
}
const platesLayer = () => (mode === 'all' && editing ? draftPlates : ownPlates);
const cleanPlateMap = (m) => { const out = {}; if (m && typeof m === 'object') for (const k of PLATE_KINDS) if (m[k] && typeof m[k] === 'object') out[k] = compactProfile(sanitizeProfile(m[k])); return out; };
const bumpPlates = () => { plateVer++; if (bound.onPlates) bound.onPlates(); };
function savePlates() { if (mode === 'all' && editing) { bumpPlates(); return; } lsSet(PLATE_KEY, JSON.stringify(ownPlates)); bumpPlates(); push(); }

/** Where each part sits for a profile: { parts: { id: { x, y, w, h, vis } }, bounds }. Coordinates are canvas pixels relative to the anchor (y grows downwards, the stack grows up). */
export function plateLayout(p, ctx) {
  const c = { nameW: 0, hasIcon: true, hasTitle: true, ...ctx };
  const o = p.parts, bar = p.bar, nm = p.name;
  const fr = bar.border === 'none' ? 0 : bar.border === 'thick' ? 4 : 2;
  const parts = {};
  let top = 0, carry = { x: 0, y: 0 };
  if (bar.show) {
    const w = bar.w + fr * 2, h = bar.h + fr * 2;
    parts.bar = { x: -w / 2 + o.bar.dx, y: -h + o.bar.dy, w, h, vis: true };
    top = -h; carry = { x: o.bar.dx, y: o.bar.dy };
  } else parts.bar = { x: 0, y: 0, w: 0, h: 0, vis: false };
  const gapAbove = bar.show ? 8 : 0;
  if (p.title.show && c.hasTitle) {
    const h = p.title.size, w = Math.min(PLATE_CW - 16, Math.max(40, c.titleW || h * 4.5));
    const y0 = top - gapAbove - h;
    parts.title = { x: -w / 2 + carry.x + o.title.dx, y: y0 + carry.y + o.title.dy, w, h, vis: true };
    top = y0; carry = { x: carry.x + o.title.dx, y: carry.y + o.title.dy };
  } else parts.title = { x: 0, y: top, w: 0, h: 0, vis: false };
  const showName = nm.show, showIcon = p.icon.show && c.hasIcon;
  const nameW = Math.min(PLATE_CW - 24, Math.max(10, c.nameW || nm.size * 4));
  const rowH = Math.max(showName ? nm.size : 0, showIcon ? p.icon.size : 0);
  const gapName = (p.title.show && c.hasTitle) ? 4 : gapAbove;
  const rowTop = top - gapName - rowH;
  const gap = 6, group = (showIcon ? p.icon.size : 0) + (showIcon && showName ? gap : 0) + (showName ? nameW : 0);
  let gx = -group / 2;
  if (showIcon) { parts.icon = { x: gx + carry.x + o.icon.dx, y: rowTop + (rowH - p.icon.size) / 2 + carry.y + o.icon.dy, w: p.icon.size, h: p.icon.size, vis: true }; gx += p.icon.size + gap; }
  else parts.icon = { x: 0, y: rowTop, w: 0, h: 0, vis: false };
  if (showName) parts.name = { x: gx + carry.x + o.name.dx, y: rowTop + (rowH - nm.size) / 2 + carry.y + o.name.dy, w: nameW, h: nm.size, vis: true };
  else parts.name = { x: 0, y: rowTop, w: 0, h: 0, vis: false };
  // the icon is attached to the name: moving the name carries it
  if (showIcon && showName) { parts.icon.x += o.name.dx; parts.icon.y += o.name.dy; }
  // the ammo bar and the cast bar hang below the health bar (the same width), the cast bar under the ammo bar
  {
    const fw = bar.w + fr * 2, bx = (bar.show ? o.bar.dx : 0), by = (bar.show ? o.bar.dy : 0);
    let yy = by + 3;
    if (p.res.show) { parts.res = { x: -fw / 2 + bx + o.res.dx, y: yy + o.res.dy, w: fw, h: p.res.h, vis: true }; yy += p.res.h + 2 + o.res.dy; } else parts.res = { x: 0, y: yy, w: 0, h: 0, vis: false };
    if (p.cast.show) parts.cast = { x: -fw / 2 + bx + o.cast.dx, y: yy + o.cast.dy, w: fw, h: p.cast.h, vis: true }; else parts.cast = { x: 0, y: yy, w: 0, h: 0, vis: false };
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const id of PLATE_PARTS) { const r = parts[id]; if (!r.vis) continue; x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h); }
  return { parts, bounds: x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } };
}
/** Which parts move with a part when it is dragged (they hang from it). */
const DESCENDANTS = { bar: ['title', 'name', 'icon', 'res', 'cast'], title: ['name', 'icon'], name: ['icon'], icon: [], res: ['cast'], cast: [] };
const fontOf = (px, weight) => `${weight === 'normal' ? '600' : weight === 'heavy' ? '900' : '700'} ${px}px system-ui, "Segoe UI Emoji", sans-serif`;
function nameFill(g, text, cx, color, ns, x0) {
  const st = bound.profStyles ? bound.profStyles().find((x) => x.id === ns) : null;
  if (!st || !st.stops) return color;
  const w = g.measureText(text).width / 2, gr = g.createLinearGradient(cx - w, 0, cx + w, 0);
  st.stops.forEach((c, i) => gr.addColorStop(st.stops.length === 1 ? 0 : i / (st.stops.length - 1), c));
  void x0; return gr;
}
/** Draw a nameplate onto a canvas (every player's plate in the game, and the editor's preview, k = zoom). Returns the layout it used. */
export function drawPlate(cv, d) {
  const p = d.prof || plateProfile(d.kind), k = d.k || 1, kind = d.kind || 'enemy';
  const o = d.pf && typeof d.pf === 'object' ? d.pf : {};
  if (cv.width !== PLATE_CW * k || cv.height !== PLATE_CH * k) { cv.width = PLATE_CW * k; cv.height = PLATE_CH * k; }
  const g = cv.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
  g.setTransform(k, 0, 0, k, PLATE_AX * k, PLATE_AY * k);
  g.globalAlpha = p.opacity; g.lineJoin = 'round'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  const hasIcon = !!o.i, title = o.t ? String(o.t).toUpperCase() : '';
  g.font = fontOf(p.name.size, p.name.weight);
  const nameText = String(d.name || '');
  const nameW = g.measureText(nameText).width + 2;
  g.font = fontOf(p.title.size, 'bold');
  const titleW = title ? g.measureText(title).width + 2 : 0;
  const L = plateLayout(p, { nameW, hasIcon, hasTitle: !!title, titleW });
  const frac = clamp((d.hp || 0) / (d.mh || 100), 0, 1);
  const teamCol = kind === 'enemy' ? '#ff7a62' : kind === 'me' ? '#6fa3ff' : '#4ade80';
  // the bar
  const B = L.parts.bar;
  if (B.vis) {
    const fr = p.bar.border === 'none' ? 0 : p.bar.border === 'thick' ? 4 : 2;
    g.fillStyle = `rgba(0,0,0,${p.bar.bg})`; g.fillRect(B.x, B.y, B.w, B.h);
    if (p.bar.border === 'thick') { g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1; g.strokeRect(B.x + 0.5, B.y + 0.5, B.w - 1, B.h - 1); }
    g.fillStyle = p.bar.color === 'custom' ? p.bar.custom : p.bar.color === 'health' ? (frac > 0.5 ? '#4ade80' : frac > 0.25 ? '#facc15' : '#f87171') : kind === 'enemy' ? p.bar.enemyCol : p.bar.allyCol;
    g.fillRect(B.x + fr, B.y + fr, (B.w - fr * 2) * frac, B.h - fr * 2);
    if (p.bar.text !== 'none') {
      const ts = Math.min(p.bar.textSize, Math.max(8, B.h));
      const t = p.bar.text === 'percent' ? `${Math.round(frac * 100)}%` : p.bar.text === 'value' ? String(Math.ceil(d.hp || 0)) : `${Math.ceil(d.hp || 0)} · ${Math.round(frac * 100)}%`;
      g.font = fontOf(ts, 'bold'); g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.85)'; g.fillStyle = '#fff';
      const ty = B.y + B.h / 2 + ts * 0.35; g.strokeText(t, B.x + B.w / 2, ty); g.fillText(t, B.x + B.w / 2, ty);
    }
  }
  // the ammo bar (rounds left) and the cast bar (the skill someone is using now, or has armed and not yet fired)
  const R = L.parts.res;
  if (R.vis && typeof d.am === 'number' && d.am >= 0) {
    g.fillStyle = 'rgba(0,0,0,.7)'; g.fillRect(R.x, R.y, R.w, R.h);
    g.fillStyle = d.am <= d.amMax * 0.2 ? '#f87171' : p.res.color; g.fillRect(R.x + 1, R.y + 1, (R.w - 2) * clamp(d.am / Math.max(1, d.amMax || 30), 0, 1), Math.max(1, R.h - 2));
  }
  const C = L.parts.cast;
  if (C.vis && d.cast) {
    const cs = d.cast, pulse = cs.armed ? 0.75 + 0.25 * Math.sin((d.now || 0) * 8) : 1;
    g.fillStyle = 'rgba(0,0,0,.75)'; g.fillRect(C.x, C.y, C.w, C.h);
    g.fillStyle = cs.armed ? `rgba(255,170,60,${pulse})` : '#e2b84a'; g.fillRect(C.x + 1, C.y + 1, (C.w - 2) * clamp(cs.p, 0, 1), Math.max(1, C.h - 2));
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1; g.strokeRect(C.x + 0.5, C.y + 0.5, C.w - 1, C.h - 1);
    if (p.cast.text && cs.name) {
      const ts = Math.max(8, C.h - 1);
      g.font = fontOf(ts, 'bold'); g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.9)'; g.fillStyle = '#fff';
      const label = cs.armed ? `${cs.name} (armed)` : cs.name, ty = C.y + C.h / 2 + ts * 0.35; g.strokeText(label, C.x + C.w / 2, ty, C.w - 6); g.fillText(label, C.x + C.w / 2, ty, C.w - 6);
    }
  }
  // the title
  const T = L.parts.title;
  if (T.vis) {
    g.font = fontOf(p.title.size, 'bold'); g.lineWidth = Math.max(3, p.title.size * 0.22); g.strokeStyle = 'rgba(0,0,0,.8)'; g.fillStyle = HEX.test(o.tc || '') ? o.tc : '#fff';
    const ty = T.y + T.h * 0.82; g.strokeText(title, T.x + T.w / 2, ty); g.fillText(title, T.x + T.w / 2, ty);
  }
  // the icon
  const I = L.parts.icon;
  if (I.vis) { g.font = `${Math.round(p.icon.size * 0.86)}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",system-ui,sans-serif`; g.fillStyle = '#fff'; g.fillText(o.i, I.x + I.w / 2, I.y + I.h * 0.84); }
  // the name
  const N = L.parts.name;
  if (N.vis) {
    g.font = fontOf(p.name.size, p.name.weight);
    const own = p.name.color === 'player';
    const color = p.name.color === 'custom' ? p.name.custom : own && HEX.test(o.nc || '') ? o.nc : teamCol;
    const ns = own ? o.ns : '';
    const cx = N.x + N.w / 2, ty = N.y + N.h * 0.82;
    g.save();
    if (ns === 'outline') { g.lineWidth = 8; g.strokeStyle = '#000'; g.strokeText(nameText, cx, ty, N.w); g.lineWidth = 4; g.strokeStyle = '#e2b84a'; g.strokeText(nameText, cx, ty, N.w); }
    else if (p.name.outline === 'strong') { g.lineWidth = Math.max(5, p.name.size * 0.3); g.strokeStyle = '#000'; g.strokeText(nameText, cx, ty, N.w); }
    else if (p.name.outline === 'soft') { g.lineWidth = Math.max(3, p.name.size * 0.18); g.strokeStyle = 'rgba(0,0,0,.8)'; g.strokeText(nameText, cx, ty, N.w); }
    if (ns === 'glow') { g.shadowColor = color; g.shadowBlur = 14; }
    g.fillStyle = nameFill(g, nameText, cx, color, ns);
    g.fillText(nameText, cx, ty, N.w);
    g.restore();
  }
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1;
  return L;
}
/** Everything about how big the plate's sprite is in the world and where it hangs, for the game's render loop. */
export function plateWorld(p, dist) {
  let ds = 1, a = p.opacity;
  if (p.distScale && dist > 0) ds = clamp(p.fade.near > 0 ? Math.max(0.35, Math.min(1, 12 / Math.max(12, dist))) : 1, 0.35, 1);
  if (p.fade.on && dist > p.fade.near) a *= clamp(1 - (dist - p.fade.near) / Math.max(1, p.fade.far - p.fade.near), 0, 1);
  return { w: PLATE_CW * PLATE_PX * p.scaleW * ds, h: PLATE_CH * PLATE_PX * p.scaleH * ds, y: (p.anchor === 'feet' ? 0.25 : 2.02) + p.offsetY * PLATE_PX, alpha: a, cy: (PLATE_CH - PLATE_AY) / PLATE_CH };
}

// ------------------------------------------------------------------ skins (the look of the whole HUD)
const SKINS = [
  { id: 'classic', name: 'Classic', desc: 'Gold-trimmed frames in the default spots.', place: {} },
  { id: 'arena', name: 'Arena', desc: 'Health and ammo flank the skill bar at the bottom; everything else where it was.', place: { bl: [0.19, 0.92, 1], ammo: [0.81, 0.92, 1], spells: [0.5, 0.92, 1], status: [0.19, 0.8, 1], ping: [0.94, 0.975, 0.9] } },
  { id: 'minimal', name: 'Minimal', desc: 'Flat, thin and quiet. Everything small and tucked into the corners.', place: { topbar: [0.5, 0.045, 0.8], roster: [0.08, 0.08, 0.8], rangestats: [0.09, 0.3, 0.8], killfeed: [0.92, 0.07, 0.8], status: [0.1, 0.86, 0.8], bl: [0.1, 0.95, 0.8], ammo: [0.92, 0.94, 0.8], spells: [0.5, 0.95, 0.8], ping: [0.94, 0.985, 0.8] } },
  { id: 'glass', name: 'Glass', desc: 'Frosted cyan glass with the health and ammo beside the skill bar.', place: { bl: [0.17, 0.92, 1], ammo: [0.83, 0.92, 1], spells: [0.5, 0.93, 1], status: [0.17, 0.8, 1] } },
  { id: 'compact', name: 'Compact', desc: 'Small and out of the way. Maximum screen for the fight.', place: { topbar: [0.5, 0.045, 0.75], roster: [0.07, 0.09, 0.75], rangestats: [0.08, 0.3, 0.75], killfeed: [0.93, 0.09, 0.75], bl: [0.1, 0.95, 0.75], ammo: [0.93, 0.95, 0.75], spells: [0.5, 0.955, 0.75], status: [0.1, 0.87, 0.75], ping: [0.95, 0.99, 0.75] } },
];
function setSkinId(id) { skin = id; document.body.dataset.hudStyle = id; }

// ------------------------------------------------------------------ state
let layout = {};   // what this player changed (an entry, even an empty one, overrides the default for that part)
let def = {};      // the default staff published for everyone
let draft = {};    // the owner's unpublished edits to the default ("Everyone" mode)
let draftSkin = null;
let defSkin = '';
let hadOwn = false;
let mode = 'me';   // 'me' | 'all'
let editing = false, refreshAll = () => {}, editApi = null;
let skin = 'classic';
let grid = { show: false, snap: true, size: 16, elems: true };
{
  const raw = lsGet(KEY) || lsGet(KEY_V1);
  try { layout = cleanMap(JSON.parse(raw || '{}')); } catch { layout = {}; }
  if (lsGet(KEY_V1) && !lsGet(KEY)) lsSet(KEY, JSON.stringify(layout)); // old pixel layouts become fractions once
  hadOwn = Object.keys(layout).length > 0;
  ownPlates = cleanPlateMap(jget(PLATE_KEY, {}));
  const s = lsGet(SKIN_KEY); if (s && SKINS.some((x) => x.id === s)) skin = s;
  grid = { ...grid, ...(jget(GRID_KEY, {}) || {}) };
  const c = jget(DEF_CACHE, null);
  if (c && typeof c === 'object') { def = cleanMap(c.layout); defPlates = cleanPlateMap(c.nameplates); if (SKINS.some((x) => x.id === c.skin)) defSkin = c.skin; }
}
const saveGrid = () => lsSet(GRID_KEY, JSON.stringify(grid));
const view = () => (mode === 'all' && editing ? draft : { ...def, ...layout });
const eff = (id) => view()[id] || {};
const layer = () => (mode === 'all' && editing ? draft : layout);
const isOwn = (id) => id in layer();
const get = (id) => ({ fx: 0, fy: 0, s: 1, op: 1, fs: 1, w: 0, h: 0, z: 0, hide: false, bga: 0.8, bdw: 1, rad: -1, sh: 0, opt: {}, ...eff(id) });
const skinNow = () => (mode === 'all' && editing ? (draftSkin ?? defSkin) || 'classic' : lsGet(SKIN_KEY) && SKINS.some((x) => x.id === lsGet(SKIN_KEY)) ? lsGet(SKIN_KEY) : defSkin || 'classic');
const hasDefault = () => Object.keys(def).length > 0 || Object.keys(defPlates).length > 0 || !!defSkin;

// ------------------------------------------------------------------ server: default for everyone, and the player's own copy
let bound = { token: () => '', account: () => null, onStyle: () => {}, openPlates: null };
/** main.js hands over what the editor needs from the game: the sign-in, how to apply a synced look, and what the 3D gun, the plates and the sample data need. */
export function hudBind(b) { bound = { ...bound, ...b }; }
let pushTimer = 0;
const styleOut = () => { const st = jget('aimarena.hudstyle', null); return { ...(st && typeof st === 'object' ? st : {}), plates: ownPlates, skin: lsGet(SKIN_KEY) || '' }; };
function push() {
  if (!bound.token()) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    fetch('/api/hudmine', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + bound.token() }, body: JSON.stringify({ layout, style: styleOut() }) }).catch(() => {});
  }, 900);
}
/** Public so the "Numbers and bars" screen can ask for its look to be synced too. */
export const hudSyncSoon = push;
/** After sign-in: take the account's saved HUD (or send this browser's up the first time). */
let pulledFor = '';
export async function hudPull() {
  const tk = bound.token();
  if (!tk || tk === pulledFor) return;
  pulledFor = tk;
  try {
    const j = await (await fetch('/api/hudmine', { headers: { Authorization: 'Bearer ' + tk }, cache: 'no-store' })).json();
    if (!j || !j.ok) return;
    if (j.has) {
      layout = cleanMap(j.layout || {}); hadOwn = Object.keys(layout).length > 0;
      lsSet(KEY, JSON.stringify(layout));
      if (j.style && typeof j.style === 'object') {
        const { plates, skin: sk, ...rest } = j.style;
        if (plates && typeof plates === 'object') { ownPlates = cleanPlateMap(plates); lsSet(PLATE_KEY, JSON.stringify(ownPlates)); bumpPlates(); }
        if (typeof sk === 'string' && SKINS.some((x) => x.id === sk)) { lsSet(SKIN_KEY, sk); skin = sk; }
        lsSet('aimarena.hudstyle', JSON.stringify(rest)); bound.onStyle(rest);
      }
      applyHudLayout(); if (editing) refreshAll();
    } else if (hadOwn || lsGet('aimarena.hudstyle') || Object.keys(ownPlates).length) push();
  } catch { /* offline: keep what this browser has */ }
}
/** The layout staff published for everyone: parts the player never touched follow it. The map also carries `nameplates` and `hudskin`. */
export function setHudDefault(d) {
  def = cleanMap(d); defPlates = cleanPlateMap(d && d.nameplates);
  defSkin = d && d.hudskin && SKINS.some((x) => x.id === d.hudskin.id) ? d.hudskin.id : '';
  lsSet(DEF_CACHE, JSON.stringify({ layout: def, nameplates: defPlates, skin: defSkin }));
  bumpPlates(); applyHudLayout(); if (editing) refreshAll();
}
const canPublish = () => { const a = bound.account(); return !!a && (a.owner || (Array.isArray(a.powers) && a.powers.includes('hudall'))); };
const persist = () => { if (mode === 'all' && editing) return; hadOwn = Object.keys(layout).length > 0; lsSet(KEY, JSON.stringify(layout)); push(); };

// ------------------------------------------------------------------ styles of the editor (the chrome copies MMO Arena's Edit HUD and nameplate editor)
const css = document.createElement('style');
css.textContent = `
.hl-hide { display:none !important; }
.hl-force { display:block !important; }
.hl-col, .hl-col :not(i) { color:var(--hl-col) !important; }
.hl-sized { box-sizing:border-box; }
#roster.hl-sized, #killfeed.hl-sized, #sb.hl-sized, #rangestats.hl-sized, #toast.hl-sized { overflow:hidden; }
#spells.hl-sized, #topbar.hl-sized { justify-content:space-around; } #status.hl-sized { align-content:flex-start; }
#killfeed.hl-sized div { text-align:right; }
#banner.hl-item { left:50%; right:auto; transform:translateX(-50%); width:max-content; max-width:92vw; } #banner.hl-item.hl-sized { max-width:none; }
.hl-o-spells-gap-none { gap:0 !important; } .hl-o-spells-gap-tight { gap:5px !important; } .hl-o-spells-gap-wide { gap:30px !important; } .hl-o-spells-gap-huge { gap:60px !important; }
.hl-o-spells-names-hide .nm, .hl-o-spells-keys-hide .key, .hl-o-roster-bars-hide .bar, .hl-o-topbar-round-hide #rd, .hl-o-ammo-label-hide small, .hl-o-bl-bar-hide #hpbar { display:none !important; }
.hl-o-killfeed-lines-compact div { padding:1px 6px !important; margin-bottom:1px !important; font-size:12px; } .hl-o-killfeed-lines-spaced div { margin-bottom:10px !important; }
.hl-o-killfeed-lines-bare div, .hl-o-topbar-scores-bare .sc { background:none !important; border-color:transparent !important; text-shadow:0 2px 5px #000, 0 0 8px #000; }
.hl-o-roster-lines-compact .r { margin:1px 0 !important; } .hl-o-roster-lines-spaced .r { margin:8px 0 !important; }
/* skins */
body[data-hud-style=arena] #bl, body[data-hud-style=arena] #ammo, body[data-hud-style=arena] .spell, body[data-hud-style=arena] #roster, body[data-hud-style=arena] .sc { border-color:#a7822f; box-shadow:0 2px 14px rgba(0,0,0,.7), inset 0 0 0 1px rgba(255,220,150,.18); }
body[data-hud-style=minimal] #bl, body[data-hud-style=minimal] #ammo, body[data-hud-style=minimal] #roster, body[data-hud-style=minimal] #rangestats, body[data-hud-style=minimal] .sc, body[data-hud-style=minimal] #killfeed div { background:rgba(10,11,15,.55) !important; border:1px solid rgba(255,255,255,.12) !important; box-shadow:none !important; border-radius:4px !important; backdrop-filter:none !important; }
body[data-hud-style=minimal] .spell { border-radius:4px; box-shadow:none; } body[data-hud-style=minimal] .spell .nm { display:none; } body[data-hud-style=minimal] #hpfill { box-shadow:none; }
body[data-hud-style=glass] #bl, body[data-hud-style=glass] #ammo, body[data-hud-style=glass] #roster, body[data-hud-style=glass] #rangestats, body[data-hud-style=glass] .sc, body[data-hud-style=glass] #killfeed div { background:linear-gradient(135deg,rgba(60,90,120,.42),rgba(20,30,48,.5)) !important; backdrop-filter:blur(8px); border:1px solid rgba(140,225,255,.5) !important; border-radius:14px !important; box-shadow:0 6px 20px rgba(0,30,60,.5), inset 0 1px 0 rgba(255,255,255,.25) !important; }
body[data-hud-style=glass] .spell { border:1px solid rgba(140,225,255,.55); border-radius:12px; background:rgba(10,20,40,.55); box-shadow:inset 0 0 12px rgba(120,220,255,.18); }
body[data-hud-style=glass] #hpbar { border-color:rgba(140,225,255,.4); border-radius:8px; } body[data-hud-style=glass] #hpfill { border-radius:8px; }
body[data-hud-style=compact] #bl { padding:6px 10px 8px; } body[data-hud-style=compact] .spell .nm { display:none; } body[data-hud-style=compact] #roster { padding:5px 8px; }
/* the editor */
body.hl-edit #hud { z-index:60; }
body.hl-edit #hs, body.hl-edit #xh { z-index:140; }
body.hl-edit .hl-item { pointer-events:auto !important; outline:2px dashed rgba(255,210,74,.85); outline-offset:3px; cursor:move; min-width:60px; min-height:26px; touch-action:none; user-select:none; }
body.hl-edit #crosshair.hl-item { min-width:0; min-height:0; } body.hl-edit .hl-item.hl-fixed { cursor:default; }
body.hl-edit .hl-item * { pointer-events:none !important; }
body.hl-edit .hl-item.hl-sel { outline-color:#fff; box-shadow:0 0 0 2px rgba(255,210,74,.6); }
body.hl-edit .hl-item.hl-multi { outline:2px solid #8fe6ff; }
body.hl-edit .hl-item::after { content:attr(data-label); position:absolute; left:0; top:-20px; padding:1px 7px; border-radius:4px; background:#ffd24a; color:#2a1900; font:700 10px var(--serif,Georgia,serif); white-space:nowrap; pointer-events:none; z-index:3; text-shadow:none; letter-spacing:0; text-transform:none; }
body.hl-edit.hl-edit-all .hl-item { outline-color:rgba(110,231,255,.9); } body.hl-edit.hl-edit-all .hl-item::after { background:#6ee7ff; }
body.hl-edit.hl-dragging, body.hl-edit.hl-dragging * { cursor:grabbing !important; }
body.hl-edit #rangestats { display:flex !important; }
body.hl-edit .hl-hide { display:block !important; opacity:.3 !important; outline-style:dotted; }
body.hl-edit #hdr { display:none !important; }
body.hl-edit #ammo.hl-item, body.hl-edit #bl.hl-item, body.hl-edit #spells.hl-item { min-width:60px; }
#viewmodel { position:fixed; left:0; top:0; width:200px; height:140px; display:none; background:rgba(255,210,74,.05); z-index:61; } body.hl-edit #viewmodel { display:block; }
#viewmodel.hl-hide { display:block !important; }
#hl-dmgbox { position:fixed; left:38%; top:28%; width:24%; height:22%; display:none; z-index:61; background:rgba(255,210,74,.05); }
body.hl-edit #hl-dmgbox { display:block; pointer-events:auto; outline:2px dashed rgba(255,210,74,.85); outline-offset:3px; cursor:pointer; }
body.hl-edit #hl-dmgbox::after { content:attr(data-label); position:absolute; left:0; top:-20px; padding:1px 7px; border-radius:4px; background:#ffd24a; color:#2a1900; font:700 10px var(--serif,Georgia,serif); }
body.hl-edit #hl-dmgbox.hl-sel { outline-color:#fff; }
#hud-edit-bar { position:fixed; top:14px; right:14px; z-index:150; width:min(262px, calc(100vw - 24px)); font:600 13px var(--serif,Georgia,serif); color:#e9dcc0; }
#hud-edit-bar * { box-sizing:border-box; }
#hud-edit-bar .he-panel { max-height:calc(100vh - 28px); max-height:calc(100dvh - 28px); overflow:auto; padding:12px 16px; border:2px solid #6b5a35; border-radius:14px; background:linear-gradient(180deg,rgba(40,34,28,.97),rgba(14,12,10,.97)); box-shadow:0 14px 40px rgba(0,0,0,.8), 0 0 24px rgba(201,162,74,.15); display:flex; flex-direction:column; gap:9px; scrollbar-width:thin; scrollbar-color:#6b5a35 transparent; }
#hud-edit-bar .he-head { display:flex; align-items:center; gap:8px; flex-wrap:wrap; } #hud-edit-bar .he-head b { font-size:17px; letter-spacing:3px; color:#e9c872; text-transform:uppercase; }
#hud-edit-bar .he-saved { margin-left:auto; font-size:11px; color:#7fe08a; opacity:0; transition:opacity .25s; } #hud-edit-bar .he-saved.on { opacity:1; }
#hud-edit-bar .he-sub { font:11px/1.3 system-ui; color:#8b8372; }
#hud-edit-bar .he-row { display:flex; align-items:center; gap:8px 12px; flex-wrap:wrap; }
#hud-edit-bar button { padding:7px 12px; border-radius:8px; border:1px solid #6b5a35; background:#1d1b20; color:#e9dcc0; cursor:pointer; font:600 12px var(--serif,Georgia,serif); }
#hud-edit-bar button:hover:not(:disabled) { border-color:#e2b84a; } #hud-edit-bar button:disabled { opacity:.45; cursor:default; }
#hud-edit-bar button.primary { background:linear-gradient(#f0c260,#b0781c); color:#2a1900; border-color:#5c3d08; }
#hud-edit-bar button.on { background:#2a6f82; border-color:#8fe6ff; color:#fff; }
#hud-edit-bar button.sq { padding:4px 8px; min-width:30px; font-size:14px; line-height:1; }
#hud-edit-bar label { display:flex; align-items:center; gap:6px; color:#cfc6b2; }
#hud-edit-bar select, #hud-edit-bar input[type=number], #hud-edit-bar textarea { padding:4px 6px; background:#14161c; color:#e9dcc0; border:1px solid #6b5a35; border-radius:6px; font:inherit; }
#hud-edit-bar input[type=range] { flex:1; min-width:0; accent-color:#e2b84a; } #hud-edit-bar input[type=color] { width:36px; height:24px; padding:0; border:1px solid #6b5a35; background:none; }
#hud-edit-bar input[type=number] { width:64px; }
#hud-edit-bar small { color:#8b8372; font:11px/1.25 system-ui; }
#hud-edit-bar .he-list { display:grid; grid-template-columns:1fr 1fr; gap:4px; max-height:44vh; overflow:auto; }
#hud-edit-bar .he-item { padding:5px 8px; text-align:left; font-size:11px; } #hud-edit-bar .he-item.on { background:#2a6f82; border-color:#8fe6ff; color:#fff; } #hud-edit-bar .he-item.multi { border-color:#8fe6ff; } #hud-edit-bar .he-item i { font-style:normal; color:#e9c872; }
#hud-edit-bar .he-moved { font:11px/1.3 system-ui; color:#8b8372; }
#hud-edit-bar .he-more > summary { cursor:pointer; color:#cfc6b2; } #hud-edit-bar .he-more { display:grid; gap:8px; }
#hud-edit-bar .he-pop { position:absolute; top:0; right:calc(100% + 10px); width:min(330px, calc(100vw - 290px)); max-height:calc(100vh - 28px); max-height:calc(100dvh - 28px); overflow:auto; padding:12px 14px; border:2px solid #6b5a35; border-radius:14px; background:linear-gradient(180deg,rgba(40,34,28,.97),rgba(14,12,10,.97)); box-shadow:0 14px 40px rgba(0,0,0,.8); scrollbar-width:thin; scrollbar-color:#6b5a35 transparent; }
#hud-edit-bar .he-pop.hidden { display:none; }
#hud-edit-bar .he-pop-head { display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; gap:8px; } #hud-edit-bar .he-pop-head b { color:#e9c872; font-size:15px; }
#hud-edit-bar .he-sel { display:grid; gap:8px; } #hud-edit-bar .he-opts { display:grid; gap:6px; padding-top:6px; border-top:1px solid #3d3626; } #hud-edit-bar .he-opts > label { justify-content:space-between; }
#hud-edit-bar .he-opts h5 { margin:2px 0 0; font:700 11px var(--serif,Georgia,serif); letter-spacing:2px; text-transform:uppercase; color:#a99d82; }
#hud-edit-bar .he-v { width:44px; text-align:right; color:#a99d82; font-size:11px; flex:none; }
#hud-edit-bar .he-owner { display:grid; gap:6px; padding:8px 10px; border:1px solid #3d7a8a; border-radius:10px; background:rgba(110,231,255,.06); } #hud-edit-bar .he-owner.hidden { display:none; }
#hud-edit-bar .he-owner-h { font-weight:700; letter-spacing:1px; text-transform:uppercase; color:#8fe6ff; font-size:12px; } #hud-edit-bar .he-owner small { display:block; }
#hud-edit-bar button.he-mode.on { background:#2a6f82; border-color:#8fe6ff; color:#fff; }
#hud-edit-bar textarea { width:100%; height:70px; font:11px/1.3 ui-monospace,Menlo,monospace; resize:vertical; user-select:text; }
#hl-grid { position:fixed; inset:0; z-index:120; pointer-events:none; background-image:linear-gradient(rgba(255,210,74,.10) 1px,transparent 1px),linear-gradient(90deg,rgba(255,210,74,.10) 1px,transparent 1px); background-size:var(--g,16px) var(--g,16px); }
#hl-grid::before, #hl-grid::after { content:''; position:absolute; background:rgba(255,210,74,.35); } #hl-grid::before { left:50%; top:0; bottom:0; width:1px; } #hl-grid::after { top:50%; left:0; right:0; height:1px; }
#hl-guides div { position:fixed; z-index:125; pointer-events:none; background:#ff4fd8; box-shadow:0 0 6px #ff4fd8; }
.hl-hd { position:fixed; z-index:130; width:12px; height:12px; margin:-6px 0 0 -6px; background:#ffd24a; border:2px solid #2b1d03; border-radius:3px; touch-action:none; }
.hl-hd[data-c=nw], .hl-hd[data-c=se] { cursor:nwse-resize; } .hl-hd[data-c=ne], .hl-hd[data-c=sw] { cursor:nesw-resize; } .hl-hd[data-c=n], .hl-hd[data-c=s] { cursor:ns-resize; } .hl-hd[data-c=e], .hl-hd[data-c=w] { cursor:ew-resize; }
.hl-hd[data-c=n], .hl-hd[data-c=s], .hl-hd[data-c=e], .hl-hd[data-c=w] { background:#2b1d03; border-color:#ffd24a; }
#hl-tour { position:fixed; left:50%; bottom:22px; transform:translateX(-50%); z-index:160; width:min(460px, calc(100vw - 24px)); padding:12px 16px; border:2px solid #e2b84a; border-radius:14px; background:linear-gradient(180deg,rgba(40,34,28,.98),rgba(14,12,10,.98)); box-shadow:0 14px 40px rgba(0,0,0,.8); color:#e9dcc0; font:600 13px/1.4 var(--serif,Georgia,serif); display:grid; gap:8px; }
#hl-tour b { color:#e9c872; letter-spacing:2px; text-transform:uppercase; font-size:12px; } #hl-tour .he-row { display:flex; gap:8px; justify-content:flex-end; align-items:center; } #hl-tour small { margin-right:auto; color:#8b8372; font:11px system-ui; }
#hl-tour button { padding:6px 12px; border-radius:8px; border:1px solid #6b5a35; background:#1d1b20; color:#e9dcc0; cursor:pointer; font:600 12px var(--serif,Georgia,serif); } #hl-tour button.primary { background:linear-gradient(#f0c260,#b0781c); color:#2a1900; border-color:#5c3d08; }
@media (max-width:700px) { #hud-edit-bar { width:min(240px, calc(100vw - 16px)); right:8px; top:8px; } #hud-edit-bar .he-pop { right:auto; left:auto; top:100%; width:100%; margin-top:8px; } }
/* nameplate editor */
.npe { position:fixed; inset:0; z-index:9800; display:flex; background:rgba(8,10,15,.86); color:#e8e2d0; font:13px/1.35 system-ui, sans-serif; user-select:none; }
.npe * { box-sizing:border-box; }
.npe-stage { position:relative; flex:1; min-width:0; overflow:hidden; touch-action:none; }
.npe-fig { position:absolute; opacity:.9; pointer-events:none; } .npe-ground { position:absolute; border-radius:50%; background:radial-gradient(closest-side, rgba(255,255,255,.18), rgba(255,255,255,0)); border:1px solid rgba(255,255,255,.14); pointer-events:none; }
.npe-cv { position:absolute; pointer-events:none; } .npe-limit { position:absolute; border:1px dashed rgba(255,255,255,.12); pointer-events:none; }
.npe-over { position:absolute; inset:0; }
.npe-box { position:absolute; border:1px dashed rgba(255,255,255,.35); border-radius:2px; cursor:move; outline:none; }
.npe-box:hover { border-color:rgba(255,255,255,.8); background:rgba(255,255,255,.07); } .npe-box.sel { border:1px solid #ffd24a; background:rgba(255,210,74,.10); } .npe-box:focus-visible { border:2px solid #7fd4ff; }
.npe-box b { position:absolute; left:0; bottom:100%; font:600 10px/12px system-ui; color:#ffd24a; background:rgba(0,0,0,.65); padding:0 4px; border-radius:2px; white-space:nowrap; display:none; pointer-events:none; } .npe-box:hover b, .npe-box.sel b { display:block; }
.npe-plate { position:absolute; border:1px dashed rgba(255,210,74,.55); pointer-events:none; } .npe-plate.sel { border:1px solid #ffd24a; }
.npe-plate b { position:absolute; right:0; bottom:100%; font:600 10px/12px system-ui; color:#ffd24a; background:rgba(0,0,0,.65); padding:0 4px; border-radius:2px; }
.npe-handle { position:absolute; width:12px; height:12px; margin:-6px 0 0 -6px; background:#ffd24a; border:1px solid #000; border-radius:2px; touch-action:none; z-index:3; }
.npe-handle.plate { background:#7fd4ff; width:14px; height:14px; margin:-7px 0 0 -7px; border-radius:50%; cursor:nwse-resize; }
.npe-handle[data-c=n], .npe-handle[data-c=s] { cursor:ns-resize; } .npe-handle[data-c=e], .npe-handle[data-c=w] { cursor:ew-resize; } .npe-handle[data-c=nw], .npe-handle[data-c=se] { cursor:nwse-resize; } .npe-handle[data-c=ne], .npe-handle[data-c=sw] { cursor:nesw-resize; }
.npe-anchor { position:absolute; height:0; border-top:1px dashed rgba(127,212,255,.75); cursor:ns-resize; } .npe-anchor::before { content:''; position:absolute; left:50%; top:-9px; width:0; height:18px; border-left:1px solid rgba(127,212,255,.9); }
.npe-anchor i { position:absolute; left:50%; top:-8px; width:16px; height:16px; margin-left:-8px; border-radius:50%; border:2px solid #7fd4ff; background:rgba(127,212,255,.25); cursor:ns-resize; }
.npe-anchor span { position:absolute; right:0; top:-16px; font:600 10px/12px system-ui; color:#7fd4ff; pointer-events:none; }
.npe-guide { position:absolute; background:#ff4fd8; pointer-events:none; z-index:4; box-shadow:0 0 4px #ff4fd8; }
.npe-hint { position:absolute; left:12px; bottom:10px; right:12px; font-size:12px; color:#b9b19a; pointer-events:none; text-shadow:0 1px 2px #000; }
.npe-panel { width:372px; max-width:100%; display:flex; flex-direction:column; background:#14161c; border-left:1px solid #3a3526; overflow:hidden; }
.npe-head { display:flex; align-items:center; gap:8px; padding:10px 12px 6px; } .npe-head b { font-size:15px; color:#ffd24a; flex:1; }
.npe-tabs { display:flex; gap:4px; padding:0 12px 8px; }
.npe-tabs button { flex:1; padding:7px 4px; background:#20232c; color:#cfc7ae; border:1px solid #3a3526; border-radius:6px; cursor:pointer; font-weight:700; }
.npe-tabs button[aria-selected=true] { background:#4a3c14; color:#ffe9a0; border-color:#c9a24a; }
.npe-scroll { flex:1; overflow-y:auto; padding:0 12px 14px; } .npe-scroll::-webkit-scrollbar { width:8px; } .npe-scroll::-webkit-scrollbar-thumb { background:#4a4432; border-radius:4px; }
.npe button, .npe select, .npe input { font:inherit; }
.npe button.b { padding:5px 9px; background:#262a35; color:#e8e2d0; border:1px solid #484232; border-radius:5px; cursor:pointer; } .npe button.b:hover { background:#323847; }
.npe button.b.primary { background:#7a5d12; border-color:#c9a24a; color:#fff3c8; } .npe button.b.warn { border-color:#8a3b30; color:#ffb0a4; }
.npe button.b:focus-visible, .npe select:focus-visible, .npe input:focus-visible, .npe-tabs button:focus-visible, .npe-chip:focus-visible { outline:2px solid #7fd4ff; outline-offset:1px; }
.npe-bar { display:flex; flex-wrap:wrap; gap:6px 12px; align-items:center; padding:8px 0; border-bottom:1px solid #2b2a22; } .npe-bar label, .npe-row label { display:flex; align-items:center; gap:6px; }
.npe-sec { margin:8px 0 2px; font:700 11px/1 system-ui; letter-spacing:.06em; text-transform:uppercase; color:#a89e7c; }
.npe-chips { display:flex; flex-wrap:wrap; gap:4px; padding:4px 0; }
.npe-chip { padding:3px 8px; border-radius:11px; background:#20232c; border:1px solid #3a3526; color:#cfc7ae; cursor:pointer; font-size:12px; } .npe-chip.sel { background:#4a3c14; border-color:#c9a24a; color:#ffe9a0; } .npe-chip.off { opacity:.5; }
.npe-card { margin:6px 0; padding:8px 10px; background:#1b1e26; border:1px solid #3a3526; border-radius:7px; display:grid; gap:6px; } .npe-card h4 { margin:0; font-size:13px; color:#ffd24a; }
.npe-card .r { display:flex; flex-wrap:wrap; gap:6px 10px; align-items:center; } .npe-card input[type=number] { width:60px; }
.npe details { margin:6px 0; border:1px solid #2f2d22; border-radius:7px; background:#171a21; } .npe summary { padding:7px 10px; cursor:pointer; font-weight:700; color:#e0d6b4; } .npe details > div { padding:2px 10px 8px; display:grid; gap:5px; }
.npe-row { display:grid; grid-template-columns:1fr auto; gap:6px; align-items:center; } .npe-row.off { opacity:.45; }
.npe-row .ctl { display:flex; align-items:center; gap:5px; justify-content:flex-end; } .npe-row input[type=range] { width:96px; accent-color:#e2b84a; } .npe-row input[type=number] { width:58px; } .npe-row select { max-width:170px; }
.npe-row input[type=number], .npe select, .npe-card input[type=number] { background:#0f1116; color:#e8e2d0; border:1px solid #484232; border-radius:4px; padding:2px 4px; }
.npe small { color:#a89e7c; } .npe-presets { display:flex; flex-wrap:wrap; gap:5px; }
@media (max-width: 820px) { .npe { flex-direction:column; } .npe-stage { flex:1 1 42%; } .npe-panel { width:100%; flex:1 1 58%; border-left:0; border-top:1px solid #3a3526; } .npe-hint { display:none; } }
`;
document.head.appendChild(css);

// ------------------------------------------------------------------ applying a layout to the page
const hexRgba = (h, a) => { const n = parseInt(h.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
/** The first-person gun and hands are drawn in 3D by main.js; this frame is only what you grab in the editor (placed over the real gun every frame). */
function ensureVm() {
  let el = document.getElementById('viewmodel');
  const hud = document.getElementById('hud');
  if (!el && hud) { el = document.createElement('div'); el.id = 'viewmodel'; hud.appendChild(el); }
  return el;
}
function ensureDmg() {
  let el = document.getElementById('hl-dmgbox');
  if (!el) { el = document.createElement('div'); el.id = 'hl-dmgbox'; el.dataset.label = LABEL.dmgnums; document.body.appendChild(el); }
  return el;
}
/** The gun and hands as main.js needs them: the screen offset (px), scale, hiding and every 3D setting. */
export function hudViewmodel() {
  const o = get('viewmodel');
  return { dx: o.fx * innerWidth, dy: o.fy * innerHeight, s: o.s, hide: !!o.hide, z: (o.vz || 0) / 100, yaw: ((o.vyaw || 0) * Math.PI) / 180, pitch: ((o.vpitch || 0) * Math.PI) / 180, roll: ((o.vroll || 0) * Math.PI) / 180, fov: o.vfov || 70, sway: o.vsway === undefined ? 1 : o.vsway, rec: o.vrec === undefined ? 1 : o.vrec, left: o.vleft || 'auto', hands: !o.vnh, hand: o.vhand || '', sleeve: o.vsleeve || '' };
}
export const hudEditing = () => editing;
const itemEl = (id) => (id === 'viewmodel' ? ensureVm() : id === 'dmgnums' ? ensureDmg() : document.getElementById(id));
function applyOne(id) {
  const fl = FLAGS[id];
  const el = itemEl(id);
  if (!el) return;
  const o = get(id), e = eff(id);
  el.classList.add('hl-item');
  el.classList.toggle('hl-fixed', !!fl.fixed);
  el.classList.toggle('hl-hide', !!o.hide && !fl.virt);
  el.classList.toggle('hl-own', isOwn(id));
  if (fl.virt) return;
  if (fl.vm) { el.style.translate = ''; el.style.scale = ''; return; } // the real gun is drawn in 3D
  el.style.translate = !fl.fixed && (o.fx || o.fy) ? `${o.fx * innerWidth}px ${o.fy * innerHeight}px` : '';
  el.style.scale = o.s !== 1 ? String(o.s) : '';
  el.style.opacity = o.op !== 1 ? String(o.op) : '';
  el.style.zoom = o.fs !== 1 ? String(o.fs) : '';
  el.style.zIndex = o.z ? String(o.z) : '';
  el.style.width = fl.box && o.w ? `${o.w}px` : '';
  el.style.height = fl.box && o.h ? `${o.h}px` : '';
  el.classList.toggle('hl-sized', !!(fl.box && (o.w || o.h)));
  el.classList.toggle('hl-col', !!e.col);
  if (e.col) el.style.setProperty('--hl-col', e.col); else el.style.removeProperty('--hl-col');
  el.style.background = e.bg ? hexRgba(e.bg, o.bga) : '';
  el.style.border = e.bd ? `${o.bdw}px solid ${e.bd}` : '';
  el.style.borderRadius = o.rad >= 0 ? `${o.rad}px` : '';
  el.style.boxShadow = o.sh ? '0 4px 18px rgba(0,0,0,.7)' : '';
  for (const c of [...el.classList]) if (c.startsWith('hl-o-')) el.classList.remove(c);
  for (const [k, v] of Object.entries(o.opt || {})) if (v) el.classList.add(`hl-o-${k.replace('.', '-')}-${v}`);
}
/** Apply the saved layout to the HUD parts (call once at start, and after changes). */
export function applyHudLayout() {
  setSkinId(skinNow());
  for (const id of LAYOUT_IDS) applyOne(id);
  if (!editing) clampAll();
}
/** A part a layout from a bigger window pushed off the edge is pulled back on screen (not saved: a bigger window gets it back where it was). */
function clampAll() {
  for (const id of LAYOUT_IDS) {
    const fl = FLAGS[id];
    if (fl.fixed || fl.vm) continue;
    const o = get(id), el = document.getElementById(id);
    if (!el || !(o.fx || o.fy)) continue;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height || o.hide) continue;
    const M = 6; let nx = 0, ny = 0;
    if (r.left < M) nx = M - r.left; else if (r.right > innerWidth - M) nx = innerWidth - M - r.right;
    if (r.top < M) ny = M - r.top; else if (r.bottom > innerHeight - M) ny = innerHeight - M - r.bottom;
    if (nx || ny) el.style.translate = `${o.fx * innerWidth + nx}px ${o.fy * innerHeight + ny}px`;
  }
}
/** Call when the HUD has just been shown: parts that could not be measured while hidden are pulled back on screen. */
export function hudRefit() { requestAnimationFrame(() => { if (!editing) clampAll(); }); }
addEventListener('resize', () => { if (!editing) { applyHudLayout(); } });

// ------------------------------------------------------------------ sample data while editing
const SAMPLE = {
  roster: `<div class="r"><span class="nm" style="color:#6fa3ff">You (you)</span><span class="bar"><i style="width:100%;background:#4ade80"></i></span></div><div class="r"><span class="nm" style="color:#6fa3ff">Teammate</span><span class="bar"><i style="width:60%;background:#4ade80"></i></span></div><hr><div class="r"><span class="nm" style="color:#ff7a62">Rival One</span><span class="bar"><i style="width:80%;background:#ff5436"></i></span></div><div class="r dead"><span class="nm" style="color:#ff7a62">Rival Two</span><span class="bar"><i style="width:0%;background:#ff5436"></i></span></div>`,
  killfeed: `<div><span style="color:#6fa3ff">You</span> &#127919; <span style="color:#ff7a62">Rival One</span></div><div><span style="color:#ff7a62">Rival Two</span> &#10140; <span style="color:#6fa3ff">Teammate</span></div>`,
  status: `<span style="color:#ffd24a">SHIELDED</span><span style="color:#6fc3ff">SLOWED</span>`,
  rangestats: `<b>PRACTICE RANGE</b><span>Shots 42</span><span>Hits 31</span><span>Accuracy 74%</span><span>Headshots 9</span><span>Kills 5</span>`,
  banner: `ROUND WON<small>NEXT ROUND SOON</small>`,
  sb: `<div style="color:#e9dcc0;font:14px system-ui">SCOREBOARD<br>You &middot; 12 kills &middot; 3 deaths<br>Teammate &middot; 8 kills &middot; 5 deaths<br>Rival One &middot; 7 kills &middot; 9 deaths</div>`,
  ping: '60 fps · 24 ms',
};
function demoOn() {
  const undo = [];
  const fill = (id, html) => { const el = document.getElementById(id); if (!el || el.innerHTML.trim()) return; el.innerHTML = html; undo.push(() => { el.innerHTML = ''; }); };
  for (const id of Object.keys(SAMPLE)) fill(id, SAMPLE[id]);
  const tz = document.getElementById('toast');
  if (tz) { const t = tz.textContent, was = tz.classList.contains('hidden'); tz.textContent = 'Sample message: a toast or a chat line'; tz.classList.remove('hidden'); undo.push(() => { tz.textContent = t; tz.classList.toggle('hidden', was); }); }
  const sp = document.getElementById('spells');
  if (sp && !sp.children.length) {
    sp.innerHTML = ['Q', 'E', 'F', 'C'].map((k, i) => `<div class="spell${i === 0 ? ' ready' : ''}"><div class="rdy">READY</div><div class="key">${k}</div><div class="ic">${['⚡', '\u{1F6E1}', '\u{1F300}', '\u{1F4A5}'][i]}</div><div class="nm">Skill ${i + 1}</div><div class="cdo"${i ? ' style="height:50%"' : ''}></div><div class="cdt">${i ? i + 2 : ''}</div></div>`).join('');
    undo.push(() => { sp.innerHTML = ''; });
  }
  const dn = document.getElementById('dmgnums');
  if (dn && !dn.children.length) {
    dn.innerHTML = '<div class="dmgnum" style="left:44%;top:40%">34</div><div class="dmgnum head" style="left:56%;top:34%">120</div><div class="dmgnum" style="left:50%;top:46%">34</div>';
    undo.push(() => { dn.innerHTML = ''; });
  }
  for (const id of ['sb', 'banner']) { const el = document.getElementById(id); if (el) { el.classList.add('hl-force'); undo.push(() => el.classList.remove('hl-force')); } }
  const sb = document.getElementById('sb'); if (sb) { const was = sb.classList.contains('hidden'); sb.classList.remove('hidden'); undo.push(() => sb.classList.toggle('hidden', was)); }
  const tb = document.getElementById('toast'); if (tb) { tb.classList.add('hl-force'); undo.push(() => tb.classList.remove('hl-force')); }
  return () => { for (const f of undo.reverse()) f(); };
}

// ------------------------------------------------------------------ small DOM helpers
const mk = (tag, parent, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; };
const btn = (parent, text, fn, cls, title) => { const b = mk('button', parent, text, cls); b.type = 'button'; b.onclick = fn; if (title) b.title = title; return b; };

// ------------------------------------------------------------------ the editor
/** Open the editor: the menu (or the pause screen) steps aside, the HUD shows sample data with its parts draggable. `done` is called when closed. */
export function editHudLayout(done) {
  if (editing) return;
  editing = true; mode = 'me'; draft = {}; draftPlates = {}; draftSkin = null;
  const opts = typeof done === 'function' ? { done } : done || {};
  const menu = document.getElementById('menu'), hud = document.getElementById('hud');
  const hudWasHidden = hud.classList.contains('hidden');
  const menuInline = menu.style.display;
  menu.style.display = 'none';
  hud.classList.remove('hidden');
  document.body.classList.add('hl-edit');
  const endDemo = demoOn();
  for (const [id, label] of HUD_ITEMS) { const el = itemEl(id); if (el) el.dataset.label = label; }
  applyHudLayout();
  let sel = null, multi = new Set(), moreOpen = false;
  let undoS = [], redoS = [], lastSnap = '';
  const snapNow = () => JSON.stringify({ l: layer(), p: platesLayer(), k: mode === 'all' ? draftSkin : lsGet(SKIN_KEY) });
  lastSnap = snapNow();
  const bar = document.createElement('div'); bar.id = 'hud-edit-bar';
  const panel = mk('div', bar, '', 'he-panel');
  const pop = mk('div', bar, '', 'he-pop hidden');
  const gridEl = document.createElement('div'); gridEl.id = 'hl-grid';
  const guides = document.createElement('div'); guides.id = 'hl-guides';
  const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((c) => { const h = document.createElement('div'); h.className = 'hl-hd'; h.dataset.c = c; h.style.display = 'none'; h.title = 'Drag to resize (Shift on a corner: scale)'; return h; });
  document.body.append(gridEl, guides, ...handles, bar);
  let savedTimer = 0, savedEl = null;
  const flash = (t = 'Saved') => { if (!savedEl) return; savedEl.textContent = '✓ ' + t; savedEl.classList.add('on'); clearTimeout(savedTimer); savedTimer = setTimeout(() => savedEl && savedEl.classList.remove('on'), 2400); };
  const visible = (id) => { const el = itemEl(id); return !!el && !FLAGS[id].virt && !get(id).hide && el.getBoundingClientRect().width > 0; };
  const rectOf = (id) => { const el = itemEl(id); return el ? el.getBoundingClientRect() : null; };

  // ---- history and saving
  const commit = () => {
    const now = snapNow();
    if (now === lastSnap) return;
    undoS.push(lastSnap); if (undoS.length > 100) undoS.shift();
    redoS = []; lastSnap = now; persist(); paintBar(); flash(mode === 'all' ? 'Draft updated' : 'Saved');
  };
  const restore = (snap) => {
    const s = JSON.parse(snap);
    if (mode === 'all') { draft = cleanMap(s.l); draftPlates = cleanPlateMap(s.p); draftSkin = s.k || null; }
    else { layout = cleanMap(s.l); ownPlates = cleanPlateMap(s.p); if (s.k) lsSet(SKIN_KEY, s.k); else { try { localStorage.removeItem(SKIN_KEY); } catch { /* ignore */ } } hudSyncPlates(); }
    lastSnap = snap; persist(); bumpPlates(); applyHudLayout(); refreshAll(); flash(mode === 'all' ? 'Draft updated' : 'Saved');
  };
  const hudSyncPlates = () => lsSet(PLATE_KEY, JSON.stringify(ownPlates));
  const undo = () => { if (!undoS.length) return; redoS.push(lastSnap); restore(undoS.pop()); };
  const redo = () => { if (!redoS.length) return; undoS.push(lastSnap); restore(redoS.pop()); };
  /** Change one part (merged with what it already has), apply at once. The caller commits when the gesture ends. */
  const set = (id, patch) => {
    const L = layer();
    L[id] = norm({ ...eff(id), ...patch });
    if (!Object.keys(L[id]).length && (mode === 'all' || !(id in def))) delete L[id];
    applyOne(id); placeHandles();
  };
  const moveBy = (id, dxPx, dyPx) => { const o = get(id); set(id, { fx: o.fx + dxPx / innerWidth, fy: o.fy + dyPx / innerHeight }); };
  const srcOf = (id) => (isOwn(id) ? 'own' : mode === 'me' && id in def ? 'default' : 'builtin');

  // ---- the panel
  function paintBar() {
    panel.replaceChildren();
    const head = mk('div', panel, '', 'he-head'); mk('b', head, 'Edit HUD'); savedEl = mk('span', head, '', 'he-saved');
    const row0 = mk('div', panel, '', 'he-row');
    const ra = btn(row0, mode === 'all' ? 'Reset draft' : hasDefault() ? 'Reset all to default' : 'Reset all', () => {
      if (mode === 'all') { draft = {}; draftPlates = {}; draftSkin = null; } else { layout = {}; ownPlates = {}; try { localStorage.removeItem(SKIN_KEY); } catch { /* ignore */ } hudSyncPlates(); }
      bumpPlates(); applyHudLayout(); commit(); refreshAll();
    }, '', hasDefault() && mode === 'me' ? 'Put every part back to the default layout the staff made' : 'Put every part back to its built-in spot');
    void ra;
    btn(row0, '↶', undo, 'sq', 'Undo (Ctrl+Z)').disabled = !undoS.length;
    btn(row0, '↷', redo, 'sq', 'Redo (Ctrl+Shift+Z / Ctrl+Y)').disabled = !redoS.length;
    btn(row0, '?', () => startTour(true), 'sq', 'Show the quick tour');
    const done2 = btn(row0, 'Done (Esc)', close, 'primary', 'Save and leave the editor (Esc)'); done2.style.marginLeft = 'auto';
    mk('div', panel, 'Drag anything on screen to move it, or pick it from the list for its options. Drag a handle to resize (Shift on a corner: scale), scroll to scale, arrow keys nudge, Shift+click picks several.', 'he-sub');
    const list = mk('div', panel, '', 'he-list');
    for (const [id, label] of HUD_ITEMS) {
      const b = btn(list, label, (ev) => (ev.shiftKey ? toggleMulti(id) : select(id === sel ? null : id)), `he-item${id === sel ? ' on' : multi.has(id) ? ' multi' : ''}`, srcOf(id) === 'own' ? 'Changed from the default' : '');
      if (isOwn(id) && !FLAGS[id].virt) mk('i', b, ' ●');
      if (get(id).hide && !FLAGS[id].virt) b.append(' (hidden)');
    }
    btn(list, 'Nameplates…', () => openPlateEditor(), 'he-item', 'Size, place and style the nameplates and health bars over heads: separate looks for you, allies and enemies');
    if (mode === 'me' && hasDefault()) mk('div', panel, 'The staff set a default HUD. Parts you have not changed yourself follow it (marked ◆ in the corner); Reset to default puts one back.', 'he-moved');
    // layout preset, grid, nameplates, import / export
    const more = mk('details', panel, '', 'he-more'); mk('summary', more, 'Layout preset, grid, import / export'); more.open = moreOpen; more.ontoggle = () => { moreOpen = more.open; };
    const r1 = mk('div', more, '', 'he-row');
    const pl = mk('label', r1, 'Layout preset ');
    const ps = mk('select', pl); for (const p of SKINS) ps.append(new Option(p.name, p.id)); ps.value = skinNow();
    const pd = mk('small', r1, SKINS.find((p) => p.id === ps.value)?.desc || '');
    ps.onchange = () => { applyPreset(ps.value); pd.textContent = SKINS.find((p) => p.id === ps.value)?.desc || ''; };
    const r2 = mk('div', more, '', 'he-row');
    const chk = (text, key) => { const l = mk('label', r2); const c = mk('input', l); c.type = 'checkbox'; c.checked = !!grid[key]; c.onchange = () => { grid[key] = c.checked; saveGrid(); paintGrid(); }; l.append(' ' + text); };
    chk('Show grid', 'show'); chk('Snap to grid and centre', 'snap'); chk('Snap to other parts and screen edges', 'elems');
    const gl = mk('label', r2, 'Grid size '); const gs = mk('select', gl); for (const n of [8, 16, 24, 32, 48]) gs.append(new Option(n + ' px', String(n))); gs.value = String(grid.size);
    gs.onchange = () => { grid.size = Number(gs.value); saveGrid(); paintGrid(); };
    mk('small', r2, 'Hold Alt while dragging to ignore snapping.');
    const r3 = mk('div', more, '', 'he-row');
    btn(r3, 'Edit nameplates…', () => openPlateEditor(), '', 'Width, height, colours, text and numbers of the nameplates and health bars over heads');
    const ta = mk('textarea', more); ta.placeholder = 'Export fills this box; paste a layout here and press Import'; ta.spellcheck = false;
    const r4 = mk('div', more, '', 'he-row');
    btn(r4, 'Export', async () => { ta.value = exportText(); ta.select(); let ok = false; try { await navigator.clipboard.writeText(ta.value); ok = true; } catch { /* the box is selected: copy by hand */ } flash(ok ? 'Copied to the clipboard' : 'Select all and copy'); }, '', 'Your layout, nameplates and look as text (copied)');
    btn(r4, 'Download', () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([exportText()], { type: 'application/json' })); a.download = 'aim-arena-hud.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }, '', 'Save as a file');
    btn(r4, 'Import', () => { const r = importText(ta.value); flash(r === true ? 'Imported' : r); if (r === true) { applyHudLayout(); commit(); refreshAll(); } }, '', 'Replace your layout with the pasted text');
    // owner
    if (canPublish()) {
      const ow = mk('div', panel, '', 'he-owner'); mk('div', ow, 'Owner: default layout for everyone', 'he-owner-h');
      const md = mk('div', ow, '', 'he-row'); mk('span', md, 'Editing:');
      for (const [m, text, tip] of [['me', 'Just me', 'Changes are your own layout'], ['all', 'Everyone', 'Changes edit the default layout (you see it live); it only reaches players when you save it below']]) btn(md, text, () => setMode(m), `he-mode${mode === m ? ' on' : ''}`, tip);
      const acts = mk('div', ow, '', 'he-row');
      btn(acts, 'Save this layout as the default for everyone', async () => {
        const out = {};
        const src = mode === 'all' ? draft : { ...def, ...layout };
        for (const id of LAYOUT_IDS) if (src[id]) out[id] = src[id];
        const pl2 = mode === 'all' ? { ...defPlates, ...draftPlates } : { ...defPlates, ...ownPlates };
        const pk = {}; for (const k of PLATE_KINDS) if (pl2[k]) pk[k] = pl2[k];
        if (Object.keys(pk).length) out.nameplates = pk;
        const sk = mode === 'all' ? draftSkin ?? defSkin : lsGet(SKIN_KEY) || defSkin;
        if (sk && sk !== 'classic') out.hudskin = { id: sk };
        const x = await adminHud(Object.keys(out).length ? out : null);
        if (x.ok) { setHudDefault(x.layout || {}); if (mode === 'all') { draft = { ...def }; draftPlates = { ...defPlates }; draftSkin = defSkin || null; } flash('Published'); } else flash(x.error || 'Could not publish');
        refreshAll();
      }, 'primary', 'Players who never changed a part follow this layout');
      btn(acts, 'Remove the default', async () => { const x = await adminHud(null); if (x.ok) { setHudDefault({}); flash('Default removed'); } else flash(x.error || 'Failed'); refreshAll(); });
      const n = Object.keys(def).length + Object.keys(defPlates).length;
      mk('small', ow, n ? `A default is set: ${Object.keys(def).length} part(s)${Object.keys(defPlates).length ? `, ${Object.keys(defPlates).length} nameplate profile(s)` : ''}${defSkin ? `, the ${defSkin} look` : ''}.` : 'No default is set: everyone gets the built-in layout.');
      mk('small', ow, 'Players keep anything they changed themselves; everything else follows the default, also when you change it later. Nobody is told.');
    }
  }
  const adminHud = async (l) => { try { return await (await fetch('/api/admin/hudlayout', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + bound.token() }, body: JSON.stringify({ layout: l }) })).json(); } catch { return { ok: false, error: 'Offline' }; } };
  function setMode(m) {
    if (m === mode || (m === 'all' && !canPublish())) return;
    if (m === 'all') { draft = { ...def }; draftPlates = { ...defPlates }; draftSkin = defSkin || null; }
    mode = m; document.body.classList.toggle('hl-edit-all', m === 'all');
    undoS = []; redoS = []; lastSnap = snapNow();
    applyHudLayout(); refreshAll(); flash(m === 'all' ? 'Editing the default for everyone' : 'Editing your own layout');
  }
  function exportText() { return JSON.stringify({ aimHud: 2, layout, plates: ownPlates, skin: lsGet(SKIN_KEY) || '', look: jget('aimarena.hudstyle', {}) }); }
  function importText(t) {
    let j; try { j = JSON.parse(t); } catch { return 'That is not a layout'; }
    if (!j || typeof j !== 'object' || !j.aimHud) return 'That is not an Aim Arena HUD layout';
    const L = cleanMap(j.layout || {}); const P = cleanPlateMap(j.plates || {});
    if (mode === 'all') { draft = L; draftPlates = P; if (SKINS.some((x) => x.id === j.skin)) draftSkin = j.skin; }
    else { layout = L; ownPlates = P; hudSyncPlates(); if (SKINS.some((x) => x.id === j.skin)) lsSet(SKIN_KEY, j.skin); if (j.look && typeof j.look === 'object') { lsSet('aimarena.hudstyle', JSON.stringify(j.look)); bound.onStyle(j.look); } }
    bumpPlates();
    return true;
  }

  // ---- the popup of the selected part
  function slider(parent, label, min, max, step, val, fmt, onIn) {
    const l = mk('label', parent, label); const r = mk('input', l); r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = val;
    const v = mk('span', l, fmt(Number(val)), 'he-v');
    r.oninput = () => { v.textContent = fmt(Number(r.value)); onIn(Number(r.value)); };
    r.onchange = () => { commit(); paintPop(); };
    return r;
  }
  function colour(parent, label, val, fallback, onIn, onClear, clearText = 'None') {
    const l = mk('label', parent, label); const w = mk('span', l, '', 'he-row'); const c = mk('input', w); c.type = 'color'; c.value = val || fallback;
    c.oninput = () => onIn(c.value); c.onchange = () => { commit(); paintPop(); };
    const x = btn(w, clearText, () => { onClear(); commit(); paintPop(); }); x.disabled = !val; return w;
  }
  function numBox(parent, label, val, min, max, step, onSet) {
    const l = mk('label', parent, label); const i = mk('input', l); i.type = 'number'; i.min = min; i.max = max; i.step = step; i.value = String(Math.round(val * 100) / 100);
    i.onchange = () => { if (i.value === '') return; onSet(clamp(Number(i.value), min, max)); commit(); paintPop(); };
    return i;
  }
  function selectBox(parent, label, choices, val, onSet) {
    const l = mk('label', parent, label); const s = mk('select', l); for (const [v, t] of choices) s.append(new Option(t, v)); s.value = val;
    s.onchange = () => { onSet(s.value); commit(); paintPop(); };
    return s;
  }
  const ptxt = (n) => `${Math.round(n * 1000) / 10}%`;
  function paintPop() {
    pop.replaceChildren();
    pop.classList.toggle('hidden', !sel);
    if (!sel) return;
    const id = sel, fl = FLAGS[id], o = get(id), e = eff(id);
    const top = mk('div', pop, '', 'he-pop-head'); mk('b', top, LABEL[id]); btn(top, '✕', () => select(null), 'sq', 'Close this popup');
    const box = mk('div', pop, '', 'he-sel');
    if (fl.virt) {
      mk('small', box, 'The numbers that pop up over a hit. They follow the target in the world, so they have no place to move: set how they look here.');
      dmgOptions(box); return;
    }
    mk('small', box, srcOf(id) === 'own' ? (mode === 'all' ? 'moved in the default layout' : 'your own position') : srcOf(id) === 'default' ? "following the staff's default" : 'at its built-in spot');
    const rb = btn(box, mode === 'all' ? 'Reset to built-in' : hasDefault() && id in def ? 'Reset to default' : 'Reset this', () => {
      const L = layer();
      if (mode === 'me' && id in def) delete L[id]; else delete L[id];
      applyOne(id); commit(); paintPop(); paintBar(); placeHandles();
    }, '', 'Put this part back');
    rb.disabled = !isOwn(id);
    if (mode === 'me' && id in def && isOwn(id)) btn(box, 'Reset to built-in', () => { layout[id] = {}; applyOne(id); commit(); paintPop(); paintBar(); placeHandles(); });
    // place and size
    const pl = mk('div', box, '', 'he-opts'); mk('h5', pl, 'Place and size');
    if (!fl.fixed) {
      numBox(pl, 'Offset across (% of screen)', o.fx * 100, -200, 200, 0.1, (v) => set(id, { fx: v / 100 }));
      numBox(pl, 'Offset down (% of screen)', o.fy * 100, -200, 200, 0.1, (v) => set(id, { fy: v / 100 }));
    }
    if (fl.box) {
      const r = rectOf(id);
      numBox(pl, 'Width (px)', o.w || Math.round((r ? r.width : 200) / o.s), 30, 1800, 1, (v) => { resizeTo(id, { w: v }); });
      numBox(pl, 'Height (px)', o.h || Math.round((r ? r.height : 60) / o.s), 14, 1400, 1, (v) => { resizeTo(id, { h: v }); });
    }
    slider(pl, 'Size', 0.4, 3, 0.05, o.s, (v) => v.toFixed(2) + 'x', (v) => set(id, { s: v }));
    // align
    const al = mk('div', box, '', 'he-opts'); mk('h5', al, multi.size > 1 ? 'Align the picked parts' : 'Align to the screen');
    const ar = mk('div', al, '', 'he-row');
    for (const [k, t, tip] of [['l', '⇤', 'Left edges'], ['ch', '↔', 'Centre across'], ['r', '⇥', 'Right edges'], ['t', '⤒', 'Top edges'], ['cv', '↕', 'Centre up and down'], ['b', '⤓', 'Bottom edges']]) btn(ar, t, () => align(k), 'sq', 'Align: ' + tip);
    if (multi.size > 1) {
      const dr = mk('div', al, '', 'he-row');
      btn(dr, 'Spread across', () => distribute('x'), '', 'Even gaps between three or more parts, left to right');
      btn(dr, 'Spread down', () => distribute('y'), '', 'Even gaps between three or more parts, top to bottom');
      btn(dr, 'Same width', () => same('w'), '', 'Give every picked part the width of the first one');
      btn(dr, 'Same height', () => same('h'), '', 'Give every picked part the height of the first one');
    }
    // layers and hiding
    const ly = mk('div', box, '', 'he-opts'); mk('h5', ly, 'Layer');
    const r1 = mk('div', ly, '', 'he-row');
    btn(r1, o.hide ? 'Show this' : 'Hide this', () => { set(id, { hide: !get(id).hide }); commit(); paintPop(); paintBar(); }, '', 'Hide or show this part in the game');
    btn(r1, 'Forward', () => { set(id, { z: get(id).z + 1 }); commit(); paintPop(); }, '', 'Draw this part above the others (]) ');
    btn(r1, 'Back', () => { set(id, { z: get(id).z - 1 }); commit(); paintPop(); }, '', 'Draw this part below the others ([)');
    btn(r1, 'Front', () => { const mx = Math.max(0, ...LAYOUT_IDS.map((i) => get(i).z)); set(id, { z: Math.min(20, mx + 1) }); commit(); paintPop(); }, '', 'Above everything');
    btn(r1, 'Bottom', () => { const mn = Math.min(0, ...LAYOUT_IDS.map((i) => get(i).z)); set(id, { z: Math.max(-20, mn - 1) }); commit(); paintPop(); }, '', 'Below everything');
    if (fl.vm) { viewmodelControls(box); } else {
      // style
      const st = mk('div', box, '', 'he-opts'); const sh = mk('div', st, '', 'he-pop-head'); mk('h5', sh, 'Style');
      const clear = btn(sh, 'Reset style', () => { const keep = { fx: e.fx, fy: e.fy, s: e.s, w: e.w, h: e.h, z: e.z, hide: e.hide }; layer()[id] = norm(keep); applyOne(id); commit(); paintPop(); }, '', 'Put the look of this part back');
      clear.disabled = !(e.op || e.fs || e.col || e.bg || e.bd || e.rad >= 0 || e.sh || e.opt);
      slider(st, 'Opacity', 0.1, 1, 0.05, o.op, (v) => Math.round(v * 100) + '%', (v) => set(id, { op: v }));
      if (!fl.fixed) {
        slider(st, 'Text size', 0.5, 2.5, 0.05, o.fs, (v) => v.toFixed(2) + 'x', (v) => set(id, { fs: v }));
        colour(st, 'Text colour', e.col, '#e9dcc0', (v) => set(id, { col: v }), () => set(id, { col: '' }));
        colour(st, 'Background', e.bg, '#14100a', (v) => set(id, { bg: v }), () => set(id, { bg: '' }));
        if (e.bg) slider(st, 'Background opacity', 0, 1, 0.05, o.bga, (v) => Math.round(v * 100) + '%', (v) => set(id, { bga: v }));
        colour(st, 'Border', e.bd, '#e2b84a', (v) => set(id, { bd: v, bdw: get(id).bdw || 1 }), () => set(id, { bd: '' }));
        if (e.bd) slider(st, 'Border width', 0, 8, 1, o.bdw, (v) => v + 'px', (v) => set(id, { bdw: v }));
        selectBox(st, 'Corners', [['-1', 'Default'], ['0', 'Square'], ['8', 'Rounded'], ['18', 'Very round'], ['40', 'Pill'], ...(o.rad >= 0 && ![0, 8, 18, 40].includes(o.rad) ? [[String(o.rad), o.rad + ' px']] : [])], String(o.rad >= 0 ? o.rad : -1), (v) => set(id, { rad: Number(v) }));
        selectBox(st, 'Shadow', [['0', 'Default'], ['1', 'Soft']], String(o.sh ? 1 : 0), (v) => set(id, { sh: Number(v) }));
      }
      for (const [oid, label, ch] of OPTIONS[id] || []) selectBox(st, label, ch, (o.opt && o.opt[`${id}.${oid}`]) || '', (v) => set(id, { opt: { ...(o.opt || {}), [`${id}.${oid}`]: v } }));
      if (id === 'bl') healthOptions(st);
      if (id === 'crosshair') btn(st, 'Crosshair style…', () => bound.openCrosshair && bound.openCrosshair(), '', 'Colour, shape, gap and thickness of the crosshair');
    }
  }
  /** What the numbers over hits look like (the same settings as the Numbers and bars screen). */
  function dmgOptions(box) {
    const hs = bound.hs ? bound.hs() : null; if (!hs) { mk('small', box, 'Open Numbers and bars in the menu for these.'); return; }
    const put = (k, v) => { bound.hsSet({ [k]: v }); refreshDmgSample(); };
    const st = mk('div', box, '', 'he-opts');
    const onoff = (label, k) => { const l = mk('label', st, label); const c = mk('input', l); c.type = 'checkbox'; c.checked = !!hs[k]; c.onchange = () => { put(k, c.checked); }; };
    onoff('Show damage numbers', 'dOn'); onoff('Outline', 'dOutline');
    const sl = (label, k, min, max, step, fmt = (v) => String(v)) => { const l = mk('label', st, label); const r = mk('input', l); r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = hs[k]; const v = mk('span', l, fmt(hs[k]), 'he-v'); r.oninput = () => { v.textContent = fmt(Number(r.value)); put(k, Number(r.value)); }; };
    sl('Size', 'dSize', 12, 44, 1, (v) => v + 'px'); sl('Headshot size', 'dHead', 12, 56, 1, (v) => v + 'px'); sl('Lasts', 'dTime', 300, 2000, 50, (v) => v + ' ms');
    const col = (label, k) => { const l = mk('label', st, label); const c = mk('input', l); c.type = 'color'; c.value = hs[k]; c.oninput = () => put(k, c.value); };
    col('Colour', 'dColor'); col('Headshot colour', 'dHeadColor');
    selectBox(st, 'Motion', [['rise', 'Rise'], ['pop', 'Pop'], ['still', 'Still']], hs.dStyle, (v) => put('dStyle', v));
  }
  function refreshDmgSample() {
    const hs = bound.hs ? bound.hs() : null; if (!hs) return;
    for (const el of document.querySelectorAll('#dmgnums .dmgnum')) {
      const head = el.classList.contains('head');
      el.style.fontSize = `${head ? hs.dHead : hs.dSize}px`; el.style.color = head ? hs.dHeadColor : hs.dColor;
      el.style.textShadow = hs.dOutline ? '0 2px 4px #000, 0 0 6px #000' : 'none'; el.style.opacity = hs.dOn ? '1' : '0.25';
    }
  }
  function healthOptions(st) {
    const hs = bound.hs ? bound.hs() : null; if (!hs) return;
    const l = mk('label', st, 'Show the number'); const c = mk('input', l); c.type = 'checkbox'; c.checked = !!hs.mNum; c.onchange = () => bound.hsSet({ mNum: c.checked });
    selectBox(st, 'Bar colour', [['health', 'By health'], ['solid', 'Solid']], hs.mMode, (v) => bound.hsSet({ mMode: v }));
    if (hs.mMode === 'solid') { const l2 = mk('label', st, 'Solid colour'); const c2 = mk('input', l2); c2.type = 'color'; c2.value = hs.mColor; c2.oninput = () => bound.hsSet({ mColor: c2.value }); }
  }
  /** Everything about the first-person gun and hands. Shown live in 3D behind the editor. */
  function viewmodelControls(box) {
    const o = get('viewmodel'), e = eff('viewmodel');
    const a = mk('div', box, '', 'he-opts'); mk('h5', a, 'Position and rotation');
    slider(a, 'Depth (towards / away)', -40, 40, 0.5, o.vz || 0, (v) => v + ' cm', (v) => set('viewmodel', { vz: v }));
    slider(a, 'Turn left / right (yaw)', -90, 90, 1, o.vyaw || 0, (v) => v + '°', (v) => set('viewmodel', { vyaw: v }));
    slider(a, 'Tilt up / down (pitch)', -90, 90, 1, o.vpitch || 0, (v) => v + '°', (v) => set('viewmodel', { vpitch: v }));
    slider(a, 'Roll', -180, 180, 1, o.vroll || 0, (v) => v + '°', (v) => set('viewmodel', { vroll: v }));
    slider(a, 'Field of view', 40, 110, 1, o.vfov || 70, (v) => v + '°', (v) => set('viewmodel', { vfov: v }));
    const m = mk('div', box, '', 'he-opts'); mk('h5', m, 'Motion');
    slider(m, 'Idle sway', 0, 3, 0.05, o.vsway === undefined ? 1 : o.vsway, (v) => v.toFixed(2) + 'x', (v) => set('viewmodel', { vsway: v }));
    slider(m, 'Recoil strength', 0, 3, 0.05, o.vrec === undefined ? 1 : o.vrec, (v) => v.toFixed(2) + 'x', (v) => set('viewmodel', { vrec: v }));
    btn(m, 'Test shot', () => { if (bound.vmShot) bound.vmShot(); }, '', 'Fire the gun here to see the recoil and the muzzle flash (Space)');
    const h = mk('div', box, '', 'he-opts'); mk('h5', h, 'Hands');
    selectBox(h, 'Support (left) hand', [['auto', 'Only when a skill is ready'], ['always', 'Always two hands'], ['off', 'Never']], o.vleft || 'auto', (v) => set('viewmodel', { vleft: v === 'auto' ? '' : v }));
    const l = mk('label', h, 'Show hands and sleeves'); const c = mk('input', l); c.type = 'checkbox'; c.checked = !o.vnh; c.onchange = () => { set('viewmodel', { vnh: !c.checked }); commit(); paintPop(); };
    colour(h, 'Glove colour', e.vhand, '#17181a', (v) => set('viewmodel', { vhand: v }), () => set('viewmodel', { vhand: '' }), 'Default');
    colour(h, 'Sleeve colour', e.vsleeve, '#4d4b3f', (v) => set('viewmodel', { vsleeve: v }), () => set('viewmodel', { vsleeve: '' }), 'Default');
    if (bound.editViewmodel) { const hint = mk('div', box, 'The pistol and each hand can be moved, turned and curled on their own in the model editor: pick the pistol or a hand there and use the arrows or drag.', 'he-hint'); hint.style.cssText = 'color:#cdbf9a;font-size:12px;margin:8px 0'; btn(box, '✎ Edit in model editor', () => bound.editViewmodel(), '', 'Opens the model editor on the First person view (the gun and both hands as you see them)'); }
    btn(box, 'Reset the gun look', () => { const keep = { fx: e.fx, fy: e.fy, s: e.s, hide: e.hide }; layer().viewmodel = norm(keep); applyOne('viewmodel'); commit(); paintPop(); }, '', 'Rotation, depth, field of view, sway, recoil and hands back to normal; keeps the place and size');
  }

  // ---- presets: a look for the whole HUD and a place for each part
  function applyPreset(id) {
    const p = SKINS.find((x) => x.id === id); if (!p) return;
    if (mode === 'all') { draft = {}; draftSkin = id; } else { layout = {}; lsSet(SKIN_KEY, id); }
    setSkinId(id); applyHudLayout();
    if (mode === 'me' && hasDefault()) { /* a preset starts from the default */ }
    const W = innerWidth, H = innerHeight;
    requestAnimationFrame(() => {
      for (const [tid, [fx, fy, sc]] of Object.entries(p.place)) {
        const el = itemEl(tid); if (!el || !LAYOUT_IDS.includes(tid)) continue;
        set(tid, { fx: 0, fy: 0, s: sc }); applyOne(tid);
        const r = el.getBoundingClientRect(); if (!r.width) continue;
        set(tid, { s: sc, fx: (fx * W - (r.left + r.width / 2)) / W, fy: (fy * H - (r.top + r.height / 2)) / H });
        fit(tid);
      }
      commit(); refreshAll();
    });
    flash('Preset applied');
  }

  // ---- selection
  function select(id) {
    sel = id; multi = new Set(id ? [id] : []);
    for (const [i] of HUD_ITEMS) itemEl(i)?.classList.toggle('hl-sel', i === sel);
    for (const [i] of HUD_ITEMS) itemEl(i)?.classList.remove('hl-multi');
    paintPop(); paintBar(); placeHandles();
  }
  function toggleMulti(id) {
    if (!sel) return select(id);
    if (multi.has(id)) { multi.delete(id); if (id === sel) sel = [...multi][0] || null; } else multi.add(id);
    for (const [i] of HUD_ITEMS) { itemEl(i)?.classList.toggle('hl-sel', i === sel); itemEl(i)?.classList.toggle('hl-multi', multi.has(i) && i !== sel); }
    paintPop(); paintBar(); placeHandles();
  }
  const group = () => [...multi].filter((i) => !FLAGS[i].fixed && !FLAGS[i].virt && !FLAGS[i].vm && visible(i));
  refreshAll = () => { applyHudLayout(); refreshDmgSample(); if (bar.isConnected) { paintBar(); paintPop(); placeHandles(); } };
  const paintGrid = () => { gridEl.style.setProperty('--g', grid.size + 'px'); gridEl.style.display = grid.show ? '' : 'none'; };

  // ---- aligning
  function align(k) {
    const ids = group().length > 1 ? group() : sel && !FLAGS[sel].fixed && !FLAGS[sel].virt && !FLAGS[sel].vm ? [sel] : [];
    if (!ids.length) return;
    const rs = ids.map((i) => [i, rectOf(i)]);
    let box;
    if (ids.length > 1) box = { l: Math.min(...rs.map(([, r]) => r.left)), r: Math.max(...rs.map(([, r]) => r.right)), t: Math.min(...rs.map(([, r]) => r.top)), b: Math.max(...rs.map(([, r]) => r.bottom)) };
    else box = { l: 0, r: innerWidth, t: 0, b: innerHeight };
    for (const [i, r] of rs) {
      let dx = 0, dy = 0;
      if (k === 'l') dx = box.l - r.left; else if (k === 'r') dx = box.r - r.right; else if (k === 'ch') dx = (box.l + box.r) / 2 - (r.left + r.right) / 2;
      else if (k === 't') dy = box.t - r.top; else if (k === 'b') dy = box.b - r.bottom; else if (k === 'cv') dy = (box.t + box.b) / 2 - (r.top + r.bottom) / 2;
      if (dx || dy) moveBy(i, dx, dy);
    }
    commit(); paintPop();
  }
  function distribute(axis) {
    const ids = group(); if (ids.length < 3) { flash('Pick three or more parts'); return; }
    const rs = ids.map((i) => [i, rectOf(i)]).sort((a, b) => (axis === 'x' ? a[1].left - b[1].left : a[1].top - b[1].top));
    const first = rs[0][1], last = rs[rs.length - 1][1];
    const total = axis === 'x' ? last.right - first.left : last.bottom - first.top;
    const used = rs.reduce((s, [, r]) => s + (axis === 'x' ? r.width : r.height), 0);
    const gap = (total - used) / (rs.length - 1);
    let pos = axis === 'x' ? first.left : first.top;
    for (const [i, r] of rs) { const d = pos - (axis === 'x' ? r.left : r.top); if (d) moveBy(i, axis === 'x' ? d : 0, axis === 'y' ? d : 0); pos += (axis === 'x' ? r.width : r.height) + gap; }
    commit(); paintPop();
  }
  function same(dim) {
    const ids = group().filter((i) => FLAGS[i].box); if (ids.length < 2) return;
    const first = ids.includes(sel) ? sel : ids[0], r = rectOf(first), s0 = get(first).s;
    void s0; for (const i of ids) if (i !== first) set(i, { [dim]: Math.round((dim === 'w' ? r.width : r.height) / get(i).s) });
    commit(); paintPop();
  }

  // ---- resize handles of the selected part
  let lastRect = '';
  function placeHandles() {
    const el = sel && itemEl(sel);
    const ok = !!el && !(sel && FLAGS[sel].virt) && !(sel && get(sel).hide && !FLAGS[sel].vm);
    const fl = sel ? FLAGS[sel] : {};
    const corners = fl.fixed || fl.size; // scale-only parts get the four corners
    for (const h of handles) h.style.display = ok && (!corners || h.dataset.c.length === 2) ? '' : 'none';
    if (!ok) return;
    const r = el.getBoundingClientRect();
    const X = { w: r.left, e: r.right }, Y = { n: r.top, s: r.bottom };
    for (const h of handles) {
      const c = h.dataset.c; let x = r.left + r.width / 2, y = r.top + r.height / 2;
      if (c.includes('w')) x = X.w; if (c.includes('e')) x = X.e; if (c.includes('n')) y = Y.n; if (c.includes('s')) y = Y.s;
      h.style.left = x + 'px'; h.style.top = y + 'px';
    }
    lastRect = [r.left, r.top, r.width, r.height].map(Math.round).join();
  }
  let raf = 0, frameN = 0;
  const loop = () => {
    raf = requestAnimationFrame(loop);
    frameN++;
    if (bound.vmRect) { const vr = bound.vmRect(); const vm = ensureVm(); if (vm && vr) { vm.style.left = vr.x + 'px'; vm.style.top = vr.y + 'px'; vm.style.width = Math.max(40, vr.w) + 'px'; vm.style.height = Math.max(30, vr.h) + 'px'; } }
    const el = sel && itemEl(sel);
    if (el) { const r = el.getBoundingClientRect(); const k = [r.left, r.top, r.width, r.height].map(Math.round).join(); if (k !== lastRect) placeHandles(); }
  };
  raf = requestAnimationFrame(loop);

  // ---- snapping with guide lines
  const showGuide = (axis, pos) => {
    const g = document.createElement('div');
    if (axis === 'x') Object.assign(g.style, { left: pos + 'px', top: '0', width: '1px', height: '100vh' });
    else Object.assign(g.style, { top: pos + 'px', left: '0', height: '1px', width: '100vw' });
    guides.appendChild(g);
  };
  const clearGuides = () => { guides.innerHTML = ''; };
  const targets = (skip) => {
    const xt = [], yt = [];
    if (grid.elems) {
      xt.push(0, innerWidth / 2, innerWidth); yt.push(0, innerHeight / 2, innerHeight);
      for (const oid of LAYOUT_IDS) { if (skip.includes(oid) || !visible(oid)) continue; const q = rectOf(oid); xt.push(q.left, q.left + q.width / 2, q.right); yt.push(q.top, q.top + q.height / 2, q.bottom); }
    }
    return { xt, yt };
  };
  const best = (mine, ts, gridOn) => {
    let b = null; const T = 8;
    for (const m of mine) for (const t of ts) { const d = t - m; if (Math.abs(d) <= T && (!b || Math.abs(d) < Math.abs(b.d))) b = { d, line: t }; }
    if (gridOn) for (const m of [mine[0], mine[mine.length - 1]]) { const d = Math.round(m / grid.size) * grid.size - m; if (Math.abs(d) <= T && (!b || Math.abs(d) < Math.abs(b.d))) b = { d, line: null }; }
    return b;
  };
  function snapMove(ids) {
    clearGuides();
    const rs = ids.map((i) => rectOf(i)).filter(Boolean); if (!rs.length) return;
    const l = Math.min(...rs.map((r) => r.left)), rr = Math.max(...rs.map((r) => r.right)), t = Math.min(...rs.map((r) => r.top)), b = Math.max(...rs.map((r) => r.bottom));
    const { xt, yt } = targets(ids);
    const bx = best([l, (l + rr) / 2, rr], xt, grid.snap), by = best([t, (t + b) / 2, b], yt, grid.snap);
    if (bx || by) for (const i of ids) moveBy(i, bx ? bx.d : 0, by ? by.d : 0);
    if (bx && bx.line !== null) showGuide('x', bx.line);
    if (by && by.line !== null) showGuide('y', by.line);
  }
  /** Keep a part fully on screen by nudging it back (never left unreachable). */
  function fit(id) {
    const fl = FLAGS[id]; const el = itemEl(id); if (!el || fl.fixed || fl.vm || fl.virt) return;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height || get(id).hide) return;
    const M = 6; let nx = 0, ny = 0;
    if (r.left < M) nx = M - r.left; else if (r.right > innerWidth - M) nx = innerWidth - M - r.right;
    if (r.top < M) ny = M - r.top; else if (r.bottom > innerHeight - M) ny = innerHeight - M - r.bottom;
    if (nx || ny) moveBy(id, nx, ny);
  }

  /** Set a width and/or height keeping the part's top-left where it is. */
  function resizeTo(id, patch) {
    const el = itemEl(id), r0 = el.getBoundingClientRect();
    set(id, patch);
    const r1 = el.getBoundingClientRect();
    moveBy(id, r0.left - r1.left, r0.top - r1.top);
  }

  // ---- pointer: drag, resize
  let drag = null, size = null;
  const inUi = (t) => !!(t && t.closest && t.closest('#hud-edit-bar, #hl-tour, .npe, #hs, #xh, .hl-hd'));
  const down = (e) => {
    if (plateOpen) return;
    if (e.button !== undefined && e.button > 0) return;
    const h = e.target.closest ? e.target.closest('.hl-hd') : null;
    if (h && sel) {
      const el = itemEl(sel), r = el.getBoundingClientRect(), o = get(sel), c = h.dataset.c, fl = FLAGS[sel];
      const L = c.includes('w'), R = c.includes('e'), T = c.includes('n'), B = c.includes('s');
      const px = L ? r.right : R ? r.left : r.left + r.width / 2, py = T ? r.bottom : B ? r.top : r.top + r.height / 2;
      size = { id: sel, c, L, R, T, B, r0: r, px, py, cx0: L ? r.left : R ? r.right : r.left + r.width / 2, cy0: T ? r.top : B ? r.bottom : r.top + r.height / 2, s0: o.s, fx0: o.fx, fy0: o.fy, ccx: r.left + r.width / 2, ccy: r.top + r.height / 2, uniform: !!(fl.fixed || fl.size) };
      document.body.classList.add('hl-dragging');
      e.preventDefault(); return;
    }
    if (inUi(e.target)) return;
    const el = e.target.closest ? e.target.closest('.hl-item, #hl-dmgbox') : null;
    if (!el) { if (sel) select(null); return; }
    const id = el.id === 'hl-dmgbox' ? 'dmgnums' : el.id;
    if (e.shiftKey) { toggleMulti(id); e.preventDefault(); return; }
    if (!multi.has(id)) select(id); else if (sel !== id) { sel = id; paintPop(); paintBar(); placeHandles(); }
    if (FLAGS[id].fixed || FLAGS[id].virt) { e.preventDefault(); return; }
    const ids = group().includes(id) ? group() : [id];
    drag = { id, ids, x: e.clientX, y: e.clientY, start: Object.fromEntries(ids.map((i) => [i, { fx: get(i).fx, fy: get(i).fy }])) };
    document.body.classList.add('hl-dragging');
    e.preventDefault();
  };
  const move = (e) => {
    if (size) {
      const z = size, fl = FLAGS[z.id];
      if (z.uniform || e.shiftKey) {
        const vx = z.cx0 - z.px, vy = z.cy0 - z.py, len2 = vx * vx + vy * vy || 1;
        const f = clamp(((e.clientX - z.px) * vx + (e.clientY - z.py) * vy) / len2, 0.4 / z.s0, 3 / z.s0);
        if (fl.fixed || fl.vm) { set(z.id, { s: r2(z.s0 * f) }); return; }
        set(z.id, { s: r2(z.s0 * f), fx: z.fx0 + ((1 - f) * (z.px - z.ccx)) / innerWidth, fy: z.fy0 + ((1 - f) * (z.py - z.ccy)) / innerHeight });
        return;
      }
      let x = e.clientX, y = e.clientY;
      if (!e.altKey) {
        const { xt, yt } = targets([z.id]); clearGuides();
        if (z.L || z.R) { const b = best([x], xt, grid.snap); if (b) { x += b.d; if (b.line !== null) showGuide('x', b.line); } }
        if (z.T || z.B) { const b = best([y], yt, grid.snap); if (b) { y += b.d; if (b.line !== null) showGuide('y', b.line); } }
      }
      const r0 = z.r0, s = z.s0;
      const nl = z.L ? Math.min(x, r0.right - 30 * s) : r0.left, nr = z.R ? Math.max(x, r0.left + 30 * s) : r0.right;
      const nt = z.T ? Math.min(y, r0.bottom - 14 * s) : r0.top, nb = z.B ? Math.max(y, r0.top + 14 * s) : r0.bottom;
      const patch = {};
      if (z.L || z.R) patch.w = Math.round((nr - nl) / s);
      if (z.T || z.B) patch.h = Math.round((nb - nt) / s);
      const el = itemEl(z.id);
      set(z.id, patch);
      const r1 = el.getBoundingClientRect();
      const dx = z.R ? r0.left - r1.left : z.L ? r0.right - r1.right : 0, dy = z.B ? r0.top - r1.top : z.T ? r0.bottom - r1.bottom : 0;
      if (dx || dy) { const o = get(z.id); set(z.id, { fx: o.fx + dx / innerWidth, fy: o.fy + dy / innerHeight }); }
      return;
    }
    if (!drag) return;
    const ddx = e.clientX - drag.x, ddy = e.clientY - drag.y;
    for (const i of drag.ids) set(i, { fx: drag.start[i].fx + ddx / innerWidth, fy: drag.start[i].fy + ddy / innerHeight });
    if (!e.altKey) snapMove(drag.ids); else clearGuides();
  };
  const up = () => {
    document.body.classList.remove('hl-dragging');
    if (size) { const id = size.id; size = null; clearGuides(); fit(id); commit(); paintPop(); }
    if (drag) { const ids = drag.ids; drag = null; clearGuides(); for (const i of ids) fit(i); commit(); paintPop(); }
  };
  const dbl = (e) => {
    if (inUi(e.target) || plateOpen) return;
    const el = e.target.closest ? e.target.closest('.hl-item') : null;
    if (!el || FLAGS[el.id].virt) return;
    set(el.id, { s: 1, w: 0, h: 0 }); fit(el.id); commit(); paintPop();
  };
  const wheel = (e) => {
    if (inUi(e.target) || plateOpen) return;
    const el = e.target.closest ? e.target.closest('.hl-item') : null;
    if (!el || FLAGS[el.id].virt) return;
    e.preventDefault();
    if (sel !== el.id) select(el.id);
    set(el.id, { s: clamp(r2(get(el.id).s - Math.sign(e.deltaY) * 0.05), 0.4, 3) });
    clearTimeout(wheel.t); wheel.t = setTimeout(() => { commit(); paintPop(); }, 250);
  };
  const key = (e) => {
    if (plateOpen) return; // the nameplate editor over this one handles its own keys
    const t = e.target && e.target.tagName;
    if (e.code === 'Escape') { if (!e.repeat) { e.preventDefault(); e.stopImmediatePropagation(); close(); } return; }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); e.stopImmediatePropagation(); e.shiftKey ? redo() : undo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') { e.preventDefault(); e.stopImmediatePropagation(); redo(); return; }
    const typing = t === 'SELECT' || t === 'TEXTAREA' || (t === 'INPUT' && !['range', 'color', 'checkbox'].includes(e.target.type));
    if (typing) return;
    e.stopImmediatePropagation(); // the game's own keys do nothing while the editor is open
    if (e.code === 'Tab') { e.preventDefault(); const ids = HUD_ITEMS.map(([i]) => i); const i = ids.indexOf(sel); select(ids[(i + (e.shiftKey ? ids.length - 1 : 1)) % ids.length]); return; }
    if (!sel) return;
    if (e.code === 'BracketRight' || e.code === 'BracketLeft') { if (!FLAGS[sel].virt) { set(sel, { z: get(sel).z + (e.code === 'BracketRight' ? 1 : -1) }); commit(); paintPop(); } return; }
    if (e.code === 'Delete' || e.code === 'KeyH') { if (!FLAGS[sel].virt) { set(sel, { hide: !get(sel).hide }); commit(); paintPop(); paintBar(); } return; }
    if (e.code === 'Space' && FLAGS[sel].vm) { e.preventDefault(); if (bound.vmShot) bound.vmShot(); return; }
    if (FLAGS[sel].fixed || FLAGS[sel].virt) return;
    const step = e.shiftKey ? grid.size : 1;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.code];
    if (!d) return;
    e.preventDefault();
    for (const i of group().length > 1 ? group() : [sel]) moveBy(i, d[0], d[1]);
    clearTimeout(key.t); key.t = setTimeout(() => { commit(); paintPop(); }, 300);
  };
  const keyUp = (e) => { if (!plateOpen && !(e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName))) e.stopImmediatePropagation(); };
  const hsWatch = new MutationObserver(() => { const open = ['hs', 'xh'].some((i) => document.getElementById(i) && !document.getElementById(i).classList.contains('hidden')); bar.style.display = open ? 'none' : ''; for (const h of handles) h.style.visibility = open ? 'hidden' : ''; if (!open) { applyHudLayout(); refreshDmgSample(); placeHandles(); } });
  for (const i of ['hs', 'xh']) if (document.getElementById(i)) hsWatch.observe(document.getElementById(i), { attributes: true, attributeFilter: ['class'] });
  const onResize = () => { applyHudLayout(); for (const id of LAYOUT_IDS) fit(id); placeHandles(); };
  const noLock = (e) => { if (e.target && e.target.id === 'c') e.stopImmediatePropagation(); }; // a click on the scene must not grab the mouse for the game
  addEventListener('mousedown', noLock, true);
  addEventListener('pointerdown', down, true); addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up); addEventListener('dblclick', dbl);
  addEventListener('wheel', wheel, { passive: false }); addEventListener('keydown', key, true); addEventListener('keyup', keyUp, true); addEventListener('resize', onResize);

  // ---- the quick tour (first time, and from the ? button)
  let tourEl = null;
  const TOUR = [
    ['Move anything', 'Drag any part of the HUD to move it. It snaps to the grid, to other parts and to the screen edges (hold Alt to move freely). Arrow keys nudge it.'],
    ['Resize', 'Drag an edge or a corner to change its width and height. Shift on a corner scales the whole part; the mouse wheel scales too, double-click puts it back.'],
    ['Pick for more', 'Pick a part in the list for its options: colours, border, text size, layer, align. Shift+click picks several to align them. Gun and hands is the 3D pistol: move, turn, resize and change its hands live.'],
    ['Nameplates and presets', 'Edit nameplates… opens the plate editor with a profile for you, allies and enemies. Everything is saved as you go; Esc leaves the editor.'],
  ];
  function startTour(force) {
    if (!force && lsGet(TOUR_KEY)) return;
    let i = 0;
    const show = () => {
      tourEl?.remove(); tourEl = mk('div', document.body, '', ''); tourEl.id = 'hl-tour';
      mk('b', tourEl, `Quick tour ${i + 1} / ${TOUR.length}: ${TOUR[i][0]}`); mk('div', tourEl, TOUR[i][1]);
      const r = mk('div', tourEl, '', 'he-row'); mk('small', r, 'Press ? in the panel to see this again');
      btn(r, 'Skip', () => { lsSet(TOUR_KEY, '1'); tourEl.remove(); tourEl = null; });
      btn(r, i === TOUR.length - 1 ? 'Got it' : 'Next', () => { if (i === TOUR.length - 1) { lsSet(TOUR_KEY, '1'); tourEl.remove(); tourEl = null; } else { i++; show(); } }, 'primary');
    };
    show();
  }

  function close() {
    removeEventListener('mousedown', noLock, true);
    removeEventListener('pointerdown', down, true); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); removeEventListener('dblclick', dbl);
    removeEventListener('wheel', wheel); removeEventListener('keydown', key, true); removeEventListener('keyup', keyUp, true); removeEventListener('resize', onResize);
    cancelAnimationFrame(raf); hsWatch.disconnect(); clearTimeout(key.t); clearTimeout(wheel.t);
    if (plateApi) plateApi.close();
    commit();
    // the owner's unpublished edits to the default are dropped (the player's own layout is saved)
    mode = 'me'; draft = {}; draftPlates = {}; draftSkin = null;
    document.body.classList.remove('hl-edit', 'hl-edit-all', 'hl-dragging');
    for (const [id] of HUD_ITEMS) { const el = itemEl(id); if (el) el.classList.remove('hl-sel', 'hl-multi'); }
    bar.remove(); gridEl.remove(); guides.remove(); tourEl?.remove(); for (const h of handles) h.remove();
    document.getElementById('hl-dmgbox')?.remove();
    endDemo();
    if (hudWasHidden) hud.classList.add('hidden');
    menu.style.display = menuInline;
    editing = false; refreshAll = () => {}; editApi = null;
    const a = document.activeElement; if (a && a.blur && a !== document.body) a.blur();
    applyHudLayout();
    if (opts.done) opts.done();
  }
  editApi = { close };
  paintGrid();
  for (const id of LAYOUT_IDS) fit(id);
  persistFit();
  paintBar(); paintPop();
  refreshDmgSample();
  setTimeout(() => startTour(false), 400);
  function persistFit() { lastSnap = snapNow(); }
}

// ------------------------------------------------------------------ the nameplate editor
let plateOpen = false, plateApi = null;
export const plateEditorOpen = () => plateOpen;
/** Open the visual nameplate editor: a profile for you, for allies and for enemies, a live preview, drag parts and handles, numbers for everything. */
export function openPlateEditor(kindIn) {
  if (plateOpen) { if (kindIn && plateApi) plateApi.setKind(kindIn); return; }
  plateOpen = true;
  const FIG_H = 110, HEAD_Y = 116;
  let kind = kindIn || 'enemy';
  const platesNow = () => (mode === 'all' && editing ? { ...defPlates, ...draftPlates } : { ...defPlates, ...ownPlates });
  let prof = profileFor(kind, platesNow());
  let selP = 'bar';
  let prefs = { snap: true, guides: true, zoom: 0, ...(jget(PLATE_UI_KEY, {}) || {}) };
  let sample = { icon: true, title: true };
  let zoom = 3, ox = 0, oy = 0, needFit = true, lay = null, drag = null, guideData = [];
  const el = (tag, cls, text) => mk(tag, null, text, cls);
  const root = el('div', 'npe'), stage = el('div', 'npe-stage'), over = el('div', 'npe-over');
  const figEl = el('div', 'npe-fig'), ground = el('div', 'npe-ground'), cv = document.createElement('canvas'); cv.className = 'npe-cv';
  const limitEl = el('div', 'npe-limit'), plateBox = el('div', 'npe-plate'), anchorEl = el('div', 'npe-anchor');
  const boxes = {}, chips = {}, tabBtns = {}, rows = [];
  let handles = [], guideEls = [];
  let card = el('div', 'npe-card');
  const commitLayer = () => {
    prof = sanitizeProfile(prof);
    const flat = compactProfile(prof);
    const L = platesLayer();
    L[kind] = flat;
    savePlates(); render();
  };
  const reload = (k) => { kind = k; prof = profileFor(kind, platesNow()); needFit = true; render(); };
  // ---- building
  root.tabIndex = -1;
  for (const t of ['keydown', 'keyup', 'mousedown', 'mouseup', 'click', 'dblclick', 'wheel', 'contextmenu', 'pointerdown']) root.addEventListener(t, (e) => e.stopPropagation());
  figEl.innerHTML = `<svg viewBox="0 0 52 ${FIG_H}" width="100%" height="100%"><defs><linearGradient id="npe-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8b93a6"/><stop offset="1" stop-color="#50566a"/></linearGradient></defs><circle cx="26" cy="12" r="10" fill="url(#npe-g)"/><path d="M12 28 Q26 22 40 28 L44 66 L36 68 L35 100 L28 102 L26 76 L24 102 L17 100 L16 68 L8 66 Z" fill="url(#npe-g)"/></svg>`;
  stage.append(ground, figEl, cv, limitEl, over);
  for (const id of PLATE_PARTS) {
    const b = el('div', 'npe-box'); b.tabIndex = 0; b.setAttribute('role', 'button'); b.setAttribute('aria-label', `${PART_LABEL[id]}: drag to move, arrow keys to nudge`);
    b.append(el('b', '', PART_LABEL[id]));
    b.addEventListener('pointerdown', (ev) => beginMove(ev, id));
    b.addEventListener('focus', () => { if (selP !== id) select(id); });
    boxes[id] = b; over.append(b);
  }
  over.append(plateBox, anchorEl); plateBox.append(el('b', '', 'Whole plate'));
  anchorEl.append(el('i'), el('span', '', ''));
  anchorEl.addEventListener('pointerdown', (ev) => beginOffset(ev));
  for (const c of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) { const h = el('div', 'npe-handle'); h.dataset.c = c; h.addEventListener('pointerdown', (ev) => beginResize(ev, c)); handles.push(h); over.append(h); }
  const plateHandle = el('div', 'npe-handle plate'); plateHandle.title = 'Drag to scale the whole plate (Shift keeps its shape)'; plateHandle.addEventListener('pointerdown', (ev) => beginScale(ev)); over.append(plateHandle);
  for (let i = 0; i < 6; i++) { const g = el('div', 'npe-guide'); g.style.display = 'none'; guideEls.push(g); over.append(g); }
  stage.append(el('div', 'npe-hint', 'Drag a part to move it (the parts hung from it come along), its square handles to resize it; the round handle scales the whole plate and the blue ring lifts the plate. Arrow keys nudge (Shift = 10). Alt ignores snapping. Esc closes.'));
  stage.addEventListener('pointerdown', (ev) => { if (ev.target === stage || ev.target === over) select(null); });
  const panel = el('div', 'npe-panel'), head = el('div', 'npe-head');
  head.append(el('b', '', 'Edit nameplates'));
  const done = el('button', 'b primary', 'Done (Esc)'); done.addEventListener('click', () => close()); head.append(done);
  const tabs = el('div', 'npe-tabs'); tabs.setAttribute('role', 'tablist');
  for (const k of PLATE_KINDS) {
    const t = el('button', '', KIND_LABEL[k]); t.setAttribute('role', 'tab');
    t.title = k === 'me' ? 'Your own nameplate (seen in the kill camera and when you spectate yourself)' : k === 'ally' ? 'Nameplates of your teammates' : 'Nameplates of enemies, bots and dummies';
    t.addEventListener('click', () => reload(k));
    t.addEventListener('keydown', (ev) => { if (ev.code === 'ArrowRight' || ev.code === 'ArrowLeft') { ev.preventDefault(); ev.stopPropagation(); const i = PLATE_KINDS.indexOf(k); const n = PLATE_KINDS[(i + (ev.code === 'ArrowRight' ? 1 : 2)) % 3]; reload(n); tabBtns[n].focus(); } });
    tabBtns[k] = t; tabs.append(t);
  }
  const scroll = el('div', 'npe-scroll');
  const barRow = el('div', 'npe-bar');
  const chk = (parent, text, get, set, title = '') => { const l = el('label'); const c = document.createElement('input'); c.type = 'checkbox'; c.checked = get(); c.addEventListener('change', () => { set(c.checked); lsSet(PLATE_UI_KEY, JSON.stringify(prefs)); render(); }); l.title = title; l.append(c, document.createTextNode(text)); parent.append(l); return c; };
  chk(barRow, 'Snap', () => prefs.snap, (v) => (prefs.snap = v), 'Parts snap to each other and to the middle line while you drag (hold Alt to skip a snap)');
  chk(barRow, 'Guide lines', () => prefs.guides, (v) => (prefs.guides = v));
  const zl = el('label', '', 'Zoom '); const zs = document.createElement('select');
  for (const [v, t] of [[0, 'Fit'], [1, '1×'], [2, '2×'], [3, '3×'], [4, '4×']]) zs.append(new Option(t, String(v)));
  zs.value = String(prefs.zoom); zs.addEventListener('change', () => { prefs.zoom = Number(zs.value); needFit = true; lsSet(PLATE_UI_KEY, JSON.stringify(prefs)); render(); }); zl.append(zs); barRow.append(zl);
  scroll.append(barRow);
  const prev = el('div', 'npe-bar'); prev.append(el('small', '', 'Sample shows:'));
  chk(prev, 'Icon', () => sample.icon, (v) => (sample.icon = v)); chk(prev, 'Title', () => sample.title, (v) => (sample.title = v));
  scroll.append(prev);
  scroll.append(el('div', 'npe-sec', 'Parts (click one here or in the picture)'));
  const chipRow = el('div', 'npe-chips');
  for (const id of ['plate', ...PLATE_PARTS]) { const c = el('button', 'npe-chip', id === 'plate' ? 'Whole plate' : PART_LABEL[id]); c.addEventListener('click', () => select(id)); chips[id] = c; chipRow.append(c); }
  scroll.append(chipRow, card);
  scroll.append(el('div', 'npe-sec', 'Start from'));
  const pr = el('div', 'npe-presets');
  for (const p of PLATE_PRESETS) { const b = el('button', 'b', p.name); b.title = p.desc; b.addEventListener('click', () => { prof = p.make(); needFit = true; commitLayer(); }); pr.append(b); }
  scroll.append(pr);
  const copyRow = el('div', 'npe-bar'); const from = document.createElement('select'); for (const k of PLATE_KINDS) from.append(new Option(KIND_LABEL[k], k));
  const cb = el('button', 'b', 'Copy to this tab'); cb.addEventListener('click', () => { const f = from.value; if (f === kind) return; prof = profileFor(f, platesNow()); commitLayer(); });
  const co = el('button', 'b', 'Copy this to all others'); co.addEventListener('click', () => { const L = platesLayer(); for (const k of PLATE_KINDS) if (k !== kind) L[k] = compactProfile(prof); savePlates(); render(); });
  const lab = el('label', '', 'Copy from '); lab.append(from); copyRow.append(lab, cb, co); scroll.append(copyRow);
  const resetRow = el('div', 'npe-bar');
  const confirm = (b, text, act) => { let t = 0; b.addEventListener('click', () => { if (!t) { b.textContent = 'Click again to confirm'; t = setTimeout(() => { b.textContent = text; t = 0; }, 3000); return; } clearTimeout(t); t = 0; b.textContent = text; act(); }); };
  const rp = el('button', 'b warn', 'Reset this profile'); confirm(rp, 'Reset this profile', () => { const L = platesLayer(); delete L[kind]; savePlates(); prof = profileFor(kind, platesNow()); needFit = true; render(); });
  const ra = el('button', 'b warn', 'Reset all three'); confirm(ra, 'Reset all three', () => { const L = platesLayer(); for (const k of PLATE_KINDS) delete L[k]; savePlates(); prof = profileFor(kind, platesNow()); needFit = true; render(); });
  resetRow.append(rp, ra); scroll.append(resetRow);
  const enabledIf = (path) => {
    const p = prof;
    switch (path) {
      case 'fade.near': case 'fade.far': return p.fade.on;
      case 'name.custom': return p.name.color === 'custom';
      case 'bar.custom': return p.bar.color === 'custom';
      case 'bar.allyCol': case 'bar.enemyCol': return p.bar.color === 'team';
      case 'bar.textSize': return p.bar.text !== 'none';
      case 'name.size': case 'name.weight': case 'name.color': case 'name.outline': return p.name.show;
      case 'icon.size': return p.icon.show; case 'title.size': return p.title.show;
      default: return path.startsWith('bar.') && path !== 'bar.show' ? p.bar.show : true;
    }
  };
  function buildField(f) {
    const row = el('div', 'npe-row'); row.append(el('label', '', f.label + (f.unit && f.kind === 'num' ? ` (${f.unit})` : '')));
    const ctl = el('div', 'ctl');
    const getv = () => getPath(prof, f.path);
    const setv = (v) => { if (f.path === 'anchor') needFit = true; setPath(prof, f.path, v); commitLayer(); };
    let refresh = () => {};
    if (f.kind === 'bool') { const c = document.createElement('input'); c.type = 'checkbox'; c.addEventListener('change', () => setv(c.checked)); ctl.append(c); refresh = () => (c.checked = !!getv()); }
    else if (f.kind === 'num') {
      const r = document.createElement('input'); r.type = 'range'; r.min = f.min; r.max = f.max; r.step = f.step || 1;
      const n = document.createElement('input'); n.type = 'number'; n.min = r.min; n.max = r.max; n.step = r.step;
      r.addEventListener('input', () => setv(Number(r.value))); n.addEventListener('change', () => { if (n.value !== '') setv(Number(n.value)); else refresh(); });
      ctl.append(r, n); refresh = () => { const v = String(getv()); r.value = v; if (document.activeElement !== n) n.value = v; };
    } else if (f.kind === 'choice') { const s = document.createElement('select'); for (const [v, t] of f.choices) s.append(new Option(t, v)); s.addEventListener('change', () => setv(s.value)); ctl.append(s); refresh = () => (s.value = String(getv())); }
    else { const c = document.createElement('input'); c.type = 'color'; c.addEventListener('input', () => setv(c.value)); ctl.append(c); refresh = () => (c.value = String(getv())); }
    row.append(ctl);
    rows.push({ row, refresh: () => { refresh(); const on = enabledIf(f.path); row.classList.toggle('off', !on); for (const i of ctl.querySelectorAll('input,select')) i.disabled = !on; } });
    return row;
  }
  for (const g of FIELD_GROUPS) {
    const d = document.createElement('details'); d.open = g === 'Plate'; d.append(el('summary', '', g));
    const body = el('div'); for (const f of PLATE_FIELDS.filter((x) => x.group === g)) body.append(buildField(f)); d.append(body); scroll.append(d);
  }
  panel.append(head, tabs, scroll); root.append(stage, panel);
  document.body.append(root);
  window.addEventListener('keydown', onKey, true); window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp);
  const ro = new ResizeObserver(() => { needFit = true; render(); }); ro.observe(stage);
  const opener = document.activeElement;
  // ---- state helpers
  function select(s) { selP = s; render(); }
  function measure() {
    const g = cv.getContext('2d');
    return g;
  }
  const sampleData = () => ({ name: kind === 'me' ? 'You' : kind === 'ally' ? 'Aldric' : 'Grimjaw', hp: 70, mh: 100, am: 21, amMax: 30, cast: { name: 'Polymorph', p: 0.62, armed: false }, ally: kind !== 'enemy', kind, pf: { i: sample.icon ? '\u{1F525}' : '', t: sample.title ? 'Veteran' : '', tc: '#ffd54a', nc: '#5fd8f0', ns: '' }, prof });
  function sx(x) { return ox + x * zoom; }
  function sy(y) { return oy + y * zoom; }
  const feetY = () => 0;
  function render() {
    if (!plateOpen) return;
    const W = stage.clientWidth, H = stage.clientHeight; if (!W || !H) return;
    const d = sampleData();
    lay = drawPlateWith(d);
    if (needFit) refit(W, H);
    const k = zoom;
    // the canvas is redrawn at the zoom for a crisp picture
    drawPlate(cv, { ...d, k: Math.max(1, Math.round(k * 2) / 2) });
    cv.style.width = PLATE_CW * k + 'px'; cv.style.height = PLATE_CH * k + 'px';
    cv.style.left = ox - PLATE_AX * k + 'px'; cv.style.top = oy - PLATE_AY * k + 'px';
    limitEl.style.left = cv.style.left; limitEl.style.top = cv.style.top; limitEl.style.width = cv.style.width; limitEl.style.height = cv.style.height;
    // the sample unit: feet on the ground line, the anchor above its head or at its feet
    const headA = prof.anchor === 'head';
    const figW = 52 * k, figH = FIG_H * k;
    const groundY = oy + (headA ? HEAD_Y : 6) * k + prof.offsetY * k; // y of the feet
    figEl.style.width = figW + 'px'; figEl.style.height = figH + 'px'; figEl.style.left = ox - figW / 2 + 'px'; figEl.style.top = groundY - figH + 'px';
    ground.style.width = 140 * k + 'px'; ground.style.height = 18 * k + 'px'; ground.style.left = ox - 70 * k + 'px'; ground.style.top = groundY - 9 * k + 'px';
    layoutOverlay();
    paintGuides();
    for (const r of rows) r.refresh();
    for (const [kk, b] of Object.entries(tabBtns)) b.setAttribute('aria-selected', String(kk === kind));
    for (const [id, c] of Object.entries(chips)) { c.classList.toggle('sel', selP === id); c.classList.toggle('off', id !== 'plate' && !lay.parts[id].vis); }
    paintCard();
  }
  function drawPlateWith(d) {
    const g = cv.getContext('2d');
    g.font = fontOf(prof.name.size, prof.name.weight);
    const nameW = g.measureText(d.name).width + 2;
    g.font = fontOf(prof.title.size, 'bold');
    const tt = d.pf.t ? d.pf.t.toUpperCase() : '';
    const titleW = tt ? g.measureText(tt).width + 2 : 0;
    return plateLayout(prof, { nameW, hasIcon: !!d.pf.i, hasTitle: !!d.pf.t, titleW });
  }
  function refit(W, H) {
    needFit = false;
    let x0 = -90, x1 = 90, y0 = -HEAD_Y - 0, y1 = 20;
    const b = lay.bounds;
    const off = prof.anchor === 'head' ? 0 : 0;
    // everything that must be in view, relative to the anchor: the sample unit and the whole plate
    const feetRel = (prof.anchor === 'head' ? HEAD_Y : 6) + prof.offsetY;
    y0 = Math.min(-FIG_H + feetRel, b ? b.y - 8 : 0) - off; y1 = Math.max(feetRel + 12, 12);
    if (b) { x0 = Math.min(x0, b.x - 8); x1 = Math.max(x1, b.x + b.w + 8); }
    const availH = H - 30;
    zoom = prefs.zoom || Math.max(1, Math.min(4, Math.floor(Math.min((W - 30) / (x1 - x0), (availH - 20) / (y1 - y0)) * 10) / 10));
    ox = W / 2 - ((x0 + x1) / 2) * zoom; oy = availH / 2 + 4 - ((y0 + y1) / 2) * zoom;
  }
  function layoutOverlay() {
    const Z = zoom;
    for (const id of PLATE_PARTS) {
      const r = lay.parts[id], b = boxes[id];
      b.style.display = r.vis ? '' : 'none';
      b.style.left = sx(r.x) + 'px'; b.style.top = sy(r.y) + 'px'; b.style.width = Math.max(6, r.w * Z) + 'px'; b.style.height = Math.max(6, r.h * Z) + 'px';
      b.classList.toggle('sel', selP === id); b.style.zIndex = selP === id ? '2' : '1';
    }
    const a = anchorEl; a.style.left = sx(-150) + 'px'; a.style.width = 300 * Z + 'px'; a.style.top = sy(0) + 'px';
    a.lastElementChild.textContent = prof.anchor === 'head' ? 'Head anchor' : 'Feet anchor';
    const bnd = lay.bounds, pb = plateBox;
    pb.style.display = bnd ? '' : 'none'; plateHandle.style.display = bnd ? '' : 'none';
    if (bnd) {
      const pad = 4;
      pb.style.left = sx(bnd.x) - pad + 'px'; pb.style.top = sy(bnd.y) - pad + 'px'; pb.style.width = bnd.w * Z + pad * 2 + 'px'; pb.style.height = bnd.h * Z + pad * 2 + 'px';
      pb.classList.toggle('sel', selP === 'plate');
      plateHandle.style.left = sx(bnd.x + bnd.w) + pad + 'px'; plateHandle.style.top = sy(bnd.y) - pad + 'px';
    }
    // handles of the picked part
    const part = selP && selP !== 'plate' ? lay.parts[selP] : null;
    for (const h of handles) {
      if (!part || !part.vis) { h.style.display = 'none'; continue; }
      const c = h.dataset.c;
      const edgeOk = selP === 'bar'; // the bar has free width and height; text parts are resized by their corners
      if (selP === 'res' || selP === 'cast') { h.style.display = 'none'; continue; } // these two take their height from the card
      if (!edgeOk && c.length === 1) { h.style.display = 'none'; continue; }
      h.style.display = '';
      let x = part.x + part.w / 2, y = part.y + part.h / 2;
      if (c.includes('w')) x = part.x; if (c.includes('e')) x = part.x + part.w; if (c.includes('n')) y = part.y; if (c.includes('s')) y = part.y + part.h;
      h.style.left = sx(x) + 'px'; h.style.top = sy(y) + 'px';
    }
  }
  function paintGuides() {
    guideEls.forEach((g) => (g.style.display = 'none'));
    if (!prefs.guides) return;
    guideData.slice(0, guideEls.length).forEach((gd, i) => {
      const g = guideEls[i]; g.style.display = '';
      if (gd.axis === 'x') Object.assign(g.style, { left: sx(gd.pos) + 'px', top: '0', width: '1px', height: '100%' });
      else Object.assign(g.style, { top: sy(gd.pos) + 'px', left: '0', height: '1px', width: '100%' });
    });
  }
  function paintCard() {
    card.replaceChildren();
    if (!selP) { card.append(el('small', '', 'Pick a part to move or resize it.')); return; }
    if (selP === 'plate') {
      card.append(el('h4', '', 'Whole plate'));
      const r = el('div', 'r'); numField(r, 'Width ×', prof.scaleW, 0.4, 3, 0.05, (v) => { prof.scaleW = v; commitLayer(); }); numField(r, 'Height ×', prof.scaleH, 0.4, 3, 0.05, (v) => { prof.scaleH = v; commitLayer(); }); numField(r, 'Lift px', prof.offsetY, -120, 120, 1, (v) => { prof.offsetY = v; commitLayer(); });
      card.append(r); return;
    }
    const id = selP, r0 = el('div', 'r'); card.append(el('h4', '', PART_LABEL[id]));
    const off = prof.parts[id];
    numField(r0, 'Move across', off.dx, -220, 220, 1, (v) => { off.dx = v; commitLayer(); }); numField(r0, 'Move down', off.dy, -220, 220, 1, (v) => { off.dy = v; commitLayer(); });
    card.append(r0);
    const r1 = el('div', 'r');
    if (id === 'bar') { numField(r1, 'Width', prof.bar.w, 40, 420, 1, (v) => { prof.bar.w = v; commitLayer(); }); numField(r1, 'Height', prof.bar.h, 3, 44, 1, (v) => { prof.bar.h = v; commitLayer(); }); }
    else if (id === 'name') numField(r1, 'Text size', prof.name.size, 10, 60, 1, (v) => { prof.name.size = v; commitLayer(); });
    else if (id === 'title') numField(r1, 'Text size', prof.title.size, 8, 40, 1, (v) => { prof.title.size = v; commitLayer(); });
    else if (id === 'res') numField(r1, 'Height', prof.res.h, 2, 8, 1, (v) => { prof.res.h = v; commitLayer(); });
    else if (id === 'cast') numField(r1, 'Height', prof.cast.h, 4, 12, 1, (v) => { prof.cast.h = v; commitLayer(); });
    else numField(r1, 'Size', prof.icon.size, 10, 60, 1, (v) => { prof.icon.size = v; commitLayer(); });
    const rs = el('button', 'b', 'Reset this part'); rs.addEventListener('click', () => { const d = defaultProfile(); off.dx = 0; off.dy = 0; if (id === 'bar') { prof.bar.w = d.bar.w; prof.bar.h = d.bar.h; } else if (id === 'name') prof.name.size = d.name.size; else if (id === 'title') prof.title.size = d.title.size; else if (id === 'res') prof.res.h = d.res.h; else if (id === 'cast') prof.cast.h = d.cast.h; else prof.icon.size = d.icon.size; commitLayer(); });
    r1.append(rs); card.append(r1);
    if (id !== 'bar') card.append(el('small', '', id === 'name' ? 'The icon hangs from the name and moves with it.' : id === 'title' ? 'The name hangs from the title and moves with it.' : id === 'res' ? 'Rounds left in the magazine. It hangs from the health bar.' : id === 'cast' ? 'The skill someone is using right now, or has armed and not fired yet.' : ''));
    else card.append(el('small', '', 'The title and the name hang from the bar: move the bar and they come along.'));
  }
  function numField(parent, label, val, min, max, step, onSet) {
    const l = el('label', '', label + ' '); const i = document.createElement('input'); i.type = 'number'; i.min = min; i.max = max; i.step = step; i.value = String(Math.round(val * 100) / 100);
    i.addEventListener('change', () => { if (i.value === '') return; onSet(clamp(Number(i.value), min, max)); }); l.append(i); parent.append(l);
  }
  // ---- dragging
  const pt = (ev) => { const r = stage.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };
  const ux = (sxv) => (sxv - ox) / zoom, uy = (syv) => (syv - oy) / zoom;
  function beginMove(ev, id) {
    ev.preventDefault(); ev.stopPropagation(); select(id);
    const p = pt(ev), o = prof.parts[id];
    const kids = new Set(DESCENDANTS[id]);
    drag = { kind: 'move', id, px: p.x, py: p.y, dx0: o.dx, dy0: o.dy, others: PLATE_PARTS.filter((q) => q !== id && !kids.has(q) && lay.parts[q].vis).map((q) => lay.parts[q]), rect: { ...lay.parts[id] } };
    (ev.target).setPointerCapture?.(ev.pointerId);
  }
  function beginOffset(ev) { ev.preventDefault(); ev.stopPropagation(); const p = pt(ev); drag = { kind: 'offset', px: p.x, py: p.y, y0: prof.offsetY }; }
  function beginScale(ev) { ev.preventDefault(); ev.stopPropagation(); select('plate'); const p = pt(ev); drag = { kind: 'scale', px: p.x, py: p.y, w0: prof.scaleW, h0: prof.scaleH, b: { ...lay.bounds } }; }
  function beginResize(ev, c) {
    ev.preventDefault(); ev.stopPropagation();
    const id = selP; if (!id || id === 'plate' || id === 'res' || id === 'cast') return;
    const p = pt(ev), r = lay.parts[id];
    drag = { kind: 'resize', id, c, px: p.x, py: p.y, rect: { ...r }, size0: id === 'bar' ? { w: prof.bar.w, h: prof.bar.h } : id === 'name' ? prof.name.size : id === 'title' ? prof.title.size : prof.icon.size };
  }
  function snapParts(id, dxy) {
    // find the nearest alignment of the moving part's edges / centre with the other parts and the middle line
    const d = drag, T = 7 / zoom; guideData = [];
    const r = { x: d.rect.x + dxy.dx, y: d.rect.y + dxy.dy, w: d.rect.w, h: d.rect.h };
    const xs = [0], ys = [0];
    for (const q of d.others) { xs.push(q.x, q.x + q.w / 2, q.x + q.w); ys.push(q.y, q.y + q.h / 2, q.y + q.h); }
    let bx = null, by = null;
    for (const m of [r.x, r.x + r.w / 2, r.x + r.w]) for (const t of xs) { const dd = t - m; if (Math.abs(dd) <= T && (!bx || Math.abs(dd) < Math.abs(bx.d))) bx = { d: dd, line: t }; }
    for (const m of [r.y, r.y + r.h / 2, r.y + r.h]) for (const t of ys) { const dd = t - m; if (Math.abs(dd) <= T && (!by || Math.abs(dd) < Math.abs(by.d))) by = { d: dd, line: t }; }
    if (bx) guideData.push({ axis: 'x', pos: bx.line }); if (by) guideData.push({ axis: 'y', pos: by.line });
    void id; return { dx: bx ? bx.d : 0, dy: by ? by.d : 0 };
  }
  function onMove(ev) {
    if (!drag || !plateOpen) return;
    const p = pt(ev), d = drag;
    if (d.kind === 'move') {
      let ddx = (p.x - d.px) / zoom, ddy = (p.y - d.py) / zoom;
      if (prefs.snap && !ev.altKey) { const s = snapParts(d.id, { dx: ddx, dy: ddy }); ddx += s.dx; ddy += s.dy; } else guideData = [];
      prof.parts[d.id].dx = clamp(Math.round(d.dx0 + ddx), -220, 220); prof.parts[d.id].dy = clamp(Math.round(d.dy0 + ddy), -220, 220);
    } else if (d.kind === 'offset') {
      prof.offsetY = clamp(Math.round(d.y0 - (p.y - d.py) / zoom), -120, 120);
    } else if (d.kind === 'scale') {
      const b = d.b, cx = b.x + b.w, cy = b.y;
      const fw = clamp((b.w + (p.x - d.px) / zoom * 1) / b.w, 0.4, 3), fh = clamp((b.h - (p.y - d.py) / zoom) / b.h, 0.4, 3);
      void cx; void cy;
      if (ev.shiftKey) { const f = (fw + fh) / 2; prof.scaleW = Math.round(d.w0 * f * 20) / 20; prof.scaleH = Math.round(d.h0 * f * 20) / 20; }
      else { prof.scaleW = Math.round(d.w0 * fw * 20) / 20; prof.scaleH = Math.round(d.h0 * fh * 20) / 20; }
      prof.scaleW = clamp(prof.scaleW, 0.4, 3); prof.scaleH = clamp(prof.scaleH, 0.4, 3);
    } else if (d.kind === 'resize') {
      const r = d.rect, c = d.c, ddx = (p.x - d.px) / zoom, ddy = (p.y - d.py) / zoom;
      if (d.id === 'bar') {
        // the bar is centred: an edge handle changes its width by twice the movement; the height grows upwards or downwards
        const fr = prof.bar.border === 'none' ? 0 : prof.bar.border === 'thick' ? 4 : 2;
        if (c.includes('e')) prof.bar.w = clamp(Math.round(d.size0.w + ddx * 2), 40, 420);
        if (c.includes('w')) prof.bar.w = clamp(Math.round(d.size0.w - ddx * 2), 40, 420);
        if (c.includes('s')) prof.bar.h = clamp(Math.round(d.size0.h + ddy), 3, 44);
        if (c.includes('n')) prof.bar.h = clamp(Math.round(d.size0.h - ddy), 3, 44);
        void fr;
      } else {
        // text and icon: the corner scales the size by the distance moved along the diagonal
        const sgx = c.includes('w') ? -1 : 1, sgy = c.includes('n') ? -1 : 1;
        const f = clamp(1 + ((ddx * sgx) / Math.max(10, r.w) + (ddy * sgy) / Math.max(8, r.h)) / 2, 0.3, 4);
        const v = Math.round(d.size0 * f);
        if (d.id === 'name') prof.name.size = clamp(v, 10, 60); else if (d.id === 'title') prof.title.size = clamp(v, 8, 40); else prof.icon.size = clamp(v, 10, 60);
      }
    }
    commitLayer();
  }
  function onUp() { if (!drag) return; drag = null; guideData = []; render(); }
  function onKey(ev) {
    if (!plateOpen) return;
    if (ev.code === 'Escape' && !ev.repeat) { ev.preventDefault(); ev.stopImmediatePropagation(); close(); return; }
    const t = ev.target;
    const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || !!(t.closest && t.closest('.npe-tabs')));
    ev.stopImmediatePropagation();
    if (!typing && selP && ev.code.startsWith('Arrow') && !ev.ctrlKey && !ev.metaKey) {
      ev.preventDefault();
      const step = ev.shiftKey ? 10 : 1;
      const dx = ev.code === 'ArrowLeft' ? -step : ev.code === 'ArrowRight' ? step : 0, dy = ev.code === 'ArrowUp' ? -step : ev.code === 'ArrowDown' ? step : 0;
      if (selP === 'plate') prof.offsetY = clamp(prof.offsetY - dy, -120, 120);
      else { const o = prof.parts[selP]; o.dx = clamp(o.dx + dx, -220, 220); o.dy = clamp(o.dy + dy, -220, 220); }
      commitLayer();
    }
  }
  function close() {
    if (!plateOpen) return;
    plateOpen = false; plateApi = null; drag = null;
    window.removeEventListener('keydown', onKey, true); window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp);
    ro.disconnect(); root.remove();
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    if (editing) refreshAll();
  }
  void measure; void feetY;
  plateApi = { close, setKind: reload };
  render();
  tabBtns[kind].focus();
}

/** Starting points for a nameplate profile (the first one is the built-in look). */
export const PLATE_PRESETS = [
  { id: 'classic', name: 'Classic', desc: 'The nameplate as it has always looked.', make: () => defaultProfile() },
  { id: 'minimal', name: 'Minimal', desc: 'A thin bar and a small name; no icon or title.', make: () => { const p = defaultProfile(); p.bar.w = 150; p.bar.h = 6; p.name.size = 20; p.name.weight = 'normal'; p.icon.show = false; p.title.show = false; return p; } },
  { id: 'bold', name: 'Big and bold', desc: 'Large heavy names, a tall bar with its percent.', make: () => { const p = defaultProfile(); p.scaleW = 1.2; p.scaleH = 1.2; p.bar.h = 20; p.bar.text = 'percent'; p.bar.textSize = 16; p.bar.border = 'thick'; p.name.size = 34; p.name.weight = 'heavy'; p.name.outline = 'strong'; return p; } },
  { id: 'raid', name: 'Raid-style', desc: 'A wide flat bar coloured by health, with its percent; just the name.', make: () => { const p = defaultProfile(); p.bar.w = 260; p.bar.h = 22; p.bar.color = 'health'; p.bar.text = 'percent'; p.bar.textSize = 16; p.name.size = 22; p.name.outline = 'strong'; p.icon.show = false; p.title.show = false; return p; } },
  { id: 'nameonly', name: 'Name only', desc: 'No health bar, only the name and title.', make: () => { const p = defaultProfile(); p.bar.show = false; return p; } },
  { id: 'barfirst', name: 'Bar only', desc: 'Only a health bar: no name, icon or title.', make: () => { const p = defaultProfile(); p.name.show = false; p.icon.show = false; p.title.show = false; p.bar.h = 14; return p; } },
];
