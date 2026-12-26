import type { Block, EditTodo, EyesObject } from '../db/schema';
import { htmlToText, laterIds, withoutLaterMarks } from './sanitize';
import { tx } from '../i18n';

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

/**
 * The default name of an edit to-do on a block: the page, then the headings the
 * block sits under (H1 › H2 › H3), like a breadcrumb; with no heading above it,
 * the page and the block's line ("第 3 行").
 */
export function editTodoName(pageName: string, blocks: Block[], blockId: string): string {
  const flat = allBlocks(blocks);
  const i = flat.findIndex((b) => b.id === blockId);
  if (i < 0) return pageName;
  let h1 = '';
  let h2 = '';
  let h3 = '';
  for (const b of flat.slice(0, i + 1)) {
    const t = htmlToText(b.text).trim();
    if (b.type === 'h1') [h1, h2, h3] = [t, '', ''];
    else if (b.type === 'h2') [h2, h3] = [t, ''];
    else if (b.type === 'h3') h3 = t;
  }
  const crumbs = [h1, h2, h3].filter(Boolean);
  return crumbs.length ? [pageName, ...crumbs].join(' › ') : tx('{0} 第{1}行', pageName, i + 1);
}

/** 稍後回來: something marked to be edited, a whole block or some words in one. */
export interface LaterItem {
  /** The mark's (words) or the block's. */
  id: string;
  blockId: string;
  t: EditTodo;
}

type Marked = { blocks: Block[]; later?: EyesObject['later'] };

/** The marks on the words of one block. */
export function wordMarks(b: Block, later: EyesObject['later']): LaterItem[] {
  if (!later) return [];
  return [...new Set(blockHtml(b).flatMap(laterIds))].flatMap((id) => (later[id] ? [{ id, blockId: b.id, t: later[id] }] : []));
}

/** Everything marked on a page, in its order. */
export function laterItems(o: Marked): LaterItem[] {
  const seen = new Set<string>();
  return allBlocks(o.blocks)
    .flatMap((b) => [...(b.editTodo ? [{ id: b.id, blockId: b.id, t: b.editTodo }] : []), ...wordMarks(b, o.later)])
    .filter((x) => !seen.has(x.id) && seen.add(x.id)); // (words split over two blocks are one mark)
}

/** The change that gives item `id` of a page new contents. */
export function changedLater(o: Marked, id: string, t: EditTodo): Partial<EyesObject> {
  return o.later?.[id] ? { later: { ...o.later, [id]: t } } : { blocks: patchBlockDeep(o.blocks, id, { editTodo: t }) };
}

/** The change that takes item `id` off a page. */
export function doneLater(o: Marked, id: string): Partial<EyesObject> {
  if (!o.later?.[id]) return { blocks: withoutEditTodo(o.blocks, id) };
  const { [id]: _t, ...later } = o.later;
  return { later: Object.keys(later).length ? later : undefined, blocks: withoutMarks(o.blocks, id) };
}

/** The blocks' words without the marks (or without one of them). */
export function withoutMarks(blocks: Block[], id?: string): Block[] {
  return blocks.map((b) => {
    if (!b.columns && !blockHtml(b).some((h) => h.includes('data-later='))) return b;
    return {
      ...b,
      text: withoutLaterMarks(b.text, id),
      ...(b.desc ? { desc: withoutLaterMarks(b.desc, id) } : {}),
      ...(b.rows ? { rows: b.rows.map((r) => r.map((c) => withoutLaterMarks(c, id))) } : {}),
      ...(b.columns ? { columns: b.columns.map((c) => withoutMarks(c, id)) } : {}),
    };
  });
}

/** The blocks with block `id` patched (also inside columns). */
export function patchBlockDeep(blocks: Block[], id: string, patch: Partial<Block>): Block[] {
  return blocks.map((b) => (b.id === id ? { ...b, ...patch } : b.columns ? { ...b, columns: b.columns.map((c) => patchBlockDeep(c, id, patch)) } : b));
}

/** The blocks with the edit to-do of block `id` removed (also inside columns). */
export function withoutEditTodo(blocks: Block[], id: string): Block[] {
  return blocks.map((b) => {
    if (b.id === id) {
      const { editTodo: _t, ...rest } = b;
      return rest;
    }
    return b.columns ? { ...b, columns: b.columns.map((c) => withoutEditTodo(c, id)) } : b;
  });
}

/** How a page's or a set's card shows: a set in full, a line, or a square. */
export type CardShow = 'inline' | 'line' | 'tile';

/** `isSet`: its target is a set or a collection (only those show in full). */
export function cardShow(b: Block, isSet: boolean): CardShow {
  return b.tile ? 'tile' : b.type === 'set' && isSet ? 'inline' : 'line';
}

/** The change that shows a card another way. (An inline set's own views stay on it, for when it is one again.) */
export function showCardAs(how: CardShow): Partial<Block> {
  if (how === 'tile') return { tile: true };
  return { type: how === 'inline' ? 'set' : 'link', tile: undefined };
}

/** Every block id, columns included. */
export function allBlockIds(blocks: Block[]): string[] {
  return allBlocks(blocks).map((b) => b.id);
}

/**
 * The template an object was made from, judged by its blocks: Anytype copies a
 * template's blocks with their ids, so an object holding most of a template's
 * block ids came from it (when the export does not say so). The template whose
 * blocks it shares most wins; at least three, and most of that template's.
 */
export function templateByBlocks<T extends { id: string; blocks: Block[] }>(obj: { blocks: Block[] }, templates: T[]): T | undefined {
  const mine = new Set(allBlockIds(obj.blocks));
  let best: T | undefined;
  let bestN = 0;
  for (const t of templates) {
    const ids = allBlockIds(t.blocks);
    if (ids.length < 3) continue;
    const n = ids.filter((id) => mine.has(id)).length;
    if (n >= 3 && n >= ids.length * 0.6 && n > bestN) {
      best = t;
      bestN = n;
    }
  }
  return best;
}

/** The object's blocks marked with the template blocks they came from (same id), columns included. */
export function markTemplateBlocks(blocks: Block[], tpl: Block[]): Block[] {
  const ids = new Set(allBlockIds(tpl));
  const mark = (list: Block[]): Block[] => list.map((b) => ({ ...b, ...(ids.has(b.id) && !b.tpl ? { tpl: b.id } : {}), ...(b.columns ? { columns: b.columns.map(mark) } : {}) }));
  return mark(blocks);
}
