import { describe, expect, it } from 'vitest';
import type { Block } from '../src/db/schema';
import { countText } from '../src/lib/words';

const b = (text: string, extra: Partial<Block> = {}) => ({ id: text, type: 'text', text, ...extra }) as Block;

describe('字數', () => {
  it('counts Chinese by character, English by word, punctuation as characters only', () => {
    expect(countText([b('今天，寫了 3.14 個 <b>well-known</b> bugs。')])).toEqual({ words: 8, chars: 25, paragraphs: 1 });
    expect(countText([b("I don't know")])).toEqual({ words: 3, chars: 10, paragraphs: 1 });
  });
  it('leaves empty blocks out, and takes in columns, tables and code', () => {
    expect(countText([b(''), b(' '), b('', { id: 'c', type: 'columns', columns: [[b('左')], [b('右邊')]] }), b('', { id: 't', type: 'table', rows: [['一', '二'], ['', 'x']] }), b('a < b', { type: 'code' })])).toEqual({ words: 8, chars: 9, paragraphs: 4 });
  });
  it('is nothing on an empty page', () => expect(countText([])).toEqual({ words: 0, chars: 0, paragraphs: 0 }));
});
