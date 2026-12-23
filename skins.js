// Every skin: what it looks like and how it is earned. Shared by the server (who may wear what) and the browser (how it is drawn, knight.js and weapon.js). Skins change nothing but looks: the body that is hit
// is the god's (hitshape.js), and the light in the team's colour stays on.
/** How a skin is drawn (the numbers go into the shader, godskin.js). 1 to 5: the whole god of one stuff. 6: the god's own clothes in other colours. */
export const STYLE = { NONE: 0, MARBLE: 1, BRONZE: 2, OBSIDIAN: 3, STARS: 4, GOLD: 5, DYED: 6 };
/** What moves in the cloth of an outfit: 1 lightning, 2 light under water, 3 embers, 4 moonlight, 5 frost. */
export const GLOW = { NONE: 0, BOLT: 1, WATER: 2, EMBER: 3, MOON: 4, FROST: 5 };
// need: { lv } account level, { peak } the highest rating ever reached, { wins } matches won and { kills } enemies taken down as that god. All of these only ever go up: what you have earned stays yours.
// dye: [main cloth, second cloth and leather, metal, hair], '' keeps the god's own; shot: the colour of the shots that goes with it (while you have not picked one).
export const SKINS = [
  { id: '', name: 'The god\u2019s own', kind: 'own', need: {}, style: 0 },
  { id: 'marble', name: 'Marble', kind: 'statue', need: { lv: 5 }, style: 1, text: 'White marble with gold leaf.', shot: '#fff1cf' },
  { id: 'bronze', name: 'Old bronze', kind: 'statue', need: { lv: 10 }, style: 2, text: 'Raised from the sea after two thousand years.', shot: '#7fe6c4' },
  { id: 'obsidian', name: 'Obsidian', kind: 'statue', need: { lv: 18 }, style: 3, text: 'Volcanic glass, mended with gold.', shot: '#ffb347' },
  { id: 'stars', name: 'Night sky', kind: 'statue', need: { lv: 25 }, style: 4, text: 'The constellations the gods left behind.', shot: '#a9c4ff' },
  { id: 'gold', name: 'Solid gold', kind: 'statue', need: { peak: 1200 }, style: 5, text: 'For those who have stood at Gold rank.', shot: '#ffd35a' },
  { id: 'zeus-storm', god: 'zeus', name: 'Thunderhead', kind: 'outfit', need: { wins: 5 }, style: 6, dye: ['#39424f', '#10131b', '#c3ccd8', '#8d99a8'], glow: 1, light: '#7ab8ff', text: 'Dark as the cloud before the strike.', shot: '#8f9bff' },
  { id: 'zeus-dawn', god: 'zeus', name: 'Olympian dawn', kind: 'outfit', need: { kills: 100 }, style: 6, dye: ['#f3dcc0', '#a8232b', '#e79a72', ''], glow: 0, light: '#ffd9a0', text: 'Crimson and rose gold, at first light.', shot: '#ff9d6b' },
  { id: 'poseidon-abyss', god: 'poseidon', name: 'Abyss', kind: 'outfit', need: { wins: 5 }, style: 6, dye: ['#0b1626', '#0d2b3c', '#3d6f86', '#1a3350'], glow: 2, light: '#29e6ff', text: 'From where no light has ever been.', shot: '#19d3ff' },
  { id: 'poseidon-coral', god: 'poseidon', name: 'Coral king', kind: 'outfit', need: { kills: 100 }, style: 6, dye: ['#d8573f', '#7c2436', '#f4e6d8', '#e9dccb'], glow: 0, light: '#ffb49a', text: 'Living reef and mother of pearl.', shot: '#ff8a70' },
  { id: 'athena-owl', god: 'athena', name: 'Night owl', kind: 'outfit', need: { wins: 5 }, style: 6, dye: ['#1b2550', '#2a3566', '#c9d3e6', '#0d0f1a'], glow: 4, light: '#b9cdff', text: 'Silver and midnight, wide awake.', shot: '#b7c8ff' },
  { id: 'athena-olive', god: 'athena', name: 'Olive grove', kind: 'outfit', need: { kills: 100 }, style: 6, dye: ['#6f8230', '#4d3a22', '#93994f', '#5a2f18'], glow: 0, light: '#dce88a', text: 'The tree that won her a city.', shot: '#c9e35a' },
  { id: 'hades-blood', god: 'hades', name: 'Crimson throne', kind: 'outfit', need: { wins: 5 }, style: 6, dye: ['#6d0d17', '#2a0a0e', '#c69a4c', '#16080a'], glow: 3, light: '#ff5a2a', text: 'He was a king before he was feared.', shot: '#ff4a3a' },
  { id: 'hades-frost', god: 'hades', name: 'Frozen Styx', kind: 'outfit', need: { kills: 100 }, style: 6, dye: ['#34566f', '#1d3448', '#cfe4f2', '#dfeaf2'], glow: 5, light: '#9fe4ff', text: 'Even the river of the dead stands still.', shot: '#a8ecff' },
  { id: 'artemis-blood', god: 'artemis', name: 'Blood moon', kind: 'outfit', need: { wins: 5 }, style: 6, dye: ['#7a0f1c', '#1a1214', '#b98a6a', '#2a0b10'], glow: 3, light: '#ff3b3b', text: 'When the moon turns red, stay inside.', shot: '#ff5566' },
  { id: 'artemis-winter', god: 'artemis', name: 'Winter hunt', kind: 'outfit', need: { kills: 100 }, style: 6, dye: ['#d5e2ea', '#4a6175', '#cfdae6', ''], glow: 5, light: '#cdeaff', text: 'Fresh snow keeps every track.', shot: '#dff3ff' },
  { id: 'zeus-king', god: 'zeus', name: 'Storm King', kind: 'legend', need: { peak: 1600 }, style: 0, light: '#2f8bff', body: 'zeus2', arm: ['#e9e3d2', '#4fa8ff'], text: 'The first thunder there ever was.', shot: '#58b4ff' },
  { id: 'poseidon-leviathan', god: 'poseidon', name: 'Leviathan', kind: 'legend', need: { peak: 1600 }, style: 0, light: '#19e8d0', body: 'poseidon2', arm: ['#27504f', '#28f0d8'], text: 'Older than the ships, older than the shore.', shot: '#2ff0d2' },
  { id: 'athena-parthenon', god: 'athena', name: 'Parthenon', kind: 'legend', need: { peak: 1600 }, style: 0, body: 'athena2', arm: ['#ffd98a', '#4d8dff'], text: 'Ivory and gold, stepped down from her temple.', shot: '#ffe08a' },
  { id: 'hades-styx', god: 'hades', name: 'Lord of the Styx', kind: 'legend', need: { peak: 1600 }, style: 0, light: '#8a2bff', body: 'hades2', arm: ['#c9bda4', '#a45bff'], text: 'Every road ends at his door.', shot: '#b06bff' },
  { id: 'artemis-eclipse', god: 'artemis', name: 'Eclipse', kind: 'legend', need: { peak: 1600 }, style: 0, light: '#4fb8ff', body: 'artemis2', arm: ['#c8d4e8', '#bcd2ff'], text: 'The wolf caught the moon, and she caught the wolf.', shot: '#cfe0ff' },
];
const BY = new Map(SKINS.map((s) => [s.id, s]));
/** The skin with this id if `god` can wear it, else the god's own. */
export const skinFor = (god, id) => { const s = BY.get(id); return s && (!s.god || s.god === god) ? s : SKINS[0]; };
/** What a god can wear, in the order of the page. */
export const skinsOf = (god) => SKINS.filter((s) => !s.god || s.god === god);
/** `who`: { level, peak, gods: { zeus: { w, k } }, all }. How far they are with this skin: { open, have, want, text }. */
export function skinGoal(s, who = {}) {
  const n = s.need, g = (s.god && who.gods && who.gods[s.god]) || {}, G = s.god ? s.god[0].toUpperCase() + s.god.slice(1) : '';
  const [have, want, text] = n.lv ? [who.level || 1, n.lv, `Reach level ${n.lv}`] : n.peak ? [who.peak || 0, n.peak, `Reach ${n.peak >= 1800 ? 'Olympian' : n.peak >= 1600 ? 'Diamond' : 'Gold'} rank`] : n.wins ? [g.w || 0, n.wins, `Win ${n.wins} matches as ${G}`] : n.kills ? [g.k || 0, n.kills, `Take down ${n.kills} enemies as ${G}`] : [1, 1, ''];
  return { open: !!who.all || have >= want, have: Math.min(have, want), want, text };
}
export const skinOpen = (s, who) => skinGoal(s, who).open;
