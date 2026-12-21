// Drag a set's view tabs into a new order: with the mouse, press and move;
// with a finger, hold a moment and then move (a quick swipe still scrolls the
// tabs). The tab under the pointer shows where it will go.
import { useRef, useState, type RefObject } from 'react';

const HOLD_MS = 350;

export function useTabDrag(strip: RefObject<HTMLElement | null>, ids: string[], onReorder: (ids: string[]) => void) {
  const [drag, setDrag] = useState<{ id: string; at: number } | null>(null);
  /** The click that ends a drag does not also open the tab. */
  const dragged = useRef(false);

  const onPointerDown = (id: string) => (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || ids.length < 2) return;
    const touch = e.pointerType !== 'mouse';
    const start = { x: e.clientX, y: e.clientY };
    let active = false;
    let at = ids.indexOf(id);
    dragged.current = false;

    const indexAt = (x: number) =>
      [...(strip.current?.querySelectorAll<HTMLElement>('[data-tab-id]') ?? [])].filter((t) => {
        if (t.dataset.tabId === id) return false;
        const r = t.getBoundingClientRect();
        return x > r.left + r.width / 2;
      }).length;
    const begin = () => {
      active = true;
      dragged.current = true;
      setDrag({ id, at });
      if (touch) navigator.vibrate?.(10);
      document.documentElement.classList.add('tab-dragging');
    };
    const timer = touch ? window.setTimeout(begin, HOLD_MS) : 0;
    // While dragging with a finger, the page and the tabs must not scroll.
    const noScroll = (ev: TouchEvent) => active && ev.cancelable && ev.preventDefault();
    const noMenu = (ev: Event) => ev.preventDefault();

    const move = (ev: PointerEvent) => {
      const d = Math.hypot(ev.clientX - start.x, ev.clientY - start.y);
      if (!active) {
        if (touch) {
          if (d > 8) end(false); // a swipe: let it scroll
        } else if (d > 5) begin();
        return;
      }
      // Near an edge of the strip: scroll it along.
      const s = strip.current;
      if (s) {
        const r = s.getBoundingClientRect();
        if (ev.clientX < r.left + 30) s.scrollLeft -= 10;
        else if (ev.clientX > r.right - 30) s.scrollLeft += 10;
      }
      at = indexAt(ev.clientX);
      setDrag({ id, at });
    };
    const end = (drop: boolean) => {
      clearTimeout(timer);
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', cancel);
      document.removeEventListener('touchmove', noScroll);
      document.removeEventListener('contextmenu', noMenu);
      document.documentElement.classList.remove('tab-dragging');
      if (active && drop) {
        const others = ids.filter((x) => x !== id);
        others.splice(at, 0, id);
        if (others.join() !== ids.join()) onReorder(others);
      }
      active = false;
      setDrag(null);
    };
    const up = () => end(true);
    const cancel = () => end(false);
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', cancel);
    document.addEventListener('touchmove', noScroll, { passive: false });
    document.addEventListener('contextmenu', noMenu);
  };

  /** Swallow the click that ends a drag. */
  const onClickCapture = (e: React.MouseEvent) => {
    if (!dragged.current) return;
    dragged.current = false;
    e.preventDefault();
    e.stopPropagation();
  };

  /** Classes for a tab: the one being dragged, and the line where it would go. */
  const tabClass = (id: string): string => {
    if (!drag) return '';
    if (id === drag.id) return ' tab-dragged';
    const others = ids.filter((x) => x !== drag.id);
    const i = others.indexOf(id);
    if (i === drag.at) return ' drop-before';
    if (drag.at === others.length && i === others.length - 1) return ' drop-after';
    return '';
  };

  return { onPointerDown, onClickCapture, tabClass, dragging: !!drag };
}
