// 地圖: the map on its page. Drawn on with the tools (on a phone over the whole screen, tools at the
// bottom), with what is on it beside it; 走走看 walks through it and its doors.
// Something on it that is picked is `at` (one cell, or all of what is on it); several cells are `picked`.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { EyesObject, Id, MapNote, MapPoint as Point } from '../../db/schema';
import { setMapNote } from '../../db/maps';
import { duplicateObject } from '../../db/repo';
import { newId } from '../../lib/id';
import {
  blocked, cellAt, clampMove, clampSide, eraseChange, fallAt, inside, KIND_NAME, landing, leads, loose, MAX_SIDE, mergeChange, MIN_SIDE, movable, moveChange, paintChange, paintRows, placeChange,
  pointAt, pointChange, readMap, removeChange, resizeChange, resizeMap, splitChange, startSpot, wayTo, whole,
  type Cell, type Keep, type Spot,
} from '../../lib/map';
import { useBackClose } from '../../state/backClose';
import { navigate, openObject } from '../../state/router';
import { useSpace } from '../../state/space';
import { useUI } from '../../state/ui';
import { Icon, MenuList, Modal, Popover, usePopover } from '../common';
import { appPrompt } from '../dialogs';
import { DoorDialog } from './DoorDialog';
import { DirectionPad } from './DirectionPad';
import { Glyph, markOf, type GlyphName } from './draw';
import { MapCanvas, type Tool } from './MapCanvas';
import { MapPoint } from './MapPoint';
import { showOnOverview } from './MapOverview';
import { useMapEdit } from './useMapEdit';
import { tx } from '../../i18n';

const CELL_NAME: [Cell, string][] = [
  ['.', tx('空地')],
  ['#', tx('牆')],
  ['+', tx('門')],
  ['=', tx('窗戶')],
  ['T', tx('障礙物')],
  ['%', tx('可破壞障礙')],
  ['~', tx('水')],
  ['v', tx('塌陷地帶')],
  [' ', tx('擦掉')],
];
const nameOfCell = (c: Cell) => (c === ' ' ? tx('地圖外') : (CELL_NAME.find(([k]) => k === c)?.[1] ?? tx('障礙物')));
const KINDS: Point['kind'][] = ['npc', 'item', 'object', 'note', 'exit'];
const STEP_MS = 70;
const KEEP_NAME = [tx('左上'), tx('正上'), tx('右上'), tx('正左'), tx('正中'), tx('正右'), tx('左下'), tx('正下'), tx('右下')];

/** Gone through a door: where one comes out in the map being opened. */
let arriving: { map: Id; at: Spot; full: boolean; broken: Broken; fell?: Fell } | null = null;
/** What was broken in 走走看, map by map: until it is over, and on no map as it is kept. */
type Broken = Record<Id, Spot[]>;
/** What is said on falling through a 塌陷地帶. */
interface Fell {
  name: string;
  text: string;
}

const typing = () => !!(document.activeElement as HTMLElement | null)?.closest('input, textarea, [contenteditable="true"]');

export function MapEditor({ obj }: { obj: EyesObject }) {
  const space = useSpace();
  const toast = useUI((s) => s.showToast);
  const edit = useMapEdit(obj);
  const { map } = edit;
  const [came] = useState(() => (arriving?.map === obj.id ? arriving : null));
  const [full, setFull] = useState(!!came?.full);
  const [tool, setTool] = useState<Tool>({ do: 'select' });
  const [cell, setCell] = useState<Cell>('#');
  const [at, setAt] = useState<Spot | null>(null);
  const [fresh, setFresh] = useState<Id | null>(null);
  const [picked, setPicked] = useState<Spot[] | null>(null);
  const [door, setDoor] = useState<Id | null>(null);
  /** A 塌陷地帶 being led somewhere: one of its cells. */
  const [fall, setFall] = useState<Spot | null>(null);
  const [sizing, setSizing] = useState(false);
  /** Where `@` is, in 走走看, and what it stands before. */
  const [walker, setWalker] = useState<Spot | null>(came?.at ?? null);
  const [met, setMet] = useState<{ id: Id } | { cell: Spot } | { fell: Fell } | null>(came?.fell ? { fell: came.fell } : null);
  const [broken, setBroken] = useState<Broken>(came?.broken ?? {});
  /** How to walk, until the first step. */
  const [learning, setLearning] = useState(false);
  const [ticked, setTicked] = useState<Record<Id, MapNote>>({});
  const more = usePopover();
  useEffect(() => {
    arriving = null;
  }, []);

  useBackClose(full, () => setFull(false));
  const here = at && (pointAt(map, at.x, at.y) ?? fallAt(map, at.x, at.y));
  /** The map as it is walked in. */
  const ground = walker && broken[obj.id] ? { ...map, rows: paintRows(map.rows, broken[obj.id].flatMap((s) => (cellAt(map, s.x, s.y) === '%' ? [[s.x, s.y, '.'] as [number, number, Cell]] : []))) } : map;
  const get = (id: Id) => (id === obj.id ? { ...obj, mapPoints: map.points } : space.objects.get(id));
  const nameOf = (id: Id) => space.objects.get(id)?.name || tx('未命名');
  const doors = Object.entries(map.points).filter(([, p]) => leads(p));
  const things = Object.entries(map.points).filter(([, p]) => !leads(p));
  const notes = Object.entries({ ...ticked, ...map.notes }).sort((a, b) => a[1].at - b[1].at);

  // ---- drawing
  const pick = (t: Tool) => {
    setTool(t);
    setMet(null);
    setPicked(null);
    if (t.do !== 'select') setAt(null);
  };
  const chooseCell = (c: Cell) => {
    setCell(c);
    pick({ do: tool.do === 'box' || tool.do === 'fill' ? tool.do : 'pen', cell: c });
  };
  const put = (kind: Point['kind'], ...spots: Spot[]) => {
    const id = newId('pt');
    const p: Point = { kind, name: '', text: '', ...spots[0] };
    const c = spots.length > 1 ? placeChange(obj.id, map, id, p, spots) : pointChange(obj.id, map, id, p, spots[0]);
    if (!c) return toast(tx('這一格已經有東西了'));
    void edit.change(c);
    pick({ do: 'select' });
    const is = c.points[0][3]!;
    setAt({ x: is.x, y: is.y });
    if (kind === 'exit') setDoor(id);
    else setFresh(id);
  };
  const move = (spots: Spot[], dx: number, dy: number) => {
    const c = moveChange(obj.id, map, spots, dx, dy);
    if (!c) return toast(tx('那裡已經有東西了'));
    const to = loose(map, spots).map((s) => ({ x: s.x + dx, y: s.y + dy }));
    void edit.change(c);
    const many = !!picked && spots === picked;
    pick({ do: 'select' });
    setFresh(null);
    setPicked(many ? to : null);
    setAt(many ? null : { x: spots[0].x + dx, y: spots[0].y + dy });
  };
  const moveTo = (from: Spot, spot: Spot) => {
    const by = clampMove(map, whole(map, [from]), spot.x - from.x, spot.y - from.y);
    move([from], by.x, by.y);
  };
  const pickCells = (spots: Spot[]) => {
    const some = whole(map, spots);
    setAt(null);
    setFresh(null);
    setPicked(some.length ? some : null);
  };
  const erase = (spots: Spot[]) => {
    const c = eraseChange(obj.id, map, spots, get);
    void edit.change(c);
    setPicked(null);
    if (c.points.some(([on]) => on !== obj.id)) toast(tx('另一邊回來的門也一起刪除了，可以按「復原」'));
  };
  const merge = (spots: Spot[]) => {
    const made = mergeChange(obj.id, map, spots, newId('pt'));
    if (typeof made === 'string') return;
    void edit.change(made.change);
    pick({ do: 'select' });
    const p = made.change.points.find(([, id]) => id === made.id)![3]!;
    setAt({ x: p.x, y: p.y });
    setFresh(map.points[made.id] ? null : made.id);
  };
  const paint = (cells: [number, number, Cell][]) => {
    void edit.change(paintChange(obj.id, map, cells));
    // A new 塌陷地帶 asks where it leads, beside the map.
    const last = cells[cells.length - 1];
    setAt(last[2] === 'v' && inside(map, last[0], last[1]) ? { x: last[0], y: last[1] } : null);
  };
  const remove = (id: Id) => {
    const c = removeChange(obj.id, map, id, get);
    void edit.change(c);
    if (c.points.length > 1) toast(tx('另一邊回來的門也一起刪除了，可以按「復原」'));
  };
  const mark = async (spot: Spot) => {
    const text = await appPrompt(tx('這裡要改什麼？'), '', { ok: tx('標記') });
    if (text?.trim()) await setMapNote(obj.id, newId('fix'), { ...spot, text: text.trim(), at: Date.now() });
  };
  const tick = (id: Id, n: MapNote) => {
    const undone = id in ticked;
    setTicked(({ [id]: _, ...rest }) => (undone ? rest : { ...rest, [id]: n }));
    void setMapNote(obj.id, id, undone ? n : null);
  };

  // ---- 走走看
  const steps = useRef(0);
  useEffect(() => () => clearTimeout(steps.current), []);
  const stopWalk = () => {
    clearTimeout(steps.current);
    setWalker(null);
    setMet(null);
    setBroken({});
  };
  const startWalk = () => {
    const from = here && here[1].kind === 'exit' ? at : at && !blocked(map, at.x, at.y) && cellAt(map, at.x, at.y) !== 'v' ? at : startSpot(map);
    if (!from) return toast(tx('先畫一些空地，才有地方可以走'));
    pick({ do: 'select' });
    setAt(null);
    setBroken({});
    setLearning(true);
    setWalker(from);
  };
  const goThrough = (p: Point) => {
    const target = p.to && get(p.to.map);
    if (!target || target.isArchived) return;
    const fell = p.kind === 'fall' ? { name: p.name || KIND_NAME.fall, text: p.text || tx('地面塌了，掉到「{0}」', target.name || tx('未命名')) } : undefined;
    const spot = landing(p, target.id === obj.id ? map : readMap(target));
    setMet(fell ? { fell } : null);
    if (target.id === obj.id) return setWalker(spot);
    arriving = { map: target.id, at: spot, full, broken, fell };
    openObject(target.id);
  };
  /** What there is at a cell: something to look at or to break, or a way to another map. */
  const meet = (s: Spot) => {
    const on = pointAt(ground, s.x, s.y) ?? fallAt(ground, s.x, s.y);
    const target = on?.[1].to && get(on[1].to.map);
    if (on && leads(on[1]) && target && !target.isArchived && !on[1].cond) goThrough(on[1]);
    else if (on) setMet({ id: on[0] });
    else if ('%v'.includes(cellAt(ground, s.x, s.y))) setMet({ cell: s });
  };
  /** Broken, and gone through to the other side where there is one. */
  const breakThrough = (s: Spot) => {
    if (!walker) return;
    const on = { x: s.x * 2 - walker.x, y: s.y * 2 - walker.y };
    setBroken({ ...broken, [obj.id]: [...(broken[obj.id] ?? []), s] });
    setMet(null);
    const clear = Math.abs(s.x - walker.x) + Math.abs(s.y - walker.y) === 1 && !blocked(ground, on.x, on.y) && cellAt(ground, on.x, on.y) === '.' && !pointAt(ground, on.x, on.y);
    setWalker(s);
    if (clear) steps.current = window.setTimeout(() => setWalker(on), STEP_MS * 2);
  };
  const step = (dx: number, dy: number) => {
    if (!walker) return;
    clearTimeout(steps.current);
    const to = { x: walker.x + dx, y: walker.y + dy };
    if (!inside(map, to.x, to.y)) return;
    setLearning(false);
    setMet(null);
    if (!blocked(ground, to.x, to.y)) setWalker(to);
    meet(to);
  };
  const walkTo = (to: Spot) => {
    if (!walker) return;
    clearTimeout(steps.current);
    const way = wayTo(ground, walker, to);
    if (!way) return;
    if (!way.length) return meet(to);
    setLearning(false);
    setMet(null);
    // Up to something, not onto it.
    const end = way[way.length - 1];
    const go = blocked(ground, end.x, end.y) ? way.slice(0, -1) : way;
    const still = document.documentElement.dataset.motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches;
    const next = (i: number) => {
      if (i >= go.length) return meet(end);
      setWalker(still ? go[go.length - 1] : go[i]);
      steps.current = window.setTimeout(() => next(still ? go.length : i + 1), still ? 0 : STEP_MS);
    };
    next(0);
  };

  // ---- keys
  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keys.current = (e) => {
    if (typing() || e.altKey || document.querySelector('.modal-layer:not(.leaving), .pop-layer')) return;
    const near = full || !!(document.activeElement as HTMLElement | null)?.closest('.map-editor');
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && near && (key === 'z' || key === 'y')) {
      e.preventDefault();
      setPicked(null);
      if (key === 'y' || e.shiftKey) edit.redo();
      else edit.undo();
      return;
    }
    if (mod) return;
    const dir = walker && { arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1], arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] }[key];
    if (dir) {
      e.preventDefault();
      step(dir[0], dir[1]);
    } else if (key === 'escape' && (walker || (near && (tool.do !== 'select' || at || picked || full)))) {
      e.preventDefault();
      if (walker) stopWalk();
      else if (tool.do !== 'select') pick({ do: 'select' });
      else if (at || picked) {
        setAt(null);
        setPicked(null);
      }       else setFull(false);
    } else if (near && !walker && (here || picked) && (key === 'delete' || key === 'backspace')) {
      e.preventDefault();
      if (picked) erase(picked);
      else remove(here![0]);
    }
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const onTap = (spot: Spot) => {
    if (walker) return walkTo(spot);
    if (tool.do === 'put') return put(tool.kind, spot);
    if (tool.do === 'move') return moveTo(tool.from, spot);
    setFresh(null);
    setPicked(null);
    setAt(at && at.x === spot.x && at.y === spot.y ? null : spot);
  };

  // ---- the parts
  const button = (name: GlyphName, label: string, on: boolean, click: () => void, more: { disabled?: boolean; className?: string } = {}) => (
    <button key={name} className={`map-tool ${on ? 'on' : ''} ${more.className ?? ''}`} aria-pressed={on} disabled={more.disabled} title={label} onClick={click}>
      <Glyph name={name} />
      <span>{label}</span>
    </button>
  );
  const shape = (s: 'pen' | 'box' | 'fill', label: string) => button(s, label, tool.do === s, () => pick({ do: s, cell }));
  const tools = (
    <div className="map-tools">
      <div className="map-tool-row" role="toolbar" aria-label={tx('工具')}>
        {button('select', tx('選取'), tool.do === 'select', () => pick({ do: 'select' }))}
        {shape('pen', tx('筆刷'))}
        {shape('box', tx('方框'))}
        {shape('fill', tx('填滿'))}
        <span className="map-gap" />
        {button('undo', tx('復原'), false, () => (setPicked(null), edit.undo()), { disabled: !edit.canUndo })}
        {button('redo', tx('重做'), false, () => (setPicked(null), edit.redo()), { disabled: !edit.canRedo })}
      </div>
      <div className="map-tool-row scrolls" role="toolbar" aria-label={tx('格子與互動點')}>
        {CELL_NAME.map(([c, label]) => button(c, label, 'cell' in tool && tool.cell === c, () => chooseCell(c)))}
        <span className="map-sep" />
        {KINDS.map((k) => button(k, KIND_NAME[k], tool.do === 'put' && tool.kind === k, () => pick({ do: 'put', kind: k }), { className: k === 'exit' ? 'is-exit' : 'is-point' }))}
      </div>
    </div>
  );
  const touch = window.matchMedia('(pointer: coarse)').matches;
  const tip = walker
    ? learning
      ? touch
        ? tx('點一格走過去，或按下面的方向鍵')
        : tx('點一格走過去，或用方向鍵走')
      : ''
    : tool.do === 'put' && tool.kind === 'object'
      ? tx('點一格，或拖過好幾格，放上一個物件')
      : tool.do === 'put'
      ? tx('點一格，放上{0}', KIND_NAME[tool.kind])
      : tool.do === 'move'
        ? tx('點一格，把它移過去')
        : tool.do === 'box' && tool.cell === '#'
          ? tx('拖曳出一個房間：四邊是牆，裡面是空地')
          : tool.do === 'fill'
            ? tx('點一下，填滿相連的同一種格子')
            : tool.do !== 'select'
              ? full && touch
                ? tx('單指畫，雙指移動和縮放')
                : ''
              : at || picked || door || fall
                ? ''
                : touch
                  ? full
                    ? tx('拖過格子可以選取，按住一格可以移動，雙指縮放')
                    : ''
                  : tx('拖過格子可以選取，按住一格可以移動，右鍵拖動畫面');
  const blank = !map.rows.some((r) => r.trim()) && !Object.keys(map.points).length;
  const m = met && 'id' in met ? map.points[met.id] : undefined;
  const fell = met && 'fell' in met ? met.fell : undefined;
  const wreck = met && 'cell' in met ? met.cell : undefined;
  const page = m?.targetId ? space.objects.get(m.targetId) : undefined;
  const through = m?.to ? get(m.to.map) : undefined;

  const frame: ReactNode = (
    <div className="map-main">
      <div className={`map-tip ${walker ? 'stays' : ''}`}>{!(blank && tool.do === 'select') && tip}</div>
      <div className="map-stage">
        <MapCanvas
          map={ground}
          tool={walker ? { do: 'select' } : tool}
          full={full}
          grid={!walker}
          selected={at}
          walker={walker}
          label={tx('地圖：{0}', obj.name || tx('未命名'))}
          onTap={onTap}
          picked={picked}
          onPaint={paint}
          onBox={walker ? undefined : (spots) => (tool.do === 'put' ? put(tool.kind, ...spots) : pickCells(spots))}
          onMove={walker ? undefined : move}
        />
        {blank && tool.do === 'select' && !walker && (
          <div className="map-blank">
            <span>{tx('還是空白的。選「牆」拖一個方框，就是一個房間。')}</span>
            <button
              className="btn primary small"
              onClick={() => {
                if (window.matchMedia('(max-width: 720px)').matches) setFull(true);
                setCell('#');
                pick({ do: 'box', cell: '#' });
              }}
            >
              {tx('畫第一個房間')}
            </button>
          </div>
        )}
        {m && walker && (
          <div className="map-said" role="status">
            <div className="map-card-head">
              <Glyph name={m.kind} className={m.kind === 'exit' ? 'is-exit' : 'is-point'} />
              <b>{m.name || KIND_NAME[m.kind]}</b>
              <span className="grow" />
              <button className="icon-btn tiny" aria-label={tx('關閉')} onClick={() => setMet(null)}>
                <Icon name="close" size={13} />
              </button>
            </div>
            {m.text && <p>{m.text}</p>}
            {m.cond && <p className="muted">{tx('條件：{0}', m.cond)}</p>}
            {leads(m) && (!through || through.isArchived) && <p className="muted">{m.kind === 'fall' ? tx('這片塌陷地帶還沒有連到下層。') : tx('這個出入口還沒有通往任何地圖。')}</p>}
            {page && !page.isArchived && (
              <button className="btn primary small" onClick={() => openObject(page.id)}>
                {tx('打開頁面')}
              </button>
            )}
            {m.kind === 'exit' && through && !through.isArchived && (
              <button className="btn primary small" onClick={() => goThrough(m)}>
                {tx('過去')}
              </button>
            )}
          </div>
        )}
        {fell && walker && (
          <div className="map-said" role="status">
            <div className="map-card-head">
              <Glyph name="fall" className="is-exit" />
              <b>{fell.name}</b>
              <span className="grow" />
              <button className="icon-btn tiny" aria-label={tx('關閉')} onClick={() => setMet(null)}>
                <Icon name="close" size={13} />
              </button>
            </div>
            <p>{fell.text}</p>
          </div>
        )}
        {wreck && walker && (
          <div className="map-said" role="status">
            <div className="map-card-head">
              <Glyph name={markOf(cellAt(ground, wreck.x, wreck.y))} className="is-exit" />
              <b>{nameOfCell(cellAt(ground, wreck.x, wreck.y))}</b>
              <span className="grow" />
              <button className="icon-btn tiny" aria-label={tx('關閉')} onClick={() => setMet(null)}>
                <Icon name="close" size={13} />
              </button>
            </div>
            {cellAt(ground, wreck.x, wreck.y) === 'v' ? (
              <p className="muted">{tx('這片塌陷地帶還沒有連到下層。')}</p>
            ) : (
              <>
                <p>{tx('擋住了去路，但可以打破。停止走動後會復原。')}</p>
                <button className="btn primary small" onClick={() => breakThrough(wreck)}>
                  {tx('打破，走過去')}
                </button>
              </>
            )}
          </div>
        )}
      </div>
      {walker && <DirectionPad step={step} />}
    </div>
  );

  const select = (spot: Spot) => {
    if (walker) stopWalk();
    pick({ do: 'select' });
    setFresh(null);
    setAt(spot);
  };
  const merged = picked && mergeChange(obj.id, map, picked, 'new');
  const chosen = !walker && picked ? (
    <div className="map-card">
      <div className="map-card-head">
        <Glyph name="select" className="is-exit" />
        <b>{tx('選了 {0} 格', picked.length)}</b>
      </div>
      <p className="muted small">{tx('拖動選起來的格子，就能一起移動。')}</p>
      <div className="map-card-row">
        <button className="btn primary small" disabled={typeof merged === 'string'} onClick={() => merge(picked)}>
          {tx('合併成一個物件')}
        </button>
      </div>
      {typeof merged === 'string' && <p className="muted small">{merged === 'two' ? tx('裡面有兩個以上的互動點，不能合併。') : tx('互動點只能和牆或障礙物合併，這裡沒有。')}</p>}
      <div className="map-card-tools">
        <button className="btn ghost small" onClick={() => setPicked(null)}>
          {tx('取消選取')}
        </button>
        <button className="btn ghost small danger" onClick={() => erase(picked)}>
          {tx('清除')}
        </button>
      </div>
    </div>
  ) : at && !walker && (
    here ? (
      <MapPoint
        key={here[0]}
        obj={obj}
        id={here[0]}
        p={here[1]}
        fresh={fresh === here[0]}
        onDoor={() => (here[1].kind === 'fall' ? setFall(at) : setDoor(here[0]))}
        onSplit={() => void edit.change(splitChange(obj.id, map, here[0]))}
        onGo={() => openObject(here[1].to!.map)}
        onMove={() => pick({ do: 'move', from: at })}
        onMark={() => void mark(at)}
        onRemove={() => remove(here[0])}
      />
    ) : (
      <div className="map-card map-cell">
        <span className="grow">{nameOfCell(cellAt(map, at.x, at.y))}</span>
        {cellAt(map, at.x, at.y) === 'v' && (
          <button className="btn primary small" onClick={() => setFall(at)}>
            {tx('選擇掉到哪裡…')}
          </button>
        )}
        {movable(map, at) && (
          <button className="btn small" onClick={() => pick({ do: 'move', from: at })}>
            {tx('移動')}
          </button>
        )}
        <button className="btn small" onClick={() => void mark(at)}>
          {tx('標記待修改')}
        </button>
      </div>
    )
  );
  const lists = (
    <>
      {doors.length > 0 && (
        <div className="map-card">
          <h4>{tx('出入口')}</h4>
          {doors.map(([id, p]) => (
            <div key={id} className="map-line">
              <button className="map-line-main" onClick={() => select(p)}>
                <Glyph name={p.kind} className="is-exit" />
                <span className="ellipsis">{p.name || KIND_NAME[p.kind]}</span>
              </button>
              {p.to && space.objects.get(p.to.map) ? (
                <button className="map-line-to ellipsis" onClick={() => openObject(p.to!.map)}>
                  → {nameOf(p.to.map)}
                </button>
              ) : (
                <button className="map-line-to muted" onClick={() => (p.kind === 'fall' ? setFall(p) : setDoor(id))}>
                  {tx('還沒選')}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {things.length > 0 && (
        <div className="map-card">
          <h4>{tx('互動點')}</h4>
          {things.map(([id, p]) => (
            <button key={id} className="map-line map-line-main" onClick={() => select(p)}>
              <Glyph name={p.kind} className="is-point" />
              <span className="ellipsis">{p.name || KIND_NAME[p.kind]}</span>
            </button>
          ))}
        </div>
      )}
      {notes.length > 0 && (
        <div className="map-card">
          <h4>
            <span className="map-fix-dot" /> {tx('待修改')} {Object.keys(map.notes).length}
          </h4>
          {notes.map(([id, n]) => (
            <div key={id} className={`map-line ${id in ticked ? 'done' : ''}`}>
              <button className={`checkbox ${id in ticked ? 'on' : ''}`} role="checkbox" aria-checked={id in ticked} aria-label={tx('改好了：{0}', n.text)} onClick={() => tick(id, n)}>
                {id in ticked && <Icon name="check" size={12} />}
              </button>
              <button className="map-line-main" onClick={() => select(n)}>
                <span>{n.text}</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );

  const walkButton = (
    <button className={`btn ${walker ? 'primary' : ''}`} onClick={walker ? stopWalk : startWalk}>
      <Glyph name="walk" size={16} /> {walker ? tx('停止走動') : tx('走走看')}
    </button>
  );
  const moreButton = (
    <button className="icon-btn" aria-label={tx('地圖的更多選項')} title={tx('地圖的更多選項')} onClick={more.open}>
      <Icon name="more" />
    </button>
  );
  const linked = new Set(doors.flatMap(([, p]) => (p.to && p.to.map !== obj.id && space.objects.get(p.to.map) ? [p.to.map] : []))).size;

  return (
    <section className="map-editor" aria-label={tx('地圖')}>
      <div className="map-bar">
        <span className="muted map-meta">
          {map.w} × {map.h}
          {linked > 0 && `${tx('，')}${tx('連到 {0} 張地圖', linked)}`}
        </span>
        <span className="grow" />
        <button className={`btn map-draw ${walker ? '' : 'primary'}`} onClick={() => setFull(true)}>
          <Glyph name="pen" size={16} /> {tx('畫地圖')}
        </button>
        {walkButton}
        <button
          className="btn"
          onClick={() => {
            showOnOverview(obj.id);
            navigate({ name: 'maps' });
          }}
        >
          <Glyph name="overview" size={16} /> {tx('總覽圖')}
        </button>
        <button className="icon-btn map-expand" aria-label={tx('放大到整個畫面')} title={tx('放大到整個畫面')} onClick={() => setFull(true)}>
          <Icon name="expand" />
        </button>
        {moreButton}
      </div>
      {!full && !walker && tools}
      <div className="map-row">
        {full ? <div className="map-away" /> : frame}
        {!full && (chosen || doors.length > 0 || things.length > 0 || notes.length > 0) && (
          <div className="map-side">
            {chosen}
            {lists}
          </div>
        )}
      </div>
      {full &&
        createPortal(
          <div className="map-full map-editor" role="dialog" aria-label={tx('畫地圖')}>
            <div className="map-full-head">
              <b className="ellipsis grow">{obj.name || tx('未命名')}</b>
              {walkButton}
              {moreButton}
              <button className="btn primary" onClick={() => setFull(false)}>
                {tx('完成')}
              </button>
            </div>
            <div className="map-full-body">
              {frame}
              {chosen && <div className="map-side">{chosen}</div>}
            </div>
            {!walker && tools}
          </div>,
          document.body,
        )}
      {more.anchor && (
        <Popover anchor={more.anchor} onClose={more.close} width={230}>
          <MenuList
            onClose={more.close}
            items={[
              { label: tx('改大小…'), icon: 'expand', onClick: () => setSizing(true) },
              {
                label: tx('複製成另一個版本…'),
                icon: 'copy',
                onClick: async () => {
                  const name = await appPrompt(tx('新版本的名稱'), tx('{0}（另一個版本）', obj.name || tx('未命名')), { ok: tx('複製') });
                  const c = name?.trim() ? await duplicateObject(obj.id, name.trim()) : undefined;
                  if (c) openObject(c.id);
                },
              },
            ]}
          />
        </Popover>
      )}
      {door && map.points[door] && <DoorDialog obj={obj} map={map} id={door} onClose={() => setDoor(null)} onDone={(c) => void edit.change(c)} />}
      {fall && <DoorDialog obj={obj} map={map} id={fallAt(map, fall.x, fall.y)?.[0] ?? newId('pt')} fall={fall} onClose={() => setFall(null)} onDone={(c) => void edit.change(c)} />}
      {sizing && <SizeDialog map={map} onClose={() => setSizing(false)} onDone={(size, across, down) => void edit.change(resizeChange(obj.id, map, resizeMap(map, size, across, down), get))} />}
    </section>
  );
}

function SizeDialog({ map, onDone, onClose }: { map: ReturnType<typeof readMap>; onDone: (size: { w: number; h: number }, across: Keep, down: Keep) => void; onClose: () => void }) {
  const [w, setW] = useState(String(map.w));
  const [h, setH] = useState(String(map.h));
  const [keep, setKeep] = useState<[Keep, Keep]>(['start', 'start']);
  const size = { w: clampSide(Number(w)), h: clampSide(Number(h)) };
  const next = resizeMap(map, size, keep[0], keep[1]);
  const lost = Object.keys(map.points).length - Object.keys(next.points).length;
  const cells = (m: { rows: string[] }) => m.rows.reduce((n, r) => n + r.replace(/ /g, '').length, 0);
  const cut = lost > 0 || cells(next) < cells(map);
  const at: Keep[] = ['start', 'middle', 'end'];
  const side = (value: string, set: (v: string) => void, label: string, is: number) => (
    <label className="field">
      <span>{label}</span>
      <input className="input" type="number" inputMode="numeric" min={MIN_SIDE} max={MAX_SIDE} value={value} onChange={(e) => set(e.target.value)} onBlur={() => set(String(is))} />
    </label>
  );
  return (
    <Modal title={tx('地圖大小')} onClose={onClose}>
      <form
        className="map-size"
        onSubmit={(e) => {
          e.preventDefault();
          onDone(size, keep[0], keep[1]);
          onClose();
        }}
      >
        <div className="map-size-row">
          {side(w, setW, tx('寬（格）'), size.w)}
          {side(h, setH, tx('高（格）'), size.h)}
          <div className="field">
            <span>{tx('原本的圖放在')}</span>
            <div className="map-keep" role="radiogroup" aria-label={tx('原本的圖放在')}>
              {at.flatMap((down, y) =>
                at.map((across, x) => (
                  <button
                    key={`${across}${down}`}
                    type="button"
                    role="radio"
                    aria-checked={keep[0] === across && keep[1] === down}
                    aria-label={KEEP_NAME[y * 3 + x]}
                    className={keep[0] === across && keep[1] === down ? 'on' : ''}
                    onClick={() => setKeep([across, down])}
                  />
                )),
              )}
            </div>
          </div>
        </div>
        <p className="muted small">{tx('寬和高都是 {0} 到 {1} 格。沒畫的格子算地圖外，所以形狀不用是方的。', MIN_SIDE, MAX_SIDE)}</p>
        {cut && <p className="map-warn small">{lost ? tx('有些格子和 {0} 個互動點放不下，會被裁掉（可以復原）。', lost) : tx('有些畫好的格子放不下，會被裁掉（可以復原）。')}</p>}
        <div className="row gap end dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            {tx('取消')}
          </button>
          <button className="btn primary">{tx('套用')}</button>
        </div>
      </form>
    </Modal>
  );
}
