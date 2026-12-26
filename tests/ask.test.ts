import { describe, expect, it } from 'vitest';
import type { EyesObject, Relation } from '../src/db/schema';
import { answer, readQuestion, type AskSpace } from '../src/lib/ask';
import { computeLinks } from '../src/lib/query';

const find = (term: string) => ({ kind: 'find', term });
const related = (term: string) => ({ kind: 'related', term });
const between = (a: string, b: string) => ({ kind: 'between', a, b });

describe('桌寵: what is asked', () => {
  it.each([
    ['月光港', find('月光港')],
    ['有沒有提過月光港？', find('月光港')],
    ['我之前有沒有寫過月光港', find('月光港')],
    ['月光港在哪裡？', find('月光港')],
    ['請問月光港在哪一頁', find('月光港')],
    ['有月光港嗎？', find('月光港')],
    ['EYES裡面有沒有關於月光港的資料', find('月光港')],
    ['幫我找月光港的筆記', find('月光港')],
    ['哪裡提到月光港', find('月光港')],
    ['月光港是什麼', find('月光港')],
    ['有栖川', find('有栖川')],
    ['Where is Moon Harbour?', find('Moon Harbour')],
    ['Do I have anything about Moon Harbour?', find('Moon Harbour')],
    ['月光港跟什麼有關？', related('月光港')],
    ['什麼跟月光港有關', related('月光港')],
    ['有哪些頁面跟月光港相關？', related('月光港')],
    ['月光港的關聯在哪裡', related('月光港')],
    ['月光港的關聯', related('月光港')],
    ['月光港有哪些連結', related('月光港')],
    ['它跟什麼有關？', related('它')],
    ['跟什麼有關？', related('')],
    ['What is Moon Harbour related to?', related('Moon Harbour')],
    ['「月光港」跟什麼有關？', related('月光港')],
    ['小明和月光港有什麼關係？', between('小明', '月光港')],
    ['小明跟月光港的關係', between('小明', '月光港')],
    ['小明跟月光港有關係嗎', between('小明', '月光港')],
    ['How are Ming and Moon Harbour related?', between('Ming', 'Moon Harbour')],
  ])('%s', (raw, q) => expect(readQuestion(raw).q).toEqual(q));
});

const rel = (key: string, name: string, format: Relation['format'], options: Relation['options'] = []) => ({ key, name, format, options }) as Relation;
const relations = new Map([rel('friend', '朋友', 'object'), rel('mood', '心情', 'tag', [{ id: 'm1', label: '平靜', color: 'blue' }])].map((r) => [r.key, r]));
function make(id: string, name: string, lines: string[] = [], more: Partial<EyesObject> = {}): EyesObject {
  const o = { id, name, typeId: 't', description: '', relations: {}, links: [], lastOpenedAt: 0, blocks: lines.map((text, i) => ({ id: `${id}-${i}`, type: 'text', text })), ...more } as unknown as EyesObject;
  o.links = computeLinks(o, relations);
  return o;
}
function space(...all: EyesObject[]): AskSpace {
  const backlinks = new Map<string, string[]>();
  for (const o of all) if (!o.isArchived) for (const l of o.links) backlinks.set(l, [...(backlinks.get(l) ?? []), o.id]);
  return { all, objects: new Map(all.map((o) => [o.id, o])), types: new Map(), relations, backlinks };
}
const s = space(
  make('ming', '小明', ['住在<b>月光</b>港的人', '別的'], { relations: { friend: ['hua'], mood: ['m1'] } }),
  make('hua', '小華', ['喜歡海']),
  make('port', '月光港', ['<span data-mention="hua">@小華</span> 常來']),
  make('diary', '遊記', ['今天去了月光港，遇到小明']),
  make('list', '名單', [], { items: ['ming', 'port'] }),
  make('old', '月光港舊稿', [], { isArchived: true }),
  make('tpl', '月光港範本', [], { isTemplate: true }),
);

describe('桌寵: the answer', () => {
  it('finds titles, text over formatting, and properties; not the bin or templates', async () => {
    const a = await answer('月光港在哪裡？', s);
    expect(a).toMatchObject({ kind: 'find', term: '月光港', of: 'port' });
    if (a.kind !== 'find') return;
    expect(a.found.map((f) => f.id).sort()).toEqual(['diary', 'ming', 'port']);
    expect(a.found[0]).toMatchObject({ id: 'port', title: true });
    expect(a.found.find((f) => f.id === 'ming')!.places).toEqual([{ blockId: 'ming-0', prop: undefined, text: '住在月光港的人' }]);
    expect(await answer('有沒有平靜', s)).toMatchObject({ found: [{ id: 'ming', places: [{ prop: '心情', text: '平靜' }] }] });
  });
  it('says how pages are linked, and who only mentions the name', async () => {
    const a = await answer('小華跟什麼有關？', s);
    expect(a).toEqual({ kind: 'related', of: 'hua', named: [], ties: [{ id: 'ming', how: ['它的「朋友」填了這頁'] }, { id: 'port', how: ['它的內文連到這頁'] }] });
    const b = await answer('它跟什麼有關？', s, 'ming');
    expect(b).toMatchObject({ kind: 'related', of: 'ming', ties: [{ id: 'hua', how: ['「朋友」裡填了它'] }, { id: 'list', how: ['這頁收在它裡面'] }], named: [{ id: 'diary' }] });
  });
  it('says what two pages have in common', async () => {
    expect(await answer('小明跟月光港有什麼關係', s)).toMatchObject({ kind: 'between', a: 'ming', b: 'port', direct: [], common: [{ id: 'hua' }, { id: 'list' }], together: [{ id: 'diary' }] });
    expect(await answer('小明跟小華有什麼關係', s)).toMatchObject({ direct: ['「朋友」裡填了它'] });
  });
  it('says when there is nothing, and what may have been meant', async () => {
    expect(await answer('有沒有寫過火星？', s)).toEqual({ kind: 'none', term: '火星', near: [] });
    expect(await answer('小華最喜歡的顏色', s)).toMatchObject({ kind: 'none', near: ['hua'] });
  });
  it('a title typed as it is is that page, whatever words are in it', async () => {
    const t = space(make('x', '誰在哪裡'), make('y', '找到你'), make('z', '光和影'), make('w', '光'));
    expect(await answer('光和影有什麼關聯', t)).toMatchObject({ kind: 'related', of: 'z' });
    expect(await answer('誰在哪裡', t)).toMatchObject({ kind: 'find', of: 'x' });
    expect(await answer('找到你在哪裡', t)).toMatchObject({ kind: 'find', term: '找到你', of: 'y' });
  });
});
