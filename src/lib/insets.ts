// System bar sizes from the Android app. Drawn edge to edge, its WebView
// reports env(safe-area-inset-*) as 0, so MainActivity (patched by
// scripts/android-insets.mjs) passes the real insets: through
// window.EyesInsets.get() and by calling window.__eyesInsets when they change.
// Values are CSS px: "top,right,bottom,left".

type Bridge = { get?: () => string };

export function initNativeInsets(): void {
  const w = window as unknown as { EyesInsets?: Bridge; __eyesInsets?: (csv: string) => void };
  const apply = (csv: string) => {
    const [top, right, bottom, left] = csv.split(',').map((x) => Math.max(0, Number(x) || 0));
    const s = document.documentElement.style;
    s.setProperty('--native-top', `${top}px`);
    s.setProperty('--native-right', `${right}px`);
    s.setProperty('--native-bottom', `${bottom}px`);
    s.setProperty('--native-left', `${left}px`);
  };
  w.__eyesInsets = apply;
  const read = () => {
    try {
      const v = w.EyesInsets?.get?.();
      if (typeof v === 'string' && v) apply(v);
    } catch {
      /* not in the Android app */
    }
  };
  read();
  window.addEventListener('resize', read);
  // The first insets can arrive just after the page starts.
  setTimeout(read, 300);
  setTimeout(read, 1500);
}
