// Phones: a text selection that goes across blocks.
//
// Each block is its own editable box, and the system never lets a selection leave the
// box it began in. So while text is being selected, the whole editor is one editable
// box (the blocks' boxes inside it stay as they are): the system's own handles go
// from block to block, with the keyboard and the toolbar still there. It ends with
// the selection. What would edit several blocks at once natively (React owns those
// elements) is done here instead.
import { useEffect, useRef, type RefObject } from 'react';
import type { Block } from '../../db/schema';

interface Opts {
  root: RefObject<HTMLDivElement | null>;
  enabled: boolean;
  blocks: RefObject<Block[]>;
  commit: (next: Block[]) => void;
  /** Blocks not shown because their page is in the bin: never deleted along with the text around them. */
  keep: RefObject<Set<string>>;
}

const elementOf = (n: Node | null): Element | null => (n ? (n.nodeType === 1 ? (n as Element) : n.parentElement) : null);

/** The editor is one editable box right now (see above). */
export const isSpanning = (root: HTMLElement | null): boolean => !!root?.dataset.span;

/** The blocks' text boxes the selection touches, in page order. */
export function touchedEditables(root: HTMLElement): HTMLElement[] {
  const sel = window.getSelection();
  if (!sel?.rangeCount) return [];
  const r = sel.getRangeAt(0);
  return [...root.querySelectorAll<HTMLElement>('.editable')].filter((e) => r.intersectsNode(e));
}

/** The part of `el` inside the selection's range. */
function partIn(el: HTMLElement, range: Range): Range {
  const part = document.createRange();
  part.selectNodeContents(el);
  if (el.contains(range.startContainer)) part.setStart(range.startContainer, range.startOffset);
  if (el.contains(range.endContainer)) part.setEnd(range.endContainer, range.endOffset);
  return part;
}

export function useSpanSelect({ root: rootRef, enabled, blocks, commit, keep }: Opts) {
  const latest = useRef({ commit });
  latest.current = { commit };
  useEffect(() => {
    const root = rootRef.current;
    if (!enabled || !root || !window.matchMedia('(pointer: coarse)').matches) return;
    let on = false;
    /** Text has been selected since it began (it ends when that selection does). */
    let hadRange = false;
    let composing = false;
    let timer = 0;
    let before: HTMLElement[] = [];

    /** The text box being edited, if it can be part of one big box. */
    const editing = (): HTMLElement | null => {
      const a = document.activeElement as HTMLElement | null;
      if (!a?.classList.contains('editable') || !root.contains(a)) return null;
      const island = a.closest('[contenteditable="false"]'); // a table, a caption…
      return island && root.contains(island) ? null : a;
    };
    const emit = (el: HTMLElement, e?: InputEvent) =>
      el.dispatchEvent(e ? new InputEvent('input', { bubbles: true, data: e.data, inputType: e.inputType }) : new Event('input', { bubbles: true }));

    const enter = () => {
      if (on || !editing()) return;
      on = true;
      hadRange = false;
      root.dataset.span = '1';
      root.setAttribute('contenteditable', 'true');
      root.focus({ preventScroll: true });
    };
    const exit = () => {
      if (!on) return;
      on = false;
      const sel = window.getSelection();
      const range = sel?.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
      const host = elementOf(range?.startContainer ?? null)?.closest<HTMLElement>('.editable');
      const hadFocus = document.activeElement === root;
      root.removeAttribute('contenteditable');
      delete root.dataset.span;
      if (!hadFocus) return;
      if (host && root.contains(host) && range) {
        host.focus({ preventScroll: true });
        const now = sel!.rangeCount ? sel!.getRangeAt(0) : null;
        if (host.contains(range.endContainer) && (now?.startContainer !== range.startContainer || now.startOffset !== range.startOffset || now.endOffset !== range.endOffset)) {
          sel!.removeAllRanges();
          sel!.addRange(range);
        }
      } else root.blur();
    };

    /** Several blocks' text is selected. */
    const across = () => touchedEditables(root).length > 1;

    /** Take the selected text out: what is left of the last block joins the first, the blocks between go. */
    const removeAcross = () => {
      const sel = window.getSelection()!;
      const range = sel.getRangeAt(0).cloneRange();
      const els = touchedEditables(root);
      const rows = [...root.querySelectorAll<HTMLElement>(':scope > .block-row')];
      const rowOf = (n: Node) => rows.find((r) => r.contains(n));
      const first = els[0];
      const last = els[els.length - 1];
      const a = rowOf(first);
      const z = rowOf(last);
      const parts = els.filter((e) => [a, z].includes(rowOf(e))).map((e) => ({ e, part: partIn(e, range) }));
      parts.forEach(({ part }) => part.deleteContents());
      const own = (el: HTMLElement, row?: HTMLElement) => !!row && el.dataset.blockId === row.dataset.rowId;
      const join = a !== z && own(first, a) && own(last, z);
      const caret = document.createRange();
      caret.setStart(parts[0].part.startContainer, parts[0].part.startOffset);
      if (join) while (last.firstChild) first.appendChild(last.firstChild);
      caret.collapse(true);
      sel.removeAllRanges();
      sel.addRange(caret);
      for (const { e } of parts) if (!(join && e === last)) emit(e);
      const list = blocks.current;
      const i = list.findIndex((b) => b.id === a?.dataset.rowId);
      const j = list.findIndex((b) => b.id === z?.dataset.rowId);
      if (i >= 0 && j > i) latest.current.commit(list.filter((b, k) => k <= i || k > j || (k === j && !join) || keep.current.has(b.id)));
    };

    const selectedText = () => {
      const range = window.getSelection()!.getRangeAt(0);
      return [...root.querySelectorAll<HTMLElement>('.editable, .link-name, .tile-name')]
        .filter((e) => range.intersectsNode(e))
        .map((e) => {
          const box = document.createElement('div');
          box.append(partIn(e, range).cloneContents());
          box.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
          return (box.textContent ?? '').replace(/\u00a0/g, ' ');
        })
        .join('\n');
    };
    /** Enter goes through the block's own key handler (it splits the block). */
    const pressEnter = () => {
      exit();
      const el = document.activeElement;
      el?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    };

    // Ready before the system's long-press (0.5 s) selects a word.
    const onTouchStart = (e: TouchEvent) => {
      clearTimeout(timer);
      if (on && !hadRange) exit();
      const el = editing();
      if (!el || e.touches.length !== 1 || !el.contains(e.target as Node) || !el.textContent) return;
      timer = window.setTimeout(enter, 250);
    };
    const cancel = () => clearTimeout(timer);
    const onSelection = () => {
      const sel = window.getSelection();
      const range = !!sel?.rangeCount && !sel.isCollapsed;
      if (!on) {
        if (range && !composing && editing()?.contains(sel!.anchorNode)) enter();
        if (on) hadRange = true;
        return;
      }
      if (range) hadRange = true;
      else if (hadRange && !composing) exit();
    };
    const onKey = (e: KeyboardEvent) => {
      if (!on || e.target !== root) return;
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        if (across()) removeAcross();
        pressEnter();
      }
    };
    const onBefore = (e: InputEvent) => {
      if (!on || e.target !== root) return;
      before = touchedEditables(root);
      const enterKey = e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak';
      if (before.length < 2 && !enterKey) return;
      if (e.inputType.startsWith('format')) return;
      if (e.cancelable) e.preventDefault();
      if (before.length > 1) removeAcross();
      before = touchedEditables(root);
      if (enterKey) pressEnter();
      else if (e.cancelable && e.inputType === 'insertText' && e.data) document.execCommand('insertText', false, e.data);
    };
    const onInput = (e: Event) => {
      if (!on || e.target !== root) return;
      for (const el of new Set([...before, ...touchedEditables(root)])) if (el.isConnected) emit(el, e as InputEvent);
      before = [];
    };
    const onClip = (e: ClipboardEvent) => {
      if (!on || !across() || !e.clipboardData) return;
      e.preventDefault();
      e.stopPropagation();
      e.clipboardData.setData('text/plain', selectedText());
      if (e.type === 'cut') removeAcross();
    };
    const onPaste = (e: ClipboardEvent) => {
      // (Browsers send this one to the text box the selection begins in, not to the root.)
      if (!on) return;
      e.preventDefault();
      e.stopPropagation();
      if (across()) removeAcross();
      exit();
      const el = document.activeElement;
      if (el?.classList.contains('editable')) el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: e.clipboardData, bubbles: true, cancelable: true }));
    };
    const onComposeStart = () => (composing = true);
    const onComposeEnd = () => {
      composing = false;
      setTimeout(onSelection, 0);
    };
    const onFocusOut = () => setTimeout(() => on && document.activeElement !== root && exit(), 0);

    root.addEventListener('touchstart', onTouchStart, { passive: true });
    root.addEventListener('touchmove', cancel, { passive: true });
    root.addEventListener('touchend', cancel, { passive: true });
    root.addEventListener('touchcancel', cancel, { passive: true });
    document.addEventListener('selectionchange', onSelection);
    root.addEventListener('keydown', onKey, true);
    root.addEventListener('beforeinput', onBefore, true);
    root.addEventListener('input', onInput);
    root.addEventListener('copy', onClip, true);
    root.addEventListener('cut', onClip, true);
    root.addEventListener('paste', onPaste, true);
    root.addEventListener('compositionstart', onComposeStart);
    root.addEventListener('compositionend', onComposeEnd);
    root.addEventListener('focusout', onFocusOut);
    return () => {
      clearTimeout(timer);
      exit();
      root.removeEventListener('touchstart', onTouchStart);
      root.removeEventListener('touchmove', cancel);
      root.removeEventListener('touchend', cancel);
      root.removeEventListener('touchcancel', cancel);
      document.removeEventListener('selectionchange', onSelection);
      root.removeEventListener('keydown', onKey, true);
      root.removeEventListener('beforeinput', onBefore, true);
      root.removeEventListener('input', onInput);
      root.removeEventListener('copy', onClip, true);
      root.removeEventListener('cut', onClip, true);
      root.removeEventListener('paste', onPaste, true);
      root.removeEventListener('compositionstart', onComposeStart);
      root.removeEventListener('compositionend', onComposeEnd);
      root.removeEventListener('focusout', onFocusOut);
    };
  }, [rootRef, enabled, blocks, keep]);
}
