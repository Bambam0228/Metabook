// Rebuild data/card-index.json from the stored events and decklists, without fetching anything.
// Usage: node scripts/build-card-index.mjs [dataDir]   (default ./data)
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildCardIndex } from './lib/card-index.mjs';

const dir = process.argv[2] || process.env.DATA_DIR || 'data';
const read = async (p, d) => { try { return JSON.parse(await readFile(join(dir, p), 'utf8')); } catch { return d; } };
const meta = await read('meta.json', { formats: {} });
const results = {};
for (const f of Object.keys(meta.formats)) {
  const decks = {};
  for (let i = 0; i < 16; i++) Object.assign(decks, await read(`decks/${f}-${i}.json`, {}));
  results[f] = { events: await read(`events/${f}.json`, []), decks };
}
const today = process.env.TODAY ? new Date(process.env.TODAY) : new Date();
const idx = buildCardIndex(results, today);
await writeFile(join(dir, 'card-index.json'), JSON.stringify(idx));
console.log(`card-index.json: ${Object.keys(idx.c).length} cards, ${idx.a.length} archetypes, ${(JSON.stringify(idx).length / 1024).toFixed(0)} KB`);
