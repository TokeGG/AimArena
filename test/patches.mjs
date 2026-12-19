// Patch notes: valid entries, newest first, and the top one matches the running version.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { VERSION } from '../sim.js';

const patches = JSON.parse(fs.readFileSync(new URL('../patches.json', import.meta.url), 'utf8'));
assert.ok(patches.length > 0);
assert.equal(patches[0].version, VERSION, 'the newest patch note is for the running version');
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
assert.equal(JSON.parse(read('package.json')).version, VERSION, 'package.json has the running version');
assert.equal((/^const CLIENT_VERSION = '([^']+)';/m.exec(read('main.js')) || [])[1], VERSION, 'CLIENT_VERSION in main.js is the running version, or every player is told to update');
const cmp = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
for (let i = 0; i < patches.length; i++) {
  const p = patches[i];
  assert.match(p.version, /^\d+\.\d+\.\d+$/);
  assert.ok(p.title && p.date && Array.isArray(p.changes) && p.changes.length > 0, p.version);
  if (i > 0) assert.ok(cmp(patches[i - 1].version, p.version) > 0, 'newest first');
  for (const c of [p.title, ...p.changes]) assert.doesNotMatch(c, /\b(admin|owner|debug)\b/i, `players do not need ${p.version}: ${c}`);
}
console.log('patches ok');
