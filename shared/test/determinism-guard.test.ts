import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// §7.1: no Math.random / Date / timers inside shared/src (belt and braces next to ESLint).
const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');

function listTs(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listTs(p));
    else if (entry.name.endsWith('.ts')) out.push(p);
  }
  return out;
}

describe('determinism guard', () => {
  const forbidden = [
    /Math\.random\s*\(/,
    /Date\.now\s*\(/,
    /new Date\s*\(/,
    /performance\.now\s*\(/,
    /setTimeout\s*\(/,
  ];
  it('shared/src contains no wall-clock or unseeded randomness', () => {
    const offenders: string[] = [];
    for (const file of listTs(srcDir)) {
      const text = fs.readFileSync(file, 'utf8');
      // strip line comments so documentation can mention the rule
      const code = text
        .split('\n')
        .map((l) => l.replace(/\/\/.*$/, ''))
        .join('\n');
      for (const re of forbidden) if (re.test(code)) offenders.push(`${path.relative(srcDir, file)}: ${re}`);
    }
    expect(offenders).toEqual([]);
  });
});
