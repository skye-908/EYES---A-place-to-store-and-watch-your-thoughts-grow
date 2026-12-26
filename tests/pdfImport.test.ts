import { describe, expect, it } from 'vitest';
import type { Block, Relation } from '../src/db/schema';
import { fillBlocks, fillsOf, matchSlots, propValue, sourcesOf, templateSlots } from '../src/lib/fillTemplate';
import { readEntries, type Entry } from '../src/lib/pdfEntries';
import { linesOf, plainChars, type PdfLine } from '../src/lib/pdfText';
import { htmlToText } from '../src/lib/sanitize';

/** Lines of a page 600 wide, 10 points tall; `#` centred and larger. `~`: the line is full. */
function doc(...pages: string[]): PdfLine[] {
  return pages.flatMap((p, n) => {
    let y = 80;
    return p.split('\n').flatMap((raw) => {
      y += 15;
      const head = raw.startsWith('#');
      const text = raw.replace(/^#|~$/, '');
      if (!text) return [];
      const w = text.length * 10;
      const x0 = head ? 300 - w / 2 : 40;
      return [{ text, size: head ? 12 : 10, x0, x1: raw.endsWith('~') ? 560 : x0 + w, y, page: n + 1, pageW: 600, pageH: 800 }];
    });
  });
}
const card = (title: string, name: string, age: number, about: string) => `#${title}\n\n${name}\n(小${name})\n\n“你好”\n\n歲數:${age}  性別:女\n外表: 藍色頭髮，戴著帽~\n子。\n能力: [飛行] Fly\n可以飛。\n簡介:\n${about}`;

describe('PDF text', () => {
  it('writes radicals as the characters they look like, and leaves punctuation', () => {
    expect(plainChars('⾊⽔⾼⾝⻑⻄，：')).toBe('色水高身長西，：');
  });
  it('puts the pieces of a line together, with the spaces seen between them', () => {
    const at = (str: string, x: number, y: number, width: number) => ({ str, transform: [10, 0, 0, 10, x, y], width });
    const lines = linesOf([at('歲數', 40, 700, 20), at(':14', 60, 700, 15), at(' ', 75, 700, 9), at('性別', 84, 700, 20), at('下一行', 40, 685, 30)], 1, 600, 800);
    expect(lines.map((l) => l.text)).toEqual(['歲數:14 性別', '下一行']);
  });
});

describe('entries', () => {
  const text = [`#人物表\n\n${card('一號', '阿明', 14, '第一段。')}\n\n#二號\n\n阿華\n(小阿華)`, `“你好”\n歲數:20  性別:男\n外表: 紅色頭髮。\n能力: [火] Fire\n會發火。\n簡介:\n很長的一行字~\n接著的字。\n新的一段。\n\n${card('三號', '阿美', 9, '她說:走吧。')}`];
  it('are found by their headings, over page breaks, with lines put back together', () => {
    const d = readEntries(doc(...text));
    expect(d.by).toBe('heading');
    // (The document's own title is not an entry: nothing is in it.)
    const es = d.entries.filter((e) => e.fields.length);
    expect(es.map((e) => e.title)).toEqual(['一號', '二號', '三號'].map((t, i) => (i ? t : expect.stringContaining(t))));
    expect(d.labels).toEqual(['歲數', '性別', '外表', '能力', '簡介']);
    expect(es[1].head).toEqual([{ key: 'line1', text: '阿華' }, { key: 'paren', text: '(小阿華)' }, { key: 'quote', text: '“你好”' }]);
    expect(es[0].fields[2]).toEqual({ label: '外表', inline: '藍色頭髮，戴著帽子。', body: [] });
    expect(es[1].fields[3]).toEqual({ label: '能力', inline: '[火] Fire', body: ['會發火。'] });
    expect(es[1].fields[4].body).toEqual(['很長的一行字接著的字。', '新的一段。']);
    expect(es[2].fields[4].body).toEqual(['她說:走吧。']); // a colon in the text is no label
  });
  it('one to a page, without the page numbers and running heads', () => {
    const page = (n: string) => doc(`姓名：${n}\n年齡：3\n備註\n好人`);
    const pages = ['甲', '乙', '丙'].flatMap((n, i) => [
      { text: '名冊', size: 8, x0: 40, x1: 60, y: 20, page: i + 1, pageW: 600, pageH: 800 },
      ...page(n).map((l) => ({ ...l, page: i + 1 })),
      { text: `- ${i + 1} -`, size: 8, x0: 290, x1: 310, y: 780, page: i + 1, pageW: 600, pageH: 800 },
    ]);
    const d = readEntries(pages, ['備註']);
    expect(d.by).toBe('page');
    expect(d.entries).toHaveLength(3);
    expect(d.entries[1]).toEqual({ title: '乙', head: [], fields: [{ label: '姓名', inline: '乙', body: [] }, { label: '年齡', inline: '3', body: [] }, { label: '備註', inline: '', body: ['好人'] }] });
  });
});

const b = (id: string, type: Block['type'], text = ''): Block => ({ id, type, text });
const template = [
  b('t1', 'h1', '👁 基本資訊'),
  b('t2', 'text', '<b>對象全名：</b>'),
  b('t3', 'quote'),
  b('t4', 'text', '性別：　年齡：'),
  b('t5', 'text', '<b>外表：</b>'),
  b('t6', 'h2', '異能力：'),
  b('t7', 'text', '【異能力描述】'),
  b('t8', 'h3', '討厭的事物'),
  b('t9', 'text'),
  b('t10', 'h1', '簡介'),
  b('t11', 'text'),
];
const entry: Entry = {
  title: '一號',
  head: [{ key: 'line1', text: '阿明' }],
  fields: [
    { label: '歲數', inline: '14', body: [] },
    { label: '性別', inline: '男', body: [] },
    { label: '身高', inline: '161cm', body: [] },
    { label: '外表', inline: '藍色 <帽子>', body: [] },
    { label: '能力', inline: '[飛行] Fly', body: ['可以飛。'] },
    { label: '簡介', inline: '', body: ['一。', '二。'] },
  ],
};
describe('filling a template', () => {
  const slots = templateSlots(template);
  const labels = entry.fields.map((f) => f.label);
  const ids = sourcesOf([entry], labels).map((s) => s.id);
  const map = matchSlots([{ id: 'line1', names: ['姓名'] }, ...labels.map((l) => ({ id: `field:${l}`, names: [l] }))], slots);
  it('finds its places, and which part goes in which by name', () => {
    expect(slots.map((s) => s.name)).toEqual(['👁 基本資訊', '對象全名', '性別', '年齡', '外表', '異能力', '異能力描述', '討厭的事物', '簡介']);
    expect(map).toEqual({ line1: 'slot:t2:0', 'field:歲數': 'slot:t4:1', 'field:性別': 'slot:t4:0', 'field:外表': 'slot:t5:0', 'field:能力': 'slot:t6:0', 'field:簡介': 'slot:t10:0' });
  });
  it('puts the values there; what has no place goes to the end', () => {
    const copy = template.map((x) => ({ ...x, id: `c${x.id}`, tpl: x.id }));
    const out = fillBlocks(copy, fillsOf(entry, { ...map, 'field:身高': 'end' }, ids, map));
    expect(out.map((x) => [x.type, htmlToText(x.text)])).toEqual([
      ['h1', '👁 基本資訊'],
      ['text', '對象全名：'],
      ['quote', '阿明'],
      ['text', '性別：男　年齡：14'],
      ['text', '外表：藍色 <帽子>'],
      ['h2', '異能力：[飛行] Fly'],
      ['text', '可以飛。'],
      ['h3', '討厭的事物'],
      ['text', ''],
      ['h1', '簡介'],
      ['text', '一。'],
      ['text', '二。'],
      ['text', '身高：161cm'],
    ]);
    expect(out[4].text).toBe('<b>外表：</b>藍色 &lt;帽子&gt;');
    expect(out[2].tpl).toBe('t3');
    expect(new Set(out.map((x) => x.id)).size).toBe(out.length);
  });
  it('two parts in one place: the second keeps its name', () => {
    const out = fillBlocks(template, fillsOf(entry, { 'field:外表': 'slot:t5:0', 'field:身高': 'slot:t5:0' }, ids, map));
    expect(out.slice(4, 6).map((x) => htmlToText(x.text))).toEqual(['外表：藍色 <帽子>', '身高：161cm']);
  });
  it('makes values of the kind a property has', () => {
    const as = (format: Relation['format'], text: string) => propValue(text, { format } as Relation, (l) => `id:${l}`);
    expect(as('number', '161cm')).toBe(161);
    expect(as('tag', '冒險，水、運動')).toEqual(['id:冒險', 'id:水', 'id:運動']);
    expect(as('select', '男')).toBe('id:男');
    expect(as('date', '2026年3月1日')).toBe(new Date(2026, 2, 1, 12).getTime());
    expect(as('date', '不詳')).toBeNull();
  });
});
