// A map to look at, draw on or walk in: the picture with zoom and pan, and what fingers and the mouse do on it.
//   drawing      one finger or the left button draws, two fingers move and zoom (a stroke just begun is taken back)
//   選取         dragging picks cells, on a phone once the map has the screen to itself; what is picked, or held down
//                on a moment, is moved (`onMove`)
//   otherwise    a tap is told to `onTap`; dragging moves the map, or (where it is all in view) scrolls the page
// The right button always moves the map.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MapPoint } from '../../db/schema';
import { areaSpots, boxCells, clampMove, inside, lineSpots, loose, movable, moveChange, pointAt, withChange, type Cell, type GameMap, type Spot } from '../../lib/map';
import { useThemeName } from '../../state/looks';
import { Icon } from '../common';
import { coloursOf, drawMap, type Colours, type Extra, type Look } from './draw';
import { tx } from '../../i18n';

export type Tool = { do: 'select' } | { do: 'pen' | 'box' | 'fill'; cell: Cell } | { do: 'put'; kind: MapPoint['kind'] } | { do: 'move'; from: Spot };

const MAX_K = 56;
const EDGE = 10;
const HOLD_MS = 400;

export function MapCanvas({
  map,
  tool = { do: 'select' },
  full = false,
  grid,
  selected,
  target,
  walker,
  picked,
  label,
  onTap,
  onPaint,
  onBox,
  onMove,
}: {
  map: GameMap;
  tool?: Tool;
  /** It has the screen to itself: the wheel zooms, and a finger always moves it. */
  full?: boolean;
  grid?: boolean;
  selected?: Spot | null;
  target?: Spot | null;
  /** Kept in view, and near enough to tap the cells around. */
  walker?: Spot | null;
  picked?: Spot[] | null;
  label: string;
  onTap?: (at: Spot) => void;
  onPaint?: (cells: [number, number, Cell][]) => void;
  /** Cells dragged over: to pick them, or to put something on them. */
  onBox?: (spots: Spot[]) => void;
  /** Cells dragged to others. (Without it nothing is picked or moved.) */
  onMove?: (spots: Spot[], dx: number, dy: number) => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const look = useRef<Look>({ k: 16, x: 0, y: 0 });
  /** All of the map in view, as at first; drawn so again when the space for it changes. */
  const fitted = useRef(true);
  const [zoomed, setZoomed] = useState(false);
  /** Something is held: it can be put here, or not. */
  const [holding, setHolding] = useState<'yes' | 'no' | null>(null);
  const preview = useRef<{ map?: GameMap; extra: Extra } | null>(null);
  const drawing = useRef<Map<number, Cell> | undefined>(undefined);
  const colours = useRef<Colours | null>(null);
  const frame = useRef(0);
  const theme = useThemeName();

  const now = { map, tool, full, onTap, onPaint, onBox, onMove, extra: { grid, selected, target, walker, picked } as Extra };
  const live = useRef(now);
  live.current = now;

  const box = () => ({ w: wrap.current?.clientWidth ?? 1, h: wrap.current?.clientHeight ?? 1 });
  const fitK = () => {
    const { w, h } = box();
    const m = live.current.map;
    return Math.max(1, Math.min(MAX_K / 1.5, (w - EDGE * 2) / m.w, (h - EDGE * 2) / m.h));
  };
  const redraw = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const c = canvas.current;
      if (!c) return;
      const dpr = window.devicePixelRatio || 1;
      colours.current ??= coloursOf(c);
      drawMap(c.getContext('2d')!, preview.current?.map ?? live.current.map, look.current, dpr, colours.current, { ...live.current.extra, ...preview.current?.extra, drawing: drawing.current });
    });
  };
  /** The map stays in reach: centred where it is smaller than the frame, else to its edges. */
  const settle = () => {
    const { w, h } = box();
    const l = look.current;
    const m = live.current.map;
    const keep = (at: number, size: number, room: number) => (size + EDGE * 2 <= room ? (room - size) / 2 : Math.min(EDGE, Math.max(room - size - EDGE, at)));
    l.x = keep(l.x, m.w * l.k, w);
    l.y = keep(l.y, m.h * l.k, h);
    redraw();
  };
  const fit = () => {
    fitted.current = true;
    setZoomed(false);
    look.current.k = fitK();
    settle();
  };
  const zoomAt = (px: number, py: number, k: number) => {
    const l = look.current;
    const to = Math.min(MAX_K, Math.max(fitK(), k));
    [l.x, l.y] = [px - ((px - l.x) * to) / l.k, py - ((py - l.y) * to) / l.k];
    l.k = to;
    fitted.current = to <= fitK() * 1.01;
    setZoomed(!fitted.current);
    settle();
  };

  useLayoutEffect(() => {
    const el = wrap.current!;
    const size = () => {
      const c = canvas.current!;
      const dpr = window.devicePixelRatio || 1;
      const { w, h } = box();
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      if (fitted.current) look.current.k = fitK();
      settle();
      setTall(h);
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(el);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(frame.current);
    };
  }, []);
  useLayoutEffect(() => {
    if (fitted.current) look.current.k = fitK();
    settle();
  }, [map.w, map.h]);
  // (The colours are the new theme's once it is on the page.)
  useEffect(() => {
    const t = requestAnimationFrame(() => {
      colours.current = null;
      redraw();
    });
    return () => cancelAnimationFrame(t);
  }, [theme]);
  useEffect(redraw);

  const walking = !!walker;
  const [tall, setTall] = useState(0);
  useLayoutEffect(() => {
    if (!walker) return;
    const l = look.current;
    const { w, h } = box();
    if (l.k < 18) {
      l.k = 22;
      fitted.current = fitK() >= 22;
      setZoomed(!fitted.current);
      [l.x, l.y] = [w / 2 - (walker.x + 0.5) * l.k, h / 2 - (walker.y + 0.5) * l.k];
    } else {
      // It follows `@` before it gets to the edge.
      const [px, py] = [l.x + (walker.x + 0.5) * l.k, l.y + (walker.y + 0.5) * l.k];
      const [mx, my] = [Math.min(w / 2, l.k * 4), Math.min(h / 2, l.k * 4)];
      l.x += px < mx ? mx - px : px > w - mx ? w - mx - px : 0;
      l.y += py < my ? my - py : py > h - my ? h - my - py : 0;
    }
    settle();
    // (What is said goes to the other half.)
    wrap.current!.dataset.at = l.y + (walker.y + 0.5) * l.k > h / 2 ? 'low' : 'high';
  }, [walker?.x, walker?.y, walking, tall]);

  useEffect(() => {
    const c = canvas.current!;
    const fingers = new Map<number, Spot>();
    /** What one finger is at, until all are up. */
    let act: { kind: 'draw' | 'pan' | 'box' | 'held' | 'done'; from: Spot; last: Spot; start: Spot; moved: boolean; spots?: Spot[] } | null = null;
    let hold = 0;
    let pinch: { d: number; k: number; mid: Spot } | null = null;
    const local = (e: { clientX: number; clientY: number }): Spot => {
      const r = c.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const cellOf = (p: Spot): Spot => ({ x: Math.floor((p.x - look.current.x) / look.current.k), y: Math.floor((p.y - look.current.y) / look.current.k) });
    const drop = () => {
      clearTimeout(hold);
      drawing.current = undefined;
      preview.current = null;
      setHolding(null);
      redraw();
    };
    /** What is held, shown where it would be put. */
    const carry = (spots: Spot[], dx: number, dy: number) => {
      const m = live.current.map;
      const c = moveChange('', m, spots, dx, dy);
      preview.current = { map: c ? withChange('', m, c) : undefined, extra: { held: { spots: loose(m, spots).map((s) => ({ x: s.x + dx, y: s.y + dy })), ok: !!c } } };
      setHolding(c ? 'yes' : 'no');
      redraw();
    };
    /** How far what is held has come, no further than the edge of the map. */
    const carried = (a: { start: Spot; spots?: Spot[] }, at: Spot): Spot => clampMove(live.current.map, loose(live.current.map, a.spots!), at.x - a.start.x, at.y - a.start.y);
    /** The cells dragged over. */
    const boxed = (a: Spot, b: Spot): Spot[] => {
      const m = live.current.map;
      const near = (s: Spot) => ({ x: Math.min(m.w - 1, Math.max(0, s.x)), y: Math.min(m.h - 1, Math.max(0, s.y)) });
      return boxCells(near(a), near(b), '.').map(([x, y]) => ({ x, y }));
    };
    const add = (cells: [number, number, Cell][]) => {
      const m = live.current.map;
      drawing.current ??= new Map();
      for (const [x, y, v] of cells) if (inside(m, x, y)) drawing.current.set(y * m.w + x, v);
      redraw();
    };
    const pair = () => {
      const [a, b] = [...fingers.values()];
      return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    };

    const down = (e: PointerEvent) => {
      const p = local(e);
      fingers.set(e.pointerId, p);
      if (e.pointerType === 'mouse') c.setPointerCapture(e.pointerId);
      if (fingers.size === 2) {
        drop();
        act = act && { ...act, kind: 'done' };
        pinch = { ...pair(), k: look.current.k };
        return;
      }
      if (fingers.size > 2) return;
      const { tool: t, map: m, onBox: box, onMove: canMove, full: whole, extra } = live.current;
      const mouse = e.pointerType === 'mouse';
      const at = cellOf(p);
      const base = { from: p, last: p, start: at, moved: false };
      if (e.button > 0) act = { ...base, kind: 'pan' };
      else if (t.do === 'pen' || t.do === 'box') {
        act = { ...base, kind: 'draw' };
        add([[at.x, at.y, t.cell]]);
      } else if (box && t.do === 'put' && t.kind === 'object') act = { ...base, kind: 'box' };
      else if (canMove && t.do === 'select') {
        const mine = extra.picked?.some((s) => s.x === at.x && s.y === at.y);
        const spots = mine ? extra.picked! : movable(m, at) ? [at] : undefined;
        // What is picked, and with the mouse what stands on a cell, moves at once; any other cell after a moment.
        if (spots && (mine ? mouse || whole : mouse && pointAt(m, at.x, at.y))) act = { ...base, kind: 'held', spots };
        else {
          act = { ...base, kind: mouse || whole ? 'box' : 'pan' };
          if (spots)
            hold = window.setTimeout(() => {
              if (!act || act.moved || act.kind === 'done') return;
              act = { ...act, kind: 'held', spots };
              navigator.vibrate?.(12);
              carry(spots, 0, 0);
            }, HOLD_MS);
        }
      } else act = { ...base, kind: 'pan' };
    };
    const move = (e: PointerEvent) => {
      if (!fingers.has(e.pointerId)) return;
      const p = local(e);
      fingers.set(e.pointerId, p);
      if (pinch && fingers.size === 2) {
        const { d, mid } = pair();
        look.current.x += mid.x - pinch.mid.x;
        look.current.y += mid.y - pinch.mid.y;
        pinch.mid = mid;
        zoomAt(mid.x, mid.y, (pinch.k * d) / pinch.d);
        return;
      }
      if (!act || act.kind === 'done') return;
      if (Math.hypot(p.x - act.from.x, p.y - act.from.y) > (e.pointerType === 'mouse' ? 3 : 9)) {
        act.moved = true;
        clearTimeout(hold);
      }
      const { tool: t } = live.current;
      if (act.kind === 'draw') {
        const at = cellOf(p);
        if (t.do === 'pen') add(lineSpots(cellOf(act.last), at).map((s) => [s.x, s.y, t.cell]));
        else if (t.do === 'box') {
          drawing.current = undefined;
          add(boxCells(act.start, at, t.cell));
        }
      } else if (act.kind === 'pan' && act.moved) {
        look.current.x += p.x - act.last.x;
        look.current.y += p.y - act.last.y;
        settle();
      } else if (act.kind === 'box' && act.moved) {
        preview.current = { extra: { picked: boxed(act.start, cellOf(p)), selected: null } };
        redraw();
      } else if (act.kind === 'held' && act.moved) {
        const [was, is] = [preview.current?.map || preview.current?.extra.held ? carried(act, cellOf(act.last)) : null, carried(act, cellOf(p))];
        if (!was || was.x !== is.x || was.y !== is.y) carry(act.spots!, is.x, is.y);
      }
      act.last = p;
    };
    const up = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId)) return;
      if (fingers.size) {
        pinch = null;
        return;
      }
      pinch = null;
      const was = act;
      act = null;
      if (!was || was.kind === 'done') return;
      const { tool: t, map: m, onPaint: paint, onTap: tap, onBox: box, onMove: put } = live.current;
      const at = cellOf(local(e));
      if (was.kind === 'draw') {
        const cells = [...(drawing.current ?? [])].map(([i, v]) => [i % m.w, Math.floor(i / m.w), v] as [number, number, Cell]);
        drop();
        if (cells.length) paint?.(cells);
        return;
      }
      drop();
      if (was.moved) {
        if (was.kind === 'box') box?.(boxed(was.start, at));
        else if (was.kind === 'held') {
          const by = carried(was, at);
          if (by.x || by.y) put?.(was.spots!, by.x, by.y);
        }
        return;
      }
      if (e.button > 0 || !inside(m, at.x, at.y)) return;
      if (t.do === 'fill') paint?.(areaSpots(m, at.x, at.y).map((s) => [s.x, s.y, t.cell]));
      else tap?.(at);
    };
    const cancel = (e: PointerEvent) => {
      fingers.delete(e.pointerId);
      drop();
      act = fingers.size && act ? { ...act, kind: 'done' } : null;
      pinch = null;
    };
    const wheel = (e: WheelEvent) => {
      if (!live.current.full && !e.ctrlKey && !e.metaKey) return; // the page scrolls
      e.preventDefault();
      const p = local(e);
      zoomAt(p.x, p.y, look.current.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.006 : 0.0015)));
    };
    const menu = (e: Event) => e.preventDefault();
    // (What is held moves, not the page under it.)
    const stay = (e: TouchEvent) => act?.kind === 'held' && e.cancelable && e.preventDefault();
    c.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    c.addEventListener('wheel', wheel, { passive: false });
    c.addEventListener('contextmenu', menu);
    c.addEventListener('touchmove', stay, { passive: false });
    // A tap is done when the finger lifts. The mouse press browsers send after it would land on what the tap
    // opened, and close it. (Not removed below: the tap may have led to another page before this comes.)
    c.addEventListener('touchend', (e) => e.cancelable && e.preventDefault());
    return () => {
      clearTimeout(hold);
      c.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      c.removeEventListener('wheel', wheel);
      c.removeEventListener('contextmenu', menu);
      c.removeEventListener('touchmove', stay);
    };
  }, []);

  const own = full || zoomed || tool.do === 'pen' || tool.do === 'box' || (tool.do === 'put' && tool.kind === 'object');
  const zoom = (by: number) => () => {
    const { w, h } = box();
    zoomAt(w / 2, h / 2, look.current.k * by);
  };
  return (
    <div className={`map-frame ${full ? 'full' : ''} ${walking ? 'walking' : ''}`} ref={wrap} style={full ? undefined : { aspectRatio: `${map.w} / ${map.h}` }}>
      <canvas ref={canvas} className={`map-canvas do-${tool.do} ${holding ? 'held' : ''}`} style={{ touchAction: own ? 'none' : 'pan-y' }} tabIndex={0} role="img" aria-label={label} />
      {holding && (
        <div className={`map-held ${holding}`} role="status">
          {holding === 'yes' ? tx('拿起來了，拖到新的位置再放開') : tx('這裡已經有東西，放不下')}
        </div>
      )}
      <div className="map-zoom">
        <button className="icon-btn" aria-label={tx('縮小')} title={tx('縮小')} onClick={zoom(1 / 1.4)}>
          <Icon name="minus" />
        </button>
        <button className="icon-btn" aria-label={tx('放大')} title={tx('放大')} onClick={zoom(1.4)}>
          <Icon name="plus" />
        </button>
        {zoomed && (
          <button className="icon-btn" aria-label={tx('看整張地圖')} title={tx('看整張地圖')} onClick={fit}>
            <Icon name="shrink" />
          </button>
        )}
      </div>
    </div>
  );
}
