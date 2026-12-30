// What the exports to other apps (anytypeExport.ts, notionExport.ts) read and give.
import type { Block, EyesFile, EyesObject, ObjectType, OptionColor, Relation, Space, Widget } from '../db/schema';
import { isEl, parseHtml, type HNode } from './htmlTree';

/** A space as it is exported: nothing deleted, nothing in the bin. */
export interface SpaceData {
  space: Space;
  types: ObjectType[];
  relations: Relation[];
  objects: EyesObject[];
  widgets: Widget[];
  files: Omit<EyesFile, 'data'>[];
}

export interface Exported {
  /** The files of the zip that are text… */
  texts: { path: string; text: string }[];
  /** …and those kept in EYES, by their id. */
  files: { path: string; id: string }[];
  /** What could not be written as it is, with how often. */
  notes: { text: string; count: number }[];
}

export class Counts {
  private map = new Map<string, number>();
  add(text: string, n = 1): void {
    if (n) this.map.set(text, (this.map.get(text) ?? 0) + n);
  }
  list(): { text: string; count: number }[] {
    return [...this.map].map(([text, count]) => ({ text, count })).sort((a, b) => b.count - a.count);
  }
}

/** A stretch of inline text in one form. */
export interface Run {
  text: string;
  b?: true;
  i?: true;
  u?: true;
  s?: true;
  code?: true;
  href?: string;
  color?: OptionColor;
  bg?: OptionColor;
  mention?: string;
}

/** A block's stored HTML as stretches of text. */
export function runsOf(html: string): Run[] {
  if (!html) return [];
  const out: Run[] = [];
  const add = (text: string, f: Omit<Run, 'text'>) => {
    if (text) out.push({ ...f, text });
  };
  const walk = (n: HNode, f: Omit<Run, 'text'>): void => {
    if (!isEl(n)) return add(n, f);
    const next = { ...f };
    if (n.tag === 'br') return add('\n', f);
    if (n.tag === 'b' || n.tag === 'strong') next.b = true;
    else if (n.tag === 'i' || n.tag === 'em') next.i = true;
    else if (n.tag === 'u') next.u = true;
    else if (n.tag === 's' || n.tag === 'del') next.s = true;
    else if (n.tag === 'code') next.code = true;
    else if (n.tag === 'a' && n.attrs.href) next.href = n.attrs.href;
    else if (n.tag === 'span') {
      if (n.attrs['data-mention']) next.mention = n.attrs['data-mention'];
      if (n.attrs['data-color']) next.color = n.attrs['data-color'] as OptionColor;
      if (n.attrs['data-bg']) next.bg = n.attrs['data-bg'] as OptionColor;
    }
    for (const c of n.children) walk(c, next);
  };
  for (const n of parseHtml(html).children) walk(n, {});
  return out;
}

/** Blocks of EYES that show something of the app, not of the page. */
export const APP_BLOCKS = new Set<Block['type']>(['recent', 'favorites', 'activity', 'editTodos', 'shared', 'tasks']);

export const extension = (name: string): string => name.match(/\.([A-Za-z0-9]{1,8})$/)?.[1] ?? '';
export const plainName = (name: string): string => name.replace(/[\\/:*?"<>|#%\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
