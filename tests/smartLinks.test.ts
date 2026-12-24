import { describe, expect, it } from 'vitest';
import type { EyesObject } from '../src/db/schema';
import { parseSmart, smartHits, smartValue } from '../src/lib/smartLinks';

const page = (id: string, name: string, blocks: unknown[] = [], extra = {}) => ({ id, name, blocks, ...extra }) as unknown as EyesObject;
const b = (id: string, type: string, text: string, extra = {}) => ({ id, type, text, ...extra });

describe('自動連結 targets', () => {
  it('a page or a heading in one', () => {
    expect(parseSmart(smartValue('obj_1'))).toEqual({ objectId: 'obj_1' });
    expect(parseSmart(smartValue('obj_1', 'b_2'))).toEqual({ objectId: 'obj_1', blockId: 'b_2' });
  });
  it('titles and H1–H3 (in columns too), not the text; the word itself first', () => {
    const hits = smartHits('賽琳', [
      page('a', '人物', [b('1', 'h2', '<b>賽</b>琳'), b('2', 'text', '賽琳'), b('3', 'columns', '', { columns: [[b('4', 'h3', '賽琳的過去')]] })]),
      page('b', '賽琳日記'),
      page('c', '賽琳'),
      page('d', '賽琳', [], { isArchived: true }),
      page('e', '範本', [b('5', 'h1', '賽琳')], { isTemplate: true }),
    ]);
    expect(hits.map((h) => h.value)).toEqual(['c', 'a#1', 'b', 'a#4']);
  });
});
