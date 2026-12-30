// A space as a .zip for another app: read, laid out and zipped a file at a time.
// (Runs in lib/export.worker.ts.)
import { Zip, ZipDeflate, ZipPassThrough, strToU8 } from 'fflate';
import { exportAnytype } from '../lib/anytypeExport';
import type { Exported, SpaceData } from '../lib/exportData';
import { exportNotion } from '../lib/notionExport';
import { db } from './db';
import type { EyesFile } from './schema';
import { tx } from '../i18n';

export type ExportTarget = 'anytype' | 'notion';

export async function readSpace(spaceId: string, withFiles: boolean): Promise<SpaceData> {
  const space = await db.spaces.get(spaceId);
  if (!space) throw new Error(tx('找不到這個空間'));
  const of = <T extends { deletedAt?: number }>(rows: T[]) => rows.filter((r) => !r.deletedAt);
  const files: SpaceData['files'] = [];
  // (One at a time: their bytes are not kept.)
  if (withFiles)
    await db.files
      .where('spaceId')
      .equals(spaceId)
      .each(({ data, ...f }: EyesFile) => {
        if (!f.deletedAt && data?.byteLength) files.push(f);
      });
  return {
    space,
    types: of(await db.types.where('spaceId').equals(spaceId).toArray()).sort((a, b) => a.createdAt - b.createdAt),
    relations: of(await db.relations.where('spaceId').equals(spaceId).toArray()).sort((a, b) => a.createdAt - b.createdAt),
    objects: of(await db.objects.where('spaceId').equals(spaceId).toArray()).filter((o) => !o.isArchived),
    widgets: of(await db.widgets.where('spaceId').equals(spaceId).toArray()),
    files,
  };
}

export interface ExportResult {
  zip: Uint8Array[];
  pages: number;
  files: number;
  notes: Exported['notes'];
}

export async function exportSpace(target: ExportTarget, spaceId: string, withFiles: boolean, onProgress: (done: number, total: number) => void = () => {}): Promise<ExportResult> {
  const data = await readSpace(spaceId, withFiles);
  const out = target === 'anytype' ? exportAnytype(data) : exportNotion(data);
  const zip: Uint8Array[] = [];
  let failed: Error | null = null;
  const z = new Zip((err, chunk) => {
    if (err) failed = err;
    else zip.push(chunk);
  });
  const total = out.texts.length + out.files.length;
  let done = 0;
  for (const t of out.texts) {
    const f = new ZipDeflate(t.path, { level: 6 });
    z.add(f);
    f.push(strToU8(t.text), true);
    onProgress(++done, total);
  }
  for (const { path, id } of out.files) {
    const file = await db.files.get(id);
    // Pictures, sounds and films are packed already.
    const f = new ZipPassThrough(path);
    z.add(f);
    f.push(new Uint8Array(file?.data ?? new ArrayBuffer(0)), true);
    onProgress(++done, total);
  }
  z.end();
  if (failed) throw failed;
  return { zip, pages: data.objects.filter((o) => !o.isTemplate && !o.isHome).length, files: out.files.length, notes: out.notes };
}
