import type { ExportTarget } from '../db/exportSpace';
import type { ExportIn, ExportOut } from './export.worker';
import { tx } from '../i18n';

export type ExportDone = Omit<Extract<ExportOut, { type: 'done' }>, 'type'>;

/** The space as a .zip for that app, made in a worker. */
export function makeExport(target: ExportTarget, spaceId: string, withFiles: boolean, onProgress: (done: number, total: number) => void): Promise<ExportDone> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./export.worker.ts', import.meta.url), { type: 'module' });
    const end = (f: () => void) => {
      worker.terminate();
      f();
    };
    worker.onmessage = (e: MessageEvent<ExportOut>) => {
      const m = e.data;
      if (m.type === 'progress') onProgress(m.done, m.total);
      else if (m.type === 'error') end(() => reject(new Error(m.message)));
      else end(() => resolve(m));
    };
    worker.onerror = (e) => end(() => reject(new Error(e.message || tx('匯出程序發生錯誤'))));
    worker.postMessage({ target, spaceId, withFiles } satisfies ExportIn);
  });
}
