// A list put in order by dragging its rows' ⠿ with a finger or the mouse (pointer events),
// or with the arrow keys. Rows carry data-drag="<id>"; near the edge of what scrolls, it scrolls.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';

const EDGE = 44;

function scrollerOf(el: HTMLElement): HTMLElement | null {
  let box = el.parentElement;
  while (box && !(box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
  return box;
}

interface Order {
  /** Now dragged, and before which of the other rows it would go (their number: after all). */
  drag: { id: string; over: number } | null;
  /** For the row's ⠿. */
  grip: (id: string) => { onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void; onKeyDown: (e: KeyboardEvent) => void };
  /** The row's classes while something is dragged. */
  rowClass: (id: string) => string;
}

/**
 * `ids`: the rows in order. `withIt`: the rows that go along with one (its sub-items).
 * `onMove(id, to)`: `to` counts the rows that stay above it.
 */
export function useDragOrder(list: RefObject<HTMLElement | null>, ids: string[], withIt: (id: string) => string[], onMove: (id: string, to: number) => void): Order {
  const [drag, setDrag] = useState<Order['drag']>(null);
  const now = useRef({ ids, withIt, onMove });
  now.current = { ids, withIt, onMove };
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const othersOf = (id: string) => {
    const own = new Set(now.current.withIt(id));
    return now.current.ids.filter((x) => !own.has(x));
  };

  const onPointerDown = (id: string, e: ReactPointerEvent<HTMLElement>) => {
    if (e.button) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const box = scrollerOf(el);
    const foot = box?.querySelector<HTMLElement>('.dialog-actions')?.offsetHeight ?? 0;
    let y = e.clientY;
    const moved = { yet: false };
    const over = () => {
      const others = new Set(othersOf(id));
      return [...(list.current?.querySelectorAll<HTMLElement>('[data-drag]') ?? [])].filter((r) => {
        if (!others.has(r.dataset.drag ?? '')) return false;
        const rect = r.getBoundingClientRect();
        return y > rect.top + rect.height / 2;
      }).length;
    };
    const show = () => setDrag((d) => (d?.id === id && d.over === over() ? d : { id, over: over() }));
    let frame = requestAnimationFrame(function step() {
      if (box && moved.yet) {
        const r = box.getBoundingClientRect();
        const before = box.scrollTop;
        const up = r.top + EDGE - y;
        const down = y - (r.bottom - foot - EDGE);
        if (up > 0) box.scrollTop -= Math.min(12, 2 + up / 4);
        else if (down > 0) box.scrollTop += Math.min(12, 2 + down / 4);
        if (box.scrollTop !== before) show();
      }
      frame = requestAnimationFrame(step);
    });
    const onPointerMove = (ev: PointerEvent) => {
      moved.yet = true;
      y = ev.clientY;
      show();
    };
    const end = () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', end);
      stop.current = null;
      setDrag(null);
    };
    const onUp = (ev: PointerEvent) => {
      y = ev.clientY;
      const to = over();
      end();
      if (moved.yet) now.current.onMove(id, to);
    };
    stop.current = end;
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', end);
  };

  const onKeyDown = (id: string, e: KeyboardEvent) => {
    const by = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (!by) return;
    e.preventDefault();
    const { ids: all, withIt: under, onMove: go } = now.current;
    const at = all.indexOf(id);
    if (at + by < 0) return;
    // Up past a row that goes along with another: above that other one.
    const to = by < 0 ? all.findIndex((x) => under(x).includes(all[at - 1]) && !under(x).includes(id)) : at + 1;
    go(id, to < 0 ? at - 1 : to);
  };

  const others = drag ? othersOf(drag.id) : [];
  return {
    drag,
    grip: (id) => ({ onPointerDown: (e) => onPointerDown(id, e), onKeyDown: (e) => onKeyDown(id, e) }),
    rowClass: (id) => {
      if (!drag) return '';
      const at = others.indexOf(id);
      if (at < 0) return 'dragging';
      return at === drag.over ? 'drop' : drag.over === others.length && at === others.length - 1 ? 'drop-after' : '';
    },
  };
}
