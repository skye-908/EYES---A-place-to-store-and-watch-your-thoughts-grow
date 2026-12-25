// Caret and selection helpers for contentEditable blocks.

export function selectionIn(el: HTMLElement): Range | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const r = sel.getRangeAt(0);
  return el.contains(r.startContainer) ? r : null;
}

/** Where a range is in `el`'s text, white space at its ends left out; null when nothing else is in it. */
export function textSpan(el: HTMLElement, r: Range): [number, number] | null {
  const pre = document.createRange();
  pre.selectNodeContents(el);
  pre.setEnd(r.startContainer, r.startOffset);
  const text = r.toString();
  if (!text.trim()) return null;
  const from = pre.toString().length;
  return [from + text.length - text.trimStart().length, from + text.trimEnd().length];
}

/** The range from one text offset of `el` to another. */
export function rangeOf(el: HTMLElement, [from, to]: [number, number]): Range | null {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const r = document.createRange();
  let at = 0;
  let began = false;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const len = n.textContent?.length ?? 0;
    if (!began && at + len > from) {
      r.setStart(n, from - at);
      began = true;
    }
    if (began && at + len >= to) {
      r.setEnd(n, to - at);
      return r;
    }
    at += len;
  }
  return null;
}

/** Text offset of the caret from the start of `el`. */
export function caretOffset(el: HTMLElement): number {
  const r = selectionIn(el);
  if (!r) return 0;
  const pre = document.createRange();
  pre.selectNodeContents(el);
  pre.setEnd(r.startContainer, r.startOffset);
  return pre.toString().length;
}

export function caretAtStart(el: HTMLElement): boolean {
  const r = selectionIn(el);
  return !!r && r.collapsed && caretOffset(el) === 0;
}

export function caretAtEnd(el: HTMLElement): boolean {
  const r = selectionIn(el);
  if (!r || !r.collapsed) return false;
  const post = document.createRange();
  post.selectNodeContents(el);
  post.setStart(r.endContainer, r.endOffset);
  return post.toString().length === 0;
}

/** Is the caret on the first / last visual line of the element? */
export function caretOnEdgeLine(el: HTMLElement, edge: 'first' | 'last'): boolean {
  const r = selectionIn(el);
  if (!r) return true;
  if (!el.textContent) return true;
  const rects = r.getClientRects();
  const caret = rects.length ? rects[0] : (r.startContainer as Element).getBoundingClientRect?.();
  if (!caret || (caret.top === 0 && caret.bottom === 0)) {
    return edge === 'first' ? caretAtStart(el) : caretAtEnd(el);
  }
  const box = el.getBoundingClientRect();
  const lh = parseFloat(getComputedStyle(el).lineHeight) || 24;
  return edge === 'first' ? caret.top - box.top < lh * 0.8 : box.bottom - caret.bottom < lh * 0.8;
}

function htmlOf(frag: DocumentFragment): string {
  const div = document.createElement('div');
  div.appendChild(frag);
  return div.innerHTML;
}

/** HTML before and after the caret (selection is deleted first). */
export function splitAtCaret(el: HTMLElement): [string, string] {
  const r = selectionIn(el);
  if (!r) return [el.innerHTML, ''];
  if (!r.collapsed) r.deleteContents();
  const before = document.createRange();
  before.selectNodeContents(el);
  before.setEnd(r.startContainer, r.startOffset);
  const after = document.createRange();
  after.selectNodeContents(el);
  after.setStart(r.startContainer, r.startOffset);
  return [htmlOf(before.cloneContents()), htmlOf(after.cloneContents())];
}

/** Put the caret at a text offset (or the start / end). */
export function placeCaret(el: HTMLElement, at: 'start' | 'end' | number): void {
  el.focus({ preventScroll: true });
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  if (at === 'start' || at === 'end') {
    range.selectNodeContents(el);
    range.collapse(at === 'start');
  } else {
    let remaining = at;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node: Node | null = walker.nextNode();
    let placed = false;
    while (node) {
      const len = node.textContent?.length ?? 0;
      if (remaining <= len) {
        range.setStart(node, remaining);
        range.collapse(true);
        placed = true;
        break;
      }
      remaining -= len;
      node = walker.nextNode();
    }
    if (!placed) {
      range.selectNodeContents(el);
      range.collapse(false);
    }
  }
  sel.removeAllRanges();
  sel.addRange(range);
  el.scrollIntoView?.({ block: 'nearest' });
}

/** Delete `count` characters before the caret (used to remove "/query" or "@"). */
export function deleteBeforeCaret(el: HTMLElement, count: number): void {
  const offset = caretOffset(el);
  const start = Math.max(0, offset - count);
  placeCaret(el, start);
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const r = sel.getRangeAt(0);
  // Extend to the original caret position.
  let remaining = offset;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let node: Node | null = walker.nextNode();
  while (node) {
    const len = node.textContent?.length ?? 0;
    if (remaining <= len) {
      r.setEnd(node, remaining);
      break;
    }
    remaining -= len;
    node = walker.nextNode();
  }
  r.deleteContents();
}

export function caretRect(): DOMRect | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const r = sel.getRangeAt(0).cloneRange();
  const rects = r.getClientRects();
  if (rects.length) return rects[rects.length - 1];
  const node = r.startContainer.nodeType === Node.ELEMENT_NODE ? (r.startContainer as Element) : r.startContainer.parentElement;
  return node?.getBoundingClientRect() ?? null;
}

/** Insert an HTML snippet at the caret, then place the caret after it. */
export function insertHtmlAtCaret(html: string): void {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const r = sel.getRangeAt(0);
  r.deleteContents();
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const frag = tpl.content;
  const last = frag.lastChild;
  r.insertNode(frag);
  if (last) {
    const after = document.createRange();
    after.setStartAfter(last);
    after.collapse(true);
    sel.removeAllRanges();
    sel.addRange(after);
  }
}

export function textBeforeCaret(el: HTMLElement): string {
  const r = selectionIn(el);
  if (!r) return '';
  const pre = document.createRange();
  pre.selectNodeContents(el);
  pre.setEnd(r.startContainer, r.startOffset);
  return pre.toString();
}
