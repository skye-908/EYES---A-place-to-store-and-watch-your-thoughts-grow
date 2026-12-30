// 版本記錄: earlier states of each page, kept on this device. Saved before an
// edit (at most every 10 minutes per page), before changes that come from
// another device (so something deleted there can be brought back here), and
// before a restore. The last 50 of each page are kept.
import Dexie from 'dexie';
import type { EyesObject, PageVersion } from './schema';
import { db } from './db';
import { newId } from '../lib/id';
import { isDidKey } from '../lib/tasks';
import { mapPart } from '../lib/map';
import { stable } from '../lib/merge';

export const VERSION_EVERY_MS = 10 * 60 * 1000;
export const VERSIONS_KEPT = 50;

/** A short signature of what a version shows (name, icon, blocks, properties). */
export function versionSig(o: Pick<EyesObject, 'name' | 'icon' | 'blocks' | 'relations' | 'mapSize' | 'mapRows' | 'mapPoints' | 'mapNotes'>): string {
  // Ticking a daily task off is no new version of its page.
  const relations = Object.fromEntries(Object.entries(o.relations ?? {}).filter(([k]) => !isDidKey(k)));
  const s = JSON.stringify([o.name, o.icon, o.blocks, relations, ...(o.mapSize ? [stable(mapPart(o))] : [])]);
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return `${s.length}:${h >>> 0}`;
}

const range = (objectId: string) => db.versions.where('[objectId+at]').between([objectId, Dexie.minKey], [objectId, Dexie.maxKey]);

export function listVersions(objectId: string): Promise<PageVersion[]> {
  return range(objectId).reverse().toArray();
}

/**
 * Keep `obj` as it is now. `edit` is skipped when the page was kept less than
 * 10 minutes ago; nothing is kept twice in a row (same content).
 */
export async function saveVersion(obj: EyesObject, reason: PageVersion['reason'], at = Date.now()): Promise<boolean> {
  if (obj.isHome || obj.deletedAt) return false;
  const sig = versionSig(obj);
  const last = await range(obj.id).last();
  if (last?.sig === sig) return false;
  if ((reason === 'edit' || reason === 'template') && last && at - last.at < VERSION_EVERY_MS) return false;
  await db.versions.add({
    id: newId('ver'),
    objectId: obj.id,
    spaceId: obj.spaceId,
    at,
    reason,
    name: obj.name,
    icon: obj.icon,
    blocks: structuredClone(obj.blocks),
    relations: structuredClone(obj.relations),
    ...(obj.mapSize ? { map: structuredClone(mapPart(obj)) } : {}),
    sig,
  });
  const n = await range(obj.id).count();
  if (n > VERSIONS_KEPT) {
    const old = await range(obj.id).limit(n - VERSIONS_KEPT).primaryKeys();
    await db.versions.bulkDelete(old);
  }
  return true;
}
