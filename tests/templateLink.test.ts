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
