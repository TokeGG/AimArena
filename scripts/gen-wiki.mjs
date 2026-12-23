// Writes WIKI.md: every skill, map, look option, level reward and daily challenge, built from the same data the game uses.
//   node scripts/gen-wiki.mjs
// Run it after any change to skills, maps, look options or levels (test/wiki.mjs fails while WIKI.md is out of date).
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  PLAYER_H, CROUCH_H, MOVE_SPEED, CROUCH_SPEED, JUMP_V, MAX_HP, FIRE_INTERVAL, SHOT_LIMIT, AMMO_KILL, AMMO_MAX, BODY_DMG, HEAD_DMG, RANGE,
  SPELLS, fillDesc, LOADOUT_BUDGET, SLOT_KEYS, DEFAULT_LOADOUT, SLOW_FACTOR, MAPS, MAP_IDS, TEAM_MAP_IDS, FFA_MAP_IDS, LOOK_PARTS, LOOK_UNLOCK, MAX_LEVEL,
  XP_PER_KILL, XP_MATCH, XP_WIN, xpForLevel, unlocksAt, DAILY_POOL, DAILY_XP,
} from '../sim.js';
import { BOT_LEVELS, FFA_PLAYERS } from '../game.js';
import { SKINS, skinGoal } from '../skins.js';

export const WIKI_PATH = fileURLToPath(new URL('../WIKI.md', import.meta.url));
const cell = (s) => String(s).replace(/\|/g, '\\|');
const anchor = (id) => `skill-${id}`;
const builtIn = (id) => !MAPS[id].custom;

export function wikiMarkdown() {
  const L = [];
  const p = (...s) => L.push(...s);
  p('# Aim Arena wiki: skills, maps and unlocks', '',
    '## Contents', '',
    '- [Rules every match shares](#rules-every-match-shares)', '- [Skills](#skills)', '- [Maps](#maps)', '- [Bots](#bots)', '- [Levels and unlocks](#levels-and-unlocks)', '- [Skins](#skins)', '- [Daily challenges](#daily-challenges)', '');

  p('## Rules every match shares', '',
    '| Rule | Value |', '| --- | --- |',
    `| Health | ${MAX_HP} HP |`,
    `| Rifle | one shot every ${FIRE_INTERVAL}s, ${BODY_DMG} damage to the body, ${HEAD_DMG} to the head, reaches ${RANGE} m |`,
    SHOT_LIMIT ? `| Shots | ${SHOT_LIMIT} at the start of every round or life, +${AMMO_KILL} per kill, at most ${AMMO_MAX} |` : '| Shots | no limit |',
    `| Movement | ${MOVE_SPEED} m/s, ${Math.round(MOVE_SPEED * CROUCH_SPEED * 10) / 10} m/s crouched, jump speed ${JUMP_V} |`,
    `| Size | ${PLAYER_H} m tall, ${CROUCH_H} m crouched |`,
    `| Slow | ${Math.round((1 - SLOW_FACTOR) * 100)}% slower while slowed |`,
    `| Skills | pick 3 for keys ${SLOT_KEYS.join(' / ')}; they share a budget of ${LOADOUT_BUDGET} skill points (default: ${DEFAULT_LOADOUT.map((i) => SPELLS[i].name).join(', ')}) |`,
    `| Free-for-all | ${FFA_PLAYERS} players (humans plus bots) |`, '');

  p('## Skills', '', 'Skills marked **aimed** are armed with their key and then fired by your next shot. The others cast at once.', '',
    '| Skill | Points | Cooldown | Type | What it does |', '| --- | --- | --- | --- | --- |');
  for (const [id, s] of Object.entries(SPELLS)) p(`| [${s.name}](#${anchor(id)}) | ${s.cost} | ${s.cd}s | ${s.aim || s.buff ? 'aimed' : 'instant'} | ${cell(fillDesc(id))} |`);
  p('');
  for (const [id, s] of Object.entries(SPELLS)) {
    p(`### ${s.name} <a id="${anchor(id)}"></a>`, '', fillDesc(id), '', `- Cooldown: **${s.cd}s**`, `- Skill points: **${s.cost}** of ${LOADOUT_BUDGET}`, `- ${s.aim || s.buff ? 'Aimed: press the key, then shoot where you want it to go.' : 'Instant: it happens when you press the key.'}`, '');
  }

  p('## Maps', '', `${MAP_IDS.filter(builtIn).length} built-in maps.`, '',
    '| Map | Mode | Size | Walls | Hazards | About |', '| --- | --- | --- | --- | --- | --- |');
  for (const id of MAP_IDS.filter(builtIn)) {
    const m = MAPS[id];
    p(`| [${cell(m.name)}](#map-${id}) | ${FFA_MAP_IDS.includes(id) ? 'free-for-all' : TEAM_MAP_IDS.includes(id) ? 'team' : '-'} | ${m.size * 2} × ${m.size * 2} m | ${m.walls.length} | ${m.hazards.length} | ${cell(m.tagline || '')} |`);
  }
  p('');
  for (const id of MAP_IDS.filter(builtIn)) {
    const m = MAPS[id];
    const kinds = {}; for (const w of m.walls) kinds[w.kind || 'wall'] = (kinds[w.kind || 'wall'] || 0) + 1;
    p(`### ${m.name} <a id="map-${id}"></a>`, '', m.tagline || '', '',
      `- Id: \`${id}\``, `- Mode: ${FFA_MAP_IDS.includes(id) ? 'free-for-all' : 'team'}`, `- Arena: ${m.size * 2} × ${m.size * 2} m`,
      `- Walls: ${Object.entries(kinds).map(([k, n]) => `${n} ${k}`).join(', ') || 'none'}`, `- Hazards: ${m.hazards.length ? m.hazards.map((h) => h.kind || 'lava').join(', ') : 'none'}`, '');
  }

  p('## Bots', '', 'Aim skill per bot level (1 is perfect aim and the fastest reactions). Ranked matches always use Normal bots.', '',
    '| Level | Aim skill |', '| --- | --- |');
  for (const [k, [a, b]] of Object.entries(BOT_LEVELS)) p(`| ${k[0].toUpperCase() + k.slice(1)} | ${a} to ${b} |`);
  p('');

  p('## Levels and unlocks', '', `XP: ${XP_PER_KILL} per kill, ${XP_MATCH} for finishing a match, ${XP_WIN} for a win. The top level is ${MAX_LEVEL}.`, '',
    '| Level | XP needed | Unlocks |', '| --- | --- | --- |');
  for (let lv = 1; lv <= MAX_LEVEL; lv++) { const u = unlocksAt(lv); if (lv === 1 || u.length) p(`| ${lv} | ${xpForLevel(lv)} | ${u.length ? u.join(', ') : 'the starting options'} |`); }
  p('');
  for (const [k, list] of Object.entries(LOOK_PARTS)) {
    p(`### ${k[0].toUpperCase() + k.slice(1)} options`, '', '| Option | Level |', '| --- | --- |');
    list.forEach((name, i) => p(`| ${name} | ${LOOK_UNLOCK[k][i]} |`));
    p('');
  }

  p('## Skins', '', 'A skin changes how a god looks, never how the god plays or where shots count. What you have earned stays yours, even if your rating drops later. Every locked skin can be tried on under Gods, Skins.', '',
    '| Skin | For | How to get it | About |', '| --- | --- | --- | --- |');
  for (const s of SKINS) if (s.id) p(`| ${s.name} | ${s.god ? s.god[0].toUpperCase() + s.god.slice(1) : 'every god'} | ${skinGoal(s).text} | ${cell(s.text)} |`);
  p('');

  p('## Daily challenges', '', 'Three challenges a day (the same for everybody), one of each difficulty. Kills and damage on bots do not count.', '',
    '| Challenge | Easy | Medium | Hard |', '| --- | --- | --- | --- |');
  for (const d of DAILY_POOL) p(`| ${d.text.replace('{n}', 'N').replace('{s}', 's')} | ${d.goals.join(' | ')} |`);
  p('', `Rewards: ${DAILY_XP.join(' / ')} XP.`, '');
  return L.join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  fs.writeFileSync(WIKI_PATH, wikiMarkdown());
  console.log('wrote', WIKI_PATH);
}
