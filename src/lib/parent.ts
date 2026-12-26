// The page a level above another: the collection it is in, else a page that links to it.
import type { EyesObject } from '../db/schema';

/** Where a tab was opened from: the page, and the set or collection there it was shown in. */
export interface Opener {
  page?: string;
  set?: string;
}

export function parentOf(id: string, objects: Map<string, EyesObject>, backlinks: Map<string, string[]>, from: Opener = {}, avoid: ReadonlySet<string> = new Set()): string | null {
  const ok = (o: EyesObject | undefined): o is EyesObject => !!o && o.id !== id && !o.isArchived && !o.isTemplate && !avoid.has(o.id);
  const latest = (list: EyesObject[]) => list.sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)[0]?.id;
  const opener = objects.get(from.set ?? '');
  // (It may have been taken out of it since; a set has no list of its own.)
  if (ok(opener) && (!opener.items || opener.items.includes(id))) return opener.id;
  const holding = latest([...objects.values()].filter((o) => ok(o) && o.items?.includes(id)));
  if (holding) return holding;
  // A set of its type (one that takes every type says nothing).
  const typeId = objects.get(id)?.typeId;
  const listing = latest([...objects.values()].filter((o) => ok(o) && !o.items && !!typeId && o.setOf?.includes(typeId)));
  if (listing) return listing;
  const links = backlinks.get(id) ?? [];
  if (from.page && links.includes(from.page) && ok(objects.get(from.page))) return from.page;
  return latest(links.map((l) => objects.get(l)).filter(ok)) ?? null;
}
