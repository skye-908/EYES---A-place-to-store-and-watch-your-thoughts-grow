// The app's letters and pixel icons for the phone's widget. Android lets a widget use only the
// system's font, so the page draws every letter the widget needs onto one sheet, in the app's
// own font, and EyesWidget.kt sets the text from it (for any width of the widget).
import { db } from '../db/db';
import { fileRef } from '../components/useFile';
import { pixyUrl } from '../components/common';

export interface WidgetArt {
  /** Changes whenever the rest does. */
  id: string;
  /** Letter size, baseline (from the top) and height of a line, in the sheet's pixels. */
  size: number;
  up: number;
  height: number;
  /** PNG, base64. White letters, to be tinted; emoji in their own colours. */
  sheet: string;
  /** Letter → x, y, width, 1 when it keeps its colours. */
  glyphs: Record<string, [number, number, number, 0 | 1]>;
  /** What an icon is kept as → PNG, base64. */
  icons: Record<string, string>;
}

const SIZE = 48;
const UP = 47;
const HEIGHT = 60;
const ICON = 96;
const WIDE = 1536;
const MOST = 1200;
/** What the widget writes itself: counts, the date, a cut-off line. */
const ALWAYS = '0123456789/… ';

const letters = (text: string): string[] =>
  typeof Intl !== 'undefined' && 'Segmenter' in Intl ? [...new Intl.Segmenter('zh', { granularity: 'grapheme' }).segment(text)].map((g) => g.segment) : [...text];

function canvas(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c.getContext('2d')!;
}
const png = (g: CanvasRenderingContext2D) => g.canvas.toDataURL('image/png').split(',')[1];

const image = (src: string): Promise<HTMLImageElement | null> =>
  new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });

/** Into a square, whole, small pixel pictures with sharp edges. */
function fit(g: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, size: number): void {
  const w = img.naturalWidth || size;
  const h = img.naturalHeight || size;
  let k = Math.min(size / w, size / h);
  if (k > 1) k = Math.floor(k);
  g.imageSmoothingEnabled = k < 1;
  g.drawImage(img, Math.round(x + (size - w * k) / 2), Math.round(y + (size - h * k) / 2), Math.round(w * k), Math.round(h * k));
}

async function icon(key: string, pixel: boolean): Promise<string | null> {
  const g = canvas(ICON, ICON);
  const file = fileRef(key);
  if (file) {
    const f = await db.files.get(file);
    if (!f || f.deletedAt) return null;
    const url = URL.createObjectURL(new Blob([f.data], { type: f.mime }));
    const img = await image(url);
    if (img) fit(g, img, 0, 0, ICON);
    URL.revokeObjectURL(url);
    return img ? png(g) : null;
  }
  const url = pixel ? pixyUrl(key) : null;
  const img = url ? await image(url) : null;
  if (img) fit(g, img, 0, 0, ICON);
  else {
    g.font = `${ICON * 0.8}px sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(key, ICON / 2, ICON * 0.54);
  }
  return png(g);
}

/** The last one made, for the widgets and for the 桌寵. */
const last = new Map<string, { key: string; art: WidgetArt }>();

export async function widgetArt(texts: string[], iconKeys: string[], pixel: boolean, font: string, of = 'widget'): Promise<WidgetArt> {
  const all = [...new Set(letters(`${ALWAYS}${texts.join('')}`.replace(/\s/g, ' ')))].sort().slice(0, MOST);
  const icons = [...new Set(iconKeys)].sort();
  const key = JSON.stringify([all, icons, pixel, font]);
  const had = last.get(of);
  if (had?.key === key) return had.art;
  const face = `${SIZE}px ${font}`;
  await document.fonts.load(face, all.join('')).catch(() => []);
  // Emoji first: which have a pixel picture.
  const pictures = new Map<string, HTMLImageElement>();
  await Promise.all(
    all.map(async (c) => {
      const url = pixel ? pixyUrl(c) : null;
      const img = url ? await image(url) : null;
      if (img) pictures.set(c, img);
    }),
  );
  const measure = canvas(1, 1);
  measure.font = face;
  const glyphs: WidgetArt['glyphs'] = {};
  let x = 0;
  let y = 0;
  for (const c of all) {
    const w = pictures.has(c) ? SIZE + 4 : Math.ceil(measure.measureText(c).width);
    if (x + w + 8 > WIDE) {
      x = 0;
      y += HEIGHT + 2;
    }
    // Room on both sides for what sticks out of its width.
    glyphs[c] = [x + 4, y, w, pictures.has(c) || /\p{Extended_Pictographic}/u.test(c) ? 1 : 0];
    x += w + 8;
  }
  const g = canvas(WIDE, y + HEIGHT);
  g.font = face;
  g.fillStyle = '#fff';
  for (const [c, [gx, gy]] of Object.entries(glyphs)) {
    const img = pictures.get(c);
    if (img) fit(g, img, gx + 2, gy + 8, SIZE);
    else g.fillText(c, gx, gy + UP);
  }
  const drawn = await Promise.all(icons.map(async (k) => [k, await icon(k, pixel)] as const));
  const art: WidgetArt = {
    id: `${Date.now().toString(36)}-${all.length}-${icons.length}`,
    size: SIZE,
    up: UP,
    height: HEIGHT,
    sheet: png(g),
    glyphs,
    icons: Object.fromEntries(drawn.filter((d): d is [string, string] => !!d[1])),
  };
  last.set(of, { key, art });
  return art;
}
