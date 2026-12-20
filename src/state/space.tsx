import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import type { EyesObject, ObjectType, Relation, Space, Widget } from '../db/schema';
import type { QueryContext } from '../lib/query';

export interface SpaceData extends QueryContext {
  space: Space;
  spaces: Space[];
  typeList: ObjectType[];
  relationList: Relation[];
  /** Live (not deleted) objects in the space, including archived ones. */
  all: EyesObject[];
  /** The space's home page, once made (see ensureHome); not in `all` or `objects`. */
  home?: EyesObject;
  widgets: Widget[];
  backlinks: Map<string, string[]>;
  typeOf: (o: EyesObject) => ObjectType | undefined;
}

const Ctx = createContext<SpaceData | null>(null);

export function SpaceProvider({
  spaceId,
  children,
  fallback,
  onMissing,
}: {
  spaceId: string;
  children: ReactNode;
  fallback: ReactNode;
  /** The space does not exist or was deleted: open another one instead of waiting forever. */
  onMissing?: () => void;
}) {
  const raw = useLiveQuery(async () => {
    const [spaces, types, relations, objects, widgets] = await Promise.all([
      db.spaces.toArray(),
      db.types.where('spaceId').equals(spaceId).toArray(),
      db.relations.where('spaceId').equals(spaceId).toArray(),
      db.objects.where('spaceId').equals(spaceId).toArray(),
      db.widgets.where('spaceId').equals(spaceId).toArray(),
    ]);
    return { spaceId, spaces, types, relations, objects, widgets };
  }, [spaceId]);

  const value = useMemo<SpaceData | null>(() => {
    if (!raw || raw.spaceId !== spaceId) return null;
    const space = raw.spaces.find((s) => s.id === spaceId && !s.deletedAt);
    if (!space) return null;
    const typeList = raw.types.filter((t) => !t.deletedAt).sort((a, b) => Number(!a.system) - Number(!b.system) || a.createdAt - b.createdAt);
    const relationList = raw.relations.filter((r) => !r.deletedAt);
    const home = raw.objects.find((o) => o.isHome && !o.deletedAt);
    const all = raw.objects.filter((o) => !o.deletedAt && !o.isHome);
    const backlinks = new Map<string, string[]>();
    for (const o of all) {
      if (o.isArchived) continue;
      for (const l of o.links) {
        const arr = backlinks.get(l);
        if (arr) arr.push(o.id);
        else backlinks.set(l, [o.id]);
      }
    }
    const types = new Map(raw.types.map((t) => [t.id, t]));
    return {
      space,
      spaces: raw.spaces.filter((s) => !s.deletedAt).sort((a, b) => a.createdAt - b.createdAt),
      typeList,
      relationList,
      all,
      home,
      widgets: raw.widgets.filter((w) => !w.deletedAt).sort((a, b) => a.order - b.order),
      types,
      relations: new Map(relationList.map((r) => [r.key, r])),
      objects: new Map(all.map((o) => [o.id, o])),
      backlinks,
      typeOf: (o) => types.get(o.typeId),
    };
  }, [raw, spaceId]);

  // Only a result loaded for this space counts: right after a switch, the previous
  // space's result (without a just-created space) is still showing.
  const missing = !!raw && raw.spaceId === spaceId && !raw.spaces.some((s) => s.id === spaceId && !s.deletedAt);
  useEffect(() => {
    if (missing) onMissing?.();
  }, [missing, onMissing]);

  if (!value) return <>{fallback}</>;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSpace(): SpaceData {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSpace outside SpaceProvider');
  return v;
}

export function useTypeByKey(key: string): ObjectType | undefined {
  const { types, space } = useSpace();
  return types.get(`${space.id}:type:${key}`);
}
