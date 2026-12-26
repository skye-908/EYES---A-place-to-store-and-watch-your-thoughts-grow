// The 桌寵 on the desktop: what its window and the main one say to each other
// (src-tauri/src/desk_pet.rs).
import type { SayGo } from './petSays';
import { isTauri } from './platform';

/** There is a desktop for it to stand on. */
export const hasDesk = (): boolean => isTauri() && !/android/i.test(navigator.userAgent);

export async function desk<T = void>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(`desk_pet_${cmd}`, args);
}

/** Hear an event until the returned function is called. */
export function hear<T>(event: string, f: (x: T) => void): () => void {
  let off: (() => void) | null = null;
  let done = false;
  void import('@tauri-apps/api/event')
    .then(({ listen }) => listen<T>(event, (e) => f(e.payload)))
    .then((u) => (done ? u() : (off = u)));
  return () => {
    done = true;
    off?.();
  };
}

/** What to show in the main window. */
export interface DeskGo extends SayGo {
  spaceId: string;
}
/** What the pet's window takes over from the app as it changes. */
export interface DeskLooks {
  theme: string;
  emojiStyle: string;
  font: string;
  motion: boolean;
  petDrift: boolean;
  spaceId: string | null;
  lang: string;
}
