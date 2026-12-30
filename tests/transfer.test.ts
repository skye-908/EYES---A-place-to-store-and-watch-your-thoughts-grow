import { unzipSync } from 'fflate';
import { beforeEach, describe, expect, it } from 'vitest';
import { EyesDB, db, useDatabase } from '../src/db/db';
import { writeAnytypeImport } from '../src/db/anytypeImport';
import { exportSpace } from '../src/db/exportSpace';
import { readNotion } from '../src/db/notionImport';
import * as repo from '../src/db/repo';
import { createQuick, sharedAt } from '../src/db/shared';
import type { ZipEntry } from '../src/lib/anytype';
import { convertAnytype } from '../src/lib/anytype';
import { readExportSync } from '../src/lib/anytypeZip';
import { booksFromRows } from '../src/lib/pureWriter';
import { keysOf, keysText } from '../src/lib/quick';
import { ID, htmlFiles, zipOf } from './fixtures/notionExport';

let n = 0;
beforeEach(() => useDatabase(new EyesDB(`tr-${n++}`)));

const read = (z: Uint8Array): ZipEntry[] => readExportSync([{ name: 'Export.zip', data: z.slice().buffer as ArrayBuffer }]);
const notion = async () => {
  const c = await readNotion(read(zipOf(htmlFiles())));
  await writeAnytypeImport(c);
  return c;
};
const at = (i: number) => db.objects.get(`ntn_${ID(i)}`);

describe('Notion, imported again', () => {
  it('goes to the same space, keeps what was changed in EYES, and adds nothing twice', async () => {
    const first = await notion();
    const count = [await db.objects.count(), await db.types.count(), await db.relations.count(), await db.files.count()];
    const widgets = await db.widgets.toArray();
    const lin = (await at(4))!;
    await repo.updateObject(lin.id, { name: '林默（改）' });
    await repo.updateSpace(first.space.id, { name: '改過的名字' });
    // Taken out of the sidebar, it stays out.
    await repo.removeWidget(widgets.find((w) => w.kind === 'object')!.id);

    const again = await notion();
    expect(again.space.id).toBe(first.space.id);
    expect([await db.objects.count(), await db.types.count(), await db.relations.count(), await db.files.count()]).toEqual(count);
    expect((await db.spaces.get(first.space.id))!.name).toBe('改過的名字');
    const now = (await at(4))!;
    expect(now.name).toBe('林默（改）');
    expect(now.blocks.map((b) => b.text)).toEqual(lin.blocks.map((b) => b.text));
    expect(now.relations).toEqual(lin.relations);
    expect((await db.widgets.toArray()).filter((w) => !w.deletedAt)).toHaveLength(widgets.length - 1);
    expect(again.report.notes.some((x) => x.text === '在 EYES 改過的頁面保留 EYES 的版本' && x.count === 1)).toBe(true);
  });
});

describe('a space, exported', () => {
  it('is a .zip another space can be made from, without what is in the bin', async () => {
    const c = await notion();
    const gone = await repo.createObject(c.space.id, `${c.space.id}:type:page`, { name: '丟掉的' });
    await repo.setArchived([gone.id], true);
    for (const target of ['anytype', 'notion'] as const) {
      const steps: number[] = [];
      const r = await exportSpace(target, c.space.id, true, (done, total) => steps.push(done / total));
      expect(steps.at(-1)).toBe(1);
      const zip = new Uint8Array(await new Blob(r.zip as BlobPart[]).arrayBuffer());
      const names = Object.keys(unzipSync(zip));
      expect(names.some((x) => x.includes('丟掉的'))).toBe(false);
      expect(r.files).toBe(await db.files.count());
      // The picture's bytes came along.
      const pic = Object.entries(unzipSync(zip)).find(([k]) => /\.png$/.test(k))!;
      expect([...pic[1].slice(0, 4)]).toEqual([137, 80, 78, 71]);
      const bare = await exportSpace(target, c.space.id, false);
      expect(bare.files).toBe(0);
      if (target === 'anytype') {
        const back = convertAnytype(read(zip));
        expect(back.objects.map((o) => o.name).sort()).toEqual(c.objects.filter((o) => !o.isHome).map((o) => o.name).sort());
      }
    }
  });
});

describe('純純寫作 from the settings', () => {
  const T = 1_700_000_000_000;
  const books = (more = false) =>
    booksFromRows(
      [{ id: 'f1', name: '海', description: null, rank: 0, createdTime: T, deleted: 0 }, ...(more ? [{ id: 'f2', name: '山', description: null, rank: 1, createdTime: T, deleted: 0 }] : [])],
      [],
      [{ id: 'a', folderId: 'f1', categoryId: null, title: '序', content: '字', rank: 0, orderKey: '1', createTime: T, updateTime: T, deleted: 0 }],
    );
  it('is one page with the books under it, and its tree in the sidebar; once', async () => {
    const space = await repo.ensureFirstSpace();
    const one = await repo.importPureWriter(space.id, books());
    expect(one.page).toMatchObject({ name: '純純寫作', spaceId: space.id });
    const two = await repo.importPureWriter(space.id, books(true));
    expect(two.page.id).toBe(one.page.id);
    expect((await db.objects.get(one.page.id))!.blocks.map((b) => b.targetId)).toEqual(['pw_f1', 'pw_f2']);
    const w = (await db.widgets.toArray()).filter((x) => x.targetId === one.page.id);
    expect(w).toMatchObject([{ kind: 'object', layout: 'tree' }]);
  });
  it('goes on under the page that has the books already, whichever space is open', async () => {
    const space = await repo.ensureFirstSpace();
    const mine = await repo.createObject(space.id, `${space.id}:type:page`, { name: '隨行寫作備份' });
    await repo.importPureWriterBooks(mine.id, books());
    const other = await repo.createSpace('另一個', '');
    const r = await repo.importPureWriter(other.id, books(true));
    expect(r.page.id).toBe(mine.id);
    expect((await db.objects.get('pw_f2'))!.spaceId).toBe(space.id);
  });
});

describe('快速記錄', () => {
  it('takes the first line as the title and lists the page with the shared ones', async () => {
    const space = await repo.ensureFirstSpace();
    const o = await createQuick(space.id, '買墨水\n\n  深藍 <b>\n看 https://a.example/1 ');
    expect(o.name).toBe('買墨水');
    expect(o.blocks.map((b) => b.text)).toEqual(['  深藍 &lt;b&gt;', '看 <a href="https://a.example/1">https://a.example/1</a>']);
    expect(sharedAt(o)).toBeGreaterThan(0);
    const long = 'x'.repeat(120);
    const l = await createQuick(space.id, long);
    expect(l.name).toHaveLength(80);
    expect(l.blocks[0].text).toBe(long);
    const link = await createQuick(space.id, 'https://a.example/1');
    expect(link).toMatchObject({ typeId: `${space.id}:type:bookmark`, relations: { url: 'https://a.example/1' } });
    const pic = await createQuick(space.id, '', [new File([Uint8Array.from([1])], 'a.png', { type: 'image/png' })]);
    expect(pic.name).toBe('快速記錄');
    expect(pic.blocks).toMatchObject([{ type: 'file' }]);
    expect((await db.files.get(pic.blocks[0].fileId!))!.name).toBe('a.png');
  });
  it('reads a shortcut from the keys held', () => {
    const k = (code: string, m: Partial<KeyboardEvent> = {}) => keysOf({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...m });
    expect(k('ShiftLeft', { shiftKey: true })).toBeNull();
    expect(k('KeyE', { shiftKey: true })).toBe('');
    expect(k('KeyE', { shiftKey: true, ctrlKey: true })).toBe('Ctrl+Shift+KeyE');
    expect(k('F9')).toBe('F9');
    expect(k('Escape', { ctrlKey: true })).toBe('');
    expect(keysText('Ctrl+Shift+KeyE')).toBe('Ctrl Shift E');
    expect(keysText('Super+Backquote')).toBe('Win `');
  });
});
