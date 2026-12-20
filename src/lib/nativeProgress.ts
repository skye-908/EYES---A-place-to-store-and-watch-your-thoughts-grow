// A progress notification in Android's notification bar, through the bridge
// that scripts/android-progress.mjs adds to MainActivity. Elsewhere a no-op.

type Bridge = { show?: (title: string, text: string, percent: number) => void; done?: (title: string, text: string) => void; cancel?: () => void };
const bridge = () => (window as unknown as { EyesProgress?: Bridge }).EyesProgress;

let lastPct = -2;
let lastText = '';

/** Show or update the notification. percent < 0 shows an indeterminate bar. */
export function notifyProgress(title: string, text: string, percent: number): void {
  const p = Math.round(percent);
  if (p === lastPct && text === lastText) return;
  lastPct = p;
  lastText = text;
  try {
    bridge()?.show?.(title, text, p);
  } catch {
    /* not in the Android app */
  }
}

/** Replace the progress notification with a finished one (or remove it). */
export function notifyDone(title: string, text: string | null): void {
  lastPct = -2;
  lastText = '';
  try {
    if (text === null) bridge()?.cancel?.();
    else bridge()?.done?.(title, text);
  } catch {
    /* not in the Android app */
  }
}
