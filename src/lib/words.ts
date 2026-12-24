// 字數: Chinese and Japanese are counted by character, other writing by word.
import type { Block } from '../db/schema';
import { allBlocks, blockHtml } from './blocks';
import { htmlToText } from './sanitize';

const CJK = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}';
const LETTER = `(?:(?![${CJK}])[\\p{L}\\p{N}\\p{M}])`;
/** One character, or one word ("don't", "well-known" and "3.14" are one). */
const WORD = new RegExp(`[${CJK}]|${LETTER}+(?:['’.,\\-_]${LETTER}+)*`, 'gu');

export interface TextCount {
  words: number;
  /** Characters, spaces and line breaks left out. */
  chars: number;
  /** Blocks with text in them. */
  paragraphs: number;
}

/** The text on a page itself: not its name, nor the pages and files it links to. */
export function countText(blocks: Block[]): TextCount {
  const out: TextCount = { words: 0, chars: 0, paragraphs: 0 };
  for (const b of allBlocks(blocks)) {
    // Code is kept as it was typed, not as HTML.
    const parts = b.type === 'code' ? [b.text] : blockHtml(b).map(htmlToText);
    const chars = parts.reduce((n, t) => n + [...t.replace(/\s/g, '')].length, 0);
    if (!chars) continue;
    out.paragraphs++;
    out.chars += chars;
    for (const t of parts) out.words += t.match(WORD)?.length ?? 0;
  }
  return out;
}
