// The computer app's window: the whole screen (F11), and how large everything in it is
// (Ctrl with +, - or 0, or with the wheel). The zoom is the webview's own, as in a browser,
// and is remembered on this device; in a browser it is left to the browser.
import { create } from 'zustand';
import { tx } from '../i18n';
import { useUI } from '../state/ui';
import { isTauri } from './platform';

export const ZOOM_MIN = 50;
export const ZOOM_MAX = 200;
const STEPS = [50, 60, 70, 80, 90, 100, 110, 125, 150, 175, 200];
const KEY = 'eyes.zoom';

/** The next step up or down from any zoom (the wheel stops between them). */
export const zoomStep = (zoom: number, by: 1 | -1): number =>
  by > 0 ? (STEPS.find((s) => s > zoom) ?? ZOOM_MAX) : ([...STEPS].reverse().find((s) => s < zoom) ?? ZOOM_MIN);

/** A saved or wished zoom as one that can be: whole, and within reach. */
export const zoomOf = (v: unknown): number => {
  const n = Math.round(Number(v));
  return v == null || v === '' || !Number.isFinite(n) || n <= 0 ? 100 : Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, n));
};

const onAndroid = () => /android/i.test(navigator.userAgent);
export const deskApp = (): boolean => isTauri() && !onAndroid();
/** Whether EYES can take the whole screen here. */
export const canFill = (): boolean => !onAndroid() && (isTauri() || !!document.fullscreenEnabled);

const saved = (): number => {
  try {
    return zoomOf(localStorage.getItem(KEY));
  } catch {
    return 100; // private mode
  }
};
export const useView = create<{ zoom: number; full: boolean }>(() => ({ zoom: saved(), full: false }));

async function applyZoom(zoom: number): Promise<void> {
  const { getCurrentWebview } = await import('@tauri-apps/api/webview');
  await getCurrentWebview().setZoom(zoom / 100);
}

let waiting = 0;
export function setZoom(to: number): void {
  const zoom = zoomOf(to);
  useView.setState({ zoom });
  useUI.getState().showToast(tx('縮放 {0}%', zoom));
  try {
    localStorage.setItem(KEY, String(zoom));
  } catch {
    /* private mode */
  }
  // A turn of the wheel is many steps: the page is laid out once for each frame at most.
  if (waiting) return;
  waiting = requestAnimationFrame(() => {
    waiting = 0;
    void applyZoom(useView.getState().zoom).catch(() => undefined);
  });
}

export async function toggleFull(): Promise<void> {
  if (!isTauri()) {
    await (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => undefined);
    return;
  }
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  const w = getCurrentWindow();
  const full = !(await w.isFullscreen());
  await w.setFullscreen(full);
  useView.setState({ full });
  // (There is no title bar to leave by.)
  if (full) useUI.getState().showToast(tx('按 F11 離開全螢幕'));
}

/** Once, as the app starts. */
export function watchView(): void {
  if (!isTauri()) {
    document.addEventListener('fullscreenchange', () => useView.setState({ full: document.fullscreenElement === document.documentElement }));
    return;
  }
  if (!deskApp()) return;
  if (useView.getState().zoom !== 100) void applyZoom(useView.getState().zoom).catch(() => undefined);
  void import('@tauri-apps/api/window')
    .then(({ getCurrentWindow }) => getCurrentWindow().isFullscreen())
    .then((full) => useView.setState({ full: !!full }))
    .catch(() => undefined);

  window.addEventListener('keydown', (e) => {
    if (e.key === 'F11') {
      e.preventDefault();
      if (!e.repeat) void toggleFull().catch(() => undefined);
      return;
    }
    if (!e.ctrlKey || e.altKey || e.metaKey) return;
    const { zoom } = useView.getState();
    if (e.key === '+' || e.key === '=') setZoom(zoomStep(zoom, 1));
    else if (e.key === '-' || e.key === '_') setZoom(zoomStep(zoom, -1));
    else if (e.key === '0') setZoom(100);
    else return;
    e.preventDefault();
  });
  let turned = 0;
  window.addEventListener(
    'wheel',
    (e) => {
      // (The graph zooms itself.)
      if (!e.ctrlKey || e.defaultPrevented) return;
      e.preventDefault();
      turned += e.deltaMode ? e.deltaY * 33 : e.deltaY;
      const steps = Math.trunc(turned / 50);
      if (!steps) return;
      turned -= steps * 50;
      setZoom(useView.getState().zoom - steps * 5);
    },
    { passive: false },
  );
}
