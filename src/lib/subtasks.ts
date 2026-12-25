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

/** A subtask and the ones indented under it. */
export function withChildren(subs: Subtask[], id: string): Subtask[] {
  const at = subs.findIndex((s) => s.id === id);
  if (at < 0) return [];
  let end = at + 1;
  while (end < subs.length && subs[end].indent > subs[at].indent) end++;
  return subs.slice(at, end);
}

/** `id`, with what is under it, moved to after the first `to` of the others. */
export function moveSubtask(subs: Subtask[], id: string, to: number): Subtask[] {
  const group = withChildren(subs, id);
  if (!group.length) return subs;
  const rest = subs.filter((s) => !group.includes(s));
  let at = Math.max(0, Math.min(to, rest.length));
  // Not between another one and what is under it: that would become this one's.
  while (at < rest.length && rest[at].indent > group[0].indent) at++;
  const indent = Math.min(group[0].indent, at ? rest[at - 1].indent + 1 : 0);
  const by = group[0].indent - indent;
  const moved = by ? group.map((s) => ({ ...s, indent: s.indent - by })) : group;
  return [...rest.slice(0, at), ...moved, ...rest.slice(at)];
}

/** The blocks `order` names put in that order, in the places they take up now; the rest stays where it is. */
function reorder(blocks: Block[], order: string[]): Block[] {
  const named = new Set(order);
  // Each with the notes indented under it.
  const units = new Map<string, Block[]>();
  const inOrder: string[] = [];
  const gather = (list: Block[]) => {
    let head: Block | null = null;
    for (const b of list) {
      if (named.has(b.id)) {
        head = b;
        units.set(b.id, [b]);
        inOrder.push(b.id);
      } else if (head && !b.columns && (b.indent ?? 0) > (head.indent ?? 0)) units.get(head.id)!.push(b);
      else head = null;
      b.columns?.forEach(gather);
    }
  };
  gather(blocks);
  const want = order.filter((id) => units.has(id));
  if (want.every((id, i) => id === inOrder[i])) return blocks;
  const notes = new Set([...units.values()].flatMap((u) => u.slice(1).map((b) => b.id)));
  let i = 0;
  const place = (list: Block[]): Block[] =>
    list.flatMap((b) => {
      if (named.has(b.id)) return units.get(want[i++]) ?? [];
      if (notes.has(b.id)) return [];
      return [b.columns ? { ...b, columns: b.columns.map(place) } : b];
    });
  return place(blocks);
}

/** The page with its subtasks changed from `before` to `after`; everything else on it stays. */
export function editSubtasks(blocks: Block[], before: Subtask[], after: Subtask[]): Block[] {
  const next = changeSubtasks(blocks, before, after);
  const indents = new Map(after.map((s) => [s.id, s.indent]));
  const was = new Map(before.map((s) => [s.id, s.indent]));
  return reorder(
    mapBlocks(next, (b) => (was.has(b.id) && indents.has(b.id) && was.get(b.id) !== indents.get(b.id) ? { ...b, indent: indents.get(b.id) || undefined } : b)),
    after.map((s) => s.id),
  );
}

function changeSubtasks(blocks: Block[], before: Subtask[], after: Subtask[]): Block[] {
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
