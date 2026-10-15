// What a dev can do (the same idea as MMO Arena's Permissions tab). The Dev tag opens the dev tools; the owner then switches single
// powers off for one person (or on, for the ones that are off to begin with). A power is stored as a grant: `deny:<id>` takes away
// one that is on by default, `power:<id>` adds one that is off by default. The server checks every one; the owner has them all.
export const DEV_POWERS = [
  { id: 'tuning', label: 'Skills tuning', hint: 'Change skill cooldowns and costs in the dev panel', on: true },
  { id: 'savelive', label: 'Save changes for everyone', hint: 'Make skill and game-option changes live without the owner applying them (switched off: changes go to the owner as proposals)', on: true },
  { id: 'commit', label: 'Commit to GitHub', hint: 'Open a pull request with the skill numbers, game options and HUD default from the Server tab (nothing goes live until it is merged)', on: true },
  { id: 'tuneany', label: 'Commit any data', hint: 'Also put maps, custom maps and icon packs in those pull requests', on: true },
  { id: 'numberslive', label: 'Commit straight to main', hint: 'Skip the pull request: the commit goes onto the main branch and the game updates on the next deploy', on: false },
  { id: 'maps', label: 'Maps', hint: 'The map editor and custom maps: create, save, delete, edit built-in map walls', on: true },
  { id: 'mapimport', label: 'Import map models', hint: 'Upload a .glb 3D model in the map editor and turn it into a playable custom map', on: true },
  { id: 'models', label: 'Models, animations and sounds', hint: 'Upload and choose the player body, gun, sounds and the Warrior animation numbers', on: true },
  { id: 'clips', label: 'Animation clips', hint: 'Upload Mixamo / glb animation clips and choose which one plays for each state (idle, walk, strafe, jump, hit, death ...)', on: true },
  { id: 'cinema', label: 'Cinematic view and recording', hint: 'Record clips (F9) and use the clips window while watching a match', on: true },
  { id: 'botmatch', label: 'Start bot battles', hint: 'Bots against bots on any map, watched live', on: true },
  { id: 'notes', label: 'Send notes and requests', hint: 'Write notes about skills and requests for changes to the owner (Requests page)', on: true },
  { id: 'redeploy', label: 'Redeploy the server', hint: 'The Redeploy button (needs the server\'s deploy hook to be set)', on: true },
  { id: 'maintain', label: 'Announcements and maintenance mode', hint: 'Send announcements to everyone and switch maintenance mode on', on: false },
  { id: 'players', label: 'Players tab: see accounts', hint: 'Search accounts and see their rating, stats and bans. Never tags or powers', on: false },
  { id: 'ratings', label: 'Change ratings and reset stats', hint: 'Set a rating, reset someone\'s stats', on: false },
  { id: 'moderate', label: 'Moderation: kick and ban', hint: 'Ban and unban accounts and IPs, and kick players from inside a match', on: false },
  { id: 'matchctl', label: 'Control other people\'s matches', hint: 'Pause, resume or end a match you are watching', on: false },
  { id: 'botadmin', label: 'Bot skill levels', hint: 'Change how well Easy, Normal, Hard and Insane bots aim (Bots page)', on: false },
  { id: 'botnames', label: 'Bot names', hint: 'Edit the names bots play under', on: false },
  { id: 'hudall', label: 'HUD default for everyone', hint: 'Publish a HUD layout as everyone\'s starting layout', on: false },
  { id: 'requestsadm', label: 'Manage requests', hint: 'Mark requests done or delete them', on: false },
  { id: 'suggestions', label: 'Suggestion box', hint: 'Read and delete what players send in', on: false },
  { id: 'takeover', label: 'Take over a bot in a match', hint: 'Secretly play a bot in a live match you are watching', on: false },
  { id: 'watchall', label: 'Watch any match, live', hint: 'Watch private matches and watch without the delay', on: false },
  { id: 'time', label: 'Play time', hint: 'The Time tab: how long players spend in matches, per day and per player', on: false },
  { id: 'rename', label: 'Rename accounts', hint: 'Rename a player\'s account from the Players tab (never the owner)', on: false },
  { id: 'replays', label: 'Replays', hint: 'The Replays tab: list and watch saved matches (only the owner deletes them)', on: false },
  { id: 'changelog', label: 'The full staff log', hint: 'Every staff action in the Log tab, not only flags and reports', on: false },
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
