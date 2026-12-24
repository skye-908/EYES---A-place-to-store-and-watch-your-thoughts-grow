import { describe, expect, it } from 'vitest';
import type { Block } from '../src/db/schema';
import { editSubtasks, subtasksOf, tickSubtask } from '../src/lib/subtasks';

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
  it('the first one takes the place of the empty line', () => {
    expect(editSubtasks([b('t', 'text')], [], [{ id: 'n', text: 'x', done: false, indent: 0 }]).map((x) => x.id)).toEqual(['n']);
  });
});
