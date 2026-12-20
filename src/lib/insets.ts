// System bar sizes from the Android app. Drawn edge to edge, its WebView
// reports env(safe-area-inset-*) as 0, so MainActivity (patched by
// scripts/android-insets.mjs) passes the real insets: through
// window.EyesInsets.get() and by calling window.__eyesInsets when they change.
// Values are CSS px: "top,right,bottom,left,keyboard".
//
// Edge to edge, Android does not shrink the WebView for the keyboard, which then
// covers the bottom of the page. --kbd-h is how much it covers (0 when the
// WebView was resized after all): the app shrinks by it, and the field being
// edited is scrolled into view.

type Bridge = { get?: () => string };

export function initNativeInsets(): void {
  const w = window as unknown as { EyesInsets?: Bridge; __eyesInsets?: (csv: string) => void };
  let fullHeight = window.innerHeight;
  let kbd = 0;
  const apply = (csv: string) => {
    const [top, right, bottom, left, ime = 0] = csv.split(',').map((x) => Math.max(0, Number(x) || 0));
    const s = document.documentElement.style;
    if (!ime) fullHeight = Math.max(fullHeight, window.innerHeight);
    // What the keyboard covers, less what the WebView already gave up for it.
    const next = ime ? Math.max(0, Math.round(ime - (fullHeight - window.innerHeight))) : 0;
    if (next !== kbd) {
      kbd = next;
      s.setProperty('--kbd-h', `${kbd}px`);
      document.documentElement.classList.toggle('kbd-open', ime > 0);
      if (kbd) setTimeout(revealFocused, 60);
    }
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
  document.addEventListener('focusin', () => setTimeout(revealFocused, 250));
  // The first insets can arrive just after the page starts.
  setTimeout(read, 300);
  setTimeout(read, 1500);
}

/** Scroll the field being edited into view when the keyboard (or a bar above it) would hide it. */
export function revealFocused(): void {
  const el = document.activeElement as HTMLElement | null;
  if (!el || el === document.body || !el.matches('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) return;
  const r = el.getBoundingClientRect();
  const root = getComputedStyle(document.documentElement);
  const kbd = parseFloat(root.getPropertyValue('--kbd-h')) || 0;
  const vv = window.visualViewport;
  // The visible bottom: above the keyboard and the editing bar (about 56px).
  const bottom = (vv ? vv.height + vv.offsetTop : window.innerHeight) - kbd - (document.body.classList.contains('editing') ? 56 : 8);
  const top = 56;
  if (r.bottom > bottom || r.top < top) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
}
