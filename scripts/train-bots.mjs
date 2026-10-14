// Offline bot training. Usage: node scripts/train-bots.mjs [--gens 4] [--mutants 4] [--matches 4] [--minutes 10] [--allow-sim-only]
// THIS IS BOT-VS-BOT SELF-PLAY: it nudges the bot numbers (data/botbrain.json) and keeps a candidate only when it beats the
// current brain over headless matches. That teaches bots to beat bots, not people, so with no human data in the brain
// (nothing learned from real matches yet) it refuses to write unless --allow-sim-only is given. Prefer the owner's
// "Commit learned bots" button (Bot training tab) or scripts/study-replays.mjs first. Run it after a patch that changes the bots.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanBrain, PARAMS, clampParam, brainText, BRAIN_PATH } from '../botlearn.js';
import { trainingSession } from '../botsim.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : d; };
const GENS = Number(arg('gens', '4')), MUT = Number(arg('mutants', '4')), MATCHES = Number(arg('matches', '4'));
const deadline = Date.now() + Number(arg('minutes', '10')) * 60000;
const file = path.join(root, BRAIN_PATH);
const champ = cleanBrain(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);
if (!(champ.human.updates > 0) && !process.argv.includes('--allow-sim-only')) {
  console.warn('No human data in data/botbrain.json: training would only teach bots to beat bots. Learn from real matches first (Bot training tab, or scripts/study-replays.mjs), or pass --allow-sim-only. Nothing written.');
  process.exit(0);
}
const mutate = (b) => {
  const c = JSON.parse(JSON.stringify(b)), locked = new Set(c.locks);
  for (const p of PARAMS) { if (locked.has(p.id) || Math.random() > 0.25) continue; c.params[p.id] = Math.round(clampParam(p.id, c.params[p.id] + (Math.random() - 0.5) * 0.2 * (p.max - p.min)) * 1e4) / 1e4; }
  if (c.params.strafeMax < c.params.strafeMin + 0.1) c.params.strafeMax = c.params.strafeMin + 0.1;
  return c;
};
const score = async (a, b) => { const r = await trainingSession({ a, b, matches: MATCHES, mode: 2, level: 'normal' }); return r.winRate + 0.02 * (r.kills[0] - r.kills[1]) / Math.max(1, r.kills[0] + r.kills[1]); };
let best = champ;
for (let g = 1; g <= GENS && Date.now() < deadline; g++) {
  let top = null;
  for (let m = 0; m < MUT && Date.now() < deadline; m++) {
    const cand = mutate(best), s = await score(cand, best);
    console.log(`gen ${g} mutant ${m + 1}: ${s.toFixed(2)} vs the current brain`);
    if (s > 0.5 && (!top || s > top.s)) top = { s, cand };
  }
  if (top) { best = top.cand; console.log(`gen ${g}: kept a mutant (${top.s.toFixed(2)})`); } else console.log(`gen ${g}: nothing beat the current brain`);
}
if (best === champ) console.log('No change.');
else { fs.writeFileSync(file, brainText(best)); console.log(`Wrote ${BRAIN_PATH}. Commit it.`); }
