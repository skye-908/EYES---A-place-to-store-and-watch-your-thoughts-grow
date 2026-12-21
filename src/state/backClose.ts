// The back button (Android's, a mouse's, the browser's) closes the topmost open
// panel, menu or dialog first, instead of leaving the page.
//
// Opening one adds a history entry for the same address. Back pops that entry and
// closes the panel. A panel closed any other way marks its entry as spent; spent
// entries are removed right away when they are still on top, and otherwise skipped
// whenever back lands on them.

import { useEffect, useRef } from 'react';
import { notePush } from './router';

interface Layer {
  id: number;
  close: () => void;
}

const MARK = 'eyesLayer';
const stack: Layer[] = [];
let seq = 0;
let installed = false;

const stateOf = () => (history.state ?? {}) as Record<string, unknown>;

function install() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('popstate', () => {
    const s = stateOf();
    // Landed on the entry of a panel that is already closed: keep going back.
    if (s[MARK] && !stack.some((l) => l.id === s[MARK])) {
      history.back();
      return;
    }
    // Back left the entry of the topmost open panel: close it.
    const top = stack[stack.length - 1];
    if (top && s[MARK] !== top.id) {
      stack.pop();
      top.close();
    }
  });
}

/** A panel, menu or dialog is open (Android's back closes it first). */
export const hasOpenLayer = (): boolean => stack.length > 0;

/** While `open`, the back button calls `close` instead of navigating. */
export function useBackClose(open: boolean, close: () => void): void {
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    if (!open) return;
    install();
    const layer: Layer = { id: ++seq, close: () => closeRef.current() };
    stack.push(layer);
    const idx = (Number(stateOf().eyesIdx) || 0) + 1;
    history.pushState({ ...stateOf(), [MARK]: layer.id, eyesIdx: idx }, '', location.href);
    notePush(idx, 'layer');
    return () => {
      const i = stack.indexOf(layer);
      if (i < 0) return; // closed by back: its entry is already gone
      stack.splice(i, 1);
      // Closed another way. If its entry is still the current one, drop it once
      // anything that closed it (such as following a link) has had its turn.
      setTimeout(() => {
        if (stateOf()[MARK] === layer.id) history.back();
      }, 0);
    };
  }, [open]);
}
