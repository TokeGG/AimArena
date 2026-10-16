// The numbers of the skill visuals that devs can tune (dev panel: Animations > Effects). No browser or three.js here: the server checks saved values with cleanVfx().
/** Default colour of every skill (the dev panel's Effects page and the skill bar read these). */
export const VFX_COLOR = {
  dash: '#dfe8ff', shield: '#7fe9ff', heal: '#4ade80', shockwave: '#ffb347', pushback: '#ffb347', bind: '#b36bff', firepool: '#ff6a1a', nova: '#6ab8ff', barbed: '#d01030',
  blink: '#b5e8ff', grapple: '#cfd8e6', smoke: '#c8ccd4', decoy: '#e2b84a', slowtrap: '#6ab8ff', mark: '#ffd24a', gravity: '#a070ff', polymorph: '#ff9be8', overcharge: '#ffd24a',
};
export const VFX_IDS = Object.keys(VFX_COLOR);
/** Limits of the editable numbers (devdata.js checks saved values against these). */
export const VFX_BOUNDS = { i: [0, 2.5], s: [0.4, 2.5] };
export const VFX_GLOBAL = { flash: [0, 1.5, 1, 'Screen flash', 'How strong the edge-of-screen flash is when you cast a skill on yourself (dash, blink, heal, shield). The middle of the screen is never covered.'], aura: [0, 2, 1, 'Status auras', 'How many sparks and drips show on players who are burning, bleeding, slowed, rooted, shielded or turned into a sheep.'] };
export const VFX_INFO = {
  dash: ['Dash', 'Speed streaks and a ring at the start, a trail while dashing.'], shield: ['Shield', 'Cast ring, a hex bubble with ripples where it is hit.'], heal: ['Heal', 'Sparkles and plus signs rising.'],
  shockwave: ['Shockwave', 'Orange trail, a ring and dust where it lands.'], pushback: ['Pushback', 'A big ground shock ring with dust.'], bind: ['Bind', 'Purple glow on the gun, vines round the rooted player.'],
  firepool: ['Fire Pool', 'Fiery trail, flare on impact, flames over a scorched circle.'], nova: ['Frost Nova', 'Frost ring with ice shards; slowed players get a frost shimmer.'],
  barbed: ['Barbed Rounds', 'Red glow on the gun, blood drips on bleeding players.'], blink: ['Blink', 'Afterimage at both ends and sparkles between.'], grapple: ['Grapple', 'A rope from your hand to the hook and a spark where it bites.'],
  smoke: ['Smoke', 'Puff burst and billowing clouds.'], decoy: ['Decoy', 'Flicker when the copy appears, a pop of shards when it is hit.'], slowtrap: ['Slow Trap', 'A rune circle on the ground, ice burst when it springs.'],
  mark: ['Mark', 'A closing reticle on the marked player and a ping above them.'], gravity: ['Gravity Well', 'Particles spiralling into the field.'], polymorph: ['Polymorph', 'A poof of wool and stars when the sheep appears and when it ends.'],
  overcharge: ['Overcharge', 'Crackling sparks on the gun, a lightning burst on the next shot.'],
};


/** Saved numbers -> only what differs in a valid form: { skill: { i, s, c }, _: { flash, aura } }. */
export function cleanVfx(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, +v.toFixed(2))) : undefined);
  for (const id of VFX_IDS) {
    const r = raw[id]; if (!r || typeof r !== 'object') continue;
    const o = {}, i = num(r.i, ...VFX_BOUNDS.i), s = num(r.s, ...VFX_BOUNDS.s);
    if (i !== undefined && i !== 1) o.i = i;
    if (s !== undefined && s !== 1) o.s = s;
    if (typeof r.c === 'string' && /^#[0-9a-fA-F]{6}$/.test(r.c) && r.c.toLowerCase() !== VFX_COLOR[id]) o.c = r.c.toLowerCase();
    if (Object.keys(o).length) out[id] = o;
  }
  if (raw._ && typeof raw._ === 'object') {
    const g = {};
    for (const k of Object.keys(VFX_GLOBAL)) { const v = num(raw._[k], VFX_GLOBAL[k][0], VFX_GLOBAL[k][1]); if (v !== undefined && v !== 1) g[k] = v; }
    if (Object.keys(g).length) out._ = g;
  }
  return out;
}
