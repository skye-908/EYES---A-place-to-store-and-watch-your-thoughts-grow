// Task categories: the options of a 分類 property, made with the first category.
import { newId, now } from '../lib/id';
import { CATEGORY_KEY, didKey, doneChange, isDaily } from '../lib/tasks';
import type { WidgetTick } from '../lib/widget';
import { editSubtasks, tickSubtask, type Subtask, moveSubtask, subtasksOf } from '../lib/subtasks';
import { tx } from '../i18n';
import { db } from './db';
import { updateObject, updateRelation, updateType } from './repo';
import { OPTION_COLORS, type Id, type OptionColor, type SelectOption } from './schema';
import { relId, typeId } from './seed';

/** Only when a category is added: an empty property made on a second device must not replace the first one's. */
async function ensureCategoryRelation(spaceId: Id): Promise<void> {
  const id = relId(spaceId, CATEGORY_KEY);
  const cur = await db.relations.get(id);
  if (cur && !cur.deletedAt) return;
  const t = now();
  await db.relations.put({ id, spaceId, key: CATEGORY_KEY, name: tx('分類'), format: 'select', options: cur?.options ?? [], createdAt: cur?.createdAt ?? t, updatedAt: t });
  const type = await db.types.get(typeId(spaceId, 'task'));
  if (type && !type.relationKeys.includes(CATEGORY_KEY)) await updateType(type.id, { relationKeys: [CATEGORY_KEY, ...type.relationKeys] });
}

/** A colour for a new category: the first not used yet. */
export function nextColor(options: SelectOption[]): OptionColor {
  const from = (options.length + 5) % OPTION_COLORS.length;
  const order = [...OPTION_COLORS.slice(from), ...OPTION_COLORS.slice(0, from)];
  return order.find((c) => !options.some((o) => o.color === c)) ?? order[0];
}

export type CategoryLook = Pick<SelectOption, 'label' | 'color' | 'icon'>;

/** Change the categories as they are now. */
async function editCategories(spaceId: Id, change: (options: SelectOption[]) => SelectOption[]): Promise<void> {
  const id = relId(spaceId, CATEGORY_KEY);
  await db.transaction('rw', db.relations, async () => {
    const rel = await db.relations.get(id);
    if (rel) await updateRelation(id, { options: change(rel.options) });
  });
}
export const updateCategory = (spaceId: Id, id: Id, look: CategoryLook) => editCategories(spaceId, (l) => l.map((o) => (o.id === id ? { ...o, ...look } : o)));
/** Its tasks stay, under 未分類. */
export const removeCategory = (spaceId: Id, id: Id) => editCategories(spaceId, (l) => l.filter((o) => o.id !== id));
export const moveCategory = (spaceId: Id, id: Id, by: -1 | 1) =>
  editCategories(spaceId, (l) => {
    const at = l.findIndex((o) => o.id === id);
    if (at < 0 || !l[at + by]) return l;
    const next = [...l];
    next.splice(at + by, 0, ...next.splice(at, 1));
    return next;
  });

/** The category of this name, made if there is none. */
export async function addCategory(spaceId: Id, look: CategoryLook): Promise<SelectOption> {
  await ensureCategoryRelation(spaceId);
  const id = relId(spaceId, CATEGORY_KEY);
  const options = (await db.relations.get(id))!.options;
  const same = options.find((o) => o.label === look.label);
  if (same) return same;
  const opt: SelectOption = { id: newId('opt'), ...look };
  await updateRelation(id, { options: [...options, opt] });
  return opt;
}

/** Tick a subtask (a 待辦 block of the to-do's page). */
export async function setSubtask(id: Id, blockId: string, done: boolean): Promise<void> {
  const cur = await db.objects.get(id);
  if (cur) await updateObject(id, { blocks: tickSubtask(cur.blocks, blockId, done) });
}

export async function saveSubtasks(id: Id, before: Subtask[], after: Subtask[]): Promise<void> {
  if (JSON.stringify(before) === JSON.stringify(after)) return;
  const cur = await db.objects.get(id);
  if (cur) await updateObject(id, { blocks: editSubtasks(cur.blocks, before, after) });
}

/** A subtask dragged on its task's card: after the first `to` of the others. */
export async function reorderSubtask(id: Id, sub: Id, to: number): Promise<void> {
  await updateObject(id, (cur) => {
    const before = subtasksOf(cur);
    const after = moveSubtask(before, sub, to);
    return after.every((s, i) => s === before[i]) ? null : { blocks: editSubtasks(cur.blocks, before, after) };
  });
}

/** What was ticked in the phone's widget, for the day it was ticked. */
export async function applyTick(t: WidgetTick): Promise<void> {
  const cur = await db.objects.get(t.id);
  if (!cur || cur.deletedAt || isDaily(cur) !== t.daily) return; // gone, or made the other kind since
  if (t.daily) await updateObject(t.id, { relations: { ...cur.relations, [didKey(t.day)]: t.on ? true : null } });
  else if (!!cur.relations.done !== t.on) await updateObject(t.id, { relations: doneChange(cur.relations, t.on, t.at) });
}
