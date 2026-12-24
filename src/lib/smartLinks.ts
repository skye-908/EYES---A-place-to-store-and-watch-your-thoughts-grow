// 自動連結: what a word leads to, as kept in space.smartLinks: a page ("<object id>") or a
// heading in one ("<object id>#<block id>"). An older version of the app finds no page by
// the second form and simply does not link the word.
import type { Block, BlockType, EyesObject, Id } from '../db/schema';
import { allBlocks } from './blocks';
import { htmlToText } from './sanitize';

export const HEADINGS: BlockType[] = ['h1', 'h2', 'h3'];
export const headingText = (b: Block): string => htmlToText(b.text).replace(/\s+/g, ' ').trim();

export const smartValue = (objectId: Id, blockId?: Id): string => (blockId ? `${objectId}#${blockId}` : objectId);
export function parseSmart(value: string): { objectId: Id; blockId?: Id } {
  const at = value.indexOf('#');
  return at < 0 ? { objectId: value } : { objectId: value.slice(0, at), blockId: value.slice(at + 1) };
}

export interface SmartHit {
  value: string;
  obj: EyesObject;
  /** The heading, when it is not the page itself. */
  block?: Block;
  label: string;
}

/** The pages whose title has the word, and the headings that have it: the word itself first, pages before headings, then the shorter. */
export function smartHits(word: string, objects: EyesObject[]): SmartHit[] {
  const hits: (SmartHit & { score: number })[] = [];
  const add = (h: SmartHit) => hits.push({ ...h, score: (h.label === word ? 1e6 : 0) - (h.block ? 1e4 : 0) - h.label.length });
  for (const obj of objects) {
    if (obj.isArchived || obj.isTemplate) continue;
    const name = (obj.name || '').trim();
    if (name.includes(word)) add({ value: smartValue(obj.id), obj, label: name });
    for (const block of allBlocks(obj.blocks)) {
      if (!HEADINGS.includes(block.type)) continue;
      const label = headingText(block);
      if (label.includes(word)) add({ value: smartValue(obj.id, block.id), obj, block, label });
    }
  }
  return hits.sort((a, b) => b.score - a.score);
}
