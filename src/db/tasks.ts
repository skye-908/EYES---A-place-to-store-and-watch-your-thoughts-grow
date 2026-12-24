// Task categories: the options of a 分類 property, made with the first category.
import { newId, now } from '../lib/id';
import { CATEGORY_KEY } from '../lib/tasks';
import { tx } from '../i18n';
import { db } from './db';
import { updateRelation, updateType } from './repo';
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
