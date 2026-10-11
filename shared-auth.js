// Shared accounts: one name + password across Aim Arena and MMO Arena.
//
// The two games use the same database. MMO Arena keeps its accounts under a key prefix (default "wowarena:acct:<name>").
// With SHARED_ACCOUNTS=1 this module makes Aim Arena sign players in against those records, so one account works in
// both games. Each game keeps its own stats: Aim Arena's live in its own record (u:<name>), which stays as it is.
//
// - Login: a shared account is checked first. A name that only exists as an old Aim Arena account still signs in with its
//   old password, and is copied into a shared account on the spot when its name is allowed there.
// - Sign up: creates a shared account (usable in both games).
// Nothing here changes while SHARED_ACCOUNTS is off.
import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);

/** Names both games accept: MMO Arena has no hyphen and allows 16 characters, Aim Arena allows 14. */
export const SHARED_NAME_RE = /^[A-Za-z0-9_]{3,14}$/;
/** The founder name is reserved in MMO Arena (it needs the owner code there), so Aim Arena can never create it. */
const RESERVED = new Set(['toke']);
const START_RATING = 1000;
/** The owner is one person in both games: MMO Arena's founder account. */
export const SHARED_OWNERS = new Set(['toke']);

const sanctionActive = (s, now = Date.now()) => !!s && (s.until === 0 || s.until > now);

export function createSharedAuth(store, legacy, { prefix = 'wowarena:' } = {}) {
  const acctKey = (name) => `${prefix}acct:${String(name).toLowerCase()}`;

  async function loadAcct(name) {
    if (typeof name !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(name)) return null;
    const raw = await store.get(acctKey(name));
    if (!raw) return null;
    try { return JSON.parse(raw); } catch { return null; }
  }
  const sharedHash = async (password, saltB64) => (await scrypt(password, Buffer.from(saltB64, 'base64'), 32)).toString('base64');

  async function newAccount(name, password) {
    const salt = crypto.randomBytes(16);
    return {
      key: name.toLowerCase(), name, salt: salt.toString('base64'), hash: await sharedHash(password, salt.toString('base64')), createdAt: Date.now(),
      matches: 0, wins: 0, peak: START_RATING, rating: START_RATING, rated: 0,
      cosmetics: { title: '', emblem: 'swords', color: 'white' }, grants: [], friends: [], requests: [],
    };
  }

  /** Create the shared account only if the name is free there. Returns whether it was created. */
  async function createShared(name, password) {
    const rec = await newAccount(name, password);
    if (typeof store.setNx === 'function') return store.setNx(acctKey(name), JSON.stringify(rec));
    if (await store.get(acctKey(name))) return false;
    await store.set(acctKey(name), JSON.stringify(rec));
    return true;
  }

  const bannedText = (a) => {
    if (!sanctionActive(a.banned)) return null;
    const until = a.banned.until ? ` until ${new Date(a.banned.until).toUTCString()}` : '';
    return `This account is banned${until}${a.banned.reason ? `: ${a.banned.reason}` : '.'}`;
  };

  // A session made here remembers the account's password epoch (MMO Arena bumps it when the password changes), so a new password signs this game out too.
  async function openSession(acct) {
    const res = await legacy.adopt(acct.name);
    if (res.ok) await store.set(`se:${res.token}`, String(acct.epoch || 0), 60 * 60 * 24 * 30).catch(() => {});
    return res;
  }

  return {
    ...legacy,
    shared: true,
    prefix,

    async signup(username, password) {
      if (typeof username !== 'string' || !SHARED_NAME_RE.test(username)) return { ok: false, error: 'Username must be 3-14 letters, digits or _' };
      if (RESERVED.has(username.toLowerCase())) return { ok: false, error: 'That username is reserved' };
      if (typeof password !== 'string' || password.length < 6 || password.length > 64) return { ok: false, error: 'Password must be 6-64 characters' };
      if (await legacy.getUser(username)) return { ok: false, error: 'Username taken' };
      if (!(await createShared(username, password))) return { ok: false, error: 'Username taken' };
      return legacy.adopt(username);
    },

    async login(username, password) {
      const fail = { ok: false, error: 'Wrong username or password' };
      if (typeof username !== 'string' || typeof password !== 'string' || password.length > 72) return fail;
      const acct = await loadAcct(username);
      if (acct) {
        // same work for a wrong password as a right one, then compare in constant time
        const got = Buffer.from(await sharedHash(password, acct.salt));
        const want = Buffer.from(acct.hash || '');
        if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return fail;
        const banned = bannedText(acct);
        if (banned) return { ok: false, error: banned };
        return openSession(acct);
      }
      // an old Aim Arena account: sign in the old way, then move it into a shared account when its name fits
      const res = await legacy.login(username, password);
      if (!res.ok) return res;
      const name = res.user.username;
      if (SHARED_NAME_RE.test(name) && !RESERVED.has(name.toLowerCase())) {
        try { await createShared(name, password); } catch { /* try again at the next sign in */ }
      }
      return res;
    },

    /** A one-minute ticket that opens MMO Arena already signed in as this player. */
    async ssoStart(username) {
      const id = crypto.randomBytes(24).toString('base64url');
      await store.set(`${prefix}sso:${id}`, String(username).toLowerCase(), 60);
      return id;
    },

    /** Trade a ticket (made here or by MMO Arena) for a session here. Works once. */
    async ssoRedeem(ticket) {
      if (typeof ticket !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(ticket)) return { ok: false, error: 'Bad ticket' };
      const name = await store.get(`${prefix}sso:${ticket}`);
      if (!name) return { ok: false, error: 'That sign-in link expired' };
      await store.del(`${prefix}sso:${ticket}`);
      const acct = await loadAcct(name);
      if (!acct) return { ok: false, error: 'No such account' };
      const banned = bannedText(acct);
      if (banned) return { ok: false, error: banned };
      return openSession(acct);
    },

    async userFromToken(token) {
      const u = await legacy.userFromToken(token);
      if (!u) return null;
      const acct = await loadAcct(u.username);
      if (acct) {
        const was = Number(await store.get(`se:${token}`)) || 0;
        if ((acct.epoch || 0) !== was) { await store.del(`s:${token}`).catch(() => {}); return null; } // the password changed since this session began
      }
      return u;
    },

    /** Why a shared account is banned (the same ban applies in both games), or null. */
    async banOf(username) {
      const acct = await loadAcct(username);
      return acct ? bannedText(acct) : null;
    },

    /** The shared account behind a name (friends, bans, cosmetics), or null for an old Aim-only account. */
    sharedAccount: loadAcct,
  };
}
