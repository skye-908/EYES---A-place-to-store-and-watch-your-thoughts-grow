import { describe, expect, it } from 'vitest';
import { readExportSync } from '../src/lib/anytypeZip';
import { decodeEntities, find, parseHtml, textOf } from '../src/lib/htmlTree';
import { convertNotion } from '../src/lib/notion';
import { dates, oneDate, oneNumber } from '../src/lib/notionFormat';
import { parseCsv } from '../src/lib/notionMd';
import { ID, htmlFiles, mdFiles, nestedZip, zipOf } from './fixtures/notionExport';

const T = 1_800_000_000_000;
const open = (z: Uint8Array) => readExportSync([{ name: 'Export.zip', data: z.buffer.slice(z.byteOffset, z.byteOffset + z.byteLength) as ArrayBuffer }]);
const day = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();

describe('reading', () => {
  it('HTML as it is nested', () => {
    const r = parseHtml('<style>a > b {}</style><p id="x">一<div class="indented a"><p>二&amp;&#x27;</p></div></p><br/>三');
    const p = find(r, (e) => e.tag === 'p')!;
    expect(textOf(p)).toBe("一二&'");
    expect(find(p, (e) => e.tag === 'div')!.classes).toEqual(['indented', 'a']);
    expect(decodeEntities('&nbsp;&foo;&#20013;')).toBe('\u00a0&foo;中');
  });
  it('dates, numbers and CSV', () => {
    expect(oneDate('@June 3, 2024 12:05 AM (GMT+8)')).toBe(day(2024, 6, 3, 0, 5));
    expect(oneDate('2024年6月3日 下午 2:30')).toBe(day(2024, 6, 3, 14, 30));
    expect(oneDate('13/02/2024')).toBe(day(2024, 2, 13));
    expect(oneDate('第 3 章')).toBeNull();
    expect(dates('June 3, 2024 10:00 AM → 11:30 AM')).toEqual([day(2024, 6, 3, 10), day(2024, 6, 3, 11, 30)]);
    expect([oneNumber('$1,234.5'), oneNumber('45%'), oneNumber('-3'), oneNumber('3 個')]).toEqual([1234.5, 45, -3, null]);
    expect(parseCsv('a,"b\n""c"""\r\n1,\n')).toEqual([['a', 'b\n"c"'], ['1', '']]);
  });
});

describe('Notion, HTML', () => {
  const c = convertNotion(open(nestedZip(htmlFiles())), { now: T });
  const obj = (n: number) => c.objects.find((o) => o.id === `ntn_${ID(n)}`)!;
  const rel = (name: string) => c.relations.find((r) => r.name === name && !r.system)!;

  it('brings every page and database once', () => {
    expect(c.objects.map((o) => o.name).sort()).toEqual(['世界觀', '霧港', '角色', '林默', '雨森', '待辦筆記', '讀書', '挪威的森林'].sort());
    expect(c.report).toMatchObject({ sets: 2, files: 2, missingFiles: 0 });
    expect(obj(1).icon).toBe('🌍');
  });

  it('keeps the blocks', () => {
    const b = obj(1).blocks;
    expect(b.map((x) => x.type)).toEqual(['text', 'h2', 'bullet', 'bullet', 'numbered', 'todo', 'text', 'toggle', 'text', 'quote', 'callout', 'divider', 'code', 'file', 'bookmark', 'link', 'columns', 'latex', 'table', 'embed', 'toc', 'link']);
    expect(b[0].text).toBe(
      `故事從 <b>這裡</b> 開始，見 <span data-mention="ntn_${ID(2)}" contenteditable="false">霧港</span>。<span data-color="red">紅</span><span data-bg="yellow">黃底</span> <u>底線</u> <a href="https://example.org/a?b=1&amp;c=2">外部</a>`,
    );
    expect(b[1]).toMatchObject({ text: '第一章', color: 'blue' });
    expect(b[3]).toMatchObject({ text: '甲之一', indent: 1 });
    expect(b[5]).toMatchObject({ text: '寫大綱', checked: true });
    expect(b[6]).toMatchObject({ text: '補充', indent: 1 });
    expect(b[8]).toMatchObject({ text: '藏起來的字', indent: 1 });
    expect(b[9].text).toBe('引言<br>第二行');
    expect(b[10]).toMatchObject({ text: '注意 <i>這裡</i>', icon: '⚠️', bg: 'grey' });
    expect(b[12]).toMatchObject({ text: 'const a = 1 &lt; 2;\nlet b;', lang: 'javascript' });
    expect(b[13]).toMatchObject({ processor: 'image', width: 50, text: '地圖' });
    expect(b[14]).toMatchObject({ text: '範例', desc: '說明', url: 'https://example.org/' });
    expect(b[15].targetId).toBe(`ntn_${ID(2)}`);
    expect(b[16].columns!.map((x) => x[0].text)).toEqual(['左', '右']);
    expect(b[16].widths).toEqual([0.25, 0.75]);
    expect(b[17].text).toBe('x^2');
    expect(b[18]).toMatchObject({ headerRow: true, rows: [['名', '值'], ['A', '<b>1</b>']] });
    expect(b[19].processor).toBe('youtube');
    expect(new Set(b.map((x) => x.id)).size).toBe(b.length);
    expect(obj(2).blocks[0].text).toContain(`data-mention="ntn_${ID(4)}"`);
  });

  it('makes a database a type and a set, with the kinds of its properties', () => {
    const set = obj(3);
    const type = c.types.find((t) => t.id === set.setOf![0])!;
    expect(type).toMatchObject({ name: '角色', icon: '👥' });
    expect(['陣營', '標籤', '年齡', '生日', '存活', '搭檔'].map((n) => rel(n).format)).toEqual(['select', 'tag', 'number', 'date', 'checkbox', 'object']);
    expect(rel('標籤').options.map((o) => [o.label, o.color])).toEqual([['主角', 'pink'], ['劍', 'grey']]);
    const lin = obj(4);
    expect(lin.typeId).toBe(type.id);
    expect(lin.relations[rel('陣營').key]).toBe(rel('陣營').options[0].id);
    expect(lin.relations[rel('年齡').key]).toBe(24);
    expect(lin.relations[rel('生日').key]).toBe(day(2000, 6, 3));
    expect(lin.relations[rel('生日（結束）').key]).toBe(day(2000, 6, 5));
    expect(lin.relations[rel('存活').key]).toBe(true);
    expect(lin.relations[rel('搭檔').key]).toEqual([`ntn_${ID(5)}`]);
    expect(obj(5).relations[rel('存活').key]).toBe(false);
    expect(lin.createdAt).toBe(day(2023, 1, 2, 21, 30));
    expect(lin.blocks.map((b) => b.type)).toEqual(['file', 'text']);
  });

  it('an inline database, and another view of it', () => {
    const b = obj(6).blocks;
    expect(b.map((x) => [x.type, x.targetId])).toEqual([['set', `ntn_${ID(7)}`], ['set', `ntn_${ID(7)}`]]);
    expect(obj(7).views!.map((v) => v.type)).toEqual(['grid', 'kanban']);
    expect(obj(8).typeId).toBe(obj(7).setOf![0]);
  });

  it("the pages at the top are the sidebar, in Notion's order", () => {
    expect(c.widgets.map((w) => w.targetId ?? w.kind)).toEqual([`ntn_${ID(6)}`, `ntn_${ID(1)}`, 'recent']);
    expect(c.widgets[1].layout).toBe('tree');
  });

  it('gives the same ids again', () => {
    const again = convertNotion(open(zipOf(htmlFiles())), { now: T + 5, spaceId: c.space.id });
    expect(again.objects.map((o) => [o.id, o.blocks.map((b) => b.id)])).toEqual(c.objects.map((o) => [o.id, o.blocks.map((b) => b.id)]));
    expect(again.relations.map((r) => r.id)).toEqual(c.relations.map((r) => r.id));
  });
});

describe('Notion, Markdown & CSV', () => {
  const c = convertNotion(open(zipOf(mdFiles())), { now: T });
  const obj = (name: string) => c.objects.find((o) => o.name === name)!;
  const rel = (name: string) => c.relations.find((r) => r.name === name && !r.system)!;

  it('keeps the blocks', () => {
    const b = obj('世界觀').blocks;
    expect(b.map((x) => x.type)).toEqual(['text', 'h2', 'bullet', 'bullet', 'numbered', 'todo', 'callout', 'quote', 'code', 'file', 'table', 'divider', 'latex', 'link', 'link', 'bookmark']);
    expect(b[0].text).toBe(`故事從 <b>這裡</b> 開始，見 <span data-mention="ntn_${ID(2)}" contenteditable="false">霧港</span>。`);
    expect(b[3].indent).toBe(1);
    expect(b[5]).toMatchObject({ text: '寫大綱', checked: true });
    expect(b[6]).toMatchObject({ icon: '⚠️', text: '注意 <i>這裡</i>' });
    expect(b[8]).toMatchObject({ lang: 'jsx', text: 'const a = 1;\n\n# 不是標題' });
    expect(b[10]).toMatchObject({ headerRow: true, rows: [['名', '值'], ['A', '<b>1</b>']] });
    expect(b[12].text).toBe('x^2');
    expect(b[14].targetId).toBe(`ntn_${ID(3)}`);
  });

  it('tells the kinds of properties from their values, and rows without a page', () => {
    expect(['陣營', '標籤', '年齡', '生日', '存活', '搭檔', '備註'].map((n) => rel(n).format)).toEqual(['select', 'tag', 'number', 'date', 'checkbox', 'object', 'text']);
    expect(obj('林默').blocks.map((b) => b.text)).toEqual(['沉默的人：不是屬性']);
    expect(obj('林默').relations[rel('搭檔').key]).toEqual([`ntn_${ID(5)}`]);
    expect(obj('林默').relations[rel('備註').key]).toBe('第一行\n第二行 "引號"');
    expect(obj('沒有頁面的人').relations[rel('年齡').key]).toBe(30);
    expect(c.objects.filter((o) => o.typeId === obj('角色').setOf![0])).toHaveLength(4);
  });
});

it('says so when there is nothing of Notion in it', () => {
  expect(() => convertNotion([{ path: 'a.txt', data: new Uint8Array(1) }])).toThrow(/Notion/);
});
