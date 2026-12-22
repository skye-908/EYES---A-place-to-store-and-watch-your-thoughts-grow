import { describe, expect, it } from 'vitest';
import { EN } from '../src/i18n/en';

// Every interface text (tx('…')) in the code has its English.
const sources = import.meta.glob('../src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

function keysIn(src: string): string[] {
  const out: string[] = [];
  const re = /\btx\(\s*'((?:[^'\\]|\\.)*)'/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) out.push(m[1].replace(/\\n/g, '\n').replace(/\\'/g, "'").replace(/\\\\/g, '\\'));
  return out;
}

describe('English', () => {
  it('has every interface text', () => {
    const missing: string[] = [];
    for (const [file, src] of Object.entries(sources)) {
      if (file.includes('/i18n/')) continue;
      for (const k of keysIn(src)) if (!(k in EN)) missing.push(`${file}: ${k}`);
    }
    expect(missing).toEqual([]);
  });

  it('keeps the placeholders of each text', () => {
    const bad = Object.entries(EN).filter(([zh, en]) => {
      const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
      return ph(zh) !== ph(en);
    });
    expect(bad).toEqual([]);
  });
});
