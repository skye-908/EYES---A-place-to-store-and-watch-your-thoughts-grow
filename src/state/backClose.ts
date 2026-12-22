// The back button (Android's, a mouse's, the browser's) closes the topmost open
// panel, menu or dialog first, instead of leaving the page.
//
// Opening one adds a history entry for the same address. Back pops that entry and
// closes the panel. A panel closed any other way leaves its entry behind, spent:
// nothing goes back in history on its own (a delayed history.back() could land
// after the next page opened, and back then skipped a page). Instead:
//  - Android's back (router.backButton) jumps straight to the right entry;
//  - a page opened from a spent entry takes its place (router.navigate);
//  - the browser's back landing on a spent entry keeps going back.

import { useEffect, useRef } from 'react';
import { notePush } from './router';

interface Layer {
  id: number;
  /** Depth of its history entry (history.state.eyesIdx). */
  idx: number;
  close: () => void;
}

const MARK = 'eyesLayer';
const stack: Layer[] = [];
let seq = 0;
let installed = false;

const stateOf = () => (history.state ?? {}) as Record<string, unknown>;

/** The entry shown before the latest history move (to see where back came from). */
type Entry = { state: Record<string, unknown>; href: string };
let last: Entry | null = null;
/** Call after anything that adds or replaces a history entry. */
export function noteEntry(): void {
  last = { state: stateOf(), href: location.href };
}
/** The next popstate is a jump to an entry chosen on purpose (Android's back). */
let jumping = false;
/** Going on back over spent entries by itself, and where the person's back began. */
let passing = false;
let origin: Entry | null = null;
export function jumpBack(delta: number): void {
  jumping = true;
  history.go(delta);
}
const spent = (s: Record<string, unknown>) => !!s[MARK] && !stack.some((l) => l.id === s[MARK]);

/** The entry of a panel (open or closed) is the current one. */
export const onLayerEntry = (): boolean => !!stateOf()[MARK];

function install() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('popstate', () => {
    const s = stateOf();
    if (!passing) origin = last;
    passing = false;
    noteEntry();
    const chosen = jumping;
    jumping = false;
    if (!chosen) {
      // Landed on the entry of a panel that is already closed: keep going back.
      if (spent(s)) {
        passing = true;
        history.back();
        return;
      }
      // A back that began on such an entry and only reached the same page under
      // it shows nothing new: keep going (as if the entry were not there).
      const from = origin;
      if (from && spent(from.state) && from.href === location.href && !s[MARK] && (Number(s.eyesIdx) || 0) < (Number(from.state.eyesIdx) || 0)) {
        origin = null;
        passing = true;
        history.back();
        return;
      }
    }
    // Back left the entries of open panels: close them, topmost first.
    const at = Number(s.eyesIdx) || 0;
    while (stack.length && stack[stack.length - 1].idx > at) stack.pop()!.close();
  });
}

/** A panel, menu or dialog is open (Android's back closes it first). */
export const hasOpenLayer = (): boolean => stack.length > 0;

/** The depth of the topmost open panel's entry. */
export const topLayerIndex = (): number => stack[stack.length - 1]?.idx ?? 0;

/** While `open`, the back button calls `close` instead of navigating. */
export function useBackClose(open: boolean, close: () => void): void {
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    if (!open) return;
    install();
    const idx = (Number(stateOf().eyesIdx) || 0) + 1;
    const layer: Layer = { id: ++seq, idx, close: () => closeRef.current() };
    stack.push(layer);
    history.pushState({ ...stateOf(), [MARK]: layer.id, eyesIdx: idx }, '', location.href);
    notePush(idx, 'layer');
    noteEntry();
    return () => {
      const i = stack.indexOf(layer);
      if (i >= 0) stack.splice(i, 1); // closed another way: its entry stays, spent
    };
  }, [open]);
}
