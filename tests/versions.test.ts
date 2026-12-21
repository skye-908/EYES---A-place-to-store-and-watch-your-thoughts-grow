import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EyesDB, db, useDatabase } from '../src/db/db';
import * as repo from '../src/db/repo';
import { exportBackup, importBackup } from '../src/db/backup';
import { typeId } from '../src/db/seed';
import { listVersions, VERSIONS_KEPT, saveVersion } from '../src/db/versions';
import type { Block } from '../src/db/schema';

let n = 0;
beforeEach(() => {
  useDatabase(new EyesDB(`versions-${n++}`));
});
const text = (t: string): Block => ({ id: `b-${t}`, type: 'text', text: t });

describe('版本記錄', () => {
  it('keeps the page as it was before an edit, at most every 10 minutes', async () => {
    const space = await repo.ensureFirstSpace();
    const o = await repo.createObject(space.id, typeId(space.id, 'page'), { name: '日記', blocks: [text('第一版')] });
    const t0 = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(t0);
    await repo.setBlocks(o.id, [text('第二版')]);
    await repo.setBlocks(o.id, [text('第三版')]); // within 10 minutes: not kept
    let v = await listVersions(o.id);
    expect(v.map((x) => x.blocks[0].text)).toEqual(['第一版']);
    clock.mockReturnValue(t0 + 11 * 60 * 1000);
    await repo.setBlocks(o.id, [text('第四版')]);
    v = await listVersions(o.id);
    expect(v.map((x) => x.blocks[0].text)).toEqual(['第三版', '第一版']);
    clock.mockRestore();
  });

  it('keeps what a sync from another device changes, so a deletion there can be undone here', async () => {
    const space = await repo.ensureFirstSpace();
    const o = await repo.createObject(space.id, typeId(space.id, 'page'), { name: '設定集', blocks: [text('重要的段落'), text('另一段')] });
    const backup = await exportBackup();
    const there = backup.objects.find((x) => x.id === o.id)!;
    // On the other device the paragraph was deleted, later.
    there.blocks = [text('另一段')];
    there.updatedAt = (await db.objects.get(o.id))!.updatedAt + 1000;
    there.clock = Object.fromEntries(Object.keys(there.clock ?? {}).map((k) => [k, there.updatedAt]));
    there.clock.blocks = there.updatedAt;
    await importBackup(backup);
    expect((await db.objects.get(o.id))!.blocks.map((b) => b.text)).toEqual(['另一段']);
    const v = await listVersions(o.id);
    expect(v[0].reason).toBe('sync');
    expect(v[0].blocks.map((b) => b.text)).toEqual(['重要的段落', '另一段']);
  });

  it('does not keep the same state twice, and keeps the last 50', async () => {
    const space = await repo.ensureFirstSpace();
    const o = await repo.createObject(space.id, typeId(space.id, 'page'), { name: 'x', blocks: [text('a')] });
    const cur = (await db.objects.get(o.id))!;
    expect(await saveVersion(cur, 'restore')).toBe(true);
    expect(await saveVersion(cur, 'restore')).toBe(false);
    for (let i = 0; i < VERSIONS_KEPT + 5; i++) await saveVersion({ ...cur, blocks: [text(`v${i}`)] }, 'restore', Date.now() + 1000 + i);
    const v = await listVersions(o.id);
    expect(v).toHaveLength(VERSIONS_KEPT);
    expect(v[0].blocks[0].text).toBe(`v${VERSIONS_KEPT + 4}`);
  });
});
