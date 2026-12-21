// One-time repair: template sync used to copy a template block again when the
// template moved it into or out of columns (fixed in syncBlocks), leaving pages
// with extra copies of the template's headings, often inside new columns.
//
// A block goes only if all of these hold:
//  - it is one of two or more copies of the same template block in the page;
//  - it is exactly as in the template (headings or lines that were edited stay);
//  - nothing of the page's own follows it before the next heading (a heading
//    with writing under it stays, wherever it is).
// The copy that stays is an edited one, else one with writing under it, else
// the one placed as in the template (inside columns or not), else the first. Columns left empty go, and columns
// left with one column are unwrapped into the page.
import type { Block } from '../db/schema';
import { stable } from './merge';
import { allBlocks } from './blocks';

const HEADINGS = new Set(['h1', 'h2', 'h3']);
const content = (b: Block) => stable({ ...b, id: undefined, tpl: undefined, indent: undefined, columns: undefined });

interface Spot {
  block: Block;
  /** Inside a columns block (its id). */
  inCols?: string;
  /** The list it is in, and its place there. */
  list: Block[];
  index: number;
}

/** The page's blocks with the extra copies taken out, and how many went. */
export function removeTemplateCopies(blocks: Block[], template: Block[]): { blocks: Block[]; removed: number } {
  const tplById = new Map(allBlocks(template).map((b) => [b.id, b]));
  const tplInCols = new Set(template.flatMap((b) => (b.columns ? allBlocks(b.columns.flat()).map((x) => x.id) : [])));
  const spots = new Map<string, Spot[]>();
  const walk = (list: Block[], inCols?: string) =>
    list.forEach((b, index) => {
      if (b.columns) b.columns.forEach((c) => walk(c, b.id));
      else if (b.tpl) (spots.get(b.tpl) ?? spots.set(b.tpl, []).get(b.tpl)!).push({ block: b, inCols, list, index });
    });
  walk(blocks);

  /** Something of the page's own after this block, before the next heading. */
  const hasOwnContent = (s: Spot) => {
    for (let i = s.index + 1; i < s.list.length; i++) {
      const b = s.list[i];
      if (HEADINGS.has(b.type)) return false;
      const t = b.tpl ? tplById.get(b.tpl) : undefined;
      if (!t || content(t) !== content(b)) return true; // written by the page
    }
    return false;
  };

  const drop = new Set<string>();
  for (const [tplId, list] of spots) {
    if (list.length < 2) continue;
    const t = tplById.get(tplId);
    if (!t) continue;
    const unedited = list.filter((s) => content(s.block) === content(t));
    if (!unedited.length) continue;
    const edited = list.filter((s) => !unedited.includes(s));
    const placed = (s: Spot) => !!s.inCols === tplInCols.has(tplId);
    const keep = edited[0] ?? unedited.find(hasOwnContent) ?? unedited.find(placed) ?? list[0];
    for (const s of unedited) {
      if (s === keep) continue;
      // A copy with the page's own writing under it stays (its heading belongs to that text).
      if (!hasOwnContent(s)) drop.add(s.block.id);
    }
  }
  if (!drop.size) return { blocks, removed: 0 };

  const prune = (list: Block[]): Block[] =>
    list.flatMap((b): Block[] => {
      if (drop.has(b.id)) return [];
      if (!b.columns) return [b];
      const cols = b.columns.map(prune).filter((c) => c.length);
      if (!cols.length) return [];
      if (cols.length === 1) return cols[0].map((x) => ({ ...x, indent: 0 }));
      return [{ ...b, columns: cols }];
    });
  return { blocks: prune(blocks), removed: drop.size };
}
