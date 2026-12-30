import { isDaily, isDone } from './tasks';
import { allBlocks, blockHtml, blockPlain } from './blocks';
import type { EyesObject, Filter, RelDate, ObjectType, Relation, RelationValue, Sort, View } from '../db/schema';
import { mentionIds } from './sanitize';
import { tx } from '../i18n';

export interface QueryContext {
  types: Map<string, ObjectType>;
  /** Relations by key (within one space). */
  relations: Map<string, Relation>;
  objects: Map<string, EyesObject>;
  backlinks?: Map<string, string[]>;
}

/** Read a relation value, including computed system relations. */
export function getValue(obj: EyesObject, key: string, ctx?: QueryContext): RelationValue {
  switch (key) {
    case 'name':
      return obj.name;
    case 'type':
      return obj.typeId;
    case 'description':
      return obj.description;
    case 'createdAt':
      return obj.createdAt;
    case 'updatedAt':
      return obj.updatedAt;
    case 'lastOpenedAt':
      return obj.lastOpenedAt;
    case 'links':
      return obj.links;
    case 'done':
      return isDaily(obj) ? isDone(obj) : (obj.relations.done ?? null);
    case 'backlinks':
      return ctx?.backlinks?.get(obj.id) ?? [];
    default:
      return obj.relations[key] ?? null;
  }
}

export function isEmpty(v: RelationValue): boolean {
  return v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
}

/** Text used for matching and sorting (labels for options, names for objects). */
export function valueText(v: RelationValue, rel: Relation | undefined, ctx?: QueryContext): string {
  if (isEmpty(v)) return '';
  const ids = Array.isArray(v) ? v : [v];
  if (rel && (rel.format === 'select' || rel.format === 'tag')) {
    return ids.map((id) => rel.options.find((o) => o.id === id)?.label ?? '').join(', ');
  }
  if (rel?.format === 'object') {
    return ids
      .map((id) => {
        const s = String(id);
        return ctx?.types.get(s)?.name ?? ctx?.objects.get(s)?.name ?? '';
      })
      .join(', ');
  }
  if (rel?.format === 'checkbox') return v ? 'true' : 'false';
  return ids.map(String).join(', ');
}

function compareValues(a: RelationValue, b: RelationValue, rel: Relation | undefined, ctx?: QueryContext): number {
  const ea = isEmpty(a);
  const eb = isEmpty(b);
  if (ea && eb) return 0;
  if (ea) return 1; // empties last regardless of direction is handled by caller
  if (eb) return -1;
  if (rel?.format === 'select' || rel?.format === 'tag') {
    // Sort by option order, so "High, Medium, Low" keeps its meaning.
    const idx = (v: RelationValue) => {
      const first = Array.isArray(v) ? v[0] : v;
      const i = rel.options.findIndex((o) => o.id === first);
      return i < 0 ? Number.MAX_SAFE_INTEGER : i;
    };
    return idx(a) - idx(b);
  }
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  return valueText(a, rel, ctx).localeCompare(valueText(b, rel, ctx), undefined, { numeric: true, sensitivity: 'base' });
}

const SYSTEM_DATES = ['createdAt', 'updatedAt', 'lastOpenedAt'];

export function matchFilter(obj: EyesObject, f: Filter, ctx: QueryContext): boolean {
  const rel = ctx.relations.get(f.key);
  const v = getValue(obj, f.key, ctx);
  switch (f.op) {
    case 'empty':
      return isEmpty(v);
    case 'notEmpty':
      return !isEmpty(v);
    case 'checked':
      return v === true;
    case 'unchecked':
      return v !== true;
  }
  if (f.date && (rel?.format === 'date' || SYSTEM_DATES.includes(f.key))) {
    const range = relDateRange(f.date, Number(f.value) || 0, Date.now());
    if (isEmpty(v)) return f.op === 'neq';
    const t = Number(v);
    switch (f.op) {
      case 'eq':
        return t >= range[0] && t < range[1];
      case 'neq':
        return t < range[0] || t >= range[1];
      case 'gt':
        return t >= range[1];
      case 'gte':
        return t >= range[0];
      case 'lt':
        return t < range[0];
      case 'lte':
        return t < range[1];
    }
    return true;
  }
  if (f.value === undefined || isEmpty(f.value as RelationValue)) return true; // incomplete filter
  const target = f.value as RelationValue;
  switch (f.op) {
    case 'eq':
    case 'neq': {
      let eq: boolean;
      if (Array.isArray(v)) {
        const want = Array.isArray(target) ? target : [target];
        eq = want.every((w) => v.includes(String(w)));
      } else if (Array.isArray(target)) {
        eq = target.includes(String(v));
      } else if (rel?.format === 'date' && typeof v === 'number') {
        eq = sameDay(v, Number(target));
      } else {
        eq = String(v ?? '').toLowerCase() === String(target).toLowerCase();
      }
      return f.op === 'eq' ? eq : !eq;
    }
    case 'contains':
    case 'notContains': {
      const hay = valueText(v, rel, ctx).toLowerCase();
      const has = hay.includes(String(target).toLowerCase());
      return f.op === 'contains' ? has : !has;
    }
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      if (isEmpty(v)) return false;
      let a = Number(v);
      let b = Number(target);
      if (rel?.format === 'date' || SYSTEM_DATES.includes(f.key)) {
        // Dates compare by day: "after the 3rd" starts on the 4th.
        a = dayStart(a);
        b = dayStart(b);
      }
      return f.op === 'gt' ? a > b : f.op === 'gte' ? a >= b : f.op === 'lt' ? a < b : a <= b;
    }
  }
  return true;
}

function dayStart(t: number): number {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** The time range [start, end) a relative date stands for, in local time. Weeks start on Monday. */
export function relDateRange(rel: RelDate, days: number, nowMs: number): [number, number] {
  const n = new Date(nowMs);
  const day = (y: number, m: number, d: number) => new Date(y, m, d).getTime();
  const y = n.getFullYear();
  const m = n.getMonth();
  const d = n.getDate();
  const monday = d - ((n.getDay() + 6) % 7);
  switch (rel) {
    case 'today':
      return [day(y, m, d), day(y, m, d + 1)];
    case 'yesterday':
      return [day(y, m, d - 1), day(y, m, d)];
    case 'tomorrow':
      return [day(y, m, d + 1), day(y, m, d + 2)];
    case 'thisWeek':
      return [day(y, m, monday), day(y, m, monday + 7)];
    case 'lastWeek':
      return [day(y, m, monday - 7), day(y, m, monday)];
    case 'nextWeek':
      return [day(y, m, monday + 7), day(y, m, monday + 14)];
    case 'thisMonth':
      return [day(y, m, 1), day(y, m + 1, 1)];
    case 'lastMonth':
      return [day(y, m - 1, 1), day(y, m, 1)];
    case 'nextMonth':
      return [day(y, m + 1, 1), day(y, m + 2, 1)];
    case 'thisYear':
      return [day(y, 0, 1), day(y + 1, 0, 1)];
    case 'daysAgo':
      // The last N days, today included.
      return [day(y, m, d - Math.max(0, days - 1)), day(y, m, d + 1)];
    case 'daysAhead':
      return [day(y, m, d), day(y, m, d + Math.max(1, days))];
  }
}

function sameDay(a: number, b: number): boolean {
  const x = new Date(a);
  const y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
}

export function sortObjects(list: EyesObject[], sorts: Sort[], ctx: QueryContext): EyesObject[] {
  if (sorts.length === 0) return list;
  return [...list].sort((a, b) => {
    for (const s of sorts) {
      const rel = ctx.relations.get(s.key);
      const va = getValue(a, s.key, ctx);
      const vb = getValue(b, s.key, ctx);
      const ea = isEmpty(va);
      const eb = isEmpty(vb);
      if (ea !== eb) return ea ? 1 : -1; // empty values always last
      const c = compareValues(va, vb, rel, ctx);
      if (c !== 0) return s.dir === 'asc' ? c : -c;
    }
    return 0;
  });
}

/** Which objects a set or collection shows before view filters. */
export function sourceObjects(container: EyesObject, all: EyesObject[]): EyesObject[] {
  const live = all.filter((o) => !o.isArchived && !o.deletedAt && !o.isTemplate && o.id !== container.id);
  if (container.items) {
    const byId = new Map(live.map((o) => [o.id, o]));
    return container.items.map((id) => byId.get(id)).filter((o): o is EyesObject => !!o);
  }
  const of = container.setOf ?? [];
  if (of.length === 0) return live;
  return live.filter((o) => of.includes(o.typeId));
}

export function applyView(objects: EyesObject[], view: View, ctx: QueryContext, keepOrder = false): EyesObject[] {
  const filtered = objects.filter((o) => view.filters.every((f) => matchFilter(o, f, ctx)));
  return keepOrder && view.sorts.length === 0 ? filtered : sortObjects(filtered, view.sorts, ctx);
}

export interface Group {
  id: string;
  label: string;
  color?: string;
  icon?: string;
  objects: EyesObject[];
}

/** Kanban groups. Objects with several tags appear in each tag's column. */
export function groupObjects(objects: EyesObject[], key: string, ctx: QueryContext): Group[] {
  const rel = ctx.relations.get(key);
  if (!rel) return [{ id: 'all', label: tx('全部'), objects }];
  if (rel.format === 'checkbox') {
    return [
      { id: 'false', label: tx('未勾選'), objects: objects.filter((o) => getValue(o, key, ctx) !== true) },
      { id: 'true', label: tx('已勾選'), objects: objects.filter((o) => getValue(o, key, ctx) === true) },
    ];
  }
  const groups: Group[] = [{ id: '', label: tx('沒有{0}', rel.name), objects: [] }];
  for (const opt of rel.options) groups.push({ id: opt.id, label: opt.label, color: opt.color, icon: opt.icon, objects: [] });
  for (const o of objects) {
    const v = getValue(o, key, ctx);
    const ids = isEmpty(v) ? [''] : Array.isArray(v) ? v : [String(v)];
    for (const id of ids) (groups.find((g) => g.id === id) ?? groups[0]).objects.push(o);
  }
  return groups;
}

/** Ids an object links to: link/set blocks, inline mentions and object relations. */
export function computeLinks(obj: EyesObject, relations: Map<string, Relation>): string[] {
  const out = new Set<string>();
  for (const b of allBlocks(obj.blocks)) {
    if (b.targetId) out.add(b.targetId);
    for (const html of blockHtml(b)) for (const id of mentionIds(html)) out.add(id);
  }
  for (const [key, v] of Object.entries(obj.relations)) {
    if (relations.get(key)?.format !== 'object' || isEmpty(v)) continue;
    for (const id of Array.isArray(v) ? v : [String(v)]) out.add(id);
  }
  if (obj.items) obj.items.forEach((id) => out.add(id));
  for (const p of Object.values(obj.mapPoints ?? {})) {
    if (p.targetId) out.add(p.targetId);
    if (p.to) out.add(p.to.map);
  }
  out.delete(obj.id);
  return [...out];
}

/** Searchable plain text of an object. */
export function objectText(obj: EyesObject): string {
  const onMap = [...Object.values(obj.mapPoints ?? {}).flatMap((p) => [p.name, p.text, p.cond ?? '']), ...Object.values(obj.mapNotes ?? {}).map((n) => n.text)].filter(Boolean);
  return [obj.name, obj.description, ...onMap, ...allBlocks(obj.blocks).map(blockPlain)].join('\n');
}

// Kept for as long as the object is: a change makes a new one.
const texts = new WeakMap<EyesObject, { body: string; lower: string }>();
export function searchText(obj: EyesObject): { body: string; lower: string } {
  let t = texts.get(obj);
  if (!t) {
    const body = objectText(obj);
    t = { body, lower: body.toLowerCase() };
    texts.set(obj, t);
  }
  return t;
}

export interface SearchHit {
  obj: EyesObject;
  score: number;
  snippet: string;
}

export function searchObjects(objects: EyesObject[], query: string, limit = 50): SearchHit[] {
  return run(searchSteps(objects, query, limit), Infinity)!;
}

/** Goes on for up to `ms`; null when there is more to do. */
function run(steps: Generator<void, SearchHit[]>, ms: number): SearchHit[] | null {
  const until = performance.now() + ms;
  do {
    const s = steps.next();
    if (s.done) return s.value;
  } while (performance.now() < until);
  return null;
}

/**
 * The same search without holding up typing: `hits` when a moment is enough (it mostly is),
 * else `rest` finds them a slice at a time; null once `stopped()`.
 */
export function beginSearch(objects: EyesObject[], query: string, limit: number): { hits: SearchHit[] | null; rest: (stopped: () => boolean) => Promise<SearchHit[] | null> } {
  const steps = searchSteps(objects, query, limit);
  const hits = run(steps, 12);
  return {
    hits,
    rest: async (stopped) => {
      let found = hits;
      while (!found) {
        await new Promise((r) => setTimeout(r));
        if (stopped()) return null;
        found = run(steps, 8);
      }
      return found;
    },
  };
}

/** Pauses after each object. */
function* searchSteps(objects: EyesObject[], query: string, limit: number): Generator<void, SearchHit[]> {
  const q = query.trim().toLowerCase();
  const live = objects.filter((o) => !o.deletedAt && !o.isArchived);
  if (!q) {
    return [...live]
      .sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)
      .slice(0, limit)
      .map((obj) => ({ obj, score: 0, snippet: '' }));
  }
  const words = q.split(/\s+/);
  const hits: SearchHit[] = [];
  for (const obj of live) {
    const name = (obj.name || '').toLowerCase();
    yield;
    const { body, lower } = searchText(obj);
    if (!words.every((w) => lower.includes(w))) continue;
    let score = 0;
    if (name === q) score += 100;
    else if (name.startsWith(q)) score += 60;
    else if (name.includes(q)) score += 40;
    score += Math.min(10, (obj.lastOpenedAt - Date.now() + 30 * 864e5) / 864e5 / 3); // recency boost
    let snippet = '';
    if (!name.includes(words[0])) {
      const i = lower.indexOf(words[0]);
      const start = Math.max(0, i - 24);
      snippet = (start > 0 ? '…' : '') + body.slice(start, i + words[0].length + 48).replace(/\n/g, ' ');
    }
    hits.push({ obj, score, snippet });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

/**
 * The relations a set or collection uses (like an Anytype set's own relations):
 * those in its views, those of its source types, and those its objects have
 * values for. Relation pickers list these first.
 */
export function setRelationKeys(views: View[], container: EyesObject, source: EyesObject[], ctx: QueryContext): Set<string> {
  const keys = new Set<string>(['name', 'type', 'createdAt', 'updatedAt']);
  for (const v of views) {
    v.columns.forEach((k) => keys.add(k));
    v.filters.forEach((f) => keys.add(f.key));
    v.sorts.forEach((s) => keys.add(s.key));
    if (v.groupBy) keys.add(v.groupBy);
  }
  const types = new Set(container.setOf ?? []);
  for (const o of source.slice(0, 1000)) {
    types.add(o.typeId);
    for (const [k, v] of Object.entries(o.relations)) if (!isEmpty(v)) keys.add(k);
    o.extraRelationKeys.forEach((k) => keys.add(k));
  }
  for (const t of types) ctx.types.get(t)?.relationKeys.forEach((k) => keys.add(k));
  return keys;
}
