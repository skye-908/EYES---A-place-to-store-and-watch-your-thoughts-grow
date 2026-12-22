// A font file the user picks for English (Latin) text. Chinese text falls back
// to the 字體 choice (WenKai or the system font).
//
// Android's WebView does not follow font themes set in the phone's settings,
// so "follow system" can only show the stock font there; picking the font file
// itself works everywhere and offline. The file stays on this device (meta
// table, not in backups).
import { getMeta, setMeta } from '../db/db';
import { tx } from '../i18n';

const KEY = 'customFont';
/** Set while a font is chosen, so the loading screen can wait for it (see main.tsx). */
export const HAS_FONT_KEY = 'eyes.customFont';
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
    try {
      localStorage.removeItem(HAS_FONT_KEY);
    } catch {
      /* private mode */
    }
    return;
  }
  let face = new FontFace(FAMILY, font.data);
  try {
    await face.load();
  } catch {
    // Some WebViews only load a font from a URL: hand it over as a blob.
    const fmt = fontFormat(font.data);
    const url = URL.createObjectURL(new Blob([font.data], { type: fmt ? `font/${fmt === 'ttc' ? 'collection' : fmt}` : 'application/octet-stream' }));
    face = new FontFace(FAMILY, `url(${url})`);
    await face.load();
  }
  document.fonts.add(face);
  current = face;
  document.documentElement.dataset.customFont = '1';
  try {
    localStorage.setItem(HAS_FONT_KEY, '1');
  } catch {
    /* private mode */
  }
}

/** Apply the stored font, if any. Returns its file name. */
export async function loadCustomFont(): Promise<string | null> {
  const font = await getMeta<StoredFont | null>(KEY, null);
  if (!font) {
    try {
      localStorage.removeItem(HAS_FONT_KEY);
    } catch {
      /* private mode */
    }
    return null;
  }
  try {
    await apply(font);
    return font.name;
  } catch {
    return null;
  }
}

/** The font format from the file's first bytes (Android's picker can give a name without its extension). */
export function fontFormat(data: ArrayBuffer): 'ttf' | 'otf' | 'woff' | 'woff2' | 'ttc' | null {
  if (data.byteLength < 4) return null;
  const b = new Uint8Array(data, 0, 4);
  const tag = String.fromCharCode(...b);
  if ((b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0) || tag === 'true') return 'ttf';
  if (tag === 'OTTO') return 'otf';
  if (tag === 'wOFF') return 'woff';
  if (tag === 'wOF2') return 'woff2';
  if (tag === 'ttcf') return 'ttc';
  return null;
}

/** Check, store and apply a picked font file; returns the name it is kept under. */
export async function setCustomFont(name: string, data: ArrayBuffer): Promise<string> {
  const format = fontFormat(data);
  if (!format) throw new Error(tx('這不是字型檔：請選擇 .ttf、.otf、.woff 或 .woff2 字型檔。'));
  // A name without the extension (a content:// document id on Android): give it one.
  if (!/\.(ttf|otf|ttc|woff2?)$/i.test(name)) name = `${name.replace(/^.*[:/]/, '') || tx('字型')}.${format}`;
  try {
    await apply({ name, data });
  } catch {
    throw new Error(tx('無法讀取這個字型檔。'));
  }
  await setMeta(KEY, { name, data } satisfies StoredFont);
  return name;
}

export async function clearCustomFont(): Promise<void> {
  await apply(null);
  await setMeta(KEY, null);
}
