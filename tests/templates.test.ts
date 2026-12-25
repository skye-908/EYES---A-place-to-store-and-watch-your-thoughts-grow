import { beforeEach, describe, expect, it } from 'vitest';
import { EyesDB, db, useDatabase } from '../src/db/db';
import * as repo from '../src/db/repo';
import { matchFilter, relDateRange } from '../src/lib/query';
import type { Block, EyesObject } from '../src/db/schema';

let n = 0;
beforeEach(() => {
  useDatabase(new EyesDB(`tpl-${n++}`));
});

const text = (id: string, t: string, extra: Partial<Block> = {}): Block => ({ id, type: 'text', text: t, ...extra });

describe('template sync', () => {
  it('copies template changes to objects where they still hold the template content', () => {
    const oldT = [text('a', '背景', { type: 'h2' }), text('b', '（填寫）'), text('c', '備註')];
    const newT = [text('a', '家庭背景', { type: 'h2' }), text('b', '（請填寫）'), text('n', '新段落'), text('c', '備註')];
    const obj = [text('x', '背景', { type: 'h2', tpl: 'a' }), text('y', '我寫的內容', { tpl: 'b' }), text('z', '多加的'), text('w', '備註', { tpl: 'c' })];
    const out = repo.syncBlocks(obj, oldT, newT);
    expect(out.map((b) => [b.text, b.tpl ?? null])).toEqual([
      ['家庭背景', 'a'],
      ['我寫的內容', 'b'],
      ['多加的', null],
      ['新段落', 'n'],
      ['備註', 'c'],
    ]);
    expect(out[0].id).toBe('x');
    // Removed from the template: an untouched copy goes, an edited one stays.
    const removed = repo.syncBlocks(out, newT, [newT[0], newT[3]]);
    expect(removed.map((b) => b.text)).toEqual(['家庭背景', '我寫的內容', '多加的', '備註']);
  });

  it("a line the object filled in follows the template's own part of it", () => {
    const oldT = [text('a', '削韌值：'), text('b', '【技能效果放這裡】')];
    const newT = [text('a', '削韌值（%）：'), text('b', '【效果】')];
    const out = repo.syncBlocks([text('x', '削韌值：120', { tpl: 'a' }), text('y', '造成大量傷害', { tpl: 'b' })], oldT, newT);
    expect(out.map((b) => b.text)).toEqual(['削韌值（%）：120', '造成大量傷害']);
  });

    it('objects made before blocks remembered their template are matched by content', () => {
    const oldT = [text('a', '標題'), text('b', '')];
    const out = repo.syncBlocks([text('x', '標題'), text('y', '已填')], oldT, [text('a', '新標題'), text('b', '')]);
    expect(out.map((b) => b.text)).toEqual(['新標題', '已填']);
  });

  it('editing a template updates the objects made from it (and can be turned off)', async () => {
    const space = await repo.createSpace('測試', '🧪');
    const typeId = `${space.id}:type:page`;
    const tpl = await repo.createObject(space.id, typeId, { isTemplate: true, name: '範本', blocks: [text('t1', '章節一', { type: 'h2' }), text('t2', '')] });
    const made = await repo.createObject(space.id, typeId, {}, tpl.id);
    expect(made.templateId).toBe(tpl.id);
    expect(made.blocks.map((b) => b.tpl)).toEqual(['t1', 't2']);
    await repo.updateObject(made.id, { blocks: [made.blocks[0], { ...made.blocks[1], text: '我的筆記' }] });
    await repo.updateObject(tpl.id, { blocks: [text('t1', '第一章', { type: 'h2' }), text('t2', ''), text('t3', '結語')] });
    let now = (await db.objects.get(made.id)) as EyesObject;
    expect(now.blocks.map((b) => b.text)).toEqual(['第一章', '我的筆記', '結語']);
    await repo.updateObject(tpl.id, { syncTemplate: false });
    await repo.updateObject(tpl.id, { blocks: [text('t1', '不同步', { type: 'h2' })] });
    now = (await db.objects.get(made.id)) as EyesObject;
    expect(now.blocks[0].text).toBe('第一章');
    // A blank object, by choice.
    const blank = await repo.createObject(space.id, typeId, {}, null);
    expect(blank.templateId).toBeUndefined();
  });
});

describe('relative date filters', () => {
  it('today, last week (weeks start on Monday) and the last N days', () => {
    const now = new Date(2026, 11, 20, 15).getTime(); // a Sunday
    const [ts, te] = relDateRange('today', 0, now);
    expect(new Date(ts).getDate()).toBe(20);
    expect(te - ts).toBe(24 * 3600 * 1000);
    const [ws, we] = relDateRange('lastWeek', 0, now);
    expect([new Date(ws).getDate(), new Date(we).getDate()]).toEqual([7, 14]);
    const [ds] = relDateRange('daysAgo', 3, now);
    expect(new Date(ds).getDate()).toBe(18);
  });

  it('filters objects by a date relative to today', () => {
    const ctx = { types: new Map(), relations: new Map(), objects: new Map() };
    const o = { createdAt: Date.now(), relations: {} } as unknown as EyesObject;
    const old = { createdAt: Date.now() - 40 * 86400000, relations: {} } as unknown as EyesObject;
    const f = { id: 'f', key: 'createdAt', op: 'eq' as const, date: 'today' as const };
    expect(matchFilter(o, f, ctx)).toBe(true);
    expect(matchFilter(old, f, ctx)).toBe(false);
    expect(matchFilter(old, { ...f, op: 'lt', date: 'thisMonth' }, ctx)).toBe(true);
  });
});

describe('編輯待辦事項 names', () => {
  it('the page and the headings above, or the line when there is no heading', async () => {
    const { editTodoName, doneLater, laterItems } = await import('../src/lib/blocks');
    const blocks: Block[] = [
      text('a', '開頭'),
      text('h', '背景', { type: 'h1' }),
      text('s', '家庭', { type: 'h2' }),
      text('x', '內容', { editTodo: { name: 'n', note: '', at: 1 } }),
      text('g', '其他', { type: 'h1' }),
      text('y', '再一段'),
    ];
    expect(editTodoName('報告', blocks, 'a')).toBe('報告 第1行');
    expect(editTodoName('報告', blocks, 'x')).toBe('報告 › 背景 › 家庭');
    expect(editTodoName('報告', blocks, 'y')).toBe('報告 › 其他');
    expect(laterItems({ blocks }).map((b) => b.id)).toEqual(['x']);
    expect(laterItems({ blocks, ...doneLater({ blocks }, 'x') })).toEqual([]);
  });
});
