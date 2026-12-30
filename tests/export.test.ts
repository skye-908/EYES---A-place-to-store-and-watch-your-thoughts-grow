import { strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { ZipEntry } from '../src/lib/anytype';
import { convertAnytype } from '../src/lib/anytype';
import { exportAnytype } from '../src/lib/anytypeExport';
import type { Exported } from '../src/lib/exportData';
import { runsOf } from '../src/lib/exportData';
import { convertNotion } from '../src/lib/notion';
import { exportNotion } from '../src/lib/notionExport';
import { madeSpace } from './fixtures/space';

const entries = (e: Exported): ZipEntry[] => [...e.texts.map((t) => ({ path: t.path, data: strToU8(t.text) })), ...e.files.map((f) => ({ path: f.path, data: Uint8Array.from([1, 2, 3]) }))];

it('reads inline text in stretches', () => {
  expect(runsOf('a<b>b<i>c</i></b><br>&lt;')).toEqual([{ text: 'a' }, { text: 'b', b: true }, { text: 'c', b: true, i: true }, { text: '\n' }, { text: '<' }]);
});

describe('to Anytype, and back', () => {
  const src = madeSpace();
  const out = exportAnytype(src);
  const c = convertAnytype(entries(out));
  const obj = (name: string) => c.objects.find((o) => o.name === name)!;
  const rel = (name: string) => c.relations.find((r) => r.name === name)!;

  it('keeps pages, types, properties and options', () => {
    expect(c.space.name).toBe('我的世界');
    expect(c.objects.map((o) => o.name).sort()).toEqual(['世界觀', '霧港: 海/邊', '角色', '林默', '雨森', '角色卡', '精選', '買紙'].sort());
    expect(c.report).toMatchObject({ missingFiles: 0, files: 1, types: 1 });
    expect(c.report.notes).toEqual([]);
    const hero = c.types.find((t) => t.name === '角色')!;
    expect(hero).toMatchObject({ icon: '🗡️', pluralName: '角色們' });
    expect(hero.relationKeys.map((k) => c.relations.find((r) => r.key === k)!.name)).toEqual(['陣營', '特徵', '生日', '搭檔', '力量']);
    expect(['陣營', '特徵', '生日', '搭檔', '力量'].map((n) => rel(n).format)).toEqual(['select', 'tag', 'date', 'object', 'number']);
    expect(rel('內部')).toBeUndefined();
    const lin = obj('林默');
    const label = (n: string, id: unknown) => rel(n).options.find((o) => o.id === id)!.label;
    expect(label('陣營', lin.relations[rel('陣營').key])).toBe('守望');
    expect((lin.relations[rel('特徵').key] as string[]).map((x) => label('特徵', x))).toEqual(['主角', '劍']);
    expect(lin.relations[rel('生日').key]).toBe(new Date(2000, 5, 3).getTime());
    expect(lin.relations[rel('搭檔').key]).toEqual([obj('雨森').id]);
    expect(lin.relations[rel('力量').key]).toBe(24);
    expect(lin.templateId).toBe(obj('角色卡').id);
    expect(obj('角色卡').relations.__defaultTemplate).toBe(true);
    expect(obj('買紙').relations.done).toBe(true);
  });

  it('keeps the blocks', () => {
    const a = src.objects.find((o) => o.id === 'world')!;
    const z = obj('世界觀');
    expect(z).toMatchObject({ icon: '🌍', cover: 'gradient:sea', description: '一段描述', isFavorite: true });
    const drop = new Set(['w24']); // its page is gone
    const want = a.blocks.filter((x) => !drop.has(x.id));
    // (The picture's caption is a line of its own there.)
    const got = z.blocks.filter((x) => x.text !== '地圖');
    expect(got.map((x) => x.type)).toEqual(want.map((x) => x.type));
    expect(got.map((x) => x.indent ?? 0)).toEqual(want.map((x) => x.indent ?? 0));
    const fix = (h: string) => h.replace(/data-mention="[^"]*"/g, 'M').replace(/ (target|rel)="[^"]*"/g, '');
    for (const [i, w] of want.entries()) if (!['file', 'set'].includes(w.type)) expect(fix(got[i].text)).toBe(fix(w.text).replace('<span data-color="red">紅<i>字</i></span>', '<span data-color="red">紅</span><span data-color="red"><i>字</i></span>'));
    const at = (id: string) => got[want.findIndex((x) => x.id === id)];
    expect(at('w1').color).toBe('blue');
    expect(at('w2')).toMatchObject({ bg: 'yellow', align: 'center' });
    expect(at('w8').checked).toBe(true);
    expect(at('w12').icon).toBe('⚠️');
    expect(at('w13').lang).toBe('python');
    expect(at('w15')).toMatchObject({ processor: 'image', width: 50 });
    expect(at('w16')).toMatchObject({ headerRow: true, rows: [['名', '值'], ['A', '<b>1</b>']] });
    expect(at('w17')).toMatchObject({ widths: [0.25, 0.75] });
    expect(at('w17').columns!.map((x) => x[0].text)).toEqual(['左', '右']);
    expect(at('w21').targetId).toBe(obj('霧港: 海/邊').id);
    const v = at('w22').views![0];
    expect(v).toMatchObject({ name: '守望', type: 'gallery', showCover: true, limit: 5, columns: [rel('陣營').key], sorts: [{ key: rel('生日').key, dir: 'desc' }] });
    expect(v.filters[0]).toMatchObject({ key: rel('陣營').key, op: 'eq', value: rel('陣營').options[0].id });
    expect(at('w22').targetId).toBe(obj('角色').id);
  });

  it('keeps sets, collections and the sidebar', () => {
    expect(obj('角色').setOf).toEqual([obj('林默').typeId]);
    expect(obj('精選').items).toEqual([obj('雨森').id, obj('霧港: 海/邊').id]);
    expect(c.widgets.map((w) => [w.kind, w.layout, w.limit])).toEqual([['object', 'tree', 6], ['type', 'compact', 8], ['recent', 'list', 6]]);
    expect(c.widgets[0].targetId).toBe(obj('世界觀').id);
  });
});

describe('to Notion, and back', () => {
  const out = exportNotion(madeSpace());
  const c = convertNotion(entries(out));
  const obj = (name: string) => c.objects.find((o) => o.name === name)!;
  const rel = (name: string) => c.relations.find((r) => r.name === name && !r.system)!;

  it('lays pages and databases out in folders', () => {
    const paths = out.texts.map((t) => t.path.replace(/ [0-9a-f]{32}/g, '')).sort();
    expect(paths).toEqual(['世界觀.md', '世界觀/角色.csv', '世界觀/角色/林默.md', '世界觀/角色/雨森.md', '世界觀/霧港 海 邊.md', '任務.csv', '任務/買紙.md', '精選.md'].sort());
    expect(out.files.map((f) => f.path.replace(/ [0-9a-f]{32}/g, ''))).toEqual(['世界觀/地圖 一.png']);
    expect(new Set([...out.texts, ...out.files].map((x) => x.path)).size).toBe(out.texts.length + out.files.length);
  });

  it('writes what Notion writes', () => {
    const md = out.texts.find((t) => t.path.startsWith('世界觀 ') && t.path.endsWith('.md') && !t.path.includes('/'))!.text;
    expect(md).toContain('從 **這裡** 開始，見 [霧港](');
    expect(md).toContain('3 \\* 4');
    expect(md).toContain('- 甲\n    - 甲之一\n\n        說明\n\n1. 先\n2. 後\n- [x] 寫大綱\n- 秘密\n\n    藏起來');
    expect(md).toContain('<aside>\n⚠️ 注意\n\n</aside>');
    expect(md).toContain('| 名 | 值 |\n| --- | --- |\n| A | **1** |');
    const csv = out.texts.find((t) => /角色 \w+\.csv$/.test(t.path))!.text;
    expect(csv).toMatch(/^\uFEFFName,陣營,特徵,生日,搭檔,力量\n林默,守望,"主角, 劍","June 3, 2000",雨森 \(.*\.md\),24\n雨森,旅人,,,,\n$/);
  });

  it('comes back with its pages, links, properties and picture', () => {
    const b = obj('世界觀').blocks;
    expect(b.map((x) => x.type)).toEqual(['quote', 'text', 'h2', 'bullet', 'bullet', 'text', 'numbered', 'numbered', 'todo', 'bullet', 'text', 'quote', 'callout', 'code', 'divider', 'file', 'table', 'text', 'text', 'latex', 'text', 'embed', 'link', 'link']);
    expect(b[1].text).toContain(`data-mention="${obj('霧港: 海/邊').id}"`);
    expect(b[5].indent).toBe(2);
    expect(b[13]).toMatchObject({ lang: 'python', text: 'a &lt; b\nc' });
    expect(b[23].targetId).toBe(obj('角色').id);
    expect(c.report).toMatchObject({ files: 1, missingFiles: 0 });
    expect(obj('林默').relations[rel('搭檔').key]).toEqual([obj('雨森').id]);
    expect(obj('林默').relations[rel('力量').key]).toBe(24);
    expect(obj('林默').blocks[0].text).toBe('沉默');
  });
});
