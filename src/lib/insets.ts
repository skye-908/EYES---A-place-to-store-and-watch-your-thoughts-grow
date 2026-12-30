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

/** The keyboard's height last time it was up, with the phone upright and on its side: used before it reports this time. */
const KBD_KEYS = ['eyes.kbdH', 'eyes.kbdHWide'] as const;
const side = () => ((window.screen?.orientation?.type ?? '').startsWith('landscape') ? 1 : 0);
const lastKbds = KBD_KEYS.map((k) => {
  try {
    return Number(localStorage.getItem(k)) || 0;
  } catch {
    return 0; // no storage
  }
});

/**
 * How much of the screen the on-screen keyboard takes once it is up (when it is not up yet:
 * as last time, or a guess on the tall side the first time). 0 on a computer.
 */
export function expectedKeyboard(): number {
  if (!window.matchMedia('(pointer: coarse)').matches) return 0;
  return lastKbds[side()] || Math.round(Math.min(window.innerHeight * 0.45, 400));
}

export function initNativeInsets(): void {
  const w = window as unknown as { EyesInsets?: Bridge; __eyesInsets?: (csv: string) => void };
  let fullHeight = window.innerHeight;
  let width = window.innerWidth;
  let kbd = 0;
  const apply = (csv: string) => {
    const [top, right, bottom, left, ime = 0] = csv.split(',').map((x) => Math.max(0, Number(x) || 0));
    const s = document.documentElement.style;
    if (window.innerWidth !== width) {
      // Turned: as tall as it is now (more, once the keyboard is down).
      width = window.innerWidth;
      fullHeight = window.innerHeight;
    }
    if (!ime) fullHeight = Math.max(fullHeight, window.innerHeight);
    // What the keyboard covers, less what the WebView already gave up for it.
    const next = ime ? Math.max(0, Math.round(ime - (fullHeight - window.innerHeight))) : 0;
    if (next !== kbd) {
      kbd = next;
      s.setProperty('--kbd-h', `${kbd}px`);
      document.documentElement.classList.toggle('kbd-open', ime > 0);
      if (kbd) {
        const turned = side();
        if (kbd !== lastKbds[turned]) {
          lastKbds[turned] = kbd;
          try {
            localStorage.setItem(KBD_KEYS[turned], String(kbd));
          } catch {
            /* no storage */
          }
        }
        requestAnimationFrame(() => revealFocused());
      }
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
  if (turns()) screenHost()?.turn?.(true);
  window.addEventListener('resize', read);
  // A field tapped while the keyboard is down: it is coming up, as tall as last time.
  // Scroll now, along with it, instead of once it has finished opening.
  document.addEventListener('focusin', () => {
    const last = lastKbds[side()];
    if (!kbd && last && window.matchMedia('(pointer: coarse)').matches) setTimeout(() => revealFocused(last), 30);
    else setTimeout(() => revealFocused(), 120);
  });
  // The first insets can arrive just after the page starts.
  setTimeout(read, 300);
  setTimeout(read, 1500);
}

/**
 * Scroll the line being edited into view when the keyboard (or a bar above it)
 * would hide it: the caret's line, not the whole block (a long paragraph is
 * taller than what is left above the keyboard). `expectKbd`: the keyboard is on
 * its way up and will be this tall.
 */
export function revealFocused(expectKbd = 0): void {
  const el = document.activeElement as HTMLElement | null;
  if (!el || el === document.body || !el.matches('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) return;
  const sel = window.getSelection();
  let r = el.getBoundingClientRect();
  if (sel && sel.rangeCount && el.contains(sel.anchorNode)) {
    const rects = sel.getRangeAt(0).getClientRects();
    const c = rects[rects.length - 1] ?? sel.getRangeAt(0).getBoundingClientRect();
    if (c && (c.height || c.top)) r = c as DOMRect;
  }
  const root = getComputedStyle(document.documentElement);
  const kbd = Math.max(parseFloat(root.getPropertyValue('--kbd-h')) || 0, expectKbd);
  const vv = window.visualViewport;
  // The visible bottom: above the keyboard and the editing bar (about 56px).
  let bottom = (vv ? vv.height + vv.offsetTop : window.innerHeight) - kbd - (document.body.classList.contains('editing') || expectKbd ? 56 : 8);
  // A dialog's buttons stay at its bottom, over what scrolls under them.
  const foot = el.closest('.modal')?.querySelector<HTMLElement>('.dialog-actions');
  if (foot && !foot.contains(el)) bottom = Math.min(bottom - foot.offsetHeight, foot.getBoundingClientRect().top);
  const top = 56;
  const gap = 24;
  let delta = 0;
  if (r.bottom > bottom - 4) delta = r.bottom - (bottom - gap);
  else if (r.top < top) delta = r.top - top - gap;
  if (!delta) return;
  let box: HTMLElement | null = el.parentElement;
  while (box && !(box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
  if (!box) {
    el.scrollIntoView({ block: 'center' });
    return;
  }
  quickScroll(box, delta);
}

/** A short scroll (140 ms), quicker than the browser's smooth one. */
let scrolling = 0;
function quickScroll(box: HTMLElement, delta: number): void {
  const run = ++scrolling;
  const from = box.scrollTop;
  const t0 = performance.now();
  const step = (t: number) => {
    if (run !== scrolling) return;
    const k = Math.min(1, (t - t0) / 140);
    box.scrollTop = from + delta * (1 - (1 - k) ** 3);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---- turning the page with the phone, also where the phone is told not to (Android's
// 自動旋轉 off). MainActivity does it (scripts/android-insets.mjs).
type Screen = { turn?: (on: boolean) => void };
const screenHost = () => (window as unknown as { EyesScreen?: Screen }).EyesScreen;
const TURN_KEY = 'eyes.turn';

export const canTurn = (): boolean => !!screenHost();
export const turns = (): boolean => {
  try {
    return localStorage.getItem(TURN_KEY) === 'on';
  } catch {
    return false;
  }
};
export function setTurns(on: boolean): void {
  try {
    localStorage.setItem(TURN_KEY, on ? 'on' : 'off');
  } catch {
    /* no storage */
  }
  screenHost()?.turn?.(on);
}
