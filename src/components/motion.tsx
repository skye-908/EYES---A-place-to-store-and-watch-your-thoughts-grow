// The moves the interface makes that CSS alone cannot: the mark under the chosen
// tab, lists arriving, and rows going to their new places. How they look (俐落流暢,
// 終端機 or 未來科技) is in styles/motion.css; 介面動畫 off, or the system asking for reduced
// motion, stops them all.
import {
  Component,
  createRef,
  startTransition,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import { comingBack, comingBackTo } from "../state/router";

const root = () => document.documentElement;
export const motionOn = (): boolean =>
  root().dataset.motion !== "off" &&
  !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const terminal = () => root().dataset.motionStyle === "terminal";
const hud = () => root().dataset.motionStyle === "hud";
/** Going to a new place, in the chosen style. */
const travel = (ms = 300): KeyframeAnimationOptions =>
  terminal()
    ? { duration: Math.min(ms, 260), easing: "steps(6)" }
    : hud()
      ? { duration: ms * 1.15, easing: "cubic-bezier(0.16, 1, 0.3, 1)" }
      : { duration: ms, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" };

/** What arrives one after another, by what holds it. */
const ARRIVING: Record<string, string> = {
  home: ":scope > :not(.home-body), .home-body .block-row, .activity-day",
  "view-body": ".card, .list-row, .kanban-col, tbody tr",
  settings: ":scope > .settings-card",
  "type-grid": ":scope > .type-card",
  "tasks-body": ".task-shelf, .task-card",
  "activity-days": ":scope > .activity-list",
  "bin-list": ".home-row",
  "shared-list": ".shared-item",
};
/** No more of them than this are looked at: the rest is under the screen. */
const LOOKED_AT = 200;

/**
 * What is in `box` and on the screen arrives, one after another. Begun from here and not by
 * a class on what holds the rows: the styles of everything in it were computed twice more
 * for that, and rows far under the screen moved too.
 */
function arrive(box: Element, wait = 0): () => void {
  const rows: HTMLElement[] = [];
  let looked = 0;
  const kind = Object.keys(ARRIVING).find((c) => box.classList.contains(c));
  if (!kind) return () => undefined;
  for (const el of box.querySelectorAll<HTMLElement>(ARRIVING[kind])) {
    if (++looked > LOOKED_AT) break;
    const r = el.getBoundingClientRect();
    if (r.height && r.bottom > 0 && r.top < window.innerHeight) rows.push(el);
  }
  const ran = rows.map((el, i) => {
    const cell = el.classList.contains("activity-day");
    const from: Keyframe[] = cell
      ? [{ opacity: 0, transform: "scale(0.3)" }, {}]
      : terminal()
        ? [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0)" }]
        : hud()
          ? [
              { opacity: 0, transform: "translateY(14px) scaleX(0.9)" },
              { opacity: 1, offset: 0.3 },
              { opacity: 0.5, offset: 0.4 },
              {},
            ]
          : [{ opacity: 0, transform: "translateY(16px)" }, {}];
    return el.animate(from, {
      duration: hud() ? 480 : 360,
      easing: terminal() && !cell ? "steps(10, end)" : travel().easing,
      delay: wait + Math.min(i, 12) * (hud() ? 38 : 32),
      fill: "backwards",
    });
  });
  // 終端機: the greeting is typed, with a cursor that stays a moment.
  const greet = terminal() ? box.querySelector(".home-greet") : null;
  greet?.classList.add("typed");
  const t = setTimeout(() => greet?.classList.remove("typed"), wait + 1000);
  return () => {
    clearTimeout(t);
    greet?.classList.remove("typed");
    ran.forEach((a) => a.cancel());
  };
}

/** What it is put on lets what is inside arrive one after another: when first shown (or first `ready`), and not on going back to it. */
export function useArrive(ready = true): RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null);
  const [comes] = useState(() => motionOn() && !comingBack());
  useLayoutEffect(() => {
    if (comes && ready && ref.current) return arrive(ref.current);
  }, [comes, ready]);
  return ref;
}

export function Arrive({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}) {
  return (
    <div className={className} ref={useArrive()}>
      {children}
    </div>
  );
}

const FIRST = 60;
/**
 * A long list as it is first shown: a screenful, and the rest once the page has come in (it
 * came late, and late by the length of the list). All of it at once where it was scrolled down before.
 */
export function useGradual<T>(rows: T[], whole: boolean): T[] {
  const [most, setMost] = useState(() =>
    whole || rows.length < FIRST * 1.5 || comingBackTo() > 0 ? Infinity : FIRST,
  );
  const left = most < rows.length;
  useEffect(() => {
    if (!left) return;
    let t = 0;
    const more = () => {
      if (changing()) t = window.setTimeout(more, 60);
      else startTransition(() => setMost((n) => n * 3));
    };
    t = window.setTimeout(more, most === FIRST ? 420 : 60);
    return () => clearTimeout(t);
  }, [left, most]);
  return left ? rows.slice(0, most) : rows;
}

/** The mark of the chosen tab: put last inside the tabs, it slides to the chosen one. */
export function TabInk() {
  const ref = useRef<HTMLSpanElement>(null);
  const place = () => {
    const el = ref.current;
    const on = el?.parentElement?.querySelector<HTMLElement>(
      ':scope > [aria-selected="true"], :scope > .on',
    );
    if (!el) return;
    el.style.opacity = on ? "1" : "0";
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
    const f = requestAnimationFrame(() => el.classList.add("ready"));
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
    const rows =
      this.ref.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [];
    if (!rows.length || rows.length > MOST) return null;
    return new Map(
      [...rows].map((el) => [el.dataset.row!, el.getBoundingClientRect()]),
    );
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
    this.ref
      .current!.querySelectorAll<HTMLElement>("[data-row]")
      .forEach((el) => {
        const now = after.get(el.dataset.row!)!;
        const was = before.get(el.dataset.row!);
        if (now.top > vh && (!was || was.top > vh)) return;
        if (!was) {
          el.animate([{ opacity: 0, transform: "scale(0.96)" }, {}], {
            duration: 260,
            easing: steps ? "steps(4)" : "ease-out",
          });
          return;
        }
        const dx = was.left - now.left;
        const dy = was.top - now.top;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
        el.animate(
          [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
          travel(340),
        );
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

/** The mark behind the sidebar's chosen page: put last in the sidebar, it goes from one to the other. */
export function SideInk() {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const side = el?.parentElement;
    if (!el || !side) return;
    const place = () => {
      const on = side.querySelector<HTMLElement>(".side-action.active");
      el.style.opacity = on ? "1" : "0";
      if (!on) return;
      const a = side.getBoundingClientRect();
      const b = on.getBoundingClientRect();
      el.style.width = `${b.width}px`;
      el.style.height = `${b.height}px`;
      el.style.transform = `translate(${b.left - a.left}px, ${b.top - a.top}px)`;
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(side);
    return () => ro.disconnect();
  });
  useEffect(() => {
    const f = requestAnimationFrame(() => ref.current?.classList.add("ready"));
    return () => cancelAnimationFrame(f);
  }, []);
  return <span ref={ref} className="side-ink" aria-hidden="true" />;
}

/** What folds: it opens and closes to its height, and is gone from the page once closed. (Children as a function are made only when shown.) */
export function Fold({
  open,
  className = "",
  children,
}: {
  open: boolean;
  className?: string;
  children: ReactNode | (() => ReactNode);
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [kept, setKept] = useState(open);
  const was = useRef(open);
  if (open && !kept) setKept(true);
  useLayoutEffect(() => {
    if (was.current === open) return;
    was.current = open;
    const el = ref.current;
    if (!el || !motionOn()) {
      if (!open) setKept(false);
      return;
    }
    const h = el.scrollHeight;
    const shut = { height: "0px", opacity: 0.2 };
    const full = { height: `${h}px`, opacity: 1 };
    el.style.overflow = "clip";
    const a = el.animate(open ? [shut, full] : [full, shut], {
      ...travel(Math.min(320, 180 + h / 4)),
      fill: "forwards",
    });
    a.onfinish = () => {
      el.style.overflow = "";
      a.cancel();
      if (!open) setKept(false);
    };
    return () => {
      a.cancel();
      el.style.overflow = "";
      if (!open) setKept(false);
    };
  }, [open]);
  if (!open && !kept) return null;
  return (
    <div
      ref={ref}
      className={`fold ${className}`}
      aria-hidden={!open || undefined}
      inert={!open}
    >
      {typeof children === "function" ? children() : children}
    </div>
  );
}

/** Makes a change on the page, and lets what it moved (the elements `find` gives) go to its new place. */
export function glide(
  find: () => Iterable<HTMLElement>,
  change: () => void,
): void {
  if (!motionOn()) return change();
  const near = (r: DOMRect) =>
    r.bottom > -200 && r.top < window.innerHeight + 200;
  const before = new Map<HTMLElement, DOMRect>();
  for (const el of find()) {
    const r = el.getBoundingClientRect();
    if (r.top > -4000 && r.top < window.innerHeight + 4000) before.set(el, r);
  }
  flushSync(change);
  for (const el of find()) {
    const was = before.get(el);
    const now = el.getBoundingClientRect();
    if (!was || (!near(was) && !near(now))) continue;
    const dy = was.top - now.top;
    if (Math.abs(dy) >= 1)
      el.animate(
        [{ transform: `translateY(${dy}px)` }, { transform: "none" }],
        travel(280),
      );
  }
}

type WithTransition = Document & {
  startViewTransition?: (cb: () => void) => {
    ready: Promise<void>;
    finished: Promise<void>;
  };
};

/**
 * Another look for the whole screen (a theme), spreading from what was pressed;
 * or, `page`, the page alone shown again as if it were just opened.
 */
export function relook(
  at: Element | null,
  change: () => void,
  how: "theme" | "page" = "theme",
): void {
  const doc = document as WithTransition;
  if (!doc.startViewTransition || !motionOn()) return change();
  const el = root();
  const r = at?.getBoundingClientRect();
  el.style.setProperty(
    "--from-x",
    `${r ? r.left + r.width / 2 : window.innerWidth / 2}px`,
  );
  el.style.setProperty("--from-y", `${r ? r.top + r.height / 2 : 0}px`);
  el.dataset.nav = how === "theme" ? "theme" : "forward";
  const run = doc.startViewTransition(() => flushSync(change));
  run.ready.catch(() => undefined);
  void run.finished
    .finally(() => el.dataset.nav === "theme" && delete el.dataset.nav)
    .catch(() => undefined);
}

/** What closes by going out of the page at once: shown a moment longer while it leaves (motion.css, `.leaving`). */
const LEAVES = [
  "pop-layer",
  "modal-layer",
  "sheet-backdrop",
  "sidebar",
  "scrim",
  "side-panel",
  "tabs-panel",
  "browse-panel",
  "toast",
];
const LEAVE_MS = 240;
/** One page is becoming another (a view transition). */
function changing(): boolean {
  try {
    return root().matches(":active-view-transition");
  } catch {
    return false; // an older WebView
  }
}

/** The page next to something that came or went is wider or narrower at once: its content goes there instead of jumping. */
function makeRoom(by: Element, came: boolean): void {
  if (by.classList.contains("sidebar") && window.innerWidth > 900) {
    const area = document.querySelector<HTMLElement>(".page-area");
    const w =
      by.getBoundingClientRect().width ||
      parseFloat(getComputedStyle(root()).getPropertyValue("--side-w")) ||
      272;
    area?.animate(
      [{ transform: `translateX(${came ? -w : w}px)` }, { transform: "none" }],
      travel(300),
    );
  }
  if (by.classList.contains("side-panel") && window.innerWidth > 1100) {
    const col = document.querySelector<HTMLElement>(".main-col");
    const inner = col?.querySelector<HTMLElement>(".page-inner");
    if (!col || !inner) return;
    const most = parseFloat(getComputedStyle(inner).maxWidth) || Infinity;
    const w = col.clientWidth;
    const other = w + (came ? 1 : -1) * 340;
    const left = (width: number) => Math.max(0, (width - most) / 2);
    const dx = left(other) - left(w);
    if (Math.abs(dx) > 1)
      inner.animate(
        [{ transform: `translateX(${dx}px)` }, { transform: "none" }],
        travel(300),
      );
  }
}

/** Starts watching for what closes. React has let go of it by then: it is put back only to be seen leaving. */
export function watchLeaving(): void {
  const mark = (n: Node): n is HTMLElement =>
    n instanceof HTMLElement &&
    LEAVES.some((c) => n.classList.contains(c)) &&
    !n.classList.contains("leaving");
  new MutationObserver((list) => {
    if (!motionOn()) return;
    for (const m of list) {
      for (const n of m.addedNodes)
        if (
          mark(n) &&
          m.target instanceof Element &&
          !m.target.closest(".leaving")
        )
          makeRoom(n, true);
      for (const n of m.removedNodes) {
        if (
          !mark(n) ||
          n.isConnected ||
          !(m.target instanceof HTMLElement) ||
          !m.target.isConnected
        )
          continue;
        // Another one in its place already (a menu from a menu, the next message).
        if (
          n.classList.contains("toast") &&
          document.querySelector(".toast:not(.leaving)")
        )
          continue;
        if (n.classList.contains("side-panel")) {
          const box = m.target.getBoundingClientRect();
          if (window.innerWidth > 720)
            Object.assign(n.style, {
              top: `${box.top}px`,
              bottom: `${window.innerHeight - box.bottom}px`,
            });
        }
        n.classList.add("leaving");
        n.inert = true;
        n.setAttribute("aria-hidden", "true");
        document.body.append(n);
        // (Not while the page changes under it: that would end there and then.)
        const gone = () => (changing() ? setTimeout(gone, 60) : n.remove());
        setTimeout(gone, LEAVE_MS);
        if (!n.classList.contains("scrim")) makeRoom(n, false);
      }
    }
  }).observe(document.body, { childList: true, subtree: true });
}

/** How long the loading screen takes to go. From the title screen one goes in (motion.css, `[data-launch]`): 俐落流暢 lifts it like a sheet, 終端機 starts up and draws the interface line by line, 未來科技 goes through its eye. */
export function launch(splash: HTMLElement | null, title: boolean): number {
  if (!title || !motionOn() || !splash) return 350;
  const eye = splash.querySelector(".splash-eye")?.getBoundingClientRect();
  if (eye) {
    splash.style.setProperty("--eye-x", `${eye.left + eye.width / 2}px`);
    splash.style.setProperty("--eye-y", `${eye.top + eye.height / 2}px`);
  }
  const el = root();
  el.dataset.launch = "";
  setTimeout(() => delete el.dataset.launch, 2000);
  setTimeout(decode, 480);
  const home = document.querySelector(".home");
  if (home) arrive(home, hud() ? 550 : terminal() ? 620 : 420);
  return hud() ? 1050 : terminal() ? 1080 : 1000;
}

const HAN = "觀測世界線記錄連接解析同步展開軌跡座標";
const LATIN = "01<>/=+*#%ABCDEFXYZ";
const scrambled = (ch: string): string => {
  const from = /[\u3400-\u9fff]/.test(ch)
    ? HAN
    : /[a-z0-9]/i.test(ch)
      ? LATIN
      : "";
  return from ? from[Math.floor(Math.random() * from.length)] : ch;
};
/** 未來科技: the page's name (never one being written) is made out letter by letter. */
export function decode(): void {
  if (!hud() || !motionOn()) return;
  const parts: { node: Text; real: string; shown: string }[] = [];
  for (const el of document.querySelectorAll<HTMLElement>(
    ".page-area :is(.home-greet, .page-title, .crumb.current)",
  )) {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text)
      if (
        n.data.trim() &&
        !decoding.has(n) &&
        !n.parentElement!.closest(".obj-icon, .emo, svg, [contenteditable]")
      )
        parts.push({ node: n, real: n.data, shown: n.data });
  }
  if (!parts.length) return;
  parts.forEach((p) => decoding.add(p.node));
  const began = performance.now();
  let last = 0;
  const step = (now: number) => {
    const t = Math.min(1, (now - began) / 520);
    if (now - last > 38 || t === 1) {
      last = now;
      for (const p of parts) {
        // Changed by the app meanwhile: it is left as it is.
        if (p.node.data !== p.shown) continue;
        const clear = Math.floor(p.real.length * t);
        p.shown =
          p.real.slice(0, clear) +
          [...p.real.slice(clear)].map(scrambled).join("");
        p.node.data = p.shown;
      }
    }
    if (t < 1) requestAnimationFrame(step);
    else parts.forEach((p) => decoding.delete(p.node));
  };
  step(began);
}
/** Being made out now: what they really say is known to that one only. */
const decoding = new WeakSet<Text>();
