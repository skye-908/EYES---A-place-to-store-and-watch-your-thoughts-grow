// 編輯紀錄: how much was edited each day: the items edited and the characters written.
// Kept on the space's home page as one value per day and per device
// (`__act:YYYY-MM-DD:<device>` = "items,chars"), so the devices' counts add up when
// they sync instead of overwriting each other.

import type { Block, EyesObject } from '../db/schema';
import { allBlocks } from './blocks';
import { htmlToText } from './sanitize';

export const dayKey = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Characters of text in blocks (tables and columns included). */
export function textLength(blocks: Block[]): number {
  let n = 0;
  for (const b of allBlocks(blocks)) {
    n += htmlToText(b.text).length;
    for (const row of b.rows ?? []) for (const c of row) n += htmlToText(c).length;
  }
  return n;
}

export interface DayActivity {
  items: number;
  chars: number;
}

/**
 * Per day, which pages were edited, the last edited first (`__acts:YYYY-MM-DD:<device>` =
 * their ids; versions before 0.3.41 kept them only on the device).
 */
export function readEdited(home: EyesObject | undefined): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [k, v] of Object.entries(home?.relations ?? {})) {
    if (!k.startsWith('__acts:') || typeof v !== 'string') continue;
    const day = k.slice(7, 17);
    const ids = v.split(',').filter(Boolean).reverse();
    out.set(day, [...new Set([...(out.get(day) ?? []), ...ids])]);
  }
  return out;
}

/** Per day, the devices' counts added up. */
export function readActivity(home: EyesObject | undefined): Map<string, DayActivity> {
  const out = new Map<string, DayActivity>();
  for (const [k, v] of Object.entries(home?.relations ?? {})) {
    if (!k.startsWith('__act:') || typeof v !== 'string') continue;
    const day = k.slice(6, 16);
    const [items, chars] = v.split(',').map((x) => Number(x) || 0);
    const cur = out.get(day) ?? { items: 0, chars: 0 };
    out.set(day, { items: cur.items + items, chars: cur.chars + chars });
  }
  // A page edited on two devices counts once, where both kept which it was.
  const kept = new Set(Object.keys(home?.relations ?? {}).filter((k) => k.startsWith('__acts:')).map((k) => k.slice(7)));
  const partly = new Set(Object.keys(home?.relations ?? {}).filter((k) => k.startsWith('__act:') && !kept.has(k.slice(6))).map((k) => k.slice(6, 16)));
  for (const [day, ids] of readEdited(home)) if (!partly.has(day)) out.set(day, { items: ids.length, chars: out.get(day)?.chars ?? 0 });
  return out;
}

/** "id=chars,id=chars" (ids have ":" in them). */
export function readChars(v: unknown): Map<string, number> {
  const out = new Map<string, number>();
  if (typeof v !== 'string') return out;
  for (const part of v.split(',')) {
    const at = part.lastIndexOf('=');
    const n = Number(part.slice(at + 1));
    if (at > 0 && n > 0) out.set(part.slice(0, at), n);
  }
  return out;
}

export interface EditedPage {
  id: string;
  /** Characters written on it that day; 0 when not known (before 0.3.43) or only changed. */
  chars: number;
}

/** A day's pages, the most written first; the last edited first where that is the same. */
export function mostEdited(home: EyesObject | undefined, day: string): EditedPage[] {
  const chars = new Map<string, number>();
  for (const [k, v] of Object.entries(home?.relations ?? {})) if (k.startsWith(`__actc:${day}:`)) readChars(v).forEach((n, id) => chars.set(id, (chars.get(id) ?? 0) + n));
  return (readEdited(home).get(day) ?? []).map((id) => ({ id, chars: chars.get(id) ?? 0 })).sort((a, b) => b.chars - a.chars);
}

/** The same day some months before: the month's last where it is shorter (3/31 → 2/28). */
export function monthsBefore(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const last = new Date(y, m - months, 0).getDate();
  return dayKey(new Date(y, m - 1 - months, Math.min(d, last)).getTime());
}
