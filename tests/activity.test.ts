import { beforeEach, describe, expect, it } from 'vitest';
import { db, setMeta } from '../src/db/db';
import { ensureHome, recordActivity } from '../src/db/repo';
import { readActivity, readEdited } from '../src/lib/activity';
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
