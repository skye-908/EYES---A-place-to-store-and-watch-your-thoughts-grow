// The open tabs put in order by dragging them, along the top of the window (a computer) or
// in the drawer (a phone). The mouse takes a tab at once; a finger holds it for a moment
// first, so a swipe still scrolls. The dragged tab follows the pointer and the others make
// room; near the end of a list that scrolls, it scrolls.
import { useEffect, useRef, type RefObject } from 'react';
import { motionOn } from '../components/motion';

const HOLD = 280;
const EDGE = 36;

/** `list`: holds the tabs (data-tab="<id>"), side by side (`across`) or below each other. */
export function useTabOrder(list: RefObject<HTMLElement | null>, across: boolean, shown: boolean, onMove: (id: string, to: number) => void): void {
  const move = useRef(onMove);
  move.current = onMove;

  useEffect(() => {
    const box = list.current;
    if (!box) return;
    const at = (e: PointerEvent) => (across ? e.clientX : e.clientY);
    const span = (el: Element) => {
      const r = el.getBoundingClientRect();
      return across ? { from: r.left, to: r.right } : { from: r.top, to: r.bottom };
    };
    const scrolled = () => (across ? box.scrollLeft : box.scrollTop);
    const shift = (el: HTMLElement, by: number) => (el.style.transform = by ? `translate${across ? 'X' : 'Y'}(${by}px)` : '');

    let stop: ((keep: boolean) => void) | null = null;
    let sorting = false;

    const down = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      const own = target.closest<HTMLElement>('[data-tab]');
      if (e.button || !e.isPrimary || !own || stop || target.closest('[data-no-drag]')) return;
      const start = { x: e.clientX, y: e.clientY };
      const mouse = e.pointerType === 'mouse';
      let pos = at(e);
      let sort: { update: () => void; drop: (keep: boolean) => void } | null = null;
      let frame = 0;

      const begin = () => {
        const all = [...box.querySelectorAll<HTMLElement>('[data-tab]')];
        const mine = all.indexOf(own);
        if (mine < 0 || all.length < 2) return;
        const spans = all.map(span);
        const [first, last, me] = [spans[0], spans[all.length - 1], spans[mine]];
        // What its place takes, with the gap to the next.
        const room = me.to - me.from + (spans[1].from - spans[0].to);
        const [from, was] = [pos, scrolled()];
        let to = mine;
        sorting = true;
        if (!mouse) navigator.vibrate?.(12);
        box.classList.add('sorting');
        own.classList.add('dragging');
        const update = () => {
          const by = Math.max(first.from - me.from, Math.min(last.to - me.to, pos - from + scrolled() - was));
          to = mine;
          spans.forEach((s, i) => {
            if (i === mine) return;
            const middle = (s.from + s.to) / 2;
            const makes = i > mine ? me.to + by > middle : me.from + by < middle;
            if (makes) to += i > mine ? 1 : -1;
            shift(all[i], makes ? (i > mine ? -room : room) : 0);
          });
          shift(own, by);
        };
        const drop = (keep: boolean) => {
          const left = span(own).from;
          box.classList.remove('sorting');
          own.classList.remove('dragging');
          all.forEach((el) => shift(el, 0));
          if (keep && to !== mine) move.current(own.dataset.tab!, to);
          // It goes on from where it was let go to its place.
          queueMicrotask(() => {
            const by = left - span(own).from;
            if (Math.abs(by) > 1 && motionOn()) own.animate([{ transform: `translate${across ? 'X' : 'Y'}(${by}px)` }, { transform: 'none' }], { duration: 160, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
          });
        };
        sort = { update, drop };
        frame = requestAnimationFrame(function step() {
          const r = span(box);
          const before = scrolled();
          const by = pos < r.from + EDGE ? -Math.min(10, (r.from + EDGE - pos) / 4) : pos > r.to - EDGE ? Math.min(10, (pos - r.to + EDGE) / 4) : 0;
          if (by) box.scrollBy(across ? by : 0, across ? 0 : by);
          if (scrolled() !== before) update();
          frame = requestAnimationFrame(step);
        });
      };
      const held = mouse ? 0 : window.setTimeout(begin, HOLD);

      const moved = (ev: PointerEvent) => {
        if (ev.pointerId !== e.pointerId) return;
        pos = at(ev);
        if (!sort) {
          const far = Math.hypot(ev.clientX - start.x, ev.clientY - start.y);
          if (mouse ? far < 6 : far < 10) return;
          if (!mouse) return end(false); // a swipe
          begin();
          if (!sort) return end(false);
        }
        (sort as { update: () => void } | null)?.update();
      };
      const up = (ev: PointerEvent) => ev.pointerId === e.pointerId && end(true);
      const cancel = (ev: PointerEvent) => ev.pointerId === e.pointerId && end(false);
      const key = (ev: KeyboardEvent) => {
        if (ev.key !== 'Escape' || !sort) return;
        ev.preventDefault();
        ev.stopPropagation();
        end(false);
      };
      const end = (keep: boolean) => {
        clearTimeout(held);
        cancelAnimationFrame(frame);
        window.removeEventListener('pointermove', moved);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', cancel);
        window.removeEventListener('keydown', key, true);
        stop = null;
        sort?.drop(keep);
        // (The click that comes with letting go is not one on the tab.)
        window.setTimeout(() => (sorting = false));
      };
      stop = end;
      window.addEventListener('pointermove', moved);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', cancel);
      window.addEventListener('keydown', key, true);
    };
    const click = (e: MouseEvent) => {
      if (!sorting) return;
      e.preventDefault();
      e.stopPropagation();
    };
    // Held, the finger moves the tab, not the list; and no menu opens for it.
    const touch = (e: TouchEvent) => sorting && e.cancelable && e.preventDefault();
    // (A picture in it would be dragged by itself.)
    const native = (e: Event) => e.preventDefault();
    const menu = (e: Event) => (sorting || stop) && e.preventDefault();

    box.addEventListener('pointerdown', down);
    box.addEventListener('click', click, true);
    box.addEventListener('touchmove', touch, { passive: false });
    box.addEventListener('contextmenu', menu);
    box.addEventListener('dragstart', native);
    return () => {
      stop?.(false);
      box.removeEventListener('pointerdown', down);
      box.removeEventListener('click', click, true);
      box.removeEventListener('touchmove', touch);
      box.removeEventListener('contextmenu', menu);
      box.removeEventListener('dragstart', native);
    };
  }, [list, across, shown]);
}
