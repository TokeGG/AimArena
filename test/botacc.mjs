// Bot accuracy measurement: bots only, many short rounds; prints shots, hit %, headshot %, kills per simulated minute.
// usage: node test/botacc.mjs [BOT_NOISE_YAW BOT_NOISE_PITCH]
import { Room } from '../game.js';
import { applyRules } from '../sim.js';
const rules = {}; if (process.argv[2]) { rules.BOT_NOISE_YAW = +process.argv[2]; rules.BOT_NOISE_PITCH = +process.argv[3]; } if (process.env.TURN) rules.BOT_TURN = +process.env.TURN; applyRules(rules);
let shots = 0, hits = 0, heads = 0, kills = 0, ticks = 0;
for (const mapId of ['hubplaza', 'cellblock', 'highline']) for (const mode of [2, 3]) for (let rep = 0; rep < 3; rep++) {
  const room = new Room(mode, mapId);
  room.phase = 'live'; room.phaseT = 0;
  for (let i = 0; i < 60 * 60 * 3; i++) {
    room.step(); ticks++;
    for (const e of room.events) { if (e.k === 'shot' && !e.sk) shots++; if (e.k === 'hit') { hits++; if (e.head) heads++; } if (e.k === 'kill') kills++; }
    room.events.length = 0;
  }
}
console.log(`shots=${shots} hit%=${(100 * hits / shots).toFixed(1)} head%=${(100 * heads / Math.max(1, hits)).toFixed(1)} kills/min=${(kills / (ticks / 3600)).toFixed(2)}`);
