// Field-level merge for objects edited on several devices.
//
// Every change stamps a per-field clock on the object (`clock`):
//   "<field>"      top-level fields (name, blocks, cover, setOf, items, activeViewId…)
//   "rel.<key>"    one relation value
//   "later.<id>"   one 稍後回來 mark on some words, or its removal
//   "word.<word>"  one 變色文字 and its colour, or its removal
//   "row.<y>"      one row of a map, "pt.<id>" a point on it, "fix.<id>" a 待修改 (each or its removal)
//   "view.<id>"    one view (its type, filters, sorts, columns, grouping) or its removal
//   "views"        the order of the views
// Merging keeps, for each of these, the side that changed it last. So a filter
// changed on the computer and a title changed on the phone both survive.

import type { EyesObject, View } from '../db/schema';

export type Clock = Record<string, number>;

/** Fields that are derived, per-device or bookkeeping, never merged by clock. */
const SKIP = new Set(['id', 'clock', 'relations', 'later', 'wordColors', 'mapRows', 'mapPoints', 'mapNotes', 'views', 'links', 'updatedAt', 'lastOpenedAt', 'createdAt', 'device', 'deletedAt']);

/** Fields that hold things by name, merged one by one: the field, and what its clock entries begin with. */
const BY_KEY = [
  ['later', 'later'],
  ['wordColors', 'word'],
  ['mapRows', 'row'],
  ['mapPoints', 'pt'],
  ['mapNotes', 'fix'],
] as const;

/** JSON with sorted object keys, so equal data always compares equal. */
export function stable(v: unknown): string {
  return JSON.stringify(v, (_k, val) =>
    val && typeof val === 'object' && !Array.isArray(val)
      ? Object.fromEntries(Object.keys(val).sort().map((k) => [k, (val as Record<string, unknown>)[k]]))
      : val,
  );
}

const same = (a: unknown, b: unknown) => stable(a) === stable(b);

/** Stamp the clock entries that `next` changed compared with `cur`. */
export function stampChanges(cur: EyesObject, next: EyesObject, t: number): Clock {
  const clock: Clock = { ...(cur.clock ?? {}) };
  const keys = new Set([...Object.keys(cur), ...Object.keys(next)]);
  for (const k of keys) {
    if (SKIP.has(k)) continue;
    if (!same((cur as unknown as Record<string, unknown>)[k], (next as unknown as Record<string, unknown>)[k])) clock[k] = t;
  }
  const relKeys = new Set([...Object.keys(cur.relations ?? {}), ...Object.keys(next.relations ?? {})]);
  for (const k of relKeys) if (!same(cur.relations?.[k], next.relations?.[k])) clock[`rel.${k}`] = t;

  for (const [field, name] of BY_KEY) {
    const [a, b] = [cur[field] ?? {}, next[field] ?? {}] as Record<string, unknown>[];
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[k], b[k])) {
      clock[`${name}.${k}`] = t;
      // (Versions of EYES from before maps merge these whole.)
      if (field.startsWith('map')) clock[field] = t;
    }
  }

  const before = new Map((cur.views ?? []).map((v) => [v.id, v]));
  const after = new Map((next.views ?? []).map((v) => [v.id, v]));
  for (const [id, v] of after) if (!same(before.get(id), v)) clock[`view.${id}`] = t;
  for (const id of before.keys()) if (!after.has(id)) clock[`view.${id}`] = t; // removed
  if (!same([...before.keys()], [...after.keys()])) clock.views = t;
  return clock;
}

/** When a field was last changed on this copy. Older copies without clocks count as their updatedAt. */
function when(o: EyesObject, key: string): number {
  if (!o.clock) return o.updatedAt;
  return o.clock[key] ?? o.createdAt;
}

/** Deterministic pick: newer wins; on a tie, the larger value wins on every device. */
function pick<T>(a: T, ta: number, b: T, tb: number, tieToB = false): 'a' | 'b' {
  if (ta !== tb) return ta > tb ? 'a' : 'b';
  if (tieToB) return 'b';
  return (stable(a) ?? '') >= (stable(b) ?? '') ? 'a' : 'b';
}

/**
 * `preferIncoming`: on a tie the incoming copy wins. A re-import of the same export
 * carries the same dates as the earlier import: the newer conversion then replaces
 * what was not edited since, while later edits (newer) still win.
 */
export function mergeObject(local: EyesObject, incoming: EyesObject, preferIncoming = false): EyesObject {
  // A permanent delete wins over edits (the later delete if both are deleted).
  if (local.deletedAt || incoming.deletedAt) {
    if (local.deletedAt && incoming.deletedAt) return local.deletedAt >= incoming.deletedAt ? local : incoming;
    return local.deletedAt ? local : incoming;
  }

  const out: Record<string, unknown> = { ...local };
  const L = local as unknown as Record<string, unknown>;
  const I = incoming as unknown as Record<string, unknown>;

  for (const k of new Set([...Object.keys(local), ...Object.keys(incoming)])) {
    if (SKIP.has(k)) continue;
    out[k] = pick(L[k], when(local, k), I[k], when(incoming, k), preferIncoming) === 'a' ? L[k] : I[k];
    if (out[k] === undefined) delete out[k];
  }

  // Relation values, one by one.
  const relations: EyesObject['relations'] = {};
  for (const k of new Set([...Object.keys(local.relations ?? {}), ...Object.keys(incoming.relations ?? {})])) {
    const key = `rel.${k}`;
    const a = local.relations?.[k];
    const b = incoming.relations?.[k];
    const v = pick(a, when(local, key), b, when(incoming, key), preferIncoming) === 'a' ? a : b;
    if (v !== undefined) relations[k] = v;
  }
  out.relations = relations;

  // 稍後回來 marks, 變色文字 and what makes up a map, one by one.
  for (const [field, name] of BY_KEY) {
    const [mine, theirs] = [local[field] ?? {}, incoming[field] ?? {}] as Record<string, unknown>[];
    const kept: Record<string, unknown> = {};
    for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
      const key = `${name}.${k}`;
      const v = pick(mine[k], when(local, key), theirs[k], when(incoming, key), preferIncoming) === 'a' ? mine[k] : theirs[k];
      if (v !== undefined) kept[k] = v;
    }
    if (Object.keys(kept).length) out[field] = kept;
    else delete out[field];
  }

  // Views, one by one (a newer removal beats an older edit and vice versa).
  if (local.views || incoming.views) {
    const lv = new Map((local.views ?? []).map((v) => [v.id, v]));
    const iv = new Map((incoming.views ?? []).map((v) => [v.id, v]));
    const kept = new Map<string, View>();
    for (const id of new Set([...lv.keys(), ...iv.keys()])) {
      const key = `view.${id}`;
      const a = lv.get(id) ?? null;
      const b = iv.get(id) ?? null;
      const v = pick(a, when(local, key), b, when(incoming, key), preferIncoming) === 'a' ? a : b;
      if (v) kept.set(id, v);
    }
    const orderFirst = pick(
      (local.views ?? []).map((v) => v.id),
      when(local, 'views'),
      (incoming.views ?? []).map((v) => v.id),
      when(incoming, 'views'),
      preferIncoming,
    ) === 'a'
      ? local.views ?? []
      : incoming.views ?? [];
    const ordered: View[] = [];
    for (const v of orderFirst) if (kept.has(v.id)) ordered.push(kept.get(v.id)!);
    for (const [id, v] of kept) if (!ordered.some((x) => x.id === id)) ordered.push(v);
    out.views = ordered;
    if (ordered.length && !ordered.some((v) => v.id === out.activeViewId)) out.activeViewId = ordered[0].id;
  }

  // Copies saved before clocks existed keep having none, so they still count as their updatedAt.
  if (local.clock || incoming.clock) {
    const clock: Clock = {};
    for (const k of new Set([...Object.keys(local.clock ?? {}), ...Object.keys(incoming.clock ?? {})]))
      clock[k] = Math.max(when(local, k), when(incoming, k));
    out.clock = clock;
  } else delete out.clock;
  out.updatedAt = Math.max(local.updatedAt, incoming.updatedAt);
  out.lastOpenedAt = Math.max(local.lastOpenedAt ?? 0, incoming.lastOpenedAt ?? 0);
  out.createdAt = Math.min(local.createdAt, incoming.createdAt);
  out.device = local.updatedAt >= incoming.updatedAt ? local.device : incoming.device;
  return out as unknown as EyesObject;
}

/** True when merging changed nothing visible (ignoring derived links). */
export function sameObject(a: EyesObject, b: EyesObject): boolean {
  return same({ ...a, links: [] }, { ...b, links: [] });
}
