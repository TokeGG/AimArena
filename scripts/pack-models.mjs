#!/usr/bin/env node
// Scramble rigged .glb files into the .pak files the game serves (modelpack.js).
//   node scripts/pack-models.mjs <in.glb> <name>      ->  models/<name>.pak
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { packModel } from '../modelpack.js';
const [inp, name] = process.argv.slice(2);
if (!inp || !name) { console.error('usage: node scripts/pack-models.mjs <in.glb> <name>'); process.exit(1); }
const out = join(dirname(fileURLToPath(import.meta.url)), '../models', name + '.pak');
writeFileSync(out, packModel(readFileSync(inp)));
console.log('wrote', out);
