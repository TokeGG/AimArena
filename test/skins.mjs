// Skins: who may wear what, that nothing but looks changes, that what is earned stays earned, and that every skin has its files.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SKINS, skinFor, skinsOf, skinGoal, skinOpen } from '../skins.js';
import { MODELS, sanitizeLook, clampLook, encodeLook, decodeLook, shotColor, MAX_LEVEL } from '../sim.js';
import { createAuth } from '../auth.js';

const gods = Object.keys(MODELS), here = (f) => fs.existsSync(new URL('../' + f, import.meta.url));
assert.equal(new Set(SKINS.map((s) => s.id)).size, SKINS.length);
for (const s of SKINS) { assert.match(s.id, /^[a-z-]*$/, 'travels in the look string'); assert.ok(s.name && (!s.god || gods.includes(s.god))); if (s.shot) assert.match(s.shot, /^#[0-9a-f]{6}$/); if (s.dye) assert.equal(s.dye.length, 4); if (s.need.lv) assert.ok(s.need.lv <= MAX_LEVEL); }
for (const g of gods) { const k = skinsOf(g).map((s) => s.kind); assert.deepEqual([k.filter((x) => x === 'statue').length, k.filter((x) => x === 'outfit').length, k.filter((x) => x === 'legend').length], [5, 2, 1], g); assert.ok(here(`models/god-${g}-parts.webp`) && here(`icons/skins-${g}.webp`), `${g}: pictures`); for (const s of skinsOf(g)) if (s.body) assert.ok(here(`models/god-${s.body}.pak`), s.body); }
// another god's outfit, or one that does not exist, falls back to the god's own
assert.equal(sanitizeLook({ model: 'hades', skin: 'zeus-storm' }).skin, ''); assert.equal(sanitizeLook({ model: 'zeus', skin: '<b>' }).skin, ''); assert.equal(skinFor('zeus', undefined).id, '');
{ const l = sanitizeLook({ model: 'zeus', skin: 'zeus-storm', gun: 0 }); assert.equal(decodeLook('zeus', encodeLook(l)).skin, 'zeus-storm'); assert.equal(shotColor(l), skinFor('zeus', 'zeus-storm').shot); assert.notEqual(shotColor({ ...l, gun: 2 }), shotColor(l), 'a colour you picked yourself wins'); }
// guests wear nothing that has to be earned
for (const s of SKINS) if (s.id) assert.equal(clampLook({ model: s.god || 'zeus', skin: s.id }, 1).skin, '', s.id);
assert.equal(clampLook({ model: 'zeus', skin: 'marble' }, 5, { level: 5 }).skin, 'marble'); assert.equal(clampLook({ model: 'zeus', skin: 'zeus-storm' }, 1, { level: 1, gods: { zeus: { w: 5 } } }).skin, 'zeus-storm'); assert.equal(clampLook({ model: 'hades', skin: 'hades-blood' }, 30, { level: 30, gods: { zeus: { w: 99 } } }).skin, '', 'only that god counts');
assert.deepEqual(skinGoal(skinFor('zeus', 'zeus-storm'), { gods: { zeus: { w: 3 } } }), { open: false, have: 3, want: 5, text: 'Win 5 matches as Zeus' }); assert.ok(skinOpen(skinFor('zeus', 'zeus-king'), { all: true }));
// the account counts per god, and the best rating stays when the rating falls
{
  const kv = new Map(), auth = createAuth({ get: async (k) => kv.get(k) ?? null, set: async (k, v) => { kv.set(k, v); }, setNx: async (k, v) => (kv.has(k) ? false : (kv.set(k, v), true)), del: async (k) => kv.delete(k) });
  await auth.signup('Tester', 'secret123'); await auth.addStats('Tester', { god: 'zeus', kills: 4, played: true, won: true }); const u = await auth.addStats('Tester', { god: 'zeus', kills: 3, played: true, won: false });
  assert.deepEqual(u.gods.zeus, { w: 1, k: 7, m: 2 }); await auth.addStats('Tester', { god: '__proto__', kills: 9 }); assert.deepEqual(Object.keys((await auth.getUser('Tester')).gods), ['zeus']);
  await auth.updateUser('Tester', (r) => { r.peak = 1650; r.rating = 1100; }); const p = auth.publicProfile(await auth.getUser('Tester')); assert.equal(p.peak, 1650); assert.ok(skinOpen(skinFor('zeus', 'zeus-king'), { peak: p.peak }));
}
// ---- a real server hands out every file a skin needs, and gives nobody a skin they have not earned
{
  const root = fileURLToPath(new URL('..', import.meta.url)), port = 37000 + Math.floor(Math.random() * 1500), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aim-skins-')), url = `http://127.0.0.1:${port}`;
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(RAILWAY_|RENDER|UPSTASH_|LOCAL_OWNER|OWNER_USERS)/.test(k)));
  const srv = spawn(process.execPath, ['server.js'], { cwd: root, stdio: 'ignore', env: { ...clean, DATA_DIR: dir, PORT: String(port) } });
  try {
    for (let k = 0; k < 60; k++) { try { await fetch(url + '/version'); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }
    const files = ['/skins.js', '/godskin.js', '/hitshape.js', ...gods.flatMap((g) => [`/models/god-${g}-parts.webp?v=1`, `/icons/skins-${g}.webp?v=1`, `/models/god-${g}.pak`, ...skinsOf(g).filter((q) => q.body).map((q) => `/models/god-${q.body}.pak`)])];
    await Promise.all(files.map(async (f) => { const r = await fetch(url + f); assert.equal(r.status, 200, f); assert.ok((await r.arrayBuffer()).byteLength > 1000, f); if (f.includes('.webp')) assert.equal(r.headers.get('content-type'), 'image/webp', f); }));
    assert.equal((await fetch(url + '/models/god-zeus-secret.webp')).status, 404);
    if (globalThis.WebSocket) {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`), seen = await new Promise((ok, no) => {
        let me = null; const late = setTimeout(() => no(new Error('no picture of the match')), 9000);
        ws.onopen = () => ws.send(JSON.stringify({ t: 'join', name: 'Tester', mode: 2, queue: 'quick', look: { model: 'zeus', skin: 'zeus-king' } })); ws.onerror = no;
        ws.onmessage = (e) => { if (typeof e.data !== 'string') return; const m = JSON.parse(e.data); const find = (o) => { if (!o || typeof o !== 'object') return; if (o.lk !== undefined && o.n === 'Tester') me = decodeLook(o.md, o.lk); for (const k in o) find(o[k]); }; find(m); if (me) { clearTimeout(late); ok(me); } };
      });
      ws.close(); assert.equal(seen.model, 'zeus'); assert.equal(seen.skin, '', 'a guest does not get the Storm King by asking for him');
    }
  } finally { srv.kill(); await new Promise((r) => setTimeout(r, 150)); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
}
console.log('skins: ok');
