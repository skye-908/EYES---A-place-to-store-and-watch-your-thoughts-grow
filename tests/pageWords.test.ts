import { describe, expect, it } from 'vitest';
import type { Block, EyesObject } from '../src/db/schema';
import { findWords, replaceInBlocks, setsWith, wordColours } from '../src/lib/pageWords';
import { mergeObject, stampChanges } from '../src/lib/merge';

const text = (t: string, more: Partial<Block> = {}): Block => ({ id: t.slice(0, 6), type: 'text', text: t, ...more });
const at = (t: string, words: string[], whole?: boolean) => findWords(t, words, whole).map((h) => [h.from, h.word]);

describe('findWords', () => {
  it('Chinese anywhere, the longest first', () => {
    expect(at('賽琳和賽琳娜，賽琳。', ['賽琳', '賽琳娜'])).toEqual([[0, '賽琳'], [3, '賽琳娜'], [7, '賽琳']]);
  });
  it('a word of letters only on its own, unless a part of one was selected', () => {
    expect(at("Ash's ashes: Ashes, Ash和Ash", ['Ash'])).toEqual([[0, 'Ash'], [20, 'Ash'], [24, 'Ash']]);
    expect(at('Ashes Ash', ['Ash'], false)).toEqual([[0, 'Ash'], [6, 'Ash']]);
    expect(at('第1章、第10章', ['第1'])).toEqual([[0, '第1']]);
  });
});

describe('全域編輯', () => {
  it('keeps how each is written, also half bold', () => {
    const r = replaceInBlocks([text('甲<b>賽</b>琳，<span data-color="red">賽琳</span><i>&amp;賽琳</i>')], '賽琳', '艾達&lt;');
    expect(r.n).toBe(3);
    expect(r.blocks[0].text).toBe('甲<b>艾達&amp;lt;</b>，<span data-color="red">艾達&amp;lt;</span><i>&amp;艾達&amp;lt;</i>');
  });
  it('in tables, columns and code; not over a line break, nor the names of pages, formulas and sites', () => {
    const blocks = [
      text('A', { rows: [['賽琳', '無']] }),
      text('B', { type: 'columns', columns: [[text('賽琳')], [text('別的')]] }),
      text('賽琳', { type: 'code' }),
      text('賽<br>琳 <span class="mention" data-mention="x">賽琳</span>'),
      text('賽琳', { type: 'latex' }),
      text('賽琳', { type: 'bookmark' }),
    ];
    const r = replaceInBlocks(blocks, '賽琳', '');
    expect(r.n).toBe(3);
    expect(r.blocks[0].rows).toEqual([['', '無']]);
    expect(r.blocks[1].columns![0][0].text).toBe('');
    expect(r.blocks.slice(3)).toEqual(blocks.slice(3));
    expect(r.blocks[3]).toBe(blocks[3]);
  });
});

describe('變色文字', () => {
  const obj = (id: string, more: Partial<EyesObject> = {}) => ({ id, typeId: 'page', name: id, blocks: [], relations: {}, lastOpenedAt: 0, createdAt: 1, updatedAt: 1, ...more }) as unknown as EyesObject;
  const page = obj('p');
  it('only in the collection it was set in', () => {
    const inIt = obj('c1', { items: ['p'], wordColors: { 賽琳: 'red' } });
    const other = obj('c2', { items: ['q'], wordColors: { 別人: 'blue' } });
    expect(wordColours(page, [page, inIt, other])).toEqual({ 賽琳: 'red' });
    expect(wordColours(obj('q'), [page, inIt, other])).toEqual({ 別人: 'blue' });
    expect(wordColours(obj('r'), [page, inIt, other])).toEqual({});
    expect(wordColours(inIt, [page, inIt, other])).toEqual({ 賽琳: 'red' });
  });
  it('a set of its type holds it; in two, the one last opened; not one in the bin', () => {
    const set = obj('s', { setOf: ['page'], wordColors: { 甲: 'red', 乙: 'red' }, lastOpenedAt: 1 });
    const col = obj('c', { items: ['p'], wordColors: { 甲: 'blue' }, lastOpenedAt: 2 });
    const bin = obj('b', { items: ['p'], wordColors: { 丙: 'blue' }, isArchived: true });
    expect(setsWith(page, [set, bin, col]).map((o) => o.id)).toEqual(['c', 's']);
    expect(wordColours(page, [set, bin, col])).toEqual({ 甲: 'blue', 乙: 'red' });
  });
  it('words added on two devices are both kept, and one taken out stays out', () => {
    const base = obj('c', { items: [], wordColors: { 舊: 'red' }, clock: {} });
    const edit = (wordColors: EyesObject['wordColors'], t: number) => {
      const next = { ...base, wordColors, updatedAt: t };
      return { ...next, clock: stampChanges(base, next, t) };
    };
    const a = edit({ 舊: 'red', 甲: 'blue' }, 10);
    const b = edit({ 乙: 'lime' }, 20);
    expect(mergeObject(a, b).wordColors).toEqual({ 甲: 'blue', 乙: 'lime' });
    expect(mergeObject(b, a).wordColors).toEqual({ 甲: 'blue', 乙: 'lime' });
  });
});
