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
  return out;
}
