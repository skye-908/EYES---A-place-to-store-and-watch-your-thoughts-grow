// A font file the user picks for English (Latin) text. Chinese text falls back
// to the 字體 choice (WenKai or the system font).
//
// Android's WebView does not follow font themes set in the phone's settings,
// so "follow system" can only show the stock font there; picking the font file
// itself works everywhere and offline. The file stays on this device (meta
// table, not in backups).
import { getMeta, setMeta } from '../db/db';

const KEY = 'customFont';
const FAMILY = 'EyesCustomFont';

interface StoredFont {
  name: string;
  data: ArrayBuffer;
}

let current: FontFace | null = null;

async function apply(font: StoredFont | null): Promise<void> {
  if (current) {
    document.fonts.delete(current);
    current = null;
  }
  if (!font) {
    delete document.documentElement.dataset.customFont;
    return;
  }
  const face = new FontFace(FAMILY, font.data);
  await face.load();
  document.fonts.add(face);
  current = face;
  document.documentElement.dataset.customFont = '1';
}

/** Apply the stored font, if any. Returns its file name. */
export async function loadCustomFont(): Promise<string | null> {
  const font = await getMeta<StoredFont | null>(KEY, null);
  if (!font) return null;
  try {
    await apply(font);
    return font.name;
  } catch {
    return null;
  }
}

/** Check, store and apply a picked font file. */
export async function setCustomFont(name: string, data: ArrayBuffer): Promise<void> {
  if (!/\.(ttf|otf|woff2?)$/i.test(name)) throw new Error('請選擇 .ttf、.otf、.woff 或 .woff2 字型檔。');
  try {
    await apply({ name, data });
  } catch {
    throw new Error('無法讀取這個字型檔。');
  }
  await setMeta(KEY, { name, data } satisfies StoredFont);
}

export async function clearCustomFont(): Promise<void> {
  await apply(null);
  await setMeta(KEY, null);
}
