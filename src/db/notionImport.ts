// Read a Notion export into a space. One that was imported before is updated where it is:
// what the export has replaces it, but what was changed in EYES since stays (the export
// does not say when a page was last edited, so there is nothing to compare).
import type { Converted, ZipEntry } from '../lib/anytype';
import { convertNotion, notionIdsIn } from '../lib/notion';
import { db } from './db';
import type { EyesObject } from './schema';
import { tx } from '../i18n';

/** The space most of these pages are in already. */
async function spaceHolding(ids: string[]): Promise<string | undefined> {
  const count = new Map<string, number>();
  for (const o of await db.objects.bulkGet(ids)) if (o && !o.deletedAt) count.set(o.spaceId, (count.get(o.spaceId) ?? 0) + 1);
  const [top] = [...count].sort((a, b) => b[1] - a[1]);
  const space = top && (await db.spaces.get(top[0]));
  return space && !space.deletedAt ? space.id : undefined;
}

/** The page as exported, with the parts that were changed in EYES as they are. */
export function keepEdits(cur: EyesObject, next: EyesObject): EyesObject {
  const out = { ...next, relations: { ...next.relations }, createdAt: Math.min(cur.createdAt, next.createdAt) };
  const [from, to] = [cur, out] as unknown as Record<string, unknown>[];
  for (const k of Object.keys(cur.clock ?? {})) {
    const [head, ...rest] = k.split('.');
    if (head === 'rel') {
      const key = rest.join('.');
      if (cur.relations[key] === undefined) delete out.relations[key];
      else out.relations[key] = cur.relations[key];
    } else {
      const field = head === 'word' ? 'wordColors' : head === 'view' ? 'views' : head;
      if (from[field] === undefined) delete to[field];
      else to[field] = from[field];
    }
  }
  return out;
}

export async function readNotion(entries: ZipEntry[], onProgress?: (done: number, total: number) => void): Promise<Converted> {
  const spaceId = await spaceHolding(notionIdsIn(entries));
  const c = convertNotion(entries, { spaceId, onProgress });
  if (!spaceId) return c;

  const space = (await db.spaces.get(spaceId))!;
  c.space = space;
  c.report.spaceName = space.name;
  // Types and properties stay as they were arranged; new properties and options are added.
  const types = new Map((await db.types.bulkGet(c.types.map((t) => t.id))).flatMap((t) => (t && !t.deletedAt ? [[t.id, t]] : [])));
  c.types = c.types.flatMap((t) => {
    const cur = types.get(t.id);
    if (!cur) return [t];
    const add = t.system ? [] : t.relationKeys.filter((k) => !cur.relationKeys.includes(k));
    return add.length ? [{ ...cur, relationKeys: [...cur.relationKeys, ...add], updatedAt: t.updatedAt }] : [];
  });
  const relations = new Map((await db.relations.bulkGet(c.relations.map((r) => r.id))).flatMap((r) => (r && !r.deletedAt ? [[r.id, r]] : [])));
  c.relations = c.relations.flatMap((r) => {
    const cur = relations.get(r.id);
    if (!cur) return [r];
    if (r.system) return [];
    const add = r.options.filter((o) => !cur.options.some((x) => x.id === o.id));
    // (What the values are now may be of another kind, where that is told from them.)
    return add.length || cur.format !== r.format ? [{ ...cur, format: r.format, options: [...cur.options, ...add], updatedAt: r.updatedAt }] : [];
  });
  const here = new Map((await db.objects.bulkGet(c.objects.map((o) => o.id))).flatMap((o) => (o && !o.deletedAt ? [[o.id, o]] : [])));
  let kept = 0;
  c.objects = c.objects.map((o) => {
    const cur = here.get(o.id);
    if (!cur) return o;
    if (cur.clock?.blocks || cur.clock?.name) kept++;
    return keepEdits(cur, o);
  });
  if (kept) c.report.notes.unshift({ text: tx('在 EYES 改過的頁面保留 EYES 的版本'), count: kept });
  // The sidebar as it was arranged (what was taken out stays out), new pages after it.
  const widgets = await db.widgets.where('spaceId').equals(spaceId).toArray();
  const known = new Set(widgets.map((w) => w.id));
  const last = Math.max(-1, ...widgets.map((w) => w.order));
  c.widgets = c.widgets.filter((w) => w.kind === 'object' && !known.has(w.id)).map((w, i) => ({ ...w, order: last + 1 + i }));
  return c;
}
