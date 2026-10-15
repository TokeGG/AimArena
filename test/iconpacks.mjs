import assert from 'node:assert/strict';
import { createIconPacks, webpSize, PACK_URL, PACK_ID, packIdFrom, cleanIconName, iconSlug, PACK_LIMITS } from '../iconpacks.js';
import { writeZip } from '../zipread.js';
import { UPLOAD_URL } from '../devdata.js';

// a minimal valid lossless WebP header of a given size
function webp(w = 128, h = 128, pad = 0) {
  const data = Buffer.alloc(10 + pad); data[0] = 0x2f; data.writeUInt32LE((w - 1) | ((h - 1) << 14), 1);
  const chunk = Buffer.concat([Buffer.from('VP8L'), Buffer.alloc(4), data]); chunk.writeUInt32LE(data.length, 4);
  const body = Buffer.concat([Buffer.from('WEBP'), chunk]);
  const b = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), body]); b.writeUInt32LE(body.length, 4); return b;
}
assert.deepEqual(webpSize(webp()), { w: 128, h: 128 });
assert.deepEqual(webpSize(webp(64, 32)), { w: 64, h: 32 });
assert.equal(webpSize(Buffer.from('RIFF....WEBPxxxxxxxxxxxxxxxxxxxxxxxxxx')), null);
assert.equal(webpSize(Buffer.alloc(40)), null);
const wrongLen = webp(); wrongLen.writeUInt32LE(5, 4); assert.equal(webpSize(wrongLen), null);

// names
assert.equal(cleanIconName('  <b>Fire</b> "ball"\n'), 'bFireb ball'); assert.equal(iconSlug('Fire Ball!'), 'fire-ball');
assert.equal(packIdFrom('My Icons (v2).zip'), 'my-icons-v2'); assert.ok(PACK_ID.test(packIdFrom('###')) || packIdFrom('###') === '');
// the address a skill stores is accepted as an upload address, and nothing that climbs or has other types
assert.ok(UPLOAD_URL.test('/uploads/pack/fire-pack/ball-1.webp') && UPLOAD_URL.test('/uploads/iabcdef0123.png'));
for (const bad of ['/uploads/pack/../x/a.webp', '/uploads/pack/a/b/c.webp', '/uploads/pack/Fire/a.webp', '/uploads/pack/fire-pack/a.png', '/uploads/pack/-x/a.webp', '/uploads/pack/fire-pack/a.webp?x']) assert.ok(!UPLOAD_URL.test(bad), bad);

const mem = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, String(v)); }, del: async (k) => { m.delete(k); } }; };
const store = mem(), logs = [];
const P = createIconPacks({ store, log: async (...a) => logs.push(a) });
const b64 = (b) => b.toString('base64');
let r = await P.upload('boss', { pack: 'fire-pack', icons: [{ name: 'Ball', webp: b64(webp()) }, { name: 'Ball', webp: b64(webp()) }, { name: '', webp: b64(webp()) }] });
assert.ok(r.ok && r.count === 3, JSON.stringify(r));
assert.deepEqual(P.list().icons.map((i) => i.id), ['fire-pack/ball', 'fire-pack/ball-2', 'fire-pack/icon-3']);
assert.ok(P.has('/uploads/pack/fire-pack/ball.webp') && !P.has('/uploads/pack/fire-pack/nope.webp') && !P.has('/uploads/pack/zzz/ball.webp'));
assert.equal((await P.file('fire-pack', 'ball')).length, webp().length);
assert.equal(await P.file('fire-pack', '../x'), null); assert.equal(await P.file('..', 'ball'), null);
// it persists in the store
const P2 = createIconPacks({ store }); await P2.ready; assert.equal(P2.list().icons.length, 3);

// validation: everything is checked on the server
const fail = async (body, status, re) => { const x = await P.upload('boss', body); assert.ok(!x.ok && x.status === status && re.test(x.text), JSON.stringify(x)); };
await fail({ pack: 'Bad Name', icons: [] }, 400, /pack name/);
await fail({ pack: 'a', icons: [{ name: 'x', webp: b64(webp()) }] }, 400, /pack name/);
await fail({ pack: 'fire-pack', icons: [{ name: 'x', webp: b64(webp()) }] }, 409, /already exists/);
await fail({ pack: 'empty-one', icons: [] }, 400, /No pictures/);
await fail({ pack: 'small-one', icons: [{ name: 'x', webp: b64(webp(64, 64)) }] }, 400, /128 x 128/);
await fail({ pack: 'png-one', icons: [{ name: 'x', webp: b64(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(60)])) }] }, 400, /not a WebP/);
await fail({ pack: 'b64-one', icons: [{ name: 'x', webp: 'not base64!!' }] }, 400, /base64/);
await fail({ pack: 'fat-one', icons: [{ name: 'x', webp: b64(webp(128, 128, PACK_LIMITS.iconBytes)) }] }, 400, /KB/);
await fail({ pack: 'many-one', icons: Array.from({ length: PACK_LIMITS.perUpload + 1 }, () => ({ name: 'x', webp: b64(webp()) })) }, 400, /per upload/);
const chunky = webp(128, 128, 23000); // 200 of these is over the 4 MB upload cap
await fail({ pack: 'huge-one', icons: Array.from({ length: 200 }, (_, i) => ({ name: 'x' + i, webp: b64(chunky) })) }, 413, /MB/);
assert.equal(P.list().packs.length, 1, 'failed uploads leave nothing behind');

// zip import: only 128 x 128 WebP files are taken, the rest is reported
const zip = writeZip([{ name: 'pack/one.webp', data: webp() }, { name: 'pack/two.webp', data: webp() }, { name: 'pack/big.webp', data: webp(256, 256) }, { name: 'pack/readme.txt', data: Buffer.from('hi') }, { name: '__MACOSX/pack/._one.webp', data: Buffer.from('junk') }]);
r = await P.upload('boss', { pack: 'zip-pack', zip: b64(zip) });
assert.ok(r.ok && r.count === 2 && r.skipped.length >= 2, JSON.stringify(r));
await fail({ pack: 'evil-zip', zip: b64(writeZip([{ name: '../../x.webp', data: webp() }])) }, 400, /unsafe path/);
await fail({ pack: 'junk-zip', zip: b64(Buffer.from('PK nothing')) }, 400, /not a zip/);
await fail({ pack: 'none-zip', zip: b64(writeZip([{ name: 'a.webp', data: webp(10, 10) }])) }, 400, /No usable/);

// rename and delete
assert.ok((await P.rename('boss', 'zip-pack', ' <Nice> pack ')).ok); assert.equal(P.list().packs.find((p) => p.id === 'zip-pack').name, 'Nice pack');
assert.equal((await P.rename('boss', 'zip-pack', '')).status, 400); assert.equal((await P.rename('boss', 'nope-x', 'a')).status, 404);
const all = await P.all(); assert.equal(all.length, 5);
assert.ok((await P.remove('boss', 'fire-pack')).ok);
assert.ok(!P.has('/uploads/pack/fire-pack/ball.webp')); assert.equal(await P.file('fire-pack', 'ball'), null);
assert.ok(![...store.m.keys()].some((k) => k.includes('fire-pack')), 'its pictures are gone from the store');
assert.equal((await P.remove('boss', 'fire-pack')).status, 404);
assert.ok(logs.some((l) => /uploaded an icon pack/.test(l[1])) && logs.some((l) => /deleted an icon pack/.test(l[1])), 'the log hears about it');
// the pack limit
for (let i = 0; i < PACK_LIMITS.packs; i++) await P.upload('boss', { pack: `p-${i}`, icons: [{ name: 'a', webp: b64(webp()) }] });
await fail({ pack: 'one-too-many', icons: [{ name: 'a', webp: b64(webp()) }] }, 400, /At most 20 packs/);
console.log('iconpacks: ok');
