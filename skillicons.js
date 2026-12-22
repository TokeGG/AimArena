// The signs of the powers, drawn as vectors so they stay sharp at every size: one colour on a round field, like the picture inside a drinking cup.
// The page picks the colours (theomachy.css): clay on black while a power recharges, black on clay when it is ready.
const MOVE = 'Move', HARM = 'Strike', GUARD = 'Guard', HOLD = 'Bind', SEE = 'See';
const turn = (d, n) => Array.from({ length: n }, (_, i) => `<path d="${d}" transform="rotate(${(360 / n) * i} 24 24)"/>`).join('');
const solid = (d) => `<path d="${d}" fill="currentColor" stroke-width="2"/>`;
const SIGNS = {
  dash: [MOVE, '<path d="M20 13l11 11-11 11M31 13l11 11-11 11M7 18h8M5 24h12M7 30h8"/>'],
  blink: [MOVE, '<circle cx="12" cy="24" r="6" stroke-dasharray="3 4.5"/><path d="M22 24h3"/><circle cx="35" cy="24" r="7" fill="currentColor"/>'],
  grapple: [MOVE, '<circle cx="24" cy="9" r="3.5"/><path d="M24 13v26M11 25c1 9 6 14 13 14s12-5 13-14M11 25l-3 6M11 25l6 4M37 25l3 6M37 25l-6 4"/>'],
  shield: [GUARD, solid('M24 8l13 4.5v10.5c0 8.500-5.500 14-13 17-7.500-3-13-8.500-13-17V12.500z')],
  heal: [GUARD, solid('M19.500 10h9v9.500H38v9h-9.500V38h-9v-9.500H10v-9h9.500z')],
  decoy: [GUARD, '<circle cx="31" cy="16" r="5.500" stroke-dasharray="3 4"/><path d="M27 38c0-9 3-13 6-13s7 4 7 13" stroke-dasharray="3 4"/><circle cx="18" cy="16" r="5.500" fill="currentColor"/><path d="M8 38c0-8.500 4-13 10-13s10 4.500 10 13z" fill="currentColor"/>'],
  shockwave: [HARM, '<circle cx="11" cy="24" r="3" fill="currentColor"/><path d="M19 16.500a11 11 0 0 1 0 15M26 11.500a18 18 0 0 1 0 25M33 7a25 25 0 0 1 0 34"/>'],
  pushback: [HARM, '<circle cx="24" cy="24" r="4" fill="currentColor"/>' + turn('M24 15V7M19.500 11.500L24 7l4.500 4.500', 4)],
  firepool: [HARM, solid('M25 6c1 8 10.500 11.500 10.500 21.500A11.500 11.500 0 0 1 24 39.500a11.500 11.500 0 0 1-11.500-12c0-5 3-7.500 4-11.500 3 1.500 4.300 3.500 4.500 6 3-4 4.500-9 4-16z')],
  barbed: [HARM, '<path d="M9 39L38 10M38 10l-11 2M38 10l-2 11M25 23l-9.500 1M25 23l-1 9.500M17 31l-7 .5M17 31l-.5 7"/>'],
  overcharge: [HARM, solid('M27 6L12 27h10l-2 15 16-22H25z')],
  bind: [HOLD, '<rect x="6" y="17" width="19" height="14" rx="7"/><rect x="23" y="17" width="19" height="14" rx="7"/>'],
  nova: [HOLD, turn('M24 24V7M19.500 9.500L24 14l4.500-4.500', 6)],
  slowtrap: [HOLD, '<path d="M14 8h20M14 40h20M17 8c0 9 14 14 14 32M31 8c0 9-14 14-14 32"/>'],
  gravity: [HOLD, '<path d="M24 24a3.500 3.500 0 0 1 7 0 8 8 0 0 1-16 0 12 12 0 0 1 24 0 16 16 0 0 1-31 4"/>'],
  polymorph: [HOLD, solid('M17 33a6 6 0 0 1-4-10 6 6 0 0 1 7-8 7 7 0 0 1 12 1 6 6 0 0 1 4 10 6 6 0 0 1-6 7z') + '<path d="M20 34v6M29 34v6"/><ellipse cx="11" cy="21" rx="4" ry="5.500" fill="currentColor" stroke="#7257CC" stroke-width="2"/>'],
  mark: [SEE, '<circle cx="24" cy="24" r="11"/><circle cx="24" cy="24" r="3" fill="currentColor"/>' + turn('M24 13V6', 4)],
  smoke: [SEE, solid('M14 35a8 8 0 0 1-1-16 11 11 0 0 1 21-2 9 9 0 0 1 0 18z')],
};
/** The icon of a skill as an inline picture, or '' for one that has none here. */
const KINDS = [MOVE, HARM, GUARD, HOLD, SEE];
/** What sort of power it is, as the powers screen groups them. */
export const skillKind = (id) => (SIGNS[id] ? SIGNS[id][0] : HOLD);
export const kindRank = (id) => KINDS.indexOf(skillKind(id));
export const skillIcon = (id) => (SIGNS[id] ? `<svg class="sico" viewBox="0 0 48 48" aria-hidden="true"><circle class="fld" cx="24" cy="24" r="24"/><circle class="rng" cx="24" cy="24" r="21.4"/><g transform="translate(24 24) scale(.72) translate(-24 -24)" fill="none" stroke="currentColor" stroke-width="3.600" stroke-linecap="round" stroke-linejoin="round">${SIGNS[id][1]}</g></svg>` : '');
