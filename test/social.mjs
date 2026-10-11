// Shared friends: reading the shared account, presence, and sending friend actions to MMO Arena's service route.
import assert from 'node:assert/strict';
import { createAuth } from '../auth.js';
import { createSharedAuth } from '../shared-auth.js';
import { createSocial } from '../social.js';

function memStore() {
  const m = new Map();
  return { kind: 'memory', m, async get(k) { return m.has(k) ? m.get(k) : null; }, async set(k, v) { m.set(k, String(v)); }, async del(k) { m.delete(k); }, async setNx(k, v) { if (m.has(k)) return false; m.set(k, String(v)); return true; } };
}
const KEY = 'k'.repeat(24);
const env = { SERVICE_KEY: KEY, MMO_URL: 'https://mmo.example/' };

// off unless shared accounts, a long key and the MMO address are all there
{
  const store = memStore();
  const plain = createAuth(store);
  assert.equal(createSocial({ store, auth: plain, env }).enabled, false, 'needs shared accounts');
  const auth = createSharedAuth(store, plain);
  assert.equal(createSocial({ store, auth, env: {} }).enabled, false);
  assert.equal(createSocial({ store, auth, env: { SERVICE_KEY: 'short', MMO_URL: 'https://x' } }).enabled, false);
  assert.equal(createSocial({ store, auth, env }).enabled, true);
}

// list: friends from the shared account, with presence from either game, sorted online first
{
  const store = memStore();
  const auth = createSharedAuth(store, createAuth(store));
  const social = createSocial({ store, auth, env });
  await auth.signup('Ann', 'password1');
  const k = 'wowarena:acct:ann';
  const a = JSON.parse(store.m.get(k));
  a.friends = ['Bea', 'Cy', 'Dee'];
  a.requests = ['Eve'];
  store.m.set(k, JSON.stringify(a));
  await social.setPresence('Bea', 'match', 'Ranked 2v2');
  store.m.set('wowarena:presence:cy', JSON.stringify({ game: 'mmo', status: 'menu', at: 1 }));
  store.m.set('wowarena:presence:dee', 'not json');
  const l = await social.list('Ann');
  assert.deepEqual(l.requests, ['Eve']);
  assert.deepEqual(l.friends.map((f) => [f.name, f.status, f.game]), [['Cy', 'menu', 'mmo'], ['Bea', 'match', 'aim'], ['Dee', 'offline', undefined]]);
  assert.equal(l.friends[1].detail, 'Ranked 2v2');
  await social.clearPresence('Bea');
  assert.equal((await social.list('Ann')).friends.find((f) => f.name === 'Bea').status, 'offline');
  assert.equal((await social.list('Nobody_Here')).shared, false, 'an Aim-only account has no shared list');
  await social.setPresence('Ann', 'bogus', '');
  assert.equal(store.m.has('wowarena:presence:ann'), false, 'unknown statuses are ignored');
}

// op: posts to MMO Arena with the service key; refuses bad input; reports failures in words
{
  const store = memStore();
  const auth = createSharedAuth(store, createAuth(store));
  const calls = [];
  let reply = { ok: true, note: 'Request sent.' };
  const fetchImpl = async (url, init) => { calls.push({ url, init }); if (reply === 'down') throw new Error('x'); return { json: async () => reply }; };
  const social = createSocial({ store, auth, env, fetchImpl });
  const r = await social.op('Ann', 'add', 'Bea');
  assert.deepEqual(r, { ok: true, note: 'Request sent.' });
  assert.equal(calls[0].url, 'https://mmo.example/svc/friend');
  assert.equal(calls[0].init.headers['x-service-key'], KEY);
  assert.deepEqual(JSON.parse(calls[0].init.body), { user: 'Ann', op: 'add', name: 'Bea' });
  assert.equal((await social.op('Ann', 'nuke', 'Bea')).ok, false);
  assert.equal((await social.op('Ann', 'add', 'bad name!')).ok, false);
  assert.equal(calls.length, 1, 'bad input never leaves the server');
  reply = { ok: false, reason: 'Bea has too many pending requests.' };
  assert.deepEqual(await social.op('Ann', 'add', 'Bea'), { ok: false, reason: 'Bea has too many pending requests.' });
  reply = 'down';
  assert.match((await social.op('Ann', 'add', 'Bea')).reason, /Could not reach/);
  reply = null;
  assert.equal((await social.op('Ann', 'add', 'Bea')).ok, false);
}
// moderation: bans on the shared account are visible here; bans and mutes go to MMO Arena
{
  const store = memStore();
  const auth = createSharedAuth(store, createAuth(store));
  await auth.signup('Dan', 'password1');
  assert.equal(await auth.banOf('Dan'), null);
  const k = 'wowarena:acct:dan';
  const a = JSON.parse(store.m.get(k));
  a.banned = { until: Date.now() + 60000, reason: 'toxic', by: 'Toke', at: 1 };
  store.m.set(k, JSON.stringify(a));
  assert.match(await auth.banOf('Dan'), /banned.*toxic/);
  a.banned = { until: Date.now() - 1000, reason: 'old', by: 'Toke', at: 1 };
  store.m.set(k, JSON.stringify(a));
  assert.equal(await auth.banOf('Dan'), null, 'an ended ban does not count');
  assert.equal(await auth.banOf('Aim_Only'), null);

  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ url, body: JSON.parse(init.body), key: init.headers['x-service-key'] }); return { json: async () => ({ ok: true }) }; };
  const social = createSocial({ store, auth, env, fetchImpl });
  assert.deepEqual(await social.moderate('Dan', 'ban', 90, 'cheating', 'Aim Arena admin'), { ok: true });
  assert.equal(calls[0].url, 'https://mmo.example/svc/moderate');
  assert.deepEqual(calls[0].body, { name: 'Dan', op: 'ban', minutes: 90, reason: 'cheating', by: 'Aim Arena admin' });
  assert.equal(calls[0].key, KEY);
  assert.equal((await social.moderate('Dan', 'delete', 0, '', 'x')).ok, false);
  assert.equal((await social.moderate('bad-name', 'ban', 0, '', 'x')).ok, false, 'hyphenated Aim-only names are not shared accounts');
  assert.equal(calls.length, 1);
}
// announcements go to MMO Arena's service route
{
  const store = memStore();
  const auth = createSharedAuth(store, createAuth(store));
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return { json: async () => ({ ok: true }) }; };
  const social = createSocial({ store, auth, env, fetchImpl });
  assert.deepEqual(await social.announce('Server restart at 9', 'Admin'), { ok: true });
  assert.equal(calls[0].url, 'https://mmo.example/svc/announce');
  assert.deepEqual(calls[0].body, { text: 'Server restart at 9', by: 'Admin' });
  const off = createSocial({ store, auth, env: {} });
  assert.equal((await off.announce('x', 'Admin')).ok, false);
}
console.log('social ok');
