import { doneChange, isDidKey, isDone } from '../lib/tasks';
import { newId, now } from '../lib/id';
import { emptyMap, mapFields } from '../lib/map';
import { computeLinks } from '../lib/query';
import { stable, stampChanges } from '../lib/merge';
import { dayKey, textLength, readChars } from '../lib/activity';
import { db, getMeta, setMeta } from './db';
import { saveVersion, versionSig } from './versions';
import { missing, onItsWay, takeUnwritten } from './unwritten';
import { allBlockIds, allBlocks, markTemplateBlocks, templateByBlocks } from '../lib/blocks';
import { withoutLaterMarks } from '../lib/sanitize';
import { removeTemplateCopies } from '../lib/templateCleanup';
import type {
  Block,
  EyesObject,
  Id,
  ObjectType,
  OptionColor,
  Relation,
  RelationFormat,
  RelationValue,
  SelectOption,
  Space,
  View,
  Widget,
} from './schema';
import { OPTION_COLORS } from './schema';
import { blankObject, buildSpace, defaultView, relId, typeId } from './seed';
import { tx } from '../i18n';

let deviceId: string | null = null;
export async function getDeviceId(): Promise<string> {
  if (deviceId) return deviceId;
  deviceId = await getMeta<string | null>('deviceId', null);
  if (!deviceId) {
    deviceId = newId('dev');
    await setMeta('deviceId', deviceId);
  }
  return deviceId;
}

async function relationMap(spaceId: Id): Promise<Map<string, Relation>> {
  const rels = await db.relations.where('spaceId').equals(spaceId).toArray();
  return new Map(rels.filter((r) => !r.deletedAt).map((r) => [r.key, r]));
}

// ---------------------------------------------------------------- spaces

export async function ensureFirstSpace(): Promise<Space> {
  const spaces = (await db.spaces.toArray()).filter((s) => !s.deletedAt);
  if (spaces.length > 0) return spaces.sort((a, b) => a.createdAt - b.createdAt)[0];
  return createSpace(tx('我的空間'), '', true);
}

export async function createSpace(name: string, icon: string, withSamples = false): Promise<Space> {
  const built = buildSpace(name, icon, withSamples);
  const dev = await getDeviceId();
  const rels = new Map(built.relations.map((r) => [r.key, r]));
  for (const o of built.objects) {
    o.links = computeLinks(o, rels);
    o.device = dev;
  }
  await db.transaction('rw', [db.spaces, db.types, db.relations, db.objects, db.widgets], async () => {
    await db.spaces.add(built.space);
    await db.types.bulkAdd(built.types);
    await db.relations.bulkAdd(built.relations);
    await db.widgets.bulkAdd(built.widgets);
    await db.objects.bulkAdd(built.objects);
  });
  return built.space;
}

export async function updateSpace(id: Id, patch: Partial<Pick<Space, 'name' | 'icon' | 'greetings'>>): Promise<void> {
  await db.spaces.update(id, { ...patch, updatedAt: now() });
}

/** One of the home page's four greetings ('' for the default), set on what is saved now (two quick edits both stay). */
export async function setGreeting(spaceId: Id, slot: number, text: string): Promise<void> {
  await db.transaction('rw', db.spaces, async () => {
    const s = await db.spaces.get(spaceId);
    if (!s) return;
    const next = [0, 1, 2, 3].map((j) => (j === slot ? text.trim() : (s.greetings?.[j] ?? '')));
    if (next.every((x, j) => x === (s.greetings?.[j] ?? ''))) return;
    await db.spaces.update(spaceId, { greetings: next.some(Boolean) ? next : undefined, updatedAt: now() });
  });
}

/** A word's main page for 自動連結 (null: forget it). */
export async function setSmartLink(spaceId: Id, word: string, target: string | null): Promise<void> {
  await db.transaction('rw', db.spaces, async () => {
    const s = await db.spaces.get(spaceId);
    if (!s) return;
    const next = { ...(s.smartLinks ?? {}) };
    if (target) next[word] = target;
    else delete next[word];
    await db.spaces.update(spaceId, { smartLinks: Object.keys(next).length ? next : undefined, updatedAt: now() });
  });
}

/** 變色文字: a word's colour in a set or collection and the pages it holds (null: none). */
export async function setWordColor(setId: Id, word: string, color: OptionColor | null): Promise<void> {
  await updateObject(setId, (cur) => {
    const next = { ...(cur.wordColors ?? {}) };
    if (color) next[word] = color;
    else delete next[word];
    return { wordColors: Object.keys(next).length ? next : undefined };
  });
}

/** The home cover for one of the four times of day ('' for none: the home page's own cover). */
export async function setGreetingCover(spaceId: Id, slot: number, cover: string): Promise<void> {
  await db.transaction('rw', db.spaces, async () => {
    const s = await db.spaces.get(spaceId);
    if (!s) return;
    const next = [0, 1, 2, 3].map((j) => (j === slot ? cover : (s.greetingCovers?.[j] ?? '')));
    await db.spaces.update(spaceId, { greetingCovers: next.some(Boolean) ? next : undefined, updatedAt: now() });
  });
}

export async function deleteSpace(id: Id): Promise<void> {
  const t = now();
  await db.transaction('rw', [db.spaces, db.objects], async () => {
    await db.spaces.update(id, { deletedAt: t, updatedAt: t });
    const objs = await db.objects.where('spaceId').equals(id).toArray();
    await db.objects.bulkPut(objs.map((o) => tombstone(o, t)));
  });
}

// ---------------------------------------------------------------- objects

export async function createObject(
  spaceId: Id,
  typeIdValue: Id,
  init: Partial<EyesObject> = {},
  /** The template to start from: its id, null for a blank object, or the type's default when left out. */
  templateChoice?: Id | null,
  /** Changes to it before it is saved, once the template is in. */
  edit?: (o: EyesObject) => void,
): Promise<EyesObject> {
  const type = await db.types.get(typeIdValue);
  if (!type) throw new Error(`Unknown type ${typeIdValue}`);
  const obj: EyesObject = {
    ...blankObject(spaceId, type),
    ...init,
    device: await getDeviceId(),
  };
  let template: EyesObject | undefined;
  if (!init.blocks && !init.isTemplate && templateChoice !== null) {
    const chosen = templateChoice ? await db.objects.get(templateChoice) : undefined;
    template = chosen?.isTemplate && !chosen.deletedAt && chosen.typeId === type.id ? chosen : await defaultTemplate(type.id);
  }
  if (template) {
    // Each block remembers the template block it came from (template sync).
    obj.blocks = template.blocks.map((b) => tagCopy(b));
    obj.relations = { ...template.relations, ...obj.relations };
    obj.icon = obj.icon || template.icon;
    obj.cover = obj.cover || template.cover;
    obj.templateId = template.id;
  }
  edit?.(obj);
  obj.links = computeLinks(obj, await relationMap(spaceId));
  await db.objects.add(obj);
  return obj;
}

/**
 * Start an empty object from a template after it was made (the template bar at
 * the top of a new page): its blocks, properties, icon and cover, and its type
 * (a template of another type changes the object's type). The object stays
 * linked to the template, so template sync reaches it.
 */
export async function applyTemplate(objId: Id, templateIdValue: Id): Promise<void> {
  const [o, tpl] = await Promise.all([db.objects.get(objId), db.objects.get(templateIdValue)]);
  if (!o || !tpl?.isTemplate || tpl.deletedAt) return;
  const { __defaultTemplate: _d, ...rels } = tpl.relations;
  await updateObject(o.id, {
    typeId: tpl.typeId,
    blocks: tpl.blocks.map((b) => tagCopy(b)),
    relations: { ...rels, ...o.relations },
    icon: o.icon || tpl.icon,
    cover: o.cover || tpl.cover,
    featuredKeys: o.typeId === tpl.typeId ? o.featuredKeys : tpl.featuredKeys.length ? [...tpl.featuredKeys] : o.featuredKeys,
    templateId: tpl.id,
  });
}

/** A copy of a template block (with new ids) that remembers where it came from. */
function tagCopy(b: Block): Block {
  return {
    ...b,
    id: newId('b'),
    tpl: b.id,
    ...(b.columns ? { columns: b.columns.map((c) => c.map(tagCopy)) } : {}),
  };
}

async function defaultTemplate(typeIdValue: Id): Promise<EyesObject | undefined> {
  const tpls = await db.objects.where('typeId').equals(typeIdValue).toArray();
  return tpls.find((t) => t.isTemplate && !t.deletedAt && t.relations.__defaultTemplate === true);
}

/** `change`: what to set, or worked out from the object as it is when it is written. */
export async function updateObject(id: Id, change: Partial<EyesObject> | ((cur: EyesObject) => Partial<EyesObject> | null)): Promise<void> {
  const arrived = typeof change === 'function' ? undefined : onItsWay(id, change);
  try {
    await writeObject(id, change, arrived);
  } finally {
    arrived?.();
  }
}

/** The last words typed before the app went away, if they did not get into their pages (see ./unwritten). */
export async function restoreUnwritten(): Promise<void> {
  for (const [id, notes] of takeUnwritten()) await updateObject(id, (cur) => missing(cur, notes));
}

async function writeObject(id: Id, change: Parameters<typeof updateObject>[1], arrived?: () => void): Promise<void> {
  const dev = await getDeviceId();
  // Read and write in one transaction: two updates of one object at once (an edit and
  // the 編輯紀錄 count on the home page) must not overwrite each other.
  const done = await db.transaction('rw', [db.objects, db.relations], async () => {
    const cur = await db.objects.get(id);
    if (!cur) return null;
    const patch = typeof change === 'function' ? change(cur) : change;
    if (!patch) return null;
    const t = now();
    const next: EyesObject = { ...cur, ...patch, updatedAt: t, device: dev };
    next.clock = stampChanges(cur, next, t);
    if (patch.blocks || patch.relations || patch.items || 'mapPoints' in patch) next.links = computeLinks(next, await relationMap(cur.spaceId));
    await db.objects.put(next);
    return { cur, next, patch };
  });
  arrived?.();
  if (!done) return;
  const { cur, next, patch } = done;
  // 版本記錄: the page as it was before this edit (at most every 10 minutes).
  const onMap = 'mapRows' in patch || 'mapPoints' in patch || 'mapNotes' in patch || 'mapSize' in patch;
  if (!cur.isHome && (patch.blocks || patch.name !== undefined || patch.icon !== undefined || patch.relations || onMap) && versionSig(cur) !== versionSig(next)) {
    await saveVersion(cur, 'edit').catch(() => false);
  }
  if (!cur.isHome && (patch.blocks || onMap || (patch.name !== undefined && patch.name !== cur.name))) {
    noteActivity(cur, patch.blocks ? Math.max(0, textLength(patch.blocks) - textLength(cur.blocks)) : 0);
  }
  if (cur.isTemplate && next.isTemplate && next.syncTemplate !== false && (patch.blocks || patch.relations || patch.extraRelationKeys || patch.featuredKeys || 'icon' in patch || 'cover' in patch)) {
    await syncFromTemplate(cur, next);
  }
}

/** Objects made from a template (and not themselves templates). */
export async function objectsFromTemplate(tpl: EyesObject): Promise<EyesObject[]> {
  // Whatever their type now (a type changed after the object was made from the template).
  return (await db.objects.where('spaceId').equals(tpl.spaceId).toArray()).filter((o) => o.templateId === tpl.id && !o.isTemplate && !o.deletedAt);
}

/**
 * One-time repair (once per space): copies of template blocks that template sync
 * made by mistake (see lib/templateCleanup) are taken out of the pages made from
 * the template. Each page changed is kept in 版本記錄 first. Returns the pages
 * changed and the blocks taken out.
 */
export async function cleanTemplateCopies(spaceId: Id): Promise<{ pages: number; blocks: number }> {
  const key = `templateCleanup.v1:${spaceId}`;
  if (await getMeta<boolean>(key, false)) return { pages: 0, blocks: 0 };
  const all = (await db.objects.where('spaceId').equals(spaceId).toArray()).filter((o) => !o.deletedAt);
  const templates = new Map(all.filter((o) => o.isTemplate).map((o) => [o.id, o]));
  const t = now();
  const dev = await getDeviceId();
  const rels = await relationMap(spaceId);
  const out: EyesObject[] = [];
  let blocks = 0;
  for (const o of all) {
    const tpl = o.templateId ? templates.get(o.templateId) : undefined;
    if (!tpl || o.isTemplate) continue;
    const r = removeTemplateCopies(o.blocks, tpl.blocks);
    if (!r.removed) continue;
    await saveVersion(o, 'repair').catch(() => false);
    const next: EyesObject = { ...o, blocks: r.blocks, updatedAt: t, device: dev };
    next.clock = stampChanges(o, next, t);
    next.links = computeLinks(next, rels);
    out.push(next);
    blocks += r.removed;
  }
  if (out.length) await db.objects.bulkPut(out);
  await setMeta(key, true);
  return { pages: out.length, blocks };
}

/**
 * Objects that came from a template without knowing it (imported before the
 * import matched them by their blocks) learn it now: once per space.
 */
export async function relinkTemplates(spaceId: Id): Promise<number> {
  const key = `relinkTemplates.v1:${spaceId}`;
  if (await getMeta<boolean>(key, false)) return 0;
  const all = (await db.objects.where('spaceId').equals(spaceId).toArray()).filter((o) => !o.deletedAt);
  const templates = all.filter((o) => o.isTemplate);
  const t = now();
  const dev = await getDeviceId();
  const rels = await relationMap(spaceId);
  const out: EyesObject[] = [];
  for (const o of all) {
    if (o.isTemplate || o.isHome || (o.templateId && all.some((x) => x.id === o.templateId))) continue;
    const tpl = templateByBlocks(o, templates);
    if (!tpl) continue;
    const next: EyesObject = { ...o, templateId: tpl.id, blocks: markTemplateBlocks(o.blocks, tpl.blocks), updatedAt: t, device: dev };
    next.clock = stampChanges(o, next, t);
    next.links = computeLinks(next, rels);
    out.push(next);
  }
  if (out.length) await db.objects.bulkPut(out);
  await setMeta(key, true);
  return out.length;
}

/**
 * Template sync: what changed in a template (from `before` to `after`) is copied to
 * the objects made from it, wherever they still hold what the template had before.
 * What an object changed (filled in, edited, removed) stays as it is.
 */
export async function syncFromTemplate(before: EyesObject, after: EyesObject): Promise<number> {
  if (!(await objectsFromTemplate(after)).length) return 0;
  const t = now();
  const dev = await getDeviceId();
  const out: EyesObject[] = [];
  const was: EyesObject[] = [];
  // Read and written in one transaction: two changes of the template right after one
  // another (or an edit of the page meanwhile) must not overwrite each other.
  await db.transaction('rw', [db.objects, db.relations], async () => {
    const targets = await objectsFromTemplate(after);
    const rels = await relationMap(after.spaceId);
    for (const o of targets) {
      const next: EyesObject = {
        ...o,
        blocks: syncBlocks(o.blocks, before.blocks, after.blocks),
      };
      const relations = { ...o.relations };
      for (const k of new Set([...Object.keys(before.relations), ...Object.keys(after.relations)])) {
        if (k.startsWith('__')) continue;
        if (!same(before.relations[k], after.relations[k]) && same(o.relations[k], before.relations[k])) {
          if (after.relations[k] === undefined) delete relations[k];
          else relations[k] = after.relations[k];
        }
      }
      next.relations = relations;
      // Properties added to (or taken off) the template itself, and those shown under the title.
      const addKeys = after.extraRelationKeys.filter((k) => !before.extraRelationKeys.includes(k));
      const dropKeys = before.extraRelationKeys.filter((k) => !after.extraRelationKeys.includes(k));
      if (addKeys.length || dropKeys.length)
        next.extraRelationKeys = [...new Set([...o.extraRelationKeys.filter((k) => !dropKeys.includes(k)), ...addKeys])];
      if (!same(before.featuredKeys, after.featuredKeys) && same(o.featuredKeys, before.featuredKeys)) next.featuredKeys = after.featuredKeys;
      if (before.icon !== after.icon && o.icon === before.icon) next.icon = after.icon;
      if (before.cover !== after.cover && o.cover === before.cover) next.cover = after.cover;
      if (
        same(next.blocks, o.blocks) &&
        same(next.relations, o.relations) &&
        same(next.extraRelationKeys, o.extraRelationKeys) &&
        same(next.featuredKeys, o.featuredKeys) &&
        next.icon === o.icon &&
        next.cover === o.cover
      )
        continue;
      next.updatedAt = t;
      next.device = dev;
      next.clock = stampChanges(o, next, t);
      next.links = computeLinks(next, rels);
      out.push(next);
      was.push(o);
    }
    if (out.length) await db.objects.bulkPut(out);
  });
  // 版本記錄: the pages as they were before the template changed them (at most every 10 minutes).
  for (const o of was) await saveVersion(o, 'template').catch(() => false);
  return out.length;
}

const TEXT_TYPES = new Set(['text', 'h1', 'h2', 'h3', 'quote', 'callout', 'bullet', 'numbered', 'todo', 'toggle', 'code']);
const same = (a: unknown, b: unknown) => stable(a ?? null) === stable(b ?? null);
const content = (b: Block) => stable({ ...b, id: undefined, tpl: undefined });

/**
 * A template line the object filled in: 「削韌值：」 became 「削韌值：120」. When the
 * template changes its own part (「削韌值（%）：」), that part changes in the object
 * and what the object added stays: 「削韌值（%）：120」. Lines the object rewrote stay.
 */
function mergeFilled(b: Block, was: Block, now_: Block): Block {
  if (b.type !== was.type || was.text === now_.text || !was.text) {
    // Only the block's style changed in the template: follow it where the object kept the old one.
    if (b.type === was.type && was.text === now_.text) {
      const style: Partial<Block> = {};
      for (const k of ['type', 'color', 'bg', 'align', 'checked'] as const) if (b[k] === was[k] && was[k] !== now_[k]) Object.assign(style, { [k]: now_[k] });
      return Object.keys(style).length ? { ...b, ...style } : b;
    }
    return b;
  }
  let text: string | null = null;
  if (b.text.startsWith(was.text)) text = now_.text + b.text.slice(was.text.length);
  else if (b.text.endsWith(was.text)) text = b.text.slice(0, b.text.length - was.text.length) + now_.text;
  if (text === null) return b;
  return { ...b, text, ...(b.type === was.type && was.type !== now_.type ? { type: now_.type } : {}) };
}

/** An object's blocks after its template changed from `oldT` to `newT` (see syncFromTemplate). */
export function syncBlocks(blocks: Block[], oldT: Block[], newT: Block[]): Block[] {
  const oldById = new Map(oldT.map((b) => [b.id, b]));
  const newById = new Map(newT.map((b) => [b.id, b]));
  // Every block of the template, columns included: a block that moved into or out of
  // columns is still the same block (the object keeps its own where it is: no copy).
  const oldAll = new Set(allBlockIds(oldT));
  const newAll = new Set(allBlockIds(newT));
  // Template lines the object has under other ids (made before blocks remembered their
  // template block, or copied by hand): matched in order, by type and by text (the same,
  // or the template's text followed by what the object filled in).
  let list = blocks;
  const tagged = new Set(list.map((b) => b.tpl).filter(Boolean));
  const plain = (b: Block) => withoutLaterMarks(b.text).trim();
  let from = 0;
  list = [...list];
  for (const t of oldT) {
    if (tagged.has(t.id)) {
      const at = list.findIndex((b) => b.tpl === t.id);
      if (at >= from) from = at + 1;
      continue;
    }
    const c = content(t);
    const tt = plain(t);
    // An empty line could be any of the object's empty lines: leave those alone.
    if (!tt && TEXT_TYPES.has(t.type)) continue;
    const at = list.findIndex((b, i) => i >= from && !b.tpl && (content(b) === c || (tt && b.type === t.type && plain(b).startsWith(tt))));
    if (at < 0) continue;
    list[at] = { ...list[at], tpl: t.id };
    tagged.add(t.id);
    from = at + 1;
  }
  const out: Block[] = [];
  for (const b of list) {
    const was = b.tpl ? oldById.get(b.tpl) : undefined;
    if (!b.tpl || !was) {
      out.push(b);
      continue;
    }
    const now_ = newById.get(b.tpl);
    const untouched = content(b) === content(was);
    if (!now_) {
      // Moved inside columns in the template: the object's block stays where it is.
      if (newAll.has(b.tpl)) out.push(b);
      else if (!untouched) out.push(b); // removed from the template: goes unless the object changed it
      continue;
    }
    if (untouched) {
      out.push(content(was) !== content(now_) ? { ...now_, id: b.id, tpl: b.tpl } : b);
      continue;
    }
    out.push(mergeFilled(b, was, now_));
  }
  // Blocks added to the template go just before the copy of the template block after
  // them (so after what the object wrote in the section above), else at the end.
  const have = new Set(allBlocks(out).map((b) => b.tpl).filter(Boolean));
  newT.forEach((nb, i) => {
    if (oldAll.has(nb.id) || have.has(nb.id)) return; // moved, or already there
    // Columns made of blocks the template already had (a rearrangement): only what is new in them comes.
    const parts = nb.columns ? nb.columns.flat().filter((x) => !oldAll.has(x.id) && !have.has(x.id)) : null;
    if (parts && parts.length !== nb.columns!.flat().length) {
      let next = -1;
      for (let j = i + 1; j < newT.length && next < 0; j++) next = out.findIndex((b) => b.tpl === newT[j].id);
      out.splice(next >= 0 ? next : out.length, 0, ...parts.map((x) => ({ ...tagCopy(x), tpl: x.id })));
      return;
    }
    const copy: Block = { ...tagCopy(nb), tpl: nb.id };
    let next = -1;
    for (let j = i + 1; j < newT.length && next < 0; j++) next = out.findIndex((b) => b.tpl === newT[j].id);
    if (next >= 0) out.splice(next, 0, copy);
    else out.push(copy);
  });
  return out;
}

export async function setBlocks(id: Id, blocks: Block[]): Promise<void> {
  await updateObject(id, { blocks });
}

export async function setRelationValue(id: Id, key: string, value: RelationValue): Promise<void> {
  if (key === 'name' || key === 'description') {
    await updateObject(id, { [key]: String(value ?? '') });
    return;
  }
  // From the page as it is when this is written: two properties set at once are both kept.
  let did = false;
  await updateObject(id, (cur) => {
    did = key === 'done' && value === true && !isDone(cur);
    if (key === 'done') return { relations: doneChange(cur.relations, value) };
    return (cur.relations[key] ?? null) === value ? null : { relations: { ...cur.relations, [key]: value } };
  });
  // A task was ticked (PetCues.tsx).
  if (did && typeof window !== 'undefined') window.dispatchEvent(new Event('eyes:did'));
}

export async function touchOpened(id: Id): Promise<void> {
  // Opening does not count as a modification.
  await db.objects.update(id, { lastOpenedAt: now() });
}

export async function setArchived(ids: Id[], isArchived: boolean): Promise<void> {
  for (const id of ids) await updateObject(id, { isArchived });
}

function tombstone(o: EyesObject, t: number): EyesObject {
  return {
    ...o,
    name: '',
    description: '',
    blocks: [],
    relations: {},
    links: [],
    items: o.items ? [] : undefined,
    mapSize: undefined,
    mapRows: undefined,
    mapPoints: undefined,
    mapNotes: undefined,
    deletedAt: t,
    updatedAt: t,
  };
}

/** Permanent delete keeps a tombstone so a merge from another device will not resurrect it. */
export async function deleteForever(ids: Id[]): Promise<void> {
  const t = now();
  await db.transaction('rw', db.objects, async () => {
    for (const id of ids) {
      const o = await db.objects.get(id);
      if (o) await db.objects.put(tombstone(o, t));
    }
  });
}

export async function duplicateObject(id: Id, name?: string): Promise<EyesObject | undefined> {
  const cur = await db.objects.get(id);
  if (!cur) return;
  const t = now();
  const copy: EyesObject = {
    ...structuredClone(cur),
    id: newId('obj'),
    name: name ?? (cur.name ? tx('{0} 副本', cur.name) : ''),
    blocks: cur.blocks.map((b) => ({ ...b, id: newId('b') })),
    views: cur.views?.map((v) => ({ ...v, id: newId('view') })),
    relations: Object.fromEntries(Object.entries(structuredClone(cur.relations)).filter(([k]) => !isDidKey(k))),
    isFavorite: false,
    createdAt: t,
    updatedAt: t,
    lastOpenedAt: t,
  };
  if (copy.views) copy.activeViewId = copy.views[0]?.id;
  // (Doors from a map to itself stay in the copy.)
  for (const p of Object.values(copy.mapPoints ?? {})) if (p.to?.map === id) p.to.map = copy.id;
  await db.objects.add(copy);
  return copy;
}

export async function changeType(id: Id, typeIdValue: Id): Promise<void> {
  const [obj, type] = await Promise.all([db.objects.get(id), db.types.get(typeIdValue)]);
  if (!obj || !type) return;
  const patch: Partial<EyesObject> = { typeId: typeIdValue };
  if (type.layout === 'set' && !obj.views) {
    patch.setOf = [];
    patch.views = [defaultView('grid')];
    patch.activeViewId = patch.views[0].id;
  }
  if (type.layout === 'collection' && !obj.items) {
    patch.items = [];
    patch.views = obj.views ?? [defaultView('list')];
    patch.activeViewId = patch.views[0].id;
  }
  if (type.layout === 'map' && !obj.mapSize) Object.assign(patch, mapFields(emptyMap()));
  await updateObject(id, patch);
}

export async function addToCollection(collectionId: Id, objectIds: Id[]): Promise<void> {
  const c = await db.objects.get(collectionId);
  if (!c) return;
  const items = [...(c.items ?? [])];
  for (const id of objectIds) if (!items.includes(id)) items.push(id);
  await updateObject(collectionId, { items });
}

export async function removeFromCollection(collectionId: Id, objectIds: Id[]): Promise<void> {
  const c = await db.objects.get(collectionId);
  if (!c) return;
  await updateObject(collectionId, { items: (c.items ?? []).filter((id) => !objectIds.includes(id)) });
}

export async function setAsDefaultTemplate(templateId: Id): Promise<void> {
  const tpl = await db.objects.get(templateId);
  if (!tpl) return;
  const siblings = await db.objects.where('typeId').equals(tpl.typeId).toArray();
  for (const s of siblings) {
    if (!s.isTemplate) continue;
    const isDefault = s.id === templateId;
    if (Boolean(s.relations.__defaultTemplate) !== isDefault)
      await updateObject(s.id, { relations: { ...s.relations, __defaultTemplate: isDefault } });
  }
}

// ---------------------------------------------------------------- views

export async function updateView(objId: Id, viewId: Id, patch: Partial<View>): Promise<void> {
  const o = await db.objects.get(objId);
  if (!o?.views) return;
  await updateObject(objId, { views: o.views.map((v) => (v.id === viewId ? { ...v, ...patch } : v)) });
}

export async function addView(objId: Id, type: View['type']): Promise<void> {
  const o = await db.objects.get(objId);
  if (!o) return;
  const first = o.views?.[0];
  const v = defaultView(type, first?.columns ?? ['type', 'updatedAt']);
  if (type === 'kanban') v.groupBy = first?.groupBy ?? 'status';
  await updateObject(objId, { views: [...(o.views ?? []), v], activeViewId: v.id });
}

/** Put a set's views in this order (ids it does not know are ignored; views missing from it keep their place at the end). */
export async function reorderViews(objId: Id, ids: Id[]): Promise<void> {
  const o = await db.objects.get(objId);
  if (!o?.views) return;
  await updateObject(objId, { views: orderViews(o.views, ids) });
}

export function orderViews<V extends { id: Id }>(views: V[], ids: Id[]): V[] {
  const byId = new Map(views.map((v) => [v.id, v]));
  const first = ids.map((id) => byId.get(id)).filter((v): v is V => !!v);
  return [...first, ...views.filter((v) => !ids.includes(v.id))];
}

export async function removeView(objId: Id, viewId: Id): Promise<void> {
  const o = await db.objects.get(objId);
  if (!o?.views || o.views.length <= 1) return;
  const views = o.views.filter((v) => v.id !== viewId);
  await updateObject(objId, { views, activeViewId: o.activeViewId === viewId ? views[0].id : o.activeViewId });
}

// ---------------------------------------------------------------- types & relations

export async function createType(spaceId: Id, init: Partial<ObjectType>): Promise<ObjectType> {
  const t = now();
  const type: ObjectType = {
    id: `${spaceId}:type:${newId()}`,
    spaceId,
    name: init.name || tx('新類型'),
    pluralName: init.pluralName || init.name || tx('新類型'),
    icon: init.icon || '🔷',
    layout: init.layout || 'basic',
    relationKeys: init.relationKeys ?? ['tag'],
    createdAt: t,
    updatedAt: t,
  };
  await db.types.add(type);
  return type;
}

export async function updateType(id: Id, patch: Partial<ObjectType>): Promise<void> {
  await db.types.update(id, { ...patch, updatedAt: now() });
}

export async function deleteType(id: Id): Promise<void> {
  const type = await db.types.get(id);
  if (!type || type.system) return;
  const t = now();
  await db.types.update(id, { deletedAt: t, updatedAt: t });
}

export async function createRelation(spaceId: Id, name: string, format: RelationFormat): Promise<Relation> {
  const t = now();
  const existing = await relationMap(spaceId);
  let key = name
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/^_|_$/g, '');
  if (!key || existing.has(key)) key = `${key || 'rel'}_${newId().slice(-5)}`;
  const rel: Relation = {
    id: relId(spaceId, key),
    spaceId,
    key,
    name: name.trim() || tx('新屬性'),
    format,
    options: [],
    createdAt: t,
    updatedAt: t,
  };
  await db.relations.put(rel);
  return rel;
}

export async function updateRelation(id: Id, patch: Partial<Relation>): Promise<void> {
  await db.relations.update(id, { ...patch, updatedAt: now() });
}

/**
 * A copy of a property: its format, options and range under a name of its own, with nothing
 * filled in. It goes right after the original where that is: on the type, or on the page alone.
 */
export async function duplicateRelation(id: Id, on: { typeId?: Id; objId?: Id } = {}): Promise<Relation | null> {
  const rel = await db.relations.get(id);
  if (!rel || rel.readonly) return null;
  const names = new Set([...(await relationMap(rel.spaceId)).values()].map((r) => r.name));
  const first = tx('{0} 副本', rel.name);
  let name = first;
  for (let n = 2; names.has(name); n++) name = `${first} ${n}`;
  // (Not a key made from the name: a deleted copy may have had it, and its values are still in the pages.)
  const key = `${rel.key}_${newId().slice(-8)}`;
  const t = now();
  const copy: Relation = { ...rel, id: relId(rel.spaceId, key), key, name, options: rel.options.map((o) => ({ ...o, id: newId('opt') })), createdAt: t, updatedAt: t };
  delete copy.system;
  await db.relations.put(copy);
  const after = (keys: string[]) => keys.flatMap((k) => (k === rel.key ? [k, key] : [k]));
  const type = on.typeId ? await db.types.get(on.typeId) : undefined;
  if (type?.relationKeys.includes(rel.key)) await updateType(type.id, { relationKeys: after(type.relationKeys) });
  else if (on.objId) await updateObject(on.objId, (o) => ({ extraRelationKeys: o.extraRelationKeys.includes(rel.key) ? after(o.extraRelationKeys) : [...o.extraRelationKeys, key] }));
  return copy;
}

export async function deleteRelation(id: Id): Promise<void> {
  const rel = await db.relations.get(id);
  if (!rel || rel.system) return;
  const t = now();
  await db.relations.update(id, { deletedAt: t, updatedAt: t });
}

export async function addOption(relationId: Id, label: string, color?: OptionColor): Promise<SelectOption> {
  const rel = await db.relations.get(relationId);
  if (!rel) throw new Error('relation missing');
  const opt: SelectOption = {
    id: newId('opt'),
    label,
    color: color ?? OPTION_COLORS[(rel.options.length + 1) % OPTION_COLORS.length],
  };
  await updateRelation(relationId, { options: [...rel.options, opt] });
  return opt;
}

/** Add a relation to one object (not to its whole type). */
export async function addRelationToObject(objId: Id, key: string): Promise<void> {
  const o = await db.objects.get(objId);
  if (!o || o.extraRelationKeys.includes(key)) return;
  await updateObject(objId, { extraRelationKeys: [...o.extraRelationKeys, key] });
}

export async function removeRelationFromObject(objId: Id, key: string): Promise<void> {
  const o = await db.objects.get(objId);
  if (!o) return;
  const relations = { ...o.relations };
  delete relations[key];
  await updateObject(objId, {
    extraRelationKeys: o.extraRelationKeys.filter((k) => k !== key),
    featuredKeys: o.featuredKeys.filter((k) => k !== key),
    relations,
  });
}

// ---------------------------------------------------------------- widgets

export async function addWidget(spaceId: Id, kind: Widget['kind'], targetId?: Id): Promise<void> {
  const list = await db.widgets.where('spaceId').equals(spaceId).toArray();
  const order = Math.max(-1, ...list.filter((w) => !w.deletedAt).map((w) => w.order)) + 1;
  await db.widgets.add({
    id: newId('w'),
    spaceId,
    kind,
    targetId,
    layout: kind === 'object' ? 'tree' : 'list',
    limit: 6,
    order,
    updatedAt: now(),
  });
}

export async function updateWidget(id: Id, patch: Partial<Widget>): Promise<void> {
  await db.widgets.update(id, { ...patch, updatedAt: now() });
}

export async function removeWidget(id: Id): Promise<void> {
  const t = now();
  await db.widgets.update(id, { deletedAt: t, updatedAt: t });
}

export async function moveWidget(spaceId: Id, id: Id, dir: -1 | 1): Promise<void> {
  const list = (await db.widgets.where('spaceId').equals(spaceId).toArray())
    .filter((w) => !w.deletedAt)
    .sort((a, b) => a.order - b.order);
  const i = list.findIndex((w) => w.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  const t = now();
  await db.widgets.bulkPut(list.map((w, order) => ({ ...w, order, updatedAt: t })));
}

// ---------------------------------------------------------------- files

/** Store a file (an image, an attachment…) and return its id. */
export async function addFile(spaceId: Id, name: string, mime: string, data: ArrayBuffer): Promise<Id> {
  const t = now();
  const id = newId('file');
  await db.files.put({ id, spaceId, name, mime, size: data.byteLength, data, createdAt: t, updatedAt: t });
  return id;
}

// ---------------------------------------------------------------- home page

/** The space's home page: an object of its own, edited like a page, listed nowhere else. */
export const homeIdOf = (spaceId: Id) => `${spaceId}:home`;

export async function ensureHome(spaceId: Id): Promise<EyesObject> {
  const id = homeIdOf(spaceId);
  const dev = await getDeviceId();
  // In one transaction: the home page and a pin to it may both make it at once.
  return db.transaction('rw', db.objects, async () => {
    const cur = await db.objects.get(id);
    if (cur && !cur.deletedAt) return cur;
    const home: EyesObject = {
      ...blankObject(spaceId, {
        id: `${spaceId}:type:page`,
        layout: 'basic',
      } as ObjectType),
      id,
      name: tx('首頁'),
      isHome: true,
      relations: { __editTodosBlock: true, __sharedBlock: true, __tasksBlock: true },
      // Fixed dates: two devices that each make the home page make the same one.
      createdAt: 0,
      updatedAt: 0,
      lastOpenedAt: 0,
      blocks: [
        { id: `${id}:editTodos`, type: 'editTodos', text: '' },
        { id: `${id}:tasks`, type: 'tasks', text: '' },
        { id: `${id}:shared`, type: 'shared', text: '' },
        { id: `${id}:fav`, type: 'favorites', text: '', limit: 8 },
        { id: `${id}:recent`, type: 'recent', text: '', limit: 8 },
        { id: `${id}:activity`, type: 'activity', text: '' },
      ],
      device: dev,
    };
    await db.objects.put(home);
    return home;
  });
}

/**
 * 繼續編輯... used to be fixed at the top of the home page; it is now one of its
 * blocks, so it can be moved. Puts it first once (not when it had been taken
 * off), with the same id on every device.
 */
export async function moveEditTodosIntoHome(homeId: Id): Promise<void> {
  await updateObject(homeId, (home) => {
    if (home.relations.__editTodosBlock) return null;
    const hidden = Array.isArray(home.relations.__homeHidden) ? (home.relations.__homeHidden as string[]) : [];
    const has = home.blocks.some((b) => b.type === 'editTodos');
    const blocks = has || hidden.includes('editTodos') ? home.blocks : [{ id: `${homeId}:editTodos`, type: 'editTodos' as const, text: '' }, ...home.blocks];
    return { blocks, relations: { ...home.relations, __editTodosBlock: true, __homeHidden: hidden.filter((x) => x !== 'editTodos') } };
  });
}

/** 已分享項目 joins home pages made before it, once: under 繼續編輯 (first without it), with the same id on every device. */
export async function addSharedToHome(homeId: Id): Promise<void> {
  await updateObject(homeId, (home) => {
    if (home.relations.__sharedBlock) return null;
    const blocks = [...home.blocks];
    if (!blocks.some((b) => b.type === 'shared')) blocks.splice(blocks.findIndex((b) => b.type === 'editTodos') + 1, 0, { id: `${homeId}:shared`, type: 'shared', text: '' });
    return { blocks, relations: { ...home.relations, __sharedBlock: true } };
  });
}

/** 任務 joins home pages made before it, once: under 繼續編輯 (first without it), with the same id on every device. */
export async function addTasksToHome(homeId: Id): Promise<void> {
  await updateObject(homeId, (home) => {
    if (home.relations.__tasksBlock) return null;
    const blocks = [...home.blocks];
    if (!blocks.some((b) => b.type === 'tasks')) blocks.splice(blocks.findIndex((b) => b.type === 'editTodos') + 1, 0, { id: `${homeId}:tasks`, type: 'tasks', text: '' });
    return { blocks, relations: { ...home.relations, __tasksBlock: true } };
  });
}

/** Copy a block to the end of the home page (an inline set keeps showing the same set). */
export async function pinToHome(spaceId: Id, block: Block): Promise<void> {
  const home = await ensureHome(spaceId);
  const copy = structuredClone(block);
  const fresh = (b: Block): Block => ({
    ...b,
    id: newId('b'),
    tpl: undefined,
    ...(b.columns ? { columns: b.columns.map((c) => c.map(fresh)) } : {}),
  });
  await updateObject(home.id, (cur) => ({ blocks: [...cur.blocks, fresh(copy)] }));
}

// ---------------------------------------------------------------- 編輯紀錄

/** Today's edits on this device, waiting to be written to the home page (every 20 s). */
const pending = new Map<string, { spaceId: Id; day: string; objects: Set<Id>; chars: number; each: Map<Id, number> }>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function noteActivity(obj: EyesObject, chars: number): void {
  const day = dayKey(Date.now());
  const key = `${obj.spaceId}|${day}`;
  const p = pending.get(key) ?? { spaceId: obj.spaceId, day, objects: new Set<Id>(), chars: 0, each: new Map<Id, number>() };
  p.objects.delete(obj.id); // the last edited last
  p.objects.add(obj.id);
  p.chars += chars;
  if (chars) p.each.set(obj.id, (p.each.get(obj.id) ?? 0) + chars);
  pending.set(key, p);
  if (!flushTimer) flushTimer = setTimeout(() => void flushActivity(), 20_000);
}

/** Write the waiting counts (also when the app goes to the background). */
export async function flushActivity(): Promise<void> {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = null;
  const batch = [...pending.values()];
  pending.clear();
  const dev = await getDeviceId();
  for (const p of batch) {
    // Which items were already counted today on this device (kept on the device).
    const seenKey = `act.seen.${p.spaceId}.${p.day}`;
    const seen = new Set(await getMeta<string[]>(seenKey, []));
    const fresh = [...p.objects].filter((id) => !seen.has(id));
    p.objects.forEach((id) => {
      seen.delete(id);
      seen.add(id);
    });
    await setMeta(seenKey, [...seen]);
    const home = await ensureHome(p.spaceId);
    const k = `__act:${p.day}:${dev}`;
    const [items, chars] = String(home.relations[k] ?? '0,0').split(',').map((x) => Number(x) || 0);
    const relations = { ...home.relations, [k]: `${items + fresh.length},${chars + p.chars}`, [`__acts:${p.day}:${dev}`]: [...seen].join(',') };
    if (p.each.size) {
      const ck = `__actc:${p.day}:${dev}`;
      const each = readChars(home.relations[ck]);
      p.each.forEach((n, id) => each.set(id, (each.get(id) ?? 0) + n));
      relations[ck] = [...each].map(([id, n]) => `${id}=${n}`).join(',');
    }
    await updateObject(home.id, { relations });
  }
}

/**
 * Write down the edits still waiting, and which pages were edited on the days before that
 * was kept on the home page (the device has them).
 */
export async function recordActivity(spaceId: Id): Promise<void> {
  await flushActivity();
  const prefix = `act.seen.${spaceId}.`;
  const kept = await db.meta.where('key').startsWith(prefix).toArray();
  if (!kept.length) return;
  const dev = await getDeviceId();
  const home = await ensureHome(spaceId);
  const add: Record<string, string> = {};
  for (const m of kept) {
    const key = `__acts:${m.key.slice(prefix.length)}:${dev}`;
    if (home.relations[key] === undefined && Array.isArray(m.value) && m.value.length) add[key] = m.value.join(',');
  }
  if (Object.keys(add).length) await updateObject(home.id, { relations: { ...home.relations, ...add } });
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && pending.size) void flushActivity();
  });
}

// ---------------------------------------------------------------- 純純寫作

/**
 * Pages from a 純純寫作 backup, under the page `parentId`: each book a page linked
 * from it, each volume a page linked from its book, each document a page linked
 * from its volume (or its book), its paragraphs as blocks. Pages keep ids made
 * from 純純寫作's, so importing again updates them instead of adding copies: a
 * document is replaced only when 純純寫作 has a newer version than the page (one
 * edited in EYES since stays), and links already there are not added twice.
 */
export async function importPureWriterBooks(
  parentId: Id,
  books: import('../lib/pureWriter').PwBook[],
  onProgress: (done: number, total: number) => void = () => {},
): Promise<{ added: number; updated: number; kept: number }> {
  const parent = await db.objects.get(parentId);
  if (!parent) throw new Error(tx('找不到要放進去的頁面。'));
  const spaceId = parent.spaceId;
  const pageType = (await db.types.get(typeId(spaceId, 'page'))) ?? (await db.types.get(parent.typeId));
  if (!pageType) throw new Error(tx('找不到「頁面」類型。'));
  const rels = await relationMap(spaceId);
  const dev = await getDeviceId();
  const t = now();
  const stats = { added: 0, updated: 0, kept: 0 };
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const link = (target: Id): Block => ({ id: newId('b'), type: 'link', text: '', targetId: target });
  const out: EyesObject[] = [];
  const existing = new Map<Id, EyesObject>();
  const ids: Id[] = [];
  for (const b of books) {
    ids.push(`pw_${b.id}`);
    for (const it of b.items) {
      if (it.kind === 'doc') ids.push(`pw_${it.doc.id}`);
      else ids.push(`pw_${it.volume.id}`, ...it.volume.docs.map((d) => `pw_${d.id}`));
    }
  }
  for (const o of await db.objects.bulkGet(ids)) if (o && !o.deletedAt) existing.set(o.id, o);
  const total = ids.length + 1;
  let done = 0;
  const tick = () => onProgress(++done, total);

  const page = (id: Id, name: string, blocks: Block[], created: number, updated: number): EyesObject => {
    const o: EyesObject = { ...blankObject(spaceId, pageType, updated), id, name, blocks, createdAt: created, updatedAt: updated, device: dev };
    o.links = computeLinks(o, rels);
    return o;
  };
  /** A book or volume page: its links, keeping what was added to it in EYES. */
  const holder = (id: Id, name: string, description: string, children: Id[], created: number) => {
    const cur = existing.get(id);
    if (cur) {
      const linked = new Set(allBlocks(cur.blocks).flatMap((x) => (x.type === 'link' && x.targetId ? [x.targetId] : [])));
      const add = children.filter((c) => !linked.has(c)).map(link);
      if (!add.length) {
        stats.kept++;
        return;
      }
      const empty = cur.blocks.length === 1 && cur.blocks[0].type === 'text' && !cur.blocks[0].text.trim();
      const next: EyesObject = { ...cur, blocks: [...(empty ? [] : cur.blocks), ...add], updatedAt: t, device: dev };
      next.clock = stampChanges(cur, next, t);
      next.links = computeLinks(next, rels);
      out.push(next);
      stats.updated++;
      return;
    }
    const blocks: Block[] = [
      ...(description ? paragraphsOfText(description).map((p): Block => ({ id: newId('b'), type: 'text', text: esc(p) })) : []),
      ...children.map(link),
    ];
    out.push(page(id, name, blocks.length ? blocks : [{ id: newId('b'), type: 'text', text: '' }], created || t, t));
    stats.added++;
  };
  const doc = (d: import('../lib/pureWriter').PwDoc) => {
    const id = `pw_${d.id}`;
    const cur = existing.get(id);
    const blocks: Block[] = d.paragraphs.length
      ? d.paragraphs.map((p): Block => ({ id: newId('b'), type: 'text', text: esc(p) }))
      : [{ id: newId('b'), type: 'text', text: '' }];
    if (cur) {
      if (d.updated <= cur.updatedAt) {
        stats.kept++;
        return;
      }
      const next: EyesObject = { ...cur, name: d.title, blocks, updatedAt: d.updated, device: dev };
      next.clock = stampChanges(cur, next, d.updated);
      next.links = computeLinks(next, rels);
      out.push(next);
      stats.updated++;
      return;
    }
    out.push(page(id, d.title, blocks, d.created || d.updated || t, d.updated || t));
    stats.added++;
  };

  for (const b of books) {
    holder(
      `pw_${b.id}`,
      b.name,
      b.description,
      b.items.map((it) => `pw_${it.kind === 'doc' ? it.doc.id : it.volume.id}`),
      b.created,
    );
    tick();
    for (const it of b.items) {
      if (it.kind === 'doc') {
        doc(it.doc);
        tick();
        continue;
      }
      const v = it.volume;
      holder(`pw_${v.id}`, v.name, v.description, v.docs.map((d) => `pw_${d.id}`), b.created);
      tick();
      for (const d of v.docs) {
        doc(d);
        tick();
      }
    }
  }
  for (let i = 0; i < out.length; i += 200) await db.objects.bulkPut(out.slice(i, i + 200));
  // The books, linked from the page (those not linked yet).
  const fresh = (await db.objects.get(parentId))!;
  const linked = new Set(allBlocks(fresh.blocks).flatMap((x) => (x.type === 'link' && x.targetId ? [x.targetId] : [])));
  const add = books.map((b) => `pw_${b.id}`).filter((id) => !linked.has(id));
  if (add.length) {
    const empty = fresh.blocks.length === 1 && fresh.blocks[0].type === 'text' && !fresh.blocks[0].text.trim();
    const blocks = empty ? [] : fresh.blocks;
    await updateObject(parentId, { blocks: [...blocks, ...add.map(link)] });
  }
  tick();
  return stats;
}

/**
 * The whole backup under one page, which stands in the sidebar as a tree. Books that are in
 * EYES already are updated where they are: under the page that leads to them, in its space.
 */
export async function importPureWriter(
  spaceId: Id,
  books: import('../lib/pureWriter').PwBook[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ page: EyesObject; added: number; updated: number; kept: number }> {
  const ids = new Set(books.map((b) => `pw_${b.id}`));
  const here = (await db.objects.bulkGet([...ids])).find((o) => o && !o.deletedAt && !o.isArchived);
  const live = (await db.objects.where('spaceId').equals(here?.spaceId ?? spaceId).toArray()).filter((o) => !o.deletedAt && !o.isArchived && !o.isTemplate && !o.isHome);
  const root = live.find((o) => !o.id.startsWith('pw_') && allBlocks(o.blocks).some((b) => b.type === 'link' && b.targetId && ids.has(b.targetId)));
  const page = root ?? (await createObject(spaceId, typeId(spaceId, 'page'), { name: tx('純純寫作'), icon: '✍️' }));
  const stats = await importPureWriterBooks(page.id, books, onProgress);
  const widgets = await db.widgets.where('spaceId').equals(page.spaceId).toArray();
  if (!widgets.some((w) => !w.deletedAt && w.targetId === page.id)) await addWidget(page.spaceId, 'object', page.id);
  return { page, ...stats };
}

function paragraphsOfText(s: string): string[] {
  return s.split(/\r?\n/).filter((l) => l.trim());
}
