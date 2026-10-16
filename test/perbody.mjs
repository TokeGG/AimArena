// Each soldier owns its pistol, first-person hand and muzzle-flash numbers: an edit to one leaves the other three alone, old shared saves are copied to every soldier once, and it all survives a save.
import assert from 'node:assert/strict';
import { migrateAnim, cleanRig, setBodyNumbers, clearBodyNumbers, setActiveBody, gunNum, handNum, PER_BODY_KEYS } from '../rigfx.js';
import { cleanAnim } from '../devdata.js';
import { bodyStore, resetPistol, applyToAll, copyState, resetBody, BODY_IDS } from '../modeledit.js';

const install = (anim) => { const a = migrateAnim(anim); clearBodyNumbers(); setBodyNumbers('urban', cleanRig(a)); for (const id of BODY_IDS.slice(1)) setBodyNumbers(id, cleanRig((a.looks || {})[id])); };
const nums = (id) => { setActiveBody(id); return [gunNum('vpx'), gunNum('fz'), gunNum('px'), handNum('r', 'x'), handNum('l', 'y', 1), gunNum('vsize', 1)].map((v) => Math.round(v * 1e4) / 1e4); };

// ---- an older save has one shared set: every soldier gets its own copy, nothing visibly changes
const old = { v2: 1, gun: { vpx: 0.02, fz: 0.01 }, gunReady: { vpx: 0.03 }, handR: { x: 0.04 }, handLReady: { y: 0.05 }, bones: { head: { rx: 5 } } };
const before = (() => { clearBodyNumbers(); setBodyNumbers('urban', cleanRig(old)); setActiveBody('urban'); return nums('urban'); })();
const mig = migrateAnim(old);
assert.equal(mig.v3, 1); assert.deepEqual(migrateAnim(mig), mig, 'migrating twice changes nothing');
for (const id of ['tactical', 'raider', 'shadow']) for (const k of ['gun', 'gunReady', 'handR', 'handLReady']) assert.deepEqual(mig.looks[id][k], old[k], `${id} got a copy of ${k}`);
assert.notEqual(mig.looks.raider.gun, mig.gun, 'copies, not the same object');
install(old); for (const id of BODY_IDS) assert.deepEqual(nums(id), before, `${id} looks as before the upgrade`);
assert.deepEqual(migrateAnim({}), { v2: 1, v3: 1 });
// a save with nothing shared adds nothing
assert.equal(migrateAnim({ v2: 1, bones: { head: { rx: 1 } } }).looks, undefined);

// ---- editing one soldier changes that soldier only (third person pistol, first person pistol and hands, flash)
const draft = JSON.parse(JSON.stringify(mig));
const edit = (id, fn) => fn(bodyStore(draft, id));
edit('raider', (s) => { (s.gun ||= {}).px = 0.07; s.gun.vpx = -0.05; s.gun.fz = 0.09; (s.handR ||= {}).x = -0.03; (s.handLReady ||= {}).y = 0.1; (s.gunReady ||= {}).vsize = 1.3; });
install(draft);
const base = nums('urban');
assert.deepEqual(nums('tactical'), base); assert.deepEqual(nums('shadow'), base); assert.deepEqual(nums('urban'), base, 'the urban soldier is unchanged');
assert.notDeepEqual(nums('raider'), base); setActiveBody('raider'); assert.equal(gunNum('vpx'), -0.05); assert.equal(gunNum('fz'), 0.09); assert.equal(handNum('r', 'x'), -0.03);
edit('urban', (s) => { (s.gun ||= {}).vpx = 0.01; });
install(draft); setActiveBody('urban'); assert.equal(gunNum('vpx'), 0.01); for (const id of ['tactical', 'shadow']) { setActiveBody(id); assert.equal(gunNum('vpx'), 0.02, `${id} keeps its own flash and pistol`); }
setActiveBody('raider'); assert.equal(gunNum('vpx'), -0.05);

// ---- reset and copy touch only the soldier asked
resetPistol(draft, 'raider'); install(draft); assert.deepEqual(nums('raider').slice(2, 3), [0]); setActiveBody('raider'); assert.equal(gunNum('vpx'), -0.05, 'reset pistol placement keeps the first-person numbers'); assert.equal(gunNum('px'), 0);
setActiveBody('tactical'); assert.equal(gunNum('vpx'), 0.02);
const d2 = JSON.parse(JSON.stringify(draft)); resetBody(d2, 'shadow'); install(d2); setActiveBody('shadow'); assert.equal(gunNum('vpx'), 0); setActiveBody('tactical'); assert.equal(gunNum('vpx'), 0.02);
const d3 = JSON.parse(JSON.stringify(draft)); applyToAll(d3, 'raider'); install(d3); for (const id of BODY_IDS) { setActiveBody(id); assert.equal(gunNum('vpx'), -0.05, 'Apply to all bodies is an explicit copy'); }
const d4 = JSON.parse(JSON.stringify(draft)); copyState(d4, 'tactical', 'rest', 'ready'); install(d4); setActiveBody('tactical'); assert.equal(gunNum('vpx', 1), 0.02, 'copy rest to ready on one soldier'); setActiveBody('raider'); assert.equal(gunNum('vpx', 1), gunNum('vpx', 1));

// ---- persistence: what is saved (the cleaned numbers) loads back the same, per soldier
const saved = cleanAnim(draft), again = cleanAnim(JSON.parse(JSON.stringify(saved)));
assert.deepEqual(again, saved, 'save, load, save gives the same numbers'); assert.equal(saved.v3, 1);
for (const k of PER_BODY_KEYS) if (draft.looks.raider[k]) assert.deepEqual(saved.looks.raider[k], cleanRig({ [k]: draft.looks.raider[k] })[k]);
assert.equal(saved.looks.raider.gun.vpx, -0.05); assert.equal(saved.gun.vpx, 0.01); assert.equal(saved.looks.tactical.gun.vpx, 0.02);
install(saved); setActiveBody('raider'); assert.equal(gunNum('vpx'), -0.05); setActiveBody('urban'); assert.equal(gunNum('vpx'), 0.01);
console.log('perbody: ok');
