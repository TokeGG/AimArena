// Study real matches: the bots learn from how people played in saved replays. Usage:
//   node scripts/study-replays.mjs --dir path/to/replays            (.json.gz files, e.g. data/replays or downloads from the Replays tab)
//   node scripts/study-replays.mjs --server https://your.server --key ADMIN_KEY   (the live server's saved matches)
//   Prints what people did to beat the bots (outplay lessons) and the bots' results against people per level; newer replays also carry each
//   player's skill bar, so skill-use rates are learned too (older replays still teach everything else).
//   add --apply to write data/botbrain.json (otherwise it only prints what would move), --limit N to read only the newest N
// The server learns on its own during live matches; the owner's "Commit learned bots" button writes the same file from that.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createBotLearner, brainText, lessonReport, BRAIN_PATH } from '../botlearn.js';
import { unpackReplay } from '../replays.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d = '') => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] ?? d : d; };
const has = (k) => process.argv.includes(`--${k}`);
const LIMIT = Number(arg('limit', '40'));
const file = path.join(root, BRAIN_PATH);

const gz = [];
if (arg('dir')) {
  const d = arg('dir');
  for (const f of fs.readdirSync(d).filter((x) => /\.gz$/.test(x)).sort().reverse().slice(0, LIMIT)) gz.push(fs.readFileSync(path.join(d, f)));
} else if (arg('server')) {
  const base = arg('server').replace(/\/$/, ''), h = { 'x-admin-key': arg('key') || process.env.ADMIN_KEY || '' };
  const list = await (await fetch(`${base}/api/admin/replays`, { headers: h })).json();
  if (!list.ok) { console.error(list.error || 'Could not list replays'); process.exit(1); }
  for (const m of list.replays.slice(0, LIMIT)) { const r = await fetch(`${base}/api/admin/replay?id=${encodeURIComponent(m.id)}&raw=1`, { headers: h }); if (r.ok) gz.push(Buffer.from(await r.arrayBuffer())); }
} else { console.error('Give --dir <folder> or --server <url> --key <admin key>.'); process.exit(1); }

const shipped = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
const L = createBotLearner({ shipped });
let used = 0, skipped = 0;
for (const buf of gz) {
  try {
    const n = L.studyReplay(unpackReplay(buf));
    if (n > 0) { used++; L.update(); } else skipped++;
  } catch { skipped++; }
}
console.log(`Read ${gz.length} replays: ${used} with people in them, ${skipped} skipped (bots only, damaged or on a map that no longer exists).`);
const before = createBotLearner({ shipped }).brain.params;
for (const [k, v] of Object.entries(L.brain.params)) if (Math.abs(v - before[k]) > 1e-9) console.log(`  ${k}: ${before[k]} -> ${v}`);
const lessons = lessonReport(L.obs.acc.lessons);
console.log(lessons.length ? 'How people beat the bots:' : 'How people beat the bots: not enough bot deaths yet to say.');
for (const l of lessons) console.log(`  ${l.text} (${l.count} of ${l.of}) -> ${l.moves.join(', ')}`);
const vs = L.brain.human.vs;
for (const [lv, e] of Object.entries(vs)) console.log(`  bots at ${lv}: won ${e.botWins} of ${e.games} against people`);
const withBars = gz.length && used ? 'Skill bars were read where the replay has them.' : '';
if (withBars) console.log(withBars);
if (has('apply') && used) { fs.writeFileSync(file, L.exportText()); console.log(`Wrote ${BRAIN_PATH}.`); }
else console.log(used ? 'Nothing written (add --apply to write data/botbrain.json).' : 'Nothing to learn from.');
