// The numbers of the skill visuals that devs can tune (dev panel: Animations > Effects). No browser or three.js here: the server checks saved values with cleanVfx().
/** Default colour of every skill (the dev panel's Effects page and the skill bar read these). */
export const VFX_COLOR = { // every power has a colour of its own: the weapon turns to it while the power is ready, so no two may look alike
  dash: '#eef4ff', blink: '#ffe9b0', grapple: '#1fd6a8',
  shield: '#7fe0ff', heal: '#7be86a', smoke: '#aab4c4',
  shockwave: '#ff9f1c', pushback: '#d6ecff', firepool: '#ff4a12', nova: '#9fdcff', barbed: '#e00b38', overcharge: '#fff23a',
  bind: '#2fae3f', slowtrap: '#22b8ff', gravity: '#7a35ff', polymorph: '#ff7ad9',
  decoy: '#c46a3a', mark: '#3a5cff',
};
export const VFX_IDS = Object.keys(VFX_COLOR);
/** Limits of the editable numbers (devdata.js checks saved values against these). */
export const VFX_BOUNDS = { i: [0, 2.5], s: [0.4, 2.5] };
export const VFX_GLOBAL = { flash: [0, 1.5, 1, 'Screen flash', 'How strong the edge-of-screen flash is when you cast a skill on yourself (dash, blink, heal, shield). The middle of the screen is never covered.'], aura: [0, 2, 1, 'Status auras', 'How many sparks and drips show on players who are burning, bleeding, slowed or turned into a ram.'] };
export const VFX_INFO = {
  dash: ['Dash', 'A kick of sand, feathers off the sandals and streaks of wind behind the runner.'], shield: ['Shield', 'A ring of Greek key, then a bubble of scales with a gold band that ripples where it is hit.'], heal: ['Heal', 'A laurel wreath closes round the feet and its leaves rise.'],
  shockwave: ['Shockwave', 'A bolt, then the ground cracks and stones jump where it lands.'], pushback: ['Pushback', 'A dome of wind tears open and sweeps the sand away.'], bind: ['Bind', 'Vines with leaves grow up round the bound player.'],
  firepool: ['Fire Pool', 'A bolt of fire, then flames over black crust with glowing cracks.'], nova: ['Frost Nova', 'The sand freezes over and spikes of ice shoot up; slowed players get a frost shimmer.'],
  barbed: ['Barbed Shots', 'A crown of thorns at the feet, blood drips on bleeding players.'], blink: ['Blink', 'The sun of Vergina and pillars of light at both ends.'], grapple: ['Grapple', 'A bronze hook on a chain from your weapon, sparks where it bites.'],
  smoke: ['Smoke', 'A heap of drifting smoke that hides everything behind it.'], decoy: ['Decoy', 'A clay figure rises out of the ground and breaks into shards when it is hit.'], slowtrap: ['Slow Trap', 'A ring of Greek key round a star of ice, ice spikes when it springs.'],
  mark: ['Mark', 'The eye from a Greek cup opens over the marked player and stays above them.'], gravity: ['Gravity Well', 'A whirlpool on the sand that drags stones into it.'], polymorph: ['Polymorph', 'A cloud of wool, and a ram stands where the god was.'],
  overcharge: ['Overcharge', 'Lightning over the body, and round the next shot.'],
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
