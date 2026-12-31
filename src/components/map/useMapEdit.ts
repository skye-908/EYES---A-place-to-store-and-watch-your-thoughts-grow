// What the editor changes: shown at once, kept in the object, and undone and redone.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { EyesObject, Id } from '../../db/schema';
import { applyChange } from '../../db/maps';
import { mapsOf, readMap, withChange, type GameMap, type MapChange } from '../../lib/map';

const KEPT = 200;
/** For each map, while the app runs. */
const history = new Map<Id, { done: MapChange[]; undone: MapChange[] }>();
const historyOf = (id: Id) => history.get(id) ?? history.set(id, { done: [], undone: [] }).get(id)!;

export function useMapEdit(obj: EyesObject) {
  /** On their way to the object. */
  const [ahead, setAhead] = useState<{ c: MapChange; undo: boolean; kept: boolean }[]>([]);
  const h = historyOf(obj.id);
  const [, count] = useState(0);
  useEffect(() => setAhead((l) => (l.some((a) => a.kept) ? l.filter((a) => !a.kept) : l)), [obj]);

  const map: GameMap = useMemo(
    () => ahead.reduce<GameMap>((m, a) => withChange(obj.id, m, a.c, a.undo), readMap(obj)),
    [obj, ahead],
  );
  const live = useRef(map);
  live.current = map;

  const run = async (c: MapChange, undo: boolean) => {
    const a = { c, undo, kept: false };
    setAhead((l) => [...l, a]);
    count((n) => n + 1);
    await applyChange(c, undo);
    // Gone from here with the object's next state, which has it (or in a moment, had it nothing to change).
    a.kept = true;
    setTimeout(() => setAhead((l) => l.filter((x) => x !== a)), 400);
  };
  return {
    map,
    live,
    canUndo: h.done.length > 0,
    canRedo: h.undone.length > 0,
    change: (c: MapChange | null) => {
      if (!c || (!c.cells.length && !c.points.length && !c.whole)) return;
      h.done.push(c);
      if (h.done.length > KEPT) h.done.shift();
      h.undone = [];
      return run(c, false);
    },
    undo: () => {
      const c = h.done.pop();
      if (!c) return;
      h.undone.push(c);
      void run(c, true);
      return mapsOf(c);
    },
    redo: () => {
      const c = h.undone.pop();
      if (!c) return;
      h.done.push(c);
      void run(c, false);
    },
  };
}
