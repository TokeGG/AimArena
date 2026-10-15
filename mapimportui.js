// The map importer's page in the map editor: drop a .glb model, set scale / orientation / arena size, analyse it, build the map, look at it in the
// 3D editor (collision pieces can be switched on), read the mismatch report and save it as a custom map. The heavy work runs in a Web Worker
// (mapconv-worker.js); the textures are re-encoded to webp here with a canvas (the server has no image library), then everything is uploaded
// and the server checks it all again (mapstore.js).
import { MAPS, CUSTOM_STYLES, PREVIEW_MODEL_URL } from '/maps.js';
import { PAK_LIMITS } from '/mappak.js';
import { mapView3D } from '/mapview3d.js';
import { preloadArenaModel } from '/arenamodel.js';

const $el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const MB = (n) => `${(n / 1e6).toFixed(1)} MB`;
const toB64 = (u8) => new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1] || ''); fr.onerror = no; fr.readAsDataURL(new Blob([u8])); });
export const IMPORT_MAX_FILE = 80_000_000; // the model file you drop in (it never leaves the browser)

/** Talk to the engine: a Web Worker, or the same code in the page when workers are not there. */
function engine() {
  let w = null, local = null, next = 1; const waits = new Map();
  try {
    w = new Worker('/mapconv-worker.js', { type: 'module' });
    w.onmessage = (e) => { const m = e.data, h = waits.get(m.id); if (!h) return; if (m.progress !== undefined) h.on(m.progress, m.text); else { waits.delete(m.id); if (m.error) h.no(new Error(m.error)); else h.ok(m.done); } };
    w.onerror = () => { for (const h of waits.values()) h.no(new Error('The importer stopped.')); waits.clear(); };
  } catch { w = null; }
  const run = (msg, on = () => {}) => {
    if (w) return new Promise((ok, no) => { const id = next++; waits.set(id, { ok, no, on }); w.postMessage({ id, ...msg }); });
    return import('/mapconv-worker.js').then((m) => { local = local || m.newState(); return new Promise((ok, no) => setTimeout(() => { try { ok(m.handle(local, msg, on)); } catch (e) { no(e); } }, 20)); });
  };
  return { run, stop() { if (w) w.terminate(); } };
}

/** Re-encode a picture to webp (or jpeg where the browser cannot) no bigger than `max` pixels a side. */
async function reencode(bytes, mime, max, quality = 0.85) {
  const bmp = await createImageBitmap(new Blob([bytes], { type: mime }));
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  cv.getContext('2d').drawImage(bmp, 0, 0, w, h); bmp.close && bmp.close();
  let blob = await new Promise((ok) => cv.toBlob(ok, 'image/webp', quality));
  if (!blob || blob.type !== 'image/webp') blob = await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', quality));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: blob.type };
}

export function importWizard({ detail, api, say, file, onSaved }) {
  detail.innerHTML = '';
  const eng = engine();
  const S = { file: null, load: null, an: null, res: null, pak: null, mats: {}, busy: false, view: null, credit: '' };
  const head = $el('div', 'dhead'); head.appendChild($el('div', 'dtitle', 'Import a map model (.glb)')); detail.appendChild(head);
  detail.appendChild($el('div', 'dsummary', 'Drop a 3D model of a map. The game works out where the floors, ramps, walls, windows and ceilings are, places the spawn points, and shows you what it made. You can then save it as a custom map and edit the pieces like any other. Your model file stays in this browser; only the result is uploaded.'));
  const box = $el('div'); box.id = 'mapimport'; box.style.cssText = 'display:grid;gap:10px;max-width:980px'; detail.appendChild(box);
  const drop = $el('div', 'dbox'); drop.style.cssText = 'border:2px dashed #7a4bb0;border-radius:10px;padding:18px;text-align:center;cursor:pointer';
  drop.textContent = 'Drop a .glb file here, or click to choose one'; drop.id = 'mapimportdrop';
  const fin = document.createElement('input'); fin.type = 'file'; fin.accept = '.glb,model/gltf-binary'; fin.style.display = 'none'; fin.id = 'mapimportfile';
  drop.onclick = () => fin.click(); fin.onchange = () => fin.files[0] && start(fin.files[0]);
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.style.background = '#24193a'; }); drop.addEventListener('dragleave', () => { drop.style.background = ''; });
  drop.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); drop.style.background = ''; const f = [...e.dataTransfer.files].find((x) => /\.glb$/i.test(x.name)); if (f) start(f); else say('Use a .glb file.'); });
  box.append(drop, fin);
  const panel = $el('div'); panel.style.cssText = 'display:grid;gap:10px'; box.appendChild(panel);
  const bar = $el('div'); bar.style.cssText = 'height:10px;background:#1b1626;border-radius:6px;overflow:hidden;display:none'; const fill = $el('div'); fill.style.cssText = 'height:100%;width:0;background:#b58cff'; bar.appendChild(fill);
  const status = $el('div', 'dim'); status.id = 'mapimportstatus'; box.append(bar, status);
  const progress = (f, t) => { bar.style.display = ''; fill.style.width = `${Math.round(f * 100)}%`; status.textContent = t || ''; };
  const idle = (t) => { bar.style.display = 'none'; status.textContent = t || ''; };
  const fail = (e) => { S.busy = false; idle(''); status.textContent = ''; say(String((e && e.message) || e)); const m = $el('div', 'dwarn', String((e && e.message) || e)); m.style.color = '#ff9a85'; panel.prepend(m); setTimeout(() => m.remove(), 15000); setBusy(false); };

  // ---- settings
  const F = {}; // the form fields
  const num = (label, key, val, min, max, step, hint) => { const i = $el('input'); i.type = 'number'; i.min = min; i.max = max; i.step = step; i.value = val; i.id = `mi_${key}`; i.style.width = '90px'; F[key] = i; return row(label, i, hint); };
  const sel = (label, key, opts, val, hint) => { const s = document.createElement('select'); s.id = `mi_${key}`; for (const [v, l] of opts) { const o = document.createElement('option'); o.value = v; o.textContent = l; s.appendChild(o); } s.value = val; F[key] = s; return row(label, s, hint); };
  const chk = (label, key, val, hint) => { const c = document.createElement('input'); c.type = 'checkbox'; c.checked = val; c.id = `mi_${key}`; F[key] = c; return row(label, c, hint); };
  const txt = (label, key, val, ph, w = 300, max = 300) => { const i = $el('input'); i.type = 'text'; i.value = val; i.placeholder = ph || ''; i.maxLength = max; i.id = `mi_${key}`; i.style.width = `${w}px`; F[key] = i; return row(label, i, ''); };
  const row = (label, input, hint) => { const r = $el('label'); r.style.cssText = 'display:grid;grid-template-columns:170px auto;gap:8px;align-items:center'; r.append($el('span', '', label), (() => { const d = $el('span'); d.append(input); if (hint) d.append(' ', $el('small', 'dim', hint)); return d; })()); return r; };
  const setBusy = (b) => { S.busy = b; for (const x of box.querySelectorAll('button')) if (x.dataset.act) x.disabled = b; };
  const btn = (label, act, fn) => { const b = $el('button', 'dgold', label); b.dataset.act = act; b.id = `mi_${act}`; b.onclick = fn; return b; };

  function opts() {
    const o = { up: F.up.value, yaw: Number(F.yaw.value), size: Number(F.size.value), squash: Number(F.squash.value), flip: F.flip.checked, mats: S.mats };
    if (F.scaleMode.value === 'fit') o.fitSize = Number(F.size.value); else o.upm = Number(F.upm.value);
    if (F.ground.value.trim() !== '') o.groundY = Number(F.ground.value);
    return o;
  }
  const convOpts = () => ({ ...opts(), seed: S.seed, ffaCount: Number(F.ffa.value), teams: F.kind.value === 'teams', teamCount: Number(F.teamN.value) });
  const invalidate = () => { S.an = null; S.res = null; S.pak = null; renderResult(); };

  async function start(f) {
    if (S.busy) return;
    if (!/\.glb$/i.test(f.name)) return say('Use a .glb file (binary glTF).');
    if (f.size > IMPORT_MAX_FILE) return say(`That file is ${MB(f.size)}; the importer takes up to ${MB(IMPORT_MAX_FILE)}.`);
    S.file = f; setBusy(true); progress(0.05, `Reading ${f.name}…`);
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      S.load = await eng.run({ cmd: 'load', bytes }, progress);
    } catch (e) { return fail(e); }
    drop.textContent = `${f.name} · ${MB(f.size)} · ${S.load.stats.tris.toLocaleString('en')} triangles. Drop another file to start over.`;
    S.mats = {}; for (const m of S.load.materials) if (/^(sky|skybox)|credit|advert/i.test(m.name)) S.mats[m.index] = 'hide';
    buildForm(); idle('Loaded. Check the settings, then press “Analyse”.'); setBusy(false);
  }

  function buildForm() {
    panel.innerHTML = '';
    const L = S.load;
    const g = $el('div'); g.style.cssText = 'display:grid;gap:8px;background:#14111d;border:1px solid #2c2638;border-radius:8px;padding:10px'; g.id = 'mapimportform';
    g.append(
      txt('Map name', 'name', f2name(S.file.name), 'Map name', 220, 28),
      txt('Credit (author, licence)', 'credit', '', 'e.g. “de_dust2 by vrchris, CC-BY 4.0”', 420, 300),
      sel('Up direction', 'up', [['auto', `Automatic (${L.guessUp})`], ['y', 'Y is up'], ['-y', 'Y is down'], ['z', 'Z is up'], ['-z', 'Z is down']], 'auto', 'if the map comes out lying down or upside down'),
      sel('Turn', 'yaw', [[0, 'No turn'], [90, '90°'], [180, '180°'], [270, '270°']], 0, 'turn the map around the vertical axis'),
      sel('Scale', 'scaleMode', [['fit', 'Fit to the arena size'], ['upm', 'Model units per metre']], 'fit', ''),
      num('Arena size', 'size', 40, 16, 100, 1, 'half-width in metres: the arena is twice this across (16 to 100)'),
      num('Units per metre', 'upm', 1, 0.0001, 100000, 'any', 'only with “Model units per metre”'),
      num('Flatten height', 'squash', 1, 0.4, 1, 0.01, 'squash the map vertically (1 = off) so stair steps stay under 0.45 m'),
      txt('Ground height', 'ground', '', 'automatic', 90, 10),
      chk('Faces are inside out', 'flip', false, 'tick if the walls are see-through from inside'),
      sel('Game type', 'kind', [['ffa', 'Free-for-all'], ['teams', 'Teams (2 bases out of sight of each other)']], 'ffa', ''),
      num('Free-for-all spawns', 'ffa', 16, 2, 40, 1, ''),
      num('Spawns per team', 'teamN', 3, 1, 8, 1, ''),
      sel('Sky and lights', 'from', Object.keys(MAPS).filter((id) => !MAPS[id].custom && !MAPS[id].range).map((id) => [id, MAPS[id].name]), 'dust2', 'the built-in map whose sky and lights this map uses'),
      sel('Texture style', 'style', [['', 'Same as the sky map'], ...CUSTOM_STYLES.map((x) => [x, x])], '', 'the look of any pieces drawn plain'),
      sel('Texture size', 'tex', [[1024, 'Up to 1024 px'], [512, 'Up to 512 px'], [256, 'Up to 256 px'], [0, 'No textures (plain colours)']], 1024, 'smaller pictures make a smaller upload'),
    );
    F.upm.value = 1; F.upm.parentElement.parentElement.style.display = 'none'; F.scaleMode.onchange = () => { F.upm.parentElement.parentElement.style.display = F.scaleMode.value === 'upm' ? '' : 'none'; invalidate(); };
    F.kind.onchange = () => { F.ffa.closest('label').style.display = F.kind.value === 'ffa' ? '' : 'none'; F.teamN.closest('label').style.display = F.kind.value === 'teams' ? '' : 'none'; };
    F.kind.onchange();
    for (const k of ['up', 'yaw', 'size', 'upm', 'squash', 'ground', 'flip']) F[k].addEventListener('change', invalidate);
    panel.appendChild(g);
    // materials: which parts are solid, which are only drawn, which are left out
    const det = document.createElement('details'); det.id = 'mapimportmats'; det.appendChild($el('summary', '', `Materials (${L.materials.filter((m) => m.used).length}): solid, scenery without collision, or left out`));
    for (const m of L.materials.filter((x) => x.used)) {
      const r = $el('label'); r.style.cssText = 'display:flex;gap:8px;align-items:center;margin:2px 0';
      const s = document.createElement('select'); for (const [v, l] of [['solid', 'Solid'], ['decor', 'Scenery (no collision)'], ['hide', 'Left out']]) { const o = document.createElement('option'); o.value = v; o.textContent = l; s.appendChild(o); }
      s.value = S.mats[m.index] || 'solid'; s.onchange = () => { if (s.value === 'solid') delete S.mats[m.index]; else S.mats[m.index] = s.value; invalidate(); };
      r.append(s, $el('span', '', `${m.name || 'material ' + m.index} `), $el('small', 'dim', `${m.tris.toLocaleString('en')} triangles${m.w ? `, ${m.w}×${m.h} picture` : ''}`)); det.appendChild(r);
    }
    panel.appendChild(det);
    const acts = $el('div', 'dacts'); acts.append(btn('1. Analyse the model', 'analyse', doAnalyse)); panel.appendChild(acts);
    S.out = $el('div'); S.out.id = 'mapimportout'; S.out.style.cssText = 'display:grid;gap:10px'; panel.appendChild(S.out);
  }
  const f2name = (n) => n.replace(/\.glb$/i, '').replace(/[_-]+/g, ' ').replace(/[^\w .,'()+-]/g, '').trim().slice(0, 28) || 'Imported map';

  async function doAnalyse() {
    setBusy(true); S.seed = undefined; S.res = null; S.pak = null; renderResult();
    try { S.an = await eng.run({ cmd: 'analyse', opts: opts() }, progress); } catch (e) { return fail(e); }
    idle(`Analysed on ${S.an.grid.cell} m cells.`); setBusy(false); renderAnalysis();
  }

  function drawMini(cv, mini, seed, size, floorMini) {
    const n = mini.n, g = cv.getContext('2d'), k = cv.width / n; g.fillStyle = '#10131a'; g.fillRect(0, 0, cv.width, cv.height);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const v = mini.data[j * n + i]; if (v) { g.fillStyle = floorMini && floorMini.data[j * n + i] ? '#5be08d' : '#6a6f86'; g.fillRect(i * k, j * k, k + 0.5, k + 0.5); } }
    const X = (x) => ((x + size) / (2 * size)) * cv.width;
    if (seed) { g.strokeStyle = '#ffd24a'; g.lineWidth = 2; g.beginPath(); g.arc(X(seed.x), X(seed.z), 7, 0, 7); g.stroke(); }
    return X;
  }
  function renderAnalysis() {
    const A = S.an; S.out.innerHTML = '';
    const info = $el('div'); info.id = 'mapimportinfo';
    info.textContent = `Up is ${A.up}; ${A.upm.toFixed(4)} model units per metre; the model is ${A.extent.x.toFixed(0)} × ${A.extent.z.toFixed(0)} m wide and ${A.extent.y.toFixed(1)} m high in the arena.${A.outside > 0.01 ? ` ${(A.outside * 100).toFixed(0)}% of it lies outside the arena.` : ''}`;
    S.out.appendChild(info);
    if (A.risers && A.risers.squash < 1) { const h = $el('div', 'dwarn', `The stairs have steps of about ${A.risers.riser} m, more than the 0.45 m a player steps up. Set “Flatten height” to ${A.risers.squash} and analyse again.`); h.id = 'mapimportriser'; S.out.appendChild(h); }
    if (A.tris < 12) S.out.appendChild($el('div', 'dwarn', 'The model has very few surfaces.'));
    const pick = $el('div'); pick.appendChild($el('div', 'dim', 'The grey spots are floor a player could stand on. Click the map to choose where players can walk from (the start point); everything connected to it becomes the playable inside of the map.'));
    const cv = document.createElement('canvas'); cv.width = cv.height = 320; cv.id = 'mapimportmini'; cv.style.cssText = 'position:static;inset:auto;display:block;width:320px;height:320px;border:1px solid #3d3352;border-radius:8px;cursor:crosshair;margin-top:6px';
    const redraw = () => drawMini(cv, A.mini, S.seed || (A.regions[0] && { x: A.regions[0].x, z: A.regions[0].z }), A.size, S.res && S.res.floorMini);
    cv.onclick = (e) => { const r = cv.getBoundingClientRect(); S.seed = { x: ((e.clientX - r.left) / r.width) * 2 * A.size - A.size, z: ((e.clientY - r.top) / r.height) * 2 * A.size - A.size }; S.res = null; S.pak = null; redraw(); renderResult(); };
    redraw(); pick.appendChild(cv); S.out.appendChild(pick);
    S.redraw = redraw;
    const acts = $el('div', 'dacts'); acts.append(btn('2. Build the map', 'convert', doConvert)); S.out.appendChild(acts);
    S.res$ = $el('div'); S.res$.id = 'mapimportresult'; S.res$.style.cssText = 'display:grid;gap:10px'; S.out.appendChild(S.res$);
  }

  async function doConvert() {
    setBusy(true); S.pak = null;
    try {
      S.res = await eng.run({ cmd: 'convert', opts: convOpts() }, (f, t) => progress(f * 0.7, t));
      // textures: re-encode here
      const maxPx = Number(F.tex.value), images = [];
      if (maxPx > 0) {
        const used = S.load.materials.filter((m) => m.used && m.image >= 0 && S.mats[m.index] !== 'hide');
        for (let i = 0; i < used.length; i++) {
          progress(0.7 + 0.25 * (i / used.length), `Textures ${i + 1} of ${used.length}`);
          const im = await eng.run({ cmd: 'image', mat: used[i].index });
          if (im.none) continue;
          try { const e = await reencode(im.bytes, im.mime, maxPx); images.push({ mat: used[i].index, ...e }); } catch { /* that picture stays a plain colour */ }
        }
      }
      progress(0.96, 'Building the arena model');
      S.pak = await eng.run({ cmd: 'pak', images, credit: F.credit.value, opts: opts() });
      S.imgBytes = images.reduce((a, i) => a + i.bytes.length, 0);
    } catch (e) { return fail(e); }
    idle('Built.'); setBusy(false); renderAnalysis0();
  }
  const renderAnalysis0 = () => { S.redraw && S.redraw(); renderResult(); };

  const kindName = (k) => ({ floors: 'floors', ramps: 'sloped', flats: 'flat', decks: 'bridges', ceilings: 'ceilings', solids: 'solid blocks', sills: 'window sills', lintels: 'lintels' }[k] || k);
  function renderResult() {
    if (!S.res$) return;
    S.res$.innerHTML = ''; if (S.view) { S.view.dispose(); S.view = null; }
    const R = S.res; if (!R || !S.pak) return;
    const rep = R.report, bad = (v, lim) => (v > lim ? '#ff9a85' : '#8be28b');
    const r = $el('div'); r.id = 'mapimportreport'; r.style.cssText = 'background:#14111d;border:1px solid #2c2638;border-radius:8px;padding:10px;font-size:13px;line-height:1.6';
    const line = (t, c) => { const d = $el('div', '', t); if (c) d.style.color = c; r.appendChild(d); };
    line(`${R.pieces.length} pieces (${Object.entries(R.stats).filter(([k, v]) => v && ['floors', 'ramps', 'flats', 'decks', 'ceilings', 'solids', 'sills', 'lintels'].includes(k)).map(([k, v]) => `${v} ${kindName(k)}`).join(', ')}) on ${R.grid.cell} m cells; ${R.spawns.ffa.length} free-for-all spawns${R.spawns.team0.length ? `, ${R.spawns.team0.length} + ${R.spawns.team1.length} team spawns (${R.spawns.hidden ? 'out of sight of each other' : 'they can see each other'})` : ''}.`);
    line(`Arena model: ${MB(S.pak.bytes)} of ${MB(PAK_LIMITS.bytes)} allowed (${S.pak.tris.toLocaleString('en')} triangles, textures ${MB(S.imgBytes || 0)}).`, S.pak.bytes > PAK_LIMITS.bytes ? '#ff9a85' : undefined);
    if (rep) {
      line(`Check against the model: ${rep.verdict.toUpperCase()}`, rep.verdict === 'good' ? '#8be28b' : rep.verdict === 'fair' ? '#ffd24a' : '#ff9a85');
      line(`Floors: ${rep.floor.within25.toFixed(1)}% of floor spots are within 0.25 m of the model (worst ${rep.floor.worst.toFixed(2)} m); ${rep.floor.over45.toFixed(2)}% are off by more than a step.`, bad(rep.floor.over45, 0.5));
      line(`Walking: ${rep.walk.stuck} of ${rep.walk.pairs} neighbouring floor spots are blocked in the game that the model lets you walk (${rep.walk.pct.toFixed(2)}%).`, bad(rep.walk.pct, 1.5));
      line(`Walls: ${rep.surface.seeThrough.toFixed(2)}% of wall points have nothing solid behind them, ${rep.surface.invisible.toFixed(2)}% have an invisible wall in front.`, bad(Math.max(rep.surface.seeThrough, rep.surface.invisible), 2.5));
      line(`Sight: ${rep.sight.agree.toFixed(1)}% of ${rep.sight.used} random lines between standing eyes agree (${rep.sight.seeThrough.toFixed(2)}% see through the pieces, ${rep.sight.invisible.toFixed(2)}% are blocked by an invisible wall).`, bad(Math.max(rep.sight.seeThrough, rep.sight.invisible), 4));
    }
    for (const w of R.warn) line(w, '#ffd24a');
    S.res$.appendChild(r);
    // preview in the 3D editor view; the model/pieces toggle is its “Real model” button
    preloadArenaModel(PREVIEW_MODEL_URL, S.pak.glb.buffer.slice(S.pak.glb.byteOffset, S.pak.glb.byteOffset + S.pak.glb.byteLength));
    const team = F.kind.value === 'teams';
    S.view = mapView3D(() => ({ from: F.from.value, name: F.name.value, imp: true, size: R.grid.size, ffa: !team, walls: R.pieces, spawns: team ? R.spawns.team0 : undefined, spawns2: team ? R.spawns.team1 : undefined, ffaSpawns: team ? undefined : R.spawns.ffa, model: PREVIEW_MODEL_URL }), { height: 460 });
    S.res$.appendChild($el('div', 'dim', 'Preview: use “Real model: shown / hidden” to switch between the picture and the collision pieces the game uses.'));
    S.res$.appendChild(S.view.el);
    const acts = $el('div', 'dacts'); acts.append(btn('3. Save as a custom map', 'save', doSave)); S.res$.appendChild(acts);
  }

  async function doSave() {
    if (!S.res || !S.pak) return;
    if (S.pak.bytes > PAK_LIMITS.bytes) return say(`The arena model is ${MB(S.pak.bytes)}; the limit is ${MB(PAK_LIMITS.bytes)}. Choose smaller textures.`);
    setBusy(true); progress(0.3, 'Uploading…');
    try {
      const team = F.kind.value === 'teams', R = S.res;
      const body = { name: F.name.value.trim() || 'Imported map', credit: F.credit.value, size: R.grid.size, ffa: !team, from: F.from.value, ...(F.style.value ? { style: F.style.value } : {}), walls: R.text, pak: await toB64(S.pak.pak), ...(team ? { spawns: R.spawns.team0, spawns2: R.spawns.team1 } : { ffaSpawns: R.spawns.ffa }) };
      const r = await api('/api/admin/mapimport', body);
      if (!r.ok) throw new Error(r.error || 'The server refused the map.');
      eng.stop(); if (S.view) S.view.dispose();
      onSaved(r.map);
    } catch (e) { fail(e); }
  }

  if (file) start(file);
}
