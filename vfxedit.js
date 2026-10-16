// Dev panel > Animations > Skill effects: tune how strong, how big and what colour each skill's visuals are. The numbers live in the
// animation data (anim.vfx), so they are saved, undone, reset and kept for everyone the same way as the other animation numbers.
import { VFX_IDS, VFX_COLOR, VFX_INFO, VFX_BOUNDS, VFX_GLOBAL } from '/vfxdata.js';
import { setVfx } from '/skillfx.js';
import { el } from '/modelwin.js';

export function vfxPage({ detail, ctx }) {
  const { draft, refreshCount } = ctx;
  const hist = ctx.histA;
  const sel = VFX_IDS.includes(ctx.vfxSel) ? ctx.vfxSel : VFX_IDS[0];
  const store = () => (draft.anim.vfx ||= {});
  const live = () => { setVfx(draft.anim.vfx || {}); };
  const obs = new MutationObserver(() => { if (!detail.isConnected) { setVfx(ctx.saved.anim.vfx || {}); obs.disconnect(); } }); obs.observe(document.body, { childList: true, subtree: true });
  detail.innerHTML = '';
  const head = el('div', 'dhead'); head.appendChild(el('div', 'dtitle', 'Skill effects'));
  const reset = el('button', 'dsmall', '↺ Defaults'); reset.title = 'Put every skill effect back to the original look'; reset.onclick = () => { delete draft.anim.vfx; hist.commit('Reset skill effects'); live(); refreshCount(); ctx.paint(); }; head.appendChild(reset);
  detail.appendChild(head);
  detail.appendChild(el('div', 'dsummary', 'How strong (intensity), how big (size) and what colour the visuals of each skill are. Press Play to see it in front of you; Keep for everyone saves it like the other animation numbers. Effects never cover the middle of the screen, and players can turn all of this down with “Reduce effects”.'));
  const bar = el('div', 'mw2-tools');
  const undo = el('button', 'dsmall', '↶ Undo'), redo = el('button', 'dsmall', '↷ Redo');
  const sync = () => { undo.disabled = !hist.canUndo(); redo.disabled = !hist.canRedo(); };
  undo.onclick = () => { if (hist.undo()) { live(); refreshCount(); ctx.paint(); } }; redo.onclick = () => { if (hist.redo()) { live(); refreshCount(); ctx.paint(); } };
  bar.append(undo, redo); sync(); detail.appendChild(bar);
  let t = 0; const commit = (label) => { clearTimeout(t); t = setTimeout(() => { hist.commit(label); sync(); }, 450); };

  const grid = el('div'); grid.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin:8px 0';
  for (const id of VFX_IDS) {
    const b = el('button', 'dsmall' + (id === sel ? ' dgold' : ''), VFX_INFO[id][0]); const c = (store()[id] || {}).c || VFX_COLOR[id];
    b.style.borderLeft = `6px solid ${c}`; if (JSON.stringify(draft.anim.vfx?.[id] || {}) !== JSON.stringify(ctx.saved.anim.vfx?.[id] || {})) b.classList.add('chg');
    b.onclick = () => { ctx.vfxSel = id; ctx.paint(); }; grid.appendChild(b);
  }
  detail.appendChild(grid);

  const row = (label, hint, lo, hi, step, get, set) => {
    const r = el('div', 'dfield'); r.appendChild(el('span', 'dflabel', label));
    const right = el('span', 'dfright'), line = el('span', 'dslider');
    const rng = el('input'), n = el('input'); rng.type = 'range'; n.type = 'number';
    for (const x of [rng, n]) { x.min = lo; x.max = hi; x.step = step; x.value = get(); }
    const apply = (v) => { const x = Math.min(hi, Math.max(lo, Number(v))); if (!Number.isFinite(x)) return; set(x); rng.value = x; n.value = x; live(); refreshCount(); commit('Edit skill effects'); };
    rng.oninput = () => apply(rng.value); n.onchange = () => apply(n.value);
    line.append(rng, n); right.appendChild(line); right.appendChild(el('small', 'dhint', hint)); r.appendChild(right); return r;
  };
  detail.appendChild(el('div', 'dsec', `${VFX_INFO[sel][0]}: ${VFX_INFO[sel][1]}`));
  const mine = () => (store()[sel] ||= {});
  detail.appendChild(row('Intensity', 'How many sparks and how bright (default 1; 0 turns the extras off).', VFX_BOUNDS.i[0], VFX_BOUNDS.i[1], 0.05, () => mine().i ?? 1, (v) => { mine().i = v; }));
  detail.appendChild(row('Size', 'How big the rings, bursts and particles are (default 1).', VFX_BOUNDS.s[0], VFX_BOUNDS.s[1], 0.05, () => mine().s ?? 1, (v) => { mine().s = v; }));
  const crow = el('div', 'dfield'); crow.appendChild(el('span', 'dflabel', 'Colour'));
  const cr = el('span', 'dfright'); const ci = el('input'); ci.type = 'color'; ci.value = mine().c || VFX_COLOR[sel];
  ci.oninput = () => { mine().c = ci.value; live(); refreshCount(); commit('Edit skill colour'); };
  const cReset = el('button', 'dsmall', 'Original colour'); cReset.onclick = () => { delete mine().c; ci.value = VFX_COLOR[sel]; live(); refreshCount(); hist.commit('Reset skill colour'); sync(); };
  cr.append(ci, cReset); crow.appendChild(cr); detail.appendChild(crow);
  const play = el('button', 'dgold', '▶ Play this effect'); play.style.margin = '8px 0'; play.onclick = () => { live(); if (window.__aim && window.__aim.playFx) window.__aim.playFx(sel); }; detail.appendChild(play);
  const one = el('button', 'dsmall', '↺ Reset this skill'); one.style.marginLeft = '8px'; one.onclick = () => { delete store()[sel]; hist.commit('Reset one skill effect'); live(); refreshCount(); ctx.paint(); }; detail.appendChild(one);

  detail.appendChild(el('div', 'dsec', 'All skills'));
  for (const [k, [lo, hi, , label, hint]] of Object.entries(VFX_GLOBAL)) {
    const g = () => (store()._ ||= {});
    detail.appendChild(row(label, hint + ' (default 1)', lo, hi, 0.05, () => g()[k] ?? 1, (v) => { g()[k] = v; }));
  }
  live();
}
