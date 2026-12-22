// Creating an object of a type that has templates asks which one to start from.
import { createObject, templatesOf } from '../db/repo';
import type { EyesObject, Id } from '../db/schema';
import { db } from '../db/db';
import { chooseTemplate } from './TemplateSheet';

/**
 * Create an object, asking for a template when its type has any.
 * `template`: skip the question (an id, or null for blank). Resolves to null when cancelled.
 */
export async function createWithTemplate(
  spaceId: Id,
  typeId: Id,
  init: Partial<EyesObject> = {},
  template?: Id | null,
): Promise<EyesObject | null> {
  if (template !== undefined) return createObject(spaceId, typeId, init, template);
  const tpls = await templatesOf(typeId);
  if (!tpls.length) return createObject(spaceId, typeId, init, null);
  const type = await db.types.get(typeId);
  const pick = await chooseTemplate(tpls, type?.name ?? '');
  if (pick === null) return null;
  return createObject(spaceId, typeId, init, pick === '__blank' ? null : pick);
}
