// Packs Fleche's own files (made in art/) into what the game serves. node scripts/pack-fleche.mjs
import { readFileSync, writeFileSync, statSync, existsSync } from 'node:fs';
import { packModel } from '../modelpack.js';
import { addLods } from './lib/simplify.mjs';
const LIST = [['art/colosseum-raw.glb', 'arenas/colosseum'], ['art/co-light.webp', 'arenas/colosseum-light'], ['art/co-sky.webp', 'arenas/night-sky'], ['art/co-env.hdr', 'arenas/night-env'], ...['zeus', 'poseidon', 'athena', 'hades', 'artemis'].filter((g) => existsSync(`models/god-${g}.glb`)).map((g) => [`models/god-${g}.glb`, `god-${g}`]), ['models/god-arms.glb', 'god-arms'], ['models/power-props.glb', 'power-props']];
const LODS = [0.3, 0.07]; // of a god's 68,000 triangles: seen from further off, and for shadows
let sum = 0;
for (const [src, name] of LIST) { writeFileSync(`models/${name}.pak`, packModel(name.startsWith('god-') && name !== 'god-arms' ? addLods(readFileSync(src), LODS) : readFileSync(src))); const n = statSync(`models/${name}.pak`).size; sum += n; console.log((n / 1048576).toFixed(2).padStart(6), 'MB ', name); }
console.log((sum / 1048576).toFixed(2).padStart(6), 'MB  in all');
