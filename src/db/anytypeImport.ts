// Read an Anytype or Notion export (a zip, or its files) and write it into a space.
// Unzipping, converting and writing run in a worker, so the page stays
// responsive and large files never pass through it.
import { convertAnytype, type Converted, type ImportReport, type ZipEntry } from '../lib/anytype';
import { readExportSync } from '../lib/anytypeZip';
import type { ImportSource, WorkerIn, WorkerOut } from '../lib/anytype.worker';
import type { PickedFile } from '../lib/platform';
import type { MergeStats } from './backup';
import { writeConverted } from './anytypeWrite';
import { readNotion } from './notionImport';
import type { Space } from './schema';
import { tx } from '../i18n';

export type ImportStage = 'unzip' | 'convert' | 'write';
export type OnImportProgress = (stage: ImportStage, done: number, total: number) => void;

/** The files of an export: unzipped when a zip was picked. */
export async function readExport(picked: PickedFile[]): Promise<ZipEntry[]> {
  return readExportSync(picked);
}

export interface PreparedImport {
  space: Space;
  report: ImportReport;
  /** Store it. */
  write: (onProgress?: OnImportProgress) => Promise<MergeStats>;
  /** Drop it without storing. */
  cancel: () => void;
}

export async function prepareImport(source: ImportSource, picked: PickedFile[], onProgress: OnImportProgress = () => {}): Promise<PreparedImport> {
  const fallbackName = picked[0]?.name.replace(/\.zip$/i, '');
  if (typeof Worker === 'undefined') {
    const entries = readExportSync(picked, (d, t) => onProgress('unzip', d, t));
    const converting = (d: number, t: number) => onProgress('convert', d, t);
    const c: Converted = source === 'notion' ? await readNotion(entries, converting) : convertAnytype(entries, { fallbackName, onProgress: converting });
    return {
      space: c.space,
      report: c.report,
      write: (p = () => {}) => writeConverted(c, (d, t) => p('write', d, t)),
      cancel: () => {},
    };
  }
  const worker = new Worker(new URL('../lib/anytype.worker.ts', import.meta.url), { type: 'module' });
  let progress: OnImportProgress = onProgress;
  let pending: { resolve: (m: WorkerOut) => void; reject: (e: Error) => void } | null = null;
  worker.onmessage = (e: MessageEvent<WorkerOut>) => {
    const m = e.data;
    if (m.type === 'progress') progress(m.stage, m.done, m.total);
    else if (m.type === 'error') pending?.reject(new Error(m.message));
    else pending?.resolve(m);
  };
  worker.onerror = (e) => pending?.reject(new Error(e.message || tx('匯入程序發生錯誤')));
  const ask = (msg: WorkerIn, transfer: Transferable[] = []) =>
    new Promise<WorkerOut>((resolve, reject) => {
      pending = { resolve, reject };
      worker.postMessage(msg, transfer);
    });
  try {
    const files = picked.map((f) => ({ name: f.name, data: f.data }));
    const ready = await ask({ type: 'prepare', source, files, fallbackName }, files.map((f) => f.data));
    if (ready.type !== 'ready') throw new Error(tx('匯入程序沒有回應'));
    return {
      space: ready.space,
      report: ready.report,
      write: async (p = () => {}) => {
        progress = p;
        try {
          const done = await ask({ type: 'write' });
          if (done.type !== 'written') throw new Error(tx('匯入程序沒有回應'));
          return done.stats;
        } finally {
          worker.terminate();
        }
      },
      cancel: () => worker.terminate(),
    };
  } catch (e) {
    worker.terminate();
    throw e;
  }
}

/** Convert and store in one go (tests, and callers that need no preview). */
export async function importAnytype(picked: PickedFile[]): Promise<MergeStats> {
  const c = convertAnytype(readExportSync(picked));
  return writeConverted(c);
}

export { writeConverted as writeAnytypeImport };
