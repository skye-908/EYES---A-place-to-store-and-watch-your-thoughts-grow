import { beforeEach, describe, expect, it } from 'vitest';
import { EyesDB, db, useDatabase } from '../src/db/db';
import * as repo from '../src/db/repo';
import { typeId } from '../src/db/seed';
import type { Block } from '../src/db/schema';

let n = 0;
beforeEach(() => {
  useDatabase(new EyesDB(`tpllink-${n++}`));
});
const b = (id: string, text: string): Block => ({ id, type: 'text', text });

describe('template sync reaches every page made from the template', () => {
  it('follows a page whose type was changed after it was made', async () => {
    const space = await repo.ensureFirstSpace();
    const tpl = await repo.createObject(space.id, typeId(space.id, 'page'), { name: '範本', isTemplate: true, blocks: [b('t1', '身高：'), b('t2', '體重：')] });
    const o = await repo.createObject(space.id, typeId(space.id, 'note'), { name: '角色', templateId: tpl.id, blocks: [{ ...b('o1', '身高：180'), tpl: 't1' }, { ...b('o2', '體重：'), tpl: 't2' }] });
    await repo.setBlocks(tpl.id, [b('t1', '身高（cm）：'), b('t2', '體重：'), b('t3', '血型：')]);
    const got = (await db.objects.get(o.id))!.blocks.map((x) => x.text);
    expect(got).toEqual(['身高（cm）：180', '體重：', '血型：']);
  });

  it('links pages that hold most of the blocks of a template (imported without saying so), once', async () => {
    const space = await repo.ensureFirstSpace();
    const tpl = await repo.createObject(space.id, typeId(space.id, 'page'), { name: '範本', isTemplate: true, blocks: [b('t1', '甲：'), b('t2', '乙：'), b('t3', '丙：'), b('t4', '丁：')] });
    const made = await repo.createObject(space.id, typeId(space.id, 'page'), { name: '用了範本', blocks: [b('t1', '甲：1'), b('t2', '乙：2'), b('t3', '丙：'), b('x', '自己寫的')] });
    const other = await repo.createObject(space.id, typeId(space.id, 'page'), { name: '無關', blocks: [b('t1', '甲：'), b('y', '別的')] });
    expect(await repo.relinkTemplates(space.id)).toBe(1);
    expect((await db.objects.get(made.id))!.templateId).toBe(tpl.id);
    expect((await db.objects.get(other.id))!.templateId).toBeUndefined();
    expect(await repo.relinkTemplates(space.id)).toBe(0); // once
    // And now it follows the template.
    await repo.setBlocks(tpl.id, [b('t1', '甲（新）：'), b('t2', '乙：'), b('t3', '丙：'), b('t4', '丁：')]);
    expect((await db.objects.get(made.id))!.blocks.map((x) => x.text)).toContain('甲（新）：1');
  });
});

describe('a block moved into or out of columns in a template', () => {
  it('is not copied into the pages made from it', async () => {
    const { syncBlocks } = await import('../src/db/repo');
    const t = (id: string, text: string): Block => ({ id, type: 'h3', text });
    const oldT = [t('a', '普通攻擊'), t('b', '異能力技能'), t('c', 'Reaction Burst')];
    const page: Block[] = [
      { ...t('pa', '普通攻擊'), tpl: 'a' },
      { ...t('pb', '異能力技能'), tpl: 'b' },
      { id: 'pb2', type: 'text', text: '【結晶之軀·護盾】' },
      { ...t('pc', 'Reaction Burst'), tpl: 'c' },
      { id: 'pc2', type: 'text', text: '【邊疆防衛】' },
    ];
    // b goes beside c, in columns.
    const colT: Block[] = [t('a', '普通攻擊'), { id: 'cols', type: 'columns', text: '', columns: [[t('b', '異能力技能')], [t('c', 'Reaction Burst')]] }];
    const after = syncBlocks(page, oldT, colT);
    expect(after.map((x) => x.id)).toEqual(['pa', 'pb', 'pb2', 'pc', 'pc2']);
    // And back out again: still nothing doubled.
    const back = syncBlocks(after, colT, oldT);
    expect(back.map((x) => x.id)).toEqual(['pa', 'pb', 'pb2', 'pc', 'pc2']);
    // A new block placed in columns beside an old one still arrives (once).
    const withNew: Block[] = [t('a', '普通攻擊'), t('b', '異能力技能'), { id: 'cols2', type: 'columns', text: '', columns: [[t('c', 'Reaction Burst')], [t('d', '被動')]] }];
    const got = syncBlocks(page, oldT, withNew);
    expect(got.filter((x) => x.tpl === 'd')).toHaveLength(1);
    expect(got.filter((x) => x.tpl === 'c')).toHaveLength(1);
  });
});
