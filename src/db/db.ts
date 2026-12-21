import Dexie, { type Table } from 'dexie';
import type { EyesFile, EyesObject, Meta, ObjectType, PageVersion, Relation, Space, Widget } from './schema';

/**
 * Local database (IndexedDB). This is the source of truth: the app works fully
 * offline and every write lands here first. Records carry `updatedAt` and
 * `deletedAt` tombstones so that backups from several devices can be merged
 * (last writer wins per record).
 */
export class EyesDB extends Dexie {
  spaces!: Table<Space, string>;
  types!: Table<ObjectType, string>;
  relations!: Table<Relation, string>;
  objects!: Table<EyesObject, string>;
  widgets!: Table<Widget, string>;
  meta!: Table<Meta, string>;
  files!: Table<EyesFile, string>;
  versions!: Table<PageVersion, string>;

  constructor(name = 'eyes') {
    super(name);
    this.version(1).stores({
      spaces: 'id, updatedAt',
      types: 'id, spaceId, updatedAt',
      relations: 'id, spaceId, key, updatedAt',
      objects: 'id, spaceId, typeId, updatedAt, lastOpenedAt, *links',
      widgets: 'id, spaceId, updatedAt',
      meta: 'key',
    });
    // Files live in their own table, so loading a space never loads their bytes.
    this.version(2).stores({ files: 'id, spaceId, updatedAt' });
    // 版本記錄: earlier states of pages, on this device only (not synced, not in backups).
    this.version(3).stores({ versions: 'id, objectId, [objectId+at]' });
  }
}

export let db = new EyesDB();

/** Tests swap in a fresh database. */
export function useDatabase(next: EyesDB): void {
  db = next;
}

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const row = await db.meta.get(key);
  return row ? (row.value as T) : fallback;
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await db.meta.put({ key, value });
}

/** Ask the browser/webview not to evict our data under storage pressure. */
export async function requestPersistence(): Promise<boolean> {
  try {
    if (navigator.storage?.persisted && (await navigator.storage.persisted())) return true;
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
