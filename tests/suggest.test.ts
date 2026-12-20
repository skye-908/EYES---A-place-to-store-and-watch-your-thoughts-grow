import { describe, expect, it } from 'vitest';
import type { Block } from '../src/db/schema';
import { sectionKeys, suggestLines } from '../src/lib/suggest';

let n = 0;
const b = (type: Block['type'], text: string, indent = 0): Block => ({ id: `b${n++}`, type, text, ...(indent ? { indent } : {}) });

// Pages made from the template 「地點」.
const place = (lines: string[]) => [b('h2', '互動地點1'), ...lines.map((l) => b('text', l)), b('h2', '互動地點2'), b('text', '>其他')];

describe('smart fill', () => {
  it('keys blocks by the heading above, and by their parent when indented', () => {
    const blocks = [b('text', 'intro'), b('h2', 'A'), b('bullet', 'x'), b('bullet', 'y', 1), b('h2', 'B'), b('text', 'z')];
    expect(sectionKeys(blocks)).toEqual(['', null, 'h2:A', 'h2:A>bullet:x', null, 'h2:B']);
  });

  it('suggests lines other pages have under the same heading, that this page does not have yet', () => {
    const peers = [place(['>預設', '>咖啡廳']), place(['>預設']), place(['>預設', '>公園'])].map((p) => p);
    const cur = place(['>']);
    const items = suggestLines(cur, 1, '>', peers);
    expect(items.map((i) => [i.text, i.count])).toEqual([
      ['>預設', 3],
      ['>咖啡廳', 1],
      ['>公園', 1],
    ]);
    // Only lines under 互動地點1: 「>其他」belongs to 互動地點2.
    expect(items.some((i) => i.text === '>其他')).toBe(false);
  });

  it('skips what the section already has, and what does not match', () => {
    const peers = [place(['>預設', '>咖啡廳'])];
    const cur = place(['>預設', '>']);
    expect(suggestLines(cur, 2, '>', peers).map((i) => i.text)).toEqual(['>咖啡廳']);
    expect(suggestLines(cur, 2, '>咖', peers).map((i) => i.text)).toEqual(['>咖啡廳']);
    expect(suggestLines(cur, 2, '>咖啡廳', peers)).toEqual([]);
    expect(suggestLines(cur, 2, '#', peers)).toEqual([]);
    expect(suggestLines(cur, 2, '', peers)).toEqual([]);
  });

  it('keeps the formatting of the suggested line', () => {
    const peers = [[b('h2', '互動地點1'), b('text', '&gt;<b>預設</b>')]];
    const cur = [b('h2', '互動地點1'), b('text', '&gt;')];
    expect(suggestLines(cur, 1, '>', peers)[0].html).toBe('&gt;<b>預設</b>');
  });
});
