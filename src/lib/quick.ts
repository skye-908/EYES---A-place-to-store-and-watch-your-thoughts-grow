// 快速記錄 on the computer (src-tauri/src/quick.rs): its shortcut, and what is set about it.
import { create } from 'zustand';
import { hasDesk } from './desk';
import { tx } from '../i18n';

export const hasQuick = hasDesk;
export const QUICK_KEYS = 'Ctrl+Shift+KeyE';

const stored = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};

interface QuickState {
  on: boolean;
  /** As the native side reads it: modifiers, then the key's `code`. */
  keys: string;
  /** EYES stays by the clock when its window is closed. */
  stay: boolean;
  /** The shortcut could not be had. */
  error: string;
}
export const useQuick = create<QuickState>(() => ({
  on: stored('eyes.quick') !== 'off',
  keys: stored('eyes.quickKeys') || QUICK_KEYS,
  stay: stored('eyes.quickStay') !== 'off',
  error: '',
}));

export function setQuick(p: Partial<Pick<QuickState, 'on' | 'keys' | 'stay'>>): void {
  try {
    if (p.on !== undefined) localStorage.setItem('eyes.quick', p.on ? 'on' : 'off');
    if (p.keys !== undefined) localStorage.setItem('eyes.quickKeys', p.keys);
    if (p.stay !== undefined) localStorage.setItem('eyes.quickStay', p.stay ? 'on' : 'off');
  } catch {
    /* private mode */
  }
  useQuick.setState(p);
}

/** Tell the native side. */
export async function applyQuick({ on, keys, stay }: Pick<QuickState, 'on' | 'keys' | 'stay'>): Promise<void> {
  const words = { note: tx('快速記錄'), open: tx('開啟 EYES'), quit: tx('結束 EYES') };
  const error = await quick('set', { shortcut: on ? keys : null, stay: on && stay, words }).then(
    () => '',
    () => tx('這組快捷鍵無法使用，可能已被其他程式佔用。請換一組。'),
  );
  useQuick.setState({ error });
}

export async function quick(cmd: 'set' | 'open' | 'close' | 'go', args?: Record<string, unknown>): Promise<void> {
  if (!hasQuick()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke(`quick_${cmd}`, args);
}

const MODIFIERS = /^(Control|Shift|Alt|Meta|OS)(Left|Right)?$/;
const KEY = /^(Key[A-Z]|Digit\d|Numpad(\d|Add|Subtract|Multiply|Divide|Decimal)|F([1-9]|1\d|2[0-4])|Space|Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Comma|Period|Slash|Insert|Home|End|PageUp|PageDown|Arrow(Up|Down|Left|Right))$/;

/** The shortcut held down; null while only its modifiers are, '' for one that cannot be used
 * everywhere (it would take a plain key from every program). */
export function keysOf(e: Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>): string | null {
  if (MODIFIERS.test(e.code)) return null;
  if (!KEY.test(e.code)) return '';
  const alone = /^F\d/.test(e.code);
  if (!alone && !e.ctrlKey && !e.altKey && !e.metaKey) return '';
  return [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super', e.code].filter(Boolean).join('+');
}

const NAMES: Record<string, string> = { Super: 'Win', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
/** To read: Ctrl Shift E. */
export const keysText = (keys: string): string => keys.split('+').map((k) => NAMES[k] ?? k.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ')).join(' ');
