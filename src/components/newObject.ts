// Creating an object of a type that has templates asks which one to start from.
import { createObject } from '../db/repo';
import type { EyesObject, Id } from '../db/schema';
import { db } from '../db/db';
import { chooseTemplate, templateGroups } from './TemplateSheet';

/**
 * Create an object, asking for a template when there is one to choose.
 * `template`: skip the question (an id, or null for blank). Resolves to null when cancelled.
 * `anyType`: a plain new page: templates of the other types are offered too (the
 * object is then of the template's type).
 */
export async function createWithTemplate(
  spaceId: Id,
  typeId: Id,
  init: Partial<EyesObject> = {},
  template?: Id | null,
  anyType = false,
): Promise<EyesObject | null> {
  if (template !== undefined) return createObject(spaceId, typeId, init, template);
  const [types, objects] = await Promise.all([db.types.where('spaceId').equals(spaceId).toArray(), db.objects.where('spaceId').equals(spaceId).toArray()]);
  const groups = templateGroups(types, objects, typeId).filter((g) => anyType || g.type.id === typeId);
  if (!groups.some((g) => g.templates.length)) return createObject(spaceId, typeId, init, null);
  const pick = await chooseTemplate(groups);
  if (!pick) return null;
  return createObject(spaceId, pick.typeId, init, pick.templateId);
}
