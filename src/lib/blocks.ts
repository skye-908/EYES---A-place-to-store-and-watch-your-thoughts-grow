import type { Block } from '../db/schema';
import { htmlToText } from './sanitize';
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

/** Every block marked for editing, in the order of the page. */
export function editTodos(blocks: Block[]): Block[] {
  return allBlocks(blocks).filter((b) => b.editTodo);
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
