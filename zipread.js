// A small, safe ZIP reader (and a stored-only writer) for the server. Zero dependencies: node:zlib does the inflating.
// Safety: the central directory is the only thing trusted for names and sizes, and every claim is checked against the real bytes.
// Refused outright: encryption, zip64, split archives, paths that climb out (.., absolute, drive letters, NUL), duplicate names,
// sizes that do not match, too many entries, too big in total, and compression ratios no picture has (zip bombs).
import zlib from 'node:zlib';

export const ZIP_LIMITS = { zipBytes: 8 * 1024 * 1024, entries: 600, entryBytes: 256 * 1024, totalBytes: 24 * 1024 * 1024, ratio: 250 };

export class ZipError extends Error {}
const bad = (t) => { throw new ZipError(t); };

let crcTable = null;
export function crc32(buf) {
  if (!crcTable) { crcTable = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; } }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A path inside a zip made safe, or null when it is unsafe or unusable (hidden files and macOS junk return ''). */
export function safeZipPath(raw) {
  if (typeof raw !== 'string' || raw.includes('\0') || raw.length > 240) return null;
  const p = raw.replace(/\\/g, '/');
  if (p.startsWith('/') || /^[a-zA-Z]:/.test(p)) return null;
  const parts = p.split('/').filter((s) => s !== '' && s !== '.');
  if (parts.some((s) => s === '..')) return null;
  if (parts.some((s) => s.startsWith('.') || s === '__MACOSX')) return '';
  return parts.join('/');
}

/**
 * Read the files of a zip buffer. Returns { files: [{ name, data: Buffer }], skipped: [text] }.
 * `keep(name)` (optional) says which entries to unpack; the rest are skipped without being inflated.
 * Throws ZipError with a readable message for anything unsafe or damaged.
 */
export function readZip(buf, limits = ZIP_LIMITS, keep = () => true) {
  if (!Buffer.isBuffer(buf)) buf = Buffer.from(buf);
  if (buf.length > limits.zipBytes) bad(`The zip is over ${Math.round(limits.zipBytes / 1048576)} MB.`);
  if (buf.length < 22) bad('That is not a zip file.');
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) bad('That is not a zip file.');
  const disk = buf.readUInt16LE(eocd + 4), dirDisk = buf.readUInt16LE(eocd + 6), here = buf.readUInt16LE(eocd + 8), count = buf.readUInt16LE(eocd + 10);
  const dirSize = buf.readUInt32LE(eocd + 12), dirOff = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || dirOff === 0xffffffff || dirSize === 0xffffffff) bad('Zip64 files are not supported.');
  if (disk !== 0 || dirDisk !== 0 || here !== count) bad('Split zips are not supported.');
  if (count > limits.entries) bad(`The zip has more than ${limits.entries} files.`);
  if (dirOff + dirSize > eocd) bad('The zip is damaged.');
  const files = [], skipped = [], seen = new Set();
  let p = dirOff, total = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) bad('The zip is damaged.');
    const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10), crc = buf.readUInt32LE(p + 16), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    if (p + 46 + nlen + xlen + clen > buf.length) bad('The zip is damaged.');
    const rawName = buf.toString('utf8', p + 46, p + 46 + nlen);
    p += 46 + nlen + xlen + clen;
    if (p > dirOff + dirSize) bad('The zip is damaged.');
    if (flags & 1) bad('Encrypted zips are not supported.');
    if (csize === 0xffffffff || usize === 0xffffffff || off === 0xffffffff) bad('Zip64 files are not supported.');
    const isDir = /[/\\]$/.test(rawName);
    const name = safeZipPath(rawName);
    if (name === null) bad(`The zip has an unsafe path ("${rawName.replace(/[^\x20-\x7e]/g, '?').slice(0, 60)}").`);
    if (isDir || name === '') { if (!isDir && name === '') skipped.push(`${rawName.slice(0, 60)}: hidden file`); continue; }
    if (seen.has(name.toLowerCase())) bad(`The zip lists "${name.slice(0, 60)}" twice.`);
    seen.add(name.toLowerCase());
    if (!keep(name)) { skipped.push(`${name.slice(0, 60)}: not a picture`); continue; }
    if (method !== 0 && method !== 8) { skipped.push(`${name.slice(0, 60)}: unsupported compression`); continue; }
    if (usize > limits.entryBytes) { skipped.push(`${name.slice(0, 60)}: over ${Math.round(limits.entryBytes / 1024)} KB`); continue; }
    if (method === 0 && csize !== usize) bad('The zip is damaged.');
    if (csize > 0 && usize / csize > limits.ratio) bad(`"${name.slice(0, 60)}" is packed far tighter than a picture can be (zip bomb?).`);
    total += usize;
    if (total > limits.totalBytes) bad(`The zip unpacks to more than ${Math.round(limits.totalBytes / 1048576)} MB.`);
    // the local header: its own sizes may differ (data descriptor), so only its signature and name/extra lengths are used
    if (off + 30 > buf.length || buf.readUInt32LE(off) !== 0x04034b50) bad('The zip is damaged.');
    const start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
    if (start + csize > dirOff) bad('The zip is damaged.');
    const raw = buf.subarray(start, start + csize);
    let data;
    if (method === 0) data = Buffer.from(raw);
    else { try { data = zlib.inflateRawSync(raw, { maxOutputLength: usize + 1 }); } catch { bad(`"${name.slice(0, 60)}" is damaged or bigger than the zip says.`); } }
    if (data.length !== usize) bad(`"${name.slice(0, 60)}" is not the size the zip says.`);
    if (crc32(data) !== crc) bad(`"${name.slice(0, 60)}" is damaged (checksum).`);
    files.push({ name, data });
  }
  return { files, skipped };
}

/** A zip with every file stored (no compression): [{ name, data: Buffer }] in, Buffer out. Used for the "download instead" bundle. */
export function writeZip(files) {
  const parts = [], dir = [];
  let off = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8'), data = Buffer.from(f.data), crc = crc32(data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
    parts.push(lh, name, data); dir.push(ch, name);
    off += 30 + name.length + data.length;
  }
  const d = Buffer.concat(dir), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(d.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, d, end]);
}
