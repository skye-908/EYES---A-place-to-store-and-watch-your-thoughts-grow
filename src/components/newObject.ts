// Creating an object of a type that has templates asks which one to start from.
import { createObject, templatesOf } from '../db/repo';
import type { EyesObject, Id } from '../db/schema';
import { appChoose } from './dialogs';
import { tx } from '../i18n';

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
  const pick = await appChoose(tx('選擇範本'), [
    ...tpls.map((t) => ({ value: t.id, label: t.name || tx('未命名範本'), icon: t.icon || '📄', hint: t.relations.__defaultTemplate === true ? tx('預設') : undefined })),
    { value: '__blank', label: tx('空白'), icon: '▫️' },
  ]);
  if (pick === null) return null;
  return createObject(spaceId, typeId, init, pick === '__blank' ? null : pick);
}
