// The same words found all over a page: 全域編輯 (change every one of them at once) and
// 變色文字 (words a set or collection shows in a colour, in it and in the pages it holds).
import type { Block, EyesObject, OptionColor } from '../db/schema';
import { htmlToText } from './sanitize';

const LETTER = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{N}_]/u;
/** Whether text[at] and what comes before it are parts of one word (writing with spaces: "Ash" is not in "Ashes"). */
const joined = (text: string, at: number): boolean => at > 0 && at < text.length && LETTER.test(text[at - 1]) && LETTER.test(text[at]);
/** Whether text[from..to] stands on its own there. */
export const standsAlone = (text: string, from: number, to: number): boolean => !joined(text, from) && !joined(text, to);

export interface Hit {
  from: number;
  to: number;
  word: string;
}

/** Where the words are, from the start on; the longest wins where they overlap. */
export function findWords(text: string, words: string[], whole = true): Hit[] {
  const list = words.filter((w) => w && text.includes(w)).sort((a, b) => b.length - a.length);
  const hits: Hit[] = [];
  if (!list.length) return hits;
  const next = (w: string, from: number) => {
    let k = text.indexOf(w, from);
    while (k >= 0 && whole && !standsAlone(text, k, k + w.length)) k = text.indexOf(w, k + 1);
    return k < 0 ? Infinity : k;
  };
  const at = list.map((w) => next(w, 0));
  for (;;) {
    let best = 0;
    for (let i = 1; i < list.length; i++) if (at[i] < at[best]) best = i;
    const from = at[best];
    if (from === Infinity) return hits;
    const to = from + list[best].length;
    hits.push({ from, to, word: list[best] });
    for (let i = 0; i < list.length; i++) if (at[i] < to) at[i] = next(list[i], to);
  }
}

/** Text read in one go (across bold, colours…), up to a line break or something left out. */
export interface Run {
  /** Where it starts in the whole text (textContent). */
  start: number;
  text: string;
  parts: { node: Text; at: number }[];
}

export function textRuns(root: Node, skip?: string): Run[] {
  const runs: Run[] = [];
  let run: Run | null = null;
  let total = 0;
  const walk = (n: Node) => {
    if (n.nodeType === 3) {
      const text = (n as Text).data;
      if (!run) runs.push((run = { start: total, text: '', parts: [] }));
      run.parts.push({ node: n as Text, at: run.text.length });
      run.text += text;
      total += text.length;
      return;
    }
    if (n.nodeName === 'BR') run = null;
    else if (skip && n !== root && n.nodeType === 1 && (n as Element).matches(skip)) {
      run = null;
      total += n.textContent?.length ?? 0;
    } else n.childNodes.forEach(walk);
  };
  walk(root);
  return runs;
}

/** A range over a part of a run. */
export function runRange(run: Run, from: number, to: number): Range {
  const r = document.createRange();
  for (const { node, at } of run.parts) {
    const end = at + node.data.length;
    if (at <= from && from < end) r.setStart(node, from - at);
    if (at < to && to <= end) r.setEnd(node, to - at);
  }
  return r;
}

/** Names of other pages in the text follow those pages. */
const NAMES = '[data-mention], [data-smart]';

/** Every `word` in some inline HTML made `to`, keeping how each is written (bold, colours…). */
function replaceInHtml(html: string, word: string, to: string, whole: boolean): { html: string; n: number } {
  if (!html || !htmlToText(html).includes(word)) return { html, n: 0 };
  const t = document.createElement('template');
  t.innerHTML = html;
  let n = 0;
  for (const run of textRuns(t.content, NAMES)) {
    for (const h of findWords(run.text, [word], whole).reverse()) {
      n++;
      const over = run.parts.filter((p) => p.at < h.to && p.at + p.node.data.length > h.from);
      over.forEach(({ node, at }, i) => {
        const cut = [Math.max(0, h.from - at), Math.min(node.data.length, h.to - at)];
        node.data = node.data.slice(0, cut[0]) + (i ? '' : to) + node.data.slice(cut[1]);
      });
    }
  }
  return n ? { html: t.innerHTML, n } : { html, n };
}

/** Not text written on the page: code of a drawing or formula, names of pages and sites. */
const NOT_TEXT = new Set<Block['type']>(['latex', 'embed', 'bookmark', 'link', 'set']);

/** Every `word` on a page made `to` (blocks without it are the same objects as before). */
export function replaceInBlocks(blocks: Block[], word: string, to: string, whole = true): { blocks: Block[]; n: number } {
  let n = 0;
  const html = (h: string) => {
    const r = replaceInHtml(h, word, to, whole);
    n += r.n;
    return r.html;
  };
  const list = (bs: Block[]): Block[] =>
    bs.map((b) => {
      const before = n;
      const out = { ...b };
      if (!NOT_TEXT.has(b.type)) out.text = html(b.text);
      if (b.rows) out.rows = b.rows.map((r) => r.map(html));
      if (b.columns) out.columns = b.columns.map(list);
      return n === before ? b : out;
    });
  const out = list(blocks);
  return { blocks: n ? out : blocks, n };
}

// ---------------------------------------------------------------- 變色文字

/** The sets and collections a page is in (and itself, if it is one), the last opened first. */
export function setsWith(page: EyesObject, all: Iterable<EyesObject>): EyesObject[] {
  const out: EyesObject[] = [];
  for (const o of all) {
    if (o.isArchived || o.isTemplate || o.deletedAt || (!o.items && !o.setOf)) continue;
    // (A set of every type holds every page: only the colours it has been given count, see wordColours.)
    if (o.id === page.id || (o.items ? o.items.includes(page.id) : !o.setOf!.length || o.setOf!.includes(page.typeId))) out.push(o);
  }
  return out.sort((a, b) => Number(b.id === page.id) - Number(a.id === page.id) || b.lastOpenedAt - a.lastOpenedAt || (a.id < b.id ? -1 : 1));
}

/** The words shown in a colour on a page. In two collections with different colours: the one last opened. */
export function wordColours(page: EyesObject, all: Iterable<EyesObject>): Record<string, OptionColor> {
  const out: Record<string, OptionColor> = {};
  for (const o of setsWith(page, all)) for (const [w, c] of Object.entries(o.wordColors ?? {})) out[w] ??= c;
  return out;
}

export const MAX_WORD = 40;
