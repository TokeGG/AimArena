// What a dev can do (the same idea as MMO Arena's Permissions tab). The Dev tag opens the dev tools; the owner then switches single
// powers off for one person (or on, for the ones that are off to begin with). A power is stored as a grant: `deny:<id>` takes away
// one that is on by default, `power:<id>` adds one that is off by default. The server checks every one; the owner has them all.
export const DEV_POWERS = [
  { id: 'tuning', label: 'Skills tuning', hint: 'Change skill cooldowns and costs in the dev panel', on: true },
  { id: 'maps', label: 'Maps', hint: 'The map editor and custom maps: create, save, delete, switch built-in map walls', on: true },
  { id: 'models', label: 'Models, animations and sounds', hint: 'Upload and choose the player body, gun, sounds and the Warrior animation numbers', on: true },
  { id: 'cinema', label: 'Cinematic view and recording', hint: 'Record clips (F9) and use the clips window while watching a match', on: true },
  { id: 'moderate', label: 'Moderation: kick and ban', hint: 'Ban and unban accounts and IPs, and kick players from inside a match', on: false },
  { id: 'matchctl', label: 'Control other people\'s matches', hint: 'Pause, resume or end a match you are watching', on: false },
  { id: 'watchall', label: 'Watch any match, live', hint: 'Watch private matches and watch without the delay', on: false },
];
export const DEV_POWER_IDS = DEV_POWERS.map((p) => p.id);
export function hasPower(grants, id) {
  const def = DEV_POWERS.find((p) => p.id === id);
  if (!def) return false;
  return def.on ? !(grants || []).includes(`deny:${id}`) : (grants || []).includes(`power:${id}`);
}
export function withPower(grants, id, on) {
  const def = DEV_POWERS.find((p) => p.id === id);
  if (!def) return [...grants];
  const key = def.on ? `deny:${id}` : `power:${id}`;
  const rest = grants.filter((g) => g !== key);
  return def.on ? (on ? rest : [...rest, key]) : on ? [...rest, key] : rest;
}
/** Only real grants survive (so a stored list cannot grow with junk). */
export const cleanGrants = (raw) => [...new Set((Array.isArray(raw) ? raw : []).map(String).filter((g) => /^(deny|power):/.test(g) && DEV_POWER_IDS.includes(g.split(':')[1])))];
/** The power ids an account has. */
export const powersOf = (grants) => DEV_POWER_IDS.filter((id) => hasPower(grants, id));
