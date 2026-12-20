// Smart fill: when a page made from a template is being filled in, suggest
// lines that other pages from the same template have under the same heading.
//
// Example: template「地點」has a heading「互動地點1」. Earlier places all have a
// line「>預設」under it. Typing「>」under「互動地點1」in a new place suggests
// 「>預設」, unless that section already has it.

import type { Block, BlockType } from '../db/schema';
import { htmlToText } from './sanitize';

const HEADINGS: BlockType[] = ['h1', 'h2', 'h3', 'toggle'];
const TEXTLIKE: BlockType[] = ['text', 'h1', 'h2', 'h3', 'quote', 'callout', 'bullet', 'numbered', 'todo', 'toggle'];

const norm = (s: string) => s.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
const plain = (b: Block) => norm(htmlToText(b.text));

/**
 * The section each block belongs to: its parent (the nearest block above with
 * less indent) when indented, otherwise the nearest heading or toggle above.
 * Headings themselves get null.
 */
export function sectionKeys(blocks: Block[]): (string | null)[] {
  const out: (string | null)[] = [];
  let heading = '';
  const stack: Block[] = []; // nearest block at each indent level
  for (const b of blocks) {
    const indent = b.indent ?? 0;
    stack.length = indent;
    if (indent === 0 && HEADINGS.includes(b.type) && b.type !== 'toggle') {
      heading = `${b.type}:${plain(b)}`;
      out.push(null);
    } else if (indent > 0) {
      const parent = [...stack].reverse().find(Boolean);
      out.push(parent ? `${heading}>${parent.type}:${plain(parent)}` : heading);
    } else out.push(heading);
    stack[indent] = b;
  }
  return out;
}

export interface Suggestion {
  /** Plain text, shown in the list. */
  text: string;
  /** The line's inline HTML, as written in the page it came from. */
  html: string;
  /** How many other pages have it. */
  count: number;
}

/**
 * Lines other pages have in the same section that start with what has been
 * typed, most common first. `peers` should be ordered newest first.
 */
export function suggestLines(blocks: Block[], index: number, typed: string, peers: Block[][], limit = 5): Suggestion[] {
  const t = typed.replace(/\u00a0/g, ' ').trimStart();
  if (!t || !TEXTLIKE.includes(blocks[index]?.type)) return [];
  const keys = sectionKeys(blocks);
  const key = keys[index];
  if (key === null || key === undefined) return [];
  const present = new Set(blocks.filter((_, i) => i !== index && keys[i] === key).map(plain));
  const found = new Map<string, { html: string; count: number; rank: number }>();
  peers.forEach((pb, rank) => {
    const pk = sectionKeys(pb);
    const seen = new Set<string>();
    pb.forEach((b, i) => {
      if (pk[i] !== key || !TEXTLIKE.includes(b.type)) return;
      const text = plain(b);
      if (!text || text.length <= t.length || !text.startsWith(t) || present.has(text) || seen.has(text)) return;
      seen.add(text);
      const cur = found.get(text);
      if (cur) cur.count++;
      else found.set(text, { html: b.text, count: 1, rank });
    });
  });
  return [...found]
    .sort(([a, x], [b, y]) => y.count - x.count || x.rank - y.rank || a.length - b.length)
    .slice(0, limit)
    .map(([text, v]) => ({ text, html: v.html, count: v.count }));
}
