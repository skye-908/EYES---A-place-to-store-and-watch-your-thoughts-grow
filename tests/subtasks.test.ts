import { describe, expect, it } from 'vitest';
import type { Block } from '../src/db/schema';
import { editSubtasks, moveSubtask, subtasksOf, tickSubtask } from '../src/lib/subtasks';

const b = (id: string, type: string, text = '', extra = {}) => ({ id, type, text, ...extra }) as Block;
const page = [b('p', 'text', '筆記'), b('1', 'todo', '<b>選</b>畫'), b('c', 'columns', '', { columns: [[b('2', 'todo', '印海報')], [b('q', 'text', '旁邊')]] }), b('e', 'todo', ''), b('z', 'text', '結尾')];

describe('子任務', () => {
  it('the checkboxes of the page, also in columns; empty ones left out', () => {
    expect(subtasksOf({ blocks: page }).map((s) => s.text)).toEqual(['選畫', '印海報']);
    expect(subtasksOf({ blocks: tickSubtask(page, '2', true) }).map((s) => s.done)).toEqual([false, true]);
  });
  it('an edit changes only what was changed', () => {
    const before = subtasksOf({ blocks: page });
    const next = editSubtasks(page, before, [{ ...before[0], done: true }, { id: 'n', text: ' a<b ', done: false, indent: 0 }]);
    expect(next.map((x) => x.id)).toEqual(['p', '1', 'c', 'e', 'n', 'z']);
    expect(next[1]).toMatchObject({ text: '<b>選</b>畫', checked: true });
    expect(next[2].columns).toEqual([[], [page[2].columns![1][0]]]);
    expect(next[4].text).toBe('a&lt;b');
  });
  it('one is moved with what is under it, never in between another and its own', () => {
    const s = (id: string, indent = 0) => ({ id, text: id, done: false, indent });
    const list = [s('a'), s('a1', 1), s('b'), s('c')];
    const ids = (l: { id: string }[]) => l.map((x) => x.id).join(' ');
    expect(ids(moveSubtask(list, 'a', 1))).toBe('b a a1 c');
    expect(ids(moveSubtask(list, 'c', 0))).toBe('c a a1 b');
    expect(ids(moveSubtask(list, 'c', 1))).toBe('a a1 c b');
    expect(ids(moveSubtask(list, 'a', 99))).toBe('b c a a1');
    expect(moveSubtask(list, 'a1', 0)[0]).toMatchObject({ id: 'a1', indent: 0 });
    expect(moveSubtask(list, 'gone', 0)).toBe(list);
  });
  it('a new order leaves the rest of the page where it is', () => {
    const doc = [b('t', 'text', '前'), b('1', 'todo', '一'), b('n', 'text', '一的筆記', { indent: 1 }), b('m', 'text', '中'), b('2', 'todo', '二'), b('c', 'columns', '', { columns: [[b('3', 'todo', '三')], [b('q', 'text', '旁')]] }), b('z', 'text', '後')];
    const before = subtasksOf({ blocks: doc });
    const next = editSubtasks(doc, before, moveSubtask(before, '3', 0));
    expect(subtasksOf({ blocks: next }).map((x) => x.id)).toEqual(['3', '1', '2']);
    expect(next.map((x) => x.id)).toEqual(['t', '3', 'm', '1', 'n', 'c', 'z']);
    expect(next[5].columns!.map((c) => c.map((x) => x.id))).toEqual([['2'], ['q']]);
    // A new one put first, with one deleted.
    const mixed = editSubtasks(doc, before, [{ id: 'new', text: '新', done: false, indent: 0 }, before[2], before[0]]);
    expect(subtasksOf({ blocks: mixed }).map((x) => x.id)).toEqual(['new', '3', '1']);
    expect(mixed.flatMap((x) => [x, ...(x.columns ?? []).flat()]).map((x) => x.id).sort()).toEqual(['1', '3', 'c', 'm', 'n', 'new', 'q', 't', 'z']);
  });
  it('the first one takes the place of the empty line', () => {
    expect(editSubtasks([b('t', 'text')], [], [{ id: 'n', text: 'x', done: false, indent: 0 }]).map((x) => x.id)).toEqual(['n']);
  });
});
