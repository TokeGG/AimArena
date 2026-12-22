// Every sound the game makes, as an editable entry (MMO's Sounds page lists every sound the same way). Each entry has a group, the moment it plays
// and a `steps` recipe that copies the built-in synthesized sound in main.js, so the dev panel can play it, draw its loudness, and the game can
// play the same sound again with a different volume or pitch. Also loaded by the server (devdata.js), so keep this file free of browser code.
//   ['b', freq Hz, seconds, wave, volume, slide Hz, delay ms]      a tone that glides by `slide`
//   ['n', seconds, volume, filter Hz, filter type, Q, delay ms]    a burst of noise through a filter
const B = (f, d, t = 'sine', v = 0.05, s = 0, ms = 0) => ['b', f, d, t, v, s, ms];
const N = (d, v = 0.05, f = 2000, t = 'bandpass', q = 1, ms = 0) => ['n', d, v, f, t, q, ms];
export const SOUND_GROUPS = ['Throws', 'Hits you land', 'Hits you take', 'Skills', 'Traps and marks'];
/** id → { name, group, when, steps, sfx? (the main.js SFX method it replaces), loud? (how loud the built-in is in the game, 1 = normal) } */
export const SOUND_CATALOG = {
  shot: { name: 'Every shot', group: 'Shots', when: 'any god shoots (replaces the sounds below when changed)', sfx: 'shot', steps: [N(0.09, 0.075, 1500, 'bandpass', 0.7), B(130, 0.11, 'sine', 0.13, -70)] },
  shot_zeus: { name: 'Lightning', group: 'Shots', when: 'Zeus shoots', steps: [N(0.04, 0.13, 4200, 'highpass', 0.7), N(0.2, 0.08, 1800, 'bandpass', 0.5), B(95, 0.2, 'sine', 0.15, -50), N(0.4, 0.04, 350, 'lowpass', 0.7, 40)] },
  shot_poseidon: { name: 'Sea lance', group: 'Shots', when: 'Poseidon shoots', steps: [N(0.16, 0.1, 900, 'bandpass', 0.9), N(0.22, 0.05, 2400, 'bandpass', 1.6, 30), B(240, 0.16, 'sine', 0.11, -150), B(620, 0.08, 'sine', 0.025, 500, 50)] },
  shot_athena: { name: 'Lance of light', group: 'Shots', when: 'Athena shoots', steps: [N(0.07, 0.07, 3200, 'bandpass', 0.8), B(160, 0.1, 'sine', 0.12, -70), B(1175, 0.3, 'sine', 0.04), B(1760, 0.34, 'sine', 0.026), B(2349, 0.2, 'sine', 0.012)] },
  shot_hades: { name: 'Soul fire', group: 'Shots', when: 'Hades shoots', steps: [B(74, 0.3, 'sine', 0.16, -28), B(330, 0.4, 'sine', 0.028, -160), B(347, 0.4, 'sine', 0.028, -170), N(0.3, 0.06, 700, 'bandpass', 3.5), N(0.04, 0.06, 2200, 'bandpass', 0.8)] },
  shot_artemis: { name: 'Silver arrow', group: 'Shots', when: 'Artemis shoots', steps: [B(196, 0.16, 'triangle', 0.1, -20), B(392, 0.1, 'triangle', 0.04, -30), N(0.05, 0.09, 2800, 'bandpass', 1), N(0.14, 0.035, 4000, 'bandpass', 2, 20)] },
  dry: { name: 'Empty click', group: 'Shots', when: 'you throw with nothing left', sfx: 'dry', steps: [N(0.025, 0.04, 2500, 'bandpass', 1.2)] },
  arm: { name: 'Skill armed', group: 'Shots', when: 'you press a skill and it gets ready to aim', sfx: 'arm', steps: [B(520, 0.06, 'sine', 0.04, 160)] },
  skill_cast: { name: 'Skill shot', group: 'Shots', when: 'you fire an aimed skill', steps: [N(0.22, 0.06, 900, 'bandpass', 0.6), B(180, 0.1, 'sine', 0.08, -60)] },
  hit: { name: 'Hit', group: 'Hits you land', when: 'you hit a body', sfx: 'hitBody', steps: [B(620, 0.06, 'sine', 0.07, -80)] },
  headshot: { name: 'Headshot', group: 'Hits you land', when: 'you hit a head', sfx: 'hitHead', steps: [B(880, 0.07, 'sine', 0.07), B(1320, 0.1, 'sine', 0.06, 0, 50)] },
  kill: { name: 'Kill', group: 'Hits you land', when: 'you take someone down', sfx: 'kill', steps: [B(520, 0.12, 'sine', 0.08), B(780, 0.2, 'sine', 0.08, 0, 90)] },
  hit_over: { name: 'Overcharged hit', group: 'Hits you land', when: 'you land a shot while overcharged', sfx: 'hitOver', steps: [B(110, 0.25, 'sine', 0.15, -60), N(0.1, 0.07, 2500), B(900, 0.12, 'sine', 0.06, 300, 40)] },
  hit_bind: { name: 'Hit on a bound target', group: 'Hits you land', when: 'you hit someone who is held by a bind', sfx: 'hitBind', steps: [B(1000, 0.05), B(780, 0.06, 'sine', 0.06, 0, 55), B(200, 0.14, 'sine', 0.08, -60, 110)] },
  hit_shield: { name: 'Hit on a shield', group: 'Hits you land', when: 'your shot lands on a shielded player', sfx: 'hitShield', steps: [B(760, 0.18, 'sine', 0.07), B(1140, 0.14, 'sine', 0.04)] },
  hit_barbed: { name: 'Hit on barbed target', group: 'Hits you land', when: 'you hit someone caught in barbs', sfx: 'hitBarbed', steps: [N(0.12, 0.06, 700, 'lowpass'), B(260, 0.1, 'sine', 0.06, -100)] },
  hit_nova: { name: 'Hit on a frozen target', group: 'Hits you land', when: 'you hit someone caught in a nova', sfx: 'hitNova', steps: [B(1500, 0.12, 'sine', 0.05, -500), B(1900, 0.1, 'sine', 0.035, -600)] },
  skill_hit: { name: 'Skill hit', group: 'Hits you land', when: 'one of your aimed skills lands', steps: [N(0.22, 0.07, 250, 'bandpass', 0.6), B(110, 0.2, 'sine', 0.08, -50)] },
  hurt: { name: 'Hurt', group: 'Hits you take', when: 'you take damage', sfx: 'hurt', steps: [B(150, 0.14, 'sine', 0.09, -50), N(0.06, 0.03, 600, 'lowpass')] },
  death: { name: 'Hurt by overcharge', group: 'Hits you take', when: 'you take a heavy, overcharged hit', sfx: 'hurtOver', steps: [B(70, 0.3, 'sine', 0.18, -30), N(0.16, 0.07, 400, 'lowpass')] },
  dash: { name: 'Dash', group: 'Skills', when: 'a dash goes off', steps: [B(250, 0.15, 'sawtooth', 0.04, 400)] },
  blink: { name: 'Blink', group: 'Skills', when: 'a blink goes off', steps: [B(900, 0.12, 'sine', 0.05, -500)] },
  grapple: { name: 'Grapple', group: 'Skills', when: 'a grapple hook fires', steps: [B(220, 0.18, 'square', 0.05, 300)] },
  heal: { name: 'Heal', group: 'Skills', when: 'a heal goes off', steps: [B(520, 0.25, 'sine', 0.06, 400)] },
  shield: { name: 'Shield', group: 'Skills', when: 'a shield goes up', steps: [B(700, 0.2, 'triangle', 0.05, -300)] },
  smoke: { name: 'Smoke', group: 'Skills', when: 'a smoke cloud lands', steps: [B(150, 0.25, 'triangle', 0.05, -60)] },
  decoy: { name: 'Decoy', group: 'Skills', when: 'a decoy is placed', steps: [B(500, 0.1, 'triangle', 0.04, 150)] },
  decoypop: { name: 'Decoy pops', group: 'Skills', when: 'a decoy is shot and pops', steps: [B(700, 0.1, 'square', 0.05, -400)] },
  nova: { name: 'Nova', group: 'Skills', when: 'a frost nova goes off', steps: [B(180, 0.3, 'triangle', 0.07, 500)] },
  firepool: { name: 'Fire pool', group: 'Skills', when: 'a fire pool lands', steps: [B(120, 0.35, 'sawtooth', 0.07, 200)] },
  bind: { name: 'Bind', group: 'Skills', when: 'a bind is cast', steps: [B(420, 0.1, 'triangle', 0.05, 200)] },
  bound: { name: 'Bound', group: 'Skills', when: 'someone gets held by a bind', steps: [B(150, 0.25, 'square', 0.06, -60)] },
  pushback: { name: 'Pushback', group: 'Skills', when: 'a pushback blast goes off', steps: [B(100, 0.3, 'sawtooth', 0.08, -40)] },
  pushed: { name: 'Pushed', group: 'Skills', when: 'someone is thrown back', steps: [B(120, 0.2, 'square', 0.06, -50)] },
  polymorph: { name: 'Polymorph shot', group: 'Skills', when: 'a polymorph bolt fires', steps: [B(700, 0.25, 'triangle', 0.07, -400)] },
  poly: { name: 'Turned to a sheep', group: 'Skills', when: 'someone gets polymorphed', sfx: 'poly', steps: [0, 1, 2, 3].map((i) => B(i % 2 ? 420 : 340, 0.09, 'sine', 0.05, i % 2 ? -30 : 30, i * 70)) },
  barbed: { name: 'Barbed wire', group: 'Skills', when: 'barbed wire is thrown', steps: [B(200, 0.2, 'sawtooth', 0.05, -80)] },
  overcharge: { name: 'Overcharge', group: 'Skills', when: 'an overcharge starts', sfx: 'overcharge', steps: [B(240, 0.3, 'sine', 0.06, 500), B(1000, 0.1, 'sine', 0.05, 0, 200)] },
  gravity: { name: 'Gravity well', group: 'Skills', when: 'a gravity well opens', sfx: 'gravity', steps: [B(70, 0.5, 'sine', 0.13, 110), N(0.4, 0.04, 300, 'lowpass')] },
  trap_place: { name: 'Trap placed', group: 'Traps and marks', when: 'a slow trap is set', sfx: 'trapPlace', steps: [B(420, 0.05, 'sine', 0.045), B(320, 0.07, 'sine', 0.045, 0, 70)] },
  trap: { name: 'Trap sprung', group: 'Traps and marks', when: 'someone steps in a trap', sfx: 'trap', steps: [N(0.05, 0.07, 3500, 'bandpass'), B(150, 0.16, 'sine', 0.1, -60)] },
  mark: { name: 'Marked', group: 'Traps and marks', when: 'someone is marked', sfx: 'mark', steps: [B(900, 0.16, 'sine', 0.06), B(900, 0.12, 'sine', 0.03, 0, 130)] },
};
export const SOUND_IDS = Object.keys(SOUND_CATALOG);

/** The recipe's total length in seconds (for the waveform / loudness picture). */
export const stepsLength = (steps) => Math.max(0.05, ...steps.map((s) => (s[6] || 0) / 1000 + (s[0] === 'b' ? s[2] : s[1]))) + 0.04;
const SOFTEN = { square: 'triangle', sawtooth: 'triangle' };
/** Play (or render, with an OfflineAudioContext) a recipe through `dest`. `vol` and `pitch` scale every step. Returns the end time. */
export function playSteps(steps, actx, dest, { vol = 1, pitch = 1, at = null } = {}) {
  const t0 = at === null ? actx.currentTime : at;
  for (const s of steps) {
    const st = t0 + (s[6] || 0) / 1000;
    if (s[0] === 'b') {
      const [, f, d, type, v, slide] = s; const o = actx.createOscillator(), g = actx.createGain();
      o.type = SOFTEN[type] || type; o.frequency.setValueAtTime(f * pitch, st);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, (f + slide) * pitch), st + d);
      g.gain.setValueAtTime(0.0001, st); g.gain.linearRampToValueAtTime(Math.max(0.0002, v * 0.85 * vol), st + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, st + d);
      o.connect(g).connect(dest); o.start(st); o.stop(st + d + 0.02);
    } else {
      const [, d, v, freq, type, q] = s; const n = Math.max(1, Math.floor(actx.sampleRate * d));
      const buf = actx.createBuffer(1, n, actx.sampleRate), data = buf.getChannelData(0);
      for (let i = 0; i < n; i++) { const k = 1 - i / n; data[i] = (Math.random() * 2 - 1) * k * k; }
      const src = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain();
      src.buffer = buf; f.type = type; f.frequency.value = Math.min(freq, 4500) * pitch; f.Q.value = q; g.gain.value = v * vol;
      src.connect(f).connect(g).connect(dest); src.start(st);
    }
  }
}
/** Which sound id an effect event plays, so the game can swap or silence everything a skill does at once (see assets.js gateSfx).
 *  dash, heal and shield are left out: main.js asks for those by name already. */
export function soundIdOf(ev) {
  if (!ev) return '';
  if (ev.k === 'spell') { const id = { shockwave: 'skill_hit', slowtrap: 'trap_place' }[ev.s] || ev.s; return id !== 'dash' && id !== 'heal' && id !== 'shield' && SOUND_CATALOG[id] ? id : ''; }
  return { decoypop: 'decoypop', pushed: 'pushed', bound: 'bound' }[ev.k] || '';
}
