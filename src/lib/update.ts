// Updates inside the Windows app: talks to src-tauri/src/updates.rs, which keeps the
// GitHub token (it is never read back here) and downloads and installs.
import { create } from 'zustand';
import { tx } from '../i18n';
import { isTauri } from './platform';

export const canUpdate = (): boolean => isTauri() && /windows/i.test(navigator.userAgent);

interface UpdateState {
  /** Built with an update key; null until asked. */
  ready: boolean | null;
  hasToken: boolean;
  /** The newer version, if there is one. */
  version: string | null;
  phase: 'idle' | 'checking' | 'downloading' | 'installing';
  percent: number | null;
}
export const useUpdate = create<UpdateState>(() => ({ ready: null, hasToken: false, version: null, phase: 'idle', percent: null }));

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export function updateError(e: unknown): string {
  const code = e instanceof Error ? e.message : String(e);
  if (code === 'token-expired') return tx('更新權杖無效或已過期。請在 GitHub 建立新的權杖，再貼到「設定 → 更新」。');
  if (code === 'token-no-access') return tx('這個權杖讀不到 EYES 的儲存庫。建立時請選 EYES 儲存庫，並把 Contents 設為 Read-only。');
  if (code === 'no-token') return tx('請先儲存更新權杖。');
  if (code === 'offline') return tx('連不上 GitHub，請檢查網路後再試。');
  return tx('更新時發生問題：{0}', code);
}

export async function loadUpdateStatus(): Promise<UpdateState> {
  const s = await call<{ ready: boolean; has_token: boolean }>('update_status');
  useUpdate.setState({ ready: s.ready, hasToken: s.has_token });
  return useUpdate.getState();
}

export async function saveUpdateToken(token: string): Promise<void> {
  await call('update_set_token', { token });
  useUpdate.setState({ hasToken: !!token.trim(), version: null });
}

/** The newer version, or null. */
export async function checkUpdate(): Promise<string | null> {
  if (useUpdate.getState().phase !== 'idle') return null;
  useUpdate.setState({ phase: 'checking' });
  try {
    const found = await call<{ version: string } | null>('update_check');
    useUpdate.setState({ version: found?.version ?? null });
    return found?.version ?? null;
  } finally {
    useUpdate.setState({ phase: 'idle' });
  }
}

/** Download and install; the app closes and opens again as the new version. */
export async function installUpdate(): Promise<void> {
  if (useUpdate.getState().phase !== 'idle') return;
  useUpdate.setState({ phase: 'downloading', percent: null });
  // What is being typed is saved shortly after the last key: done long before the download is.
  (document.activeElement as HTMLElement | null)?.blur();
  const { listen } = await import('@tauri-apps/api/event');
  const stop = await listen<{ done: number; total: number | null }>('update-progress', ({ payload: { done, total } }) =>
    useUpdate.setState(total && done >= total ? { phase: 'installing', percent: 100 } : { percent: total ? Math.floor((done / total) * 100) : null }),
  );
  try {
    await new Promise((r) => setTimeout(r, 800));
    await call('update_install');
  } finally {
    stop();
    useUpdate.setState({ phase: 'idle', percent: null });
  }
}
