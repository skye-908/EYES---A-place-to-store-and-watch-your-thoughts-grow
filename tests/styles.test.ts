// Two ways to write a rule that made every change of page slow: see each.
import { expect, it } from 'vitest';

const files = import.meta.glob<string>('../src/styles/*.css', { query: '?raw', import: 'default', eager: true });
const css = Object.values(files)
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');

it('reads the styles', () => {
  expect(Object.keys(files).length).toBeGreaterThan(2);
  expect(css.length).toBeGreaterThan(50_000);
});
it('a highlight is said of what it is in, not of everything (each view transition styled the whole page anew)', () => {
  expect(css.match(/(^|[\s,}])::highlight\(/g)).toBeNull();
});
it('no children are chosen by a part of a class name (any class changed styled all in it anew)', () => {
  expect(css.match(/\[class[*^$~|]?=[^\]]*\][^,{]*[ >]\s*(\*|:not\()/g)).toBeNull();
});
