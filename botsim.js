// Headless bot-vs-bot matches (SERVER / SCRIPTS ONLY): the bot battle without anybody watching, played as fast as the CPU allows.
// Used by the Bot training tab's "training session" and by scripts/train-bots.mjs.
import { Room } from './game.js';
import { DT, SPELLS, LOADOUT_BUDGET, loadoutCost } from './sim.js';
import { MAPS, TEAM_MAP_IDS, DEFAULT_MAP } from './maps.js';

/**
 * Plays one 2v2 / 3v3 match. `brains` = [brainForTeam0, brainForTeam1] ({params, maps, levelMix}), or null for the live brain.
 * Calls `tick()` (may be async) every `slice` sim ticks so a server can stay responsive; resolves with the result.
 */
export async function playMatch({ mode = 2, map = DEFAULT_MAP, level = 'normal', brains = null, rounds = 2, time = 60, maxSeconds = 600, slice = 0, yieldFn = null, withSkill = null } = {}) {
  const room = new Room(mode, MAPS[map] ? map : DEFAULT_MAP, { private: true, bots: level, custom: { rounds, time, kills: 10, skills: true } });
  if (brains) room.brainTeams = brains;
  if (withSkill && SPELLS[withSkill]) for (const p of room.players) { // every bot carries the skill being trained (it takes the first slot it can afford)
    if (!p.isBot || p.loadout.includes(withSkill)) continue;
    for (let s = 0; s < p.loadout.length; s++) { const t = p.loadout.slice(); t[s] = withSkill; if (new Set(t).size === t.length && loadoutCost(t) <= LOADOUT_BUDGET) { p.loadout = t; break; } }
  }
  const maxTicks = Math.round(maxSeconds / DT);
  let n = 0;
  while (room.phase !== 'matchEnd' && room.tick < maxTicks) {
    room.step();
    room.events.length = 0;
    if (slice && ++n % slice === 0 && yieldFn) await yieldFn();
  }
  const side = (t) => {
    const ps = room.players.filter((p) => p.team === t);
    const sum = (k) => ps.reduce((a, p) => a + p.ms[k], 0);
    return { kills: ps.reduce((a, p) => a + p.kills, 0), shots: sum('shots'), hits: sum('hits'), heads: sum('heads'), dmg: Math.round(sum('dmg')), casts: sum('casts') };
  };
  const winner = room.phase === 'matchEnd' ? room.winner : -1;
  return { map: room.mapId, mode, level, winner, scores: [...room.scores], seconds: Math.round(room.time), teams: [side(0), side(1)], finished: room.phase === 'matchEnd' };
}

/**
 * A training session: `matches` matches of the brain `a` against the brain `b` (default: the stock bot), swapping sides every match
 * so a lucky spawn side cancels out. Returns the rows and a summary from a's point of view.
 */
export async function trainingSession({ a, b, matches = 6, mode = 2, map = null, level = 'normal', yieldFn = null, onRow = null, cancelled = () => false, rounds = 2, time = 60, withSkill = null }) {
  const rows = [];
  const maps = map && map !== 'all' ? [map] : TEAM_MAP_IDS.filter((id) => MAPS[id] && !MAPS[id].hidden);
  for (let i = 0; i < matches && !cancelled(); i++) {
    const swap = i % 2 === 1;
    const m = maps[i % maps.length];
    const r = await playMatch({ mode, map: m, level, rounds, time, brains: swap ? [b, a] : [a, b], slice: 240, yieldFn, withSkill });
    const mine = swap ? 1 : 0;
    const row = { n: i + 1, map: m, level, won: r.winner < 0 ? null : r.winner === mine, scores: swap ? [r.scores[1], r.scores[0]] : r.scores, a: r.teams[mine], b: r.teams[1 - mine], seconds: r.seconds };
    rows.push(row);
    if (onRow) onRow(row);
  }
  const decided = rows.filter((r) => r.won !== null);
  const sum = (k, who) => rows.reduce((t, r) => t + r[who][k], 0);
  const acc = (who) => (sum('shots', who) ? sum('hits', who) / sum('shots', who) : 0);
  return { rows, wins: decided.filter((r) => r.won).length, losses: decided.filter((r) => !r.won).length, draws: rows.length - decided.length, winRate: decided.length ? decided.filter((r) => r.won).length / decided.length : 0.5, kills: [sum('kills', 'a'), sum('kills', 'b')], accuracy: [acc('a'), acc('b')] };
}
