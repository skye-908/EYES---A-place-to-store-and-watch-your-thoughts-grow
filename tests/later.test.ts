import { describe, expect, it } from 'vitest';
import type { Block, EditTodo, EyesObject } from '../src/db/schema';
import { changedLater, doneLater, laterItems } from '../src/lib/blocks';
import { mergeObject, stampChanges } from '../src/lib/merge';
import { sanitizeInline, withoutLaterMarks } from '../src/lib/sanitize';
import { cloneBlock } from '../src/components/editor/blockClipboard';

const todo = (name: string, extra: Partial<EditTodo> = {}): EditTodo => ({ name, note: '', at: 1, ...extra });
const line = (id: string, text: string, extra: Partial<Block> = {}): Block => ({ id, type: 'text', text, ...extra });
const m = (id: string, t: string) => `<span data-later="${id}">${t}</span>`;

describe('稍後回來 on words', () => {
  const page = {
    blocks: [
      line('a', `前${m('one', '第一')}中${m('two', '<b>第二</b>')}後`, { editTodo: todo('整段') }),
      line('c', '', { type: 'columns', columns: [[line('d', m('three', '欄裡'))], [line('t', '', { type: 'table', rows: [[m('four', '格子'), 'x']] })]] }),
      line('e', m('gone', '沒有記錄')),
    ],
    later: { one: todo('第一'), two: todo('第二'), three: todo('欄裡'), four: todo('格子'), lost: todo('字已刪掉') },
  };

  it('lists the block and every mark in it, in columns and tables too; not words or records alone', () => {
    expect(laterItems(page).map((x) => [x.id, x.blockId])).toEqual([['a', 'a'], ['one', 'a'], ['two', 'a'], ['three', 'd'], ['four', 't']]);
  });

  it('one is done: only its mark goes, the words stay', () => {
    const next = { ...page, ...doneLater(page, 'two') };
    expect(next.blocks[0].text).toBe(`前${m('one', '第一')}中<b>第二</b>後`);
    expect(laterItems(next).map((x) => x.id)).toEqual(['a', 'one', 'three', 'four']);
    const cell = { ...page, ...doneLater(page, 'four') };
    expect(cell.blocks[1].columns![1][0].rows).toEqual([['格子', 'x']]);
    expect(laterItems({ ...page, ...doneLater(page, 'a') }).map((x) => x.id)).toEqual(['one', 'two', 'three', 'four']);
  });

  it('a change goes to the mark, or to the block', () => {
    expect(changedLater(page, 'one', todo('新'))).toEqual({ later: { ...page.later, one: todo('新') } });
    expect(changedLater(page, 'a', todo('新')).blocks![0].editTodo!.name).toBe('新');
  });

  it('marks are kept when saving, colours too, and left out of copies', () => {
    expect(sanitizeInline(m('one', '字'))).toBe(m('one', '字'));
    expect(sanitizeInline('<span data-later="a b">字</span>')).toBe('字');
    expect(withoutLaterMarks('<span data-later="x" data-color="red">字</span>')).toBe('<span data-color="red">字</span>');
    expect(cloneBlock(page.blocks[0]).text).toBe('前第一中<b>第二</b>後');
  });

  it('marks made on two devices are both kept, and one that is done stays done', () => {
    const base = { id: 'o', name: 'n', relations: {}, blocks: [], createdAt: 1, updatedAt: 1, clock: {}, later: { x: todo('x') } } as unknown as EyesObject;
    const edit = (patch: Partial<EyesObject>, t: number) => {
      const next = { ...base, ...patch, updatedAt: t };
      return { ...next, clock: stampChanges(base, next, t) };
    };
    const a = edit({ later: { x: todo('x'), a: todo('a') } }, 5);
    const b = edit({ later: { b: todo('b') } }, 6);
    expect(Object.keys(mergeObject(a, b).later!).sort()).toEqual(['a', 'b']);
    expect(Object.keys(mergeObject(b, a).later!).sort()).toEqual(['a', 'b']);
  });
});

describe('how a card shows', () => {
  it('a set in full, as a line or as a square, and back; its own views stay', async () => {
    const { cardShow, showCardAs } = await import('../src/lib/blocks');
    const set = line('s', '', { type: 'set', targetId: 'o', views: [{ id: 'v' }] as Block['views'] });
    expect(cardShow(set, true)).toBe('inline');
    const asLine = { ...set, ...showCardAs('line') };
    expect([asLine.type, cardShow(asLine, true)]).toEqual(['link', 'line']);
    const asTile = { ...asLine, ...showCardAs('tile') };
    expect(cardShow(asTile, true)).toBe('tile');
    const back = { ...asTile, ...showCardAs('inline') };
    expect([back.type, back.tile, back.views, cardShow(back, true)]).toEqual(['set', undefined, set.views, 'inline']);
    expect(cardShow(set, false)).toBe('line'); // its target is no set any more
  });
});
