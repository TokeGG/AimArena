import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { readZip, writeZip, safeZipPath, crc32, ZipError, ZIP_LIMITS } from '../zipread.js';

const buf = (s) => Buffer.from(s);
// a zip with chosen methods and tweaks; entries: { name, data, method?, flags?, csizeLie?, usizeLie?, crcLie? }
function zip(entries, { count } = {}) {
  const parts = [], dir = []; let off = 0;
  for (const e of entries) {
    const name = buf(e.name), data = buf(e.data), method = e.method ?? 0, body = method === 8 ? zlib.deflateRawSync(data) : data;
    const crc = e.crcLie ?? crc32(data), usize = e.usizeLie ?? data.length, csize = e.csizeLie ?? body.length;
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(e.flags ?? 0, 6); lh.writeUInt16LE(method, 8); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(csize, 18); lh.writeUInt32LE(usize, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(e.flags ?? 0, 8); ch.writeUInt16LE(method, 10); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(csize, 20); ch.writeUInt32LE(usize, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
    parts.push(lh, name, body); dir.push(ch, name); off += 30 + name.length + body.length;
  }
  const d = Buffer.concat(dir), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count ?? entries.length, 8); end.writeUInt16LE(count ?? entries.length, 10); end.writeUInt32LE(d.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, d, end]);
}
const bad = (z, re, lim) => assert.throws(() => readZip(z, lim), (e) => e instanceof ZipError && re.test(e.message), String(re));

// good zips: stored and deflate, folders and hidden files left out
const ok = readZip(zip([{ name: 'a.webp', data: 'hello' }, { name: 'dir/', data: '' }, { name: 'dir/b.webp', data: 'x'.repeat(5000), method: 8 }, { name: '.hidden', data: 'h' }, { name: '__MACOSX/c', data: 'h' }]));
assert.deepEqual(ok.files.map((f) => f.name), ['a.webp', 'dir/b.webp']);
assert.equal(ok.files[1].data.length, 5000);
assert.equal(ok.skipped.length, 2);
// the writer and the reader agree
const rt = readZip(writeZip([{ name: 'x/y.json', data: Buffer.from('{"a":1}') }, { name: 'z.webp', data: Buffer.alloc(300, 7) }]));
assert.deepEqual(rt.files.map((f) => [f.name, f.data.length]), [['x/y.json', 7], ['z.webp', 300]]);
// keep() leaves entries out without inflating them
assert.equal(readZip(zip([{ name: 'a.txt', data: 'a' }, { name: 'b.webp', data: 'b' }]), ZIP_LIMITS, (n) => n.endsWith('.webp')).files.length, 1);

// paths that climb out, absolute, drive letters, NUL, backslashes
for (const n of ['../evil.webp', 'a/../../evil.webp', '/etc/passwd', 'C:/x.webp', 'a\\..\\b.webp', 'a\0.webp']) bad(zip([{ name: n, data: 'x' }]), /unsafe path/);
assert.equal(safeZipPath('a/./b.webp'), 'a/b.webp'); assert.equal(safeZipPath('.git/config'), ''); assert.equal(safeZipPath('a/..'), null);
// duplicates (also by case), encryption, zip64 markers, damaged, not a zip
bad(zip([{ name: 'a.webp', data: '1' }, { name: 'A.webp', data: '2' }]), /twice/);
bad(zip([{ name: 'a.webp', data: '1', flags: 1 }]), /Encrypted/);
bad(zip([{ name: 'a.webp', data: '1', csizeLie: 0xffffffff }]), /Zip64/);
bad(Buffer.from('this is not a zip file at all, really'), /not a zip/);
bad(zip([{ name: 'a.webp', data: 'abcdef' }]).subarray(0, 40), /not a zip|damaged/);
const cut = zip([{ name: 'a.webp', data: 'abcdef' }]); cut.writeUInt32LE(0, 0); bad(cut, /damaged/);
bad(zip([{ name: 'a.webp', data: 'abcdef', crcLie: 123 }]), /checksum/);
// lies about sizes
bad(zip([{ name: 'a.webp', data: 'abcdef', usizeLie: 3 }]), /damaged/); // stored: csize != usize
bad(zip([{ name: 'a.webp', data: 'x'.repeat(2000), method: 8, usizeLie: 10 }]), /not the size|damaged|bigger/);
bad(zip([{ name: 'a.webp', data: 'x'.repeat(2000), method: 8, usizeLie: 5000 }]), /not the size|zip bomb/);
// zip bombs: tiny to huge, many files, too big in total, over the zip size
bad(zip([{ name: 'bomb.webp', data: Buffer.alloc(200000, 0), method: 8 }]), /zip bomb/);
bad(zip(Array.from({ length: 12 }, (_, i) => ({ name: `f${i}.webp`, data: crypto_noise(i) }))), /unpacks to more/, { ...ZIP_LIMITS, totalBytes: 1000 });
function crypto_noise(i) { return Buffer.from(Array.from({ length: 200 }, (_, k) => (k * 31 + i * 17 + (k * k) % 251) & 255)); }
bad(zip(Array.from({ length: 5 }, (_, i) => ({ name: `f${i}.webp`, data: 'x' }))), /more than 3 files/, { ...ZIP_LIMITS, entries: 3 });
bad(zip([{ name: 'a.webp', data: 'x'.repeat(100) }]), /over 0 MB|MB/, { ...ZIP_LIMITS, zipBytes: 60 });
// an entry over the per-file limit is skipped, not unpacked
const big = readZip(zip([{ name: 'big.webp', data: crypto_noise(1).toString('latin1').repeat(2) }, { name: 's.webp', data: 'ok' }]), { ...ZIP_LIMITS, entryBytes: 300 });
assert.deepEqual(big.files.map((f) => f.name), ['s.webp']); assert.match(big.skipped[0], /over/);
// the claimed entry count cannot run past the directory
bad(zip([{ name: 'a.webp', data: 'x' }], { count: 9 }), /damaged/);
console.log('zipread: ok');
