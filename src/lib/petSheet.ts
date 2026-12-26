// The 桌寵's frames (assets/pet-eye.webp) in a theme's colour, and coarser when 表情符號
// is 像素: made once for each look, from the one picture.
import sheet from '../assets/pet-eye.webp';
import type { ThemeName } from './themes';

export const COLS = 8;
export const ROWS = 11;
/** A cell as drawn, and in the coarse version. */
const CELL = [104, 72] as const;
const COARSE = [48, 33] as const;

/** What its green (a hue around 90) becomes. `spread`: how much of its play of colour stays;
 *  `deep`: how far the darker parts turn (degrees). EYES終端 keeps it as it was drawn. */
const IRIS: Record<ThemeName, { hue: number; spread: number; deep: number; sat: number; light: number } | null> = {
  dark: null,
  light: { hue: 160, spread: 1.1, deep: 0, sat: 1, light: 1 },
  glitch: { hue: 196, spread: 0.5, deep: 60, sat: 1.05, light: 1.12 },
  mint: { hue: 162, spread: 0.4, deep: 0, sat: 0.62, light: 1.35 },
};

function toHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 510;
  const d = max - min;
  if (!d) return [0, 0, l];
  const s = d / 255 / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function toRgb(h: number, s: number, l: number): [number, number, number] {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}

/** Turns the green parts, in place; the metal stays. */
export function tint(px: Uint8ClampedArray, theme: ThemeName): void {
  const to = IRIS[theme];
  if (!to) return;
  for (let i = 0; i < px.length; i += 4) {
    if (!px[i + 3]) continue;
    const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
    if (g - Math.min(r, b) < 14) continue;
    const [h, s, l] = toHsl(r, g, b);
    if (h < 40 || h > 150) continue;
    const w = Math.min(1, Math.max(0, (s - 0.12) / 0.25));
    const c = toRgb((to.hue + (h - 90) * to.spread + Math.max(0, 0.45 - l) * to.deep + 360) % 360, Math.min(1, s * to.sat), Math.min(0.92, l * to.light));
    for (let k = 0; k < 3; k++) px[i + k] += (c[k] - px[i + k]) * w;
  }
}

const made = new Map<string, Promise<string>>();
/** An address of the frames in this look. */
export function petSheet(theme: ThemeName, coarse: boolean): Promise<string> {
  const key = `${theme}|${coarse}`;
  let p = made.get(key);
  if (!p) made.set(key, (p = make(theme, coarse).catch(() => sheet)));
  return p;
}
async function make(theme: ThemeName, coarse: boolean): Promise<string> {
  if (!coarse && !IRIS[theme]) return sheet;
  const img = new Image();
  img.src = sheet;
  await img.decode();
  const [w, h] = coarse ? COARSE : CELL;
  const canvas = document.createElement('canvas');
  canvas.width = w * COLS;
  canvas.height = h * ROWS;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  // Each frame by itself, so none bleeds into the next.
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) g.drawImage(img, c * CELL[0], r * CELL[1], CELL[0], CELL[1], c * w, r * h, w, h);
  const data = g.getImageData(0, 0, canvas.width, canvas.height);
  tint(data.data, theme);
  if (coarse) {
    // Clean edges and fewer shades, like something drawn at this size.
    const px = data.data;
    for (let i = 0; i < px.length; i++) px[i] = i % 4 === 3 ? (px[i] > 110 ? 255 : 0) : Math.round(px[i] / 12) * 12;
  }
  g.putImageData(data, 0, 0);
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok));
  if (!blob) return sheet;
  const url = URL.createObjectURL(blob);
  blobs.set(url, blob);
  return url;
}
const blobs = new Map<string, Blob>();
/** The same picture as base64, for the phone's own pet. */
export async function petSheetData(theme: ThemeName, coarse: boolean): Promise<string> {
  const url = await petSheet(theme, coarse);
  const blob = blobs.get(url) ?? (await (await fetch(url)).blob());
  return new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] ?? '');
    r.onerror = () => fail(r.error);
    r.readAsDataURL(blob);
  });
}
