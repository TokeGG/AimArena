// Commit from the live server to GitHub (what MMO Arena's commit powers do, for Aim Arena's data). Zero dependencies: the GitHub REST
// API through fetch. Only whitelisted paths are ever written, files are size-capped, the token (GITHUB_TOKEN) never leaves this module
// (errors are scrubbed of it) and a server without a token returns the files so the panel can offer them as a download.
import { githubConfig } from './botlearn.js';

export const COMMIT_LIMITS = { jsonBytes: 600 * 1024, webpBytes: 24 * 1024, clipBytes: 4 * 1024 * 1024, totalBytes: 24 * 1024 * 1024, files: 460 };
/** The only paths a commit may touch. */
const PATH_RULES = [
  [/^data\/live\/(tuning|rules|maps|hud|skillicons)\.json$/, 'json'],
  [/^data\/botbrain\.json$/, 'json'],
  [/^data\/live\/clips\.json$/, 'json'],
  [/^data\/clips\/c[0-9a-f]{10}\.json$/, 'clip'],
  [/^data\/maps\/[a-z0-9][a-z0-9_-]{0,31}\.json$/, 'json'],
  [/^icons\/packs\/[a-z0-9][a-z0-9-]{1,23}\/pack\.json$/, 'json'],
  [/^icons\/packs\/[a-z0-9][a-z0-9-]{1,23}\/[a-z0-9][a-z0-9-]{0,47}\.webp$/, 'webp'],
];
/** 'json' | 'webp' for a path that may be committed, '' otherwise. */
export const pathKind = (p) => { if (typeof p !== 'string' || p.length > 140 || p.includes('..') || p.includes('//')) return ''; for (const [re, k] of PATH_RULES) if (re.test(p)) return k; return ''; };

/** Check a list of { path, data: Buffer } against the whitelist and caps. Returns an error text or ''. */
export function checkFiles(files) {
  if (!Array.isArray(files) || !files.length) return 'Nothing to commit.';
  if (files.length > COMMIT_LIMITS.files) return `Too many files (${files.length}; at most ${COMMIT_LIMITS.files}).`;
  const seen = new Set();
  let total = 0;
  for (const f of files) {
    const k = pathKind(f && f.path);
    if (!k) return `"${String(f && f.path).slice(0, 60)}" is not a file this panel may commit.`;
    if (seen.has(f.path)) return `"${f.path}" is listed twice.`;
    seen.add(f.path);
    if (!Buffer.isBuffer(f.data)) return `"${f.path}" has no content.`;
    if (f.data.length > (k === 'json' ? COMMIT_LIMITS.jsonBytes : k === 'clip' ? COMMIT_LIMITS.clipBytes : COMMIT_LIMITS.webpBytes)) return `"${f.path}" is too big (${Math.round(f.data.length / 1024)} KB).`;
    if (k === 'json') { try { JSON.parse(f.data.toString('utf8')); } catch { return `"${f.path}" is not valid JSON.`; } }
    total += f.data.length;
  }
  if (total > COMMIT_LIMITS.totalBytes) return `That is ${Math.round(total / 1048576)} MB in all (at most ${COMMIT_LIMITS.totalBytes / 1048576} MB).`;
  return '';
}

/**
 * Commit files as one commit. mode 'pr' (default): a new branch and a pull request. mode 'main': straight onto the base branch
 * (fast-forward only, never forced). Without a token: { ok: false, configured: false } so the caller can offer the download.
 */
export async function commitFiles({ env = process.env, fetchFn = fetch, files, title, body = '', by = 'owner', mode = 'pr', tag = 'changes', now = Date.now, rand = () => Math.random().toString(36).slice(2, 5) }) {
  const { token, repo, base } = githubConfig(env);
  if (!token) return { ok: false, configured: false };
  const bad = checkFiles(files);
  if (bad) return { ok: false, configured: true, status: 400, error: bad };
  const scrub = (s) => String(s).split(token).join('***');
  const api = async (path, init = {}) => {
    let r;
    try { r = await fetchFn(`https://api.github.com/repos/${repo}${path}`, { ...init, headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'content-type': 'application/json', 'user-agent': 'aim-arena-commit' } }); }
    catch (e) { throw new Error(`Could not reach GitHub (${scrub(e && e.message || e).slice(0, 80)}).`); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const hint = r.status === 401 ? 'the token was refused (expired or wrong)' : r.status === 403 ? 'the token may not do that (it needs Contents and Pull requests: read and write)' : r.status === 404 ? 'the repository or branch was not found (check GITHUB_REPO and that the token can see it)' : r.status === 422 ? 'GitHub refused the change' : `status ${r.status}`;
      throw new Error(`GitHub: ${hint}${j && j.message ? ` (${scrub(j.message).slice(0, 120)})` : ''}`);
    }
    return j;
  };
  try {
    const head = await api(`/git/ref/heads/${encodeURIComponent(base)}`);
    const parent = await api(`/git/commits/${head.object.sha}`);
    const tree = [];
    for (const f of files) {
      const blob = await api('/git/blobs', { method: 'POST', body: JSON.stringify({ content: f.data.toString('base64'), encoding: 'base64' }) });
      tree.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
    }
    const nt = await api('/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: parent.tree.sha, tree }) });
    const msg = `${title} (${by})`;
    const commit = await api('/git/commits', { method: 'POST', body: JSON.stringify({ message: msg, tree: nt.sha, parents: [head.object.sha] }) });
    if (mode === 'main') {
      await api(`/git/refs/heads/${encodeURIComponent(base)}`, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha, force: false }) });
      return { ok: true, configured: true, direct: true, branch: base, sha: commit.sha, url: `https://github.com/${repo}/commit/${commit.sha}`, files: files.length };
    }
    const branch = `${tag}-${new Date(now()).toISOString().replace(/[-:T]/g, '').slice(0, 12)}-${rand()}`.replace(/[^a-z0-9-]/gi, '').toLowerCase();
    await api('/git/refs', { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: commit.sha }) });
    const pr = await api('/pulls', { method: 'POST', body: JSON.stringify({ title, head: branch, base, body: `${body}\n\nCommitted from the live server by ${by}. Only these files change:\n${files.map((f) => `- ${f.path}`).join('\n')}`.slice(0, 6000) }) });
    return { ok: true, configured: true, direct: false, branch, url: pr.html_url, files: files.length };
  } catch (e) {
    return { ok: false, configured: true, status: 502, error: scrub(e && e.message || e).slice(0, 240) };
  }
}

// ---- what each kind of commit contains (built from the live state; the browser only says which kinds it wants)
export const COMMIT_KINDS = [
  { id: 'tuning', label: 'Skill numbers, names and icons', needs: ['commit'], path: 'data/live/tuning.json' },
  { id: 'rules', label: 'Game options', needs: ['commit'], path: 'data/live/rules.json' },
  { id: 'hud', label: 'HUD default for everyone', needs: ['commit'], path: 'data/live/hud.json' },
  { id: 'maps', label: 'Map edits and custom maps', needs: ['commit', 'tuneany'], path: 'data/live/maps.json' },
  { id: 'iconpacks', label: 'Icon packs', needs: ['commit', 'tuneany'], path: 'icons/packs/' },
  { id: 'clips', label: 'Animation clips and their slots', needs: ['commit', 'tuneany'], path: 'data/clips/' },
  { id: 'botbrain', label: 'Learned bots (bot brain)', owner: true, needs: [], path: 'data/botbrain.json' },
];
const json = (v) => Buffer.from(JSON.stringify(v, null, 1) + '\n', 'utf8');

/** The files for the wanted kinds: [{ path, data: Buffer, kind }]. `s` is the live state: { spellTune, numsTune, rulesTune, mapEdits, customMaps, mapOff, hud, packs (async all()), brainText }. */
export async function buildFiles(kinds, s) {
  const out = [];
  for (const k of kinds) {
    if (k === 'tuning') out.push({ kind: k, path: 'data/live/tuning.json', data: json({ spells: s.spellTune || {}, nums: s.numsTune || {} }) });
    else if (k === 'rules') out.push({ kind: k, path: 'data/live/rules.json', data: json(s.rulesTune || {}) });
    else if (k === 'hud') out.push({ kind: k, path: 'data/live/hud.json', data: json(s.hud || null) });
    else if (k === 'maps') {
      out.push({ kind: k, path: 'data/live/maps.json', data: json({ edits: s.mapEdits || {}, off: s.mapOff || {} }) });
      for (const [id, def] of Object.entries(s.customMaps || {})) out.push({ kind: k, path: `data/maps/${id}.json`, data: json(def) });
    } else if (k === 'iconpacks') {
      const icons = await s.packs();
      const byPack = new Map();
      for (const i of icons) { if (!byPack.has(i.pack)) byPack.set(i.pack, { name: i.packName, icons: [] }); byPack.get(i.pack).icons.push(i); out.push({ kind: k, path: `icons/packs/${i.pack}/${i.slug}.webp`, data: i.data }); }
      for (const [id, p] of byPack) out.push({ kind: k, path: `icons/packs/${id}/pack.json`, data: json({ id, name: p.name, icons: p.icons.map((i) => ({ slug: i.slug, name: i.name })) }) });
      const used = {};
      for (const [id, o] of Object.entries(s.spellTune || {})) if (o && typeof o.icon === 'string' && o.icon.startsWith('/uploads/pack/')) used[id] = o.icon;
      out.push({ kind: k, path: 'data/live/skillicons.json', data: json(used) });
    } else if (k === 'clips') {
      for (const c of (s.clipFiles ? await s.clipFiles() : [])) if (c.text) out.push({ kind: k, path: `data/clips/${c.id}.json`, data: Buffer.from(c.text, 'utf8') });
      out.push({ kind: k, path: 'data/live/clips.json', data: json({ items: s.clipItems || [], slots: s.clipSlots || {} }) });
    } else if (k === 'botbrain') out.push({ kind: k, path: 'data/botbrain.json', data: Buffer.from(String(s.brainText || '{}'), 'utf8') });
  }
  return out;
}
