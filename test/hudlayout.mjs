// HUD editor data: saved places are screen fractions (old pixel saves migrate), gun and hand settings are cleaned, nameplate profiles
// survive a save / load round trip and lay out their parts, and the server keeps the new fields of a published layout.
import assert from 'node:assert/strict';

// the editor module builds DOM at import: a tiny stand-in is enough for its pure parts
const store = new Map();
const el = () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, appendChild() {}, append() {}, set textContent(v) {}, setAttribute() {}, addEventListener() {} });
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.document = { createElement: el, head: el(), body: el(), getElementById: () => null };
globalThis.innerWidth = 1000; globalThis.innerHeight = 500;
globalThis.addEventListener = () => {};
// an old pixel layout, saved before fractions existed
store.set('aimarena.hudlayout.v2', JSON.stringify({ spells: { fx: 0.3 } })); // from Aim Arena: must not count
store.set('theomachy.hudlayout.v1', JSON.stringify({ ammo: { dx: 100, dy: -50, s: 1.2 }, viewmodel: { dx: -20, dy: 10, s: 0.8 }, nonsense: { dx: 1 } }));

const m = await import('../hudlayout.js');
assert.ok(m.HUD_ITEMS.some(([id]) => id === 'viewmodel'));
const saved = JSON.parse(store.get('theomachy.hudlayout.v1'));
assert.equal(saved.ammo.fx, 0.1, 'pixels became a fraction of the width');
assert.equal(saved.ammo.fy, -0.1, 'and of the height');
assert.equal(saved.ammo.dx, undefined);
assert.equal(saved.nonsense, undefined, 'unknown parts are dropped'); assert.equal(saved.spells, undefined, 'a layout made for the old display is left alone');
const vm = m.hudViewmodel();
assert.equal(vm.s, 0.8); assert.equal(Math.round(vm.dx), -20); assert.equal(vm.fov, 70); assert.equal(vm.hands, true);

// nameplate profiles: a flat map of what differs, cleaned on the way in
const d = m.defaultProfile();
assert.deepEqual(m.compactProfile(d), {}, 'the built-in look needs nothing saved');
const p = m.sanitizeProfile({ 'bar.h': 18, 'bar.w': 9999, 'name.color': 'custom', 'name.custom': '#FF0000', 'parts.title.dy': -6, 'bar.color': 'rainbow', evil: 1 });
assert.equal(p.bar.h, 18); assert.equal(p.bar.w, 420, 'clamped'); assert.equal(p.name.custom, '#ff0000'); assert.equal(p.parts.title.dy, -6); assert.equal(p.bar.color, 'team', 'bad choice falls back');
assert.deepEqual(m.sanitizeProfile(m.compactProfile(p)), p, 'round trip');
// layout: the stack grows upwards from the bar, the title and name hang from it
const L = m.plateLayout(d, { nameW: 80, hasIcon: false, hasTitle: true, titleW: 50 });
assert.ok(L.parts.bar.vis && L.parts.title.vis && L.parts.name.vis && !L.parts.icon.vis);
assert.ok(L.parts.title.y + L.parts.title.h <= L.parts.bar.y && L.parts.name.y + L.parts.name.h <= L.parts.title.y + 0.5, 'bar below title below name');
const moved = JSON.parse(JSON.stringify(d)); moved.parts.bar.dy = 10;
const L2 = m.plateLayout(moved, { nameW: 80, hasIcon: false, hasTitle: true, titleW: 50 });
assert.equal(L2.parts.name.y - L.parts.name.y, 10, 'moving the bar carries the name');
const hidden = JSON.parse(JSON.stringify(d)); hidden.bar.show = false; hidden.name.show = false; hidden.res.show = false; hidden.cast.show = false;
const L3 = m.plateLayout(hidden, { nameW: 80, hasIcon: false, hasTitle: false });
assert.equal(L3.bounds, null, 'nothing to draw');
// the ammo bar and the cast bar hang below the health bar and move with it
assert.ok(L.parts.res.vis && L.parts.cast.vis && L.parts.res.y >= L.parts.bar.y + L.parts.bar.h && L.parts.cast.y >= L.parts.res.y + L.parts.res.h, 'ammo bar under the health bar, cast bar under that');
assert.equal(L2.parts.res.y - L.parts.res.y, 10, 'moving the bar carries the ammo bar');
const noRes = JSON.parse(JSON.stringify(d)); noRes.res.show = false; assert.ok(!m.plateLayout(noRes, {}).parts.res.vis && m.plateLayout(noRes, {}).parts.cast.y < L.parts.cast.y, 'without the ammo bar the cast bar moves up');
assert.equal(m.sanitizeProfile({ 'res.h': 99, 'cast.h': 1 }).res.h, 8); assert.equal(m.sanitizeProfile({ 'cast.h': 1 }).cast.h, 4);
assert.deepEqual(m.compactProfile(m.sanitizeProfile({ 'cast.show': false, 'parts.res.dy': 4 })), { 'cast.show': false, 'parts.res.dy': 4 });
const w = m.plateWorld(Object.assign(JSON.parse(JSON.stringify(d)), { fade: { on: true, near: 20, far: 60 } }), 40);
assert.ok(w.alpha > 0 && w.alpha < 1, 'fades with distance');

// the server keeps the new fields (and only those)
const src = (await import('node:fs')).readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const body = src.slice(src.indexOf('function cleanHud'), src.indexOf('const hudSaveLimit'));
const cleanHud = new Function('return (' + body.replace('function cleanHud', 'function') + ')')();
const out = cleanHud({ viewmodel: { fx: 0.1, fy: -0.2, s: 1.5, vz: 5, vfov: 80, vhand: '#aabbcc', vsleeve: 'bad', evil: 1 }, ammo: { dx: 10, dy: 20, h: 90, rad: 8, opt: { 'ammo.label': 'hide', 'x.y': '<b>' } }, nameplates: { enemy: { 'bar.h': 14, 'bad key!': 1, 'name.color': 'custom' }, bogus: { a: 1 } }, hudskin: { id: 'glass' } });
assert.equal(out.viewmodel.fx, 0.1); assert.equal(out.viewmodel.vz, 5); assert.equal(out.viewmodel.vfov, 80); assert.equal(out.viewmodel.vhand, '#aabbcc'); assert.equal(out.viewmodel.vsleeve, undefined); assert.equal(out.viewmodel.evil, undefined);
assert.equal(out.ammo.h, 90); assert.equal(out.ammo.rad, 8); assert.deepEqual(out.ammo.opt, { 'ammo.label': 'hide' });
assert.deepEqual(out.nameplates, { enemy: { 'bar.h': 14, 'name.color': 'custom' } }); assert.deepEqual(out.hudskin, { id: 'glass' });
console.log('hudlayout ok');
