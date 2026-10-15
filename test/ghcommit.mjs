import assert from 'node:assert/strict';
import { commitFiles, checkFiles, pathKind, buildFiles, COMMIT_KINDS, COMMIT_LIMITS } from '../ghcommit.js';

// the whitelist
for (const p of ['data/live/tuning.json', 'data/live/rules.json', 'data/live/maps.json', 'data/live/hud.json', 'data/botbrain.json', 'data/maps/c_ab12cd.json', 'icons/packs/fire-pack/ball.webp', 'icons/packs/fire-pack/pack.json', 'data/live/skillicons.json']) assert.ok(pathKind(p), p);
for (const p of ['server.js', 'sim.js', 'package.json', '.github/workflows/x.yml', 'data/live/../../server.js', 'data/accounts.json', 'data/live/other.json', 'icons/dash.webp', 'icons/packs/Fire/a.webp', 'icons/packs/fire-pack/a.js', '/etc/passwd', 'data//live/tuning.json', 'icons/packs/fire-pack/../../../x.webp', 5, null]) assert.equal(pathKind(p), '', String(p));
const J = (o) => Buffer.from(JSON.stringify(o));
assert.match(checkFiles([{ path: 'server.js', data: J({}) }]), /may commit/);
assert.match(checkFiles([{ path: 'data/live/tuning.json', data: Buffer.from('{nope') }]), /not valid JSON/);
assert.match(checkFiles([{ path: 'data/live/tuning.json', data: Buffer.alloc(COMMIT_LIMITS.jsonBytes + 1, 32) }]), /too big/);
assert.match(checkFiles([{ path: 'icons/packs/ab/a.webp', data: Buffer.alloc(COMMIT_LIMITS.webpBytes + 1) }]), /too big/);
assert.match(checkFiles([{ path: 'data/live/tuning.json', data: J({}) }, { path: 'data/live/tuning.json', data: J({}) }]), /twice/);
assert.match(checkFiles([]), /Nothing/);
assert.equal(checkFiles([{ path: 'data/live/tuning.json', data: J({ a: 1 }) }]), '');

// a mocked GitHub
function gh({ fail } = {}) {
  const calls = [];
  const f = async (url, init = {}) => {
    const u = url.replace('https://api.github.com/repos/', ''), m = init.method || 'GET';
    calls.push({ m, u, h: init.headers, b: init.body ? JSON.parse(init.body) : null });
    if (fail && fail.test(`${m} ${u}`)) return { ok: false, status: fail.status || 403, json: async () => ({ message: 'Bad credentials tok-SECRET' }) };
    const body = /\/git\/ref\/heads/.test(u) ? { object: { sha: 'h1' } } : /git\/commits\/h1/.test(u) ? { tree: { sha: 't1' } } : /git\/blobs/.test(u) ? { sha: 'b' + calls.length } : /git\/trees/.test(u) ? { sha: 't2' } : /git\/commits$/.test(u) ? { sha: 'c2' } : /\/pulls$/.test(u) ? { html_url: 'https://github.com/a/b/pull/7' } : {};
    return { ok: true, status: 200, json: async () => body };
  };
  return { f, calls };
}
const files = [{ path: 'data/live/tuning.json', data: J({ spells: {} }) }, { path: 'icons/packs/fire-pack/ball.webp', data: Buffer.alloc(100, 1) }];
const env = { GITHUB_TOKEN: 'tok-SECRET', GITHUB_REPO: 'a/b' };
// no token: nothing is called
const none = gh(); assert.deepEqual(await commitFiles({ env: {}, fetchFn: none.f, files, title: 't' }), { ok: false, configured: false }); assert.equal(none.calls.length, 0);
// bad files are refused before any call
const g0 = gh(); const rb = await commitFiles({ env, fetchFn: g0.f, files: [{ path: 'server.js', data: J({}) }], title: 't' }); assert.ok(!rb.ok && rb.status === 400 && g0.calls.length === 0);
// pull request: one commit with every file, a new branch, never touches main
const g = gh(); const r = await commitFiles({ env, fetchFn: g.f, files, title: 'Live changes', body: 'note', by: 'toke', now: () => Date.UTC(2026, 9, 15, 10, 30), rand: () => 'abc' });
assert.ok(r.ok && !r.direct && r.url.endsWith('/pull/7') && r.branch === 'changes-202610151030-abc', JSON.stringify(r));
const tree = g.calls.find((c) => /git\/trees/.test(c.u)).b; assert.equal(tree.base_tree, 't1'); assert.deepEqual(tree.tree.map((t) => t.path), files.map((x) => x.path));
assert.equal(g.calls.filter((c) => /git\/blobs/.test(c.u)).length, 2);
const ref = g.calls.find((c) => c.m === 'POST' && /git\/refs$/.test(c.u)); assert.equal(ref.b.ref, 'refs/heads/' + r.branch); assert.equal(ref.b.sha, 'c2');
assert.ok(!g.calls.some((c) => c.m === 'PATCH'), 'a pull request never moves main');
const pr = g.calls.find((c) => /\/pulls$/.test(c.u)).b; assert.equal(pr.base, 'main'); assert.equal(pr.head, r.branch); assert.match(pr.body, /note/); assert.match(pr.body, /data\/live\/tuning\.json/);
assert.ok(g.calls.every((c) => c.h.authorization === 'Bearer tok-SECRET' && c.u.startsWith('a/b/')));
// straight onto main: fast-forward only
const gm = gh(); const rm = await commitFiles({ env: { ...env, GITHUB_BASE: 'main' }, fetchFn: gm.f, files, title: 'Live', mode: 'main' });
assert.ok(rm.ok && rm.direct); const patch = gm.calls.find((c) => c.m === 'PATCH'); assert.equal(patch.b.force, false); assert.equal(patch.b.sha, 'c2'); assert.ok(!gm.calls.some((c) => /\/pulls$/.test(c.u)));
// errors are readable and never carry the token
for (const [re, status, word] of [[/GET .*git\/ref/, 401, /refused/], [/POST .*git\/trees/, 403, /may not do that/], [/GET .*git\/ref/, 404, /not found/]]) {
  const gf = gh({ fail: Object.assign(re, { status })}); const x = await commitFiles({ env, fetchFn: gf.f, files, title: 't' });
  assert.ok(!x.ok && x.configured && word.test(x.error), x.error); assert.ok(!JSON.stringify(x).includes('tok-SECRET'), 'the token is scrubbed');
}
const down = await commitFiles({ env, fetchFn: async () => { throw new Error('connect ECONNREFUSED tok-SECRET'); }, files, title: 't' }); assert.ok(!down.ok && /reach GitHub/.test(down.error) && !down.error.includes('tok-SECRET'));

// what each kind contains
const s = { spellTune: { dash: { cd: 5, icon: '/uploads/pack/fire-pack/ball.webp' } }, numsTune: {}, rulesTune: { x: 1 }, mapEdits: {}, customMaps: { c_ab12cd: { id: 'c_ab12cd', name: 'M', walls: [] } }, mapOff: {}, hud: null, packs: async () => [{ pack: 'fire-pack', slug: 'ball', name: 'Ball', packName: 'Fire', data: Buffer.alloc(50) }], brainText: '{"v":1}' };
const built = await buildFiles(COMMIT_KINDS.map((k) => k.id), s);
assert.equal(checkFiles(built), '', 'everything built passes the whitelist');
assert.deepEqual(built.map((b) => b.path).sort(), ['data/botbrain.json', 'data/live/clips.json', 'data/live/hud.json', 'data/live/maps.json', 'data/live/rules.json', 'data/live/skillicons.json', 'data/live/tuning.json', 'data/maps/c_ab12cd.json', 'icons/packs/fire-pack/ball.webp', 'icons/packs/fire-pack/pack.json']);
assert.deepEqual(JSON.parse(built.find((b) => b.path === 'data/live/skillicons.json').data), { dash: '/uploads/pack/fire-pack/ball.webp' });
console.log('ghcommit: ok');
