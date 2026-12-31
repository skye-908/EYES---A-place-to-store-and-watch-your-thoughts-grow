// A map drawn on a canvas: line marks for what stands on it, in the theme's colours.
import type { MapPoint } from '../../db/schema';
import { cellAt, deepWall, spotsOf, type Cell, type GameMap, type Spot } from '../../lib/map';

/** Each mark in a square of 16. */
export const GLYPH = {
  '#': 'M6.5 2.5 L4.5 13.5 M11.5 2.5 L9.5 13.5 M2.5 6 H13.5 M2 10 H13',
  '+': 'M4 1.5 H12 V14.5 H4 Z M9.8 7.2 V9.4',
  '=': 'M2.5 4 H13.5 V12 H2.5 Z M8 4 V12 M2.5 8 H13.5',
  T: 'M3 5 H13 V9 H3 Z M4 9 V13 M12 9 V13',
  '%': 'M3 3 H13 V13 H3 Z M9 3 L6.5 6.5 L9.5 9 L7 13',
  '~': 'M1.5 6 q2 -2.4 4 0 t4 0 t4 0 M1.5 11 q2 -2.4 4 0 t4 0 t4 0',
  npc: 'M8 2 a3 3 0 1 1 -.01 0 M3 14 q0 -5 5 -5 t5 5',
  item: 'M2 6 q0 -3 3 -3 h6 q3 0 3 3 v7 h-12 z M2 8 h12 M7 8 v2 h2 v-2',
  object: 'M8 2 L13.5 5 V11 L8 14 L2.5 11 V5 Z M2.5 5 L8 8 L13.5 5 M8 8 V14',
  note: 'M3 2.5 H13 V10 H3 Z M8 10 V14 M5.5 5 H10.5 M5.5 7.5 H9',
  exit: 'M4 1.5 H12 V14.5 H4 Z M9.8 7.2 V9.4',
  v: 'M3 3.5 L8 7 L13 3.5 M3 8.5 L8 12 L13 8.5',
  fall: 'M3 3.5 L8 7 L13 3.5 M3 8.5 L8 12 L13 8.5',
  // For the buttons.
  '.': 'M2.5 2.5 H13.5 V13.5 H2.5 Z',
  ' ': 'M3 11 L9 3 L13.5 6.5 L8 13.5 H5 Z M6 7 L11 10.5 M3 13.5 H13',
  select: 'M4 2 L12 8.5 L8.4 9 L6.6 12.6 Z',
  pen: 'M3 13 L4 10 L11 3 L13 5 L6 12 Z',
  box: 'M3 3 H13 V13 H3 Z',
  fill: 'M3 8 L8 3 L13 8 L8 13 Z M13.5 10 v3',
  undo: 'M6 3 L3 6 L6 9 M3 6 H10 a3.5 3.5 0 0 1 0 7 H6',
  redo: 'M10 3 L13 6 L10 9 M13 6 H6 a3.5 3.5 0 0 0 0 7 H10',
  walk: 'M5 3 L12.5 8 L5 13 Z',
  overview: 'M1.5 2.5 H6.5 V6.5 H1.5 Z M9.5 9.5 H14.5 V13.5 H9.5 Z M4 6.5 V11.5 H9.5',
  move: 'M8 2 V14 M2 8 H14 M6 4 L8 2 L10 4 M6 12 L8 14 L10 12 M4 6 L2 8 L4 10 M12 6 L14 8 L12 10',
  size: 'M9.5 2.5 H13.5 V6.5 M6.5 13.5 H2.5 V9.5 M13.5 2.5 L9 7 M2.5 13.5 L7 9',
} as const;
export type GlyphName = keyof typeof GLYPH;

export function Glyph({ name, size = 18, className = '' }: { name: GlyphName; size?: number; className?: string }) {
  return (
    <svg className={`map-glyph ${className}`} width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      <path d={GLYPH[name]} />
    </svg>
  );
}

export interface Colours {
  line: string;
  dim: string;
  water: string;
  exit: string;
  point: string;
  fix: string;
  grid: string;
  font: string;
}
export function coloursOf(el: Element): Colours {
  const s = getComputedStyle(el);
  const v = (n: string) => s.getPropertyValue(n).trim() || '#888';
  return { line: v('--map-line'), dim: v('--map-dim'), water: v('--map-water'), exit: v('--map-exit'), point: v('--map-point'), fix: v('--map-fix'), grid: v('--map-grid'), font: s.fontFamily };
}

export interface Look {
  /** Pixels to a cell, and where the map's corner is. */
  k: number;
  x: number;
  y: number;
}
export interface Extra {
  grid?: boolean;
  selected?: Spot | null;
  /** Cells picked, or being picked. */
  picked?: Spot[] | null;
  /** Where what is held would be put, and whether it can be. */
  held?: { spots: Spot[]; ok: boolean } | null;
  /** A place chosen in it (where a door comes out). */
  target?: Spot | null;
  walker?: Spot | null;
  /** Cells being drawn, not kept yet. */
  drawing?: Map<number, Cell>;
}

/** The mark of a cell (one of a later version of EYES is something in the way). */
export const markOf = (c: Cell): GlyphName => (c in GLYPH ? c : 'T');
const paths = new Map<string, Path2D>();
const pathOf = (g: GlyphName) => paths.get(g) ?? paths.set(g, new Path2D(GLYPH[g])).get(g)!;
/** Marks at the size they were last drawn: a large map is thousands of the same few. */
let stamps = new Map<string, HTMLCanvasElement>();
let stampSize = 0;
function stamp(g: GlyphName, colour: string, px: number): HTMLCanvasElement {
  if (px !== stampSize) [stamps, stampSize] = [new Map(), px];
  const key = `${g}|${colour}`;
  let c = stamps.get(key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = px;
    const ctx = c.getContext('2d')!;
    ctx.scale(px / 16, px / 16);
    ctx.strokeStyle = colour;
    // (Thin at any size: a little thicker where the cells are small.)
    ctx.lineWidth = Math.max(1.15, 16 / px);
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.stroke(pathOf(g));
    stamps.set(key, c);
  }
  return c;
}

export function drawMap(ctx: CanvasRenderingContext2D, m: GameMap, look: Look, dpr: number, c: Colours, extra: Extra = {}): void {
  const { width, height } = ctx.canvas;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const k = look.k * dpr;
  const px = Math.max(1, Math.round(k));
  const [ox, oy] = [look.x * dpr, look.y * dpr];
  const at = (x: number, y: number): [number, number] => [Math.round(ox + x * k), Math.round(oy + y * k)];
  const [x0, x1] = [Math.max(0, Math.floor(-ox / k)), Math.min(m.w - 1, Math.floor((width - ox) / k))];
  const [y0, y1] = [Math.max(0, Math.floor(-oy / k)), Math.min(m.h - 1, Math.floor((height - oy) / k))];
  const small = px < 5;

  if (extra.grid) {
    ctx.strokeStyle = c.grid;
    ctx.lineWidth = Math.max(1, dpr / 2);
    ctx.beginPath();
    const half = ctx.lineWidth / 2;
    if (!small)
      for (let x = x0; x <= x1 + 1; x++) {
        ctx.moveTo(at(x, 0)[0] + half, at(0, y0)[1]);
        ctx.lineTo(at(x, 0)[0] + half, at(0, y1 + 1)[1]);
      }
    if (!small)
      for (let y = y0; y <= y1 + 1; y++) {
        ctx.moveTo(at(x0, 0)[0], at(0, y)[1] + half);
        ctx.lineTo(at(x1 + 1, 0)[0], at(0, y)[1] + half);
      }
    ctx.rect(...at(0, 0), Math.round(m.w * k), Math.round(m.h * k));
    ctx.stroke();
  }

  /** Around cells, not between them. */
  const outline = (spots: Spot[], out: number) => {
    const all = new Set(spots.map((s) => s.y * 4096 + s.x));
    const has = (x: number, y: number) => all.has(y * 4096 + x);
    ctx.beginPath();
    for (const { x, y } of spots) {
      const [[l, t], [r, b]] = [at(x, y), at(x + 1, y + 1)];
      const edge = (x1: number, y1: number, x2: number, y2: number) => {
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
      };
      if (!has(x, y - 1)) edge(l - out, t - out, r + out, t - out);
      if (!has(x, y + 1)) edge(l - out, b + out, r + out, b + out);
      if (!has(x - 1, y)) edge(l - out, t - out, l - out, b + out);
      if (!has(x + 1, y)) edge(r + out, t - out, r + out, b + out);
    }
    ctx.stroke();
  };
  const shade = (spots: Spot[], alpha: number) => {
    ctx.globalAlpha = alpha;
    for (const { x, y } of spots) {
      const [[l, t], [r, b]] = [at(x, y), at(x + 1, y + 1)];
      ctx.fillRect(l, t, r - l, b - t);
    }
    ctx.globalAlpha = 1;
  };

  const things = Object.values(m.points).filter((p) => p.kind !== 'fall');
  const on = new Map<number, MapPoint>(things.flatMap((p) => spotsOf(p).map((s): [number, MapPoint] => [s.y * m.w + s.x, p])));
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const i = y * m.w + x;
      const fresh = extra.drawing?.get(i);
      const cell = fresh ?? cellAt(m, x, y);
      if (cell === '.') {
        // Floor is blank, told from outside by a shade.
        ctx.fillStyle = c.grid;
        const [[l, t], [r, b]] = [at(x, y), at(x + 1, y + 1)];
        ctx.fillRect(l, t, r - l, b - t); // (no gaps between them)
      }
      if (on.has(i) || cell === '.' || cell === ' ') continue;
      const colour = cell === '~' ? c.water : cell === 'v' ? c.exit : cell === '#' && fresh === undefined && deepWall(m, x, y) ? c.dim : c.line;
      if (small) {
        ctx.fillStyle = colour;
        ctx.fillRect(...at(x, y), px, px);
      } else ctx.drawImage(stamp(markOf(cell), colour, px), ...at(x, y));
    }

  for (const p of things) {
    const colour = p.kind === 'exit' ? c.exit : c.point;
    if (p.cells?.length) {
      // One thing: a shade and a line around all of it, and in its colour what it is made of.
      const spots = spotsOf(p);
      ctx.fillStyle = ctx.strokeStyle = colour;
      shade(spots, small ? 1 : 0.14);
      if (small) continue;
      ctx.lineWidth = Math.max(dpr, k * 0.05);
      ctx.lineCap = 'square';
      outline(spots, -ctx.lineWidth / 2);
      for (const s of spots.slice(1)) {
        const cell = cellAt(m, s.x, s.y);
        if (cell !== '.' && cell !== ' ') ctx.drawImage(stamp(markOf(cell), colour, px), ...at(s.x, s.y));
      }
    }
    if (extra.walker && p.x === extra.walker.x && p.y === extra.walker.y) continue; // (`@` stands on it)
    if (small) {
      ctx.fillStyle = colour;
      const [x, y] = at(p.x, p.y);
      ctx.fillRect(x - 1, y - 1, px + 2, px + 2);
    } else ctx.drawImage(stamp(p.kind in GLYPH ? p.kind : 'note', colour, px), ...at(p.x, p.y));
  }

  ctx.fillStyle = c.fix;
  for (const n of Object.values(m.notes)) {
    const [x, y] = at(n.x + 1, n.y);
    ctx.beginPath();
    ctx.arc(x - k * 0.1, y + k * 0.1, Math.max(2 * dpr, k * 0.2), 0, Math.PI * 2);
    ctx.fill();
  }

  const one = extra.selected && on.get(extra.selected.y * m.w + extra.selected.x);
  if (extra.selected && !(extra.held && extra.held.spots.length)) {
    ctx.strokeStyle = c.exit;
    ctx.lineWidth = Math.max(1.5 * dpr, k * 0.08);
    ctx.lineCap = 'square';
    outline(one ? spotsOf(one) : [extra.selected], dpr);
  }
  for (const [spots, colour] of [
    [extra.held ? null : extra.picked, c.exit],
    [extra.held?.spots, extra.held?.ok ? c.exit : c.fix],
  ] as const) {
    if (!spots) continue;
    ctx.strokeStyle = ctx.fillStyle = colour;
    ctx.lineWidth = Math.max(1.5 * dpr, k * 0.08);
    ctx.lineCap = 'square';
    shade(spots, 0.2);
    outline(spots, 0);
  }
  if (extra.target) {
    const [x, y] = at(extra.target.x, extra.target.y);
    ctx.strokeStyle = ctx.fillStyle = c.exit;
    ctx.lineWidth = Math.max(1.5 * dpr, k * 0.08);
    shade([extra.target], 0.3);
    ctx.strokeRect(x - dpr, y - dpr, px + 2 * dpr, px + 2 * dpr);
  }

  if (extra.walker) {
    const [x, y] = at(extra.walker.x + 0.5, extra.walker.y + 0.5);
    ctx.fillStyle = c.exit;
    ctx.font = `700 ${Math.max(9 * dpr, k * 1.15)}px ${c.font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('@', x, y + k * 0.02);
  }
}
