import { beforeEach, describe, expect, it } from 'vitest';
import { db, setMeta } from '../src/db/db';
import { ensureHome, recordActivity, updateObject } from '../src/db/repo';
import { monthsBefore, mostEdited, readActivity, readEdited } from '../src/lib/activity';
import { pathOf, stepPath } from '../src/state/tabs';
import type { EyesObject } from '../src/db/schema';

const home = (relations: Record<string, string>) => ({ relations }) as unknown as EyesObject;

describe('編輯紀錄', () => {
  beforeEach(async () => {
    await db.objects.clear();
    await db.meta.clear();
  });
  it('lists what was edited, the last first, each page once', () => {
    const h = home({ '__act:2026-12-24:a': '2,30', '__acts:2026-12-24:a': 'x,y', '__act:2026-12-24:b': '2,5', '__acts:2026-12-24:b': 'y,z' });
    expect(readEdited(h).get('2026-12-24')).toEqual(['y', 'x', 'z']);
    expect(readActivity(h).get('2026-12-24')).toEqual({ items: 3, chars: 35 });
  });
  it('keeps the counts of a device that kept no list', () => {
    const h = home({ '__act:2026-12-24:a': '2,30', '__acts:2026-12-24:a': 'x,y', '__act:2026-12-24:old': '4,5' });
    expect(readActivity(h).get('2026-12-24')).toEqual({ items: 6, chars: 35 });
  });
  it('puts the page most was written on first, the devices added up', () => {
    const h = home({ '__acts:2026-11-24:a': 's:x,s:y,z', '__acts:2026-11-24:b': 's:y,old', '__actc:2026-11-24:a': 's:x=20,s:y=15', '__actc:2026-11-24:b': 's:y=9' });
    expect(mostEdited(h, '2026-11-24')).toEqual([{ id: 's:y', chars: 24 }, { id: 's:x', chars: 20 }, { id: 'z', chars: 0 }, { id: 'old', chars: 0 }]);
    // Not taken for anything else.
    expect(readActivity(h).get('2026-11-24')?.items).toBe(4);
  });
  it('finds the same day a month and a year before', () => {
    expect(monthsBefore('2026-12-24', 1)).toBe('2026-11-24');
    expect(monthsBefore('2026-01-05', 1)).toBe('2025-12-05');
    expect(monthsBefore('2026-03-31', 1)).toBe('2026-02-28');
    expect(monthsBefore('2028-02-29', 12)).toBe('2027-02-28');
  });
  it('writes down how much was written on each page', async () => {
    const block = (text: string) => [{ id: 'b', type: 'text' as const, text }];
    const a = { ...(await ensureHome('s1')), id: 'pageA', name: 'A', isHome: false, blocks: block('') };
    await db.objects.put(a);
    const b = { ...(await ensureHome('s1')), id: 'pageB', name: 'B', isHome: false, blocks: block('') };
    await db.objects.put(b);
    await updateObject(a.id, { blocks: block('12345') });
    await updateObject(b.id, { blocks: block('123') });
    await recordActivity('s1');
    await updateObject(b.id, { blocks: block('1234567') });
    await recordActivity('s1');
    const h = await ensureHome('s1');
    const day = [...readEdited(h).keys()][0];
    expect(mostEdited(h, day)).toEqual([{ id: b.id, chars: 7 }, { id: a.id, chars: 5 }]);
  });
  it('takes over the days the device kept before', async () => {
    await setMeta('act.seen.s1.2026-12-01', ['x', 'y']);
    await setMeta('act.seen.s2.2026-12-01', ['other']);
    await recordActivity('s1');
    expect(readEdited(await ensureHome('s1'))).toEqual(new Map([['2026-12-01', ['y', 'x']]]));
  });
});

describe('the path of a tab', () => {
  it('grows, is cut at a page already on it, and begins anew at 首頁', () => {
    let p = ['#/', '#/tasks', '#/obj/a'].reduce(stepPath, [] as string[]);
    expect(p).toEqual(['#/', '#/tasks', '#/obj/a']);
    p = stepPath(p, '#/tasks');
    expect(p).toEqual(['#/', '#/tasks']);
    expect(stepPath(p, '#/')).toEqual(['#/']);
    expect(pathOf({ id: 't', hash: '#/bin', scroll: 0 })).toEqual(['#/bin']);
  });
});
