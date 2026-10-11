// Shared friends and "who is doing what" across Aim Arena and MMO Arena.
//
// MMO Arena owns the friends list (it is stored on the shared account). Aim Arena reads it straight from the shared
// database and sends friend actions (add, accept, decline, remove) to MMO Arena's service route, signed with the
// SERVICE_KEY both servers hold. Presence ("Ann is in a ranked match in Aim Arena") is a short-lived record per player in the
// same database, written by whichever game they are in and read by the other.
//
// Needs: SHARED_ACCOUNTS=1, SERVICE_KEY (same value on both servers, 20+ characters) and MMO_URL (MMO Arena's address).

export const PRESENCE_TTL_SECONDS = 75;
const MAX_FRIENDS = 50;
const STATUSES = new Set(['menu', 'queue', 'match', 'party']);
const OPS = new Set(['add', 'accept', 'decline', 'remove']);

export function createSocial({ store, auth, env = process.env, fetchImpl = globalThis.fetch }) {
  const prefix = auth.prefix || 'wowarena:';
  const serviceKey = String(env.SERVICE_KEY || '').trim();
  const mmoUrl = String(env.MMO_URL || '').trim().replace(/\/+$/, '');
  const enabled = !!auth.shared && serviceKey.length >= 20 && /^https?:\/\//.test(mmoUrl);
  const presenceKey = (name) => `${prefix}presence:${String(name).toLowerCase()}`;

  async function presenceOf(names) {
    const out = new Map();
    await Promise.all(names.map(async (n) => {
      try {
        const raw = await store.get(presenceKey(n));
        if (!raw) return;
        const p = JSON.parse(raw);
        if ((p.game === 'mmo' || p.game === 'aim') && STATUSES.has(p.status)) out.set(String(n).toLowerCase(), p);
      } catch { /* a damaged or missing record means offline */ }
    }));
    return out;
  }

  return {
    enabled,

    /** Friends (with where they are) and incoming requests for a signed-in account. */
    async list(username) {
      const acct = await auth.sharedAccount(username);
      if (!acct) return { friends: [], requests: [], shared: false };
      const names = (Array.isArray(acct.friends) ? acct.friends : []).slice(0, MAX_FRIENDS).map(String);
      const found = await presenceOf(names);
      const friends = names.map((name) => {
        const p = found.get(name.toLowerCase());
        return p ? { name, status: p.status, game: p.game, ...(p.detail ? { detail: String(p.detail).slice(0, 40) } : {}) } : { name, status: 'offline' };
      });
      const rank = { menu: 0, party: 0, queue: 1, match: 1, offline: 2 };
      friends.sort((a, b) => rank[a.status] - rank[b.status] || a.name.localeCompare(b.name));
      return { friends, requests: (Array.isArray(acct.requests) ? acct.requests : []).slice(0, 20).map(String), shared: true };
    },

    /** Add, accept, decline or remove. MMO Arena may be asleep, so this waits up to a minute for it to wake. */
    async op(username, op, name) {
      if (!enabled) return { ok: false, reason: 'Friends are not switched on for this server.' };
      if (!OPS.has(op) || typeof name !== 'string' || !/^[A-Za-z0-9_]{3,16}$/.test(name)) return { ok: false, reason: 'That is not a valid friend request.' };
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 60_000);
      try {
        const res = await fetchImpl(`${mmoUrl}/svc/friend`, {
          method: 'POST', signal: ctl.signal,
          headers: { 'content-type': 'application/json', 'x-service-key': serviceKey },
          body: JSON.stringify({ user: username, op, name }),
        });
        const j = await res.json().catch(() => null);
        if (!j || typeof j.ok !== 'boolean') return { ok: false, reason: 'The friends service gave an unexpected answer.' };
        return j.ok ? { ok: true, note: typeof j.note === 'string' ? j.note : undefined } : { ok: false, reason: String(j.reason || 'Could not do that.') };
      } catch (e) {
        return { ok: false, reason: e && e.name === 'AbortError' ? 'The friends service did not answer. It may be waking up; try again in a minute.' : 'Could not reach the friends service.' };
      } finally { clearTimeout(timer); }
    },

    /** Ban, unban, mute or unmute a shared account from this game's admin; MMO Arena applies it and closes their sessions there. */
    async moderate(name, op, minutes, reason, by) {
      if (!enabled) return { ok: false, reason: 'Shared moderation is not switched on.' };
      if (!['ban', 'unban', 'mute', 'unmute'].includes(op) || typeof name !== 'string' || !/^[A-Za-z0-9_]{3,16}$/.test(name)) return { ok: false, reason: 'Not a shared account name.' };
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 60_000);
      try {
        const res = await fetchImpl(`${mmoUrl}/svc/moderate`, {
          method: 'POST', signal: ctl.signal,
          headers: { 'content-type': 'application/json', 'x-service-key': serviceKey },
          body: JSON.stringify({ name, op, minutes: Math.max(0, Math.round(Number(minutes) || 0)), reason: String(reason || '').slice(0, 200), by: String(by || 'admin') }),
        });
        const j = await res.json().catch(() => null);
        return j && j.ok === true ? { ok: true } : { ok: false, reason: String((j && j.reason) || 'MMO Arena did not accept it.') };
      } catch (e) {
        return { ok: false, reason: e && e.name === 'AbortError' ? 'MMO Arena did not answer in time.' : 'Could not reach MMO Arena.' };
      } finally { clearTimeout(timer); }
    },

    /** Announce to MMO Arena's players (its server shows it as a banner). */
    async announce(text, by) {
      if (!enabled) return { ok: false, reason: 'MMO Arena is not connected: set SERVICE_KEY and MMO_URL.' };
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 60_000);
      try {
        const res = await fetchImpl(`${mmoUrl}/svc/announce`, {
          method: 'POST', signal: ctl.signal,
          headers: { 'content-type': 'application/json', 'x-service-key': serviceKey },
          body: JSON.stringify({ text: String(text).slice(0, 200), by: String(by || 'admin') }),
        });
        const j = await res.json().catch(() => null);
        return j && j.ok === true ? { ok: true } : { ok: false, reason: String((j && j.reason) || 'MMO Arena did not accept it.') };
      } catch (e) {
        return { ok: false, reason: e && e.name === 'AbortError' ? 'MMO Arena did not answer. It may be asleep; try again in a minute.' : 'Could not reach MMO Arena.' };
      } finally { clearTimeout(timer); }
    },

    /** Say where a player is. Expires by itself after 75 s, so it is repeated while they are connected. */
    async setPresence(username, status, detail) {
      if (!auth.shared || !STATUSES.has(status)) return;
      const rec = { game: 'aim', status, at: Date.now(), ...(detail ? { detail: String(detail).slice(0, 40) } : {}) };
      try { await store.set(presenceKey(username), JSON.stringify(rec), PRESENCE_TTL_SECONDS); } catch { /* presence is best effort */ }
    },

    async clearPresence(username) {
      if (!auth.shared) return;
      try { await store.del(presenceKey(username)); } catch { /* best effort */ }
    },
  };
}
