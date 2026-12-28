import { describe, expect, it } from 'vitest';
import { zoomOf, zoomStep } from '../src/lib/view';
import { movedTab, type Tab } from '../src/state/tabs';

describe('縮放', () => {
  it('goes by steps, also from between them, and stops at the ends', () => {
    expect([zoomStep(100, 1), zoomStep(100, -1), zoomStep(105, 1), zoomStep(105, -1)]).toEqual([110, 90, 110, 100]);
    expect([zoomStep(200, 1), zoomStep(50, -1)]).toEqual([200, 50]);
  });
  it('takes only a zoom that can be', () => {
    expect([null, '', 'x', '0', '-20', '10', '900', '125', 87.6].map(zoomOf)).toEqual([100, 100, 100, 100, 100, 50, 200, 125, 88]);
  });
});

describe('分頁排序', () => {
  const tabs = ['a', 'b', 'c'].map((id): Tab => ({ id, hash: `#/${id}`, scroll: 0 }));
  const moved = (id: string, to: number) => movedTab(tabs, id, to).map((t) => t.id).join('');
  it('puts a tab at its new place', () => {
    expect([moved('a', 2), moved('c', 0), moved('a', 1), moved('b', 1)]).toEqual(['bca', 'cab', 'bac', 'abc']);
  });
  it('stays among them', () => {
    expect([moved('a', -1), moved('c', 9), moved('x', 0)]).toEqual(['abc', 'abc', 'abc']);
  });
});
