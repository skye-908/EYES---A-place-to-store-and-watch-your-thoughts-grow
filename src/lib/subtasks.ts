// 子任務: the 待辦 blocks on a to-do's own page, so the card and the page are one list.
import type { Block, EyesObject } from '../db/schema';
import { allBlocks } from './blocks';
import { newId } from './id';
import { escapeHtml, htmlToText } from './sanitize';

export interface Subtask {
  id: string;
  text: string;
  done: boolean;
  indent: number;
}

const textOf = (b: Block) => htmlToText(b.text).replace(/\s+/g, ' ').trim();

export const subtasksOf = (o: Pick<EyesObject, 'blocks'>): Subtask[] =>
  allBlocks(o.blocks)
    .filter((b) => b.type === 'todo' && textOf(b))
    .map((b) => ({ id: b.id, text: textOf(b), done: !!b.checked, indent: b.indent ?? 0 }));

const mapBlocks = (blocks: Block[], fn: (b: Block) => Block | null): Block[] =>
  blocks.flatMap((b) => {
    const next = fn(b);
    if (!next) return [];
    return [next.columns ? { ...next, columns: next.columns.map((c) => mapBlocks(c, fn)) } : next];
  });

export const tickSubtask = (blocks: Block[], id: string, done: boolean): Block[] => mapBlocks(blocks, (b) => (b.id === id ? { ...b, checked: done } : b));

/** The page with its subtasks changed from `before` to `after`; everything else on it stays. */
export function editSubtasks(blocks: Block[], before: Subtask[], after: Subtask[]): Block[] {
  const was = new Map(before.map((s) => [s.id, s]));
  const now = new Map(after.map((s) => [s.id, { ...s, text: s.text.trim() }]));
  const next = mapBlocks(blocks, (b) => {
    const old = was.get(b.id);
    if (!old) return b;
    const s = now.get(b.id);
    if (!s?.text) return null;
    return { ...b, ...(s.text !== old.text ? { text: escapeHtml(s.text) } : {}), ...(s.done !== old.done ? { checked: s.done } : {}) };
  });
  const fresh = after.filter((s) => !was.has(s.id) && s.text.trim()).map((s): Block => ({ id: s.id, type: 'todo', text: escapeHtml(s.text.trim()), checked: s.done }));
  if (!fresh.length) return next.length ? next : [{ id: newId('b'), type: 'text', text: '' }];
  // After the last one; on a page without any, at the end (in place of its empty line).
  const last = next.map((b) => b.type).lastIndexOf('todo');
  if (last >= 0) return [...next.slice(0, last + 1), ...fresh, ...next.slice(last + 1)];
  const body = next.length && next[next.length - 1].type === 'text' && !textOf(next[next.length - 1]) ? next.slice(0, -1) : next;
  return [...body, ...fresh];
}
