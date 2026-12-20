// Unzips and converts an Anytype export off the main thread, posting progress.
import { convertAnytype, type Converted } from './anytype';
import { readExportSync, type InputFile } from './anytypeZip';

export type WorkerIn = { files: InputFile[]; fallbackName?: string };
export type WorkerOut =
  | { type: 'progress'; stage: 'unzip' | 'convert'; done: number; total: number }
  | { type: 'done'; result: Converted }
  | { type: 'error'; message: string };

const post = (m: WorkerOut, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

self.onmessage = (e: MessageEvent<WorkerIn>) => {
  try {
    let last = 0;
    // Post at most every 50 ms; the last report always goes out.
    const report = (stage: 'unzip' | 'convert') => (done: number, total: number) => {
      const t = Date.now();
      if (t - last < 50 && done < total) return;
      last = t;
      post({ type: 'progress', stage, done, total });
    };
    const entries = readExportSync(e.data.files, report('unzip'));
    const result = convertAnytype(entries, { fallbackName: e.data.fallbackName, onProgress: report('convert') });
    post({ type: 'done', result }, result.files.map((f) => f.data));
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
