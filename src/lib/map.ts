// 地圖: a floor plan of cells, seen from above, with things on it and doors to other maps.
// Everything here works on a map as it is read from its object (see readMap), nothing is saved.
import type { Block, EyesObject, Id, MapNote, MapPoint } from '../db/schema';
import { escapeHtml } from './sanitize';
import { tx } from '../i18n';

/** What a cell is, as it is kept: outside the map, floor, wall, door, window, obstacle, one that can be broken, water, 塌陷地帶. */
export type Cell = ' ' | '.' | '#' | '+' | '=' | 'T' | '%' | '~' | 'v';
export const MIN_SIDE = 4;
export const MAX_SIDE = 128;

export interface Size {
  w: number;
  h: number;
}
export interface Spot {
  x: number;
  y: number;
}
export interface GameMap extends Size {
  /** `h` rows of `w` cells. */
  rows: string[];
  points: Record<Id, MapPoint>;
  notes: Record<Id, MapNote>;
}
type MapFields = Pick<EyesObject, 'mapSize' | 'mapRows' | 'mapPoints' | 'mapNotes'>;

export const clampSide = (n: number): number => Math.min(MAX_SIDE, Math.max(MIN_SIDE, Math.round(n) || MIN_SIDE));

export const emptyMap = (w = 32, h = 20): GameMap => ({ w, h, rows: Array<string>(h).fill(' '.repeat(w)), points: {}, notes: {} });

/** The map of an object. (What another version of EYES wrote may not fit: it is made to. Cells only it knows stay as they are.) */
export function readMap(o: MapFields): GameMap {
  const w = clampSide(o.mapSize?.w ?? 32);
  const h = clampSide(o.mapSize?.h ?? 20);
  const rows = Array.from({ length: h }, (_, y) => (o.mapRows?.[y] ?? '').replace(/[^ -~]/g, ' ').padEnd(w).slice(0, w));
  return { w, h, rows, points: o.mapPoints ?? {}, notes: o.mapNotes ?? {} };
}

const orNone = <T>(r: Record<string, T>): Record<string, T> | undefined => (Object.keys(r).length ? r : undefined);
/** Rows as they are kept: by number, without the empty ones. */
export const rowsField = (rows: string[]): Record<string, string> | undefined =>
  orNone(Object.fromEntries(rows.flatMap((r, y) => (r.trimEnd() ? [[String(y), r.trimEnd()]] : []))));
/** A map as an object keeps it. */
export const mapFields = (m: GameMap): MapFields => ({ mapSize: { w: m.w, h: m.h }, mapRows: rowsField(m.rows), mapPoints: orNone(m.points), mapNotes: orNone(m.notes) });
/** An object's map alone. */
export const mapPart = (o: MapFields): MapFields => ({ mapSize: o.mapSize, mapRows: o.mapRows, mapPoints: o.mapPoints, mapNotes: o.mapNotes });

export const inside = (m: Size, x: number, y: number): boolean => x >= 0 && y >= 0 && x < m.w && y < m.h;
export const cellAt = (m: GameMap, x: number, y: number): Cell => (inside(m, x, y) ? (m.rows[y][x] as Cell) : ' ');
const shift = (s: Spot, dx: number, dy: number): Spot => ({ x: s.x + dx, y: s.y + dy });
const spotKey = (x: number, y: number) => y * 4096 + x;

/** All the cells something is on, its own first. */
export const spotsOf = (p: Pick<MapPoint, 'x' | 'y' | 'cells'>): Spot[] => [{ x: p.x, y: p.y }, ...(p.cells ?? []).map(([dx, dy]) => shift(p, dx, dy))];
/** Something put on other cells: on its own as long as that is one of them. */
function onSpots(p: MapPoint, spots: Spot[]): MapPoint {
  const own = spots.find((s) => s.x === p.x && s.y === p.y) ?? spots[0];
  const { cells: _, ...rest } = p;
  const cells = spots.filter((s) => s !== own).map((s): [number, number] => [s.x - own.x, s.y - own.y]);
  return { ...rest, x: own.x, y: own.y, ...(cells.length ? { cells } : {}) };
}

/** What is on a cell. (Not where a 塌陷地帶 leads, which is said of all of it: see fallAt.) */
// (Looked up for every cell on the way somewhere: once for each state of the points.)
const byCell = new WeakMap<GameMap['points'], Map<number, [Id, MapPoint]>>();
export function pointAt(m: GameMap, x: number, y: number): [Id, MapPoint] | undefined {
  let on = byCell.get(m.points);
  if (!on) {
    on = new Map();
    for (const e of Object.entries(m.points)) if (e[1].kind !== 'fall') for (const s of spotsOf(e[1])) if (!on.has(spotKey(s.x, s.y))) on.set(spotKey(s.x, s.y), e);
    byCell.set(m.points, on);
  }
  return on.get(spotKey(x, y));
}

/** All of a 塌陷地帶. */
const fallSpots = (m: GameMap, p: Spot): Spot[] => (cellAt(m, p.x, p.y) === 'v' ? areaSpots(m, p.x, p.y) : []);
/** What says where a 塌陷地帶 leads, for any cell of it. */
export function fallAt(m: GameMap, x: number, y: number): [Id, MapPoint] | undefined {
  if (cellAt(m, x, y) !== 'v') return;
  const falls = Object.entries(m.points).filter(([, p]) => p.kind === 'fall');
  if (!falls.length) return;
  const area = new Set(areaSpots(m, x, y).map((s) => spotKey(s.x, s.y)));
  return falls.find(([, p]) => area.has(spotKey(p.x, p.y)));
}

/** A wall with nothing but walls and outside around it: drawn faintly. */
export function deepWall(m: GameMap, x: number, y: number): boolean {
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const c = cellAt(m, x + dx, y + dy);
      if (c !== '#' && c !== ' ') return false;
    }
  return true;
}

// ---- drawing

/** The cells from one to another, in a line without gaps. */
export function lineSpots(a: Spot, b: Spot): Spot[] {
  const n = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
  return Array.from({ length: n + 1 }, (_, i) => ({ x: Math.round(a.x + ((b.x - a.x) * i) / (n || 1)), y: Math.round(a.y + ((b.y - a.y) * i) / (n || 1)) }));
}

/** 方框 between two corners: walls make a room (walls around, floor inside), anything else fills it. */
export function boxCells(a: Spot, b: Spot, cell: Cell): [number, number, Cell][] {
  const [x0, x1] = [Math.min(a.x, b.x), Math.max(a.x, b.x)];
  const [y0, y1] = [Math.min(a.y, b.y), Math.max(a.y, b.y)];
  const out: [number, number, Cell][] = [];
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) out.push([x, y, cell === '#' && x > x0 && x < x1 && y > y0 && y < y1 ? '.' : cell]);
  return out;
}

/** 填滿: the cells of the same kind joined to one (side by side, not at the corners). */
export function areaSpots(m: GameMap, x: number, y: number): Spot[] {
  if (!inside(m, x, y)) return [];
  const kind = cellAt(m, x, y);
  const seen = new Uint8Array(m.w * m.h);
  const out: Spot[] = [{ x, y }];
  seen[y * m.w + x] = 1;
  for (let i = 0; i < out.length; i++)
    for (const [dx, dy] of SIDES) {
      const [nx, ny] = [out[i].x + dx, out[i].y + dy];
      if (!inside(m, nx, ny) || seen[ny * m.w + nx] || cellAt(m, nx, ny) !== kind) continue;
      seen[ny * m.w + nx] = 1;
      out.push({ x: nx, y: ny });
    }
  return out;
}
const SIDES = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/** Rows with some cells replaced. */
export function paintRows(rows: string[], cells: [number, number, Cell][]): string[] {
  const out = [...rows];
  const open = new Map<number, string[]>();
  for (const [x, y, c] of cells) {
    if (rows[y] === undefined || x < 0 || x >= rows[y].length) continue;
    if (!open.has(y)) open.set(y, [...rows[y]]);
    open.get(y)![x] = c;
  }
  for (const [y, r] of open) out[y] = r.join('');
  return out;
}

/** Where the cell an old map's corner goes when its size changes: 左上 / 置中 / 右下 keep that part in place. */
export type Keep = 'start' | 'middle' | 'end';
/** A map in another size, with what no longer fits in it left out. */
export function resizeMap(m: GameMap, size: Size, across: Keep = 'start', down: Keep = 'start'): GameMap {
  const by = (was: number, is: number, keep: Keep) => (keep === 'start' ? 0 : keep === 'end' ? is - was : Math.floor((is - was) / 2));
  const [dx, dy] = [by(m.w, size.w, across), by(m.h, size.h, down)];
  const rows = Array.from({ length: size.h }, (_, y) => Array.from({ length: size.w }, (_x, x) => cellAt(m, x - dx, y - dy)).join(''));
  const moved = <T extends Spot>(r: Record<Id, T>, to: (p: T) => T | null) => Object.fromEntries(Object.entries(r).flatMap(([id, p]) => (to(p) ? [[id, to(p)!]] : []))) as Record<Id, T>;
  const points = moved(m.points, (p) => {
    let is = { ...p, ...shift(p, dx, dy) };
    if (p.kind === 'fall' && !inside(size, is.x, is.y)) {
      const left = fallSpots(m, p).find((s) => inside(size, s.x + dx, s.y + dy));
      if (left) is = { ...is, ...shift(left, dx, dy) };
    }
    const fit = spotsOf(is).filter((s) => inside(size, s.x, s.y));
    return fit.length ? (fit.length === spotsOf(is).length ? is : onSpots(is, fit)) : null;
  });
  return { ...size, rows, points, notes: moved(m.notes, (n) => (inside(size, n.x + dx, n.y + dy) ? { ...n, ...shift(n, dx, dy) } : null)) };
}

/** What stands under something put on a cell: a door in a wall, floor where there was no place for it. */
export function groundFor(kind: MapPoint['kind'], cell: Cell): Cell {
  if (kind === 'exit') return cell === '.' ? '.' : '+';
  return cell === ' ' || cell === '#' ? '.' : cell;
}

// ---- walking

/** What is in the way of `@` on a cell: the cell itself, or something on it to look at. (Exits are walked onto.) */
export function blocked(m: GameMap, x: number, y: number): boolean {
  const p = pointAt(m, x, y);
  if (p) return p[1].kind !== 'exit';
  const c = cellAt(m, x, y);
  return c !== '.' && c !== '+' && c !== 'v';
}

/** The way from one cell to another, without the first. It may end on something to look at or to break, which is in the way. Null when there is none. */
export function wayTo(m: GameMap, from: Spot, to: Spot): Spot[] | null {
  if (!inside(m, to.x, to.y)) return null;
  const at = (x: number, y: number) => y * m.w + x;
  // (Any cell of a thing will do.)
  const thing = pointAt(m, to.x, to.y);
  const goals = new Set((thing ? spotsOf(thing[1]) : [to]).map((s) => at(s.x, s.y)));
  let goal = goals.has(at(from.x, from.y)) ? at(from.x, from.y) : -1;
  const came = new Int32Array(m.w * m.h).fill(-1);
  const start = at(from.x, from.y);
  came[start] = start;
  const line = [start];
  for (let i = 0; i < line.length && goal < 0; i++) {
    const here = line[i];
    // (Through an exit or a 塌陷地帶 there is no way on: they lead to another map.)
    const [hx, hy] = [here % m.w, Math.floor(here / m.w)];
    if (here !== start && (pointAt(m, hx, hy) || cellAt(m, hx, hy) === 'v')) continue;
    for (const [dx, dy] of SIDES) {
      const [x, y] = [hx + dx, hy + dy];
      if (!inside(m, x, y) || came[at(x, y)] >= 0) continue;
      if (blocked(m, x, y) && !(goals.has(at(x, y)) && (thing || cellAt(m, x, y) === '%'))) continue;
      came[at(x, y)] = here;
      if (goals.has(at(x, y)) && goal < 0) goal = at(x, y);
      line.push(at(x, y));
    }
  }
  if (goal < 0) return null;
  const way: Spot[] = [];
  for (let c = goal; c !== start; c = came[c]) way.unshift({ x: c % m.w, y: Math.floor(c / m.w) });
  return way;
}

/** Where `@` begins: an exit, else the floor nearest the middle. */
export function startSpot(m: GameMap): Spot | null {
  const door = Object.values(m.points).find((p) => p.kind === 'exit');
  if (door) return { x: door.x, y: door.y };
  let best: Spot | null = null;
  let near = Infinity;
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++) {
      const d = (x - m.w / 2) ** 2 + (y - m.h / 2) ** 2;
      if (d < near && !blocked(m, x, y) && cellAt(m, x, y) !== 'v') [best, near] = [{ x, y }, d];
    }
  return best;
}

// ---- doors

/** Where one comes out through an exit in the map it leads to. */
export function landing(door: MapPoint, target: GameMap): Spot {
  const there = door.to?.point ? target.points[door.to.point] : undefined;
  if (there) return { x: there.x, y: there.y };
  if (door.to?.x !== undefined && door.to.y !== undefined && inside(target, door.to.x, door.to.y)) return { x: door.to.x, y: door.to.y };
  return startSpot(target) ?? { x: Math.floor(target.w / 2), y: Math.floor(target.h / 2) };
}

/** The side of its map a door is at. */
function sideOf(m: Size, p: Spot): 'left' | 'right' | 'up' | 'down' {
  const [x, y] = [(p.x + 0.5) / m.w - 0.5, (p.y + 0.5) / m.h - 0.5];
  return Math.abs(x) > Math.abs(y) ? (x < 0 ? 'left' : 'right') : y < 0 ? 'up' : 'down';
}

/** Where a new door most likely comes out: at the side across from it (out on the right, in on the left). */
export function acrossFrom(m: Size, p: Spot, target: GameMap): Spot {
  const rel = (v: number, was: number, is: number) => Math.min(is - 1, Math.max(0, Math.round(((v + 0.5) / was) * is - 0.5)));
  const side = sideOf(m, p);
  // The outermost cells with something on them, in a map that has any.
  let [x0, y0, x1, y1] = [target.w, target.h, -1, -1];
  target.rows.forEach((r, y) =>
    [...r].forEach((c, x) => {
      if (c === ' ') return;
      [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
    }),
  );
  if (x1 < 0) [x0, y0, x1, y1] = [0, 0, target.w - 1, target.h - 1];
  const x = x0 + rel(p.x, m.w, x1 - x0 + 1);
  const y = y0 + rel(p.y, m.h, y1 - y0 + 1);
  return side === 'left' ? { x: x1, y } : side === 'right' ? { x: x0, y } : side === 'up' ? { x, y: y1 } : { x, y: y0 };
}

/** Where one most likely comes down: right below, else where there is floor. */
export function below(p: Spot, target: GameMap): Spot {
  const here = { x: Math.min(p.x, target.w - 1), y: Math.min(p.y, target.h - 1) };
  return (blocked(target, here.x, here.y) ? startSpot(target) : null) ?? here;
}

/** The exit of the other map that leads back through this one. */
export function wayBack(mapId: Id, id: Id, door: MapPoint | undefined, target: MapFields | undefined): [Id, MapPoint] | undefined {
  const other = door?.to?.point;
  const p = other ? target?.mapPoints?.[other] : undefined;
  return p?.to?.map === mapId && p.to.point === id ? [other!, p] : undefined;
}

// ---- as text (the exports, 版本記錄)

const LETTER: Record<MapPoint['kind'], string> = { npc: 'N', item: 'I', object: 'O', note: '?', exit: '>', fall: 'v' };
export const KIND_NAME: Record<MapPoint['kind'], string> = { npc: 'NPC', item: tx('道具'), object: tx('物件'), note: tx('描述'), exit: tx('出入口'), fall: tx('塌陷地帶') };

/** What leads to another map. */
export const leads = (p: MapPoint): boolean => p.kind === 'exit' || p.kind === 'fall';

/** The map drawn in letters, without the empty space around it. */
export function mapText(m: GameMap): string {
  const rows = m.rows.map((r) => [...r].map((c) => (c === '.' ? ' ' : c)));
  for (const p of Object.values(m.points)) for (const s of p.kind === 'fall' ? [] : spotsOf(p)) if (inside(m, s.x, s.y)) rows[s.y][s.x] = LETTER[p.kind] ?? '?';
  const lines = rows.map((r) => r.join('').trimEnd());
  while (lines.length && !lines[0]) lines.shift();
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  const left = Math.min(...lines.filter(Boolean).map((l) => l.length - l.trimStart().length));
  return lines.map((l) => l.slice(Number.isFinite(left) ? left : 0)).join('\n');
}

/** A map object with its picture and points written out before its text, for where there are no maps. */
export function withMapText(o: EyesObject, nameOf: (id: Id) => string | undefined): EyesObject {
  if (!o.mapSize) return o;
  const m = readMap(o);
  const page = (id: Id) => {
    const name = nameOf(id);
    return name === undefined ? '' : `<span data-mention="${escapeHtml(id)}" contenteditable="false">${escapeHtml(name || tx('未命名'))}</span>`;
  };
  const line = (id: string, text: string): Block => ({ id: `${o.id}-map-${id}`, type: 'bullet', text });
  const points = Object.entries(m.points).map(([id, p]) => {
    const to = leads(p) ? p.to?.map : p.targetId;
    const link = to ? page(to) : '';
    const words = [p.text, p.cond ? tx('條件：{0}', p.cond) : ''].filter(Boolean).join(' ');
    return line(id, `<b>${LETTER[p.kind] === '>' ? '&gt;' : LETTER[p.kind]} ${escapeHtml(p.name || KIND_NAME[p.kind])}</b>${words ? `${tx('：')}${escapeHtml(words)}` : ''}${link ? ` → ${link}` : ''}`);
  });
  const notes = Object.entries(m.notes).map(([id, n]) => line(id, `${tx('待修改')}${tx('：')}${escapeHtml(n.text)}`));
  const text = mapText(m);
  return { ...o, blocks: [...(text ? [{ id: `${o.id}-map`, type: 'code', text: escapeHtml(text) } as Block] : []), ...points, ...notes, ...o.blocks] };
}

// ---- 總覽圖

export interface Passage {
  a: Id;
  b: Id;
  /** The names of the doors between them. */
  names: string[];
  /** Only from `a` to `b`. */
  oneWay: boolean;
}

/** The ways between maps, each pair of maps once. */
export function passages(maps: Pick<EyesObject, 'id' | 'mapPoints'>[]): Passage[] {
  const known = new Set(maps.map((m) => m.id));
  const found = new Map<string, Passage>();
  for (const m of maps)
    for (const p of Object.values(m.mapPoints ?? {})) {
      const to = p.to?.map;
      if (!leads(p) || !to || to === m.id || !known.has(to)) continue;
      const back = found.get(`${to}|${m.id}`);
      if (back) back.oneWay = false;
      const way = back ?? found.get(`${m.id}|${to}`) ?? { a: m.id, b: to, names: [], oneWay: true };
      if (!back) found.set(`${m.id}|${to}`, way);
      if (p.name && !way.names.includes(p.name)) way.names.push(p.name);
    }
  return [...found.values()];
}

/** Places for maps on the overview, in columns and rows: each beside those it leads to, on the side its door is at. */
export function layOut(maps: Pick<EyesObject, 'id' | 'mapSize' | 'mapPoints'>[], first?: Id): Map<Id, Spot> {
  const byId = new Map(maps.map((m) => [m.id, m]));
  const near = new Map<Id, [Id, ReturnType<typeof sideOf>][]>(maps.map((m) => [m.id, []]));
  const across = { left: 'right', right: 'left', up: 'down', down: 'up' } as const;
  for (const m of maps)
    for (const p of Object.values(m.mapPoints ?? {})) {
      const to = leads(p) ? p.to?.map : undefined;
      if (!to || to === m.id || !byId.has(to)) continue;
      const side = p.kind === 'fall' ? 'down' : sideOf(m.mapSize ?? { w: 32, h: 20 }, p);
      near.get(m.id)!.push([to, side]);
      near.get(to)!.push([m.id, across[side]]);
    }
  const out = new Map<Id, Spot>();
  const taken = new Set<string>();
  const place = (id: Id, want: Spot) => {
    // The free place nearest to the one wanted.
    for (let r = 0; ; r++)
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || taken.has(`${want.x + dx},${want.y + dy}`)) continue;
          taken.add(`${want.x + dx},${want.y + dy}`);
          out.set(id, { x: want.x + dx, y: want.y + dy });
          return;
        }
  };
  const order = [...maps].sort((a, b) => Number(b.id === first) - Number(a.id === first) || near.get(b.id)!.length - near.get(a.id)!.length);
  let alone = 0;
  for (const m of order) {
    if (out.has(m.id)) continue;
    const under = out.size ? Math.max(...[...out.values()].map((s) => s.y)) : -1;
    if (near.get(m.id)!.length || !out.size) {
      place(m.id, { x: 0, y: under + (out.size ? 2 : 1) });
      alone = 0;
    } else {
      // Maps that lead nowhere, side by side.
      const left = Math.min(...[...out.values()].map((s) => s.x));
      place(m.id, { x: left + (alone % 4), y: alone % 4 ? under : under + 1 });
      alone++;
      continue;
    }
    const line = [m.id];
    for (let i = 0; i < line.length; i++) {
      const at = out.get(line[i])!;
      for (const [to, side] of near.get(line[i])!) {
        if (out.has(to)) continue;
        place(to, { x: at.x + (side === 'left' ? -1 : side === 'right' ? 1 : 0), y: at.y + (side === 'up' ? -1 : side === 'down' ? 1 : 0) });
        line.push(to);
      }
    }
  }
  const [x0, y0] = [Math.min(0, ...[...out.values()].map((s) => s.x)), Math.min(0, ...[...out.values()].map((s) => s.y))];
  for (const [id, s] of out) out.set(id, { x: s.x - x0, y: s.y - y0 });
  return out;
}

// ---- what is done to maps, both ways (復原)

/** One thing done in the editor. (A door's other side is on another map.) */
export interface MapChange {
  cells: [map: Id, x: number, y: number, was: Cell, is: Cell][];
  points: [map: Id, id: Id, was: MapPoint | undefined, is: MapPoint | undefined][];
  /** A new size: all of the map, since what is on it moves. */
  whole?: { map: Id; was: GameMap; is: GameMap };
}

/** What it takes to get from a map to the same map as `rows` and `points` have it. */
function difference(map: Id, m: GameMap, rows: string[], points: GameMap['points']): MapChange {
  const is = { ...points };
  // What says where a 塌陷地帶 leads stays with it when its own cell is no longer part of it, and goes with the last of it.
  for (const [id, p] of Object.entries(is)) {
    if (p.kind !== 'fall' || rows[p.y]?.[p.x] === 'v' || cellAt(m, p.x, p.y) !== 'v') continue;
    const left = fallSpots(m, p).find((s) => rows[s.y][s.x] === 'v');
    if (left) is[id] = { ...p, ...left };
    else delete is[id];
  }
  const out: MapChange = { cells: [], points: [] };
  rows.forEach((r, y) => {
    if (r === m.rows[y]) return;
    for (let x = 0; x < m.w; x++) if (r[x] !== m.rows[y][x]) out.cells.push([map, x, y, m.rows[y][x] as Cell, r[x] as Cell]);
  });
  for (const id of new Set([...Object.keys(m.points), ...Object.keys(is)])) if (m.points[id] !== is[id]) out.points.push([map, id, m.points[id], is[id]]);
  return out;
}

/** Cells drawn on. Drawn over with floor (or nothing), a cell is no longer part of the thing it was one cell of. */
export function paintChange(map: Id, m: GameMap, cells: [number, number, Cell][]): MapChange {
  const cleared = new Set(cells.flatMap(([x, y, c]) => (c === '.' || c === ' ' ? [spotKey(x, y)] : [])));
  const points = { ...m.points };
  if (cleared.size)
    for (const [id, p] of Object.entries(points)) {
      if (!p.cells) continue;
      const left = spotsOf(p).filter((s) => !cleared.has(spotKey(s.x, s.y)));
      if (left.length && left.length <= p.cells.length) points[id] = onSpots(p, left);
    }
  return difference(map, m, paintRows(m.rows, cells), points);
}

// ---- several cells at once: moved, erased, made one thing

/** Cells with all of what stands on them, without what is outside the map. */
export function whole(m: GameMap, spots: Spot[]): Spot[] {
  const out = new Map<number, Spot>();
  for (const s of spots) for (const q of [s, ...(pointAt(m, s.x, s.y) ? spotsOf(pointAt(m, s.x, s.y)![1]) : [])]) if (pointAt(m, q.x, q.y) || cellAt(m, q.x, q.y) !== ' ') out.set(spotKey(q.x, q.y), { x: q.x, y: q.y });
  return [...out.values()];
}
/** Whether there is something on a cell that can be moved. */
export const movable = (m: GameMap, s: Spot): boolean => !!pointAt(m, s.x, s.y) || !' .'.includes(cellAt(m, s.x, s.y));

/** As far as cells can be moved without leaving the map. */
export function clampMove(m: Size, spots: Spot[], dx: number, dy: number): Spot {
  const to = (d: number, of: number[], side: number) => Math.min(side - 1 - Math.max(...of), Math.max(-Math.min(...of), d));
  return { x: to(dx, spots.map((s) => s.x), m.w), y: to(dy, spots.map((s) => s.y), m.h) };
}

/** Cells taken up: what of them moves, and the map without it. */
function lift(m: GameMap, picked: Spot[]) {
  const spots = whole(m, picked);
  const taken = new Set(spots.map((s) => spotKey(s.x, s.y)));
  const ids = new Set(spots.flatMap((s) => pointAt(m, s.x, s.y)?.[0] ?? []));
  const near = (s: Spot) => SIDES.map(([dx, dy]) => shift(s, dx, dy));
  const isTaken = (s: Spot) => taken.has(spotKey(s.x, s.y));
  // Floor, and what someone stands on.
  const isGround = (s: Spot) => {
    const p = pointAt(m, s.x, s.y)?.[1];
    return ' .'.includes(cellAt(m, s.x, s.y)) || (!!p && !p.cells?.length && ['npc', 'item', 'note'].includes(p.kind));
  };
  /** The cells joined to some, that are of a kind. */
  const spread = (from: Spot[], of: (s: Spot) => boolean) => {
    const seen = new Set(from.map((s) => spotKey(s.x, s.y)));
    const line = [...from];
    for (const s of line)
      for (const n of near(s)) {
        if (seen.has(spotKey(n.x, n.y)) || !isTaken(n) || !of(n)) continue;
        seen.add(spotKey(n.x, n.y));
        line.push(n);
      }
    return { seen, line };
  };
  // Ground that goes on beyond what is taken stays where it is; ground closed in by it (a room with its walls) goes along. Nothing but ground: then that is what is moved.
  const ground = spots.filter(isGround);
  const bare = spots.every((s) => !movable(m, s));
  const stays = bare ? new Set<number>() : spread(ground.filter((s) => near(s).some((n) => !isTaken(n) && cellAt(m, n.x, n.y) !== ' ')), isGround).seen;
  /** What is left on a cell: the floor (or water) beside it, else nothing. */
  const beside = (s: Spot): Cell | undefined => {
    const cells = near(s).flatMap((n) => (isTaken(n) && !stays.has(spotKey(n.x, n.y)) ? [] : [cellAt(m, n.x, n.y)]));
    return cells.includes('.') ? '.' : cells.includes('~') && cellAt(m, s.x, s.y) !== '#' ? '~' : undefined;
  };
  const done = new Map<number, Cell>();
  for (const s of spots) {
    if (bare || stays.has(spotKey(s.x, s.y)) || done.has(spotKey(s.x, s.y))) continue;
    const c = cellAt(m, s.x, s.y);
    if (c === '#') done.set(spotKey(s.x, s.y), beside(s) ?? ' ');
    else if (!isGround(s)) {
      // (A pile of obstacles leaves floor under all of it.)
      const { line } = spread([s], (n) => !isGround(n) && cellAt(m, n.x, n.y) !== '#');
      const found = line.map(beside).filter(Boolean);
      for (const q of line) done.set(spotKey(q.x, q.y), found.includes('.') ? '.' : (found[0] ?? ' '));
    }
  }
  const left: [number, number, Cell][] = [];
  const carried: [number, number, Cell][] = [];
  for (const s of spots) {
    if (stays.has(spotKey(s.x, s.y))) continue;
    const c = cellAt(m, s.x, s.y);
    const wall = (dx: number, dy: number) => [1, -1].every((d) => cellAt(m, s.x + dx * d, s.y + dy * d) === '#' && !isTaken(shift(s, dx * d, dy * d)));
    left.push([s.x, s.y, (c === '+' || c === '=') && (wall(1, 0) || wall(0, 1)) ? '#' : (done.get(spotKey(s.x, s.y)) ?? ' ')]);
    if (c !== ' ') carried.push([s.x, s.y, c]);
  }
  const moved = new Map(carried.map(([x, y]) => [spotKey(x, y), { x, y }]));
  for (const id of ids) for (const s of spotsOf(m.points[id])) moved.set(spotKey(s.x, s.y), s);
  return { ids, carried, moved: [...moved.values()], rows: paintRows(m.rows, left) };
}

/** What of some cells there is to move. */
export const loose = (m: GameMap, picked: Spot[]): Spot[] => lift(m, picked).moved;

/** Cells moved, with what is on them; null when something else is in the way there. */
export function moveChange(map: Id, m: GameMap, picked: Spot[], dx: number, dy: number): MapChange | null {
  const { moved, ids, carried, rows } = lift(m, picked);
  if (moved.some((s) => !inside(m, s.x + dx, s.y + dy))) return null;
  const points = { ...m.points };
  const put: [number, number, Cell][] = carried.map(([x, y, c]) => [x + dx, y + dy, c]);
  const set = new Set(put.map(([x, y]) => spotKey(x, y)));
  for (const id of ids) {
    points[id] = { ...m.points[id], ...shift(m.points[id], dx, dy) };
    for (const s of spotsOf(points[id])) {
      const there = pointAt(m, s.x, s.y);
      if (there && !ids.has(there[0])) return null;
      const under = rows[s.y][s.x] as Cell;
      if (!set.has(spotKey(s.x, s.y))) put.push([s.x, s.y, groundFor(points[id].kind, under)]);
    }
  }
  if (put.some(([x, y]) => pointAt(m, x, y) && !ids.has(pointAt(m, x, y)![0]))) return null;
  // Where a 塌陷地帶 leads goes with all of it.
  const taken = new Set(moved.map((s) => spotKey(s.x, s.y)));
  for (const [id, p] of Object.entries(points)) {
    const area = p.kind === 'fall' ? fallSpots(m, p) : [];
    if (area.length && area.every((s) => taken.has(spotKey(s.x, s.y)))) points[id] = { ...p, ...shift(p, dx, dy) };
  }
  return difference(map, m, paintRows(rows, put), points);
}

/** Cells erased, with what is on them (and the doors on the other side). */
export function eraseChange(map: Id, m: GameMap, picked: Spot[], maps: Maps): MapChange {
  const { ids, rows } = lift(m, picked);
  const points = Object.fromEntries(Object.entries(m.points).filter(([id]) => !ids.has(id)));
  const out = difference(map, m, rows, points);
  for (const id of ids) for (const back of alsoBack(map, id, m.points[id], maps)) if (!out.points.some((p) => p[0] === back[0] && p[1] === back[1])) out.points.push(back);
  return out;
}

/** Cells made one thing: with the one that is among them already, or a new 物件. Says why not when they cannot be. */
export function mergeChange(map: Id, m: GameMap, picked: Spot[], newId: Id): { id: Id; change: MapChange } | 'two' | 'none' {
  const spots = whole(m, picked);
  const on = [...new Map(spots.flatMap((s) => (pointAt(m, s.x, s.y) ? [pointAt(m, s.x, s.y)!] : []))).entries()];
  if (on.length > 1) return 'two';
  const free = spots.filter((s) => !pointAt(m, s.x, s.y));
  const of = (cells: string) => free.filter((s) => cells.includes(cellAt(m, s.x, s.y)));
  if (on.length) {
    const more = of('#T');
    if (!more.length) return 'none';
    const [id, p] = on[0];
    return { id, change: difference(map, m, m.rows, { ...m.points, [id]: onSpots(p, [...spotsOf(p), ...more]) }) };
  }
  const solid = free.filter((s) => !' .v'.includes(cellAt(m, s.x, s.y)));
  const all = solid.length ? solid : of('.');
  if (!all.length) return 'none';
  return { id: newId, change: difference(map, m, m.rows, { ...m.points, [newId]: onSpots({ kind: 'object', name: '', text: '', ...all[0] }, all) }) };
}

/** A thing of several cells on its own cell again; the others are walls and obstacles as they were. */
export function splitChange(map: Id, m: GameMap, id: Id): MapChange {
  const p = m.points[id];
  const rest = spotsOf(p).slice(1).flatMap((s): [number, number, Cell][] => (' .'.includes(cellAt(m, s.x, s.y)) ? [[s.x, s.y, 'T']] : []));
  return difference(map, m, paintRows(m.rows, rest), { ...m.points, [id]: onSpots(p, [p]) });
}

/** A new thing on several cells, where nothing is yet; null when there is no such cell. */
export function placeChange(map: Id, m: GameMap, id: Id, p: MapPoint, spots: Spot[]): MapChange | null {
  const free = spots.filter((s) => inside(m, s.x, s.y) && !pointAt(m, s.x, s.y));
  if (!free.length) return null;
  const rows = paintRows(m.rows, free.map((s) => [s.x, s.y, groundFor(p.kind, cellAt(m, s.x, s.y))]));
  return difference(map, m, rows, { ...m.points, [id]: onSpots({ ...p, ...free[0] }, free) });
}

const ground = (map: Id, m: GameMap, kind: MapPoint['kind'], at: Spot): MapChange['cells'] => {
  const [was, is] = [cellAt(m, at.x, at.y), groundFor(kind, cellAt(m, at.x, at.y))];
  return was === is ? [] : [[map, at.x, at.y, was, is]];
};

/** Something put on a cell, or moved to it; null when something is on it already. */
export function pointChange(map: Id, m: GameMap, id: Id, p: MapPoint, at: Spot): MapChange | null {
  const there = pointAt(m, at.x, at.y);
  if (!inside(m, at.x, at.y) || (there && there[0] !== id)) return null;
  return { cells: ground(map, m, p.kind, at), points: [[map, id, m.points[id], { ...p, x: at.x, y: at.y }]] };
}

type Maps = (id: Id) => MapFields | undefined;

/** The door on the other side goes with a door that goes. */
const alsoBack = (map: Id, id: Id, door: MapPoint | undefined, maps: Maps): MapChange['points'] => {
  const back = door?.to && wayBack(map, id, door, maps(door.to.map));
  return back ? [[door!.to!.map, back[0], back[1], undefined]] : [];
};

export function removeChange(map: Id, m: GameMap, id: Id, maps: Maps): MapChange {
  return { cells: [], points: [[map, id, m.points[id], undefined], ...alsoBack(map, id, m.points[id], maps)] };
}

export function resizeChange(map: Id, m: GameMap, is: GameMap, maps: Maps): MapChange {
  const gone = Object.keys(m.points).filter((id) => !is.points[id]);
  // (A door back on this same map is in `whole`.)
  return { cells: [], points: gone.flatMap((id) => alsoBack(map, id, m.points[id], maps)).filter(([other]) => other !== map), whole: { map, was: m, is } };
}

/** Where a door leads: `back` is the id for a door on the other side, when there is to be one. */
export function doorChange(map: Id, m: GameMap, id: Id, to: { map: Id; at: Spot; back?: { id: Id; name: string } }, maps: Maps): MapChange {
  const door = m.points[id];
  const target = maps(to.map);
  const there = to.map === map ? m : readMap(target ?? {});
  const old = door.to && wayBack(map, id, door, maps(door.to.map));
  const out: MapChange = { cells: [], points: [] };
  if (!to.back) {
    out.points.push([map, id, door, { ...door, to: { map: to.map, x: to.at.x, y: to.at.y } }], ...alsoBack(map, id, door, maps));
    return out;
  }
  // A door already there that leads nowhere yet (or here) becomes the one back; one that leads elsewhere stays, and the way back goes beside it.
  const same = old && door.to!.map === to.map ? old : undefined;
  const on = pointAt(there, to.at.x, to.at.y);
  const taken = (x: number, y: number) => {
    const p = pointAt(there, x, y);
    return !!p && p[0] !== same?.[0];
  };
  const unused = on && on[0] !== id && on[1].kind === 'exit' && !on[1].to ? on : undefined;
  let at = to.at;
  if (!unused && taken(at.x, at.y))
    at = Array.from({ length: there.w * there.h }, (_, i) => ({ x: i % there.w, y: Math.floor(i / there.w) }))
      .filter((s) => !taken(s.x, s.y))
      .sort((a, b) => (a.x - to.at.x) ** 2 + (a.y - to.at.y) ** 2 - (b.x - to.at.x) ** 2 - (b.y - to.at.y) ** 2)[0] ?? at;
  const backId = unused?.[0] ?? same?.[0] ?? to.back.id;
  const was = unused?.[1] ?? same?.[1];
  const is: MapPoint = { ...(was ?? { kind: 'exit', name: to.back.name, text: '' }), x: at.x, y: at.y, to: { map, point: id, x: door.x, y: door.y } };
  out.points.push([map, id, door, { ...door, to: { map: to.map, point: backId, x: at.x, y: at.y } }], [to.map, backId, was, is]);
  if (old && !(same && backId === same[0])) out.points.push([door.to!.map, old[0], old[1], undefined]);
  out.cells = ground(to.map, there, 'exit', at);
  return out;
}

/** Where a 塌陷地帶 drops one: `id` is what says so already, or is to. */
export function fallChange(map: Id, m: GameMap, id: Id, at: Spot, to: { map: Id; at: Spot }): MapChange {
  const was = m.points[id];
  return { cells: [], points: [[map, id, was, { ...(was ?? { kind: 'fall', x: at.x, y: at.y, name: '', text: '' }), to: { map: to.map, x: to.at.x, y: to.at.y } }]] };
}

/** A map with a change done to it, or undone. Undoing leaves cells that were changed again since. */
export function withChange(map: Id, m: GameMap, c: MapChange, undo = false): GameMap {
  if (c.whole?.map === map) m = undo ? c.whole.was : c.whole.is;
  const cells = c.cells.flatMap(([id, x, y, was, is]) => (id !== map || (undo && cellAt(m, x, y) !== is) ? [] : [[x, y, undo ? was : is] as [number, number, Cell]]));
  const points = { ...m.points };
  for (const [on, id, was, is] of c.points) {
    if (on !== map) continue;
    const p = undo ? was : is;
    const from = undo ? is : was;
    const here = points[id];
    if (!p) delete points[id];
    // Moved, or led elsewhere: what was written on it since stays.
    else points[id] = here && from ? ({ ...here, ...Object.fromEntries([...new Set([...Object.keys(p), ...Object.keys(from)] as (keyof MapPoint)[])].flatMap((k) => (p[k] === from[k] ? [] : [[k, p[k]]]))) } as MapPoint) : p;
  }
  return { ...m, rows: paintRows(m.rows, cells), points };
}
export const mapsOf = (c: MapChange): Id[] => [...new Set([...c.cells.map((x) => x[0]), ...c.points.map((x) => x[0]), ...(c.whole ? [c.whole.map] : [])])];
