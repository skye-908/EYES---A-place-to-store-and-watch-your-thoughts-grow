// 地圖: what the map editor writes.
import { mapFields, mapsOf, readMap, withChange, type MapChange } from '../lib/map';
import { db } from './db';
import { updateObject } from './repo';
import { buildTypes, typeId } from './seed';
import type { Id, MapNote, MapPoint } from './schema';

/** Do a change to its maps, or undo it. */
export async function applyChange(c: MapChange, undo = false): Promise<void> {
  for (const id of mapsOf(c))
    await updateObject(id, (cur) => {
      if (cur.deletedAt) return null;
      const next = mapFields(withChange(id, readMap(cur), c, undo));
      // Only what it is about: the notes, and a map's size, stay as they are otherwise.
      return c.whole?.map === id ? next : { mapRows: next.mapRows, mapPoints: next.mapPoints };
    });
}

/** The words of a point (its name, text, page or condition). */
export async function editPoint(map: Id, id: Id, patch: Partial<Pick<MapPoint, 'name' | 'text' | 'targetId' | 'cond'>>): Promise<void> {
  await updateObject(map, (cur) => {
    const p = cur.mapPoints?.[id];
    return p && !cur.deletedAt ? { mapPoints: { ...cur.mapPoints, [id]: { ...p, ...patch } } } : null;
  });
}

/** 待修改 at a cell: written, changed, or (null) done. */
export async function setMapNote(map: Id, id: Id, note: MapNote | null): Promise<void> {
  await updateObject(map, (cur) => {
    if (cur.deletedAt) return null;
    const { [id]: _was, ...rest } = cur.mapNotes ?? {};
    const next = note ? { ...rest, [id]: note } : rest;
    return { mapNotes: Object.keys(next).length ? next : undefined };
  });
}

/** Spaces from before maps get the type: the same one, dates and all, on every device. */
export async function ensureMapType(spaceId: Id): Promise<void> {
  await db.transaction('rw', db.types, async () => {
    if (await db.types.get(typeId(spaceId, 'map'))) return;
    const page = await db.types.get(typeId(spaceId, 'page'));
    if (page) await db.types.put(buildTypes(spaceId, page.createdAt).find((t) => t.layout === 'map')!);
  });
}
