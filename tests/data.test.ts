import { beforeEach, describe, expect, it } from 'vitest';
import { EyesDB, db, useDatabase } from '../src/db/db';
import * as repo from '../src/db/repo';
import { exportBackup, importBackup, mergeRecords, parseBackup, blocksToMarkdown } from '../src/db/backup';
import { typeId } from '../src/db/seed';
import { applyView, groupObjects, searchObjects, sourceObjects, type QueryContext } from '../src/lib/query';
import { sanitizeInline, htmlToText } from '../src/lib/sanitize';

let n = 0;
beforeEach(async () => {
  useDatabase(new EyesDB(`test-${n++}`));
});

async function ctxFor(spaceId: string): Promise<QueryContext> {
  const [types, rels, objs] = await Promise.all([
    db.types.where('spaceId').equals(spaceId).toArray(),
    db.relations.where('spaceId').equals(spaceId).toArray(),
    db.objects.where('spaceId').equals(spaceId).toArray(),
  ]);
  return {
    types: new Map(types.map((t) => [t.id, t])),
    relations: new Map(rels.map((r) => [r.key, r])),
    objects: new Map(objs.map((o) => [o.id, o])),
  };
}

describe('spaces and objects', () => {
  it('seeds a first space with types, relations, widgets and samples', async () => {
    const space = await repo.ensureFirstSpace();
    expect(await db.types.where('spaceId').equals(space.id).count()).toBe(7);
    const objs = await db.objects.where('spaceId').equals(space.id).toArray();
    expect(objs.some((o) => o.name === '歡迎來到 EYES')).toBe(true);
    const welcome = objs.find((o) => o.name === '歡迎來到 EYES')!;
    const taskSet = objs.find((o) => o.name === '我的任務')!;
    expect(welcome.links).toContain(taskSet.id);
    // Calling again does not create a second space.
    await repo.ensureFirstSpace();
    expect(await db.spaces.count()).toBe(1);
  });

  it('creates set objects with a default view and tracks links/backlinks', async () => {
    const space = await repo.createSpace('S', '⭐');
    const set = await repo.createObject(space.id, typeId(space.id, 'set'));
    expect(set.views?.length).toBe(1);
    expect(set.setOf).toEqual([]);
    const page = await repo.createObject(space.id, typeId(space.id, 'page'), { name: 'A' });
    await repo.setBlocks(page.id, [{ id: 'b1', type: 'text', text: `see <span data-mention="${set.id}">x</span>` }]);
    const back = await db.objects.where('links').equals(set.id).toArray();
    expect(back.map((o) => o.id)).toEqual([page.id]);
  });

  it('deleteForever leaves a content-free tombstone', async () => {
    const space = await repo.createSpace('S', '⭐');
    const page = await repo.createObject(space.id, typeId(space.id, 'page'), { name: 'secret' });
    await repo.deleteForever([page.id]);
    const t = await db.objects.get(page.id);
    expect(t?.deletedAt).toBeTypeOf('number');
    expect(t?.name).toBe('');
    expect(t?.blocks).toEqual([]);
  });

  it('applies the default template of a type to new objects', async () => {
    const space = await repo.createSpace('S', '⭐');
    const tid = typeId(space.id, 'note');
    const tpl = await repo.createObject(space.id, tid, {
      isTemplate: true,
      blocks: [{ id: 'x', type: 'h2', text: '今日' }],
    });
    await repo.setAsDefaultTemplate(tpl.id);
    const obj = await repo.createObject(space.id, tid);
    expect(obj.blocks[0].type).toBe('h2');
    expect(obj.blocks[0].id).not.toBe('x');
  });

  it('creates unique relation keys', async () => {
    const space = await repo.createSpace('S', '⭐');
    const a = await repo.createRelation(space.id, '心情', 'select');
    const b = await repo.createRelation(space.id, '心情', 'select');
    expect(a.key).toBe('心情');
    expect(b.key).not.toBe(a.key);
  });

  it('duplicates a property: everything it is set to, next to the original, and a property of its own', async () => {
    const space = await repo.createSpace('S', '⭐');
    const tid = typeId(space.id, 'note');
    const mood = await repo.createRelation(space.id, '心情', 'select');
    const last = await repo.createRelation(space.id, '最後', 'text');
    const good = await repo.addOption(mood.id, '開心', 'lime');
    await repo.updateType(tid, { relationKeys: [mood.key, last.key] });
    const obj = await repo.createObject(space.id, tid);
    await repo.updateObject(obj.id, { relations: { [mood.key]: good.id } });

    const copy = (await repo.duplicateRelation(mood.id, { typeId: tid, objId: obj.id }))!;
    expect(copy).toMatchObject({ name: '心情 副本', format: 'select' });
    expect(copy.options).toMatchObject([{ label: '開心', color: 'lime' }]);
    expect(copy.options[0].id).not.toBe(good.id);
    expect((await db.types.get(tid))!.relationKeys).toEqual([mood.key, copy.key, last.key]);
    // On the type, so not on the page as well; and what the page has filled in stays with the original.
    const after = (await db.objects.get(obj.id))!;
    expect(after.extraRelationKeys).toEqual([]);
    expect(after.relations[copy.key]).toBeUndefined();
    expect(after.relations[mood.key]).toBe(good.id);
    // Each its own options from here on.
    await repo.addOption(copy.id, '難過');
    expect((await db.relations.get(mood.id))!.options).toHaveLength(1);

    // Another copy, and one made after a copy was deleted: never the key of an earlier one.
    const second = (await repo.duplicateRelation(mood.id))!;
    expect(second.name).toBe('心情 副本 2');
    await repo.deleteRelation(copy.id);
    const third = (await repo.duplicateRelation(mood.id))!;
    expect(third.name).toBe('心情 副本');
    expect(third.key).not.toBe(copy.key);
  });

  it('duplicates a property of one page only onto that page; an app property as one of your own', async () => {
    const space = await repo.createSpace('S', '⭐');
    const tid = typeId(space.id, 'note');
    const hp = await repo.createRelation(space.id, '體力', 'progress');
    await repo.updateRelation(hp.id, { min: 5, max: 20, progressStyle: 'cells', decimals: 1 });
    const obj = await repo.createObject(space.id, tid);
    await repo.addRelationToObject(obj.id, hp.key);
    const keys = (await db.types.get(tid))!.relationKeys;
    const copy = (await repo.duplicateRelation(hp.id, { typeId: tid, objId: obj.id }))!;
    expect(copy).toMatchObject({ min: 5, max: 20, progressStyle: 'cells', decimals: 1 });
    expect((await db.objects.get(obj.id))!.extraRelationKeys).toEqual([hp.key, copy.key]);
    expect((await db.types.get(tid))!.relationKeys).toEqual(keys);
    const own = (await db.relations.where('spaceId').equals(space.id).toArray()).find((r) => r.system && !r.readonly)!;
    expect((await repo.duplicateRelation(own.id))!.system).toBeUndefined();
    const computed = (await db.relations.where('spaceId').equals(space.id).toArray()).find((r) => r.readonly)!;
    expect(await repo.duplicateRelation(computed.id)).toBeNull();
  });
});

describe('views', () => {
  it('filters, sorts and groups the sample task set', async () => {
    const space = await repo.ensureFirstSpace();
    const ctx = await ctxFor(space.id);
    const all = [...ctx.objects.values()];
    const set = all.find((o) => o.name === '我的任務')!;
    const src = sourceObjects(set, all);
    expect(src).toHaveLength(3);

    const view = set.views![1];
    const sorted = applyView(src, { ...view, sorts: [{ key: 'priority', dir: 'asc' }] }, ctx);
    expect(sorted.map((o) => o.name)[0]).toBe('整理本週想法'); // 高 first

    const onlyDone = applyView(src, { ...view, filters: [{ id: 'f', key: 'done', op: 'checked' }] }, ctx);
    expect(onlyDone.map((o) => o.name)).toEqual(['備份筆記到隨身碟']);

    const contains = applyView(src, { ...view, filters: [{ id: 'f', key: 'status', op: 'contains', value: '進行' }] }, ctx);
    expect(contains).toHaveLength(1);

    const groups = groupObjects(src, 'status', ctx);
    expect(groups.map((g) => g.objects.length)).toEqual([0, 1, 1, 1]);
  });

  it('collections keep manual order and skip archived items', async () => {
    const space = await repo.createSpace('S', '⭐');
    const c = await repo.createObject(space.id, typeId(space.id, 'collection'));
    const a = await repo.createObject(space.id, typeId(space.id, 'page'), { name: 'a' });
    const b = await repo.createObject(space.id, typeId(space.id, 'page'), { name: 'b' });
    await repo.addToCollection(c.id, [b.id, a.id, b.id]);
    await repo.setArchived([a.id], true);
    const all = await db.objects.toArray();
    const fresh = all.find((o) => o.id === c.id)!;
    expect(fresh.items).toEqual([b.id, a.id]);
    expect(sourceObjects(fresh, all).map((o) => o.name)).toEqual(['b']);
  });

  it('search ranks title matches first', async () => {
    const space = await repo.createSpace('S', '⭐');
    await repo.createObject(space.id, typeId(space.id, 'page'), {
      name: 'other',
      blocks: [{ id: '1', type: 'text', text: 'about garden things' }],
    });
    await repo.createObject(space.id, typeId(space.id, 'page'), { name: 'Garden plan' });
    const hits = searchObjects(await db.objects.toArray(), 'garden');
    expect(hits.map((h) => h.obj.name)).toEqual(['Garden plan', 'other']);
    expect(hits[1].snippet).toContain('garden');
  });
});

describe('backup and merge', () => {
  it('merge is last-writer-wins and idempotent', () => {
    const local = [
      { id: 'a', updatedAt: 5 },
      { id: 'b', updatedAt: 5 },
    ];
    const incoming = [
      { id: 'a', updatedAt: 4 },
      { id: 'b', updatedAt: 6 },
      { id: 'c', updatedAt: 1 },
    ];
    const { put, stats } = mergeRecords(local, incoming);
    expect(put.map((r) => r.id)).toEqual(['b', 'c']);
    expect(stats).toEqual({ added: 1, updated: 1, skipped: 1 });
  });

  it('round-trips a space between two devices', async () => {
    const space = await repo.ensureFirstSpace();
    const page = await repo.createObject(space.id, typeId(space.id, 'page'), { name: 'from device A' });
    const json = JSON.stringify(await exportBackup());

    useDatabase(new EyesDB(`device-b-${n++}`));
    const stats = await importBackup(parseBackup(json));
    expect(stats.added).toBeGreaterThan(10);
    expect((await db.objects.get(page.id))?.name).toBe('from device A');

    const again = await importBackup(parseBackup(json));
    expect(again.added + again.updated).toBe(0);
  });

  it('a backup without pictures is small, and restoring it keeps the pictures already there', async () => {
    const space = await repo.ensureFirstSpace();
    const fileId = await repo.addFile(space.id, 'cover.png', 'image/png', new Uint8Array(200_000).fill(7).buffer);
    const page = await repo.createObject(space.id, typeId(space.id, 'page'), { name: 'with a picture' });
    const full = JSON.stringify(await exportBackup(space.id));
    const light = await exportBackup(space.id, false);
    expect(light.files).toEqual([]);
    expect(JSON.stringify(light).length).toBeLessThan(full.length / 3);
    await repo.updateObject(page.id, { name: 'changed here' });
    await importBackup(parseBackup(JSON.stringify(light)));
    const kept = await db.files.get(fileId);
    expect(kept?.data.byteLength).toBe(200_000);
    expect(kept?.deletedAt).toBeFalsy();
  });

  it('rejects files that are not backups', () => {
    expect(() => parseBackup('{"x":1}')).toThrow();
    expect(() => parseBackup('not json')).toThrow();
  });

  it('exports blocks as markdown', () => {
    const md = blocksToMarkdown(
      [
        { id: '1', type: 'h1', text: 'Title' },
        { id: '2', type: 'todo', text: '<b>do</b> it', checked: true },
        { id: '3', type: 'numbered', text: 'one' },
        { id: '4', type: 'numbered', text: 'two' },
        { id: '5', type: 'link', text: '', targetId: 'z' },
      ],
      () => 'Zed',
    );
    expect(md).toContain('# Title');
    expect(md).toContain('- [x] **do** it');
    expect(md).toContain('1. one\n2. two');
    expect(md).toContain('→ Zed');
  });
});

describe('sanitizer', () => {
  it('keeps allowed inline formatting and drops the rest', () => {
    const out = sanitizeInline(
      '<b>bold</b><script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:x">j</a><a href="https://e.com" onclick="x">ok</a><strong>s</strong>',
    );
    expect(out).toContain('<b>bold</b>');
    expect(out).not.toContain('script');
    expect(out).not.toContain('onerror');
    expect(out).not.toContain('javascript');
    expect(out).not.toContain('onclick');
    expect(out).toContain('href="https://e.com"');
    expect(out).toContain('<b>s</b>');
  });

  it('keeps mentions as non-editable chips', () => {
    const out = sanitizeInline('hi <span data-mention="obj1" style="color:red">Bob</span>');
    expect(out).toBe('hi <span data-mention="obj1" contenteditable="false">Bob</span>');
    expect(htmlToText(out)).toBe('hi Bob');
  });
});
