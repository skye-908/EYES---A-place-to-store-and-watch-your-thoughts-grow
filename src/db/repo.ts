import { newId, now } from '../lib/id';
import { computeLinks } from '../lib/query';
import { stampChanges } from '../lib/merge';
import { db, getMeta, setMeta } from './db';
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
import { blankObject, buildSpace, defaultView, relId } from './seed';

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
  return createSpace('我的空間', '🌱', true);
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

export async function updateSpace(id: Id, patch: Partial<Pick<Space, 'name' | 'icon'>>): Promise<void> {
  await db.spaces.update(id, { ...patch, updatedAt: now() });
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
): Promise<EyesObject> {
  const type = await db.types.get(typeIdValue);
  if (!type) throw new Error(`Unknown type ${typeIdValue}`);
  const obj: EyesObject = { ...blankObject(spaceId, type), ...init, device: await getDeviceId() };
  const template = !init.blocks ? await defaultTemplate(type.id) : undefined;
  if (template) {
    obj.blocks = template.blocks.map((b) => ({ ...b, id: newId('b') }));
    obj.relations = { ...template.relations, ...obj.relations };
    obj.icon = obj.icon || template.icon;
    obj.cover = obj.cover || template.cover;
    obj.templateId = template.id;
  }
  obj.links = computeLinks(obj, await relationMap(spaceId));
  await db.objects.add(obj);
  return obj;
}

async function defaultTemplate(typeIdValue: Id): Promise<EyesObject | undefined> {
  const tpls = await db.objects.where('typeId').equals(typeIdValue).toArray();
  return tpls.find((t) => t.isTemplate && !t.deletedAt && t.relations.__defaultTemplate === true);
}

export async function updateObject(id: Id, patch: Partial<EyesObject>): Promise<void> {
  const cur = await db.objects.get(id);
  if (!cur) return;
  const t = now();
  const next: EyesObject = { ...cur, ...patch, updatedAt: t, device: await getDeviceId() };
  next.clock = stampChanges(cur, next, t);
  if (patch.blocks || patch.relations || patch.items) next.links = computeLinks(next, await relationMap(cur.spaceId));
  await db.objects.put(next);
}

export async function setBlocks(id: Id, blocks: Block[]): Promise<void> {
  await updateObject(id, { blocks });
}

export async function setRelationValue(id: Id, key: string, value: RelationValue): Promise<void> {
  const cur = await db.objects.get(id);
  if (!cur) return;
  if (key === 'name' || key === 'description') {
    await updateObject(id, { [key]: String(value ?? '') });
    return;
  }
  await updateObject(id, { relations: { ...cur.relations, [key]: value } });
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

export async function duplicateObject(id: Id): Promise<EyesObject | undefined> {
  const cur = await db.objects.get(id);
  if (!cur) return;
  const t = now();
  const copy: EyesObject = {
    ...structuredClone(cur),
    id: newId('obj'),
    name: cur.name ? `${cur.name} 副本` : '',
    blocks: cur.blocks.map((b) => ({ ...b, id: newId('b') })),
    views: cur.views?.map((v) => ({ ...v, id: newId('view') })),
    isFavorite: false,
    createdAt: t,
    updatedAt: t,
    lastOpenedAt: t,
  };
  if (copy.views) copy.activeViewId = copy.views[0]?.id;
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
    name: init.name || '新類型',
    pluralName: init.pluralName || init.name || '新類型',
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
    name: name.trim() || '新關聯',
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
