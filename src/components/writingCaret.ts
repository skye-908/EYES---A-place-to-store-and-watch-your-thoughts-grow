// The caret in a page, in the chosen style (styles/writing.css): 俐落流暢 glides from
// letter to letter, 終端機 is a block over the letter it is at, 未來科技 an aiming mark;
// the last two leave a trace where something was typed. It is drawn over the browser's
// own, which is hidden only while this one stands in its place: wherever it cannot be
// told where that is, the browser's is seen as usual.
import { motionOn } from "./motion";

const root = () => document.documentElement;
const style = () => root().dataset.motionStyle ?? "smooth";
/** It is followed this long after something happened: a new line is still moving to its place. */
const FOLLOW_MS = 320;

interface Place {
  x: number;
  y: number;
  h: number;
  /** As wide as the letter it is at. */
  w: number;
}

let mark: HTMLElement | null = null;
/** Holds the caret and the traces, so that they come and go without the page being laid out again. */
let layer: HTMLElement | null = null;
let last: Place | null = null;
let until = 0;
let frame = 0;

const hide = () => {
  delete root().dataset.caret;
  layer?.remove();
  last = null;
};

/** The writable text the caret is in, when it is one of a page that is being written. */
function host(sel: Selection | null): HTMLElement | null {
  const el = document.activeElement as HTMLElement | null;
  if (!sel?.rangeCount || !sel.isCollapsed || !document.hasFocus()) return null;
  if (!el?.isContentEditable || !el.contains(sel.focusNode)) return null;
  return el.closest(".page-scroll") ? el : null;
}

/** On the screen; null where only the browser knows. */
function find(el: HTMLElement, sel: Selection): Place | null {
  const font = parseFloat(getComputedStyle(el).fontSize) || 16;
  const half = font / 2;
  if (!el.textContent) {
    const s = getComputedStyle(el);
    const b = el.getBoundingClientRect();
    const line = parseFloat(s.lineHeight) || font * 1.4;
    const h = font * 1.2;
    const [l, r] = [parseFloat(s.paddingLeft), parseFloat(s.paddingRight)];
    const [from, to] = [
      b.left + l + parseFloat(s.borderLeftWidth),
      b.right - r,
    ];
    const x =
      s.textAlign === "center"
        ? (from + to) / 2
        : s.textAlign === "right" || s.textAlign === "end"
          ? to
          : from;
    return {
      x,
      y: b.top + parseFloat(s.paddingTop) + (line - h) / 2,
      h,
      w: half,
    };
  }
  const r = sel.getRangeAt(0).cloneRange();
  const node = r.startContainer;
  const at = r.startOffset;
  const letter = (from: number) => {
    const c = document.createRange();
    c.setStart(node, from);
    c.setEnd(node, from + 1);
    return c.getClientRects()[0] as DOMRect | undefined;
  };
  if (node.nodeType === Node.TEXT_NODE) {
    const text = (node as Text).data;
    const next = text[at] && text[at] !== "\n" ? letter(at) : undefined;
    // At the start of a line begun with ⏎, a range says the end of the one before.
    if (text[at - 1] === "\n")
      return next
        ? { x: next.left, y: next.top, h: next.height, w: next.width }
        : null;
    const box = r.getClientRects()[0];
    if (!box?.height) return null;
    const same = next && Math.abs(next.top - box.top) < 2 && next.width > 1;
    return {
      x: box.left,
      y: box.top,
      h: box.height,
      w: same ? next.width : half,
    };
  }
  const box = r.getClientRects()[0];
  return box?.height
    ? { x: box.left, y: box.top, h: box.height, w: half }
    : null;
}

/** False when it cannot be drawn (then the browser's own is shown). */
function draw(): boolean {
  const sel = getSelection();
  const el = host(sel);
  // (俐落流暢 is in how it moves; without moves it is the browser's.)
  if (!el || (style() === "smooth" && !motionOn())) return false;
  const p = find(el, sel!);
  const page = el.closest<HTMLElement>(".page-scroll")!;
  // Out of sight in a wide table or a long line of code.
  const wide = el.closest(".b-code, .table-block")?.getBoundingClientRect();
  if (!p || (wide && (p.x < wide.left - 1 || p.x > wide.right + 1)))
    return false;
  const b = page.getBoundingClientRect();
  const to = {
    ...p,
    x: p.x - b.left - page.clientLeft + page.scrollLeft,
    y: p.y - b.top - page.clientTop + page.scrollTop,
  };
  if (!mark) {
    mark = document.createElement("div");
    mark.className = "writing-caret";
    mark.setAttribute("aria-hidden", "true");
    mark.append(document.createElement("i"));
  }
  if (!layer) {
    layer = document.createElement("div");
    layer.className = "writing-layer";
    layer.append(mark);
  }
  const fresh = layer.parentElement !== page;
  if (fresh) page.append(layer);
  if (
    !fresh &&
    last &&
    Math.abs(last.x - to.x) + Math.abs(last.y - to.y) < 0.3 &&
    Math.abs(last.h - to.h) + Math.abs(last.w - to.w) < 0.3
  )
    return true;
  mark.style.transform = `translate(${to.x}px, ${to.y}px)`;
  mark.style.height = `${to.h}px`;
  mark.style.setProperty("--w", `${to.w}px`);
  // Lit again from here: it does not blink while one writes.
  mark.dataset.beat = mark.dataset.beat === "a" ? "b" : "a";
  last = to;
  root().dataset.caret = "";
  return true;
}

function follow() {
  frame = 0;
  if (!draw()) return hide();
  if (performance.now() < until) frame = requestAnimationFrame(follow);
}
const stir = () => {
  until = performance.now() + FOLLOW_MS;
  frame ||= requestAnimationFrame(follow);
};

/** What was just typed glows for a moment (終端機, 未來科技). */
function trace(e: Event) {
  const { data, inputType } = e as InputEvent;
  if (
    style() === "smooth" ||
    !motionOn() ||
    !data?.trim() ||
    !inputType?.startsWith("insert")
  )
    return;
  const sel = getSelection();
  const el = host(sel);
  const node = sel?.focusNode;
  const at = sel?.focusOffset ?? 0;
  if (!el || node?.nodeType !== Node.TEXT_NODE) return;
  const c = document.createRange();
  c.setStart(node, Math.max(0, at - data.length));
  c.setEnd(node, at);
  const box = [...c.getClientRects()].pop();
  if (!box?.width || !layer?.isConnected) return;
  const page = el.closest<HTMLElement>(".page-scroll")!;
  const b = page.getBoundingClientRect();
  const glow = document.createElement("div");
  glow.className = "writing-trace";
  glow.setAttribute("aria-hidden", "true");
  Object.assign(glow.style, {
    left: `${box.left - b.left + page.scrollLeft}px`,
    top: `${box.top - b.top + page.scrollTop}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
  });
  layer!.append(glow);
  setTimeout(() => glow.remove(), 460);
}

export function watchCaret(): void {
  document.addEventListener("selectionchange", stir);
  document.addEventListener("focusin", stir);
  document.addEventListener("focusout", stir);
  document.addEventListener("input", (e) => {
    stir();
    trace(e);
  });
  // What is around it changed its size: it moved along. (Its page scrolls with it in it.)
  const sized = () => last && stir();
  window.addEventListener("resize", sized);
  window.addEventListener("blur", stir);
  window.addEventListener("focus", stir);
  document.addEventListener(
    "scroll",
    (e) => {
      if (last && !(e.target as Element).classList?.contains("page-scroll"))
        stir();
    },
    { capture: true, passive: true },
  );
  document.addEventListener("load", sized, true);
  document.addEventListener("transitionend", (e) => {
    if (e.target !== mark) sized();
  });
  new MutationObserver(() => stir()).observe(root(), {
    attributeFilter: [
      "data-motion-style",
      "data-motion",
      "data-font",
      "data-theme",
    ],
  });
}
