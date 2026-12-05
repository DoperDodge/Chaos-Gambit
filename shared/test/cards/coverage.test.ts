import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allCards } from '../../src/index.js';
import { CLASS_ORDER, handCoverage, renderSmoke, smokePath } from '../../../tools/card-tests.js';

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== 'gen') out.push(...sources(p));
    } else if (name.endsWith('.test.ts')) out.push(readFileSync(p, 'utf8'));
  }
  return out;
}

describe('card test coverage (§12)', () => {
  it('generated smoke files are fresh (run `npm run gen:card-tests`)', () => {
    for (const cls of CLASS_ORDER) {
      const mine = allCards().filter((c) => c.cls === cls);
      if (!mine.length) continue;
      const path = smokePath(cls);
      expect(existsSync(path), `${path} missing`).toBe(true);
      expect(readFileSync(path, 'utf8'), `${path} is stale`).toBe(renderSmoke(cls, mine));
    }
  });

  it('every implemented card has >= 2 hand-written tests (core rule + edge case)', () => {
    const cards = allCards();
    const cov = handCoverage(
      sources('shared/test'),
      cards.map((c) => c.id),
    );
    const missing = cards
      .filter((c) => (cov.get(c.id) ?? 0) < 2)
      .map((c) => `${c.id} (${cov.get(c.id) ?? 0})`);
    expect(missing).toEqual([]);
  });

  it('the coverage counter understands describe nesting and titles', () => {
    const src = [
      "describe('STG-C01 Mud Patch', () => {",
      "  it('core', () => { const x = { a: 1 }; void x; });",
      "  it.todo('later');",
      "  describe('nested', () => { it('edge', () => {}); });",
      '});',
      "it('EFF-C01 Buckler and EFF-C02 Quick Step together', () => {});",
      "describe('other', () => { it('STG-C01 again', () => {}); });",
    ].join('\n');
    const c = handCoverage([src], ['STG-C01', 'EFF-C01', 'EFF-C02', 'EFF-C03']);
    expect(Object.fromEntries(c)).toEqual({ 'STG-C01': 3, 'EFF-C01': 1, 'EFF-C02': 1, 'EFF-C03': 0 });
  });
});
