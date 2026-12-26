import { describe, expect, it } from 'vitest';
import type { EyesObject } from '../src/db/schema';
import { parentOf } from '../src/lib/parent';
import { stepTab, type Tab } from '../src/state/tabs';

const o = (id: string, lastOpenedAt = 0, more: Partial<EyesObject> = {}) => ({ id, typeId: 'page', lastOpenedAt, ...more }) as EyesObject;
const space = (...list: EyesObject[]) => new Map(list.map((x) => [x.id, x]));

describe('the page above another', () => {
  const objects = space(o('a'), o('c1', 1, { items: ['a'] }), o('c2', 5, { items: ['a'] }), o('p', 9), o('q', 3), o('byType', 9, { setOf: ['page'] }), o('all', 99, { setOf: [] }));
  const links = new Map([['a', ['p', 'q']]]);
  it('is the collection it was opened from, else the one it is in that was opened last', () => {
    expect(parentOf('a', objects, links, { set: 'c1', page: 'p' })).toBe('c1');
    expect(parentOf('a', objects, links, { page: 'p' })).toBe('c2');
    expect(parentOf('a', objects, links, {}, new Set(['c2']))).toBe('c1');
  });
  it('is a set it was opened from, or one of its type', () => {
    expect(parentOf('a', objects, links, { set: 'all' })).toBe('all');
    expect(parentOf('a', objects, links, {}, new Set(['c1', 'c2']))).toBe('byType');
  });
  it('is a page that links to it when it is in none: the one it was opened from first', () => {
    const only = space(o('a'), o('p', 9), o('q', 3), o('gone', 99, { isArchived: true }));
    const l = new Map([['a', ['p', 'q', 'gone']]]);
    expect(parentOf('a', only, l, { page: 'q' })).toBe('q');
    expect(parentOf('a', only, l)).toBe('p');
    expect(parentOf('a', only, new Map())).toBeNull();
  });
});

describe('what is before a page in its tab', () => {
  const go = { back: false, replace: false };
  const back = { back: true, replace: false };
  it('is every page visited in it, back taking them off', () => {
    let t: Tab = { id: 't', hash: '#/obj/a', scroll: 0 };
    for (const h of ['#/obj/b', '#/obj/c', '#/obj/b']) t = stepTab(t, h, go);
    expect(t.back).toEqual(['#/obj/a', '#/obj/b', '#/obj/c']);
    t = stepTab(t, '#/obj/c', back);
    expect(t.back).toEqual(['#/obj/a', '#/obj/b']);
    t = stepTab(stepTab(t, '#/obj/b', back), '#/obj/a', back);
    expect(t.back).toEqual([]);
    t = stepTab(t, '#/obj/up', { back: true, replace: true });
    expect([t.back, t.below, t.path]).toEqual([[], ['#/obj/a'], ['#/obj/up']]);
  });
});
