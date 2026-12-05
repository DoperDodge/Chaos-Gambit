/**
 * `npm run gen:card-tests` — regenerate the per-card smoke tests (shared/test/cards/gen/*).
 *   --skeleton   also append hand-written test skeletons (it.todo) for cards that have none
 *   --check      exit 1 if a generated file is stale (no writes)
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { allCards } from '../shared/src/index.js';
import {
  CLASS_ORDER,
  GEN_DIR,
  handCoverage,
  handPath,
  renderSkeleton,
  renderSmoke,
  SKELETON_HEADER,
  smokePath,
} from './card-tests.js';

const args = new Set(process.argv.slice(2));
const check = args.has('--check');
const skeleton = args.has('--skeleton');

function testSources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== 'gen') out.push(...testSources(p));
    } else if (name.endsWith('.test.ts')) out.push(readFileSync(p, 'utf8'));
  }
  return out;
}

const cards = allCards();
let stale = 0;
if (!check) mkdirSync(GEN_DIR, { recursive: true });
for (const cls of CLASS_ORDER) {
  const mine = cards.filter((c) => c.cls === cls);
  if (!mine.length) continue;
  const path = smokePath(cls);
  const text = renderSmoke(cls, mine);
  const cur = existsSync(path) ? readFileSync(path, 'utf8') : '';
  if (cur === text) continue;
  stale++;
  if (check) console.error(`stale: ${path}`);
  else {
    writeFileSync(path, text);
    console.log(`wrote ${path} (${mine.length} cards)`);
  }
}

const coverage = handCoverage(
  testSources('shared/test'),
  cards.map((c) => c.id),
);
const missing = cards.filter((c) => (coverage.get(c.id) ?? 0) < 2);
if (missing.length) {
  console.log(`${missing.length} implemented card(s) have fewer than 2 hand-written tests:`);
  for (const c of missing) console.log(`  ${c.id} ${c.name} (${coverage.get(c.id) ?? 0})`);
  if (skeleton && !check) {
    for (const cls of CLASS_ORDER) {
      const add = missing.filter((c) => c.cls === cls);
      if (!add.length) continue;
      const path = handPath(cls);
      const cur = existsSync(path) ? readFileSync(path, 'utf8') : SKELETON_HEADER;
      writeFileSync(path, cur + add.map(renderSkeleton).join(''));
      console.log(`appended ${add.length} skeleton(s) to ${path}`);
    }
  }
}
console.log(`${cards.length} implemented cards; ${stale} generated file(s) ${check ? 'stale' : 'updated'}.`);
if (check && stale) process.exit(1);
