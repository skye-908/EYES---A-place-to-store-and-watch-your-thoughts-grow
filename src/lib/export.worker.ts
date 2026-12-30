// Makes the export for another app off the main thread (db/exportSpace.ts).
import { exportSpace, type ExportResult, type ExportTarget } from '../db/exportSpace';

export type ExportIn = { target: ExportTarget; spaceId: string; withFiles: boolean };
export type ExportOut = { type: 'progress'; done: number; total: number } | ({ type: 'done' } & Omit<ExportResult, 'zip'> & { zip: Blob }) | { type: 'error'; message: string };

const post = (m: ExportOut) => (self as unknown as Worker).postMessage(m);

self.onmessage = async (e: MessageEvent<ExportIn>) => {
  let last = 0;
  try {
    const { zip, ...rest } = await exportSpace(e.data.target, e.data.spaceId, e.data.withFiles, (done, total) => {
      const t = Date.now();
      if (t - last < 50 && done < total) return;
      last = t;
      post({ type: 'progress', done, total });
    });
    post({ type: 'done', ...rest, zip: new Blob(zip as BlobPart[], { type: 'application/zip' }) });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
