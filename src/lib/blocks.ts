import type { Block } from '../db/schema';
import { htmlToText } from './sanitize';

/** Every block, including blocks inside columns, in reading order. */
export function allBlocks(blocks: Block[]): Block[] {
  const out: Block[] = [];
  const walk = (list: Block[]) => {
    for (const b of list) {
      out.push(b);
      if (b.columns) b.columns.forEach(walk);
    }
  };
  walk(blocks);
  return out;
}

/** The rich-text fields of one block: its text and its table cells. */
export function blockHtml(b: Block): string[] {
  const out = [b.text];
  if (b.rows) for (const r of b.rows) out.push(...r);
  if (b.desc) out.push(b.desc);
  return out.filter(Boolean);
}

/** Plain text of one block, for search. */
export function blockPlain(b: Block): string {
  const parts = blockHtml(b).map(htmlToText);
  if (b.url) parts.push(b.url);
  return parts.join(' ');
}
