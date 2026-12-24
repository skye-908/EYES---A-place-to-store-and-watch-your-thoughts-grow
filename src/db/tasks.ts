// Task categories: the options of a 分類 property, made with the first category.
import { newId, now } from '../lib/id';
import { CATEGORY_KEY, didKey, doneChange, isDaily } from '../lib/tasks';
import type { WidgetTick } from '../lib/widget';
import { editSubtasks, tickSubtask, type Subtask } from '../lib/subtasks';
import { tx } from '../i18n';
import { db } from './db';
import { updateObject, updateRelation, updateType } from './repo';
import { OPTION_COLORS, type Id, type SelectOption } from './schema';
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

/** The category of this name, made if there is none. */
export async function addCategory(spaceId: Id, label: string): Promise<SelectOption> {
  await ensureCategoryRelation(spaceId);
  const id = relId(spaceId, CATEGORY_KEY);
  const options = (await db.relations.get(id))!.options;
  const same = options.find((o) => o.label === label);
  if (same) return same;
  const opt: SelectOption = { id: newId('opt'), label, color: OPTION_COLORS[(options.length + 5) % OPTION_COLORS.length] };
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

/** What was ticked in the phone's widget, for the day it was ticked. */
export async function applyTick(t: WidgetTick): Promise<void> {
  const cur = await db.objects.get(t.id);
  if (!cur || cur.deletedAt || isDaily(cur) !== t.daily) return; // gone, or made the other kind since
  if (t.daily) await updateObject(t.id, { relations: { ...cur.relations, [didKey(t.day)]: t.on ? true : null } });
  else if (!!cur.relations.done !== t.on) await updateObject(t.id, { relations: doneChange(cur.relations, t.on, t.at) });
}
