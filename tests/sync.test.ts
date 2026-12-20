import { describe, expect, it } from 'vitest';
import { EyesDB, db, useDatabase } from '../src/db/db';
import * as repo from '../src/db/repo';
import { syncOnce, type RemoteFile, type RemoteStore } from '../src/sync/engine';

/** A folder in memory, like Drive's app folder. */
class MemoryStore implements RemoteStore {
  files = new Map<string, { name: string; data: Uint8Array }>();
  private n = 0;
  async list(prefix: string): Promise<RemoteFile[]> {
    return [...this.files].filter(([, f]) => f.name.startsWith(prefix)).map(([id, f]) => ({ id, name: f.name }));
  }
  async read(id: string): Promise<ArrayBuffer> {
    const f = this.files.get(id)!;
    return f.data.slice().buffer;
  }
  async write(name: string, data: Uint8Array): Promise<RemoteFile> {
    const id = `id${++this.n}`;
    this.files.set(id, { name, data: data.slice() });
    return { id, name };
  }
}

let n = 0;
const device = () => new EyesDB(`sync-${n++}`);

describe('Drive sync', () => {
  it('two devices exchange their changes, edits merge field by field, deletions and attachments follow', async () => {
    const store = new MemoryStore();
    const A = device();
    const B = device();

    // Device A: a space with a page and an attachment.
    useDatabase(A);
    const space = await repo.createSpace('共用', '🌍');
    const page = await repo.createObject(space.id, `${space.id}:type:page`, { name: '筆記一' });
    const fileId = await repo.addFile(space.id, 'a.png', 'image/png', new Uint8Array([1, 2, 3]).buffer);
    const first = await syncOnce(store);
    expect(first.pushed).toBeGreaterThan(5);
    expect(first.filesUp).toBe(1);

    // Device B gets everything.
    useDatabase(B);
    const got = await syncOnce(store);
    expect(got.pulled).toBe(1);
    expect(got.filesDown).toBe(1);
    expect((await db.objects.get(page.id))?.name).toBe('筆記一');
    expect(new Uint8Array((await db.files.get(fileId))!.data)).toEqual(new Uint8Array([1, 2, 3]));

    // Both edit the same page: A the title, B the body.
    await new Promise((r) => setTimeout(r, 5));
    await repo.updateObject(page.id, { blocks: [{ id: 'b1', type: 'text', text: '手機寫的' }] });
    const other = await repo.createObject(space.id, `${space.id}:type:page`, { name: '手機新頁' });
    useDatabase(A);
    await repo.updateObject(page.id, { name: '電腦改的標題' });
    await syncOnce(store);
    useDatabase(B);
    await syncOnce(store);
    useDatabase(A);
    await syncOnce(store);

    for (const d of [A, B]) {
      useDatabase(d);
      const p = await db.objects.get(page.id);
      expect(p?.name).toBe('電腦改的標題');
      expect(p?.blocks[0]?.text).toBe('手機寫的');
      expect((await db.objects.get(other.id))?.name).toBe('手機新頁');
    }

    // A deletion on B reaches A.
    useDatabase(B);
    await repo.deleteForever([other.id]);
    await syncOnce(store);
    useDatabase(A);
    await syncOnce(store);
    expect((await db.objects.get(other.id))?.deletedAt).toBeTruthy();

    // Nothing new: nothing is uploaded again.
    const idle = await syncOnce(store);
    expect(idle.pulled + idle.filesUp + idle.filesDown).toBe(0);
  });
});
