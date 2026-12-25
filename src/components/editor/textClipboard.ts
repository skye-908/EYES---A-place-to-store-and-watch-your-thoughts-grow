// Text selected in the page (in one block or across several) copied with its formatting:
// each piece keeps its block's type, colours and bold / links…, and pastes back that way
// in EYES. Other apps get the same as headings and lists (HTML), or as plain lines.
import type { Block } from '../../db/schema';
import { escapeHtml, htmlToText, sanitizeInline, withoutLaterMarks } from '../../lib/sanitize';
import { cloneBlock, saveClip } from './blockClipboard';
import { TEXTLIKE, closedToggleItems, hiddenBlockIds, mkBlock } from './blockTypes';

/** The blocks' text boxes the selection touches, in page order. */
export function touchedEditables(root: HTMLElement): HTMLElement[] {
  const sel = window.getSelection();
  if (!sel?.rangeCount) return [];
  const r = sel.getRangeAt(0);
  return [...root.querySelectorAll<HTMLElement>('.editable')].filter((e) => r.intersectsNode(e));
}

/** The part of `el` inside the selection's range. */
export function partIn(el: HTMLElement, range: Range): Range {
  const part = document.createRange();
  part.selectNodeContents(el);
  if (el.contains(range.startContainer)) part.setStart(range.startContainer, range.startOffset);
  if (el.contains(range.endContainer)) part.setEnd(range.endContainer, range.endOffset);
  return part;
}

const LINK = '[data-mention], [data-smart]';

/** The range with a link to a page it begins or ends in taken whole (or left out, when none of its text is in). */
export function wholeLinks(range: Range): Range {
  const r = range.cloneRange();
  const linkAt = (n: Node) => (n instanceof Element ? n : n.parentElement)?.closest(LINK);
  const touches = (link: Element) => {
    const part = document.createRange();
    part.selectNodeContents(link);
    if (link.contains(range.startContainer)) part.setStart(range.startContainer, range.startOffset);
    if (link.contains(range.endContainer)) part.setEnd(range.endContainer, range.endOffset);
    return !!part.toString();
  };
  const a = linkAt(range.startContainer);
  const z = linkAt(range.endContainer);
  if (a) touches(a) ? r.setStartBefore(a) : r.setStartAfter(a);
  if (z) touches(z) ? r.setEndAfter(z) : r.setEndBefore(z);
  return r;
}

/** The selected HTML of `el`, with the bold, colours and links it is inside of. */
function selectedHtml(el: HTMLElement, range: Range): string {
  const part = partIn(el, range);
  let got: Node = part.cloneContents();
  const at = part.commonAncestorContainer;
  for (let up = at instanceof Element ? at : at.parentElement; up && up !== el && el.contains(up); up = up.parentElement) {
    const wrap = up.cloneNode(false);
    wrap.appendChild(got);
    got = wrap;
  }
  const box = document.createElement('div');
  box.append(got);
  return box.innerHTML;
}

/** The selected text as blocks, and whether the first is a whole block; null when it is not blocks' text (a table cell, a caption). */
function selectedPieces(root: HTMLElement, blocks: Block[]): { pieces: Block[]; firstWhole: boolean } | null {
  const range = wholeLinks(window.getSelection()!.getRangeAt(0));
  const rows = [...root.querySelectorAll<HTMLElement>(':scope > .block-row')].filter((r) => range.intersectsNode(r));
  const pieces: Block[] = [];
  let firstWhole = false;
  rows.forEach((row, n) => {
    const b = blocks.find((x) => x.id === row.dataset.rowId);
    if (!b) return;
    const inside = !row.contains(range.startContainer) && !row.contains(range.endContainer);
    if (!TEXTLIKE.includes(b.type)) {
      if (inside) return void pieces.push(b);
      // Part of columns or a table: their text, line by line.
      for (const e of row.querySelectorAll<HTMLElement>('.editable')) {
        if (!range.intersectsNode(e)) continue;
        const t = withoutLaterMarks(sanitizeInline(selectedHtml(e, range)));
        if (htmlToText(t)) pieces.push(mkBlock('text', t));
      }
      return;
    }
    const el = row.querySelector<HTMLElement>(`[data-block-id="${b.id}"]`);
    if (!el) return;
    const text = b.type === 'code' ? escapeHtml(partIn(el, range).toString()) : withoutLaterMarks(sanitizeInline(selectedHtml(el, range)));
    // The selection only reaches this line's edge: nothing of it was selected.
    if (!inside && !htmlToText(text) && htmlToText(b.text)) return;
    const whole = htmlToText(text).trim() === htmlToText(b.text).trim();
    if (n === 0) firstWhole = whole;
    // A closed toggle takes what it holds along, unless the selection ends inside its title.
    const items = whole || !row.contains(range.endContainer) ? closedToggleItems(blocks, blocks.indexOf(b)) : [];
    pieces.push({ ...b, text, ...(b.collapsed && !items.length ? { collapsed: undefined } : {}) }, ...items);
  });
  if (!pieces.length) return null;
  const base = Math.min(...pieces.map((p) => p.indent ?? 0));
  return { pieces: pieces.map((p) => ({ ...cloneBlock(p), indent: (p.indent ?? 0) - base || undefined })), firstWhole };
}

/** What other apps get: lines, lists with their marks. */
function plainText(pieces: Block[]): string {
  if (pieces.length === 1) return htmlToText(pieces[0].text);
  let n = 0;
  return pieces
    .map((b) => {
      n = b.type === 'numbered' ? n + 1 : 0;
      const mark = b.type === 'bullet' || b.type === 'toggle' ? '• ' : b.type === 'numbered' ? `${n}. ` : b.type === 'todo' ? (b.checked ? '☑ ' : '☐ ') : '';
      return '  '.repeat(b.indent ?? 0) + mark + (b.type === 'divider' ? '---' : htmlToText(b.text));
    })
    .join('\n');
}
function html(pieces: Block[]): string {
  if (pieces.length === 1 && pieces[0].type === 'text') return pieces[0].text;
  const out: string[] = [];
  let list = '';
  const to = (tag: string) => {
    if (list === tag) return;
    if (list) out.push(`</${list}>`);
    if (tag) out.push(`<${tag}>`);
    list = tag;
  };
  for (const b of pieces) {
    to(b.type === 'numbered' ? 'ol' : ['bullet', 'toggle', 'todo'].includes(b.type) ? 'ul' : '');
    if (list) out.push(`<li>${b.type === 'todo' ? (b.checked ? '☑ ' : '☐ ') : ''}${b.text}</li>`);
    else if (b.type === 'divider') out.push('<hr>');
    else {
      const tag = ['h1', 'h2', 'h3'].includes(b.type) ? b.type : b.type === 'quote' ? 'blockquote' : b.type === 'code' ? 'pre' : 'p';
      out.push(`<${tag}>${b.text}</${tag}>`);
    }
  }
  to('');
  return out.join('');
}

/** On copy / cut: put the selected text in the clipboard, formatting and all. False: left to the browser. */
export function copySelection(e: ClipboardEvent, root: HTMLElement, blocks: Block[]): boolean {
  const sel = window.getSelection();
  if (!e.clipboardData || !sel?.rangeCount || sel.isCollapsed) return false;
  const got = selectedPieces(root, blocks);
  if (!got) return false;
  if (e.type === 'cut') {
    // What goes is what was copied: a link whole.
    const all = wholeLinks(sel.getRangeAt(0));
    sel.removeAllRanges();
    sel.addRange(all);
  }
  const text = plainText(got.pieces);
  if (!text) return false;
  e.preventDefault();
  e.stopPropagation();
  e.clipboardData.setData('text/plain', text);
  e.clipboardData.setData('text/html', html(got.pieces));
  saveClip({ blocks: got.pieces, text, inline: { firstWhole: got.firstWhole } });
  return true;
}

/**
 * Copied text pasted at the caret of block `i` (split there into `before` and `after`):
 * the list with it in, and where the caret goes.
 */
export function pasteInline(list: Block[], i: number, before: string, after: string, clip: Block[], firstWhole: boolean): { next: Block[]; focus?: { id: string; at: number } } {
  const cur = list[i];
  const base = list[i].indent ?? 0;
  const copies = clip.map(cloneBlock).map((c) => ({ ...c, indent: Math.min(4, (c.indent ?? 0) + base) || undefined }));
  const len = (h: string) => htmlToText(h).length;
  const next = [...list];
  const has = (h: string) => !!htmlToText(h).trim();
  if (!has(before) && !has(after) && cur.type === 'text') next.splice(i, 1, ...copies.map((c, k) => (k ? c : { ...c, id: cur.id })));
  else {
    // In a line with text: the first piece goes on in it, unless whole blocks go after it.
    const join = TEXTLIKE.includes(copies[0].type) && (copies.length === 1 || !firstWhole || has(after));
    next[i] = { ...cur, text: before + (join ? copies.shift()!.text : '') };
    // (After what a closed toggle holds, not between it and that.)
    next.splice(i + 1 + closedToggleItems(next, i).length, 0, ...copies);
  }
  const at = copies.length ? next.findIndex((b) => b.id === copies[copies.length - 1].id) : i;
  const last = at < 0 ? i : at;
  // The caret goes to the last pasted line on the screen (a closed toggle's title, not in it).
  const hidden = hiddenBlockIds(next);
  let end = last;
  while (end > i && hidden.has(next[end].id)) end--;
  if (end !== last || !TEXTLIKE.includes(next[end].type)) {
    if (has(after)) next.splice(last + 1, 0, mkBlock('text', after, { indent: cur.indent }));
    return TEXTLIKE.includes(next[end].type) ? { next, focus: { id: next[end].id, at: len(next[end].text) } } : { next };
  }
  const focus = { id: next[end].id, at: len(next[end].text) };
  if (after) next[end] = { ...next[end], text: next[end].text + after };
  return { next, focus };
}
