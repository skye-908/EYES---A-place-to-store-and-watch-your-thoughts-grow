import { beforeEach, describe, expect, it } from 'vitest';
import { EyesDB, db, useDatabase } from '../src/db/db';
import * as repo from '../src/db/repo';
import { exportBackup, importBackup, parseBackup } from '../src/db/backup';
import { mergeObject } from '../src/lib/merge';
import type { EyesObject } from '../src/db/schema';

let n = 0;
const fresh = () => new EyesDB(`merge-${n++}`);

/** Two devices that start from the same data. */
async function twoDevices() {
  const desktop = fresh();
  useDatabase(desktop);
  const space = await repo.ensureFirstSpace();
  const set = (await db.objects.toArray()).find((o) => o.name === '我的任務')!;
  const shared = JSON.stringify(await exportBackup());
  const phone = fresh();
  useDatabase(phone);
  await importBackup(parseBackup(shared));
  return { desktop, phone, space, setId: set.id };
}

async function on<T>(device: EyesDB, fn: () => Promise<T>): Promise<T> {
  useDatabase(device);
  return fn();
}

async function sync(from: EyesDB, to: EyesDB) {
  const data = await on(from, () => exportBackup());
  return on(to, () => importBackup(parseBackup(JSON.stringify(data))));
}

const get = (device: EyesDB, id: string) => on(device, () => db.objects.get(id)) as Promise<EyesObject>;

beforeEach(() => useDatabase(fresh()));

describe('merging edits from two devices', () => {
  it('keeps a filter set on the computer and a title changed on the phone', async () => {
    const { desktop, phone, setId } = await twoDevices();
    const view = (await get(desktop, setId)).views![1];

    await on(desktop, () =>
      repo.updateView(setId, view.id, { filters: [{ id: 'f1', key: 'done', op: 'unchecked' }] }),
    );
    await new Promise((r) => setTimeout(r, 5));
    await on(phone, () => repo.updateObject(setId, { name: '任務（手機改名）' }));

    await sync(desktop, phone);
    await sync(phone, desktop);

    for (const device of [desktop, phone]) {
      const o = await get(device, setId);
      expect(o.name).toBe('任務（手機改名）');
      expect(o.views!.find((v) => v.id === view.id)!.filters).toEqual([{ id: 'f1', key: 'done', op: 'unchecked' }]);
    }
  });

  it('merges different views changed on each device, and different relation values', async () => {
    const { desktop, phone, setId } = await twoDevices();
    const [board, table] = (await get(desktop, setId)).views!;

    await on(desktop, () => repo.updateView(setId, board.id, { sorts: [{ key: 'name', dir: 'asc' }] }));
    await on(phone, () => repo.updateView(setId, table.id, { filters: [{ id: 'p', key: 'name', op: 'contains', value: '書' }] }));

    const task = (await on(desktop, () => db.objects.toArray())).find((o) => o.name === '整理本週想法')!;
    await on(desktop, () => repo.setRelationValue(task.id, 'done', true));
    await on(phone, () => repo.setRelationValue(task.id, 'dueDate', 1_800_000_000_000));

    await sync(desktop, phone);
    await sync(phone, desktop);

    for (const device of [desktop, phone]) {
      const o = await get(device, setId);
      expect(o.views!.find((v) => v.id === board.id)!.sorts).toEqual([{ key: 'name', dir: 'asc' }]);
      expect(o.views!.find((v) => v.id === table.id)!.filters[0].value).toBe('書');
      const t = await get(device, task.id);
      expect(t.relations.done).toBe(true);
      expect(t.relations.dueDate).toBe(1_800_000_000_000);
    }
  });

  it('a view removed on one device stays removed; a view added on the other is kept', async () => {
    const { desktop, phone, setId } = await twoDevices();
    const [, table] = (await get(desktop, setId)).views!;
    await on(desktop, () => repo.removeView(setId, table.id));
    await on(phone, () => repo.addView(setId, 'gallery'));

    await sync(desktop, phone);
    await sync(phone, desktop);

    const a = await get(desktop, setId);
    const b = await get(phone, setId);
    expect(a.views!.map((v) => v.type)).toEqual(['kanban', 'gallery']);
    expect(b.views!.map((v) => v.id)).toEqual(a.views!.map((v) => v.id));
  });

  it('is idempotent and converges whichever way round it runs', async () => {
    const { desktop, phone, setId } = await twoDevices();
    await on(desktop, () => repo.updateObject(setId, { icon: '🧭' }));
    await on(phone, () => repo.updateObject(setId, { icon: '🪴' }));
    await sync(desktop, phone);
    await sync(phone, desktop);
    const again = await sync(desktop, phone);
    expect(again.added + again.updated).toBe(0);
    expect((await get(desktop, setId)).icon).toBe((await get(phone, setId)).icon);
  });

  it('a permanent delete beats later edits elsewhere', async () => {
    const { desktop, phone, setId } = await twoDevices();
    await on(desktop, () => repo.deleteForever([setId]));
    await on(phone, () => repo.updateObject(setId, { name: 'still editing' }));
    await sync(desktop, phone);
    expect((await get(phone, setId)).deletedAt).toBeTypeOf('number');
  });

  it('objects saved before clocks existed fall back to newest-wins', () => {
    const base = { id: 'x', spaceId: 's', typeId: 't', icon: '', cover: '', description: '', blocks: [], relations: {}, extraRelationKeys: [], featuredKeys: [], isFavorite: false, isArchived: false, links: [], createdAt: 1, lastOpenedAt: 1 } as unknown as EyesObject;
    const older = { ...base, name: 'old', updatedAt: 5 };
    const newer = { ...base, name: 'new', updatedAt: 9 };
    expect(mergeObject(older, newer).name).toBe('new');
    expect(mergeObject(newer, older).name).toBe('new');
  });
});
