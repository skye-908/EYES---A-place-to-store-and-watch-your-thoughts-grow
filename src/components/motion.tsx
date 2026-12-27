// The moves the interface makes that CSS alone cannot: the mark under the chosen
// tab, lists arriving, and rows going to their new places. How they look (俐落流暢 or
// 終端機) is in styles/motion.css; 介面動畫 off, or the system asking for reduced
// motion, stops them all.
import { Component, createRef, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { comingBack } from '../state/router';

const root = () => document.documentElement;
export const motionOn = (): boolean => root().dataset.motion !== 'off' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const terminal = () => root().dataset.motionStyle === 'terminal';

/** How long a list takes to arrive (its last row included); then its class is taken off, so later rows do not wait. */
const ARRIVE_MS = 1000;

/** The class that lets what is inside arrive one after another: when first shown, and not on going back to it. */
export function useArrive(): string {
  const [on, setOn] = useState(() => motionOn() && !comingBack());
  useEffect(() => {
    if (!on) return;
    const t = setTimeout(() => setOn(false), ARRIVE_MS);
    return () => clearTimeout(t);
  }, [on]);
  return on ? ' arrive' : '';
}

export function Arrive({ className, children }: { className: string; children: ReactNode }) {
  return <div className={className + useArrive()}>{children}</div>;
}

/** The mark of the chosen tab: put last inside the tabs, it slides to the chosen one. */
export function TabInk() {
  const ref = useRef<HTMLSpanElement>(null);
  const place = () => {
    const el = ref.current;
    const on = el?.parentElement?.querySelector<HTMLElement>(':scope > [aria-selected="true"], :scope > .on');
    if (!el) return;
    el.style.opacity = on ? '1' : '0';
    if (!on) return;
    el.style.width = `${on.offsetWidth}px`;
    el.style.transform = `translateX(${on.offsetLeft}px)`;
  };
  // Its tabs were drawn again: another one may be chosen, or have another name.
  useLayoutEffect(place);
  useEffect(() => {
    const el = ref.current;
    const tabs = el?.parentElement;
    if (!el || !tabs) return;
    // Put in its first place without a slide.
    const f = requestAnimationFrame(() => el.classList.add('ready'));
    const ro = new ResizeObserver(place);
    ro.observe(tabs);
    for (const t of tabs.children) if (t !== el) ro.observe(t);
    return () => {
      cancelAnimationFrame(f);
      ro.disconnect();
    };
  }, []);
  return <span ref={ref} className="tab-ink" aria-hidden="true" />;
}

/** More rows than this are not measured: the list would be slow to change. */
const MOST = 150;
type Places = Map<string, DOMRect>;

/**
 * Rows ([data-row]) that change places go there instead of jumping: sorted, filtered,
 * or dropped in another column. `order` changes when they do.
 */
export class Reflow extends Component<{ order: string; children: ReactNode }> {
  private ref = createRef<HTMLDivElement>();

  private places(): Places | null {
    const rows = this.ref.current?.querySelectorAll<HTMLElement>('[data-row]') ?? [];
    if (!rows.length || rows.length > MOST) return null;
    return new Map([...rows].map((el) => [el.dataset.row!, el.getBoundingClientRect()]));
  }

  getSnapshotBeforeUpdate(prev: { order: string }): Places | null {
    return prev.order !== this.props.order && motionOn() ? this.places() : null;
  }

  componentDidUpdate(_prev: unknown, _state: unknown, before: Places | null) {
    if (!before) return;
    const after = this.places();
    if (!after) return;
    const steps = terminal();
    const vh = window.innerHeight;
    this.ref.current!.querySelectorAll<HTMLElement>('[data-row]').forEach((el) => {
      const now = after.get(el.dataset.row!)!;
      const was = before.get(el.dataset.row!);
      if (now.top > vh && (!was || was.top > vh)) return;
      if (!was) {
        el.animate([{ opacity: 0, transform: 'scale(0.96)' }, {}], { duration: 260, easing: steps ? 'steps(4)' : 'ease-out' });
        return;
      }
      const dx = was.left - now.left;
      const dy = was.top - now.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], {
        duration: steps ? 260 : 340,
        easing: steps ? 'steps(6)' : 'cubic-bezier(0.2, 0.8, 0.2, 1)',
      });
    });
  }

  render() {
    return (
      <div className="reflow" ref={this.ref}>
        {this.props.children}
      </div>
    );
  }
}
