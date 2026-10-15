// Offline bot training. Usage: node scripts/train-bots.mjs [--gens 4] [--mutants 4] [--matches 4] [--minutes 10] [--allow-sim-only]
//   node scripts/train-bots.mjs --skills dash,heal   (per-skill populations: only that skill's numbers mutate, in matches where every bot carries it; 'all' = every skill)
//   node scripts/train-bots.mjs --calibrate [--matches 6]   (no training: how often the stock bots beat the people-like brain in the simulator, per level,
//                                                              next to the bots' real results against people recorded in data/botbrain.json)
// THIS IS BOT-VS-BOT SELF-PLAY: it nudges the bot numbers (data/botbrain.json) and keeps a candidate only when it beats the
// current brain over headless matches. That teaches bots to beat bots, not people, so with no human data in the brain
// (nothing learned from real matches yet) it refuses to write unless --allow-sim-only is given. Prefer the owner's
// "Commit learned bots" button (Bot training tab) or scripts/study-replays.mjs first. Run it after a patch that changes the bots.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanBrain, emptyBrain, PARAMS, clampParam, brainText, BRAIN_PATH, LEVELS } from '../botlearn.js';
import { trainingSession } from '../botsim.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : d; };
const GENS = Number(arg('gens', '4')), MUT = Number(arg('mutants', '4')), MATCHES = Number(arg('matches', '4'));
const deadline = Date.now() + Number(arg('minutes', '10')) * 60000;
const file = path.join(root, BRAIN_PATH);
const champ = cleanBrain(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);
if (process.argv.includes('--calibrate')) {
  // the people-like brain = the learned numbers at full strength; the stock brain plays against it at every bot level
  const people = JSON.parse(JSON.stringify(champ)); people.levelMix = { easy: 1, normal: 1, hard: 1, insane: 1 };
  console.log('bot level   simulated (stock bots vs the learned, people-like brain)   real (bots vs people)');
  for (const level of LEVELS) {
    const r = await trainingSession({ a: emptyBrain(), b: people, matches: MATCHES, mode: 2, level });
    const e = champ.human.vs[level], real = e && e.games ? `${Math.round((e.botWins / e.games) * 100)}% (${e.games} matches)` : 'no data yet';
    console.log(`${level.padEnd(11)} ${`${Math.round(r.winRate * 100)}%`.padStart(8)} (${r.wins}-${r.losses}-${r.draws})${' '.repeat(34)}${real}`);
  }
  console.log(champ.human.updates > 0 ? 'A big gap means the level does not play like the simulator thinks: study more replays, or change the level mix in the Bot training tab.' : 'No human data in data/botbrain.json yet: the "people-like" brain is just the stock one.');
  process.exit(0);
}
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
const SKILLS = arg('skills', '');
if (SKILLS) { // per-skill populations: each skill's own numbers evolve against the current brain, in matches where all bots carry that skill
  const ids = SKILLS === 'all' ? [...new Set(PARAMS.filter((p) => p.id.includes('.')).map((p) => p.id.split('.')[0]))] : SKILLS.split(',');
  let cur = champ, changed = false;
  for (const id of ids) {
    const mine = PARAMS.filter((p) => p.id.startsWith(id + '.'));
    if (!mine.length) { console.log(`${id}: no numbers for this skill`); continue; }
    let top = null;
    for (let g = 1; g <= GENS && Date.now() < deadline; g++) {
      for (let m = 0; m < MUT && Date.now() < deadline; m++) {
        const c = JSON.parse(JSON.stringify(cur)), locked = new Set(c.locks);
        for (const p of mine) if (!locked.has(p.id) && Math.random() < 0.5) c.params[p.id] = Math.round(clampParam(p.id, c.params[p.id] + (Math.random() - 0.5) * 0.3 * (p.max - p.min)) * 1e4) / 1e4;
        const r = await trainingSession({ a: c, b: cur, matches: MATCHES, mode: 2, level: 'normal', withSkill: id }), s = r.winRate + 0.02 * (r.kills[0] - r.kills[1]) / Math.max(1, r.kills[0] + r.kills[1]);
        console.log(`${id} gen ${g} mutant ${m + 1}: ${s.toFixed(2)}`);
        if (s > 0.5 && (!top || s > top.s)) top = { s, c };
      }
    }
    if (top) { cur = top.c; changed = true; console.log(`${id}: kept a mutant (${top.s.toFixed(2)})`); }
  }
  if (!changed) console.log('No change.'); else { fs.writeFileSync(file, brainText(cur)); console.log(`Wrote ${BRAIN_PATH}. Commit it.`); }
  process.exit(0);
}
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
