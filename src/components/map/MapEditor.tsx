// 地圖: the map on its page. Drawn on with the tools (on a phone over the whole screen, tools at the
// bottom), with what is on it beside it; 走走看 walks through it and its doors.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { EyesObject, Id, MapNote, MapPoint as Point } from '../../db/schema';
import { setMapNote } from '../../db/maps';
import { duplicateObject } from '../../db/repo';
import { newId } from '../../lib/id';
import {
  blocked, cellAt, clampSide, inside, KIND_NAME, landing, MAX_SIDE, MIN_SIDE, paintChange, pointAt, pointChange, readMap, removeChange, resizeChange, resizeMap, startSpot, wayTo,
  type Cell, type Keep, type Spot,
} from '../../lib/map';
import { useBackClose } from '../../state/backClose';
import { navigate, openObject } from '../../state/router';
import { useSpace } from '../../state/space';
import { useUI } from '../../state/ui';
import { Icon, MenuList, Modal, Popover, usePopover } from '../common';
import { appPrompt } from '../dialogs';
import { DoorDialog } from './DoorDialog';
import { Glyph, type GlyphName } from './draw';
import { MapCanvas, type Tool } from './MapCanvas';
import { MapPoint } from './MapPoint';
import { showOnOverview } from './MapOverview';
import { useMapEdit } from './useMapEdit';
import { tx } from '../../i18n';

const CELL_NAME: [Cell, string][] = [
  ['.', tx('空地')],
  ['#', tx('牆')],
  ['+', tx('門')],
  ['T', tx('障礙物')],
  ['~', tx('水')],
  [' ', tx('擦掉')],
];
const KINDS: Point['kind'][] = ['npc', 'item', 'note', 'exit'];
const STEP_MS = 70;
const KEEP_NAME = [tx('左上'), tx('正上'), tx('右上'), tx('正左'), tx('正中'), tx('正右'), tx('左下'), tx('正下'), tx('右下')];

/** Gone through a door: where one comes out in the map being opened. */
let arriving: { map: Id; at: Spot; full: boolean } | null = null;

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
  const [door, setDoor] = useState<Id | null>(null);
  const [sizing, setSizing] = useState(false);
  /** Where `@` is, in 走走看, and what it stands before. */
  const [walker, setWalker] = useState<Spot | null>(came?.at ?? null);
  const [met, setMet] = useState<Id | null>(null);
  const [ticked, setTicked] = useState<Record<Id, MapNote>>({});
  const more = usePopover();
  useEffect(() => {
    arriving = null;
  }, []);

  useBackClose(full, () => setFull(false));
  const here = at && pointAt(map, at.x, at.y);
  const get = (id: Id) => (id === obj.id ? { ...obj, mapPoints: map.points } : space.objects.get(id));
  const nameOf = (id: Id) => space.objects.get(id)?.name || tx('未命名');
  const doors = Object.entries(map.points).filter(([, p]) => p.kind === 'exit');
  const things = Object.entries(map.points).filter(([, p]) => p.kind !== 'exit');
  const notes = Object.entries({ ...ticked, ...map.notes }).sort((a, b) => a[1].at - b[1].at);

  // ---- drawing
  const pick = (t: Tool) => {
    setTool(t);
    setMet(null);
    if (t.do !== 'select') setAt(null);
  };
  const chooseCell = (c: Cell) => {
    setCell(c);
    pick({ do: tool.do === 'box' || tool.do === 'fill' ? tool.do : 'pen', cell: c });
  };
  const put = (kind: Point['kind'], spot: Spot) => {
    const id = newId('pt');
    const c = pointChange(obj.id, map, id, { kind, name: '', text: '', x: spot.x, y: spot.y }, spot);
    if (!c) return toast(tx('這一格已經有東西了'));
    void edit.change(c);
    pick({ do: 'select' });
    setAt(spot);
    if (kind === 'exit') setDoor(id);
    else setFresh(id);
  };
  const moveTo = (id: Id, spot: Spot) => {
    const c = map.points[id] && pointChange(obj.id, map, id, map.points[id], spot);
    if (!c) return toast(tx('這一格已經有東西了'));
    void edit.change(c);
    pick({ do: 'select' });
    setAt(spot);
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
  };
  const startWalk = () => {
    const from = here && here[1].kind === 'exit' ? at : at && !blocked(map, at.x, at.y) ? at : startSpot(map);
    if (!from) return toast(tx('先畫一些空地，才有地方可以走'));
    pick({ do: 'select' });
    setAt(null);
    setWalker(from);
  };
  const goThrough = (p: Point) => {
    const target = p.to && get(p.to.map);
    if (!target || target.isArchived) return;
    const spot = landing(p, target.id === obj.id ? map : readMap(target));
    setMet(null);
    if (target.id === obj.id) return setWalker(spot);
    arriving = { map: target.id, at: spot, full };
    openObject(target.id);
  };
  /** Before something, or on an exit. */
  const meet = (id: Id) => {
    const p = map.points[id];
    const target = p?.to && get(p.to.map);
    if (p.kind === 'exit' && target && !target.isArchived && !p.cond) goThrough(p);
    else setMet(id);
  };
  const step = (dx: number, dy: number) => {
    if (!walker) return;
    clearTimeout(steps.current);
    const to = { x: walker.x + dx, y: walker.y + dy };
    if (!inside(map, to.x, to.y)) return;
    const on = pointAt(map, to.x, to.y);
    setMet(null);
    if (!blocked(map, to.x, to.y)) setWalker(to);
    if (on) meet(on[0]);
  };
  const walkTo = (to: Spot) => {
    if (!walker) return;
    clearTimeout(steps.current);
    const way = wayTo(map, walker, to);
    const on = pointAt(map, to.x, to.y);
    if (!way) return;
    if (!way.length) return void (on && meet(on[0]));
    setMet(null);
    // Up to something, not onto it.
    const go = on && on[1].kind !== 'exit' ? way.slice(0, -1) : way;
    const still = document.documentElement.dataset.motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches;
    const next = (i: number) => {
      if (i >= go.length) return void (on && meet(on[0]));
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
      if (key === 'y' || e.shiftKey) edit.redo();
      else edit.undo();
      return;
    }
    if (mod) return;
    const dir = walker && { arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1], arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] }[key];
    if (dir) {
      e.preventDefault();
      step(dir[0], dir[1]);
    } else if (key === 'escape' && (walker || (near && (tool.do !== 'select' || at || full)))) {
      e.preventDefault();
      if (walker) stopWalk();
      else if (tool.do !== 'select') pick({ do: 'select' });
      else if (at) setAt(null);
      else setFull(false);
    } else if (near && here && (key === 'delete' || key === 'backspace')) {
      e.preventDefault();
      remove(here[0]);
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
    if (tool.do === 'move') return moveTo(tool.id, spot);
    setFresh(null);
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
        {button('undo', tx('復原'), false, () => edit.undo(), { disabled: !edit.canUndo })}
        {button('redo', tx('重做'), false, () => edit.redo(), { disabled: !edit.canRedo })}
      </div>
      <div className="map-tool-row scrolls" role="toolbar" aria-label={tx('格子與互動點')}>
        {CELL_NAME.map(([c, label]) => button(c, label, 'cell' in tool && tool.cell === c, () => chooseCell(c)))}
        <span className="map-sep" />
        {KINDS.map((k) => button(k, KIND_NAME[k], tool.do === 'put' && tool.kind === k, () => pick({ do: 'put', kind: k }), { className: k === 'exit' ? 'is-exit' : 'is-point' }))}
      </div>
    </div>
  );
  const tip =
    tool.do === 'put'
      ? tx('點一格，放上{0}', KIND_NAME[tool.kind])
      : tool.do === 'move'
        ? tx('點一格，把它移過去')
        : tool.do === 'box' && tool.cell === '#'
          ? tx('拖曳出一個房間：四邊是牆，裡面是空地')
          : tool.do === 'fill'
            ? tx('點一下，填滿相連的同一種格子')
            : tool.do !== 'select' && full
              ? tx('單指畫，雙指移動和縮放')
              : '';
  const blank = !map.rows.some((r) => r.trim()) && !Object.keys(map.points).length;
  const m = met ? map.points[met] : undefined;
  const page = m?.targetId ? space.objects.get(m.targetId) : undefined;
  const through = m?.to ? get(m.to.map) : undefined;

  const frame: ReactNode = (
    <div className="map-stage">
      <MapCanvas
        map={map}
        tool={walker ? { do: 'select' } : tool}
        full={full}
        grid={!walker}
        selected={at}
        walker={walker}
        label={tx('地圖：{0}', obj.name || tx('未命名'))}
        onTap={onTap}
        onPaint={(cells) => void edit.change(paintChange(obj.id, map, cells))}
        onDrag={walker ? undefined : moveTo}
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
      {tip && !walker && <div className="map-tip">{tip}</div>}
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
          {m.kind === 'exit' && (!through || through.isArchived) && <p className="muted">{tx('這個出入口還沒有通往任何地圖。')}</p>}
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
    </div>
  );

  const select = (spot: Spot) => {
    if (walker) stopWalk();
    pick({ do: 'select' });
    setFresh(null);
    setAt(spot);
  };
  const chosen = at && !walker && (
    here ? (
      <MapPoint
        key={here[0]}
        obj={obj}
        id={here[0]}
        p={here[1]}
        fresh={fresh === here[0]}
        onDoor={() => setDoor(here[0])}
        onGo={() => openObject(here[1].to!.map)}
        onMove={() => pick({ do: 'move', id: here[0] })}
        onMark={() => void mark(at)}
        onRemove={() => remove(here[0])}
      />
    ) : (
      <div className="map-card map-cell">
        <span className="grow">{cellAt(map, at.x, at.y) === ' ' ? tx('地圖外') : CELL_NAME.find(([c]) => c === cellAt(map, at.x, at.y))![1]}</span>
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
                <Glyph name="exit" className="is-exit" />
                <span className="ellipsis">{p.name || KIND_NAME.exit}</span>
              </button>
              {p.to && space.objects.get(p.to.map) ? (
                <button className="map-line-to ellipsis" onClick={() => openObject(p.to!.map)}>
                  → {nameOf(p.to.map)}
                </button>
              ) : (
                <button className="map-line-to muted" onClick={() => setDoor(id)}>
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
