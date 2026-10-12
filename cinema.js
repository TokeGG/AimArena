// Recorder and clips window, ported from MMO Arena's cinema.ts: F9 starts and stops a recording of the game while you watch,
// the clips are kept in this browser (IndexedDB) and opened in a window where they can be watched, renamed, trimmed,
// downloaded and deleted. (The free camera and the HUD levels are the spectator bar's, in main.js.) Nothing here touches a match.
const DB_NAME = 'aim-recordings', STORE = 'clips';
const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

function openDb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function dbDo(mode, f) {
  const db = await openDb();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, mode);
    const rq = f(tx.objectStore(STORE));
    tx.oncomplete = () => { res(rq.result); db.close(); };
    tx.onerror = () => rej(tx.error);
  });
}

const CSS = `
.cine-win{position:fixed;z-index:9600;left:50%;top:50%;transform:translate(-50%,-50%);width:min(760px,94vw);max-height:84vh;display:flex;flex-direction:column;background:#14111d;border:1px solid #5a4a8a;border-radius:10px;box-shadow:0 12px 40px rgba(0,0,0,.6);color:#e6e9ef;font:13px/1.35 system-ui}
.cine-win.hidden{display:none}
.cine-bar{display:flex;align-items:center;gap:8px;padding:8px 12px;background:#241d36;border-radius:10px 10px 0 0}.cine-bar b{color:#e2c7ff;flex:1}
.cine-body{padding:10px 12px;overflow:auto;display:flex;flex-direction:column;gap:8px}
.cine-row{display:flex;align-items:center;gap:8px;padding:6px 8px;background:#1b1530;border-radius:8px;flex-wrap:wrap}.cine-row .nm{flex:1;min-width:140px}.cine-row small{color:#a99cc4}
.cine-win button{background:#2d2447;color:#e6e9ef;border:1px solid #5a4a8a;border-radius:6px;padding:4px 9px;cursor:pointer;font:600 12px system-ui}.cine-win button.go{background:#6a3fc2}
.cine-body video{width:100%;max-height:50vh;background:#000;border-radius:8px}
.cine-toast{position:fixed;z-index:9700;left:50%;bottom:8%;transform:translateX(-50%);padding:8px 16px;border-radius:20px;background:rgba(10,8,18,.85);color:#fff;font:600 14px system-ui;pointer-events:none}
body.cine-recording .cine-toast{display:none}
`;

export class Cinema {
  /** hooks: { canvas, audioStream(): MediaStream|null, onChange() } */
  constructor(hooks) {
    this.h = hooks; this.recording = false; this.recStart = 0; this.rec = null; this.timer = 0; this.toastEl = null;
    const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
    this.win = el('div', 'cine-win hidden'); this.list = el('div', 'cine-body');
    const bar = el('div', 'cine-bar'); const close = el('button', '', '✕'); close.onclick = () => this.win.classList.add('hidden');
    bar.append(el('b', '', 'Your recordings'), close); this.win.append(bar, this.list); document.body.append(this.win);
  }
  toast(text) {
    if (this.recording) return; // a message must not end up in the clip
    this.toastEl?.remove(); const t = el('div', 'cine-toast', text); document.body.append(t); this.toastEl = t; setTimeout(() => t.remove(), 3500);
  }
  async toggleRecording(wholeTab = false) { return this.recording ? this.stopRecording() : this.startRecording(wholeTab); }
  /** Whole tab (HUD included, the browser asks once) with Shift held, else the game picture with its sound. */
  async startRecording(wholeTab = false) {
    if (typeof MediaRecorder === 'undefined') return this.toast('This browser cannot record. Try a recent Chrome or Edge.');
    let stream = null, mode = 'canvas';
    if (wholeTab) {
      try { stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 60 }, audio: true, preferCurrentTab: true, selfBrowserSurface: 'include', systemAudio: 'exclude' }); mode = 'tab'; } catch { stream = null; }
    }
    if (!stream) {
      stream = this.h.canvas.captureStream(60);
      const a = this.h.audioStream && this.h.audioStream();
      if (a) for (const t of a.getAudioTracks()) stream.addTrack(t);
    }
    const mime = ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
    const rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 9_000_000 });
    const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const live = stream;
    rec.onstop = async () => {
      for (const t of live.getTracks()) t.stop();
      clearInterval(this.timer); this.recording = false; document.body.classList.remove('cine-recording');
      document.title = document.title.replace(/^● REC /, '');
      const blob = new Blob(chunks, { type: rec.mimeType || 'video/webm' }); const at = Date.now();
      if (blob.size) {
        try { await dbDo('readwrite', (s) => s.add({ name: `Clip ${new Date(at).toLocaleString()}`, at, ms: at - this.recStart, mime: blob.type, size: blob.size, mode, blob })); this.toast(`Saved (${(blob.size / 1e6).toFixed(1)} MB): open Recordings to watch or download it`); }
        catch { this.toast('Could not keep the clip in this browser.'); }
      }
      this.h.onChange(); this.paint();
    };
    stream.getVideoTracks()[0]?.addEventListener('ended', () => this.recording && this.stopRecording());
    rec.start(1000); this.rec = rec; this.recStart = Date.now(); this.recording = true;
    document.body.classList.add('cine-recording'); document.title = `● REC ${document.title}`;
    this.timer = setInterval(() => this.h.onChange(), 1000); this.h.onChange();
  }
  stopRecording() { if (this.rec && this.rec.state !== 'inactive') this.rec.stop(); }
  get recordTime() { const s = Math.floor((Date.now() - this.recStart) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
  reset() { if (this.recording) this.stopRecording(); }
  openWindow() { this.win.classList.remove('hidden'); this.paint(); }

  /** Play the part between `from` and `to` seconds into a new clip (the editor's trim). */
  async trim(c, from, to) {
    const url = URL.createObjectURL(c.blob); const v = document.createElement('video'); v.src = url; v.muted = false; v.playsInline = true;
    await new Promise((ok, no) => { v.onloadedmetadata = ok; v.onerror = no; });
    if (!Number.isFinite(v.duration) || v.duration === Infinity) { v.currentTime = 1e9; await new Promise((ok) => { v.onseeked = ok; setTimeout(ok, 1500); }); }
    const end = Math.min(to, v.duration || to); v.currentTime = Math.max(0, from); await new Promise((ok) => { v.onseeked = ok; setTimeout(ok, 800); });
    const stream = v.captureStream ? v.captureStream() : null;
    if (!stream) { URL.revokeObjectURL(url); return this.toast('This browser cannot trim clips.'); }
    const rec = new MediaRecorder(stream, { mimeType: c.mime, videoBitsPerSecond: 9_000_000 }); const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise((ok) => { rec.onstop = ok; });
    rec.start(500); await v.play();
    await new Promise((ok) => { const chk = () => { if (v.currentTime >= end || v.ended) ok(); else requestAnimationFrame(chk); }; chk(); });
    v.pause(); rec.stop(); await done; URL.revokeObjectURL(url);
    const blob = new Blob(chunks, { type: c.mime }); const at = Date.now();
    await dbDo('readwrite', (s) => s.add({ name: `${c.name} (trimmed)`, at, ms: Math.round((end - from) * 1000), mime: c.mime, size: blob.size, mode: c.mode, blob }));
    this.paint();
  }

  async paint() {
    if (this.win.classList.contains('hidden')) return;
    let clips = []; try { clips = await dbDo('readonly', (s) => s.getAll()); } catch { /* no storage here */ }
    this.list.replaceChildren();
    if (!clips.length) this.list.append(el('p', '', 'No recordings yet. While watching a match press F9 (or the Record button) to start, and again to stop. Hold Shift with F9 to record the whole screen with the HUD. Clips are kept in this browser: download the ones you want to keep.'));
    for (const c of clips.sort((a, b) => b.at - a.at)) {
      const row = el('div', 'cine-row'); const nm = el('div', 'nm');
      nm.append(el('div', '', c.name), el('small', '', `${Math.round(c.ms / 1000)} s · ${(c.size / 1e6).toFixed(1)} MB · ${c.mode === 'tab' ? 'whole screen' : 'game picture only'}`));
      const play = el('button', '', '▶ Watch'), ren = el('button', '', 'Rename'), cut = el('button', '', '✂ Trim'), dl = el('button', 'go', '⬇ Download'), del = el('button', '', '🗑');
      play.onclick = () => { this.list.querySelector('video')?.remove(); const v = document.createElement('video'); v.controls = true; v.autoplay = true; v.src = URL.createObjectURL(c.blob); this.list.prepend(v); };
      ren.onclick = async () => { const n = prompt('Name for this clip', c.name); if (!n) return; await dbDo('readwrite', (s) => s.put({ ...c, name: n.slice(0, 60) })); this.paint(); };
      cut.onclick = async () => {
        const a = prompt(`Start (seconds, 0 to ${Math.round(c.ms / 1000)})`, '0'); if (a === null) return;
        const b = prompt('End (seconds)', String(Math.round(c.ms / 1000))); if (b === null) return;
        const f = Number(a), t = Number(b); if (!(t > f) || f < 0) return this.toast('The end must come after the start.');
        cut.disabled = true; cut.textContent = 'Trimming… (plays the clip once)'; try { await this.trim(c, f, t); } catch { this.toast('Could not trim that clip.'); } this.paint();
      };
      dl.onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(c.blob); a.download = `aim-clip-${new Date(c.at).toISOString().replace(/[:.]/g, '-')}.${c.mime.includes('mp4') ? 'mp4' : 'webm'}`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
      del.onclick = async () => { await dbDo('readwrite', (s) => s.delete(c.id)); this.paint(); };
      row.append(nm, play, ren, cut, dl, del); this.list.append(row);
    }
  }
}
