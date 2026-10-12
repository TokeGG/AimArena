// WIKI.md must match the game's data (run `node scripts/gen-wiki.mjs` after changing skills, maps, looks or levels).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { WIKI_PATH, wikiMarkdown } from '../scripts/gen-wiki.mjs';
const disk = fs.existsSync(WIKI_PATH) ? fs.readFileSync(WIKI_PATH, 'utf8') : '';
assert.equal(disk, wikiMarkdown(), 'WIKI.md is out of date: run node scripts/gen-wiki.mjs');
console.log('wiki: ok');
