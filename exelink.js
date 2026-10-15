// Helpers for the Windows app (launcher) hooks: URL parameters it adds, and the Discord status line it reads.
// Kept pure (no DOM) so the tests can load it.
export const LAUNCHER_OUT = 'https://mmoarena.onrender.com/launcher.html?exe=1&aimout=1';
/** The launcher asks Aim to drop its own saved sign-in (?signout=1) before it redeems a fresh ?sso=<ticket>. */
export function wantsSignout(search) { return new URLSearchParams(search).get('signout') === '1'; }
/** ?lobby=<code>: letters, digits, _ and -, 1 to 40 characters; anything else is ignored. Returns '' when absent or invalid. */
export function lobbyCode(search) { const c = new URLSearchParams(search).get('lobby'); return c && /^[A-Za-z0-9_-]{1,40}$/.test(c) ? c : ''; }
/** The address the app listens on for the Discord status: d = game, s = text, k = menu | queue | match | watch. */
export function presenceUrl(text, kind) {
  const k = ['menu', 'queue', 'match', 'watch'].includes(kind) ? kind : 'menu';
  return 'http://127.0.0.1:47619/p?d=' + encodeURIComponent('Aim Arena') + '&s=' + encodeURIComponent(text) + '&k=' + k;
}
/** Which kind the status line is: waiting in the ranked queue, watching someone, playing (match or practice), or in the menu. */
export function presenceKind({ playing, searching, spec }) { return !playing ? (searching ? 'queue' : 'menu') : spec ? 'watch' : 'match'; }
