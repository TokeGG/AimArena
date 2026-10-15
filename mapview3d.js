// The map editor's 3D view. It draws the map with the REAL game renderer (world.js buildWorld, with the map's own theme and
// arena style), so what the editor shows is what players get. Three cameras: top-down, 3D (orbit / pan / zoom toward the mouse,
// like MMO Arena's map view) and a first-person walk-through at eye height from a chosen spawn. The piece picked in the 2D editor
// is outlined here, and the view rebuilds a moment after every edit.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MAPS, registerCustomMap, hideCustomMap, cleanWallPiece } from '/sim.js';
import { buildWorld } from '/world.js';

const PREVIEW_ID = 'c_prevw0'; // a hidden custom map the preview is registered under (buildWorld reads maps by id)
const EYE = 1.6, RADIUS = 0.4, WALK = 6;
const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

/**
 * `getDef()` returns the map being edited: { from, name, walls: [{minX,maxX,minZ,maxZ,h,y0,ramp,kind}], spawns, ffaSpawns, ffa, size }.
 * Returns { el, refresh(), setSelection(walls[]), setMode(m), dispose() }; `el` holds the mode buttons and the canvas.
 */
export function mapView3D(getDef, opts = {}) {
  const root = el('div', 'dview3');
  const bar = el('div', 'dmapbar');
  const modes = [['top', 'Top-down'], ['orbit', '3D'], ['walk', 'Walk (eye height)']];
  const btn = {};
  for (const [id, label] of modes) { const b = el('button', '', label); btn[id] = b; bar.appendChild(b); }
  const spawnSel = document.createElement('select'); spawnSel.title = 'Where the walk-through starts'; spawnSel.style.display = 'none'; bar.appendChild(spawnSel);
  // a map with a real model (Dust 2) draws that model; its pieces (what the game collides with) are what you edit, so the model can be hidden
  let showModel = true; try { showModel = localStorage.getItem('aimarena.editShowModel') !== '0'; } catch { /* private window */ }
  const modelBtn = el('button', '', ''); modelBtn.style.display = 'none';
  const setModelBtn = () => { modelBtn.textContent = showModel ? 'Real model: shown' : 'Real model: hidden'; modelBtn.title = showModel ? 'Hide the real model to see the pieces the game collides with' : 'Show the real model again'; modelBtn.classList.toggle('on', showModel); };
  setModelBtn(); bar.appendChild(modelBtn);
  // gates: replay the opening (the round clock runs from 0 and the gates open at their own times)
  const gateBtn = el('button', '', 'Play gates'); gateBtn.title = 'Show the gates opening, as at the start of a round'; bar.appendChild(gateBtn);
  let gateAnim = null; // start time of the preview
  gateBtn.onclick = () => { gateAnim = performance.now(); };
  const hint = el('span', 'dim dview3hint'); bar.appendChild(hint);
  const canvas = el('canvas'); canvas.tabIndex = 0;
  canvas.style.cssText = `position:static;inset:auto;display:block;width:100%;height:${opts.height || 440}px;border:1px solid #3d3352;border-radius:8px;background:#0f0d16;touch-action:none;outline:none`;
  root.append(bar, canvas);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.08, 600); camera.rotation.order = 'YXZ';
  scene.add(camera);
  const overlay = new THREE.Group(); scene.add(overlay);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.zoomToCursor = true; controls.screenSpacePanning = true;
  let world = null, mode = 'orbit', dirty = true, lastBuild = 0, dead = false, seen = false, sig = '', selection = [], def = null, SZ = 30;
  const walk = { x: 0, z: 0, yaw: 0, pitch: 0, y: 0, keys: new Set(), look: null };

  const wallsOf = (d) => (d.walls || []).map((w) => cleanWallPiece(w, 200).wall).filter(Boolean);
  const rebuild = () => {
    dirty = false; lastBuild = performance.now();
    def = getDef(); if (!def || !MAPS[def.from]) return;
    SZ = def.imp ? def.size : MAPS[def.from].size;
    const hasModel = def.imp ? !!def.model : !!MAPS[def.from].visual;
    modelBtn.style.display = hasModel ? '' : 'none';
    registerCustomMap({ id: PREVIEW_ID, name: def.name || 'Preview', from: def.from, walls: wallsOf(def), spawns: def.spawns, ffaSpawns: def.ffaSpawns, style: def.style, colors: def.colors, env: def.env, ...(def.imp ? { imp: true, size: def.size, ffa: !!def.ffa, spawns2: def.spawns2, model: def.model, cap: def.cap, ...(showModel ? {} : { visual: false }) } : {}), ...(!def.imp && hasModel ? (showModel ? { rev: MAPS[def.from].visual.rev } : { visual: false }) : {}) }); hideCustomMap(PREVIEW_ID);
    if (world) world.dispose();
    world = buildWorld(scene, PREVIEW_ID); world.setQuality(renderer, 'high');
    // keep the world first and the camera / overlay in the scene root (buildWorld adds its own group)
    drawOverlay(); fillSpawns();
    if (!seen) { seen = true; setMode(mode, true); }
  };
  const fillSpawns = () => {
    const list = def.ffa ? def.ffaSpawns || [] : [...(def.spawns || []).map((s, i) => ({ ...s, label: `Blue spawn ${i + 1}` })), ...(def.spawns2 || (def.spawns || []).map((s) => ({ x: -s.x, z: -s.z, yaw: (s.yaw || 0) + Math.PI }))).map((s, i) => ({ ...s, label: `Red spawn ${i + 1}` }))];
    const keep = spawnSel.value, want = list.map((s, i) => s.label || `Spawn ${i + 1}`);
    if (spawnSel.dataset.sig === want.join('|')) { spawnSel._list = list; return; }
    spawnSel.dataset.sig = want.join('|'); spawnSel._list = list; spawnSel.innerHTML = '';
    want.forEach((t, i) => { const o = document.createElement('option'); o.value = i; o.textContent = `Eye at: ${t}`; spawnSel.appendChild(o); });
    if (keep && Number(keep) < list.length) spawnSel.value = keep;
  };
  /** Selection outline, spawn posts. These are cheap, so they are redrawn on their own without rebuilding the world. */
  function drawOverlay() {
    for (const c of [...overlay.children]) { overlay.remove(c); c.geometry?.dispose(); c.material?.dispose(); }
    if (!def) return;
    const post = (x, z, col) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 2.2, 8), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.8 })); m.position.set(x, 1.1, z); overlay.add(m); };
    if (mode !== 'walk') {
      if (def.ffa) for (const s of def.ffaSpawns || []) post(s.x, s.z, 0x5be08d);
      else for (const s of def.spawns || []) { post(s.x, s.z, 0x3b82ff); if (!def.spawns2) post(-s.x, -s.z, 0xff5436); }
      if (!def.ffa) for (const s of def.spawns2 || []) post(s.x, s.z, 0xff5436);
    }
    for (const w of selection) {
      const lo = w.ramp ? 0 : w.y0 || 0, sx = w.maxX - w.minX, sz = w.maxZ - w.minZ, sy = Math.max(0.05, w.h - lo);
      const g = new THREE.BoxGeometry(sx + 0.12, sy + 0.12, sz + 0.12);
      const fill = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.22, depthWrite: false }));
      const line = new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: 0xffe27a, depthTest: false, transparent: true }));
      for (const m of [fill, line]) { m.position.set((w.minX + w.maxX) / 2, lo + sy / 2, (w.minZ + w.maxZ) / 2); m.renderOrder = 999; overlay.add(m); }
    }
  }

  // ---- cameras
  const setHint = () => {
    hint.textContent = mode === 'top' ? 'Drag to slide, wheel zooms toward the mouse.' : mode === 'orbit' ? 'Drag to turn, right drag to slide, wheel zooms toward the mouse.' : 'Click the view, then W A S D to walk, drag to look, Shift runs.';
  };
  function setMode(m, silent) {
    mode = m; for (const [id] of modes) btn[id].classList.toggle('on', id === m);
    spawnSel.style.display = m === 'walk' ? '' : 'none';
    controls.enabled = m !== 'walk';
    controls.enableRotate = m === 'orbit';
    controls.mouseButtons = { LEFT: m === 'orbit' ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    controls.minPolarAngle = 0; controls.maxPolarAngle = m === 'orbit' ? Math.PI / 2 - 0.03 : 0.0001;
    controls.minDistance = 2; controls.maxDistance = SZ * 6;
    camera.rotation.set(0, 0, 0); camera.up.set(0, 1, 0);
    if (m === 'top') { camera.fov = 40; camera.position.set(0, (SZ * 1.05) / Math.tan((20 * Math.PI) / 180), 0.001); controls.target.set(0, 0, 0); }
    else if (m === 'orbit') { camera.fov = 50; camera.position.set(SZ * 0.9, SZ * 0.95, SZ * 1.25); controls.target.set(0, 0, 0); }
    else { camera.fov = 75; const s = (spawnSel._list || [])[Number(spawnSel.value) || 0] || { x: 0, z: 0, yaw: 0 }; Object.assign(walk, { x: s.x, z: s.z, yaw: s.yaw || 0, pitch: 0, y: 0 }); applyWalk(); }
    camera.updateProjectionMatrix(); if (m !== 'walk') controls.update(); setHint();
    if (!silent) drawOverlay();
  }
  for (const [id] of modes) btn[id].onclick = () => setMode(id);
  modelBtn.onclick = () => { showModel = !showModel; try { localStorage.setItem('aimarena.editShowModel', showModel ? '1' : '0'); } catch { /* private window */ } setModelBtn(); dirty = true; lastBuild = 0; };
  spawnSel.onchange = () => setMode('walk');

  // walking: simple collision against the walls at body height; ramps lift the eye
  const solid = (w) => !(w.y0 && !w.ramp && w.y0 >= EYE + 0.3) && !w.ramp && w.h > 0.5;
  const groundAt = (x, z) => { let y = 0; for (const w of def.walls || []) if (w.ramp && x >= w.minX && x <= w.maxX && z >= w.minZ && z <= w.maxZ) { y = Math.max(y, rampTop(w, x, z)); } return y; };
  const rampTop = (w, x, z) => {
    const lo = w.y0 || 0, a = w.ramp === 'px' ? (x - w.minX) / (w.maxX - w.minX) : w.ramp === 'nx' ? (w.maxX - x) / (w.maxX - w.minX) : w.ramp === 'pz' ? (z - w.minZ) / (w.maxZ - w.minZ) : (w.maxZ - z) / (w.maxZ - w.minZ);
    return lo + (w.h - lo) * Math.max(0, Math.min(1, a));
  };
  const blocked = (x, z) => {
    if (Math.abs(x) > SZ - RADIUS || Math.abs(z) > SZ - RADIUS) return true;
    for (const w of def.walls || []) if (solid(w) && x > w.minX - RADIUS && x < w.maxX + RADIUS && z > w.minZ - RADIUS && z < w.maxZ + RADIUS) return true;
    return false;
  };
  function applyWalk() { camera.position.set(walk.x, walk.y + EYE, walk.z); camera.rotation.set(walk.pitch, walk.yaw, 0, 'YXZ'); }
  canvas.addEventListener('pointerdown', (e) => { canvas.focus(); if (mode === 'walk') { walk.look = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); } });
  canvas.addEventListener('pointermove', (e) => { if (mode !== 'walk' || !walk.look) return; walk.yaw -= (e.clientX - walk.look[0]) * 0.005; walk.pitch = Math.max(-1.4, Math.min(1.4, walk.pitch - (e.clientY - walk.look[1]) * 0.005)); walk.look = [e.clientX, e.clientY]; applyWalk(); });
  canvas.addEventListener('pointerup', () => { walk.look = null; });
  const WALKKEYS = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r' };
  canvas.addEventListener('keydown', (e) => { if (mode === 'walk' && (WALKKEYS[e.code] || e.key === 'Shift')) { walk.keys.add(WALKKEYS[e.code] || 'shift'); e.preventDefault(); e.stopPropagation(); } });
  canvas.addEventListener('keyup', (e) => { walk.keys.delete(WALKKEYS[e.code] || 'shift'); });
  canvas.addEventListener('blur', () => walk.keys.clear());

  // ---- size and loop
  const fit = () => { const w = Math.max(200, canvas.clientWidth), h = Math.max(200, canvas.clientHeight); if (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio())) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); } };
  let prev = performance.now();
  const loop = (now) => {
    if (dead) return;
    if (!canvas.isConnected) { if (api.attached) { api.dispose(); return; } api.raf = requestAnimationFrame(loop); return; }
    api.raf = requestAnimationFrame(loop); api.attached = true;
    fit();
    if (dirty && (!world || now - lastBuild > 300)) rebuild();
    const dt = Math.min(0.1, (now - prev) / 1000); prev = now;
    if (mode === 'walk' && def && walk.keys.size) {
      const sp = WALK * (walk.keys.has('shift') ? 1.8 : 1) * dt, fx = -Math.sin(walk.yaw), fz = -Math.cos(walk.yaw);
      let mx = 0, mz = 0;
      if (walk.keys.has('f')) { mx += fx; mz += fz; } if (walk.keys.has('b')) { mx -= fx; mz -= fz; }
      if (walk.keys.has('l')) { mx += fz; mz -= fx; } if (walk.keys.has('r')) { mx -= fz; mz += fx; }
      const nx = walk.x + mx * sp, nz = walk.z + mz * sp;
      if (!blocked(nx, walk.z)) walk.x = nx; if (!blocked(walk.x, nz)) walk.z = nz;
      walk.y = groundAt(walk.x, walk.z); applyWalk();
    }
    if (mode !== 'walk') controls.update();
    if (world) {
      world.update(now, camera);
      if (world.setGate) {
        let gt = -1;
        if (gateAnim !== null) { gt = (now - gateAnim) / 1000 - 0.6; if (gt > 24) { gateAnim = null; gt = -1; } }
        world.setGate(gt);
      }
    }
    renderer.render(scene, camera);
  };
  const api = {
    el: root, canvas, attached: false,
    /** The map changed: rebuild soon (a moment after the last edit). */
    refresh() { const s = JSON.stringify(getDef()); if (s === sig) return; sig = s; dirty = true; },
    setSelection(walls) { selection = walls || []; drawOverlay(); },
    setMode,
    playGates() { gateAnim = performance.now(); },
    dispose() { dead = true; cancelAnimationFrame(api.raf); try { if (world) world.dispose(); controls.dispose(); renderer.dispose(); } catch { /* gone */ } },
  };
  api.raf = requestAnimationFrame(loop);
  api.refresh();
  return api;
}
