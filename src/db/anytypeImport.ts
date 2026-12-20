// Read an Anytype export (zip, or its JSON files) and write it into a space.
import { convertAnytype, type Converted, type ZipEntry } from '../lib/anytype';
import { readExportSync } from '../lib/anytypeZip';
import type { WorkerIn, WorkerOut } from '../lib/anytype.worker';
import type { PickedFile } from '../lib/platform';
import { importRecords, type MergeStats } from './backup';
import type { Block } from './schema';
import { CODE_EMBEDS } from '../lib/embeds';
import { sanitizeInline } from '../lib/sanitize';

/** Sanitize the inline HTML of converted blocks (the worker cannot). */
function cleanBlocks(list: Block[]): Block[] {
  return list.map((b) => {
    const out: Block = { ...b };
    if (!(b.type === 'code' || b.type === 'latex' || (b.type === 'embed' && b.processor && (CODE_EMBEDS.has(b.processor) || b.processor === 'drawio')))) {
      out.text = sanitizeInline(b.text);
    }
    if (b.desc) out.desc = sanitizeInline(b.desc);
    if (b.rows) out.rows = b.rows.map((r) => r.map((c) => sanitizeInline(c)));
    if (b.columns) out.columns = b.columns.map(cleanBlocks);
    return out;
  });
}

function sanitizeConverted(c: Converted): Converted {
  return { ...c, objects: c.objects.map((o) => ({ ...o, blocks: cleanBlocks(o.blocks) })) };
}

export type ImportStage = 'unzip' | 'convert' | 'write';
export type OnImportProgress = (stage: ImportStage, done: number, total: number) => void;

/** The files of an export: unzipped when a zip was picked. */
export async function readExport(picked: PickedFile[]): Promise<ZipEntry[]> {
  return readExportSync(picked);
}

/** Unzip and convert, in a worker so the page stays responsive (on the page itself where workers are missing). */
export async function prepareAnytypeImport(picked: PickedFile[], onProgress: OnImportProgress = () => {}): Promise<Converted> {
  const fallbackName = picked[0]?.name.replace(/\.zip$/i, '');
  if (typeof Worker === 'undefined') {
    const entries = readExportSync(picked, (d, t) => onProgress('unzip', d, t));
    return convertAnytype(entries, { fallbackName, onProgress: (d, t) => onProgress('convert', d, t) });
  }
  const worker = new Worker(new URL('../lib/anytype.worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise<Converted>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<WorkerOut>) => {
        const m = e.data;
        if (m.type === 'progress') onProgress(m.stage, m.done, m.total);
        else if (m.type === 'done') resolve(sanitizeConverted(m.result));
        else reject(new Error(m.message));
      };
      worker.onerror = (e) => reject(new Error(e.message || '匯入程序發生錯誤'));
      const msg: WorkerIn = { files: picked.map((f) => ({ name: f.name, data: f.data })), fallbackName };
      worker.postMessage(msg, msg.files.map((f) => f.data));
    });
  } finally {
    worker.terminate();
  }
}

export async function writeAnytypeImport(c: Converted, onProgress: OnImportProgress = () => {}): Promise<MergeStats> {
  return importRecords(
    { spaces: [c.space], types: c.types, relations: c.relations, objects: c.objects, widgets: c.widgets },
    c.files,
    (f) => f.data,
    (d, t) => onProgress('write', d, t),
  );
}
