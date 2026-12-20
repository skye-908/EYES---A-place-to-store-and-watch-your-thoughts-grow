// Store a converted Anytype export (used in the import worker, and on the page where workers are missing).
import type { Converted } from '../lib/anytype';
import { importRecords, type MergeStats } from './backup';
import { db } from './db';
import type { EyesFile } from './schema';

/**
 * Importing a space again brings it back: deleting a space leaves dated
 * deletion marks (for syncing), which would otherwise win over the older
 * Anytype dates and keep the space and its pages deleted.
 */
async function reviveDeleted(c: Converted): Promise<void> {
  await db.transaction('rw', [db.spaces, db.types, db.relations, db.objects, db.widgets], async () => {
    const drop = async <T extends { id: string; deletedAt?: number }>(table: import('dexie').Table<T, string>, ids: string[]) => {
      const dead = (await table.bulkGet(ids)).filter((r): r is T => !!r && !!r.deletedAt).map((r) => r.id);
      if (dead.length) await table.bulkDelete(dead);
    };
    await drop(db.spaces, [c.space.id]);
    await drop(db.types, c.types.map((t) => t.id));
    await drop(db.relations, c.relations.map((r) => r.id));
    await drop(db.objects, c.objects.map((o) => o.id));
    await drop(db.widgets, c.widgets.map((w) => w.id));
  });
}

/**
 * When the export has its own sidebar, it replaces the space's sidebar: the
 * EYES defaults and widgets from earlier imports go (marked deleted, so the
 * removal syncs).
 */
async function replaceSidebar(c: Converted): Promise<void> {
  const fromAnytype = c.widgets.some((w) => w.id.includes('_any_'));
  if (!fromAnytype) return;
  const keep = new Set(c.widgets.map((w) => w.id));
  const t = Date.now();
  await db.transaction('rw', db.widgets, async () => {
    const stale = (await db.widgets.where('spaceId').equals(c.space.id).toArray()).filter((w) => !keep.has(w.id) && !w.deletedAt);
    if (stale.length) await db.widgets.bulkPut(stale.map((w) => ({ ...w, deletedAt: t, updatedAt: t })));
  });
}

export async function writeConverted(c: Converted, onProgress: (done: number, total: number) => void = () => {}): Promise<MergeStats> {
  await reviveDeleted(c);
  await replaceSidebar(c);
  return importRecords(
    { spaces: [c.space], types: c.types, relations: c.relations, objects: c.objects, widgets: c.widgets },
    c.files,
    (f) => f.data,
    onProgress,
    // Let each file's bytes go once stored, so memory falls as the import goes on.
    (f) => {
      (f as Partial<EyesFile>).data = undefined;
    },
    true,
  );
}
