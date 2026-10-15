// Windows app hooks: signout/lobby parameters, presence address, sign-out target. Run: node test/exelink.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { wantsSignout, lobbyCode, presenceUrl, presenceKind, LAUNCHER_OUT } from '../exelink.js';

assert.equal(wantsSignout('?signout=1&sso=abc'), true);
assert.equal(wantsSignout('?signout=0'), false);
assert.equal(wantsSignout(''), false);
assert.equal(lobbyCode('?lobby=Ab-9_x'), 'Ab-9_x');
assert.equal(lobbyCode('?lobby=' + 'a'.repeat(40)), 'a'.repeat(40));
for (const bad of ['', 'a'.repeat(41), 'a/b', 'a b', '..%2F', '<x>', 'a;b']) assert.equal(lobbyCode('?lobby=' + bad), '', 'rejects ' + bad);
assert.equal(lobbyCode('?x=1'), '');
assert.equal(presenceUrl('In the menu', 'menu'), 'http://127.0.0.1:47619/p?d=Aim%20Arena&s=In%20the%20menu&k=menu');
assert.ok(presenceUrl('x', 'bogus').endsWith('&k=menu'));
assert.equal(presenceKind({ playing: false, searching: true }), 'queue');
assert.equal(presenceKind({ playing: false, searching: false }), 'menu');
assert.equal(presenceKind({ playing: true, spec: true }), 'watch');
assert.equal(presenceKind({ playing: true }), 'match');
assert.equal(LAUNCHER_OUT, 'https://mmoarena.onrender.com/launcher.html?exe=1&aimout=1');
// main.js wiring: signout is handled before the sso ticket is redeemed; in-app sign-out goes to the launcher
const src = fs.readFileSync(new URL('../main.js', import.meta.url), 'utf8');
assert.ok(src.indexOf('wantsSignout(location.search)') > 0 && src.indexOf('wantsSignout(location.search)') < src.indexOf("get('sso')"), 'signout before sso');
assert.ok(src.includes("sessionStorage.getItem('arena-exe') === '1') location.href = LAUNCHER_OUT"));
assert.ok(fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8').includes("'exelink.js'"), 'served');
console.log('exelink ok');
