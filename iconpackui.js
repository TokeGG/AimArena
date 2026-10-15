// Icon packs in the dev panel's Icon edit page (the same flow as MMO Arena's): drop pictures or a zip, the browser makes each into a
// 128 x 128 WebP (square centre-crop, canvas) and uploads them as a pack; the server checks every file again. The pure parts (zip
// reading, names, filtering) have no DOM so they can be tested in Node.
export const DROP_LIMITS = { images: 400, totalBytes: 24 * 1024 * 1024, zipBytes: 8 * 1024 * 1024, iconBytes: 24 * 1024, size: 128, entryBytes: 8 * 1024 * 1024 };
export const IMAGE_EXT = /\.(png|jpe?g|webp)$/i;
export const isZipName = (n) => /\.zip$/i.test(n);
/** A pack id from a file name ("My Icons (v2).zip" -> "my-icons-v2"), made unique among `taken`. */
export function packIdFrom(name, taken = []) {
  let id = String(name || '').replace(/\.zip$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24).replace(/-+$/, '');
  if (id.length < 2) id = 'my-icons';
  const base = id;
  for (let n = 2; taken.includes(id); n++) id = `${base.slice(0, 24 - String(n).length - 1)}-${n}`;
  return id;
}
/** Keep images, drop hidden files, macOS junk, unsafe paths and nested zips. Returns { keep, skipped, nested, over }. */
export function filterPaths(paths, limit = DROP_LIMITS.images) {
  const out = { keep: [], skipped: 0, nested: 0, over: 0 };
  for (const p of paths) {
    const parts = String(p).replace(/\\/g, '/').split('/');
    if (parts.some((s) => s === '..') || String(p).startsWith('/') || /^[a-zA-Z]:/.test(p) || parts.some((s) => (s.startsWith('.') && s !== '') || s === '__MACOSX')) out.skipped++;
    else if (isZipName(p)) out.nested++;
    else if (!IMAGE_EXT.test(p)) out.skipped++;
    else if (out.keep.length >= limit) out.over++;
    else out.keep.push(p);
  }
  return out;
}
/** The central directory of a zip (not zip64). Throws a readable Error for anything that is not a plain zip. */
export function parseZipDirectory(b) {
  if (b.length < 22) throw new Error('That is not a zip file.');
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let end = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('That is not a zip file.');
  const count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  if (count === 0xffff || p === 0xffffffff) throw new Error('Zip64 files are not supported.');
  if (count > 5000) throw new Error('That zip has too many files.');
  const out = [];
  for (let n = 0; n < count; n++) {
    if (p + 46 > b.length || v.getUint32(p, true) !== 0x02014b50) throw new Error('The zip is damaged.');
    const flags = v.getUint16(p + 8, true), method = v.getUint16(p + 10, true), compressed = v.getUint32(p + 20, true), size = v.getUint32(p + 24, true);
    const nlen = v.getUint16(p + 28, true), skip = nlen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true), offset = v.getUint32(p + 42, true);
    if (p + 46 + skip > b.length) throw new Error('The zip is damaged.');
    if (flags & 1) throw new Error('Encrypted zips are not supported.');
    out.push({ name: new TextDecoder().decode(b.subarray(p + 46, p + 46 + nlen)), method, compressed, size, offset });
    p += 46 + skip;
  }
  return out;
}
/** The bytes of one entry (stored, or deflate through DecompressionStream). `max` stops a zip bomb. */
export async function readZipEntry(b, e, max = DROP_LIMITS.entryBytes) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (e.offset + 30 > b.length || v.getUint32(e.offset, true) !== 0x04034b50) throw new Error('The zip is damaged.');
  if (e.size > max) throw new Error('A file in the zip is too big.');
  const start = e.offset + 30 + v.getUint16(e.offset + 26, true) + v.getUint16(e.offset + 28, true);
  const raw = b.subarray(start, start + e.compressed);
  if (raw.length !== e.compressed) throw new Error('The zip is damaged.');
  if (e.method === 0) return raw;
  if (e.method !== 8) throw new Error('The zip uses a compression this page cannot read.');
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open zips.');
  const rd = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; if (n > e.size || n > max) { await rd.cancel(); throw new Error('A file in the zip is bigger than it says.'); } parts.push(value); }
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
/** Open a zip and take its images (at most `limits.images` of at most `limits.totalBytes`). */
export async function unzipImages(zip, limits = DROP_LIMITS) {
  const dir = parseZipDirectory(zip).filter((e) => !/\/$/.test(e.name));
  const f = filterPaths(dir.map((e) => e.name), limits.images);
  const pictures = []; let total = 0;
  for (const e of dir) {
    if (!f.keep.includes(e.name)) continue;
    total += e.size;
    if (total > limits.totalBytes) throw new Error('That zip unpacks to too much.');
    pictures.push({ path: e.name, bytes: await readZipEntry(zip, e, limits.entryBytes) });
  }
  return { pictures, skipped: f.skipped, nested: f.nested, over: f.over };
}
/** Square centre-crop to 128 x 128 and encode as WebP, lowering the quality until it fits. Null when this browser cannot. */
export async function toWebp128(bytes) {
  let bmp;
  try { bmp = await createImageBitmap(new Blob([bytes])); } catch { return null; }
  const c = document.createElement('canvas'); c.width = c.height = DROP_LIMITS.size;
  const g = c.getContext('2d'); const s = Math.min(bmp.width, bmp.height);
  g.imageSmoothingQuality = 'high'; g.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, DROP_LIMITS.size, DROP_LIMITS.size);
  if (bmp.close) bmp.close();
  for (const q of [0.9, 0.8, 0.65, 0.5, 0.35]) {
    const blob = await new Promise((res) => c.toBlob(res, 'image/webp', q));
    if (!blob || blob.type !== 'image/webp') return null; // no WebP writer in this browser
    if (blob.size <= DROP_LIMITS.iconBytes) return new Uint8Array(await blob.arrayBuffer());
  }
  return null;
}
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const $el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

/**
 * The "Icon packs" block of the Icon edit page. api(path, body) talks to the server; current() is the address of the icon the open
 * skill uses; pick(url) assigns an icon to it; changed(list) is told when packs were added, renamed or deleted (deleted: the pack id).
 */
export async function iconPackSection({ api, say, current, pick, changed }) {
  const box = $el('div', 'dpacks');
  let list = { packs: [], icons: [] };
  const load = async () => { const r = await api('/api/admin/iconpacks'); if (r.ok) list = r; else say(r.error || 'Could not load the icon packs.'); };
  const upload = async (files) => {
    files = [...files]; if (!files.length) return;
    try {
      const zips = files.filter((f) => isZipName(f.name)), imgs = files.filter((f) => IMAGE_EXT.test(f.name));
      if (zips.length > 1 || (zips.length && imgs.length)) return say('Drop one zip, or pictures. Not both.');
      if (!zips.length && !imgs.length) return say('Drop a .zip or .png / .webp / .jpg pictures.');
      let pictures = [], name = 'my-icons', rawZip = null;
      if (zips.length) {
        const z = zips[0]; name = z.name;
        if (z.size > DROP_LIMITS.zipBytes) return say(`That zip is over ${DROP_LIMITS.zipBytes / 1048576} MB.`);
        rawZip = new Uint8Array(await z.arrayBuffer());
        say('Opening the zip…');
        const u = await unzipImages(rawZip);
        pictures = u.pictures; if (u.nested) say(`${u.nested} zip inside it was not opened.`);
      } else for (const f of imgs.slice(0, DROP_LIMITS.images)) pictures.push({ path: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
      if (!pictures.length) return say('No pictures in that.');
      const icons = []; let failed = 0, noWebp = false;
      for (let i = 0; i < pictures.length; i++) {
        if (i % 10 === 0) say(`Making 128 x 128 icons… ${i} of ${pictures.length}`);
        const w = await toWebp128(pictures[i].bytes);
        if (w) icons.push({ name: pictures[i].path.replace(/^.*\//, '').replace(/\.[^.]+$/, ''), webp: b64(w) }); else { failed++; if (!i) noWebp = true; }
      }
      const id = packIdFrom(name, list.packs.map((p) => p.id));
      let body = { pack: id, name: id.replace(/-/g, ' '), icons };
      if (!icons.length && rawZip && noWebp) body = { pack: id, zip: b64(rawZip) }; // this browser cannot write WebP: the server takes the zip's own 128 x 128 WebP files
      else if (!icons.length) return say('None of those could be turned into icons.');
      say(`Uploading ${body.icons ? icons.length : 'the zip'}…`);
      const r = await api('/api/admin/iconpacks', body);
      if (!r.ok) return say(r.error || 'Upload failed.');
      list = r; say(`Pack "${id}" added with ${r.count} icons${failed ? ` (${failed} could not be read)` : ''}.`); if (changed) changed(list); paint();
    } catch (e) { say(String(e && e.message || e)); }
  };
  const paint = () => {
    box.innerHTML = '';
    box.appendChild($el('div', 'dsec', `Icon packs (${list.packs.length})`));
    const drop = $el('div', 'dbox dzone'); drop.append($el('div', 'dboxt', 'Add an icon pack'), $el('small', '', 'Drop a .zip of pictures (or several pictures) here. Each becomes a 128 x 128 WebP. Or'));
    const inp = document.createElement('input'); inp.type = 'file'; inp.multiple = true; inp.accept = '.zip,.png,.webp,.jpg,.jpeg'; inp.style.display = 'none';
    const choose = $el('button', 'dsmall', 'Choose…'); choose.onclick = () => inp.click(); inp.onchange = () => { const f = [...inp.files]; inp.value = ''; upload(f); };
    drop.append(choose, inp);
    const has = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
    for (const ev of ['dragenter', 'dragover']) drop.addEventListener(ev, (e) => { if (!has(e)) return; e.preventDefault(); drop.classList.add('dropping'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('dropping'));
    drop.addEventListener('drop', (e) => { if (!has(e)) return; e.preventDefault(); e.stopPropagation(); drop.classList.remove('dropping'); upload(e.dataTransfer.files); });
    box.appendChild(drop);
    if (!list.packs.length) box.appendChild($el('div', 'dim', 'No packs yet.'));
    for (const p of list.packs) {
      const head = $el('div', 'dhead'); head.appendChild($el('b', '', `${p.name} (${p.count})`));
      const ren = $el('button', 'dsmall', 'Rename'); ren.onclick = async () => { const n = prompt('New name for the pack', p.name); if (!n) return; const r = await api('/api/admin/iconpack/rename', { id: p.id, name: n }); if (!r.ok) return say(r.error || 'Failed.'); list = r; if (changed) changed(list); paint(); };
      const del = $el('button', 'dsmall', 'Delete'); del.onclick = async () => { if (!confirm(`Delete the pack "${p.name}"? Skills using its icons go back to their own art.`)) return; const r = await api('/api/admin/iconpack/delete', { id: p.id }); if (!r.ok) return say(r.error || 'Failed.'); list = r; if (changed) changed(list, p.id); say(`Deleted ${p.name}${r.reset ? `; ${r.reset} skill${r.reset === 1 ? '' : 's'} back to default art` : ''}.`); paint(); };
      head.append(ren, del); box.appendChild(head);
      const gal = $el('div', 'dgal');
      for (const i of list.icons.filter((x) => x.pack === p.id)) {
        const c = $el('div', 'dgi' + (current() === i.url ? ' on' : '')); const im = document.createElement('img'); im.src = i.url; im.alt = i.name; im.title = `Use ${i.name} for this skill`; im.onclick = () => { pick(i.url); paint(); };
        c.append(im, $el('small', '', i.name)); gal.appendChild(c);
      }
      box.appendChild(gal);
    }
  };
  await load(); paint();
  return box;
}
