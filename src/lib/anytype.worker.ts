// Imports an Anytype or Notion export off the main thread, posting progress:
//   prepare: unzip and convert, then report what will be imported;
//   write:   store it (in this worker: the files never pass through the page).
// The converted export stays here between the two steps.
import { writeConverted } from '../db/anytypeWrite';
import { readNotion } from '../db/notionImport';
import { convertAnytype, type Converted, type ImportReport } from './anytype';
import { readExportSync, type InputFile } from './anytypeZip';
import type { MergeStats } from '../db/backup';
import type { Space } from '../db/schema';
import { tx } from '../i18n';

export type ImportSource = 'anytype' | 'notion';
export type WorkerIn = { type: 'prepare'; source: ImportSource; files: InputFile[]; fallbackName?: string } | { type: 'write' };
export type WorkerOut =
  | { type: 'progress'; stage: 'unzip' | 'convert' | 'write'; done: number; total: number }
  | { type: 'ready'; space: Space; report: ImportReport }
  | { type: 'written'; stats: MergeStats }
  | { type: 'error'; message: string };

const post = (m: WorkerOut) => (self as unknown as Worker).postMessage(m);
let converted: Converted | null = null;

function reporter(stage: 'unzip' | 'convert' | 'write') {
  let last = 0;
  // At most every 50 ms; the last report always goes out.
  return (done: number, total: number) => {
    const t = Date.now();
    if (t - last < 50 && done < total) return;
    last = t;
    post({ type: 'progress', stage, done, total });
  };
}

self.onmessage = async (e: MessageEvent<WorkerIn>) => {
  try {
    if (e.data.type === 'prepare') {
      let entries = readExportSync(e.data.files, reporter('unzip'));
      converted =
        e.data.source === 'notion'
          ? await readNotion(entries, reporter('convert'))
          : convertAnytype(entries, { fallbackName: e.data.fallbackName, onProgress: reporter('convert') });
      entries = []; // the unzipped export is no longer needed
      post({ type: 'ready', space: converted.space, report: converted.report });
    } else if (e.data.type === 'write') {
      if (!converted) throw new Error(tx('沒有可匯入的資料'));
      const stats = await writeConverted(converted, reporter('write'));
      converted = null;
      post({ type: 'written', stats });
    }
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
