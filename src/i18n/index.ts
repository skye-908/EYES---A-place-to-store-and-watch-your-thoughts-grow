// The interface's language: 繁體中文 or English.
//
// The Chinese text is written in the code, as before; tx() gives its English from
// ./en.ts when the interface is in English (and the Chinese while a string has no
// English yet). Placeholders {0}, {1}… take the values passed after it.
// Only the interface is translated: what people write (pages, type and property
// names, also those made by an import) stays as it is.

import { EN } from './en';

export type Lang = 'zh' | 'en';
export type LangSetting = 'auto' | Lang;

const KEY = 'eyes.lang';

export function langSetting(): LangSetting {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'zh' || v === 'en') return v;
  } catch {
    /* no storage */
  }
  return 'auto';
}

/** The system's language: Chinese if it is any Chinese, English otherwise. */
export function systemLang(): Lang {
  const langs = typeof navigator === 'undefined' ? ['zh'] : navigator.languages?.length ? navigator.languages : [navigator.language];
  return /^zh\b/i.test(langs[0] ?? 'zh') ? 'zh' : 'en';
}

function resolve(): Lang {
  const s = langSetting();
  return s === 'auto' ? systemLang() : s;
}

/** The interface's language (fixed while the app runs: changing it reloads). */
export const lang: Lang = typeof window === 'undefined' ? 'zh' : resolve();

if (typeof document !== 'undefined') document.documentElement.lang = lang === 'en' ? 'en' : 'zh-Hant';

/** Change the language (the app reloads to show it everywhere). */
export function setLang(v: LangSetting): void {
  try {
    if (v === 'auto') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, v);
  } catch {
    /* no storage */
  }
  location.reload();
}

/** The text in the interface's language; {0}, {1}… are replaced by `args`. */
export function tx(zh: string, ...args: unknown[]): string {
  const s = lang === 'en' ? (EN[zh] ?? zh) : zh;
  return args.length ? s.replace(/\{(\d+)\}/g, (_, i: string) => String(args[Number(i)] ?? '')) : s;
}

/** English plural helper: "{n} page" / "{n} pages" (Chinese has none). */
export const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);
