// The two-pane model view of the Models and Animations pages (MMO's ModelWindow): the left pane is the one you edit (boxes, joint dots, arrows),
// the right pane shows the same body as it will look in the game, both playing the same clip. Above them sit the clip buttons (idle, walk, run,
// crouch, crouch walk, jump, landing, shoot, skill ready, death), a playback speed, pause with a frame slider, "show shipped" to compare with the
// original numbers, and the camera buttons (hold to spin, tilt, zoom). Shared by devmodels.js and boxeditor.js.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildRifle } from '/weapon.js';
import { customGun } from '/assets.js';
import { poseKnight } from '/knight.js';
import { phaseRate } from '/rigloco.js';
import { getFx, setFx } from '/rigfx.js';

export const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

const CSS = `
#devp .mw2{border:1px solid #5a4a8a;border-radius:10px;background:#14111d;overflow:hidden;color:#e6e9ef;margin:6px 0 10px}
#devp .mw2-tools{display:flex;flex-wrap:wrap;gap:5px;align-items:center;padding:6px 8px;border-bottom:1px solid #2c2638;background:#181424}
#devp .mw2-tools button.on,#devp .mw2-view button.on{background:#3a2a66;color:#fff;border-color:#7a4bb0}
#devp .mw2-tools select.wide{max-width:230px;min-width:200px}
#devp .mw2-tools select{background:#10131a;color:#e6e9ef;border:1px solid #333b4d;border-radius:6px;padding:3px 5px;max-width:150px}
#devp .mw2-panes{display:grid;grid-template-columns:1fr 1fr;gap:2px;background:#0c0a12}
#devp .mw2-col{display:flex;flex-direction:column;min-width:0;background:#14111d}
#devp .mw2-pane{position:relative;min-width:0;height:400px}
#devp .mw2-pane canvas{position:absolute;left:0;top:0;width:100%;height:100%;display:block;cursor:grab;outline:none;touch-action:none;border:0;border-radius:0;background:#0f0d16}
#devp .mw2-tag{position:absolute;left:8px;top:6px;padding:2px 8px;border-radius:10px;background:rgba(0,0,0,.55);font-size:12px;pointer-events:none;color:#e2c7ff}
#devp .mw2-move{display:flex;flex-direction:column;gap:5px;padding:6px 8px;border-top:1px solid #2c2638;background:#1b1530;min-height:46px}
#devp .mw2-row{display:flex;flex-wrap:wrap;gap:5px;align-items:center}
#devp .mw2-lab{color:#e2c7ff;min-width:54px}
#devp .mw2-hold{min-width:34px;font-size:15px;user-select:none;touch-action:none}
#devp .mw2-hold:active{background:#3a2a66;color:#fff}
#devp .mw2-view{display:flex;flex-wrap:wrap;gap:5px;align-items:center;padding:6px 8px;border-top:1px solid #2c2638;background:#181424}
#devp .mw2-note{padding:4px 10px;color:#a99cc4;font-size:12px;border-top:1px solid #2c2638}
#devp .mw2-frame{width:150px}
#devp .mw2-win{position:fixed;z-index:9500;width:900px;height:640px;min-width:320px;min-height:280px;max-width:96vw;max-height:94vh;display:flex;flex-direction:column;background:#14111d;border:1px solid #5a4a8a;border-radius:10px;box-shadow:0 12px 40px rgba(0,0,0,.6);resize:both;overflow:hidden;color:#e6e9ef}
#devp .mw2-bar{display:flex;align-items:center;gap:8px;padding:6px 10px;background:#241d36;cursor:move;user-select:none;flex:none;touch-action:none}
#devp .mw2-bar b{color:#e2c7ff} #devp .mw2-bar .sp{flex:1}
#devp .mw2-winbody{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:6px;padding:6px}
#devp .mw2-winbody > *{flex:none}
#devp .mw2-win .mw2-pane{height:clamp(220px,46vh,520px)}
@media (max-width:900px){#devp .mw2-panes{grid-template-columns:1fr}}`;
export function injectCss() { if (document.getElementById('mw2css')) return; const s = document.createElement('style'); s.id = 'mw2css'; s.textContent = CSS; document.head.appendChild(s); }

/** A floating window like MMO's model window: drag the bar to move it, pull the corner to resize, ✕ closes it. Its place and size are remembered. `onClose` runs when it is closed. */
export function makeWindow({ title = 'Model view', key = 'models', onClose = null } = {}) {
  injectCss();
  const root = el('div', 'mw2-win'), bar = el('div', 'mw2-bar'), close = el('button', 'dsmall', '✕'), body = el('div', 'mw2-winbody');
  close.title = 'Close the model view'; bar.append(el('b', '', title), el('small', 'dim', 'drag here to move · pull the corner to resize'), el('span', 'sp'), close); root.append(bar, body);
  const K = 'aim.mw2.' + key; let g = null; try { g = JSON.parse(localStorage.getItem(K) || 'null'); } catch { /* none */ }
  const W = innerWidth, H = innerHeight; g = g && Number.isFinite(g.l) ? g : { l: Math.max(10, W - 940), t: 70, w: 900, h: Math.min(820, H - 90) };
  const place = () => { root.style.left = Math.min(Math.max(0, g.l), Math.max(0, innerWidth - 120)) + 'px'; root.style.top = Math.min(Math.max(0, g.t), Math.max(0, innerHeight - 60)) + 'px'; root.style.width = g.w + 'px'; root.style.height = g.h + 'px'; };
  place();
  const save = () => { try { localStorage.setItem(K, JSON.stringify(g)); } catch { /* private window */ } };
  let drag = null;
  bar.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; drag = { x: e.clientX - g.l, y: e.clientY - g.t }; bar.setPointerCapture(e.pointerId); });
  bar.addEventListener('pointermove', (e) => { if (!drag) return; g.l = e.clientX - drag.x; g.t = Math.max(0, e.clientY - drag.y); place(); });
  const end = () => { if (drag) { drag = null; save(); } }; bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end);
  root.addEventListener('pointerdown', () => { root.style.zIndex = String(9500 + (++makeWindow.z || (makeWindow.z = 1))); }, true);
  const ro = new ResizeObserver(() => { const r = root.getBoundingClientRect(); if (r.width > 100 && (Math.abs(r.width - g.w) > 1 || Math.abs(r.height - g.h) > 1)) { g.w = Math.round(r.width); g.h = Math.round(r.height); save(); } }); ro.observe(root);
  const win = { root, body, open: true, close() { if (!win.open) return; win.open = false; ro.disconnect(); root.remove(); onClose && onClose(); }, front() { root.style.zIndex = String(9500 + (++makeWindow.z || (makeWindow.z = 1))); } };
  close.onclick = () => win.close();
  (document.getElementById('devp') || document.body).appendChild(root);
  return win;
}

/** Hold-to-repeat button: `step(k)` runs every 40 ms while the pointer is down (k grows the longer it is held), `done` runs when it is let go. */
export function holdButton(label, tip, step, done) {
  const b = el('button', 'dsmall mw2-hold', label); b.title = tip;
  let timer = 0, t = 0;
  const stop = () => { if (!timer) return; clearInterval(timer); timer = 0; done && done(); };
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); stop(); t = 0; const tick = () => { t += 0.04; step(Math.min(4, 1 + t * 2)); }; tick(); timer = setInterval(tick, 40); addEventListener('pointerup', stop, { once: true }); addEventListener('pointercancel', stop, { once: true }); });
  return b;
}

/** A small 3D stage with orbit controls (drag to turn, wheel to zoom). */
export class Stage {
  constructor(size = 360, height = size) {
    injectCss();
    this.canvas = el('canvas', 'dstage'); this.canvas.style.cssText = `position:static;inset:auto;width:${size}px;height:${height}px;max-width:100%;border-radius:8px;border:1px solid #3d3352;background:#0f0d16;touch-action:none;cursor:grab`;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); this.renderer.setSize(size, height, false); this.renderer.setClearColor(0x0f0d16);
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xdfe6ff, 0x4a4050, 1.8));
    const sun = new THREE.DirectionalLight(0xffffff, 2); sun.position.set(2, 4, 3); this.scene.add(sun);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(1.6, 40), new THREE.MeshBasicMaterial({ color: 0x2a2238 })); floor.rotation.x = -Math.PI / 2; floor.position.y = -0.002; this.scene.add(floor);
    this.scene.add(new THREE.GridHelper(3.2, 16, 0x4b3f66, 0x2a2238));
    this.camera = new THREE.PerspectiveCamera(40, size / height, 0.05, 50); this.camera.position.set(2.4, 1.6, 3.4);
    this.controls = new OrbitControls(this.camera, this.canvas); this.controls.target.set(0, 0.9, 0); this.controls.enableDamping = true; this.controls.autoRotate = true; this.controls.autoRotateSpeed = 1.2; this.controls.enableZoom = false; // the wheel zooms toward the mouse (below)
    this.home = null; this.addRuler(); this.wireZoom();
    this.controls.addEventListener('start', () => { this.controls.autoRotate = false; });
    this.obj = null; this.tick = null; this.dead = false;
    const loop = (now) => { if (this.dead || !this.canvas.isConnected) { this.dispose(); return; } this.controls.update(); if (this.tick) this.tick(now / 1000); this.renderer.render(this.scene, this.camera); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }
  /** Fit the drawing to a new size in CSS pixels. */
  resize(w, h) { if (!w || !h) return; this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  show(obj, target = [0, 0.9, 0], dist = [2.4, 1.6, 3.4], keepCamera = false) {
    if (this.obj) this.scene.remove(this.obj); this.obj = obj; if (obj) this.scene.add(obj);
    if (!keepCamera || !this.home) { this.home = { target, dist }; }
    if (!keepCamera) { this.controls.target.set(...target); this.camera.position.set(...dist); }
  }
  /** Back to the starting view (double-click). */
  resetCamera() { if (!this.home) return; this.controls.target.set(...this.home.target); this.camera.position.set(...this.home.dist); this.controls.update(); }
  /** Wheel zoom that moves toward the point under the mouse, double-click resets the view. */
  wireZoom() {
    const cv = this.canvas;
    cv.addEventListener('wheel', (e) => {
      e.preventDefault(); this.controls.autoRotate = false;
      // one notch = one gentle step, however many pixels the mouse or trackpad reports (fast gestures used to fire dozens of big steps)
      const raw = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 300 : e.deltaY;
      const step = Math.max(-45, Math.min(45, raw)); // up to ~7% of the distance per event
      const now = performance.now(); if (now - (this.lastWheel || 0) < 16) return; this.lastWheel = now; // at most one step per frame
      const r = cv.getBoundingClientRect(), cam = this.camera, tg = this.controls.target;
      const dist = cam.position.distanceTo(tg), f = Math.exp(step * 0.0016);
      const nd = Math.min(7, Math.max(0.9, dist * f)), k = nd / dist; // never closer than 0.9 m (head and shoulders) or further than 7 m
      const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), cam);
      const hit = ray.ray.origin.clone().addScaledVector(ray.ray.direction, dist); // the point under the mouse, at the target's depth
      const p = tg.clone().lerp(hit, 0.6); // follow the mouse, but gently, so the model never drifts out of view
      const c2 = p.clone().addScaledVector(cam.position.clone().sub(p), k), t2 = p.clone().addScaledVector(tg.clone().sub(p), k);
      t2.set(Math.max(-0.8, Math.min(0.8, t2.x)), Math.max(0.2, Math.min(1.7, t2.y)), Math.max(-0.8, Math.min(0.8, t2.z)));
      cam.position.copy(c2.add(t2.clone().sub(tg).multiplyScalar(0))); tg.copy(t2);
      cam.position.sub(tg).setLength(nd).add(tg); // exactly the new distance from the (clamped) target
      this.controls.update();
    }, { passive: false });
    cv.addEventListener('dblclick', () => this.resetCamera());
  }
  /** A height ruler beside the model: a tick every 10 cm, a label every 50 cm. */
  addRuler() {
    const g = new THREE.Group(), pts = [], x = -0.85, z = 0;
    pts.push(x, 0, z, x, 2, z);
    for (let i = 0; i <= 20; i++) { const y = i * 0.1, w = i % 5 === 0 ? 0.12 : 0.06; pts.push(x, y, z, x + w, y, z); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    g.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x8f86a8 })));
    for (let i = 0; i <= 4; i++) {
      const c = document.createElement('canvas'); c.width = 96; c.height = 40; const x2 = c.getContext('2d'); x2.font = 'bold 26px system-ui, sans-serif'; x2.fillStyle = '#b9b0d0'; x2.textBaseline = 'middle'; x2.fillText(`${(i * 0.5).toFixed(1)} m`, 2, 20);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true })); sp.scale.set(0.3, 0.125, 1); sp.position.set(x - 0.2, i * 0.5, z); g.add(sp);
    }
    this.scene.add(g);
  }
  dispose() { this.dead = true; cancelAnimationFrame(this.raf); try { this.controls.dispose(); this.renderer.dispose(); } catch { /* gone */ } }
}

// ------------------------------------------------------------------ clips
/** The motions the view can play: id, label, loop length in seconds (the frame slider covers one loop). */
export const CLIPS = [
  ['idle', 'Idle', 4], ['walk', 'Walk', 2], ['run', 'Run', 1.2], ['crouch', 'Crouch', 3], ['crouchwalk', 'Crouch walk', 2], ['jump', 'Jump', 1.8],
  ['land', 'Landing', 1.6], ['shoot', 'Shoot', 0.7], ['burst', 'Burst fire', 1.6], ['ready', 'Skill ready', 3.2], ['death', 'Death', 4.4],
  ['backpedal', 'Walk backwards', 2], ['strafe', 'Strafe left', 2], ['strafer', 'Strafe right', 2], ['crouchstrafe', 'Crouch strafe', 2], ['hurt', 'Getting hit', 1.6], ['hurtback', 'Hit from behind', 1.6],
  ['rundl', 'Run forward-left', 2], ['rundr', 'Run forward-right', 2], ['backdl', 'Back up left', 2], ['backdr', 'Back up right', 2], ['crouchback', 'Crouch back up', 2],
  ['turn', 'Turn on the spot', 3.2], ['rampup', 'Run up a ramp', 2], ['rampdown', 'Run down a ramp', 2], ['crouchstill', 'Crouch (still)', 3],
];
export const newPv = (clip = 'idle') => ({ clip, ready: false, paused: false, frame: 0, rate: 1, clock: 0, last: 0, dirty: true, jumpAt: -9, shootAt: -9 });
const clipInfo = (id) => CLIPS.find((c) => c[0] === id) || CLIPS[0];
/** The inputs poseKnight needs at moment `t` (seconds) of the clip, plus whether the muzzle flash shows. */
export function clipAt(pv, t) {
  const o = { x: 0, y: 0, z: 0, yaw: 0, floor: 0, speed: 0, pitch: 0, crouch: false, ready: pv.ready, dead: false }; let flash = false;
  switch (pv.clip) {
    case 'walk': o.speed = pv.speed ?? 3; break;
    case 'run': o.speed = pv.speed ?? 7; break;
    case 'crouch': o.crouch = true; break;
    case 'crouchwalk': o.crouch = true; o.speed = pv.speed ?? 2.6; break;
    case 'backpedal': o.speed = -(Math.abs(pv.speed ?? 3.5)); break;
    case 'rundl': { const v = pv.speed ?? 6; o.speed = v * Math.SQRT1_2; o.side = -v * Math.SQRT1_2; break; }
    case 'rundr': { const v = pv.speed ?? 6; o.speed = v * Math.SQRT1_2; o.side = v * Math.SQRT1_2; break; }
    case 'backdl': { const v = pv.speed ?? 4; o.speed = -v * Math.SQRT1_2; o.side = -v * Math.SQRT1_2; break; }
    case 'backdr': { const v = pv.speed ?? 4; o.speed = -v * Math.SQRT1_2; o.side = v * Math.SQRT1_2; break; }
    case 'crouchback': o.crouch = true; o.speed = -(pv.speed ?? 2.6); break;
    case 'crouchstill': o.crouch = true; break;
    case 'rampup': o.speed = pv.speed ?? 6; o.slope = 0.35; break;
    case 'rampdown': o.speed = pv.speed ?? 6; o.slope = -0.35; break;
    case 'turn': { const k = t % 3.2, e = (a, b, x) => Math.min(1, Math.max(0, (x - a) / (b - a))), sm = (x) => x * x * (3 - 2 * x); o.yaw = 2.1 * sm(e(0.3, 0.9, k)) - 2.1 * sm(e(1.7, 2.3, k)) + 1.4 * sm(e(2.3, 2.7, k)) - 1.4 * sm(e(2.8, 3.1, k)); o.replay = 3.2; break; }
    case 'strafe': o.speed = 0; o.side = pv.speed ?? 5; break;
    case 'strafer': o.speed = 0; o.side = -(pv.speed ?? 5); break;
    case 'crouchstrafe': o.crouch = true; o.speed = 0; o.side = pv.speed ?? 2.6; break;
    case 'hurt': { const k = t % 1.6; o.hurtAt = t - k; o.hurtFrom = 1; o.hurtSide = 0.4; break; }
    case 'hurtback': { const k = t % 1.6; o.hurtAt = t - k; o.hurtFrom = -1; o.hurtSide = -0.4; break; }
    case 'burst': { const k = t % 1.6, last = k < 0.9 ? Math.floor(k / 0.18) * 0.18 : 0.72; o.recoilAt = t - k + last; flash = k < 0.9 && k - last < 0.05; break; } // five shots 0.18 s apart, then a rest
    case 'jump': { const k = t % 1.8; o.y = k < 0.75 ? 1.1 * Math.sin(Math.PI * k / 0.75) : 0; break; }
    case 'land': { const k = t % 1.6; o.y = k < 0.45 ? 0.5 * Math.sin(Math.PI * k / 0.45) : 0; break; }
    case 'shoot': { const k = t % 0.7; o.recoilAt = t - k; flash = k < 0.05; break; }
    case 'ready': o.ready = (t % 3.2) >= 1.6; break;
    case 'death': { const k = t % 4.4; o.dead = k > 0.4 && k < 3; break; }
    default: break;
  }
  return { o, flash };
}
/** Pose one body for the view's current moment. While paused, the pose is settled once per change (a couple of dozen steps at the same moment) and then left alone. */
export function driveClip(kn, pv, flashMesh) {
  if (!kn) return;
  const len = clipInfo(pv.clip)[2];
  const t = pv.paused ? pv.frame * len : pv.clock;
  const { o, flash } = clipAt(pv, t);
  if (flashMesh) flashMesh.visible = flash;
  if (!pv.paused) { poseKnight(kn, t, o); kn.userData.settledFor = -1; return; }
  if (kn.userData.settledFor === pv.stamp) return;
  if (o.replay) { // a motion that depends on what came before (feet turning after the aim): play the lead-up so the frame is the one the motion really has
    const u = kn.userData, sn = u.st; u.anim.face.lyaw = 0; u.anim.face.lastYaw = undefined; u.anim.face.turning = false; sn.t = -1; sn.px = undefined;
    for (let T = 0; T <= t + 1e-6; T += 1 / 45) poseKnight(kn, 2000 + T, clipAt(pv, T).o);
    poseKnight(kn, 2000 + t, o); u.settledFor = pv.stamp; return;
  }
  kn.userData.anim.grip = o.ready ? 1 : 0; // the hold being looked at is settled at once, not blended from the other one
  const s = kn.userData.st, dt = 1 / 60, mult = o.crouch ? 1.15 : 1, since = o.recoilAt === undefined ? undefined : t - o.recoilAt, hsince = o.hurtAt === undefined ? undefined : t - o.hurtAt;
  for (let i = 0; i < 28; i++) {
    const T = 1000 + i * dt;
    if (o.speed || o.side) { const sp = Math.hypot(o.speed || 0, o.side || 0); s.phase = phaseRate(sp, o.crouch ? 1 : 0) * (t - dt); } // the foot cycle's phase at this moment (poseKnight adds one step of it)
    poseKnight(kn, T, { ...o, recoilAt: since === undefined ? undefined : T - since, hurtAt: hsince === undefined ? undefined : T - hsince });
  }
  kn.userData.settledFor = pv.stamp;
}

/** The pistol in the soldier's hand, the way the game puts it there (flash included, hidden until the shoot clip fires). */
export function givePistol(kn) {
  const rifle = customGun(true) || buildRifle(0, '#35e0ff', { flash: true }); rifle.scale.setScalar(1 / kn.userData.scale); // the same place and size the game puts it (main.js makeEntity)
  rifle.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0))); rifle.position.set(0, -0.64, -0.07);
  rifle.userData.pistol = true; kn.userData.rig.armR.add(rifle); kn.userData.pistol = rifle;
  return rifle;
}

/**
 * The two panes with their toolbars. `build(side)` returns a fresh body (a knight with its pistol) for 'edit', 'live' or 'shipped'; `refresh()` rebuilds
 * both. `left`/`right` are the stages, `bodies` the bodies on show. `onBuilt(kn)` runs after the left body is built (the box editor attaches there).
 */
export class ModelView {
  constructor({ build, pv = newPv(), tags = ['Edit', 'In the game'], shippedLabel = 'Shipped', onPv = null, rightSide = 'live', noCompare = false }) {
    injectCss();
    this.build = build; this.rightSide = rightSide; this.pv = pv; this.onBuilt = null; this.compare = false; this.onPv = onPv; this.bodies = { left: null, right: null };
    this.root = el('div', 'mw2');
    const tools = el('div', 'mw2-tools'); this.tools = tools; this.clipBtns = [];
    for (const [id, label] of CLIPS) {
      const b = el('button', 'dsmall' + (pv.clip === id ? ' on' : ''), label); b.dataset.clip = id;
      b.onclick = () => { pv.clip = id; pv.clock = 0; pv.stamp = (pv.stamp || 0) + 1; this.markClip(); this.paintPause(); this.onPv && this.onPv(); };
      tools.appendChild(b); this.clipBtns.push(b);
    }
    const rate = el('select'); rate.title = 'How fast the motion plays';
    for (const [v, l] of [[0.25, '¼×'], [0.5, '½×'], [1, '1×'], [2, '2×']]) rate.appendChild(new Option(`Speed ${l}`, String(v)));
    rate.value = String(pv.rate); rate.onchange = () => { pv.rate = Number(rate.value); }; tools.appendChild(rate);
    const tm = el('label', 'dchk'); const tmIn = el('input'); tmIn.type = 'range'; tmIn.min = 0.5; tmIn.max = 9; tmIn.step = 0.1; tmIn.style.width = '90px'; const tmTxt = el('small', 'dim', '');
    const tmPreset = () => ({ walk: 3, run: 7, crouchwalk: 2.6, backpedal: 3.5, strafe: 5, strafer: 5, rundl: 6, rundr: 6, backdl: 4, backdr: 4, crouchback: 2.6, crouchstrafe: 2.6, rampup: 6, rampdown: 6 })[pv.clip];
    tmIn.oninput = () => { pv.speed = Number(tmIn.value); tmTxt.textContent = `${pv.speed.toFixed(1)} m/s`; pv.stamp = (pv.stamp || 0) + 1; };
    tm.title = 'How fast the treadmill runs under the feet (metres per second)'; tm.append('Treadmill ', tmIn, tmTxt); this.tmBox = tm; this.tmSync = () => { const p = tmPreset(); tm.style.display = p ? '' : 'none'; if (p) { tmIn.value = pv.speed ?? p; tmTxt.textContent = `${Number(tmIn.value).toFixed(1)} m/s`; } };
    tools.appendChild(tm);
    const rd = el('label', 'dchk'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!pv.ready;
    rd.title = 'A skill is ready: the pistol is held in both hands. Off: held in the right hand only.'; rd.append(cb, ' Skill ready (two hands)');
    cb.onchange = () => { pv.ready = cb.checked; pv.stamp = (pv.stamp || 0) + 1; this.onPv && this.onPv(); }; this.readyBox = cb; tools.appendChild(rd);
    const turn = el('button', 'dsmall on', '⟳ Turn'); turn.title = 'Keep turning the view by itself'; turn.onclick = () => this.setSpin(!this.left.controls.autoRotate); this.turnBtn = turn; tools.appendChild(turn);
    const cmp = el('button', 'dsmall', `⇄ Show ${shippedLabel.toLowerCase()}`); cmp.title = 'Swap the left picture to the model as it shipped (the original numbers), to compare with the edited one on the right';
    cmp.onclick = () => { this.compare = !this.compare; cmp.classList.toggle('on', this.compare); this.refresh(); }; this.cmpBtn = cmp; if (!noCompare) tools.appendChild(cmp);
    this.pauseBtn = el('button', 'dsmall', '⏸ Pause'); this.pauseBtn.title = 'Hold the motion at one moment (a stride, the top of a jump, the instant of a shot) so you can edit the model on that frame. Move the slider to pick the moment.';
    this.frame = el('input'); this.frame.type = 'range'; this.frame.min = 0; this.frame.max = 1000; this.frame.className = 'mw2-frame'; this.frame.title = 'Which moment of the motion (0 is its start, 100 its end)';
    this.frameLbl = el('small', 'dim', '');
    this.back = el('button', 'dsmall', '◀'); this.fwd = el('button', 'dsmall', '▶');
    const setFrame = (f) => { pv.frame = Math.min(1, Math.max(0, f)); this.frame.value = Math.round(pv.frame * 1000); this.frameLbl.textContent = `${Math.round(pv.frame * 100)}%`; pv.stamp = (pv.stamp || 0) + 1; };
    this.setFrame = setFrame;
    this.pauseBtn.onclick = () => { pv.paused = !pv.paused; if (pv.paused) { setFrame((pv.clock % clipInfo(pv.clip)[2]) / clipInfo(pv.clip)[2]); } this.paintPause(); };
    this.frame.oninput = () => setFrame(Number(this.frame.value) / 1000);
    this.back.onclick = () => setFrame(pv.frame - 0.02); this.fwd.onclick = () => setFrame(pv.frame + 0.02);
    tools.append(this.pauseBtn, this.back, this.frame, this.fwd, this.frameLbl);
    const panes = el('div', 'mw2-panes'); this.panes = panes;
    this.left = new Stage(400, 400); this.right = new Stage(400, 400);
    this.right.controls.enabled = false;
    const mk = (stage, tag) => { stage.canvas.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;display:block;touch-action:none;cursor:grab;border:0;border-radius:0;background:#0f0d16'; const pane = el('div', 'mw2-pane'); pane.append(stage.canvas, el('div', 'mw2-tag', tag)); return pane; };
    this.leftTag = tags[0]; this.leftPane = mk(this.left, tags[0]);
    const lcol = el('div', 'mw2-col'); lcol.appendChild(this.leftPane); this.boxHost = el('div', 'mw2-move'); lcol.appendChild(this.boxHost);
    const rcol = el('div', 'mw2-col'); rcol.appendChild(mk(this.right, tags[1]));
    panes.append(lcol, rcol); this.right.canvas.style.cursor = 'default';
    this.root.append(tools, panes, this.viewBar(), el('div', 'mw2-note', 'Drag to turn · wheel zooms to the mouse · double-click resets. The right picture follows the left one.'));
    new ResizeObserver(() => this.fit()).observe(panes); setTimeout(() => this.fit(), 0);
    this.left.tick = (now) => this.step(now);
    this.paintPause(); setFrame(pv.frame); this.tmSync();
  }
  fit() { for (const [st, pane] of [[this.left, this.leftPane], [this.right, this.right.canvas.parentElement]]) { const r = pane.getBoundingClientRect(); st.resize(Math.round(r.width), Math.round(r.height)); } }
  markClip() { for (const b of this.clipBtns) b.classList.toggle('on', b.dataset.clip === this.pv.clip); this.pv.speed = null; this.tmSync && this.tmSync(); }
  setSpin(on) { this.left.controls.autoRotate = on; this.right.controls.autoRotate = false; this.turnBtn.classList.toggle('on', on); }
  paintPause() {
    const p = this.pv.paused; this.pauseBtn.classList.toggle('on', p); this.pauseBtn.textContent = p ? '▶ Play' : '⏸ Pause';
    for (const x of [this.frame, this.back, this.fwd, this.frameLbl]) x.style.display = p ? '' : 'none';
  }
  /** Camera buttons: hold to spin, tilt or zoom the left view (the right one follows). */
  viewBar() {
    const bar = el('div', 'mw2-view'); bar.appendChild(el('b', 'mw2-lab', 'View'));
    const c = this.left.controls, cam = this.left.camera;
    const orbit = (dAz, dPol, zoom) => (k) => {
      c.autoRotate = false; this.turnBtn.classList.remove('on');
      const off = cam.position.clone().sub(c.target), sph = new THREE.Spherical().setFromVector3(off);
      sph.theta += dAz * k; sph.phi = Math.min(Math.PI - 0.1, Math.max(0.1, sph.phi + dPol * k)); sph.radius = Math.min(7, Math.max(0.9, sph.radius * (1 + zoom * k)));
      cam.position.copy(c.target).add(off.setFromSpherical(sph)); c.update();
    };
    bar.append(
      holdButton('⟲ Spin', 'Turn the view to the left (hold)', orbit(-0.03, 0, 0)), holdButton('Spin ⟳', 'Turn the view to the right (hold)', orbit(0.03, 0, 0)),
      holdButton('▲ Tilt', 'Look from higher up (hold)', orbit(0, -0.02, 0)), holdButton('Tilt ▼', 'Look from lower down (hold)', orbit(0, 0.02, 0)),
      holdButton('＋ Zoom', 'Come closer (hold)', orbit(0, 0, -0.012)), holdButton('Zoom －', 'Move away (hold)', orbit(0, 0, 0.012)),
    );
    const front = el('button', 'dsmall', 'Front'); front.title = 'Look at the model from the front';
    front.onclick = () => { this.setSpin(false); const d = cam.position.distanceTo(c.target); c.target.set(0, 0.95, 0); cam.position.set(0, 1.15, d); c.update(); };
    const home = el('button', 'dsmall', '⌂ Reset view'); home.onclick = () => this.left.resetCamera();
    const hand = el('select'); hand.title = 'Look closely at a hand and the pistol'; for (const [v, l] of [['', '🖐 Close-up…'], ['r:side', 'Gun hand: side'], ['r:back', 'Gun hand: from behind'], ['r:top', 'Gun hand: from above'], ['r:front', 'Gun hand: from the front'], ['l:side', 'Support hand: side'], ['l:back', 'Support hand: from behind'], ['l:top', 'Support hand: from above']]) hand.appendChild(new Option(l, v));
    hand.onchange = () => { if (hand.value) { const [h, v] = hand.value.split(':'); this.closeUp(h, v); } hand.value = ''; };
    bar.append(front, home, hand); return bar;
  }
  /** Put the camera close to a hand (r / l) from a side: 'side' (the outer side), 'back' (from behind the soldier), 'top', 'front'. Used by the close-up menu. */
  closeUp(h = 'r', view = 'side', dist = 0.62) {
    const b = this.bodies.left; if (!b) return; const kn = b.kn; kn.updateWorldMatrix(true, true); const bone = kn.userData.bones['hand_' + h]; if (!bone) return;
    const at = bone.getWorldPosition(new THREE.Vector3()); const pal = kn.userData.pistol; if (pal && h === 'r') at.add(pal.getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5);
    // the preview turns the soldier to face the camera (+Z in this view): its right hand is at -X... 'outer' is the side away from the body
    const sgn = h === 'r' ? -1 : 1, dirs = { side: [sgn, 0.12, 0.05], back: [0.1 * sgn, 0.15, -1], top: [0.05 * sgn, 1, 0.12], front: [-0.15 * sgn, 0.1, 1] };
    const d = new THREE.Vector3(...(dirs[view] || dirs.side)).normalize().multiplyScalar(dist);
    this.setSpin(false); this.left.controls.target.copy(at); this.left.camera.position.copy(at).add(d); this.left.controls.update(); this.left.camera.updateMatrixWorld(true);
  }
  /** Build both bodies again (after an edit). */
  refresh(keepCamera = true) {
    const mk = (stage, side, key) => {
      const r = this.build(side); if (!r) return null;
      const turn = new THREE.Group(); turn.rotation.y = Math.PI; turn.add(r.kn); // the soldier faces -Z in the game: turn it to face the preview camera
      const g = new THREE.Group(); g.add(turn);
      stage.show(g, [0, 0.9, 0], [2.4, 1.6, 3.4], keepCamera && !!this.shown);
      this.bodies[key] = r; r.kn.userData.settledFor = -1; return r;
    };
    this.pv.stamp = (this.pv.stamp || 0) + 1;
    const l = mk(this.left, this.compare ? 'shipped' : 'edit', 'left'); mk(this.right, this.rightSide, 'right'); this.shown = true;
    this.leftPane.querySelector('.mw2-tag').textContent = this.compare ? 'As shipped' : this.leftTag;
    if (l && this.onBuilt) this.onBuilt(l.kn, this.compare);
  }
  step(now) {
    const pv = this.pv; const dt = Math.min(0.1, Math.max(0, now - (pv.last || now))); pv.last = now;
    if (!pv.paused) pv.clock += dt * pv.rate;
    for (const k of ['left', 'right']) {
      const b = this.bodies[k]; if (!b) continue;
      const run = () => driveClip(b.kn, pv, b.kn.userData.pistol && b.kn.userData.pistol.userData.flash);
      if (b.shipped) { const keep = getFx(); setFx({}); try { run(); } finally { setFx(keep); } } else run(); // the shipped body moves with the original numbers
    }
    if (this.afterStep) this.afterStep();
    // the right pane looks wherever the left one does
    const a = this.left, b = this.right;
    b.camera.position.copy(a.camera.position); b.controls.target.copy(a.controls.target); b.camera.quaternion.copy(a.camera.quaternion);
  }
  dispose() { this.left.dispose(); this.right.dispose(); if (this.extraDispose) this.extraDispose(); }
}
