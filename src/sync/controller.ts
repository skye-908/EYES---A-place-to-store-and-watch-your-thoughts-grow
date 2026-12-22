// When to sync: on start, every minute while the app is in front, when it comes
// back to the front, and when it goes to the background (so edits leave the
// device). One sync at a time.

import { create } from 'zustand';
import { isTauri } from '../lib/platform';
import { syncOnce, type SyncResult } from './engine';
import { driveStore, signedInAs } from './google';
import { tx } from '../i18n';

export interface SyncStatus {
  account: string | null;
  state: 'off' | 'idle' | 'syncing' | 'error';
  lastSync: number | null;
  last: SyncResult | null;
  message: string;
  /** "下載 3/10" while syncing. */
  progress: string;
}

export const useSync = create<SyncStatus>(() => ({ account: null, state: 'off', lastSync: null, last: null, message: '', progress: '' }));

let running: Promise<void> | null = null;
let again = false;

export function syncNow(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      const account = await signedInAs();
      if (!account) {
        useSync.setState({ account: null, state: 'off' });
        return;
      }
      if (!navigator.onLine) {
        useSync.setState({ account, state: 'idle', message: tx('離線中，連上網路後會再同步') });
        return;
      }
      useSync.setState({ account, state: 'syncing', message: '', progress: '' });
      try {
        const last = await syncOnce(driveStore, (phase, done, total) =>
          useSync.setState({ progress: total ? `${{ pull: tx('下載變更'), push: tx('上傳變更'), files: tx('同步附件') }[phase]} ${Math.min(done + 1, total)}/${total}` : '' }),
        );
        useSync.setState({ state: 'idle', lastSync: Date.now(), last, progress: '' });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        useSync.setState({ state: 'error', message, progress: '', account: await signedInAs() });
      }
    } while (again);
  })().finally(() => {
    running = null;
  });
  return running;
}

let started = false;

/** Start syncing in the background (the native app only). */
export function startAutoSync(): void {
  if (started || !isTauri()) return;
  started = true;
  void signedInAs().then((account) => {
    useSync.setState({ account, state: account ? 'idle' : 'off' });
    if (account) void syncNow();
  });
  setInterval(() => {
    if (document.visibilityState === 'visible' && useSync.getState().account) void syncNow();
  }, 60_000);
  document.addEventListener('visibilitychange', () => {
    if (useSync.getState().account) void syncNow();
  });
  window.addEventListener('online', () => {
    if (useSync.getState().account) void syncNow();
  });
}
