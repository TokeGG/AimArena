// Shared accounts: one login for Aim Arena and MMO Arena over the same store.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { createAuth } from '../auth.js';
import { createSharedAuth } from '../shared-auth.js';

const scrypt = promisify(crypto.scrypt);
function memStore() {
  const m = new Map();
  return {
    kind: 'memory', m,
    async get(k) { return m.has(k) ? m.get(k) : null; },
    async set(k, v) { m.set(k, String(v)); },
    async del(k) { m.delete(k); },
    async setNx(k, v) { if (m.has(k)) return false; m.set(k, String(v)); return true; },
  };
}
const make = () => { const store = memStore(); const legacy = createAuth(store); return { store, auth: createSharedAuth(store, legacy) }; };

// sign up creates a shared account that MMO Arena's format can read, and an Aim game record
{
  const { store, auth } = make();
  const r = await auth.signup('Alice_1', 'hunter22');
  assert.ok(r.ok, JSON.stringify(r));
  const acct = JSON.parse(store.m.get('wowarena:acct:alice_1'));
  assert.equal(acct.name, 'Alice_1');
  const mmoHash = (await scrypt('hunter22', Buffer.from(acct.salt, 'base64'), 32)).toString('base64');
  assert.equal(acct.hash, mmoHash, 'hash must match MMO Arena\'s scrypt format');
  assert.ok(store.m.has('u:alice_1'), 'Aim game record created');
  assert.equal((await auth.signup('alice_1', 'whatever1')).ok, false, 'duplicate in any case');
  assert.equal((await auth.signup('toke', 'whatever1')).ok, false, 'founder name reserved');
  assert.equal((await auth.signup('bad-name', 'whatever1')).ok, false, 'hyphen is not allowed in shared names');
  const l = await auth.login('ALICE_1', 'hunter22');
  assert.ok(l.ok);
  assert.equal((await auth.userFromToken(l.token)).username, 'Alice_1');
  assert.equal((await auth.login('Alice_1', 'wrong-pass')).ok, false);
}

// an account made in MMO Arena signs in to Aim Arena with the same password
{
  const { store, auth } = make();
  const salt = crypto.randomBytes(16).toString('base64');
  const hash = (await scrypt('mmo-secret', Buffer.from(salt, 'base64'), 32)).toString('base64');
  store.m.set('wowarena:acct:zed', JSON.stringify({ key: 'zed', name: 'Zed', salt, hash, createdAt: 1, matches: 5, wins: 2, peak: 1100, rating: 1050, rated: 3, cosmetics: {}, grants: [] }));
  const l = await auth.login('zed', 'mmo-secret');
  assert.ok(l.ok, JSON.stringify(l));
  assert.equal(l.user.username, 'Zed');
  assert.equal(l.user.rating, 1000, 'Aim stats start fresh and stay separate from MMO stats');
  assert.equal((await auth.login('zed', 'nope-nope')).ok, false);
  // an Aim-only password cannot be used on the shared account
  assert.equal((await auth.signup('zed', 'mmo-secret')).ok, false);
}

// a banned shared account cannot sign in
{
  const { store, auth } = make();
  await auth.signup('Bob_2', 'password1');
  const k = 'wowarena:acct:bob_2';
  const a = JSON.parse(store.m.get(k));
  a.banned = { until: 0, reason: 'cheating', by: 'toke', at: 1 };
  store.m.set(k, JSON.stringify(a));
  const l = await auth.login('Bob_2', 'password1');
  assert.equal(l.ok, false);
  assert.match(l.error, /banned.*cheating/);
}

// an old Aim-only account keeps working and is moved into a shared account
{
  const { store, auth } = make();
  const legacy = createAuth(store);
  assert.ok((await legacy.signup('Old_Timer', 'oldpass1')).ok);
  const l = await auth.login('old_timer', 'oldpass1');
  assert.ok(l.ok);
  assert.ok(store.m.has('wowarena:acct:old_timer'), 'copied into a shared account');
  const again = await auth.login('Old_Timer', 'oldpass1');
  assert.ok(again.ok, 'signs in through the shared account the second time');
  // hyphenated old names cannot be shared, so they stay Aim-only and still work
  assert.ok((await legacy.signup('old-guy', 'oldpass1')).ok);
  assert.ok((await auth.login('old-guy', 'oldpass1')).ok);
  assert.equal(store.m.has('wowarena:acct:old-guy'), false);
}
// one sign-in for both games: a ticket (made by either game) opens a session in the other, once
{
  const { store, auth } = make();
  await auth.signup('Sso_Guy', 'hunter22');
  const t = await auth.ssoStart('Sso_Guy');
  assert.ok(store.m.has('wowarena:sso:' + t), 'ticket sits where MMO Arena reads it');
  const r = await auth.ssoRedeem(t);
  assert.ok(r.ok);
  assert.equal((await auth.userFromToken(r.token)).username, 'Sso_Guy');
  assert.equal((await auth.ssoRedeem(t)).ok, false, 'works once');
  assert.equal((await auth.ssoRedeem('short')).ok, false);
  // a ticket made by MMO Arena (name stored lowercase)
  store.m.set('wowarena:sso:abcdefghijklmnop1234', 'sso_guy');
  assert.ok((await auth.ssoRedeem('abcdefghijklmnop1234')).ok);
}
// a new password (MMO Arena bumps the epoch) ends sessions here, and the new password signs in
{
  const { store, auth } = make();
  await auth.signup('Pw_Guy', 'hunter22');
  const l = await auth.login('Pw_Guy', 'hunter22');
  assert.ok(await auth.userFromToken(l.token));
  const acct = JSON.parse(store.m.get('wowarena:acct:pw_guy'));
  const salt = 'c2FsdHNhbHRzYWx0c2FsdA==';
  acct.salt = salt; acct.hash = (await scrypt('newpass99', Buffer.from(salt, 'base64'), 32)).toString('base64'); acct.epoch = 1;
  store.m.set('wowarena:acct:pw_guy', JSON.stringify(acct));
  assert.equal(await auth.userFromToken(l.token), null, 'old session ends');
  assert.equal((await auth.login('Pw_Guy', 'hunter22')).ok, false);
  const n = await auth.login('Pw_Guy', 'newpass99');
  assert.ok(n.ok);
  assert.ok(await auth.userFromToken(n.token), 'new session carries the new epoch');
}
console.log('shared-auth ok');
