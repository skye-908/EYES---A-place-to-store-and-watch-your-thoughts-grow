// Phones: a light swipe left / right on a page goes to the next / previous object
// of the set it was opened from (the previous / next bar). The page follows the
// finger; let go past a quarter of the width and it slides out while the other
// slides in.

import { useEffect, type RefObject } from 'react';
import { navigateInstant } from '../state/router';

/** How the next page should come in (set just before going there). */
let entering: 'from-right' | 'from-left' | null = null;
export function takeSwipeEntry(): 'from-right' | 'from-left' | null {
  const e = entering;
  entering = null;
  return e;
}

const IGNORE = '.view-tabs, .map-editor, .grid-scroll, .kanban, .table-block, .gallery, .columns, input, textarea, select, .mobile-kbd-bar, .mobile-palette, .popover, .modal';

export function useSwipeNav(ref: RefObject<HTMLElement | null>, prevId?: string, nextId?: string): void {
  useEffect(() => {
    const root = ref.current;
    if (!root || !window.matchMedia('(pointer: coarse)').matches) return;
    const content = () => root.firstElementChild as HTMLElement | null;
    let start: { x: number; y: number; t: number } | null = null;
    let mode: 'h' | 'v' | null = null;
    let dx = 0;
    const set = (x: number, animate: boolean) => {
      const el = content();
      if (!el) return;
      el.style.transition = animate ? 'transform 0.2s ease-out, opacity 0.2s ease-out' : 'none';
      el.style.transform = x ? `translateX(${x}px)` : '';
      el.style.opacity = x ? String(1 - Math.min(0.5, Math.abs(x) / root.clientWidth)) : '';
    };
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      start = null;
      mode = null;
      dx = 0;
      if (!t || e.touches.length > 1 || document.documentElement.classList.contains('touch-dragging')) return;
      // Leave the screen edges to the system's back gesture.
      if (t.clientX < 24 || t.clientX > window.innerWidth - 24) return;
      if ((e.target as Element).closest(IGNORE)) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) return;
      start = { x: t.clientX, y: t.clientY, t: Date.now() };
    };
    const onMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!start || !t || document.documentElement.classList.contains('touch-dragging')) return;
      const x = t.clientX - start.x;
      const y = t.clientY - start.y;
      if (!mode) {
        if (Math.abs(x) > 14 && Math.abs(x) > Math.abs(y) * 1.6) mode = 'h';
        else if (Math.abs(y) > 12) mode = 'v';
        else return;
      }
      if (mode !== 'h') return;
      e.preventDefault();
      // No page that way: it only gives a little.
      const has = x < 0 ? !!nextId : !!prevId;
      dx = has ? x : x * 0.25;
      set(dx, false);
    };
    const onEnd = () => {
      if (mode !== 'h' || !start) {
        start = null;
        return;
      }
      const fast = Math.abs(dx) / Math.max(1, Date.now() - start.t) > 0.5;
      const to = dx < 0 ? nextId : prevId;
      start = null;
      if (to && (Math.abs(dx) > root.clientWidth * 0.25 || (fast && Math.abs(dx) > 40))) {
        const w = root.clientWidth;
        set(dx < 0 ? -w : w, true);
        entering = dx < 0 ? 'from-right' : 'from-left';
        setTimeout(() => navigateInstant({ name: 'object', id: to }), 170);
      } else set(0, true);
    };
    root.addEventListener('touchstart', onStart, { passive: true });
    root.addEventListener('touchmove', onMove, { passive: false });
    root.addEventListener('touchend', onEnd);
    root.addEventListener('touchcancel', onEnd);
    return () => {
      root.removeEventListener('touchstart', onStart);
      root.removeEventListener('touchmove', onMove);
      root.removeEventListener('touchend', onEnd);
      root.removeEventListener('touchcancel', onEnd);
    };
  }, [ref, prevId, nextId]);
}
