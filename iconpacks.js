// Icon packs (the same idea as MMO Arena's custom icon packs, for Aim's skill art). A pack is a set of 128 x 128 WebP pictures the
// owner or a dev uploaded (many pictures, or a zip of them). They live in the store only: each picture as base64 under
// `icon:<pack>/<name>`, each pack as a record under `iconpack:<pack>`, and `iconpacks` lists the pack ids. They are served at
// /uploads/pack/<pack>/<name>.webp, and a skill uses one by having that address as its icon (the same field uploaded pictures use).
import { readZip, ZipError, ZIP_LIMITS } from './zipread.js';

export const PACK_LIMITS = { iconBytes: 24 * 1024, uploadBytes: 4 * 1024 * 1024, perUpload: 400, packs: 20, icons: 2000, size: 128 };
export const PACK_ID = /^[a-z0-9][a-z0-9-]{1,23}$/;
export const SLUG = /^[a-z0-9][a-z0-9-]{0,47}$/;
export const PACK_URL = /^\/uploads\/pack\/([a-z0-9][a-z0-9-]{1,23})\/([a-z0-9][a-z0-9-]{0,47})\.webp$/;
export const packUrl = (pack, slug) => `/uploads/pack/${pack}/${slug}.webp`;

/** The width and height of a WebP file, or null when the bytes are not one (RIFF "WEBP" with a VP8, VP8L or VP8X chunk, length matching). */
export function webpSize(b) {
  if (!Buffer.isBuffer(b) || b.length < 30 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP' || b.readUInt32LE(4) + 8 !== b.length) return null;
  const kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8X') return { w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1 };
  if (kind === 'VP8L') { if (b[20] !== 0x2f) return null; const bits = b.readUInt32LE(21); return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 }; }
  if (kind === 'VP8 ') { if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null; return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff }; }
  return null;
}
/** A readable name: markup and control characters out, 1 to 40 characters. */
export const cleanIconName = (s) => String(s ?? '').replace(/[<>&/\\"'`\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
export const iconSlug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
/** A pack id from a file or folder name ("My Icons (v2).zip" -> "my-icons-v2"). */
export const packIdFrom = (s) => iconSlug(String(s).replace(/\.zip$/i, '')).slice(0, 24).replace(/-+$/, '');
const prettyPack = (id) => id.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

export function createIconPacks({ store, log }) {
  const packs = new Map();
  let chain = Promise.resolve();
  const packKey = (id) => `iconpack:${id}`, iconKey = (p, s) => `icon:${p}/${s}`;
  const count = () => [...packs.values()].reduce((n, p) => n + p.icons.length, 0);
  const ready = (async () => {
    try {
      const ids = JSON.parse((await store.get('iconpacks')) || '[]');
      for (const id of Array.isArray(ids) ? ids.filter((i) => PACK_ID.test(i)) : []) {
        const r = JSON.parse((await store.get(packKey(id))) || 'null');
        if (r && r.id === id && Array.isArray(r.icons)) packs.set(id, { ...r, icons: r.icons.filter((i) => SLUG.test(i.slug)) });
      }
    } catch { /* an unreadable store: no packs until it is back */ }
  })();
  const serial = (fn) => { const run = chain.then(fn); chain = run.catch(() => undefined); return run; };
  const fail = (status, text) => ({ ok: false, status, text });
  const saveIndex = () => store.set('iconpacks', JSON.stringify([...packs.keys()]));

  const self = {
    ready,
    has: (url) => { const m = PACK_URL.exec(String(url || '')); return !!m && !!packs.get(m[1])?.icons.some((i) => i.slug === m[2]); },
    list() {
      return {
        packs: [...packs.values()].map((p) => ({ id: p.id, name: p.name, count: p.icons.length, by: p.by, at: p.at })),
        icons: [...packs.values()].flatMap((p) => p.icons.map((i) => ({ id: `${p.id}/${i.slug}`, pack: p.id, name: i.name, url: packUrl(p.id, i.slug) }))),
      };
    },
    async file(pack, slug) {
      await ready;
      if (!PACK_ID.test(pack) || !SLUG.test(slug) || !packs.get(pack)?.icons.some((i) => i.slug === slug)) return null;
      const raw = await store.get(iconKey(pack, slug));
      return raw ? Buffer.from(raw, 'base64') : null;
    },
    /** Add a pack from pictures ({ name, webp: base64 } each) and/or a zip (Buffer; only 128 x 128 WebP files in it are taken). Everything is checked here. */
    upload(by, body) { return serial(() => doUpload(by, body)); },
    rename(by, id, name) {
      return serial(async () => {
        await ready;
        const p = packs.get(id), nm = cleanIconName(name);
        if (!p) return fail(404, 'No such pack.');
        if (!nm) return fail(400, 'Type a name for the pack.');
        p.name = nm; await store.set(packKey(id), JSON.stringify(p));
        await log?.(by, 'renamed an icon pack', `${id} -> ${nm}`);
        return { ok: true, pack: id };
      });
    },
    remove(by, id) {
      return serial(async () => {
        await ready;
        const rec = packs.get(id);
        if (!rec) return fail(404, 'No such pack.');
        packs.delete(id);
        await saveIndex(); await store.del(packKey(id));
        for (const i of rec.icons) await store.del(iconKey(id, i.slug));
        await log?.(by, 'deleted an icon pack', `${id}, ${rec.icons.length} icons`);
        return { ok: true, pack: id, count: rec.icons.length };
      });
    },
    /** Every picture of every pack as bytes (for committing to the repository). */
    async all() {
      await ready;
      const out = [];
      for (const p of packs.values()) for (const i of p.icons) { const raw = await store.get(iconKey(p.id, i.slug)); if (raw) out.push({ pack: p.id, slug: i.slug, name: i.name, data: Buffer.from(raw, 'base64'), packName: p.name }); }
      return out;
    },
  };

  async function doUpload(by, body) {
    await ready;
    const b = body && typeof body === 'object' ? body : {};
    if (typeof b.pack !== 'string' || !PACK_ID.test(b.pack)) return fail(400, 'The pack name needs 2 to 24 of a-z, 0-9 and dashes.');
    const id = b.pack;
    if (packs.has(id)) return fail(409, `A pack called "${id}" already exists. Pick another name.`);
    if (packs.size >= PACK_LIMITS.packs) return fail(400, `At most ${PACK_LIMITS.packs} packs: delete one first.`);
    const skipped = [];
    let items = [];
    if (Array.isArray(b.icons)) items = b.icons.map((r) => ({ name: r && r.name, webp: r && r.webp }));
    if (typeof b.zip === 'string' && b.zip) {
      if (!BASE64.test(b.zip)) return fail(400, 'The zip is not base64.');
      try {
        const z = readZip(Buffer.from(b.zip, 'base64'), ZIP_LIMITS, (n) => /\.webp$/i.test(n));
        for (const f of z.files) items.push({ name: f.name.replace(/^.*\//, '').replace(/\.webp$/i, ''), webp: f.data });
        skipped.push(...z.skipped);
      } catch (e) { return fail(400, e instanceof ZipError ? e.message : 'That zip could not be read.'); }
    }
    if (!items.length) return fail(400, 'No pictures in that upload.');
    if (items.length > PACK_LIMITS.perUpload) return fail(400, `At most ${PACK_LIMITS.perUpload} pictures per upload.`);
    if (count() + items.length > PACK_LIMITS.icons) return fail(400, `The server keeps at most ${PACK_LIMITS.icons} pack icons.`);
    const used = new Set(), rows = [];
    let total = 0;
    for (const r of items) {
      let data = r.webp;
      if (typeof data === 'string') { if (!BASE64.test(data)) return fail(400, 'A picture is not base64.'); data = Buffer.from(data, 'base64'); }
      const size = webpSize(data);
      if (!size) { if (typeof b.zip === 'string') { skipped.push(`${cleanIconName(r.name) || 'picture'}: not a WebP`); continue; } return fail(400, 'A picture is not a WebP file.'); }
      if (size.w !== PACK_LIMITS.size || size.h !== PACK_LIMITS.size) { if (typeof b.zip === 'string' && !Array.isArray(b.icons)) { skipped.push(`${cleanIconName(r.name) || 'picture'}: not ${PACK_LIMITS.size} x ${PACK_LIMITS.size}`); continue; } return fail(400, `Pictures must be ${PACK_LIMITS.size} x ${PACK_LIMITS.size}.`); }
      if (data.length > PACK_LIMITS.iconBytes) return fail(400, `A picture is over ${PACK_LIMITS.iconBytes / 1024} KB.`);
      total += data.length;
      if (total > PACK_LIMITS.uploadBytes) return fail(413, `That upload is over ${PACK_LIMITS.uploadBytes / 1048576} MB.`);
      const name = cleanIconName(r.name) || `Icon ${rows.length + 1}`;
      let slug = iconSlug(name) || `icon-${rows.length + 1}`;
      for (let n = 2; used.has(slug); n++) slug = `${(iconSlug(name) || 'icon').slice(0, 44)}-${n}`;
      used.add(slug);
      rows.push({ slug, name, data });
    }
    if (!rows.length) return fail(400, `No usable pictures (${PACK_LIMITS.size} x ${PACK_LIMITS.size} WebP) in that upload.${skipped.length ? ' ' + skipped.slice(0, 3).join('; ') : ''}`);
    const rec = { id, name: cleanIconName(b.name) || prettyPack(id), by, at: Date.now(), icons: rows.map((r) => ({ slug: r.slug, name: r.name })) };
    for (const r of rows) await store.set(iconKey(id, r.slug), r.data.toString('base64'));
    await store.set(packKey(id), JSON.stringify(rec));
    packs.set(id, rec); await saveIndex();
    await log?.(by, 'uploaded an icon pack', `${id}: ${rows.length} icons, ${Math.round(total / 1024)} KB`);
    return { ok: true, pack: id, count: rows.length, skipped };
  }
  return self;
}
