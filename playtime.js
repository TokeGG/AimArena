// Play time per account: seconds a real person spent inside a match (not the practice range, not menus), in UTC day buckets for the
// last 30 days plus a lifetime total. Kept through the store (key pt:<account>), batched in memory and written every minute.
// Only staff with the "time" power ever see it (/api/admin/playtime).
export const PT_DAYS = 30;
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const keyOf = (uid) => `pt:${String(uid).toLowerCase()}`;
const NAME_RE = /^[a-z0-9_ .-]{2,24}$/;

export function createPlayTime(store, now = () => Date.now()) {
  const pending = new Map(); // account -> { day -> seconds } not yet written
  let index = null;          // Set of accounts that have any play time
  const chains = new Map();
  const serialise = (k, fn) => { const prev = chains.get(k) || Promise.resolve(); const run = prev.then(fn, fn); const tail = run.catch(() => {}); chains.set(k, tail); tail.then(() => { if (chains.get(k) === tail) chains.delete(k); }); return run; };
  async function loadIndex() {
    if (index) return index;
    index = new Set();
    try { for (const n of JSON.parse((await store.get('pt:idx')) || '[]')) index.add(String(n)); } catch { /* start empty */ }
    return index;
  }
  async function read(uid) {
    try { const j = JSON.parse((await store.get(keyOf(uid))) || 'null'); if (j && typeof j === 'object') return { total: Number(j.total) || 0, days: j.days && typeof j.days === 'object' ? j.days : {} }; } catch { /* none */ }
    return { total: 0, days: {} };
  }
  const prune = (days, t) => { const keep = new Set(); for (let i = 0; i < PT_DAYS; i++) keep.add(dayOf(t - i * 86400000)); for (const d of Object.keys(days)) if (!keep.has(d)) delete days[d]; };

  return {
    /** Add `sec` seconds of match time for an account (batched in memory). */
    add(uid, sec, t = now()) {
      if (!uid || !(sec > 0) || !NAME_RE.test(String(uid).toLowerCase())) return;
      const k = String(uid).toLowerCase(), d = dayOf(t);
      const m = pending.get(k) || {}; m[d] = (m[d] || 0) + sec; pending.set(k, m);
    },
    /** Write the batched seconds to the store. */
    async flush() {
      if (!pending.size) return;
      const batch = [...pending]; pending.clear();
      const idx = await loadIndex(); let grew = false;
      for (const [uid, add] of batch) {
        await serialise(keyOf(uid), async () => {
          const rec = await read(uid);
          for (const [d, s] of Object.entries(add)) { rec.days[d] = (rec.days[d] || 0) + s; rec.total += s; }
          prune(rec.days, now());
          for (const d of Object.keys(rec.days)) rec.days[d] = Math.round(rec.days[d]);
          rec.total = Math.round(rec.total);
          await store.set(keyOf(uid), JSON.stringify(rec));
        });
        if (!idx.has(uid)) { idx.add(uid); grew = true; }
      }
      if (grew) await store.set('pt:idx', JSON.stringify([...idx]));
    },
    /** Move an account's play time to a new name (rename). */
    async rename(from, to) {
      await this.flush();
      const a = String(from).toLowerCase(), b = String(to).toLowerCase();
      const raw = await store.get(keyOf(a)); if (!raw) return;
      await store.set(keyOf(b), raw); await store.del(keyOf(a));
      const idx = await loadIndex(); idx.delete(a); idx.add(b); await store.set('pt:idx', JSON.stringify([...idx]));
    },
    /** { days: [{day, minutes}] for the last 30 days (oldest first, all accounts), top: [{name, minutes30, totalMinutes}], players } */
    async report(topN = 30) {
      await this.flush();
      const t = now(), idx = await loadIndex();
      const days = []; for (let i = PT_DAYS - 1; i >= 0; i--) days.push({ day: dayOf(t - i * 86400000), sec: 0 });
      const at = new Map(days.map((d) => [d.day, d]));
      const rows = [];
      for (const uid of idx) {
        const rec = await read(uid); let s30 = 0;
        for (const [d, s] of Object.entries(rec.days)) { const slot = at.get(d); if (slot) { slot.sec += s; s30 += s; } }
        rows.push({ name: uid, minutes30: Math.round(s30 / 60), totalMinutes: Math.round(rec.total / 60) });
      }
      rows.sort((x, y) => y.totalMinutes - x.totalMinutes || y.minutes30 - x.minutes30);
      return { days: days.map((d) => ({ day: d.day, minutes: Math.round(d.sec / 60) })), top: rows.slice(0, topN), players: rows.length };
    },
    /** One account's buckets (for the tests and the Players tab). */
    async get(uid) { await this.flush(); return read(uid); },
  };
}
