import { describe, expect, it } from 'vitest';
import type { EyesObject, ObjectType, Relation } from '../src/db/schema';
import { answer } from '../src/lib/ask';
import { countAnswer } from '../src/lib/stats';

const NOW = new Date(2026, 11, 26, 15).getTime(); // a Saturday
const DAY = 864e5;
const type = (id: string, name: string, layout = 'basic') => ({ id, name, layout }) as unknown as ObjectType;
const types = new Map([type('s:type:page', '頁面'), type('char', '角色'), type('place', '地點'), type('task', '任務', 'todo'), type('book', 'Book')].map((t) => [t.id, t]));
const rel = (key: string, name: string, format: Relation['format'], options: string[] = []) => ({ key, name, format, options: options.map((label) => ({ id: `${key}-${label}`, label, color: 'red' })) }) as unknown as Relation;
const relations = new Map([rel('el', '元素', 'select', ['火', '冰', '風']), rel('st', '狀態', 'select', ['進行中', '已封存']), rel('hp', '體力', 'progress'), rel('pal', '朋友', 'object')].map((r) => [r.key, r]));
const make = (id: string, name: string, typeId: string, props: Record<string, unknown> = {}, more: Partial<EyesObject> = {}): EyesObject =>
  ({ id, name, typeId, description: '', relations: props, links: [], lastOpenedAt: 0, createdAt: NOW - 100 * DAY, updatedAt: NOW - 100 * DAY, blocks: [{ id: `${id}b`, type: 'text', text: '' }], ...more }) as unknown as EyesObject;
const text = (t: string) => ({ blocks: [{ id: 'x', type: 'text', text: t }] }) as Partial<EyesObject>;
const all = [
  make('a', '小明', 'char', { el: 'el-火', st: 'st-進行中', hp: 80 }, { ...text('紅髮的<b>少年</b>'), lastOpenedAt: 5 }),
  make('b', '小華', 'char', { el: 'el-火', hp: 40 }, { createdAt: NOW - DAY, updatedAt: NOW - DAY }),
  make('c', '小雪', 'char', { el: 'el-冰', st: 'st-進行中', hp: 0 }, text('兩個字')),
  make('d', '無名', 'char'),
  make('p', '月光港', 's:type:page', { st: 'st-進行中' }, { ...text('港口 is here'), createdAt: NOW - 2000, updatedAt: NOW }),
  make('t1', '買菜', 'task', { done: true }),
  make('t2', '洗衣', 'task', { done: false }),
  make('k', 'Dune', 'book'),
  make('list', '主角群', 's:type:page', {}, { items: ['a', 'c', 'gone'] }),
  make('old', '舊人', 'char', { el: 'el-火' }, { isArchived: true }),
  make('tpl', '範本', 'char', { el: 'el-火' }, { isTemplate: true }),
];
const s = { all, objects: new Map(all.map((o) => [o.id, o])), types, relations, backlinks: new Map<string, string[]>() };
const ask = (q: string) => countAnswer(q, s, NOW);

describe('桌寵: how many', () => {
  it.each([
    ['有多少個角色？', 4, 'a,b,c,d'],
    ['角色有幾個', 4, 'a,b,c,d'],
    ['EYES 裡總共有幾位角色呢？', 4, 'a,b,c,d'],
    ['How many books do I have?', 1, 'k'],
    ['火元素的角色有幾個？', 2, 'a,b'],
    ['冰角色有多少', 1, 'c'],
    ['有幾個進行中的角色', 2, 'a,c'],
    ['狀態是進行中的有多少個', 3, 'a,c,p'],
    ['主角群裡有多少角色', 2, 'a,c'],
    ['有多少個紅髮的角色', 1, 'a'],
    ['今天新增了幾個頁面？', 1, 'p'],
    ['這週新增了幾個角色', 1, 'b'],
    ['最近 2 天編輯了多少條目', 2, 'b,p'],
    ['最近 2 天編輯了多少頁面', 1, 'p'],
    ['頁面有多少個？', 2, 'list,p'],
    ['有多少個角色頁面', 4, 'a,b,c,d'],
    ['主角群裡有多少頁面', 2, 'a,c'],
    ['How many Books?', 1, 'k'],
    ['火 角色有多少個？', 2, 'a,b'],
    ['火 How many 角色?', 2, 'a,b'],
    ['還有多少任務沒完成', 1, 't2'],
    ['完成了幾個任務', 1, 't1'],
    ['有多少個角色填了體力', 3, 'a,b,c'],
  ])('%s', (q, n, ids) => {
    const a = ask(q);
    expect(a?.n).toBe(n);
    expect([...a!.ids].sort().join()).toBe(ids);
  });
  it('by a property, the most first, those without it last', () => {
    for (const q of ['每種元素有多少角色', '角色的元素分佈', '統計角色的元素']) {
      const a = ask(q)!;
      expect(a.by).toBe('元素');
      expect(a.bars!.map((b) => [b.label, b.n])).toEqual([['火', 2], ['冰', 1], ['沒有元素', 1]]);
    }
    // Each can be asked about.
    const again = ask(ask('角色的元素分佈')!.bars![0].ask!)!;
    expect([again.n, again.bars]).toEqual([2, undefined]);
  });
  it('everything, by type', () => {
    for (const q of ['統計', '總共有多少條目', '每個類型有多少', 'How many entries do I have?', '總共有多少條目？']) {
      const a = ask(q)!;
      expect([a.n, a.what]).toEqual([9, '']);
      expect(a.bars![0]).toMatchObject({ label: '角色', n: 4 });
      expect(a.fresh).toBe(2);
    }
  });
  it('numbers: 0 counts, an empty one does not', () => {
    const a = ask('角色的平均體力是多少')!;
    expect(a.sums).toEqual({ name: '體力', filled: 3, sum: 120, avg: 40, min: 0, max: 80 });
    expect(ask('體力最低的角色')!.ids).toEqual(['c', 'b', 'a']);
    expect(ask('體力最高的角色')!.ids).toEqual(['a', 'b', 'c']);
  });
  it('words', () => {
    expect(ask('小雪有多少字')).toMatchObject({ words: 3, ids: ['c'] });
    expect(ask('總共寫了多少字')!.words).toBe(12);
    expect(ask('字數最多的角色')!.ids.slice(0, 2)).toEqual(['a', 'c']);
  });
  it('leaves the other questions to the search', async () => {
    for (const q of ['月光港在哪裡？', '幾何學', '小明跟什麼有關', '有多少個外星人', '最高峰', '小雪']) expect(ask(q)).toBeNull();
    expect(await answer('有多少頁面提到紅髮？', s)).toMatchObject({ kind: 'find', term: '紅髮' });
    expect(await answer('小明有幾個關聯？', s)).toMatchObject({ kind: 'related', of: 'a' });
    expect(await answer('有多少個角色？', s)).toMatchObject({ kind: 'count', n: 4 });
  });
  it('everything, as the button asks it, in both languages', () => {
    for (const q of ['統計全部', 'Count everything']) expect(ask(q)?.by, q).toBeTruthy();
  });
});
