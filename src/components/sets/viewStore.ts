// Where a set view's views are kept: on the set object itself, or on one inline
// block that has its own views (so the same set can be shown with different
// filters on different pages).
import type { Block, EyesObject, View } from '../../db/schema';
import { addView, orderViews, removeView, reorderViews, updateObject, updateView } from '../../db/repo';
import { defaultView } from '../../db/seed';
import { newId } from '../../lib/id';

export interface ViewStore {
  views: View[];
  activeViewId?: string;
  setActive: (id: string) => void;
  update: (id: string, patch: Partial<View>) => void;
  add: (type: View['type']) => void;
  remove: (id: string) => void;
  /** Put the views in this order (dragging the tabs). */
  reorder: (ids: string[]) => void;
}

export function objectViewStore(obj: EyesObject): ViewStore {
  return {
    views: obj.views ?? [],
    activeViewId: obj.activeViewId,
    setActive: (id) => void updateObject(obj.id, { activeViewId: id }),
    update: (id, patch) => void updateView(obj.id, id, patch),
    add: (type) => void addView(obj.id, type),
    remove: (id) => void removeView(obj.id, id),
    reorder: (ids) => void reorderViews(obj.id, ids),
  };
}

type BlockPatch = (patch: (b: Block) => Partial<Block>) => void;

/** Views kept on an inline block. Changes are applied to the block's latest state. */
export function blockViewStore(block: Block, patch: BlockPatch): ViewStore {
  const views = block.views ?? [];
  return {
    views,
    activeViewId: block.activeViewId,
    setActive: (id) => patch(() => ({ activeViewId: id })),
    update: (id, p) => patch((b) => ({ views: (b.views ?? []).map((v) => (v.id === id ? { ...v, ...p } : v)) })),
    add: (type) =>
      patch((b) => {
        const cur = b.views ?? [];
        const first = cur[0];
        const v = defaultView(type, first?.columns ?? ['type', 'updatedAt']);
        if (type === 'kanban') v.groupBy = first?.groupBy ?? 'status';
        return { views: [...cur, v], activeViewId: v.id };
      }),
    remove: (id) =>
      patch((b) => {
        const cur = b.views ?? [];
        if (cur.length <= 1) return {};
        const next = cur.filter((v) => v.id !== id);
        return { views: next, activeViewId: b.activeViewId === id ? next[0].id : b.activeViewId };
      }),
    reorder: (ids) => patch((b) => ({ views: orderViews(b.views ?? [], ids) })),
  };
}

/** A copy of views with fresh ids, for giving an inline block its own views. */
export function copyViews(views: View[], activeViewId?: string): { views: View[]; activeViewId?: string } {
  const ids = new Map<string, string>();
  const out = views.map((v) => {
    const id = newId('view');
    ids.set(v.id, id);
    return structuredClone({ ...v, id });
  });
  return { views: out, activeViewId: (activeViewId && ids.get(activeViewId)) || out[0]?.id };
}
