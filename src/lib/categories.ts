// Where an object sits in the sidebar, for 繼續編輯: under which page one level
// below a sidebar entry. With the sidebar 「WL08」 › 「08-6」, an object in a
// collection shown in 08-6's page (or in a page below it) is filed under 08-6.
import type { EyesObject, Widget } from '../db/schema';
import { allBlocks } from './blocks';

export interface Category {
  /** The page the objects are filed under. */
  id: string;
  /** The sidebar entry it is under (unset when the page is the entry itself). */
  rootId?: string;
  /** Sidebar order. */
  order: number;
}

/** The pages an object shows: link and inline set blocks, and a collection's items (not mentions or relations). */
function structuralChildren(o: EyesObject, objects: Map<string, EyesObject>, all: EyesObject[]): string[] {
  const out: string[] = [];
  for (const b of allBlocks(o.blocks)) if (b.targetId) out.push(b.targetId);
  if (o.items) out.push(...o.items);
  else if (o.setOf?.length) for (const x of all) if (o.setOf.includes(x.typeId) && x.id !== o.id) out.push(x.id);
  return out.filter((id) => id !== o.id && objects.has(id));
}

/**
 * The category of every object reachable from the sidebar's object widgets:
 * each page right below an entry is a category, and an object belongs to the
 * nearest one (the first in sidebar order on a tie). Objects reached only
 * through mentions or relations take the category of the nearest object that
 * links to them (only worked out for `wanted`, when given).
 */
export function sidebarCategories(widgets: Widget[], all: EyesObject[], wanted?: string[]): Map<string, Category> {
  const live = all.filter((o) => !o.deletedAt && !o.isArchived && !o.isTemplate);
  const objects = new Map(live.map((o) => [o.id, o]));
  const kids = new Map<string, string[]>();
  const childrenOf = (id: string) => {
    let k = kids.get(id);
    if (!k) {
      const o = objects.get(id);
      k = o ? structuralChildren(o, objects, live) : [];
      kids.set(id, k);
    }
    return k;
  };
  const cat = new Map<string, Category>();
  let order = 0;
  const queue: string[] = [];
  for (const w of widgets) {
    if (w.kind !== 'object' || !w.targetId || !objects.has(w.targetId)) continue;
    const root = w.targetId;
    if (!cat.has(root)) cat.set(root, { id: root, order: order++ });
    for (const c of childrenOf(root)) {
      if (cat.has(c)) continue;
      cat.set(c, { id: c, rootId: root, order: order++ });
      queue.push(c);
    }
  }
  // Breadth first: the nearest category wins.
  for (let i = 0; i < queue.length; i++) {
    const c = cat.get(queue[i])!;
    for (const k of childrenOf(queue[i])) {
      if (cat.has(k)) continue;
      cat.set(k, c);
      queue.push(k);
    }
  }
  // Then whatever links to an object (mentions, relations) decides, nearest first.
  const linkedFrom = new Map<string, string[]>();
  for (const o of live) for (const id of o.links) (linkedFrom.get(id) ?? linkedFrom.set(id, []).get(id)!).push(o.id);
  for (const id0 of wanted ?? live.map((o) => o.id)) {
    if (cat.has(id0) || !objects.has(id0)) continue;
    const seen = new Set([id0]);
    let front = [id0];
    let found: Category | undefined;
    while (front.length && !found) {
      const next: string[] = [];
      for (const id of front)
        for (const p of linkedFrom.get(id) ?? []) {
          if (seen.has(p)) continue;
          seen.add(p);
          const c = cat.get(p);
          if (c && (!found || c.order < found.order)) found = c;
          next.push(p);
        }
      front = next;
    }
    if (found) cat.set(id0, found);
  }
  return cat;
}
